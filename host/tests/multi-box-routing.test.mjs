import assert from 'node:assert/strict';
import http from 'node:http';
import net from 'node:net';
import { mkdtemp, readdir, readFile, rm } from 'node:fs/promises';
import { hostname as osHostname, tmpdir } from 'node:os';
import { join } from 'node:path';
import test from 'node:test';

import {
  BOX_PROVIDER_CODES,
  registerBoxProviderKind,
  unregisterBoxProviderKind,
} from '../runtime/box-provider.mjs';
import { loadBoxRegistry } from '../runtime/box-registry.mjs';
import { createBotBoxRouter } from '../runtime/box-router.mjs';
import { executionGatewayBaseUrl } from '../runtime/remote-box.mjs';
import { installLocalHarnessBridge, remoteBoxDesktopOptions } from '../runtime/local-harness-bridge.mjs';
import { createExecutionGateway } from '../deploy/execution-gateway.mjs';
import { createSelfHostServer } from '../server/index.mjs';

const REMOTE_GW_TOKEN = 'R'.repeat(44);
const REMOTE_EDGE_COOKIE = '__Host-instabox_port_auth=example-port-token-not-a-secret';
const TEST_API_KEY = 'example-api-key-not-a-secret';

async function listen(server) {
  const sockets = new Set();
  server.on('connection', sock => { sockets.add(sock); sock.once('close', () => sockets.delete(sock)); });
  server._sockets = sockets;
  await new Promise(resolve => server.listen(0, '127.0.0.1', resolve));
  return server.address();
}

async function close(server) {
  for (const sock of server._sockets ?? []) sock.destroy();
  server.closeAllConnections?.();
  if (server.listening) await new Promise(resolve => server.close(resolve));
}

function createMockExecDaemon(machineHostname, { expectedToken = 'local' } = {}) {
  return http.createServer((req, res) => {
    if (expectedToken && req.headers.authorization !== `Bearer ${expectedToken}`) {
      res.writeHead(401, { 'content-type': 'application/json' });
      return res.end(JSON.stringify({ error: 'Unauthorized' }));
    }
    if (req.url === '/agent.v1.ControlService/Exec') {
      let body = '';
      req.on('data', chunk => { body += chunk; });
      req.on('end', () => {
        const parsed = body ? JSON.parse(body) : [];
        const cmd = parsed?.[0]?.shellStreamArgs?.command ?? '';
        const out = cmd.includes('hostname') ? `${machineHostname}\n` : `ran:${cmd}@${machineHostname}\n`;
        const b64 = Buffer.from(out, 'utf8').toString('base64');
        res.writeHead(200, { 'content-type': 'application/json' });
        res.end(
          `${JSON.stringify({ event: { case: 'stdout', value: { data: b64, encoding: 'base64' } } })}\n` +
          `${JSON.stringify({ event: { case: 'exit', value: { exitCode: 0 } } })}\n`,
        );
      });
      return;
    }
    res.writeHead(404);
    res.end();
  });
}

async function readAllDiskText(dir) {
  const entries = await readdir(dir, { withFileTypes: true });
  let acc = '';
  for (const entry of entries) {
    const full = join(dir, entry.name);
    if (entry.isDirectory()) acc += await readAllDiskText(full);
    else acc += await readFile(full, 'utf8').catch(() => '');
  }
  return acc;
}

test('executionGatewayBaseUrl honors per-endpoint executionUrl without mutating process.env', () => {
  const env = { ROKBOT_EXECUTION_URL: 'https://global.example.test' };
  // Per-endpoint gateway URL overrides global env
  assert.equal(
    executionGatewayBaseUrl({ host: 'x', port: 1337, executionUrl: 'https://box-b.example.test' }, env),
    'https://box-b.example.test/exec',
  );
  assert.equal(
    executionGatewayBaseUrl({ host: 'x', port: 1339, executionUrl: 'https://box-b.example.test' }, env),
    'https://box-b.example.test/windows',
  );
  assert.equal(
    executionGatewayBaseUrl({ host: 'x', port: 14003, executionUrl: 'https://box-b.example.test' }, env),
    'https://box-b.example.test/exec-fork/3',
  );
  // Explicit executionUrl: null routes directly to TCP host:port, bypassing global ROKBOT_EXECUTION_URL
  assert.equal(
    executionGatewayBaseUrl({ host: '127.0.0.1', port: 19337, executionUrl: null }, env),
    'http://127.0.0.1:19337',
  );
  // Omitted executionUrl keeps backward-compatible global env fallback
  assert.equal(
    executionGatewayBaseUrl({ host: '127.0.0.1', port: 1337 }, env),
    'https://global.example.test/exec',
  );
});

test('BotBoxRouter routes local box, remote execution-gateway box, no-box mode, and unavailable box distinctly', async t => {
  const dataDir = await mkdtemp(join(tmpdir(), 'rokbot-multibox-route-'));
  const agentsDir = join(dataDir, 'host-data', 'agents');
  t.after(() => rm(dataDir, { recursive: true, force: true }));

  // 1. Local direct exec daemon returning hostname "box-local-machine"
  const localDaemon = createMockExecDaemon('box-local-machine', { expectedToken: 'local' });
  const localAddr = await listen(localDaemon);
  t.after(() => close(localDaemon));

  // 2. Remote exec daemon behind a real ExecutionGateway + simulated private edge cookie returning "box-remote-machine"
  const remoteDaemon = createMockExecDaemon('box-remote-machine', { expectedToken: 'local' });
  const remoteDaemonAddr = await listen(remoteDaemon);
  t.after(() => close(remoteDaemon));

  const gateway = createExecutionGateway({
    token: REMOTE_GW_TOKEN,
    boxHost: '127.0.0.1',
    boxToken: 'local',
    ports: {
      exec: remoteDaemonAddr.port,
      windows: remoteDaemonAddr.port,
      desktop: remoteDaemonAddr.port,
      fork: remoteDaemonAddr.port,
    },
  });
  const gwAddr = await gateway.start(0, '127.0.0.1');
  t.after(() => gateway.close());

  const edge = http.createServer((req, res) => {
    if (req.headers.cookie !== REMOTE_EDGE_COOKIE) {
      res.writeHead(401, { 'content-type': 'text/plain' });
      return res.end('Edge cookie required');
    }
    const headers = { ...req.headers, host: `127.0.0.1:${gwAddr.port}` };
    delete headers.cookie;
    const up = http.request({ host: '127.0.0.1', port: gwAddr.port, path: req.url, method: req.method, headers }, upRes => {
      res.writeHead(upRes.statusCode, upRes.headers);
      upRes.pipe(res);
    });
    req.pipe(up);
  });
  const edgeAddr = await listen(edge);
  t.after(() => close(edge));

  // 3. Register both boxes in one Host's BoxRegistry
  const registry = await loadBoxRegistry(dataDir, { agentsRootDir: agentsDir });
  await registry.add({
    id: 'local-box',
    name: 'Local Compose Box',
    kind: 'local',
    isDefault: true,
    endpoint: { host: '127.0.0.1', execPort: localAddr.port, token: 'local' },
  });
  await registry.add({
    id: 'remote-box',
    name: 'Remote Gateway Box',
    kind: 'remote',
    endpoint: {
      url: `http://127.0.0.1:${edgeAddr.port}`,
      privateNetwork: true,
      token: REMOTE_GW_TOKEN,
      edgeCookie: REMOTE_EDGE_COOKIE,
    },
  });

  // 4. Bind three bots: bot-a -> local-box, bot-b -> remote-box, bot-c -> none
  await registry.setBotBinding('bot-a', 'local-box');
  await registry.setBotBinding('bot-b', 'remote-box');
  await registry.setBotBinding('bot-c', 'none');

  const router = createBotBoxRouter({ registry });

  // 5. Execute hostname on bot-a and bot-b -> must return DIFFERENT hostnames
  const resA = await router.execForBot('bot-a', 'hostname');
  const resB = await router.execForBot('bot-b', 'hostname');
  assert.equal(resA.stdout.trim(), 'box-local-machine');
  assert.equal(resA.boxId, 'local-box');
  assert.equal(resB.stdout.trim(), 'box-remote-machine');
  assert.equal(resB.boxId, 'remote-box');
  assert.notEqual(resA.stdout.trim(), resB.stdout.trim());

  // 6. Execute hostname on bot-c (no-box mode) -> runs on local Host machine, desktop returns E_NO_BOX
  const resC = await router.execForBot('bot-c', 'hostname');
  assert.equal(resC.mode, 'local-host');
  assert.equal(resC.boxId, null);
  assert.equal(resC.stdout.trim(), osHostname());

  await assert.rejects(
    () => router.requestDesktopForBot('bot-c', { capability: 'desktop screenshot' }),
    err => err.code === BOX_PROVIDER_CODES.NO_BOX && /none/i.test(err.message),
  );
  await assert.rejects(
    () => router.execForBot('bot-c', 'hostname', { requireBox: true, capability: 'box exec' }),
    err => err.code === BOX_PROVIDER_CODES.NO_BOX,
  );

  // 7. Disable remote-box -> bot-b fails with E_BOX_UNAVAILABLE, NEVER runs on local-box
  await registry.update('remote-box', { enabled: false });
  await assert.rejects(
    () => router.execForBot('bot-b', 'hostname'),
    err => err.code === BOX_PROVIDER_CODES.BOX_UNAVAILABLE && /remote-box/.test(err.message) && /disabled/.test(err.message),
  );
  await assert.rejects(
    () => router.requestDesktopForBot('bot-b'),
    err => err.code === BOX_PROVIDER_CODES.BOX_UNAVAILABLE && /remote-box/.test(err.message),
  );
  // bot-a on local-box is unaffected
  assert.equal((await router.execForBot('bot-a', 'hostname')).stdout.trim(), 'box-local-machine');

  // 8. Remove remote-box -> bot-b still fails with E_BOX_UNAVAILABLE
  await registry.remove('remote-box');
  await assert.rejects(
    () => router.execForBot('bot-b', 'hostname'),
    err => err.code === BOX_PROVIDER_CODES.BOX_UNAVAILABLE && /remote-box/.test(err.message),
  );
});

test('createRunnerForSession wires per-bot remoteBox, no-box desktop disablement, and unavailable box guard', async t => {
  const dataDir = await mkdtemp(join(tmpdir(), 'rokbot-runner-multibox-'));
  const agentsDir = join(dataDir, 'host-data', 'agents');
  t.after(() => rm(dataDir, { recursive: true, force: true }));

  const registry = await loadBoxRegistry(dataDir, { agentsRootDir: agentsDir });
  await registry.add({
    id: 'local-1',
    name: 'Local One',
    kind: 'local',
    isDefault: true,
    endpoint: { host: '127.0.0.1', execPort: 1337 },
  });
  await registry.add({
    id: 'remote-disabled',
    name: 'Offline Remote',
    kind: 'remote',
    enabled: false,
    endpoint: { url: 'https://offline.example.test:18443', token: REMOTE_GW_TOKEN },
  });
  await registry.setBotBinding('bot-box', 'local-1');
  await registry.setBotBinding('bot-none', 'none');
  await registry.setBotBinding('bot-offline', 'remote-disabled');

  const router = createBotBoxRouter({ registry });

  const captured = [];
  class MockSessionRuntime { constructor() { this.tm = {}; } }
  class MockTranscriptManager {
    constructor() {
      this.sessions = new MockSessionRuntime();
      this.roster = { emit: () => {}, emitAgentUpdate: async () => {} };
      this.sessionStore = { getAgentDir: id => join(agentsDir, id) };
    }
  }
  const fakeLibrary = {
    getHostFlowRecoveryBindings: () => ({ SendPipeline: class {}, TurnExecutionRegistry: class {} }),
    getHostExecutionRecoveryBindings: () => ({ TranscriptManager: MockTranscriptManager }),
    getHostSessionRecoveryBindings: () => ({ SessionRuntime: MockSessionRuntime }),
    getHostKernelRecoveryBindings: () => ({}),
    getPromptToolsRecoveryBindings: () => ({ defaultSandRunnerGates: () => ({}) }),
    ConversationStateStructure: class {},
    MemoryFolderView: class {},
    SandAgentRunner: class FakeRunner { constructor(opts) { captured.push(opts); } },
  };
  installLocalHarnessBridge(fakeLibrary, { extensions: () => undefined });

  const reg = new MockTranscriptManager().ensureRunnerRegistry({
    extensions: id => (id === 'box-router' ? router : undefined),
  });
  reg.getRunner({ id: 'bot-box', db: { isOpen: true }, agentStore: {} });
  reg.getRunner({ id: 'bot-none', db: { isOpen: true }, agentStore: {} });
  reg.getRunner({ id: 'bot-offline', db: { isOpen: true }, agentStore: {} });

  assert.equal(captured.length, 3);

  // bot-box: has desktop & available
  assert.equal(captured[0].remoteBoxHasDesktop, true);
  assert.equal(captured[0].getRemoteBoxAvailable(), true);
  assert.equal(captured[0].remoteBox.describe().boxId, 'local-1');

  // bot-none: desktop disabled, unavailable, and calling screenshot throws E_NO_BOX
  assert.equal(captured[1].remoteBoxHasDesktop, false);
  assert.equal(captured[1].getRemoteBoxAvailable(), false);
  await assert.rejects(() => captured[1].remoteBox.screenshot(), err => err.code === BOX_PROVIDER_CODES.NO_BOX);
  await assert.rejects(() => captured[1].remoteBox.ensureReady(), err => err.code === BOX_PROVIDER_CODES.NO_BOX);

  // bot-offline: desktop disabled, unavailable, calling ensureReady throws E_BOX_UNAVAILABLE
  assert.equal(captured[2].remoteBoxHasDesktop, false);
  assert.equal(captured[2].getRemoteBoxAvailable(), false);
  await assert.rejects(
    () => captured[2].remoteBox.ensureReady(),
    err => err.code === BOX_PROVIDER_CODES.BOX_UNAVAILABLE && /remote-disabled/.test(err.message),
  );

  // Verify remoteBoxDesktopOptions directly on no-box proxy
  const opts = remoteBoxDesktopOptions(captured[1].remoteBox, {});
  assert.equal(opts.remoteBoxHasDesktop, false);
  assert.equal(opts.getRemoteBoxAvailable(), false);
});

test('Self-Host HTTP Admin API supports multi-box CRUD, per-bot binding, exec/desktop routing, and zero secret leaks', async t => {
  const dataDir = await mkdtemp(join(tmpdir(), 'rokbot-selfhost-multibox-'));
  t.after(() => rm(dataDir, { recursive: true, force: true }));

  const daemonA = createMockExecDaemon('http-local-box', { expectedToken: 'local' });
  const addrA = await listen(daemonA);
  t.after(() => close(daemonA));

  const daemonB = createMockExecDaemon('http-remote-box', { expectedToken: 'local' });
  const addrB = await listen(daemonB);
  t.after(() => close(daemonB));

  const gwB = createExecutionGateway({
    token: REMOTE_GW_TOKEN,
    boxHost: '127.0.0.1',
    boxToken: 'local',
    ports: { exec: addrB.port, windows: addrB.port, desktop: addrB.port, fork: addrB.port },
  });
  const gwBAddr = await gwB.start(0, '127.0.0.1');
  t.after(() => gwB.close());

  const selfHost = await createSelfHostServer({ dataDir, publicPort: 0, hostUrl: 'http://127.0.0.1:9' });
  const hostAddr = await selfHost.start(0, '127.0.0.1', 0);
  t.after(() => selfHost.close());
  const origin = `http://127.0.0.1:${hostAddr.port}`;

  // Admin bootstrap
  const setupKey = (await readFile(join(dataDir, 'setup-key'), 'utf8')).trim();
  const setupRes = await fetch(`${origin}/admin/api/setup`, {
    method: 'POST',
    headers: { 'content-type': 'application/json', 'x-rokbot-csrf': '1' },
    body: JSON.stringify({ setupKey, password: 'test-admin-password-1234' }),
  });
  assert.equal(setupRes.status, 200);
  const cookie = setupRes.headers.get('set-cookie').split(';')[0];

  const allHttpResponses = [];
  const adminCall = async (method, path, body) => {
    const res = await fetch(`${origin}${path}`, {
      method,
      headers: {
        cookie,
        'x-rokbot-csrf': '1',
        ...(body !== undefined ? { 'content-type': 'application/json' } : {}),
      },
      body: body !== undefined ? JSON.stringify(body) : undefined,
    });
    const text = await res.text();
    allHttpResponses.push({ method, path, status: res.status, text });
    return { status: res.status, body: text ? JSON.parse(text) : null };
  };

  // Register local box + remote box (with ibp_ edgeCookie & ephemeral ibk_ apiKey)
  const addLocal = await adminCall('POST', '/admin/api/boxes', {
    id: 'local-box',
    name: 'MBP Local Box',
    kind: 'local',
    isDefault: true,
    endpoint: { host: '127.0.0.1', execPort: addrA.port, token: 'local' },
  });
  assert.equal(addLocal.status, 201);

  const addRemote = await adminCall('POST', '/admin/api/boxes', {
    id: 'remote-box',
    name: 'Cloud Remote Box',
    kind: 'remote',
    apiKey: TEST_API_KEY,
    endpoint: {
      url: `http://127.0.0.1:${gwBAddr.port}`,
      privateNetwork: true,
      token: REMOTE_GW_TOKEN,
      edgeCookie: REMOTE_EDGE_COOKIE,
    },
  });
  assert.equal(addRemote.status, 201);
  assert.equal(addRemote.body.hasToken, true);
  assert.equal(addRemote.body.hasEdgeCookie, true);

  // List boxes
  const listRes = await adminCall('GET', '/admin/api/boxes');
  assert.equal(listRes.status, 200);
  assert.equal(listRes.body.boxes.length, 2);

  // Bind bots
  assert.equal((await adminCall('PUT', '/admin/api/bots/bot-local/box', { executionBoxId: 'local-box' })).status, 200);
  assert.equal((await adminCall('PUT', '/admin/api/bots/bot-remote/box', { executionBoxId: 'remote-box' })).status, 200);
  assert.equal((await adminCall('PUT', '/admin/api/bots/bot-none/box', { executionBoxId: 'none' })).status, 200);

  // Run hostname on each bot via HTTP API
  const execLocal = await adminCall('POST', '/admin/api/bots/bot-local/box/exec', { command: 'hostname' });
  const execRemote = await adminCall('POST', '/admin/api/bots/bot-remote/box/exec', { command: 'hostname' });
  const execNone = await adminCall('POST', '/admin/api/bots/bot-none/box/exec', { command: 'hostname' });

  assert.equal(execLocal.status, 200);
  assert.equal(execLocal.body.stdout.trim(), 'http-local-box');
  assert.equal(execRemote.status, 200);
  assert.equal(execRemote.body.stdout.trim(), 'http-remote-box');
  assert.notEqual(execLocal.body.stdout.trim(), execRemote.body.stdout.trim());
  assert.equal(execNone.status, 200);
  assert.equal(execNone.body.mode, 'local-host');
  assert.equal(execNone.body.stdout.trim(), osHostname());

  // Request desktop on bot-none -> 400 E_NO_BOX
  const desktopNone = await adminCall('POST', '/admin/api/bots/bot-none/box/desktop', { capability: 'desktop screenshot' });
  assert.equal(desktopNone.status, 400);
  assert.equal(desktopNone.body.code, BOX_PROVIDER_CODES.NO_BOX);

  // Request desktop on bot-remote -> 200 desktopAvailable
  const desktopRemote = await adminCall('POST', '/admin/api/bots/bot-remote/box/desktop', {});
  assert.equal(desktopRemote.status, 200);
  assert.equal(desktopRemote.body.desktopAvailable, true);
  assert.equal(desktopRemote.body.boxId, 'remote-box');

  // The Bot computer address must name that Bot's own box. The core Host in this fixture is unreachable,
  // so getForeverBoxStatus cannot succeed here; the rewrite it feeds is covered by desktopUrlForBot above
  // and by the address asserted on this very route:
  assert.equal(desktopRemote.body.vncUrl, `http://127.0.0.1:${gwBAddr.port}/vnc/desktop/vnc.html`);

  // Delete remote-box -> bot-remote gets 503 E_BOX_UNAVAILABLE (never falls back to local-box)
  assert.equal((await adminCall('DELETE', '/admin/api/boxes/remote-box')).status, 200);
  const execAfterDelete = await adminCall('POST', '/admin/api/bots/bot-remote/box/exec', { command: 'hostname' });
  assert.equal(execAfterDelete.status, 503);
  assert.equal(execAfterDelete.body.code, BOX_PROVIDER_CODES.BOX_UNAVAILABLE);
  assert.match(execAfterDelete.body.error, /remote-box/);

  // Verify ZERO ibk_ / ibp_ / gateway token leaks across EVERY HTTP response
  for (const resp of allHttpResponses) {
    assert.equal(resp.text.includes('ibk_'), false, `ibk_ leaked in ${resp.method} ${resp.path}`);
    assert.equal(resp.text.includes('ibp_'), false, `ibp_ leaked in ${resp.method} ${resp.path}`);
    assert.equal(resp.text.includes(REMOTE_GW_TOKEN), false, `gateway token leaked in ${resp.method} ${resp.path}`);
  }

  // Verify ibk_ never touched disk
  const disk = await readAllDiskText(dataDir);
  assert.equal(disk.includes('ibk_'), false, 'ibk_ must never be written to disk');
});

test('custom pluggable provider backend executes commands through BotBoxRouter without changing Host flow', async t => {
  const dataDir = await mkdtemp(join(tmpdir(), 'rokbot-plugin-exec-'));
  t.after(() => rm(dataDir, { recursive: true, force: true }));

  const kind = 'fly-machine-demo';
  registerBoxProviderKind(kind, ({ entry }) => ({
    id: () => entry.id,
    describe: () => ({ kind }),
    async status() { return { state: 'running' }; },
    async ensureRunning() { return { state: 'running', managed: kind }; },
    async exec(cmd) { return { exitCode: 0, stdout: `${entry.providerConfig.hostname}:${cmd}\n`, stderr: '' }; },
    async close() {},
  }));
  t.after(() => unregisterBoxProviderKind(kind));

  const registry = await loadBoxRegistry(dataDir);
  await registry.add({
    id: 'fly-tokyo',
    name: 'Fly Tokyo Box',
    kind,
    providerConfig: { hostname: 'fly-nrt-01' },
  });
  await registry.setBotBinding('bot-fly', 'fly-tokyo');

  const router = createBotBoxRouter({ registry });
  const out = await router.execForBot('bot-fly', 'hostname');
  assert.equal(out.exitCode, 0);
  assert.equal(out.mode, kind);
  assert.equal(out.boxId, 'fly-tokyo');
  assert.equal(out.stdout.trim(), 'fly-nrt-01:hostname');
});

test('desktopUrlForBot answers per Bot, so a Bot computer opens the desktop of the box it is bound to', async t => {
  const dataDir = await mkdtemp(join(tmpdir(), 'rokbot-multibox-desktop-'));
  const agentsDir = join(dataDir, 'host-data', 'agents');
  t.after(() => rm(dataDir, { recursive: true, force: true }));

  const registry = await loadBoxRegistry(dataDir, { agentsRootDir: agentsDir });
  await registry.add({
    id: 'local-box',
    name: 'Local Compose Box',
    kind: 'local',
    isDefault: true,
    endpoint: { host: 'box', execPort: 1337, vncPort: 6081, token: 'local' },
  });
  await registry.add({
    id: 'cloud-box',
    name: 'Cloud Box',
    kind: 'remote',
    endpoint: {
      url: 'https://18443-example.instabox.tech',
      privateNetwork: false,
      token: REMOTE_GW_TOKEN,
      edgeCookie: REMOTE_EDGE_COOKIE,
    },
  });
  await registry.setBotBinding('bot-cloud', 'cloud-box');
  await registry.setBotBinding('bot-none', 'none');

  const router = createBotBoxRouter({ registry, autoReload: false });

  // The deployment-wide desktop upstream would hand every Bot.
  const globalDesktop = 'http://box:6080/vnc.html';

  // A Bot on the remote box gets that box's gateway VNC path, not the local container.
  assert.equal(router.desktopUrlForBot('bot-cloud'), 'https://18443-example.instabox.tech/vnc/desktop/vnc.html');
  assert.notEqual(router.desktopUrlForBot('bot-cloud'), globalDesktop);

  // A Bot following the default box gets the local container's desktop.
  assert.equal(router.desktopUrlForBot('bot-default'), 'http://box:6081/vnc.html');

  // A Bot in no-box mode declines, so the caller keeps whatever it already had. An unknown Bot
  // follows the default box like any other, and an empty id declines too.
  assert.equal(router.desktopUrlForBot('bot-none'), null);
  assert.equal(router.desktopUrlForBot('bot-that-does-not-exist'), 'http://box:6081/vnc.html');
  assert.equal(router.desktopUrlForBot(''), null);
  assert.equal(router.desktopUrlForBot(undefined), null);

  // Nothing secret may travel on this address: the token and the edge cookie stay out of it.
  const url = router.desktopUrlForBot('bot-cloud');
  assert.equal(url.includes(REMOTE_GW_TOKEN), false);
  assert.equal(url.includes('ibp_'), false);
});

function rawHttpRequest(port, { method = 'GET', path, hostHeader, originHeader, headers = {}, upgrade = false }) {
  return new Promise((resolve, reject) => {
    const socket = net.connect(port, '127.0.0.1', () => {
      const lines = [
        `${method} ${path} HTTP/1.1`,
        `Host: ${hostHeader}`,
        ...(originHeader !== undefined ? [`Origin: ${originHeader}`] : []),
        ...(upgrade
          ? [
              'Connection: Upgrade',
              'Upgrade: websocket',
              'Sec-WebSocket-Version: 13',
              'Sec-WebSocket-Key: dGhlIHNhbXBsZSBub25jZQ==',
            ]
          : ['Connection: close']),
        ...Object.entries(headers).map(([k, v]) => `${k}: ${v}`),
        '',
        '',
      ];
      socket.write(lines.join('\r\n'));
    });
    let data = '';
    socket.on('data', chunk => {
      data += chunk.toString('utf8');
      if (upgrade) {
        const end = data.indexOf('\r\n\r\n');
        if (end !== -1) {
          const head = data.slice(0, end);
          socket.destroy();
          resolve({ status: Number(head.split('\r\n')[0].split(' ')[1]), head });
        }
      }
    });
    socket.on('end', () => {
      if (upgrade) return;
      const idx = data.indexOf('\r\n\r\n');
      const head = idx === -1 ? data : data.slice(0, idx);
      const body = idx === -1 ? '' : data.slice(idx + 4);
      resolve({ status: Number(head.split('\r\n')[0].split(' ')[1]), head, body });
    });
    socket.on('error', reject);
    socket.setTimeout(5000, () => { socket.destroy(); reject(new Error('rawHttpRequest timed out')); });
  });
}

test('getForeverBoxStatus rewrites per-Bot VNC tickets and routes remote/local/LAN desktops end-to-end', async t => {
  const dataDir = await mkdtemp(join(tmpdir(), 'rokbot-selfhost-vnc-routing-'));
  t.after(() => rm(dataDir, { recursive: true, force: true }));

  const internalToken = 'v'.repeat(40);
  const remoteSeen = { http: [], ws: [] };
  const remoteVncUpstream = http.createServer((req, res) => {
    remoteSeen.http.push({
      url: req.url,
      auth: req.headers.authorization ?? '',
      cookie: req.headers.cookie ?? '',
    });
    res.writeHead(200, { 'content-type': 'text/html' });
    res.end('<html><body>remote-novnc</body></html>');
  });
  remoteVncUpstream.on('upgrade', (req, socket) => {
    remoteSeen.ws.push({
      url: req.url,
      auth: req.headers.authorization ?? '',
      cookie: req.headers.cookie ?? '',
    });
    socket.end(
      'HTTP/1.1 101 Switching Protocols\r\nUpgrade: websocket\r\nConnection: Upgrade\r\n' +
      'Sec-WebSocket-Accept: s3pPLMBiTxaQ9kYGzzhZRbK+xOo=\r\n\r\n',
    );
  });
  const remoteAddr = await listen(remoteVncUpstream);
  t.after(() => close(remoteVncUpstream));

  const gw = createExecutionGateway({
    token: REMOTE_GW_TOKEN,
    boxHost: '127.0.0.1',
    boxToken: 'local',
    ports: { exec: remoteAddr.port, windows: remoteAddr.port, desktop: remoteAddr.port, fork: remoteAddr.port },
  });
  const gwAddr = await gw.start(0, '127.0.0.1');
  t.after(() => gw.close());

  // Spy proxy in front of the execution gateway so we verify Self-Host sends the gateway token,
  // edge cookie, and display query upstream before the gateway resolves its local container display.
  const gwIncoming = { http: [], ws: [] };
  const gwProxy = http.createServer((req, res) => {
    gwIncoming.http.push({ url: req.url, auth: req.headers.authorization ?? '', cookie: req.headers.cookie ?? '' });
    const up = http.request({
      host: '127.0.0.1',
      port: gwAddr.port,
      method: req.method,
      path: req.url,
      headers: req.headers,
    }, upRes => {
      res.writeHead(upRes.statusCode, upRes.headers);
      upRes.pipe(res);
    });
    up.on('error', () => { if (!res.headersSent) res.writeHead(502); res.end(); });
    req.pipe(up);
  });
  gwProxy.on('upgrade', (req, socket, head) => {
    gwIncoming.ws.push({ url: req.url, auth: req.headers.authorization ?? '', cookie: req.headers.cookie ?? '' });
    const up = http.request({
      host: '127.0.0.1',
      port: gwAddr.port,
      method: req.method,
      path: req.url,
      headers: req.headers,
    });
    up.on('upgrade', (upRes, upSock, upHead) => {
      let raw = `HTTP/1.1 ${upRes.statusCode} ${upRes.statusMessage}\r\n`;
      for (let i = 0; i < upRes.rawHeaders.length; i += 2) {
        raw += `${upRes.rawHeaders[i]}: ${upRes.rawHeaders[i + 1]}\r\n`;
      }
      socket.write(`${raw}\r\n`);
      if (upHead.length) socket.write(upHead);
      if (head.length) upSock.write(head);
      upSock.pipe(socket).pipe(upSock);
    });
    up.on('response', upRes => { upRes.resume(); socket.end(`HTTP/1.1 ${upRes.statusCode} Rejected\r\nConnection: close\r\n\r\n`); });
    up.end();
  });
  const gwProxyAddr = await listen(gwProxy);
  t.after(() => close(gwProxy));

  const coreUpstream = http.createServer(async (req, res) => {
    const chunks = [];
    for await (const c of req) chunks.push(c);
    const body = chunks.length ? JSON.parse(Buffer.concat(chunks).toString('utf8')) : {};
    if (req.url === '/api/getForeverBoxStatus') {
      res.writeHead(200, { 'content-type': 'application/json' });
      res.end(JSON.stringify({
        agentId: body.id ?? 'bot-default',
        status: 'running',
        vncUrl: 'http://box:6080/vnc.html?path=websockify%3Ftoken%3D3',
      }));
      return;
    }
    res.writeHead(200, { 'content-type': 'application/json' });
    res.end('null');
  });
  const coreAddr = await listen(coreUpstream);
  t.after(() => close(coreUpstream));
  const coreUrl = `http://127.0.0.1:${coreAddr.port}`;

  const selfHost = await createSelfHostServer({
    dataDir,
    hostUrl: coreUrl,
    vncUrl: coreUrl,
    forkVncUrl: coreUrl,
    internalToken,
    publicUrl: 'https://rokbot.example.com',
  });
  const hostAddr = await selfHost.start(0, '127.0.0.1', 0);
  t.after(() => selfHost.close());
  const origin = `http://127.0.0.1:${hostAddr.port}`;

  await selfHost.auth.setup(selfHost.auth.setupKey, 'AdminPass123');
  const paired = await selfHost.auth.pair({ password: 'AdminPass123', deviceName: 'WinPC', platform: 'desktop' });

  // Register a remote execution-gateway box (with edgeCookie) and bind bots.
  const adminLogin = await fetch(`${origin}/admin/api/login`, {
    method: 'POST',
    headers: { 'content-type': 'application/json', 'x-rokbot-csrf': '1' },
    body: JSON.stringify({ password: 'AdminPass123' }),
  });
  const adminCookie = adminLogin.headers.get('set-cookie').split(';')[0];
  const adminCall = (method, path, body) => fetch(`${origin}${path}`, {
    method,
    headers: { cookie: adminCookie, 'x-rokbot-csrf': '1', 'content-type': 'application/json' },
    body: JSON.stringify(body),
  });
  assert.equal((await adminCall('POST', '/admin/api/boxes', {
    id: 'remote-box',
    name: 'Remote Instabox',
    kind: 'remote',
    endpoint: {
      url: `http://127.0.0.1:${gwProxyAddr.port}`,
      privateNetwork: true,
      token: REMOTE_GW_TOKEN,
      edgeCookie: REMOTE_EDGE_COOKIE,
    },
  })).status, 201);
  assert.equal((await adminCall('PUT', '/admin/api/bots/bot-remote/box', { executionBoxId: 'remote-box' })).status, 200);
  assert.equal((await adminCall('PUT', '/admin/api/bots/bot-none/box', { executionBoxId: 'none' })).status, 200);

  // 1. VncTickets.rewrite accepts both standard box ports (preserving display & botId) and gateway-style URLs.
  const rewrittenStandard = selfHost.tickets.rewrite(
    { vncUrl: 'http://box:6080/vnc.html?path=websockify%3Ftoken%3D4' },
    paired.deviceId,
    origin,
    { botId: 'bot-remote' },
  );
  assert.ok(rewrittenStandard.vncUrl.startsWith(`${origin}/vnc/desktop/vnc.html?`));
  const stdTicket = new URL(rewrittenStandard.vncUrl).searchParams.get('ticket');
  assert.equal(selfHost.tickets.validate(stdTicket, 'desktop')?.display, '4');
  assert.equal(selfHost.tickets.validate(stdTicket, 'desktop')?.botId, 'bot-remote');

  const rewrittenGateway = selfHost.tickets.rewrite(
    { vncUrl: 'https://18443-example.instabox.tech/vnc/desktop/vnc.html?path=%2Fvnc%2Fdesktop%2Fwebsockify%3Ftoken%3D2' },
    paired.deviceId,
    origin,
    { botId: 'bot-remote' },
  );
  assert.ok(rewrittenGateway.vncUrl, 'gateway-style vncUrl must not be wiped to null');
  assert.ok(rewrittenGateway.vncUrl.startsWith(`${origin}/vnc/desktop/vnc.html?`));

  // 2. POST /api/getForeverBoxStatus for bot-remote returns a valid Host-proxied vncUrl and routes GET + WS to gw.
  const boxStatusRes = await fetch(`${origin}/api/getForeverBoxStatus`, {
    method: 'POST',
    headers: { authorization: `Bearer ${paired.token}`, 'content-type': 'application/json' },
    body: JSON.stringify({ id: 'bot-remote' }),
  });
  assert.equal(boxStatusRes.status, 200);
  const boxStatus = await boxStatusRes.json();
  assert.ok(typeof boxStatus.vncUrl === 'string' && boxStatus.vncUrl.startsWith(`${origin}/vnc/desktop/vnc.html?`));

  const pageRes = await fetch(boxStatus.vncUrl);
  assert.equal(pageRes.status, 200);
  assert.match(await pageRes.text(), /remote-novnc/);
  assert.equal(remoteSeen.http.at(-1)?.auth, 'Bearer local');

  const wsPath = new URL(boxStatus.vncUrl).searchParams.get('path');
  const wsUpgrade = await rawHttpRequest(hostAddr.port, {
    path: wsPath,
    hostHeader: `127.0.0.1:${hostAddr.port}`,
    originHeader: origin,
    upgrade: true,
  });
  assert.equal(wsUpgrade.status, 101);
  assert.equal(gwIncoming.http.at(-1)?.auth, `Bearer ${REMOTE_GW_TOKEN}`);
  assert.equal(gwIncoming.http.at(-1)?.cookie, REMOTE_EDGE_COOKIE);
  assert.equal(gwIncoming.ws.at(-1)?.url, '/vnc/desktop/websockify?token=3');
  assert.equal(gwIncoming.ws.at(-1)?.auth, `Bearer ${REMOTE_GW_TOKEN}`);
  assert.equal(gwIncoming.ws.at(-1)?.cookie, REMOTE_EDGE_COOKIE);
  assert.equal(remoteSeen.ws.at(-1)?.url, '/websockify');

  // 3. POST /api/getForeverBoxStatus for bot-none clears vncUrl (boxState.state === 'absent') and
  //    tickets minted for bot-none refuse /vnc/desktop/vnc.html with 403.
  const noneStatusRes = await fetch(`${origin}/api/getForeverBoxStatus`, {
    method: 'POST',
    headers: { authorization: `Bearer ${paired.token}`, 'content-type': 'application/json' },
    body: JSON.stringify({ id: 'bot-none' }),
  });
  assert.equal(noneStatusRes.status, 200);
  const noneStatus = await noneStatusRes.json();
  assert.equal(noneStatus.vncUrl, null);
  assert.equal(noneStatus.boxState?.state, 'absent');
  const noneTicket = selfHost.tickets.issue(paired.deviceId, 'desktop', null, 'bot-none');
  const noneVncRes = await fetch(`${origin}/vnc/desktop/vnc.html?ticket=${noneTicket}`);
  assert.equal(noneVncRes.status, 403);

  // 4. Direct unproxied LAN Host header keeps the LAN origin instead of publicUrl (https://rokbot.example.com).
  const lanHost = `192.168.1.50:${hostAddr.port}`;
  const lanOrigin = `http://${lanHost}`;
  const lanStatus = await new Promise((resolve, reject) => {
    const req = http.request({
      host: '127.0.0.1',
      port: hostAddr.port,
      method: 'POST',
      path: '/api/getForeverBoxStatus',
      headers: {
        host: lanHost,
        authorization: `Bearer ${paired.token}`,
        'content-type': 'application/json',
      },
    }, res => {
      let body = '';
      res.on('data', c => { body += c; });
      res.on('end', () => resolve({ status: res.statusCode, body: JSON.parse(body) }));
    });
    req.on('error', reject);
    req.end(JSON.stringify({ id: 'bot-remote' }));
  });
  assert.equal(lanStatus.status, 200);
  assert.ok(lanStatus.body.vncUrl.startsWith(`${lanOrigin}/vnc/desktop/vnc.html?`), `expected LAN origin ${lanOrigin}, got ${lanStatus.body.vncUrl}`);

  const lanUrl = new URL(lanStatus.body.vncUrl);
  const lanPage = await rawHttpRequest(hostAddr.port, {
    path: `${lanUrl.pathname}${lanUrl.search}`,
    hostHeader: lanHost,
    originHeader: lanOrigin,
  });
  assert.equal(lanPage.status, 200);
  const lanWs = await rawHttpRequest(hostAddr.port, {
    path: lanUrl.searchParams.get('path'),
    hostHeader: lanHost,
    originHeader: lanOrigin,
    upgrade: true,
  });
  assert.equal(lanWs.status, 101);
});

test('a Bot on the built-in box works in the window its Bot computer shows: the kernel box seats it', async t => {
  const dataDir = await mkdtemp(join(tmpdir(), 'rokbot-builtin-desktop-'));
  t.after(() => rm(dataDir, { recursive: true, force: true }));
  const registry = await loadBoxRegistry(dataDir, {
    agentsRootDir: join(dataDir, 'host-data', 'agents'),
    env: { ROKBOT_BOX_HOST: 'box', ROKBOT_BOX_TOKEN: 'local' },
  });
  const calls = [];
  // forever-box's box: seats each Bot in a window of its own and shows that window in the viewer.
  const kernelBox = {
    async ensureReady(_ctx, agentId) { calls.push(['seat', agentId]); return { windowIndex: 9 }; },
    getAgentWindowIndex: agentId => (agentId === 'bot-a' ? 9 : undefined),
    maxWindows: () => 64,
  };
  // The SandBox built from a connection: the box's primary display, and streamed transfers.
  const connectionBox = {
    async ensureReady() { calls.push(['primary']); return { windowIndex: 1 }; },
    async openDownloadStream(_ctx, agentId, path) { calls.push(['stream', agentId, path]); return { chunks: async function* () {} }; },
  };
  const router = createBotBoxRouter({ registry, createSandBoxForConnection: () => connectionBox });
  router.defaultBox = kernelBox; // as host-extensions.mjs does once forever-box starts

  const box = router.createBotSandBoxProxy('bot-a');
  assert.deepEqual(await box.ensureReady({}), { windowIndex: 9 });
  assert.equal(box.getAgentWindowIndex('bot-a'), 9, 'the kernel finds the Bot\'s window through its box');
  assert.equal(box.maxWindows(), 64);
  assert.equal('getAgentWindowIndex' in box, true);
  await box.openDownloadStream({}, undefined, '/workspace/a.txt');
  assert.deepEqual(calls, [['seat', 'bot-a'], ['stream', 'bot-a', '/workspace/a.txt']]);

  // A Bot bound to a registered box keeps that box's own SandBox and nothing of the kernel box.
  await registry.add({ id: 'local-2', name: 'Second', kind: 'local', endpoint: { host: '127.0.0.1', execPort: 1337 } });
  await registry.setBotBinding('bot-b', 'local-2');
  const other = router.createBotSandBoxProxy('bot-b');
  assert.deepEqual(await other.ensureReady({}), { windowIndex: 1 });
  assert.equal(other.getAgentWindowIndex, undefined);
});
