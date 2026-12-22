// End to end: the real Host service, a fake help center asking for a person's conversation context
// and taking the daily failure cases (help-cases.mjs), over HTTP with the Host's key.
import assert from 'node:assert/strict';
import { existsSync } from 'node:fs';
import { dirname, join } from 'node:path';
import test from 'node:test';
import { fileURLToPath } from 'node:url';
import { PRIMARY_USER_ID } from '../server/tenants.mjs';
import { botText, failureNotice, userMessage, writeBot } from './help-cases-fixture.mjs';
import { helpHost, SECRET } from './help-host-fixture.mjs';

const HERE = dirname(fileURLToPath(import.meta.url));
const skip = existsSync(join(HERE, '../server/node_modules/ws')) ? false : 'host/server/node_modules not installed';
const MINE = 'aaaaaaaa-1111-4111-8111-111111111111';
const THEIRS = 'bbbbbbbb-2222-4222-8222-222222222222';
const DELETED = 'cccccccc-3333-4333-8333-333333333333';
const TOKEN = 'ghp_' + 'Q'.repeat(36);

test('help cases over HTTP: a context request is answered with the account\'s own Bots, the daily cases are posted', { skip }, async t => {
  const now = Date.now();
  let asked = 0;
  const requests = [{ id: 31, userId: PRIMARY_USER_ID, query: '报价单的汇率为什么老是出错', since: now - 7 * 86_400_000, until: now },
    { id: 32, userId: 'nobody-here', query: '报价单', since: now - 86_400_000, until: now }];
  const host = await helpHost(t, {
    centerReply: (method, path, body) => {
      if (method === 'GET' && path === '/api/host/context-requests') return { json: { items: asked++ === 0 ? requests : [] } };
      if (method === 'POST' && path === '/api/host/context') return body?.id === 31 || body?.id === 32 ? { json: { ok: true } } : { status: 404, json: {} };
      if (method === 'POST' && path === '/api/host/failure-cases') return { json: { ok: true } };
      return undefined;
    },
    serverOptions: { helpCasesOptions: { start: false, firstPollMs: 0, firstDailyMs: 0, random: () => 0 } },
  });
  const { server, admin, centerCalls, dataDir } = host;
  const hostDataDir = join(dataDir, 'host-data');
  const at = now - 3 * 3_600_000;
  writeBot(hostDataDir, MINE, { name: '小李', title: '外贸跟单', entries: [
    userMessage('m1', at, `帮我把报价单的汇率改成7.2，账号 token ${TOKEN}`),
    failureNotice('m2', at + 60_000, '模型服务出错了，请稍后再试。', 'HTTP 502'),
    userMessage('m3', at + 120_000, '报价单的汇率还是不对'),
    botText('m4', at + 180_000, '报价单已经改好了'),
  ] });
  const bob = await admin('POST', '/admin/api/users', { username: 'bob', password: 'bob-password-123', role: 'member' });
  writeBot(hostDataDir, THEIRS, { name: '小王', entries: [userMessage('o1', at, '报价单 汇率 BOB-ONLY'), failureNotice('o2', at + 60_000)] });
  host.agents.push({ id: THEIRS, name: '小王' });
  await server.tenants.assignAgentOwner(THEIRS, bob.json.user.id);
  // Left behind by a deletion: its directory is there, the runtime's roster no longer lists it.
  writeBot(hostDataDir, DELETED, { name: 'New Agent', entries: [userMessage('d1', at, '报价单 汇率 DELETED-ONLY'), failureNotice('d2', at + 60_000)] });
  // MINE has no ownership record (or only the one the Host gives legacy Bots): the primary account's.
  assert.ok([null, PRIMARY_USER_ID].includes(server.tenants.ownerOf(MINE)));

  await server.helpCases.start();
  const posted = path => centerCalls.filter(([method, p]) => method === 'POST' && p === path);
  for (let i = 0; i < 200 && (posted('/api/host/context').length < 2 || posted('/api/host/failure-cases').length < 2); i++) await new Promise(done => setTimeout(done, 25));

  const [[, , auth, answer], [, , , unknown]] = posted('/api/host/context');
  assert.equal(auth, `Bearer ${SECRET}`);
  assert.equal(answer.id, 31);
  assert.equal(answer.status, 'ok');
  assert.deepEqual(answer.bots.map(b => [b.agentId, b.name, b.title]), [[MINE, '小李', '外贸跟单']]);
  assert.ok(answer.bots[0].snippets.some(s => s.who === 'event'));
  assert.ok(answer.failures.some(f => f.agentId === MINE && f.kind === 'turn-error' && f.botName === '小李'));
  assert.ok(answer.failures.every(f => f.agentId === MINE));
  const text = JSON.stringify(answer);
  assert.ok(!text.includes(TOKEN) && !text.includes('BOB-ONLY') && !text.includes(THEIRS) && !text.includes('DELETED-ONLY') && !text.includes(DELETED));
  assert.ok(host.coreCalls.some(([method]) => method === 'listAgents'));
  assert.deepEqual(unknown, { id: 32, status: 'failed', error: 'user-not-found', truncated: false, bots: [], failures: [] });
  assert.ok(centerCalls.every(([, , authorization]) => authorization === `Bearer ${SECRET}`));

  // The daily report: every due date of the last three, each once.
  const days = posted('/api/host/failure-cases').map(([, , , body]) => body);
  assert.ok(days.length >= 2, String(days.length));
  assert.equal(new Set(days.map(d => d.date)).size, days.length);
  assert.ok(days.every(d => Array.isArray(d.cases) && d.stats && typeof d.hostVersion === 'string'));
  assert.ok(!JSON.stringify(days).includes(TOKEN) && !JSON.stringify(days).includes('DELETED-ONLY'));
  // Nothing new for devices: the feature has no route of its own.
  const token = await host.pair(PRIMARY_USER_ID);
  for (const path of ['/api/host/context', '/local/help/cases', '/internal/help/cases'])
    assert.notEqual((await host.device(token, 'POST', path, {})).status, 200, path);
  await server.helpCases.stop();
});
