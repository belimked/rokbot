import test from 'node:test';
import assert from 'node:assert/strict';

import {
  createSandBoxForConnection,
  FORK_WINDOW_OWNERS_SCRIPT,
  installRemoteBoxAdapter,
  parseForkWindowOwners,
} from '../runtime/remote-box.mjs';

const OWNER = n => `owner-${n}-${'a'.repeat(20)}`;
const SECRET = 'ghp_do_not_log_this_value';

// Mirrors the kernel LoopbackSandBox surface the adapter relies on: injectable applyEnvironmentAt,
// pingBoxClassified, createRemoteAccessor and runStartWindow, and applyEnvironment that pushes to
// the primary daemon and then calls this.applyEnvironmentToLiveForkWindows.
function remoteBox({ listing = '', listResult, ping = () => ({ outcome: 'ok' }), applyAt } = {}) {
  const calls = { shell: [], ping: [], applyAt: [], startWindow: [] };
  const shellResource = Symbol('shell');
  class LoopbackSandBox {
    constructor(options = {}) {
      this.host = options.host ?? '127.0.0.1';
      this.authToken = options.authToken ?? 'local';
      this.createRemoteAccessor = () => ({
        get: resource => resource === shellResource ? {
          execute: async (_ctx, args) => {
            calls.shell.push(args);
            if (listResult) return await listResult(args);
            return { result: { case: 'success', value: { exitCode: 0, stdout: listing, stderr: '' } } };
          },
        } : undefined,
      });
      this.pingBoxClassified = async (_ctx, endpoint) => {
        calls.ping.push(endpoint);
        return ping(endpoint);
      };
      this.applyEnvironmentAt = async (_ctx, endpoint, update) => {
        calls.applyAt.push({ endpoint, update });
        await applyAt?.(endpoint, update);
      };
      this.runStartWindow = async (_ctx, _accessor, windowIndex, ownerToken) => {
        calls.startWindow.push({ windowIndex, ownerToken });
      };
      this.connected = new Set();
    }
    primaryEndpoint() { return { host: this.host, port: 1337, authToken: this.authToken }; }
    async applyEnvironment(ctx, update) {
      await this.applyEnvironmentAt(ctx, this.primaryEndpoint(), update);
      await this.applyEnvironmentToLiveForkWindows(ctx, update);
    }
    async applyEnvironmentToLiveForkWindows() {
      throw new Error('kernel 14000+N push must be replaced in remote mode');
    }
    async ensureWindow(ctx, agentId, windowIndex, opts) {
      const key = `${agentId}:${windowIndex}:${opts?.ownerToken}`;
      if (!this.connected.has(key)) {
        await this.runStartWindow(ctx, {}, windowIndex, opts?.ownerToken, {});
        this.connected.add(key);
      }
      return { windowIndex };
    }
  }
  const bindings = { LoopbackSandBox, buildHostShellArgs: args => args };
  const original = { shellExecutorResource: shellResource, BoxFileUnreadableError: Error };
  installRemoteBoxAdapter(bindings, original, { ROKBOT_BOX_HOST: 'box', ROKBOT_BOX_TOKEN: 'box-token' });
  return { box: bindings.createSandBox({}), calls, LoopbackSandBox, bindings, original };
}

function captureStderr(t) {
  const lines = [];
  const original = console.error;
  console.error = (...args) => { lines.push(args.join(' ')); };
  t.after(() => { console.error = original; });
  return lines;
}

const forkCalls = calls => calls.applyAt.filter(call => call.endpoint.port !== 1337);

test('parseForkWindowOwners keeps fork displays with well-formed owner tokens', () => {
  const stdout = [
    `4 ${OWNER(4)}`,
    `2 ${OWNER(2)}`,
    `1 ${OWNER(1)}`, // primary desktop
    `101 ${OWNER(101)}`, // beyond SAND_BOX_MAX_WINDOWS
    '3 ', // empty token file
    '5 bad;token', // not a kernel owner token
    'junk line',
    `  7 ${OWNER(7)}  `,
    '',
  ].join('\n');
  assert.deepEqual(parseForkWindowOwners(stdout), [
    { display: 2, owner: OWNER(2) },
    { display: 4, owner: OWNER(4) },
    { display: 7, owner: OWNER(7) },
  ]);
  assert.deepEqual(parseForkWindowOwners(''), []);
  assert.deepEqual(parseForkWindowOwners(undefined), []);
});

test('the owner listing script reads the window token directory and never fails', () => {
  assert.match(FORK_WINDOW_OWNERS_SCRIPT, /\/tmp\/sand-window-tokens\.d\//);
  assert.match(FORK_WINDOW_OWNERS_SCRIPT, /; true$/);
});

test('secrets reach every live fork window through the window router with its owner token', async t => {
  const stderr = captureStderr(t);
  const { box, calls } = remoteBox({ listing: `2 ${OWNER(2)}\n4 ${OWNER(4)}\n` });
  const update = { env: { GITHUB_TOKEN: SECRET }, replace: true };
  await box.applyEnvironment({}, update);

  assert.equal(calls.applyAt[0].endpoint.port, 1337);
  assert.equal(calls.shell.length, 1);
  assert.equal(calls.shell[0].command, FORK_WINDOW_OWNERS_SCRIPT);
  assert.ok(!calls.shell[0].command.includes(SECRET));
  const pushed = forkCalls(calls).sort((a, b) => a.endpoint.headers['x-sand-display'] - b.endpoint.headers['x-sand-display']);
  assert.deepEqual(pushed.map(call => call.endpoint), [2, 4].map(n => ({
    host: 'box',
    port: 1339,
    authToken: 'box-token',
    headers: { 'x-sand-display': String(n), 'x-sand-window-owner': OWNER(n) },
  })));
  for (const call of pushed) assert.equal(call.update, update);
  assert.deepEqual(calls.ping.map(endpoint => endpoint.port), [1339, 1339]);
  assert.ok(stderr.some(line => line.includes('pushed environment to 2/2 fork window(s)')));
  assert.ok(stderr.every(line => !line.includes(SECRET) && !line.includes(OWNER(2))));
});

test('fork windows whose daemon does not answer are skipped and push errors do not stop the rest', async t => {
  const stderr = captureStderr(t);
  const { box, calls } = remoteBox({
    listing: `2 ${OWNER(2)}\n3 ${OWNER(3)}\n4 ${OWNER(4)}\n`,
    ping: endpoint => ({ outcome: endpoint.headers['x-sand-display'] === '3' ? 'crash' : 'ok' }),
    applyAt: endpoint => {
      if (endpoint.headers?.['x-sand-display'] === '2') throw new Error('upstream reset');
    },
  });
  await box.applyEnvironment({}, { env: { GITHUB_TOKEN: SECRET }, replace: true });
  assert.deepEqual(forkCalls(calls).map(call => call.endpoint.headers['x-sand-display']).sort(), ['2', '4']);
  assert.ok(stderr.some(line => line.includes('fork window :2 environment push failed')));
  assert.ok(stderr.some(line => line.includes('pushed environment to 1/3 fork window(s) (1 not running)')));
  assert.ok(stderr.every(line => !line.includes(SECRET)));
});

test('a failed or throwing fork window listing does not fail the secret apply', async t => {
  const stderr = captureStderr(t);
  const failing = remoteBox({
    listResult: async () => ({ result: { case: 'success', value: { exitCode: 2, stdout: `4 ${OWNER(4)}`, stderr: 'boom' } } }),
  });
  await failing.box.applyEnvironment({}, { env: { GITHUB_TOKEN: SECRET }, replace: true });
  assert.equal(failing.calls.applyAt.length, 1);
  assert.equal(failing.calls.applyAt[0].endpoint.port, 1337);

  const throwing = remoteBox({ listResult: async () => { throw new Error('daemon gone'); } });
  await throwing.box.applyEnvironment({}, { env: {}, replace: true });
  assert.equal(throwing.calls.applyAt.length, 1);

  assert.equal(stderr.filter(line => line.includes('could not list fork windows')).length, 2);
  assert.ok(stderr.every(line => !line.includes(OWNER(4)) && !line.includes(SECRET)));
});

test('no fork windows means no pings and no log line', async t => {
  const stderr = captureStderr(t);
  const { box, calls } = remoteBox({ listing: '' });
  await box.applyEnvironment({}, { env: { GITHUB_TOKEN: SECRET }, replace: true });
  assert.equal(calls.ping.length, 0);
  assert.equal(forkCalls(calls).length, 0);
  assert.equal(stderr.filter(line => line.includes('fork window')).length, 0);
});

test('a repeated fork push for the same update (SharedDesktopSandBox wrapper) runs once', async t => {
  captureStderr(t);
  const { box, calls } = remoteBox({ listing: `4 ${OWNER(4)}\n` });
  const update = { env: { GITHUB_TOKEN: SECRET }, replace: true };
  await box.applyEnvironment({}, update);
  await box.applyEnvironmentToLiveForkWindows({}, update);
  assert.equal(calls.shell.length, 1);
  assert.equal(forkCalls(calls).length, 1);

  await box.applyEnvironment({}, { ...update });
  assert.equal(calls.shell.length, 2);
  assert.equal(forkCalls(calls).length, 2);
});

test('a newly started fork window gets the current environment; reconnects and the primary do not', async t => {
  captureStderr(t);
  const { box, calls } = remoteBox({ listing: '' });

  await box.ensureWindow({}, 'agent', 5, { ownerToken: OWNER(5) });
  assert.equal(calls.applyAt.length, 0, 'nothing to push before any environment was applied');

  const update = { env: { GITHUB_TOKEN: SECRET }, replace: true };
  await box.applyEnvironment({}, update);
  calls.applyAt.length = 0;

  await box.ensureWindow({}, 'agent', 6, { ownerToken: OWNER(6) });
  assert.deepEqual(calls.applyAt, [{
    endpoint: {
      host: 'box',
      port: 1339,
      authToken: 'box-token',
      headers: { 'x-sand-display': '6', 'x-sand-window-owner': OWNER(6) },
    },
    update,
  }]);

  await box.ensureWindow({}, 'agent', 6, { ownerToken: OWNER(6) });
  await box.ensureWindow({}, 'agent', 1, {});
  assert.equal(calls.applyAt.length, 1);
  assert.deepEqual(calls.startWindow.map(call => call.windowIndex), [5, 6, 1]);
});

test('routed boxes keep gateway, auth and fork replay specific to the selected box', async t => {
  captureStderr(t);
  const { calls, bindings, original } = remoteBox({ listing: `3 ${OWNER(3)}\n` });
  const routed = createSandBoxForConnection({ boxId: 'one', host: 'one.example', kind: 'remote',
    executionUrl: 'https://one.example', token: 'test-box-one', edgeCookie: 'edge=test-one' }, bindings, original);
  const local = createSandBoxForConnection({ boxId: 'two', host: 'two', kind: 'local' }, bindings, original);
  const update = { env: { TOKEN: SECRET }, replace: true };
  await routed.applyEnvironment({}, update);
  await routed.ensureWindow({}, 'agent', 4, { ownerToken: OWNER(4) });
  await local.ensureWindow({}, 'agent', 4, { ownerToken: OWNER(4) });
  assert.deepEqual(forkCalls(calls).map(({ endpoint }) => endpoint), [3, 4].map(n => ({
    host: 'one.example', port: 1339, executionUrl: 'https://one.example', authToken: 'test-box-one',
    headers: { cookie: 'edge=test-one', 'x-sand-display': String(n), 'x-sand-window-owner': OWNER(n) },
  })));
  await local.applyEnvironment({}, { env: {}, replace: true });
  assert.equal(forkCalls(calls).at(-1).endpoint.executionUrl, null, 'local box bypasses the global gateway fallback');
});

test('kernel SandBox classes in remote mode also get the window-router fork push', async t => {
  captureStderr(t);
  const { calls, LoopbackSandBox } = remoteBox({ listing: `3 ${OWNER(3)}\n` });
  const plain = new LoopbackSandBox({ host: 'box', authToken: 'box-token' });
  await plain.applyEnvironment({}, { env: { GITHUB_TOKEN: SECRET }, replace: true });
  assert.deepEqual(forkCalls(calls).map(call => call.endpoint.headers), [
    { 'x-sand-display': '3', 'x-sand-window-owner': OWNER(3) },
  ]);
});
