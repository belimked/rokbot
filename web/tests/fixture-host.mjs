// Disposable Host for the web client's browser tests: the real Host server (host/server) on loopback
// with a temporary data directory, in front of a fixture Host core that answers with demo data.
//
//   node web/tests/fixture-host.mjs <RokBotLocal-web-*.zip>
//
// Prints one JSON line {origin, web, control, password} and runs until stdin closes: `origin` is the
// main listener (admin page and apps), `web` the web client's own listener and origin. The control
// address creates pairing codes, publishes notifications, reports what the core received,
// replaces the demo Bots and conversation (/scene) and adds usage rows (/usage) for documentation screenshots.
import { randomBytes } from 'node:crypto';
import { appendFile, mkdir, mkdtemp, readFile, rm, writeFile } from 'node:fs/promises';
import http from 'node:http';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { crc32, deflateSync } from 'node:zlib';
import { createSelfHostServer } from '../../host/server/index.mjs';
import { RateLimit } from '../../host/server/security.mjs';
import { CanvasStore } from '../../host/server/canvas-store.mjs';
import { compileCanvas } from '../../host/server/canvas-compile.mjs';

const AGENT = { id: 'demo', name: 'Demo Bot', title: '', description: '', role: 'assistant',
  harness: 'temporal', avatarShape: 'circle', avatarColor: 'blue', status: 'idle' };
const PASSWORD = 'demo-admin-password';

/** A solid 160×100 PNG: the conversation shows one image, as a Bot's screenshot reply does. */
function png(width = 160, height = 100) {
  const chunk = (type, data) => {
    const length = Buffer.alloc(4), body = Buffer.concat([Buffer.from(type), data]), crc = Buffer.alloc(4);
    length.writeUInt32BE(data.length); crc.writeUInt32BE(crc32(body));
    return Buffer.concat([length, body, crc]);
  };
  const header = Buffer.alloc(13);
  header.writeUInt32BE(width, 0); header.writeUInt32BE(height, 4); header[8] = 8; header[9] = 2;
  const rows = Buffer.concat(Array.from({ length: height }, () => Buffer.from([0, ...Array(width).fill([46, 125, 214]).flat()])));
  return Buffer.concat([Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]), chunk('IHDR', header), chunk('IDAT', deflateSync(rows)), chunk('IEND', Buffer.alloc(0))]);
}
const IMAGE = `data:image/png;base64,${png().toString('base64')}`;
const ENTRIES = [
  { kind: 'send-message', id: 'demo-1', seq: 1, timestampMs: 1767225600000, message: { type: 'text', content: 'Here is the screenshot.',
    images: [{ url: 'file:///data/runtime/host-data/agents/demo/attachments/demo.png', alt: 'Demo screenshot', width: 160, height: 100 }] } },
];

const bundle = process.argv[2];
if (!bundle) throw new Error('Usage: node web/tests/fixture-host.mjs <RokBotLocal-web-*.zip>');
const dataDir = await mkdtemp(join(tmpdir(), 'rokbot-web-fixture-'));
const received = { sends: [], uploads: [], methods: [] };
const streams = new Set();
let entries = ENTRIES, agents = [AGENT], rpc = {};

const body = request => new Promise((resolve, reject) => {
  const chunks = [];
  request.on('data', chunk => chunks.push(chunk)).on('end', () => {
    try { resolve(chunks.length ? JSON.parse(Buffer.concat(chunks)) : {}); } catch (error) { reject(error); }
  }).on('error', reject);
});
const json = (response, value, status = 200) => {
  response.writeHead(status, { 'content-type': 'application/json' });
  response.end(JSON.stringify(value ?? null));
};

// A Bot added outside the interface (an expert copy, an apprentice): the list as a whole, which the
// interface takes as it is (a lone "agent-upserted" needs the runtime's ordering it does not have here).
function upserted() {
  const frame = `data: ${JSON.stringify({ channel: 'agents', payload: { agents } })}\n\n`;
  for (const stream of streams) stream.write(frame);
}

function api(method, input) {
  received.methods.push(method);
  if (method === 'uploadAttachmentChunk') {
    received.uploads.push([input.filename, Buffer.from(input.bytesBase64, 'base64').toString()]);
    return { committedPath: '/demo/' + input.filename };
  }
  if (method === 'listAgents') return agents;
  if (['getAgentTranscriptTail', 'openAgentTail'].includes(method)) return { entries, nextBeforeSeq: null, cloudAgentPeerIds: [] };
  // The phone app reads the conversation through the windowed transcript API.
  if (['openAgentWindowed', 'getAgentTranscriptWindow'].includes(method)) return { entries, threadCounts: {} };
  if (method === 'getMcpState') return { servers: [] };
  if (method === 'readAttachmentImage') return { dataUrl: IMAGE };
  if (['skillsCatalog', 'getMcpCatalog', 'getTrays', 'getEffectiveMcpPlugins', 'getAsyncTasks', 'getSubagents',
    'getAgentWorkflows'].includes(method) || method.startsWith('list')) return [];
  if (method === 'createAgent') {
    received.created = [...(received.created ?? []), input];
    const agent = { ...AGENT, ...input, id: `new-${agents.length}`, harness: 'local', isGroup: false, memberIds: [], createdAt: Date.now(), updatedAt: Date.now() };
    agents = [agent, ...agents];
    upserted();
    return { agent, transcript: [] };
  }
  // A copy of an expert (host/server/experts.mjs) becomes a Bot of its own.
  if (method === 'importLocalSharedBot') {
    received.imported = [...(received.imported ?? []), input];
    const profile = input.recipe?.profile ?? {};
    const agent = { ...AGENT, name: profile.name, title: profile.title ?? '', description: profile.description ?? '', id: input.agentId,
      harness: 'local', isGroup: false, memberIds: [], createdAt: Date.now(), updatedAt: Date.now() };
    agents = [agent, ...agents];
    upserted();
    return { agent };
  }
  // What the running Host answers by action, e.g. the task snapshots (scene `rpc`, keyed action or action:agentId).
  if (method === 'localApplicationRpc') return rpc[`${input.action}:${input.agentId}`] ?? rpc[input.action] ?? null;
  if (method === 'kickstartAgent') return { isIntroductionInFlight: true };
  if (method === 'sendPrompt') { received.sends.push(input); return { accepted: true }; }
  if (['respondToWidget', 'resolveAutoReviewApproval'].includes(method)) {
    received.answers = [...(received.answers ?? []), { method, ...input }];
    return { accepted: true };
  }
  if (method === 'promptAcceptanceStatus') return { outcome: 'not_found' };
  return method.startsWith('get') ? {} : null;
}

let host;
const core = http.createServer(async (request, response) => {
  try {
    const path = request.url.split('?')[0];
    if (request.method === 'GET' && path === '/events') {
      response.writeHead(200, { 'content-type': 'text/event-stream', 'cache-control': 'no-store' });
      response.write('id: fixture-1\ndata: {}\n\n');
      streams.add(response);
      return response.on('close', () => streams.delete(response));
    }
    if (request.method === 'POST' && path.startsWith('/api/')) return json(response, api(path.slice(5), await body(request)));
    if (path === '/__control/pairing') return json(response, await host.auth.createPairing());
    if (path === '/__control/received') return json(response, { ...received, devices: host.auth.devices() });
    // Demo scenes for documentation screenshots: Bots, one conversation and the profile name.
    if (path === '/__control/scene') {
      const scene = await body(request);
      if (scene.agents) agents = scene.agents;
      if (scene.entries) entries = scene.entries;
      if (scene.rpc) rpc = scene.rpc;
      if (scene.displayName) await host.profile.save({ displayName: scene.displayName, avatarDataUrl: null });
      return json(response, { ok: true });
    }
    // Usage ledger rows (host/runtime/usage-ledger.mjs) for the usage screenshots.
    // Optional `routing` (model.env, for profile and provider names) and `prices` (usage-prices.json).
    if (path === '/__control/usage') {
      const { rows = [], routing, prices } = await body(request);
      if (routing) await writeFile(join(dataDir, 'model.env'), `ROKBOT_MODEL_ROUTING=${JSON.stringify(routing)}\n`);
      if (prices) await writeFile(join(dataDir, 'usage-prices.json'), JSON.stringify(prices));
      await mkdir(join(dataDir, 'usage'), { recursive: true });
      const days = Map.groupBy(rows, row => row.at.slice(0, 10));
      for (const [day, group] of days) await appendFile(join(dataDir, 'usage', `${day}.jsonl`), group.map(row => JSON.stringify(row) + '\n').join(''));
      return json(response, { ok: true, rows: rows.length });
    }
    // A canvas as a Bot's WriteCanvas would store it, for the canvas screenshots and tests.
    if (path === '/__control/canvas') {
      const { agentId, title, source, visibility, updatedAtMs } = await body(request);
      const store = new CanvasStore(dataDir, { compile: compileCanvas });
      const written = await store.write({ agentId, title, source });
      if (!written.ok) return json(response, written, 400);
      let meta = written.meta;
      if (visibility === 'public') meta = await store.setVisibility(meta.id, 'public');
      if (Number.isFinite(updatedAtMs)) {
        meta = { ...meta, updatedAtMs, createdAtMs: Math.min(meta.createdAtMs, updatedAtMs) };
        await writeFile(join(dataDir, 'canvases', meta.id, 'meta.json'), JSON.stringify(meta));
      }
      return json(response, { id: meta.id, token: meta.token, visibility: meta.visibility ?? 'private' });
    }
    if (path === '/__control/notify') return json(response, await host.notifications.publish(await body(request)));
    if (path === '/__control/web-client') {
      const { enabled } = await body(request);
      return json(response, await host.webClient.setEnabled(enabled));
    }
    json(response, { error: 'Unknown fixture route' }, 404);
  } catch (error) {
    json(response, { error: String(error.message ?? error) }, error.status ?? 500);
  }
});
await new Promise(resolve => core.listen(0, '127.0.0.1', resolve));
const coreUrl = `http://127.0.0.1:${core.address().port}`;

// Every test browser signs in from 127.0.0.1, more often than the Host allows one address per minute.
class TestRateLimit extends RateLimit {
  check(key, limit = 10, windowMs) { return super.check(key, limit * 20, windowMs); }
}
host = await createSelfHostServer({
  dataDir, hostUrl: coreUrl, internalToken: randomBytes(24).toString('base64url'),
  vncUrl: coreUrl, forkVncUrl: coreUrl, rateLimit: new TestRateLimit(),
});
await host.auth.setup(host.auth.setupKey, PASSWORD);
await host.webClient.install(await readFile(bundle));
const address = await host.start(0, '127.0.0.1');
process.stdout.write(`${JSON.stringify({ origin: `http://127.0.0.1:${address.port}`,
  web: `http://127.0.0.1:${host.webServer.address().port}`, control: `${coreUrl}/__control`, password: PASSWORD })}\n`);

async function stop() {
  for (const stream of streams) stream.destroy();
  await host.close();
  await new Promise(resolve => core.close(resolve));
  await rm(dataDir, { recursive: true, force: true });
  process.exit(0);
}
process.stdin.resume();
process.stdin.on('end', stop);
process.on('SIGINT', stop);
process.on('SIGTERM', stop);
