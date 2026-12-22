// A fake Host core, a fake help center and the real Host service in front of them, for the HTTP
// tests of the system assistant, "Feedback" and the apprentice learning period.
import assert from 'node:assert/strict';
import { mkdir, mkdtemp, rm } from 'node:fs/promises';
import http from 'node:http';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { PRIMARY_USER_ID } from '../server/tenants.mjs';

export const SECRET = 'rokbot-help-test-secret-0123456789abcdefghij';
export const INTERNAL = 't'.repeat(40);

const listen = server => new Promise(done => server.listen(0, '127.0.0.1', () => done(`http://127.0.0.1:${server.address().port}`)));
const readBody = async req => { const chunks = []; for await (const c of req) chunks.push(c); return chunks.length ? JSON.parse(Buffer.concat(chunks).toString('utf8') || '{}') : {}; };
const reply = (res, status, value) => { res.writeHead(status, { 'content-type': 'application/json' }); res.end(JSON.stringify(value)); };

export async function helpHost(t, { helpEnv: envOverride = null, centerDown = false, coreReply = null, centerReply = null, serverOptions = {} } = {}) {
  const { createSelfHostServer } = await import('../server/index.mjs');
  const dataDir = await mkdtemp(join(tmpdir(), 'rokbot-help-http-'));
  const hostDataDir = join(dataDir, 'host-data');
  await mkdir(hostDataDir, { recursive: true });
  const agents = [{ id: 'aaaaaaaa-1111-4111-8111-111111111111', name: '小李' }], coreCalls = [];
  const core = http.createServer(async (req, res) => {
    const path = (req.url || '').split('?')[0];
    if (req.method === 'GET' && path === '/events') { res.writeHead(200, { 'content-type': 'text/event-stream' }); res.write(': ok\n\n'); return; }
    const method = path.replace(/^\/api\//, ''), body = await readBody(req);
    coreCalls.push([method, body]);
    const answer = coreReply?.(method, body, agents);
    if (answer !== undefined) return reply(res, 200, answer);
    if (method === 'listAgents') return reply(res, 200, agents);
    if (method === 'importLocalSharedBot') { agents.push({ id: body.agentId, ...body.recipe.profile }); return reply(res, 200, { agent: { id: body.agentId, name: body.recipe.profile.name } }); }
    if (method === 'deleteAgents') return reply(res, 200, { deletedIds: body.ids ?? [] });
    if (method === 'updateAgent') return reply(res, 200, { id: body.id });
    return reply(res, 200, { ok: true });
  });
  const centerCalls = [];
  const center = http.createServer(async (req, res) => {
    const url = new URL(req.url, 'http://x');
    const body = req.method === 'POST' ? await readBody(req) : null;
    centerCalls.push([req.method, url.pathname + url.search, req.headers.authorization, body]);
    if (centerDown) return reply(res, 502, { error: 'kb-unavailable' });
    if (req.headers.authorization !== `Bearer ${SECRET}`) return reply(res, 401, { error: 'unauthorized' });
    if (url.pathname === '/api/kb/search') return reply(res, 200, { items: [{ title: '怎么招学徒', text: '点 ＋ → 招一个学徒', source: 'kb/hire.md', score: 0.8 }] });
    const answer = centerReply?.(req.method, url.pathname, body);
    if (answer !== undefined) return reply(res, answer.status ?? 200, answer.json);
    if (url.pathname === '/api/host/unread') return reply(res, 200, { unread: url.searchParams.get('user') === PRIMARY_USER_ID ? 2 : 0 });
    return reply(res, 404, { error: 'not-found' });
  });
  const coreUrl = await listen(core), centerUrl = await listen(center);
  const helpEnv = envOverride ?? { ROKBOT_HELP_API_URL: centerUrl, ROKBOT_HELP_PUBLIC_URL: 'https://help.example.com', ROKBOT_HELP_HOST_ID: 'vm-61', ROKBOT_HELP_SECRET: SECRET };
  const server = await createSelfHostServer({ dataDir, hostDataDir, hostUrl: coreUrl, vncUrl: coreUrl, forkVncUrl: coreUrl, internalToken: INTERNAL, helpEnv, ...serverOptions });
  await server.start(0, '127.0.0.1', 0);
  const origin = `http://127.0.0.1:${server.server.address().port}`;
  t.after(async () => {
    server.systemAssistants.stop();
    // A check still running writes into the data directory; it ends before that is removed.
    await server.systemAssistants.running?.catch(() => {});
    await server.close();
    core.closeAllConnections?.(); center.closeAllConnections?.();
    await new Promise(done => core.close(done));
    await new Promise(done => center.close(done));
    await rm(dataDir, { recursive: true, force: true, maxRetries: 5 });
  });
  const setup = await fetch(`${origin}/admin/api/setup`, { method: 'POST', headers: { 'content-type': 'application/json', 'x-rokbot-csrf': '1', origin },
    body: JSON.stringify({ setupKey: server.auth.setupKey, password: 'admin-password-123' }) });
  assert.equal(setup.status, 200);
  const cookie = setup.headers.get('set-cookie').split(';')[0];
  const admin = async (method, path, body) => {
    const res = await fetch(`${origin}${path}`, { method, headers: { cookie, ...(method !== 'GET' ? { 'x-rokbot-csrf': '1', origin } : {}),
      ...(body !== undefined ? { 'content-type': 'application/json' } : {}) }, ...(body !== undefined ? { body: JSON.stringify(body) } : {}) });
    return { status: res.status, json: await res.json().catch(() => null) };
  };
  const pair = async userId => {
    const key = await admin('POST', '/admin/api/pairing-keys', { userId });
    const res = await fetch(`${origin}/connect/pair`, { method: 'POST', headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ pairingKey: key.json.pairingKey, deviceName: `${userId} Mac`, platform: 'desktop' }) });
    return (await res.json()).token;
  };
  const device = async (token, method, path, body) => {
    const res = await fetch(`${origin}${path}`, { method, headers: { authorization: `Bearer ${token}`, ...(body !== undefined ? { 'content-type': 'application/json' } : {}) },
      ...(body !== undefined ? { body: JSON.stringify(body) } : {}) });
    return { status: res.status, json: await res.json().catch(() => null) };
  };
  return { server, origin, dataDir, agents, coreCalls, centerCalls, admin, pair, device, helpEnv };
}

