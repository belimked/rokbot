import assert from 'node:assert/strict';
import { existsSync } from 'node:fs';
import { readFile } from 'node:fs/promises';
import { dirname, join } from 'node:path';
import test from 'node:test';
import { fileURLToPath } from 'node:url';
import { PRIMARY_USER_ID } from '../server/tenants.mjs';
import { helpHost, INTERNAL, SECRET } from './help-host-fixture.mjs';

const HERE = dirname(fileURLToPath(import.meta.url));
const skip = existsSync(join(HERE, '../server/node_modules/ws')) ? false : 'host/server/node_modules not installed';

const settle = async (server, check) => {
  for (let i = 0; i < 100; i++) { await server.systemAssistants.reconcile(); if (check()) return; await new Promise(done => setTimeout(done, 20)); }
  assert.fail('not settled');
};

test('system assistants over HTTP: made per account, protected on every device path, alone in searching help', { skip }, async t => {
  const host = await helpHost(t);
  const { server, admin, pair, device, origin } = host;
  await settle(server, () => Boolean(server.systemAssistants.agentFor(PRIMARY_USER_ID)));
  const mine = server.systemAssistants.agentFor(PRIMARY_USER_ID);
  assert.equal(server.tenants.ownerOf(mine), PRIMARY_USER_ID);

  // A new account gets one right away.
  const bob = await admin('POST', '/admin/api/users', { username: 'bob', password: 'bob-password-123', role: 'member' });
  assert.equal(bob.status, 201);
  await settle(server, () => Boolean(server.systemAssistants.agentFor(bob.json.user.id)));
  const bobs = server.systemAssistants.agentFor(bob.json.user.id);
  assert.equal(server.tenants.ownerOf(bobs), bob.json.user.id);
  const map = JSON.parse(await readFile(join(host.dataDir, 'system-assistants.json'), 'utf8'));
  assert.deepEqual(Object.keys(map.users).sort(), [PRIMARY_USER_ID, bob.json.user.id].sort());

  const adminToken = await pair(PRIMARY_USER_ID), bobToken = await pair(bob.json.user.id);
  // Not even an administrator deletes it.
  for (const [token, id] of [[adminToken, mine], [bobToken, bobs]]) {
    const refused = await device(token, 'POST', '/api/deleteAgents', { ids: [id] });
    assert.equal(refused.status, 403);
    assert.equal(refused.json.error, '系统助手不能删除');
  }
  const rename = await device(bobToken, 'POST', '/api/updateAgent', { id: bobs, profile: { name: '小助手' } });
  assert.equal(rename.status, 403);
  assert.equal((await device(bobToken, 'POST', '/api/updateAgent', { id: bobs, profile: { name: '系统助手', title: '系统助手' } })).status, 200);
  const intent = await device(bobToken, 'POST', '/local/app-intents/UpdateGrokBotAgent', { id: bobs, title: '客服' });
  assert.equal(intent.status, 403);
  assert.ok(!host.coreCalls.some(([method, body]) => method === 'deleteAgents' && body.ids?.includes(bobs)));

  // The clients learn which member it is (no delete entry).
  const features = await device(bobToken, 'GET', '/local/features');
  assert.deepEqual(features.json.interface.systemAssistants, [bobs]);

  // search_help goes through the Host service, for a system assistant only.
  const search = async (agentId, token = INTERNAL) => {
    const res = await fetch(`${origin}/internal/help/search`, { method: 'POST', headers: { authorization: `Bearer ${token}`, 'content-type': 'application/json' },
      body: JSON.stringify({ agentId, query: '怎么招学徒', limit: 3 }) });
    return { status: res.status, json: await res.json().catch(() => null) };
  };
  const found = await search(bobs);
  assert.equal(found.status, 200);
  assert.deepEqual(found.json.items, [{ title: '怎么招学徒', text: '点 ＋ → 招一个学徒', source: 'kb/hire.md', score: 0.8 }]);
  const [, path, auth, body] = host.centerCalls.find(([, p]) => p === '/api/kb/search');
  assert.equal(path, '/api/kb/search');
  assert.equal(auth, `Bearer ${SECRET}`);
  assert.deepEqual(body, { query: '怎么招学徒', limit: 3, userId: bob.json.user.id });
  assert.equal((await search('aaaaaaaa-1111-4111-8111-111111111111')).status, 403);
  assert.equal((await search(bobs, 'x'.repeat(40))).status, 401);

  // It does not count toward the account's limit of members.
  await admin('PATCH', `/admin/api/users/${bob.json.user.id}`, { policy: { permissions: { maxBots: 1 } } });
  assert.equal((await device(bobToken, 'POST', '/api/createAgent', { name: '学徒' })).status, 200);

  // Deleting the account takes its assistant with it.
  assert.equal((await admin('DELETE', `/admin/api/users/${bob.json.user.id}`)).status, 200);
  assert.ok(host.coreCalls.some(([method, b]) => method === 'deleteAgents' && b.ids?.includes(bobs)));
  assert.equal(server.systemAssistants.agentFor(bob.json.user.id), null);
});

test('without the help center there is no system assistant and no help search', { skip }, async t => {
  const host = await helpHost(t, { helpEnv: {} });
  await host.server.systemAssistants.reconcile();
  assert.equal(host.server.systemAssistants.ids().size, 0);
  assert.ok(!host.coreCalls.some(([method]) => method === 'importLocalSharedBot'));
  const res = await fetch(`${host.origin}/internal/help/search`, { method: 'POST', headers: { authorization: `Bearer ${INTERNAL}`, 'content-type': 'application/json' },
    body: JSON.stringify({ agentId: 'x', query: 'q' }) });
  assert.equal(res.status, 403);
});

test('"Feedback": a signed window address for the device\'s own account, and its unread replies', { skip }, async t => {
  const { helpTicketSignature } = await import('../server/help-center.mjs');
  const host = await helpHost(t);
  const { admin, pair, device } = host;
  const bob = await admin('POST', '/admin/api/users', { username: 'bob', displayName: '小明', password: 'bob-password-123', role: 'member' });
  const bobToken = await pair(bob.json.user.id), adminToken = await pair(PRIMARY_USER_ID);
  const before = Math.floor(Date.now() / 1000);
  const reply = await device(bobToken, 'GET', '/local/help/ticket');
  assert.equal(reply.status, 200);
  const url = new URL(reply.json.url);
  assert.equal(`${url.origin}${url.pathname}`, 'https://help.example.com/w/');
  const [payload, sig] = url.searchParams.get('t').split('.');
  assert.equal(helpTicketSignature(SECRET, payload), sig);
  const claims = JSON.parse(Buffer.from(payload, 'base64url').toString('utf8'));
  assert.deepEqual(Object.keys(claims), ['v', 'h', 'u', 'n', 'r', 'iat', 'exp']);
  assert.equal(claims.h, 'vm-61');
  assert.equal(claims.u, bob.json.user.id);
  assert.equal(claims.n, bob.json.user.displayName || 'bob');
  assert.equal(claims.r, 'member');
  assert.ok(claims.iat >= before && claims.exp === claims.iat + 600);
  const adminClaims = JSON.parse(Buffer.from(new URL((await device(adminToken, 'GET', '/local/help/ticket')).json.url).searchParams.get('t').split('.')[0], 'base64url'));
  assert.equal(adminClaims.r, 'admin');

  assert.deepEqual((await device(adminToken, 'GET', '/local/help/unread')).json, { unread: 2 });
  assert.deepEqual((await device(bobToken, 'GET', '/local/help/unread')).json, { unread: 0 });
  assert.ok(host.centerCalls.some(([method, path, auth]) => method === 'GET' && path === `/api/host/unread?user=${PRIMARY_USER_ID}` && auth === `Bearer ${SECRET}`));
  assert.equal((await fetch(`${host.origin}/local/help/ticket`)).status, 401, 'a signed-in device only');
});

test('"Feedback" without the help center, or without its public address: 404; a center that fails: no unread', { skip }, async t => {
  const off = await helpHost(t, { helpEnv: {} });
  const token = await off.pair(PRIMARY_USER_ID);
  for (const path of ['/local/help/ticket', '/local/help/unread']) assert.equal((await off.device(token, 'GET', path)).status, 404);
  const noPublic = await helpHost(t, { helpEnv: { ROKBOT_HELP_API_URL: 'http://127.0.0.1:9', ROKBOT_HELP_HOST_ID: 'vm-61', ROKBOT_HELP_SECRET: SECRET } });
  assert.equal((await noPublic.device(await noPublic.pair(PRIMARY_USER_ID), 'GET', '/local/help/ticket')).status, 404);
  const down = await helpHost(t, { centerDown: true });
  assert.deepEqual((await down.device(await down.pair(PRIMARY_USER_ID), 'GET', '/local/help/unread')).json, { unread: 0 });
});
