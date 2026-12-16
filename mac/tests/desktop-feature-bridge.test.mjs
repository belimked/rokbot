// Features offered by the Host (mac/clients/desktop/feature-bridge.mjs, shared by macOS, Windows and
// Linux): the frame gets this client's own policy, and the credential stays in the main process.
import assert from 'node:assert/strict';
import test from 'node:test';
import { createFeatureBridge, featureCsp, parseFeatureFrameUrl } from '../clients/desktop/feature-bridge.mjs';
import { featureFrameCsp } from '../../host/server/client-features.mjs';

const NONCE = 'q83vEjRWeJCrze8SNFZ4kA==';

test('only feature addresses are feature frames', () => {
  assert.equal(parseFeatureFrameUrl('sand-canvas://feature/office?v=1'), 'office');
  for (const url of ['sand-canvas://rokbot/office', 'sand-canvas://feature/../x/y', 'sand-canvas://feature/Office', 'sand-canvas://feature/', 'https://feature/office', 'x']) assert.equal(parseFeatureFrameUrl(url), null, url);
});

test('the frame policy is the client\'s; a Host cannot widen it', () => {
  const own = featureCsp(featureFrameCsp(NONCE));
  assert.equal(`${own}; frame-ancestors 'self'`, featureFrameCsp(NONCE), 'the Host and the client agree');
  assert.equal(featureCsp(`default-src *; script-src 'unsafe-eval' 'nonce-${NONCE}' https://evil.example`), own);
  for (const value of [null, '', "sandbox allow-scripts; script-src 'unsafe-inline'", "script-src 'nonce-x'"]) assert.equal(featureCsp(value), null);
});

test('frames are fetched with the device credential and refused when the Host does not serve them', async () => {
  const calls = [];
  let reply = () => new Response('<html></html>', { headers: { 'content-security-policy': featureFrameCsp(NONCE) } });
  const bridge = createFeatureBridge({ getConfig: () => ({ server: 'http://h:8000', token: 'dev-token' }), request: async () => null,
    fetchImpl: async (url, init) => { calls.push([url, init.headers.Authorization, init.redirect]); return reply(); } });
  const page = await bridge.frame('sand-canvas://feature/office?v=abc');
  assert.equal(page.status, 200);
  assert.equal(page.headers.get('content-security-policy'), featureCsp(featureFrameCsp(NONCE)));
  assert.deepEqual(calls, [['http://h:8000/local/features/office/frame', 'Bearer dev-token', 'error']]);
  reply = () => new Response('{}', { status: 404 });
  assert.equal((await bridge.frame('sand-canvas://feature/office')).status, 404);
  reply = () => { throw new Error('offline'); };
  assert.equal((await bridge.frame('sand-canvas://feature/office')).status, 502);
  const unpaired = createFeatureBridge({ getConfig: () => null, request: async () => null });
  assert.equal((await unpaired.frame('sand-canvas://feature/office')).status, 404);
});

test('choices go to the Host; one that predates features is told apart from a failure', async () => {
  const requests = [];
  let error = null;
  const bridge = createFeatureBridge({ getConfig: () => null, request: async (path, body, signal, method) => { requests.push([method, path, body]); if (error) throw error; return { features: [] }; } });
  await bridge.handle({ action: 'list' });
  await bridge.handle({ action: 'choose', id: 'office', enabled: true, consent: 1 });
  assert.deepEqual(requests, [['GET', '/local/features', null], ['PUT', '/local/features/office', { enabled: true, consent: 1 }]]);
  await assert.rejects(bridge.handle({ action: 'choose', id: '../x', enabled: true }));
  await assert.rejects(bridge.handle({ action: 'choose', id: 'office', enabled: 1 }));
  error = Object.assign(new Error('x'), { httpStatus: 404 });
  assert.deepEqual(await bridge.handle({ action: 'list' }), { unsupported: true });
  error = Object.assign(new Error('x'), { httpStatus: 500 });
  await assert.rejects(bridge.handle({ action: 'list' }));
});
