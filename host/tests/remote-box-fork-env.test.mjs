import test from 'node:test';
import assert from 'node:assert/strict';

import {
  createSandBoxForConnection,
  forkDaemonEndpoint,
  installRemoteBoxAdapter,
} from '../runtime/remote-box.mjs';

// Upstream's installForkWindowEnvironment gives fork windows the box environment. These tests cover
// what this fork adds on top: the remote-exec adapter's classes get it, and a routed box (one Host,
// several boxes) reaches its fork daemons on its own gateway, token and edge cookie.

const OWNER = n => `owner-${n}-${'a'.repeat(20)}`;
const SECRET = 'ghp_do_not_log_this_value';

// Mirrors the kernel LoopbackSandBox surface used here: applyEnvironment pushes to the primary daemon
// and then calls applyEnvironmentToLiveForkWindows (the kernel's push by port); ensureWindow opens a
// window-router connection built from the box's host and token.
function adapter({ env = {}, liveForks = [] } = {}) {
  const calls = { ping: [], applyAt: [], kernelPush: 0 };
  class LoopbackSandBox {
    constructor(options = {}) {
      this.host = options.host ?? '127.0.0.1';
      this.authToken = options.authToken ?? 'local';
      this.windowConnections = new Map();
      this.pingBoxClassified = async (_ctx, endpoint) => {
        calls.ping.push(endpoint);
        return { outcome: liveForks.includes(endpoint.port - 14000) ? 'ok' : 'unreachable' };
      };
      this.applyEnvironmentAt = async (_ctx, endpoint, update) => {
        if (endpoint.port === 14013) throw new Error('window gone');
        calls.applyAt.push({ endpoint, update });
      };
    }
    primaryEndpoint() { return { host: this.host, port: 1337, authToken: this.authToken }; }
    async applyEnvironment(ctx, update) {
      await this.applyEnvironmentAt(ctx, this.primaryEndpoint(), update);
      await this.applyEnvironmentToLiveForkWindows(ctx, update);
    }
    async applyEnvironmentToLiveForkWindows() { calls.kernelPush += 1; }
    async ensureWindow(_ctx, agentId, windowIndex, opts) {
      const key = `${agentId}:${windowIndex}`;
      if (this.windowConnections.get(key)?.ownerToken !== opts?.ownerToken) {
        this.windowConnections.set(key, {
          window: { windowIndex },
          ownerToken: opts?.ownerToken,
          endpoint: { host: this.host, port: 1339, authToken: this.authToken,
            headers: { 'x-sand-display': String(windowIndex), 'x-sand-window-owner': opts?.ownerToken } },
        });
      }
      return this.windowConnections.get(key).window;
    }
  }
  const bindings = { LoopbackSandBox, buildHostShellArgs: args => args };
  const original = { shellExecutorResource: Symbol('shell'), BoxFileUnreadableError: Error };
  installRemoteBoxAdapter(bindings, original, { ROKBOT_BOX_HOST: 'box', ROKBOT_BOX_TOKEN: 'box-token', ...env });
  return { bindings, original, calls, LoopbackSandBox };
}

function captureStderr(t) {
  const lines = [];
  const original = console.error;
  console.error = (...args) => { lines.push(args.join(' ')); };
  t.after(() => { console.error = original; });
  return lines;
}

const forkCalls = calls => calls.applyAt.filter(call => call.endpoint.port !== 1337);

test('the remote-exec box and the kernel classes give fork windows the environment through the window router', async t => {
  captureStderr(t);
  const { bindings, calls, LoopbackSandBox } = adapter();
  for (const box of [bindings.createSandBox({}), new LoopbackSandBox({ host: 'box', authToken: 'box-token' })]) {
    calls.applyAt.length = 0;
    await box.ensureWindow({}, 'bot-a', 3, { ownerToken: OWNER(3) });
    const update = { env: { GITHUB_TOKEN: SECRET }, replace: true };
    await box.applyEnvironment({}, update);
    await box.ensureWindow({}, 'bot-b', 4, { ownerToken: OWNER(4) });
    await box.ensureWindow({}, 'bot-b', 4, { ownerToken: OWNER(4) });
    assert.deepEqual(forkCalls(calls).map(call => [call.endpoint.port, call.endpoint.headers['x-sand-display'], call.update.env.GITHUB_TOKEN]),
      [[1339, '3', SECRET], [1339, '4', SECRET]], 'open window at the update, later window when it opens, each once');
  }
  assert.equal(calls.kernelPush, 0, 'a box reached directly does not use the 14000+N push');
});

test('a routed split-mode box lists and pushes fork daemons on its own gateway, token and cookie', async t => {
  const stderr = captureStderr(t);
  const { bindings, original, calls } = adapter({ env: { ROKBOT_EXECUTION_URL: 'https://global.example' }, liveForks: [5, 13] });
  const routed = createSandBoxForConnection({ boxId: 'one', host: 'one.example', kind: 'remote',
    executionUrl: 'https://one.example', token: 'test-box-one', edgeCookie: 'edge=test-one' }, bindings, original);
  await routed.applyEnvironment({}, { env: { GITHUB_TOKEN: SECRET }, replace: true });
  assert.equal(calls.kernelPush, 0, 'the kernel push would use the global gateway');
  assert.ok(calls.ping.length > 0);
  for (const endpoint of calls.ping) {
    assert.equal(endpoint.executionUrl, 'https://one.example');
    assert.equal(endpoint.authToken, 'test-box-one');
    assert.deepEqual(endpoint.headers, { cookie: 'edge=test-one' });
  }
  assert.deepEqual(forkCalls(calls).map(call => call.endpoint), [{
    host: 'one.example', port: 14005, authToken: 'test-box-one', executionUrl: 'https://one.example',
    headers: { cookie: 'edge=test-one' },
  }], 'a fork daemon whose push fails does not stop the rest');
  assert.ok(stderr.some(line => line.includes(':13')));
  assert.ok(!stderr.join('\n').includes(SECRET), 'secret values are never logged');
});

test('a routed local box is reached directly even when a global gateway is configured', async t => {
  captureStderr(t);
  const { bindings, original, calls } = adapter({ env: { ROKBOT_EXECUTION_URL: 'https://global.example' } });
  const local = createSandBoxForConnection({ boxId: 'two', host: 'two', kind: 'local' }, bindings, original);
  assert.equal(forkDaemonEndpoint(local, 2).executionUrl, null, 'local box bypasses the global gateway fallback');
  await local.ensureWindow({}, 'bot', 6, { ownerToken: OWNER(6) });
  await local.applyEnvironment({}, { env: { TOKEN: SECRET }, replace: true });
  assert.equal(calls.kernelPush, 0);
  assert.deepEqual(forkCalls(calls).map(call => call.endpoint.headers['x-sand-display']), ['6']);
});

test('without its own transport a box keeps the kernel endpoint shape', () => {
  const box = { host: 'box', authToken: 'box-token', primaryEndpoint: () => ({ host: 'box', port: 1337, authToken: 'box-token' }) };
  assert.deepEqual(forkDaemonEndpoint(box, 7), { host: 'box', port: 14007, authToken: 'box-token' });
});
