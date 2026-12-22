import assert from 'node:assert/strict';
import test from 'node:test';
import { compileCredentialRedactor, credentialFormats } from '../runtime/vault-redaction.mjs';
import { LEARNING_REPLY } from '../runtime/apprentice-learning.mjs';
import {
  around, boundedDailyBody, buildCase, caseKey, CASE_LIMITS, CONTEXT_LIMITS, contextBody, detectFailures, grams, mergeFailures,
  parseFailureNotice, previousDate, safeTextWith, selectContext, shanghaiDate, shanghaiDayRange, truncate,
} from '../server/help-cases-rules.mjs';
import { normalizeEntry } from '../server/transcript-reader.mjs';
import { botText, failureNotice, userMessage } from './help-cases-fixture.mjs';

const MIN = 60_000;
const DAY = shanghaiDayRange('2026-12-21');
const T = DAY.start + 10 * 60 * MIN; // 10:00 Shanghai
const norm = list => list.map((entry, i) => normalizeEntry(entry, i + 1)).filter(Boolean);
const bot = (agentId = 'bot-1', extra = {}) => ({ agentId, name: '小张', title: '外贸跟单', isGroup: false, ...extra });
const detect = (entries, extra = {}) => detectFailures({ bot: bot(), entries: norm(entries), from: DAY.start, to: DAY.end, now: DAY.end + 60 * MIN, ...extra });
const redact = compileCredentialRedactor([], Object.keys(credentialFormats));
const SECRET = 'ghp_' + 'Z'.repeat(36);

test('Shanghai dates do not depend on the process time zone', () => {
  assert.equal(shanghaiDate(Date.UTC(2026, 11, 21, 15, 59, 59)), '2026-12-21');
  assert.equal(shanghaiDate(Date.UTC(2026, 11, 21, 16, 0, 0)), '2026-12-22');
  assert.deepEqual(shanghaiDayRange('2026-12-22'), { start: Date.UTC(2026, 11, 21, 16), end: Date.UTC(2026, 11, 22, 16) });
  assert.equal(previousDate('2026-03-01'), '2026-02-28');
  assert.equal(previousDate('2026-12-31', -1), '2027-01-01');
  assert.equal(previousDate('2026-12-22', 3), '2026-12-19');
});

test('safeText redacts first and cuts after; no redactor or a failing one sends nothing', () => {
  const safeText = safeTextWith(redact);
  // The secret straddles the cut: cutting first would leave a prefix the detector no longer sees.
  const text = `${'甲'.repeat(10)}${SECRET}${'乙'.repeat(10)}`;
  const out = safeText(text, 30);
  assert.ok(!out.includes('ghp_ZZZZ'), out);
  assert.ok(out.length <= 30);
  assert.match(safeText(`token ${SECRET}`, 1000), /疑似凭证/);
  assert.throws(() => safeTextWith(null), { code: 'redaction-unavailable' });
  assert.throws(() => safeTextWith(() => { throw new Error('vault broken'); })('x', 10), { code: 'redaction-unavailable' });
  assert.throws(() => safeTextWith(() => undefined)('x', 10), { code: 'redaction-unavailable' });
  assert.equal(truncate('a😀b', 2), 'a…'.slice(0, 2));
  assert.equal(truncate('长'.repeat(5), 5), '长'.repeat(5));
  assert.equal(truncate('长'.repeat(6), 5).length, 5);
});

test('grams: Chinese 2/3-grams and words', () => {
  const g = grams('帮我改一下报价单 Excel');
  for (const want of ['报价', '价单', '报价单', 'excel']) assert.ok(g.has(want), want);
  assert.ok(!g.has('一下'));
});

test('turn-error: from the failure notice, with the reason, the details and the request', () => {
  const [found] = detect([userMessage('u1', T, '帮我导出报表'), failureNotice('n1', T + MIN, '模型服务出错了，请稍后再试。', 'HTTP 500')]);
  assert.equal(found.kind, 'turn-error');
  assert.equal(found.reason, '模型服务出错了，请稍后再试。');
  assert.equal(found.detail, 'HTTP 500');
  assert.equal(found.requestIndex, 0);
  assert.deepEqual(parseFailureNotice('⚠️ I couldn\'t reply this time. Network.'), { reason: 'Network.', detail: '' });
});

test('no-reply: 30 minutes without anything; not while learning, not when the person cancelled, not in a group, not for a burst', () => {
  const late = [userMessage('u1', T, '在吗'), botText('b1', T + 31 * MIN, '在')];
  assert.deepEqual(detect(late).map(f => f.kind), ['no-reply']);
  assert.deepEqual(detect([userMessage('u1', T, '在吗'), botText('b1', T + 29 * MIN, '在')]), []);
  assert.deepEqual(detect([userMessage('u1', T, '在吗')]).map(f => [f.kind, f.reason]), [['no-reply', '一直没有回复']]);
  // Still within 30 minutes of "now": not yet.
  assert.deepEqual(detect([userMessage('u1', T, '在吗')], { now: T + 10 * MIN }), []);
  assert.deepEqual(detect(late, { learning: [{ startedAt: T - MIN, finishedAt: T + 15 * MIN }] }), []);
  assert.deepEqual(detect(late, { cancellations: [{ agentId: 'bot-1', at: T + 5 * MIN }] }), []);
  assert.deepEqual(detect(late, { cancellations: [{ agentId: 'other', at: T + 5 * MIN }] }).map(f => f.kind), ['no-reply']);
  assert.deepEqual(detectFailures({ bot: bot('room', { isGroup: true }), entries: norm(late), from: DAY.start, to: DAY.end }), []);
  // Three messages in a row then a reply: one wait, measured from the last.
  assert.deepEqual(detect([userMessage('u1', T, '一'), userMessage('u2', T + 10 * MIN, '二'), userMessage('u3', T + 20 * MIN, '三'), botText('b', T + 40 * MIN, '好')]), []);
  // The learning reply counts as a reply, and is not "gave up".
  assert.deepEqual(detect([userMessage('u1', T, '你好'), botText('b1', T + MIN, LEARNING_REPLY)]), []);
});

test('tool-failure: the same tool failing again and again in one turn with no success afterwards', () => {
  const entries = [userMessage('u1', T, '跑一下脚本'), botText('b1', T + 5 * MIN, '好了')];
  const call = (id, at, isError, turnId = 't1', toolName = 'Shell') => ({ agentId: 'bot-1', turnId, toolCallId: id, toolName, at, isError, cancelled: false, error: isError ? `fail ${id}` : '' });
  const failed = detect(entries, { tools: [call('c1', T + MIN, true), call('c2', T + 2 * MIN, true)] });
  assert.deepEqual(failed.map(f => [f.kind, f.detail]), [['tool-failure', 'fail c2']]);
  assert.match(failed[0].reason, /Shell 连续失败 2 次/);
  assert.deepEqual(detect(entries, { tools: [call('c1', T + MIN, true), call('c2', T + 2 * MIN, true), call('c3', T + 3 * MIN, false)] }), []);
  assert.deepEqual(detect(entries, { tools: [call('c1', T + MIN, true), call('c2', T + 2 * MIN, true, 't2')] }), []);
  assert.deepEqual(detect(entries, { tools: [call('c1', T + MIN, true), { ...call('c2', T + 2 * MIN, true), cancelled: true }] }), []);
  assert.deepEqual(detect(entries, { tools: [{ ...call('c1', T + MIN, true), agentId: 'other' }, { ...call('c2', T + 2 * MIN, true), agentId: 'other' }] }), []);
});

test('gave-up: the Bot says it cannot; the system assistant honestly not finding it in the help is not one', () => {
  assert.deepEqual(detect([userMessage('u1', T, '帮我订机票'), botText('b1', T + MIN, '抱歉，我无法访问这个网站，做不到。')]).map(f => f.kind), ['gave-up']);
  const notFound = [userMessage('u1', T, '怎么导出'), botText('b1', T + MIN, '帮助文档里没找到这个问题，可以点左下角头像 → 我要反馈/吐槽。')];
  assert.deepEqual(detect(notFound, { isSystemAssistant: true }), []);
  assert.deepEqual(detect([userMessage('u1', T, '怎么导出'), botText('b1', T + MIN, '帮助知识库暂时连不上，没能找到。')], { isSystemAssistant: true }), []);
  assert.deepEqual(detect([userMessage('u1', T, '帮我总结'), botText('b1', T + MIN, '总结如下：一切顺利。')]), []);
});

test('repeated: the same request again soon, or "that is wrong / useless"', () => {
  const same = [userMessage('u1', T, '把上周的销售报表发给我'), botText('b1', T + MIN, '发了'), userMessage('u2', T + 5 * MIN, '把上周的销售报表发给我'), botText('b2', T + 6 * MIN, '再发一次')];
  assert.deepEqual(detect(same).map(f => f.kind), ['repeated']);
  assert.deepEqual(detect([...same.slice(0, 2), userMessage('u2', T + 20 * MIN, '把上周的销售报表发给我'), botText('b2', T + 21 * MIN, '好')]), []);
  assert.deepEqual(detect([userMessage('u1', T, '改一下标题'), botText('b1', T + MIN, '改好了'), userMessage('u2', T + 2 * MIN, '不对，还是不行'), botText('b2', T + 3 * MIN, '再试')]).map(f => [f.kind, f.requestIndex]), [['repeated', 0]]);
  assert.deepEqual(detect([userMessage('u1', T, '好的'), botText('b1', T + MIN, '嗯'), userMessage('u2', T + 2 * MIN, '谢谢'), botText('b2', T + 3 * MIN, '不客气')]), []);
  // Group activity: people talking among themselves is not a failure.
  const room = bot('room', { isGroup: true });
  assert.deepEqual(detectFailures({ bot: room, from: DAY.start, to: DAY.end, entries: norm([userMessage('u1', T, '大家早'), userMessage('u2', T + MIN, '早上好'), botText('b', T + 2 * MIN, '早', { author: { id: 'x', name: '小王' } })]) }), []);
});

test('merging: the same Bot and kind close together become one case with a count', () => {
  const f = (kind, at, agentId = 'bot-1') => ({ kind, agentId, at, triggerId: `${kind}-${at}`, detail: `d${at}` });
  const merged = mergeFailures([f('turn-error', T), f('turn-error', T + 10 * MIN), f('turn-error', T + 20 * MIN), f('turn-error', T + 60 * MIN), f('no-reply', T + 5 * MIN), f('turn-error', T + MIN, 'bot-2')]);
  assert.deepEqual(merged.map(c => [c.agentId, c.kind, c.count, c.startedAt, c.endedAt]), [
    ['bot-1', 'turn-error', 3, T, T + 20 * MIN], ['bot-2', 'turn-error', 1, T + MIN, T + MIN], ['bot-1', 'no-reply', 1, T + 5 * MIN, T + 5 * MIN], ['bot-1', 'turn-error', 1, T + 60 * MIN, T + 60 * MIN]]);
  assert.equal(merged[0].lastDetail, `d${T + 20 * MIN}`);
  assert.equal(caseKey('2026-12-21', merged[0]), caseKey('2026-12-21', { ...merged[0] }));
  assert.notEqual(caseKey('2026-12-21', merged[0]), caseKey('2026-12-22', merged[0]));
});

test('a daily case: at most 8 snippets of at most 600 characters, request at most 500, all redacted', () => {
  const entries = norm([
    ...Array.from({ length: 12 }, (_, i) => userMessage(`p${i}`, T - (20 - i) * MIN, `之前的话 ${i}`)),
    userMessage('u1', T, `请${'导'.repeat(700)} ${SECRET}`), failureNotice('n1', T + MIN, '出错了。', `key=${SECRET}`),
    ...Array.from({ length: 10 }, (_, i) => botText(`a${i}`, T + (2 + i) * MIN, `${'后'.repeat(700)}${i}`)),
  ]);
  const [item] = mergeFailures(detectFailures({ bot: bot(), entries, from: DAY.start, to: DAY.end }).filter(f => f.kind === 'turn-error'));
  const built = buildCase({ date: '2026-12-21', item, bot: bot(), user: { id: 'alice', name: '小明' }, entries, safeText: safeTextWith(redact) });
  assert.equal(built.snippets.length, CASE_LIMITS.snippets);
  assert.ok(built.snippets.every(s => s.text.length <= CASE_LIMITS.snippetChars));
  assert.ok(built.request.length <= CASE_LIMITS.requestChars);
  assert.ok(built.snippets.some(s => s.who === 'event'));
  assert.ok(built.snippets.some(s => s.at === T), 'the request is kept in');
  assert.ok(!JSON.stringify(built).includes(SECRET));
  assert.deepEqual(Object.keys(built).sort(), ['agentId', 'botName', 'botTitle', 'count', 'detail', 'endedAt', 'key', 'kind', 'reason', 'request', 'snippets', 'startedAt', 'userId', 'userName'].sort());
});

test('the daily body: at most 100 cases in kind order and at most 1 MB, then truncated', () => {
  const kinds = ['repeated', 'gave-up', 'tool-failure', 'no-reply', 'turn-error'];
  const cases = Array.from({ length: 150 }, (_, i) => ({ key: `k${i}`, kind: kinds[i % 5], startedAt: T + i, snippets: [] }));
  const body = boundedDailyBody({ date: '2026-12-21', hostVersion: '', truncated: false, stats: {}, cases });
  assert.equal(body.cases.length, CASE_LIMITS.cases);
  assert.equal(body.truncated, true);
  assert.deepEqual([...new Set(body.cases.map(c => c.kind))], ['turn-error', 'no-reply', 'tool-failure', 'gave-up']);
  const big = Array.from({ length: 100 }, (_, i) => ({ key: `k${i}`, kind: 'turn-error', startedAt: T + i, snippets: Array.from({ length: 8 }, () => ({ at: T, who: 'user', text: '\u0001'.repeat(600) })) }));
  const bounded = boundedDailyBody({ date: '2026-12-21', hostVersion: '', truncated: false, stats: {}, cases: big });
  assert.ok(Buffer.byteLength(JSON.stringify(bounded)) <= CASE_LIMITS.bodyBytes);
  assert.ok(bounded.cases.length < 100 && bounded.truncated);
  assert.equal(boundedDailyBody({ date: 'd', hostVersion: '', truncated: false, stats: {}, cases: [] }).truncated, false);
});

const source = (agentId, name, list, failures = []) => ({ bot: bot(agentId, { name }), entries: norm(list), failures });

test('selectContext: Chinese overlap finds the passage, the named Bot and nearby errors weigh more, sorted by time', () => {
  const quote = source('bot-1', '小张', [
    userMessage('a1', T, '今天天气不错'), botText('a2', T + MIN, '是的'),
    userMessage('a3', T + 60 * MIN, '帮我把报价单的汇率改成7.2'), botText('a4', T + 61 * MIN, '好的，报价单已经更新'),
    userMessage('a5', T + 62 * MIN, '谢谢'),
  ]);
  const other = source('bot-2', '小王', [userMessage('b1', T, '帮我写周报'), botText('b2', T + MIN, '周报写好了')]);
  const { bots, truncated } = selectContext({ query: '报价单的汇率一直不对', sources: [other, quote], until: T + 120 * MIN });
  assert.equal(truncated, false);
  assert.deepEqual(bots.map(b => b.source.bot.agentId), ['bot-1']);
  const picked = bots[0].picks.map(p => bots[0].source.entries[p.index].id);
  assert.ok(picked.includes('a3') && picked.includes('a4'));
  assert.deepEqual(picked, [...picked].sort((x, y) => quote.entries.findIndex(e => e.id === x) - quote.entries.findIndex(e => e.id === y)));
  // Naming a Bot with nothing else in common brings its latest exchange.
  const named = selectContext({ query: '小王怎么了', sources: [other, quote], until: T + 120 * MIN });
  assert.deepEqual(named.bots.map(b => b.source.bot.agentId), ['bot-2']);
  // Nothing in common: nothing.
  assert.deepEqual(selectContext({ query: '火星探测器', sources: [other, quote], until: T }).bots, []);
  // "It errors" finds the failure notice.
  const failing = source('bot-3', '小李', [userMessage('c1', T, '导出'), failureNotice('c2', T + MIN)], [{ at: T + MIN }]);
  assert.deepEqual(selectContext({ query: '老是报错', sources: [other, failing], until: T + 5 * MIN }).bots.map(b => b.source.bot.agentId), ['bot-3']);
});

test('the context answer: at most 6 Bots, 40 snippets of 1000 characters, 20 failures, reason 200, detail 500, 256 KB', () => {
  const sources = Array.from({ length: 9 }, (_, b) => source(`bot-${b}`, `机器人${b}`,
    Array.from({ length: 30 }, (_, i) => (i % 2 ? botText(`b${b}-${i}`, T + i * MIN, `报价单回复${'长'.repeat(1200)}`) : userMessage(`u${b}-${i}`, T + i * MIN, `报价单问题 ${i}`)))));
  const selection = selectContext({ query: '报价单', sources, until: T + 60 * MIN });
  assert.ok(selection.bots.length <= CONTEXT_LIMITS.bots);
  assert.equal(selection.truncated, true);
  const failures = Array.from({ length: 30 }, (_, i) => ({ at: T + i, startedAt: T + i, agentId: 'bot-0', botName: '机器人0', kind: 'turn-error', count: 2, reason: '因'.repeat(300), detail: '细'.repeat(900) }));
  const body = contextBody({ id: 7, selection, failures, safeText: safeTextWith(redact) });
  assert.equal(body.status, 'ok');
  assert.equal(body.truncated, true);
  assert.ok(body.bots.length <= 6);
  assert.ok(body.bots.reduce((n, b) => n + b.snippets.length, 0) <= 40);
  assert.ok(body.bots.every(b => b.snippets.every(s => s.text.length <= 1000 && ['user', 'bot', 'event'].includes(s.who))));
  assert.ok(body.bots.every(b => b.snippets.every((s, i, all) => i === 0 || all[i - 1].at <= s.at)));
  assert.equal(body.failures.length, 20);
  assert.ok(body.failures.every(f => f.reason.length <= 200 && f.detail.length <= 500));
  assert.ok(Buffer.byteLength(JSON.stringify(body)) <= CONTEXT_LIMITS.bodyBytes);
  // Text that escapes to six bytes per character pushes past 256 KB: the least relevant go first.
  const heavy = sources.map(s => ({ ...s, entries: s.entries.map(e => ({ ...e, text: `报价单${'\u0001'.repeat(990)}` })) }));
  const heavyBody = contextBody({ id: 8, selection: selectContext({ query: '报价单', sources: heavy, until: T + 60 * MIN }), failures, safeText: safeTextWith(redact) });
  assert.ok(Buffer.byteLength(JSON.stringify(heavyBody)) <= CONTEXT_LIMITS.bodyBytes);
  assert.equal(heavyBody.truncated, true);
});

test('around keeps the request in and skips silent tool entries', () => {
  const entries = norm([userMessage('u', T, '请求'), botText('b1', T + 1, '一'), { kind: 'tool-call', id: 't', status: 'failed', name: 'Shell', timestampMs: T + 2 }, botText('b2', T + 3, '二'), failureNotice('n', T + 4)]);
  const idx = around(entries, 4, 3, 0);
  assert.ok(idx.includes(0) && idx.includes(4));
  assert.ok(idx.every(i => entries[i].type !== 'tool'));
});
