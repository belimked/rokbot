import assert from 'node:assert/strict';
import { mkdtempSync, readFileSync, rmSync, statSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import test from 'node:test';
import { compileCredentialRedactor, credentialFormats } from '../runtime/vault-redaction.mjs';
import { dailySpreadMs, HelpCases, helpCasesOn } from '../server/help-cases.mjs';
import { shanghaiDayRange } from '../server/help-cases-rules.mjs';
import { PRIMARY_USER_ID, TenantStore } from '../server/tenants.mjs';
import { botText, failureNotice, userMessage, writeBot, writeToolCall } from './help-cases-fixture.mjs';

const MIN = 60_000;
const SECRET = 'ghp_' + 'Z'.repeat(36);
const DAY = shanghaiDayRange('2026-12-21');
const T = DAY.start + 10 * 60 * MIN;
const CONFIG = { enabled: true, apiUrl: 'http://help.test', hostId: 'host-a', secret: 'center-secret' };
const redact = compileCredentialRedactor([], Object.keys(credentialFormats));

/** A fake help center: `routes[path]` answers (or throws), every call is kept. */
function center(routes = {}) {
  const calls = [];
  const fetchImpl = async (url, init) => {
    const path = new URL(url).pathname;
    const body = init.body ? JSON.parse(init.body) : null;
    calls.push({ method: init.method, path, auth: init.headers.authorization, body });
    const route = routes[path];
    const answer = typeof route === 'function' ? await route(body, calls) : route ?? { status: 404, json: { error: 'not-found' } };
    return new Response(JSON.stringify(answer.json ?? { ok: true }), { status: answer.status ?? 200, headers: { 'content-type': 'application/json' } });
  };
  return { calls, fetchImpl };
}

/**
 * Accounts and their Bots with the real ownership store (TenantStore#canAccessAgent decides) and
 * a fake runtime roster. Every Bot talks about 报价单 so only ownership and the roster keep them
 * apart; each carries a marker that must never show up for another account.
 *   alice-bot, bob-bot, bob-room   recorded owners, on the roster
 *   carol-bot                      a disabled account's
 *   unowned-bot                    no record, on the roster: the primary account's
 *   orphan-bot                     recorded to an account that is gone: no one's
 *   deleted-bot                    a directory left behind by a deletion, not on the roster
 *   stale-bot                      a record of Alice's left behind, not on the roster
 */
async function world(t, extra = {}) {
  const dataDir = mkdtempSync(join(tmpdir(), 'rokbot-help-cases-'));
  t.after(() => rmSync(dataDir, { recursive: true, force: true }));
  const hostDataDir = join(dataDir, 'host-data');
  const tenants = await new TenantStore(dataDir, { hostDataDir }).load();
  const talk = (marker, at = T) => [
    userMessage(`${marker}-u1`, at, `帮我改报价单的汇率 ${marker}`),
    botText(`${marker}-b1`, at + MIN, `报价单已经改好 ${marker}`),
    failureNotice(`${marker}-n1`, at + 2 * MIN, '模型服务出错了，请稍后再试。', `detail ${marker}`),
  ];
  writeBot(hostDataDir, 'alice-bot', { name: '小张', title: '外贸跟单', entries: [...talk('MARK-ALICE'), userMessage('sec', T + 3 * MIN, `我的 token 是 ${SECRET}`), botText('sec-b', T + 4 * MIN, '收到报价单')] });
  writeBot(hostDataDir, 'bob-bot', { name: '小王', entries: talk('MARK-BOB') });
  // Bob's group room has Alice's Bot as a member: it is still Bob's.
  writeBot(hostDataDir, 'bob-room', { name: '销售群', group: { members: ['alice-bot', 'bob-bot'] },
    entries: [userMessage('r1', T, '报价单 MARK-BOBROOM'), botText('r2', T + MIN, '报价单收到 MARK-BOBROOM', { author: { id: 'alice-bot', name: '小张' } })] });
  writeBot(hostDataDir, 'carol-bot', { name: '小赵', entries: talk('MARK-CAROL') });
  writeBot(hostDataDir, 'unowned-bot', { name: '老助手', entries: talk('MARK-UNOWNED') });
  writeBot(hostDataDir, 'orphan-bot', { name: '无主', entries: talk('MARK-ORPHAN') });
  writeBot(hostDataDir, 'deleted-bot', { name: 'New Agent', entries: talk('MARK-DELETED') });
  writeBot(hostDataDir, 'stale-bot', { name: '旧的', entries: talk('MARK-STALE') });
  for (const [agentId, owner] of [['alice-bot', 'alice'], ['bob-bot', 'bob'], ['bob-room', 'bob'], ['carol-bot', 'carol'], ['orphan-bot', 'ex-staff'], ['stale-bot', 'alice']])
    await tenants.assignAgentOwner(agentId, owner);
  const users = [
    { id: 'alice', username: 'alice', displayName: '小明' },
    { id: 'bob', username: 'bob', displayName: '小红' },
    { id: 'carol', username: 'carol', displayName: '小刚', disabled: true },
    { id: PRIMARY_USER_ID, username: 'admin', displayName: '管理员', isPrimary: true },
  ];
  const roster = ['alice-bot', 'bob-bot', 'bob-room', 'carol-bot', 'unowned-bot', 'orphan-bot'];
  const state = { rosterDown: false, rosterCalls: 0 };
  const listAgents = async () => {
    state.rosterCalls += 1;
    if (state.rosterDown) throw new TypeError('fetch failed');
    return { agents: roster.map(id => ({ id, name: '', title: '', isGroup: id === 'bob-room' })) };
  };
  const fake = center(extra.routes);
  const logs = [];
  const options = {
    dataDir, hostDataDir, env: {}, config: () => CONFIG, users: () => users, listAgents,
    canAccessAgent: (userId, agentId) => tenants.canAccessAgent(userId, agentId), redactor: () => redact,
    now: () => DAY.end + 120 * MIN, fetchImpl: fake.fetchImpl, log: { warn: line => logs.push(line), info: line => logs.push(line) }, ...extra.options,
  };
  const service = new HelpCases(options);
  return { dataDir, hostDataDir, service, options, calls: fake.calls, logs, tenants, roster, state, users };
}

const ELSEWHERE = ['MARK-BOB', 'MARK-CAROL', 'MARK-UNOWNED', 'MARK-ORPHAN', 'MARK-DELETED', 'MARK-STALE', 'bob-bot', 'bob-room', 'carol-bot', 'unowned-bot', 'orphan-bot', 'deleted-bot', 'stale-bot'];

const request = (userId, query = '报价单的汇率', extra = {}) => ({ id: 12, userId, query, since: DAY.start, until: DAY.end, ...extra });

test('ROKBOT_HELP_CASES: on by default with the help center, 0/false/off/no turn it off', () => {
  assert.equal(helpCasesOn({}), true);
  assert.equal(helpCasesOn({ ROKBOT_HELP_CASES: '1' }), true);
  for (const value of ['0', 'false', ' OFF ', 'no']) assert.equal(helpCasesOn({ ROKBOT_HELP_CASES: value }), false);
});

test('nothing starts without the help center or with ROKBOT_HELP_CASES=0', async t => {
  for (const [config, env] of [[{ enabled: false }, {}], [CONFIG, { ROKBOT_HELP_CASES: '0' }]]) {
    const { service, calls } = await world(t, { options: { config: () => config, env, firstPollMs: 0, firstDailyMs: 0, random: () => 0 } });
    await service.start();
    await new Promise(done => setTimeout(done, 50));
    assert.equal(service.timers.size, 0);
    assert.deepEqual(calls, []);
    await service.stop();
  }
});

test('context: only the asking account\'s own Bots, redacted, never another account\'s', async t => {
  const { service } = await world(t);
  const answer = await service.answerContext(request('alice'));
  assert.equal(answer.status, 'ok');
  assert.equal(answer.error, null);
  assert.deepEqual(answer.bots.map(b => [b.agentId, b.name, b.title]), [['alice-bot', '小张', '外贸跟单']]);
  const text = JSON.stringify(answer);
  for (const marker of ELSEWHERE) assert.ok(!text.includes(marker), marker);
  assert.ok(!text.includes(SECRET));
  assert.ok(answer.bots[0].snippets.some(s => s.text.includes('MARK-ALICE')));
  assert.deepEqual(answer.failures.map(f => [f.agentId, f.kind]), [['alice-bot', 'turn-error']]);
  // Bob sees his room, his Bot, nothing of Alice's even where her Bot spoke in his room.
  const bob = await service.answerContext(request('bob'));
  assert.deepEqual(bob.bots.map(b => b.agentId).sort(), ['bob-bot', 'bob-room']);
  for (const marker of ['MARK-ALICE', 'MARK-UNOWNED', 'MARK-ORPHAN', 'MARK-DELETED', 'MARK-STALE', 'unowned-bot']) assert.ok(!JSON.stringify(bob).includes(marker), marker);
});

test('context: a Bot without an ownership record is the primary account\'s, and only the primary account\'s', async t => {
  const { service } = await world(t);
  const primary = await service.answerContext(request(PRIMARY_USER_ID));
  assert.equal(primary.status, 'ok');
  assert.deepEqual(primary.bots.map(b => [b.agentId, b.name]), [['unowned-bot', '老助手']]);
  assert.deepEqual(primary.failures.map(f => f.agentId), ['unowned-bot']);
  const text = JSON.stringify(primary);
  for (const marker of ['MARK-ALICE', 'MARK-BOB', 'MARK-CAROL', 'MARK-ORPHAN', 'MARK-DELETED', 'MARK-STALE']) assert.ok(!text.includes(marker), marker);
  for (const userId of ['alice', 'bob']) assert.ok(!JSON.stringify(await service.answerContext(request(userId))).includes('MARK-UNOWNED'), userId);
});

test('context: only Bots on the runtime\'s roster; a deleted Bot\'s directory or a record left behind brings nothing', async t => {
  const { service, roster } = await world(t);
  const alice = await service.answerContext(request('alice'));
  assert.deepEqual(alice.bots.map(b => b.agentId), ['alice-bot']);
  assert.ok(!JSON.stringify(alice).includes('MARK-STALE'));
  assert.ok(!JSON.stringify(await service.answerContext(request(PRIMARY_USER_ID))).includes('MARK-DELETED'));
  // Off the roster (deleted): gone from the answers at once, though its files are still there.
  roster.splice(roster.indexOf('alice-bot'), 1);
  assert.deepEqual(await service.answerContext(request('alice')), { id: 12, status: 'none', error: null, truncated: false, bots: [], failures: [] });
});

test('context: without the roster (runtime down, odd reply) → read-failed, never none', async t => {
  const { service, state, options } = await world(t);
  state.rosterDown = true;
  assert.deepEqual(await service.answerContext(request('alice')), { id: 12, status: 'failed', error: 'read-failed', truncated: false, bots: [], failures: [] });
  // An unknown account is still user-not-found.
  assert.equal((await service.answerContext(request('nobody'))).error, 'user-not-found');
  const odd = new HelpCases({ ...options, listAgents: async () => ({ error: 'starting' }) });
  assert.equal((await odd.answerContext(request('alice'))).error, 'read-failed');
});

test('context: a disabled account, an unknown one, a malformed id → user-not-found; a Bot whose owner is gone is no one\'s', async t => {
  const { service } = await world(t);
  for (const userId of ['carol', 'nobody', '../alice', '', 42]) {
    const answer = await service.answerContext(request(userId));
    assert.deepEqual(answer, { id: 12, status: 'failed', error: 'user-not-found', truncated: false, bots: [], failures: [] }, String(userId));
  }
  // orphan-bot's recorded owner is gone: neither the primary account nor anyone else gets it.
  for (const userId of ['alice', 'bob', PRIMARY_USER_ID]) assert.ok(!JSON.stringify(await service.answerContext(request(userId))).includes('MARK-ORPHAN'), userId);
});

test('context: nothing relevant sends the recent failures only; no failures either → none', async t => {
  const { service, hostDataDir, tenants, roster } = await world(t);
  const answer = await service.answerContext(request('alice', '火星探测器'));
  assert.equal(answer.status, 'ok');
  assert.deepEqual(answer.bots, []);
  assert.equal(answer.failures.length, 1);
  writeBot(hostDataDir, 'quiet-bot', { name: '安静', entries: [userMessage('q1', T, '你好'), botText('q2', T + MIN, '你好')] });
  await tenants.assignAgentOwner('quiet-bot', 'bob');
  roster.splice(0, roster.length, 'quiet-bot');
  assert.deepEqual(await service.answerContext(request('bob', '火星探测器')), { id: 12, status: 'none', error: null, truncated: false, bots: [], failures: [] });
});

test('context: without a working redactor no text leaves (failed, redaction-unavailable)', async t => {
  for (const redactor of [() => null, () => { throw new Error('vault key missing'); }, () => () => { throw new Error('boom'); }, () => () => undefined]) {
    const { service } = await world(t, { options: { redactor } });
    const answer = await service.answerContext(request('alice'));
    assert.deepEqual(answer, { id: 12, status: 'failed', error: 'redaction-unavailable', truncated: false, bots: [], failures: [] });
  }
});

test('context: a database that cannot be read → read-failed, and the log has no text', async t => {
  const { service, logs } = await world(t, { options: { read: async () => { throw new Error('SQLITE_CORRUPT'); } } });
  assert.equal((await service.answerContext(request('alice'))).error, 'read-failed');
  assert.ok(logs.every(line => !line.includes('报价单') && !line.includes('MARK')));
});

test('context: the span is capped, an empty span is none', async t => {
  const seen = [];
  const { service } = await world(t, { options: { read: async job => { seen.push(job); return { transcripts: {}, tools: [], cancellations: [] }; } } });
  await service.answerContext(request('alice', '报价单', { since: 1, until: DAY.end }));
  assert.equal(seen[0].since, DAY.end - 31 * 86_400_000);
  assert.ok(seen[0].bots.every(bot => bot.newest && bot.maxRows > 0));
  assert.equal((await service.answerContext(request('alice', '报价单', { since: DAY.end, until: DAY.start }))).status, 'none');
});

test('polling: at most 5 requests a time, answered with the Bearer key; 404 and outages are quiet', async t => {
  const items = Array.from({ length: 7 }, (_, i) => ({ id: i + 1, userId: i % 2 ? 'alice' : 'nobody', query: '报价单', since: DAY.start, until: DAY.end }));
  const { service, calls, logs } = await world(t, { routes: { '/api/host/context-requests': { json: { items: [...items, { id: { bad: 1 } }] } }, '/api/host/context': { json: { ok: true } } } });
  assert.equal(await service.pollOnce(), 5);
  const posts = calls.filter(c => c.path === '/api/host/context');
  assert.deepEqual(posts.map(c => c.body.id), [1, 2, 3, 4, 5]);
  assert.ok(calls.every(c => c.auth === 'Bearer center-secret'));
  assert.deepEqual(posts.map(c => c.body.status), ['failed', 'ok', 'failed', 'ok', 'failed']);
  assert.ok(posts.every(c => Buffer.byteLength(JSON.stringify(c.body)) <= 256 * 1024));
  assert.deepEqual(logs, []);

  // An older help center (404): skipped without a word, and polled again only much later.
  const old = await world(t, { options: { pollMs: 10, firstPollMs: 0, firstDailyMs: 10 ** 9, random: () => 0 } });
  await old.service.start();
  await new Promise(done => setTimeout(done, 100));
  assert.equal(old.calls.filter(c => c.path === '/api/host/context-requests').length, 1);
  assert.deepEqual(old.logs, []);
  await old.service.stop();

  // Unreachable: one line for the whole outage, backing off, one line when it is back.
  let down = true;
  const flaky = await world(t, { options: { pollMs: 5, firstPollMs: 0, firstDailyMs: 10 ** 9, random: () => 0,
    fetchImpl: async () => { if (down) throw new TypeError('fetch failed'); return new Response('{"items":[]}', { status: 200 }); } } });
  await flaky.service.start();
  await new Promise(done => setTimeout(done, 300));
  assert.equal(flaky.logs.length, 1);
  assert.ok(flaky.service.pollFailures >= 2 && flaky.service.pollFailures < 12, String(flaky.service.pollFailures));
  down = false;
  await new Promise(done => setTimeout(done, 400));
  assert.equal(flaky.logs.length, 2);
  await flaky.service.stop();
});

test('daily: sent once per date after 01:30 (+0–10 min), the last 3 days caught up, state survives a restart', async t => {
  const spread = dailySpreadMs('host-a');
  assert.ok(spread >= 0 && spread < 10 * MIN);
  const today = shanghaiDayRange('2026-12-22').start;
  let now = today + 90 * MIN + spread - 1; // just before 01:30 + spread
  const { service, calls, dataDir, options } = await world(t, { routes: { '/api/host/failure-cases': { json: { ok: true } } }, options: { now: () => now } });
  assert.deepEqual(service.dueDates(), ['2026-12-19', '2026-12-20']);
  now += 1;
  assert.deepEqual(service.dueDates(), ['2026-12-19', '2026-12-20', '2026-12-21']);
  assert.equal(await service.runDaily(), true);
  const posts = calls.filter(c => c.path === '/api/host/failure-cases');
  assert.deepEqual(posts.map(c => c.body.date), ['2026-12-19', '2026-12-20', '2026-12-21']);
  // An empty day is still sent.
  assert.deepEqual(posts[0].body.cases, []);
  const day = posts[2].body;
  assert.deepEqual(Object.keys(day).sort(), ['cases', 'date', 'hostVersion', 'stats', 'truncated']);
  assert.equal(day.hostVersion, '');
  assert.deepEqual(day.stats, { users: 3, activeBots: 4, userMessages: 5, failedTurns: 3 });
  assert.deepEqual(day.cases.map(c => [c.userId, c.agentId, c.kind]).sort(),
    [['alice', 'alice-bot', 'turn-error'], ['bob', 'bob-bot', 'turn-error'], [PRIMARY_USER_ID, 'unowned-bot', 'turn-error']]);
  const text = JSON.stringify(day);
  for (const marker of ['MARK-CAROL', 'MARK-ORPHAN', 'MARK-DELETED', 'MARK-STALE', SECRET]) assert.ok(!text.includes(marker), marker);
  const file = join(dataDir, 'help-cases.json');
  assert.equal(statSync(file).mode & 0o777, 0o600);
  assert.deepEqual(Object.keys(JSON.parse(readFileSync(file, 'utf8')).days), ['2026-12-19', '2026-12-20', '2026-12-21']);
  assert.ok(!readFileSync(file, 'utf8').includes('MARK'));
  // Again, and after a restart: nothing more.
  assert.equal(await service.runDaily(), true);
  const again = new HelpCases({ ...options, fetchImpl: center().fetchImpl });
  await again.store.load();
  assert.deepEqual(again.dueDates(), []);
  assert.equal(calls.filter(c => c.path === '/api/host/failure-cases').length, 3);
  // The same date worked out again gives the same keys.
  const keys = day.cases.map(c => c.key).sort();
  assert.deepEqual((await service.buildDaily('2026-12-21')).cases.map(c => c.key).sort(), keys);
  // Four days later only the last three are looked at.
  now += 4 * 86_400_000;
  assert.deepEqual(service.dueDates(), ['2026-12-23', '2026-12-24', '2026-12-25']);
});

test('daily: a failed post is retried later and nothing is remembered; no redactor sends nothing', async t => {
  let status = 500;
  const now = shanghaiDayRange('2026-12-22').start + 3 * 60 * MIN;
  const { service, calls, dataDir, logs } = await world(t, { routes: { '/api/host/failure-cases': () => ({ status, json: {} }) }, options: { now: () => now } });
  assert.equal(await service.runDaily(), false);
  assert.equal(calls.length, 1, 'stops at the first failure');
  assert.equal(logs.length, 1);
  assert.equal(await service.runDaily(), false);
  assert.equal(logs.length, 1, 'one line per outage');
  status = 200;
  assert.equal(await service.runDaily(), true);
  assert.deepEqual(Object.keys(JSON.parse(readFileSync(join(dataDir, 'help-cases.json'), 'utf8')).days), ['2026-12-19', '2026-12-20', '2026-12-21']);

  const closed = await world(t, { routes: { '/api/host/failure-cases': { json: { ok: true } } }, options: { now: () => now, redactor: () => { throw new Error('no key'); } } });
  assert.equal(await closed.service.runDaily(), false);
  assert.deepEqual(closed.calls, []);
  // An older help center: quiet.
  const old = await world(t, { options: { now: () => now } });
  assert.equal(await old.service.runDaily(), false);
  assert.deepEqual(old.logs, []);
});

test('daily: learning, cancelling and the system assistant\'s honest "not found" are not failures; tools are', async t => {
  const { service, hostDataDir, tenants, roster, dataDir } = await world(t, { options: { isSystemAssistant: id => id === 'helper' } });
  writeBot(hostDataDir, 'apprentice', { name: '学徒', entries: [userMessage('l1', T, '你好'), botText('l2', T + 40 * MIN, '学好了')] });
  writeBot(hostDataDir, 'stopped', { name: '被取消', entries: [userMessage('s1', T, '写一篇长文'), botText('s2', T + 45 * MIN, '好')] });
  writeBot(hostDataDir, 'helper', { name: '系统助手', entries: [userMessage('h1', T, '怎么导出'), botText('h2', T + MIN, '帮助文档里没找到这个问题。')] });
  writeBot(hostDataDir, 'tooler', { name: '跑脚本', entries: [userMessage('t1', T, '跑脚本'), botText('t2', T + 5 * MIN, '好了')] });
  writeToolCall(hostDataDir, 'tooler', { turnId: 'turn', toolCallId: 'c1', toolName: 'Shell', at: T + MIN, isError: true, error: `exit 1 ${SECRET}` });
  writeToolCall(hostDataDir, 'tooler', { turnId: 'turn', toolCallId: 'c2', toolName: 'Shell', at: T + 2 * MIN, isError: true, error: 'exit 2' });
  for (const [agentId, owner] of [['apprentice', 'alice'], ['stopped', 'alice'], ['helper', 'alice'], ['tooler', 'bob']]) await tenants.assignAgentOwner(agentId, owner);
  roster.splice(0, roster.length, 'apprentice', 'stopped', 'helper', 'tooler');
  const { writeFileSync, mkdirSync } = await import('node:fs');
  writeFileSync(join(dataDir, 'apprentice-learning.json'), JSON.stringify({ version: 1, bots: { apprentice: { state: 'done', startedAt: T - MIN, finishedAt: T + 39 * MIN } } }));
  mkdirSync(join(dataDir, 'usage'), { recursive: true });
  writeFileSync(join(dataDir, 'usage', `${new Date(T).toISOString().slice(0, 10)}.jsonl`), `${JSON.stringify({ at: new Date(T + 2 * MIN).toISOString(), kind: 'chat', status: 'cancelled', agentId: 'stopped' })}\n`);
  const body = await service.buildDaily('2026-12-21');
  assert.deepEqual(body.cases.map(c => [c.agentId, c.kind]), [['tooler', 'tool-failure']]);
  assert.equal(body.cases[0].userName, '小红');
  assert.ok(!JSON.stringify(body).includes(SECRET));
  assert.equal(body.stats.activeBots, 4);
});

test('every compose file passes ROKBOT_HELP_CASES into the Host container', () => {
  for (const file of ['compose.yaml', 'compose.host.yaml', 'docker-compose.images.yml']) {
    const text = readFileSync(new URL(`../release/${file}`, import.meta.url), 'utf8');
    assert.ok(text.includes('      ROKBOT_HELP_CASES: ${ROKBOT_HELP_CASES:-}\n'), file);
  }
});

test('daily: without the roster nothing is sent (not an empty day), the day is retried and sent once it is back', async t => {
  const now = shanghaiDayRange('2026-12-22').start + 3 * 60 * MIN;
  const { service, calls, dataDir, logs, state, options } = await world(t, { routes: { '/api/host/failure-cases': { json: { ok: true } } }, options: { now: () => now } });
  state.rosterDown = true;
  assert.equal(await service.runDaily(), false);
  await assert.rejects(service.buildDaily('2026-12-21'), { code: 'roster-unavailable' });
  assert.deepEqual(calls, []);
  assert.throws(() => readFileSync(join(dataDir, 'help-cases.json')), { code: 'ENOENT' });
  assert.equal(logs.length, 1);
  assert.match(logs[0], /roster-unavailable/);
  // An odd reply is no roster either.
  const odd = new HelpCases({ ...options, listAgents: async () => 'starting' });
  assert.equal(await odd.runDaily(), false);
  assert.deepEqual(calls, []);
  state.rosterDown = false;
  assert.equal(await service.runDaily(), true);
  const days = calls.filter(c => c.path === '/api/host/failure-cases').map(c => c.body);
  assert.deepEqual(days.map(d => d.date), ['2026-12-19', '2026-12-20', '2026-12-21']);
  assert.equal(days[2].cases.length, 3);
});
