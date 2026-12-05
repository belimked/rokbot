import assert from 'node:assert/strict';
import { existsSync } from 'node:fs';
import { mkdtemp, rm } from 'node:fs/promises';
import http from 'node:http';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import test from 'node:test';
import { DEVICE_SECRET_REPLY_METHODS, isDeviceSecretReplyMethod } from '../server/device-secret-methods.mjs';

// The kernel marks these replies "secret-values" (GATEWAY_REPLY_SECRECY); devices must not read them.
test('device secret-reply methods: the kernel methods that answer secret values', () => {
  assert.deepEqual([...DEVICE_SECRET_REPLY_METHODS].sort(),
    ['revealBoxCardSecrets', 'syncUserSecrets', 'takeBrokeredCredentialGrantWrites']);
  for (const method of DEVICE_SECRET_REPLY_METHODS) assert.equal(isDeviceSecretReplyMethod(method), true, method);
  // Write-only and status methods stay available to devices.
  for (const method of ['setBoxSecrets', 'carryBoxSecretsToBot', 'getBoxSecretsStatus', 'awaitBoxSecretsApplied', 'listAgents'])
    assert.equal(isDeviceSecretReplyMethod(method), false, method);
  for (const value of [undefined, null, 42, '', 'RevealBoxCardSecrets']) assert.equal(isDeviceSecretReplyMethod(value), false);
});

const dependencies = existsSync(new URL('../server/node_modules/ws/package.json', import.meta.url));

test('self-host server refuses secret-reply methods for every paired device and keeps writes', { skip: !dependencies && 'run npm ci --prefix host/server' }, async t => {
  const { createSelfHostServer } = await import('../server/index.mjs');
  const coreCalls = [];
  const core = http.createServer((req, res) => {
    coreCalls.push(req.url);
    res.writeHead(200, { 'content-type': 'application/json' });
    // What the kernel would answer for revealBoxCardSecrets: never reaches a device.
    res.end(req.url === '/api/revealBoxCardSecrets' ? JSON.stringify([{ name: 'TOKEN', value: 'plain-secret-value' }])
      : req.url === '/api/setBoxSecrets' ? JSON.stringify({ keys: ['TOKEN'], cardKeys: [], isApplied: false }) : '[]');
  });
  await new Promise(resolve => core.listen(0, '127.0.0.1', resolve));
  const coreUrl = `http://127.0.0.1:${core.address().port}`;
  const dir = await mkdtemp(join(tmpdir(), 'rokbot-device-secrets-'));
  const host = await createSelfHostServer({ dataDir: dir, hostUrl: coreUrl, vncUrl: coreUrl, forkVncUrl: coreUrl,
    internalToken: 'd'.repeat(40) });
  await host.start(0, '127.0.0.1');
  t.after(async () => {
    await host.close();
    await new Promise(resolve => core.close(resolve));
    await rm(dir, { recursive: true, force: true });
  });
  const origin = `http://127.0.0.1:${host.server.address().port}`;
  await host.auth.setup(host.auth.setupKey, 'AdminPass123');
  // A device paired with the administrator password is refused as well.
  const desktop = await host.auth.pair({ password: 'AdminPass123', deviceName: 'Desktop', platform: 'desktop', clientKind: 'mac' });
  const phone = await host.auth.pair({ pairingKey: (await host.auth.createPairing()).pairingKey, deviceName: 'Phone', platform: 'ios' });
  const call = (token, method, body = '{}', language) => fetch(`${origin}/api/${method}`, { method: 'POST', body,
    headers: { 'content-type': 'application/json', authorization: `Bearer ${token}`, ...(language ? { 'accept-language': language } : {}) } });

  for (const { token } of [desktop, phone]) {
    for (const method of DEVICE_SECRET_REPLY_METHODS) {
      const response = await call(token, method, JSON.stringify({ names: ['TOKEN'], revision: 'r' }));
      const text = await response.text();
      assert.equal(response.status, 403, method);
      assert.doesNotMatch(text, /plain-secret-value/);
    }
    const english = await call(token, 'revealBoxCardSecrets', '{"names":["TOKEN"]}', 'en-US');
    assert.equal(english.status, 403);
    assert.doesNotMatch(await english.text(), /plain-secret-value/);
  }
  assert.deepEqual(coreCalls.filter(url => DEVICE_SECRET_REPLY_METHODS.has(url.slice('/api/'.length))), [],
    'a refused method never reaches the kernel');

  // Writes still pass through and answer names only.
  const write = await call(desktop.token, 'setBoxSecrets', JSON.stringify({ secrets: { TOKEN: 'new-value-123' } }));
  assert.equal(write.status, 200);
  assert.deepEqual((await write.json()).keys, ['TOKEN']);
  assert.ok(coreCalls.includes('/api/setBoxSecrets'));
  // Unauthenticated callers still get 401, not a hint about the method.
  const anonymous = await fetch(`${origin}/api/revealBoxCardSecrets`, { method: 'POST', body: '{}', headers: { 'content-type': 'application/json' } });
  assert.equal(anonymous.status, 401);
  await anonymous.arrayBuffer();
});
