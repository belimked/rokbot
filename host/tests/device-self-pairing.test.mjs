// 「添加新设备」: a signed-in device makes a pairing code for its own account
// (host/server/device-self-pairing.mjs, docs/client-ux-v2.md §18).
import assert from 'node:assert/strict';
import { existsSync } from 'node:fs';
import { mkdtemp, rm } from 'node:fs/promises';
import http from 'node:http';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import test from 'node:test';
import { canAddDevices, SELF_PAIRING_OFF } from '../server/device-self-pairing.mjs';
import { PRIMARY_USER_ID } from '../server/tenants.mjs';

const skip = existsSync(new URL('../server/node_modules/ws/package.json', import.meta.url)) ? false : 'run npm ci --prefix host/server';

async function selfPairingHost(t, { pairingMs, limit } = {}) {
  const { createSelfHostServer } = await import('../server/index.mjs');
  const dataDir = await mkdtemp(join(tmpdir(), 'rokbot-self-pairing-'));
  const core = http.createServer((_req, res) => { res.writeHead(200, { 'content-type': 'application/json' }); res.end('null'); });
  await new Promise(done => core.listen(0, '127.0.0.1', done));
  const coreUrl = `http://127.0.0.1:${core.address().port}`;
  const server = await createSelfHostServer({ dataDir, hostUrl: coreUrl, vncUrl: coreUrl, forkVncUrl: coreUrl, internalToken: 's'.repeat(40),
    ...(pairingMs ? { authOptions: { pairingMs } } : {}), ...(limit ? { selfPairingLimit: limit } : {}) });
  await server.start(0, '127.0.0.1');
  t.after(async () => {
    await server.close();
    core.closeAllConnections?.();
    await new Promise(done => core.close(done));
    await rm(dataDir, { recursive: true, force: true, maxRetries: 5 });
  });
  const origin = `http://127.0.0.1:${server.server.address().port}`;
  const setup = await fetch(`${origin}/admin/api/setup`, { method: 'POST', headers: { 'content-type': 'application/json', 'x-rokbot-csrf': '1', origin },
    body: JSON.stringify({ setupKey: server.auth.setupKey, password: 'admin-password-123' }) });
  assert.equal(setup.status, 200);
  const cookie = setup.headers.get('set-cookie').split(';')[0];
  const admin = async (method, path, body) => {
    const res = await fetch(`${origin}${path}`, { method, headers: { cookie, ...(method !== 'GET' ? { 'x-rokbot-csrf': '1', origin } : {}),
      ...(body !== undefined ? { 'content-type': 'application/json' } : {}) }, ...(body !== undefined ? { body: JSON.stringify(body) } : {}) });
    return { status: res.status, json: await res.json().catch(() => null) };
  };
  const redeem = async (pairingKey, deviceName = 'New Mac') => {
    const res = await fetch(`${origin}/connect/pair`, { method: 'POST', headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ pairingKey, deviceName, platform: 'desktop' }) });
    return { status: res.status, json: await res.json().catch(() => null) };
  };
  const pair = async (userId, deviceName = `${userId} Mac`) => {
    const key = await admin('POST', '/admin/api/pairing-keys', { userId });
    const { json } = await redeem(key.json.pairingKey, deviceName);
    return { token: json.token, id: json.deviceId };
  };
  const device = async (token, method, path, body) => {
    const res = await fetch(`${origin}${path}`, { method, headers: { authorization: `Bearer ${token}`, ...(body !== undefined ? { 'content-type': 'application/json' } : {}) },
      ...(body !== undefined ? { body: JSON.stringify(body) } : {}) });
    return { status: res.status, json: await res.json().catch(() => null) };
  };
  const member = async username => (await admin('POST', '/admin/api/users', { username, password: `${username}-password-123`, role: 'member' })).json.user.id;
  return { server, origin, admin, redeem, pair, device, member };
}

test('a device makes a code for its own account only; the new device records who added it', { skip }, async t => {
  const { server, origin, admin, redeem, pair, device, member } = await selfPairingHost(t);
  const bobId = await member('bob');
  const bob = await pair(bobId, 'Bob Mac');
  const root = await pair(PRIMARY_USER_ID, 'Admin Mac');

  assert.deepEqual((await device(bob.token, 'GET', '/local/pairing-codes')).json, { available: true, serverUrl: origin, webUrl: null });
  // Naming another account is refused, not quietly changed.
  for (const userId of [PRIMARY_USER_ID, 'carol', '']) {
    const refused = await device(bob.token, 'POST', '/local/pairing-codes', { userId });
    assert.equal(refused.status, 403, userId);
    assert.equal(refused.json.error, '只能给自己的账号添加设备');
  }
  assert.equal((await device(bob.token, 'POST', '/local/pairing-codes', { userId: bobId })).status, 201, 'its own id is fine');
  const made = await device(bob.token, 'POST', '/local/pairing-codes', {});
  assert.equal(made.status, 201);
  assert.match(made.json.pairingKey, /^[A-Z2-9]{6}$/);
  assert.ok(made.json.ttlSeconds > 290 && made.json.ttlSeconds <= 300);
  assert.equal(made.json.serverUrl, origin);
  const stored = server.auth.store.value.pairing.filter(item => item.createdByDevice === bob.id);
  assert.equal(stored.length, 1, 'one code per device: the one made just before ended');
  assert.equal(stored[0].userId, bobId);
  assert.ok(!JSON.stringify(server.auth.store.value.pairing).includes(made.json.pairingKey), 'only its hash is kept');

  // Only the device that made it reads its state.
  assert.equal((await device(bob.token, 'GET', `/local/pairing-codes/${made.json.id}`)).json.status, 'pending');
  assert.equal((await device(root.token, 'GET', `/local/pairing-codes/${made.json.id}`)).status, 404);
  assert.equal((await device(bob.token, 'GET', '/local/pairing-codes/not-an-id')).status, 404);

  // Used once, by a device of bob's account, with bob's role and the lowest pairing kind.
  const paired = await redeem(made.json.pairingKey, 'Bob Phone');
  assert.equal(paired.status, 201);
  assert.equal(paired.json.user.id, bobId);
  assert.equal(paired.json.user.role, 'member');
  const added = server.auth.device(paired.json.deviceId);
  assert.equal(added.pairedWith, 'pairing-key');
  assert.deepEqual(added.addedBy, { deviceId: bob.id });
  assert.equal((await device(bob.token, 'GET', `/local/pairing-codes/${made.json.id}`)).json.status, 'used');
  assert.equal((await device(paired.json.token, 'GET', `/local/pairing-codes/${made.json.id}`)).status, 404, 'not even the new device');
  assert.equal((await redeem(made.json.pairingKey, 'Third')).status, 401, 'one use');

  // An administrator's device adds one for the administrator; the admin page tells who added it.
  const own = await device(root.token, 'POST', '/local/pairing-codes', {});
  const rootPhone = await redeem(own.json.pairingKey, 'Admin Phone');
  assert.equal(rootPhone.json.user.role, 'admin');
  const listed = (await admin('GET', '/admin/api/status')).json.devices;
  assert.deepEqual(listed.find(item => item.id === rootPhone.json.deviceId).addedBy, { deviceId: root.id });
  assert.equal(listed.find(item => item.id === root.id).addedBy, null);
  // A device paired with a code that was not made by a device has no "added by".
  assert.equal(server.auth.device(bob.id).addedBy, null);
});

test('a new code ends the one before; a code expires', { skip }, async t => {
  const { redeem, pair, device, member } = await selfPairingHost(t, { pairingMs: 400 });
  const bob = await pair(await member('bob'));
  const first = (await device(bob.token, 'POST', '/local/pairing-codes', {})).json;
  const second = (await device(bob.token, 'POST', '/local/pairing-codes', {})).json;
  assert.equal((await device(bob.token, 'GET', `/local/pairing-codes/${first.id}`)).json.status, 'expired');
  assert.equal((await redeem(first.pairingKey)).status, 401);
  assert.equal((await device(bob.token, 'GET', `/local/pairing-codes/${second.id}`)).json.status, 'pending');
  await new Promise(done => setTimeout(done, 500));
  assert.equal((await device(bob.token, 'GET', `/local/pairing-codes/${second.id}`)).json.status, 'expired');
  assert.equal((await redeem(second.pairingKey)).status, 401);
});

test('tries are limited per device and per account, with a clear message', { skip }, async t => {
  const { pair, device, member } = await selfPairingHost(t, { limit: { count: 3, windowMs: 60_000 } });
  const bobId = await member('bob'), carolId = await member('carol');
  const bobMac = await pair(bobId), bobPc = await pair(bobId, 'Bob PC'), carol = await pair(carolId);
  for (let i = 0; i < 3; i++) assert.equal((await device(bobMac.token, 'POST', '/local/pairing-codes', {})).status, 201);
  const refused = await device(bobMac.token, 'POST', '/local/pairing-codes', {});
  assert.equal(refused.status, 429);
  assert.equal(refused.json.error, '生成配对码太频繁了，请 1 分钟后再试');
  assert.equal((await device(bobPc.token, 'POST', '/local/pairing-codes', {})).status, 429, 'the same account from another device');
  assert.equal((await device(carol.token, 'POST', '/local/pairing-codes', {})).status, 201, 'another account is not affected');
});

test('revoking the device or disabling the account ends its unused codes', { skip }, async t => {
  const { server, admin, redeem, pair, device, member } = await selfPairingHost(t);
  const bobId = await member('bob');
  const bob = await pair(bobId), bobPc = await pair(bobId, 'Bob PC');

  // The device revokes itself.
  const code = (await device(bob.token, 'POST', '/local/pairing-codes', {})).json;
  assert.equal((await device(bob.token, 'POST', '/local/device/revoke')).status, 200);
  assert.ok(!server.auth.store.value.pairing.some(item => item.id === code.id));
  assert.equal((await redeem(code.pairingKey)).status, 401);

  // Revoked by any other path (a duplicate replaced on pairing): the code no longer pairs.
  const other = (await device(bobPc.token, 'POST', '/local/pairing-codes', {})).json;
  await server.auth.store.mutate(state => { state.devices.find(item => item.id === bobPc.id).revokedAt = new Date().toISOString(); });
  assert.ok(server.auth.store.value.pairing.some(item => item.id === other.id));
  assert.equal((await redeem(other.pairingKey)).status, 401);

  // The account is disabled.
  const carolId = await member('carol');
  const carol = await pair(carolId);
  const carolCode = (await device(carol.token, 'POST', '/local/pairing-codes', {})).json;
  assert.equal((await admin('PATCH', `/admin/api/users/${carolId}`, { disabled: true })).status, 200);
  assert.ok(!server.auth.store.value.pairing.some(item => item.id === carolCode.id));
  assert.equal((await redeem(carolCode.pairingKey)).status, 401);
});

test('the administrator\'s switch: on by default, off answers 403 and ends the codes devices made', { skip }, async t => {
  const { origin, admin, redeem, pair, device, member } = await selfPairingHost(t);
  const bob = await pair(await member('bob'));
  assert.deepEqual((await admin('GET', '/admin/api/self-pairing')).json, { enabled: true });
  const code = (await device(bob.token, 'POST', '/local/pairing-codes', {})).json;
  const adminKey = (await admin('POST', '/admin/api/pairing-keys', {})).json;
  assert.equal((await admin('PUT', '/admin/api/self-pairing', { enabled: 'no' })).status, 400);
  assert.deepEqual((await admin('PUT', '/admin/api/self-pairing', { enabled: false })).json, { enabled: false });
  for (const [method, path] of [['GET', '/local/pairing-codes'], ['POST', '/local/pairing-codes']]) {
    const refused = await device(bob.token, method, path, method === 'POST' ? {} : undefined);
    assert.equal(refused.status, 403, `${method} ${path}`);
    assert.equal(refused.json.error, SELF_PAIRING_OFF);
  }
  assert.equal((await redeem(code.pairingKey)).status, 401, 'an unused code made by a device ends');
  assert.equal((await redeem(adminKey.pairingKey)).status, 201, 'the admin page\'s own codes stay');
  assert.deepEqual((await admin('PUT', '/admin/api/self-pairing', { enabled: true })).json, { enabled: true });
  assert.equal((await device(bob.token, 'POST', '/local/pairing-codes', {})).status, 201);
  // Without a device credential there is nothing.
  assert.equal((await fetch(`${origin}/local/pairing-codes`, { method: 'POST' })).status, 401);
});

test('which devices may add one: the known kinds of an active device; anything else may not', () => {
  const base = { id: 'd1', userId: 'bob', platform: 'desktop', pairedWith: 'pairing-key', revokedAt: null };
  for (const pairedWith of ['password', 'user-password', 'pairing-key', 'admin-web', 'user-web', null, undefined])
    assert.equal(canAddDevices({ ...base, pairedWith }), true, String(pairedWith));
  for (const platform of ['desktop', 'ios', 'android', 'web']) assert.equal(canAddDevices({ ...base, platform }), true, platform);
  for (const odd of [{ pairedWith: 'guest' }, { pairedWith: 'api' }, { pairedWith: 'trial-portal' }, { platform: 'api' }, { platform: 'kiosk' },
    { revokedAt: '2026-01-01T00:00:00Z' }, { userId: '' }, { id: '' }])
    assert.equal(canAddDevices({ ...base, ...odd }), false, JSON.stringify(odd));
  assert.equal(canAddDevices(null), false);
});
