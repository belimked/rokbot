import assert from 'node:assert/strict';
import { execFileSync, spawnSync } from 'node:child_process';
import { createHmac, randomBytes } from 'node:crypto';
import { existsSync } from 'node:fs';
import { chmod, mkdir, mkdtemp, readdir, readFile, rm, stat, writeFile } from 'node:fs/promises';
import http from 'node:http';
import { createConnection } from 'node:net';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import test from 'node:test';
import { fileURLToPath } from 'node:url';
import { runInNewContext } from 'node:vm';
import { Vault, boxTransitionEnabled, isBoxReference } from '../server/vault.mjs';
import { compileCredentialRedactor } from '../runtime/vault-redaction.mjs';
import { installAgentBoundCards } from '../runtime/agent-bound-cards.mjs';
import { captureToolCompletion, runJournaledTool, withToolJournalScope } from '../runtime/reliability/tool-journal.mjs';
import { patchBoxSecretsApplyLoop } from '../runtime/reliability/prepare.mjs';
import { postWithFallback } from '../runtime/model-common.mjs';
import { BOX_ENV_RESOLVER, installVaultConsole, legacyVaultBoxPolicy } from '../runtime/vault-host.mjs';
import { startVaultExport } from '../server/vault-export.mjs';
import { PRIMARY_USER_ID } from '../server/tenants.mjs';

const FAKE = 'fake-value+/测试 &';
const FAKE_2 = 'fake-value-for-rotation!!';
const B64 = Buffer.from(FAKE).toString('base64');
const SUSPICIOUS = 'ghp_' + 'Z'.repeat(36);

async function fixture(t, { key = true } = {}) {
  const dir = await mkdtemp(join(tmpdir(), 'rokbot-vault-'));
  t.after(() => rm(dir, { recursive: true, force: true }));
  const keyFile = join(dir, 'master.key');
  const keyBytes = randomBytes(32);
  if (key) await writeFile(keyFile, keyBytes, { mode: 0o600 });
  const vault = new Vault(dir, { keyFile });
  return { vault, dir, keyFile, keyBytes };
}

function envFor(t, values) {
  const old = Object.fromEntries(Object.keys(values).map(key => [key, process.env[key]]));
  Object.assign(process.env, values);
  t.after(() => { for (const [key, value] of Object.entries(old)) {
    if (value === undefined) delete process.env[key]; else process.env[key] = value;
  } });
}

function noValue(text, ...values) {
  for (const value of values) assert.ok(!text.includes(value), 'response or persistent data includes a fake credential');
}

test('the private export socket filters strings and refuses malformed requests or a missing key', { skip: process.platform === 'win32' }, async t => {
  const { dir, vault, keyFile } = await fixture(t);
  vault.create({ name: 'EXPORT', value: FAKE });
  const path = join(dir, 'export', 'r');
  const close = await startVaultExport(path, vault);
  try {
    assert.equal((await stat(path)).mode & 0o777, 0o600);
    const request = async body => {
      const socket = createConnection(path);
      socket.on('connect', () => socket.end(body));
      const chunks = [];
      for await (const chunk of socket) chunks.push(chunk);
      return Buffer.concat(chunks).toString();
    };
    assert.deepEqual(JSON.parse(await request(JSON.stringify([FAKE, B64, SUSPICIOUS, 'safe']))).slice(0, 2), ['[凭证:EXPORT]', '[凭证:EXPORT]']);
    noValue(await request(JSON.stringify([SUSPICIOUS])), SUSPICIOUS);
    assert.equal(await request('{}'), '');
    await rm(keyFile);
    assert.equal(await request(JSON.stringify([FAKE])), '');
  } finally { await close(); }
});

test('Box transition is limited to the only primary account and the built-in default box', async t => {
  const { dir, vault } = await fixture(t);
  const ownerDir = join(dir, 'tenants');
  await mkdir(ownerDir);
  await writeFile(join(ownerDir, 'bot-owners.json'), JSON.stringify({ primaryUserId: PRIMARY_USER_ID }));
  const auth = users => writeFile(join(dir, 'auth.json'), JSON.stringify({ users }));
  const primary = { id: PRIMARY_USER_ID };
  await auth([primary]);
  const box = id => ({ mode: 'box', entry: { builtin: id === 'local' }, connection: { boxId: id } });
  const permits = legacyVaultBoxPolicy({ dataDir: dir, hostDataDir: dir,
    boxRegistry: { resolveConnectionForBot: id => box(id === 'other-box' ? 'remote' : 'local') } });
  assert.equal(permits('bot-A'), true);
  assert.equal(permits('other-box'), false);
  const { id } = vault.saveCard({ botId: 'bot-A', name: 'TEST_SINGLE_USER', value: FAKE });
  const ref = { TEST_SINGLE_USER: `ROKBOT_VAULT_REF_V1:${id}` };
  assert.deepEqual(vault.resolveBoxEnvironment(ref, true, permits), { TEST_SINGLE_USER: FAKE });
  await auth([primary, { id: 'member' }]);
  assert.deepEqual(vault.resolveBoxEnvironment(ref, true, permits), {});
});

test('vault round trip is envelope-encrypted, authenticated and atomic across readers; audit is metadata only', async t => {
  const { vault, dir, keyFile, keyBytes } = await fixture(t);
  const reader = new Vault(dir, { keyFile });
  assert.equal(reader.redactor()(FAKE), FAKE);
  const first = vault.create({ name: 'FAKE_TOKEN', type: 'http-bearer', purpose: 'test only', value: FAKE, allowedBots: ['bot-A'] });
  const other = vault.create({ name: 'OTHER_TOKEN', value: FAKE, allowedBots: '*' });
  assert.equal(reader.redactor()(FAKE), '[凭证:FAKE_TOKEN]');
  const raw = await readFile(vault.file, 'utf8');
  noValue(raw, FAKE, B64);
  assert.equal((await stat(vault.file)).mode & 0o777, 0o600);
  const data = JSON.parse(raw);
  assert.notEqual(data.entries[0].sealed.nonce, data.entries[1].sealed.nonce);
  assert.notEqual(data.entries[0].wrappedKey.nonce, data.entries[1].wrappedKey.nonce);
  assert.notEqual(data.entries[0].sealed.ciphertext, data.entries[1].sealed.ciphertext);
  assert.match(first.fingerprint, /^[0-9a-f]{8}$/);
  assert.equal(first.fingerprint, other.fingerprint);
  vault.remove(other.id);
  const updated = vault.update(first.id, { value: FAKE_2, allowedBots: ['bot-B'] });
  assert.notEqual(updated.fingerprint, first.fingerprint);
  assert.deepEqual(updated.allowedBots, ['bot-B']);
  assert.equal(reader.redactor()(FAKE_2), '[凭证:FAKE_TOKEN]');
  assert.equal(reader.redactor()(FAKE), FAKE);
  const view = vault.list();
  assert.deepEqual(view.audit.map(row => row.operation), ['rotate', 'delete', 'create', 'create']);
  assert.ok(view.audit.every(row => Object.keys(row).sort().join() === 'name,operation,time'));
  noValue(JSON.stringify(view), FAKE, FAKE_2, B64, 'wrappedKey', 'ciphertext');

  const tampered = JSON.parse(await readFile(vault.file, 'utf8'));
  tampered.entries[0].name = 'OTHER_NAME';
  // Recompute the outer MAC in this fake fixture to specifically exercise per-entry GCM AAD.
  tampered.integrity = createHmac('sha256', keyBytes).update('vault-snapshot/v1\0')
    .update(JSON.stringify([tampered.entries, tampered.audit])).digest('hex');
  await writeFile(vault.file, JSON.stringify(tampered));
  assert.throws(() => reader.redactor(), /数据损坏/);
});

test('missing, wrong and loose-mode keys are explicit; neither an empty nor an existing vault is rewritten', async t => {
  const { vault, keyFile, keyBytes } = await fixture(t, { key: false });
  const create = () => vault.create({ name: 'FAKE_TOKEN', value: FAKE });
  assert.throws(create, { status: 503, message: /主密钥缺失/ });
  assert.equal(vault.redactor()(FAKE), FAKE, 'unenrolled instances can still chat');
  assert.equal(existsSync(vault.file), false);
  await writeFile(keyFile, keyBytes, { mode: 0o600 });
  create();
  const raw = await readFile(vault.file, 'utf8');
  await rm(keyFile);
  assert.throws(() => vault.redactor(), /主密钥缺失/);
  await writeFile(keyFile, randomBytes(32), { mode: 0o600 });
  assert.throws(create, /主密钥不匹配/);
  await writeFile(keyFile, keyBytes);
  await chmod(keyFile, 0o644);
  assert.throws(create, /主密钥缺失或无效/);
  assert.equal(await readFile(vault.file, 'utf8'), raw);
  await chmod(keyFile, 0o600);
  assert.equal(vault.redactor()(FAKE), '[凭证:FAKE_TOKEN]');
});

test('redaction handles common encodings and overlapping values; unknown formats are opt-in at the call site', () => {
  const redact = compileCredentialRedactor([{ name: 'CRED', value: FAKE },
    { name: 'LEFT', value: '12345678' }, { name: 'RIGHT', value: '56789abc' }], ['github']);
  const encodings = [FAKE, B64, Buffer.from(FAKE).toString('base64url'), encodeURIComponent(FAKE),
    new URLSearchParams({ v: FAKE }).toString().slice(2)];
  assert.equal(redact(encodings.join(' ')), encodings.map(() => '[凭证:CRED]').join(' '));
  assert.equal(redact('123456789abc'), '[凭证:LEFT]');
  assert.equal(redact(SUSPICIOUS), SUSPICIOUS);
  assert.match(redact(SUSPICIOUS, { detect: true }), /请用保险箱/);
  assert.equal(redact('SK-short, AKIA' + 'Z'.repeat(16), { detect: true }), 'SK-short, AKIA' + 'Z'.repeat(16));
  const long = 'ordinary text '.repeat(20_000);
  assert.equal(redact(long + FAKE), long + '[凭证:CRED]');
});

test('real admin gateway requires session, CSRF and origin; the device prompt is scrubbed before proxying', {
  skip: !existsSync(new URL('../server/node_modules/ws/package.json', import.meta.url)) && 'run npm ci --prefix host/server',
}, async t => {
  const { dir, keyFile, vault } = await fixture(t);
  const { createSelfHostServer } = await import('../server/index.mjs');
  const received = [];
  const core = http.createServer(async (req, res) => {
    const parts = [];
    for await (const part of req) parts.push(part);
    if (req.url === '/api/sendPrompt') received.push(JSON.parse(Buffer.concat(parts)));
    res.writeHead(200, { 'content-type': 'application/json' });
    res.end(JSON.stringify({ ok: true, content: FAKE }));
  });
  await new Promise(resolve => core.listen(0, '127.0.0.1', resolve));
  t.after(() => new Promise(resolve => { core.close(resolve); core.closeAllConnections(); }));
  const coreUrl = `http://127.0.0.1:${core.address().port}`;
  const token = 'v'.repeat(40);
  const host = await createSelfHostServer({ dataDir: dir, vaultKeyFile: keyFile, hostUrl: coreUrl, vncUrl: coreUrl, forkVncUrl: coreUrl, internalToken: token });
  await host.start(0, '127.0.0.1');
  t.after(() => host.close());
  const origin = `http://127.0.0.1:${host.server.address().port}`;
  const password = 'fake-admin-pass-123';
  await host.auth.setup(host.auth.setupKey, password);
  const device = await host.auth.pair({ password, deviceName: 'Fake Desktop', platform: 'desktop' });
  const login = await host.auth.login(password);
  const cookie = `rokbot_admin=${login}`;
  const entry = { name: 'TEST_AUTH', value: FAKE, allowedBots: ['bot-A'] };
  const api = '/admin/api/vault';
  async function call(path, method, body, headers) {
    const response = await fetch(origin + path, { method, body: body === undefined ? undefined : JSON.stringify(body),
      headers: { 'content-type': 'application/json', ...headers } });
    const text = await response.text();
    noValue(text, FAKE, FAKE_2, B64);
    return { status: response.status, data: JSON.parse(text) };
  }
  const admin = { cookie, 'x-rokbot-csrf': '1', origin };
  const deviceAuth = { authorization: `Bearer ${device.token}` };
  assert.equal((await call(api, 'GET', undefined, deviceAuth)).status, 401);
  assert.equal((await call(api, 'POST', entry, { cookie })).status, 403);
  assert.equal((await call(api, 'POST', entry, { ...admin, origin: 'https://other.invalid' })).status, 403);
  const created = await call(api, 'POST', entry, admin);
  assert.equal(created.status, 201);
  assert.equal((await call(api, 'GET', undefined, admin)).data.entries[0].name, 'TEST_AUTH');
  const card = { name: 'TEST_CARD', botId: 'bot-A', value: FAKE_2 };
  assert.equal((await call('/internal/vault/card', 'POST', card, deviceAuth)).status, 401);
  assert.equal((await call('/internal/vault/card', 'POST', card, { authorization: `Bearer ${token}` })).status, 200);
  assert.deepEqual(vault.list().entries.find(item => item.name === 'TEST_CARD').allowedBots, ['bot-A']);
  const prompt = `${FAKE} ${B64} ${SUSPICIOUS}`;
  const sent = await call('/api/sendPrompt', 'POST', { agentId: 'bot-A', prompt, replyQuote: FAKE }, deviceAuth);
  assert.equal(sent.status, 200);
  assert.equal(sent.data.content, '[凭证:TEST_AUTH]');
  assert.deepEqual(received, [{ agentId: 'bot-A', prompt: '[凭证:TEST_AUTH] [凭证:TEST_AUTH] [疑似凭证:github；请用保险箱]', replyQuote: '[凭证:TEST_AUTH]' }]);
  const path = `${api}/${created.data.id}`;
  assert.equal((await call(path, 'PATCH', { value: FAKE_2, allowedBots: '*' }, admin)).status, 200);
  assert.equal((await call(path, 'DELETE', undefined, deviceAuth)).status, 403);
  assert.equal((await call(path, 'DELETE', undefined, admin)).status, 200);
  await rm(keyFile);
  assert.equal((await call('/api/sendPrompt', 'POST', { prompt: FAKE_2 }, deviceAuth)).status, 503);
  assert.equal(received.length, 1);
});

test('bound card stores the value under only the originating Bot, injects a reference, and the box patch resolves it', async t => {
  const { dir, vault } = await fixture(t);
  let entry = { id: 'card', kind: 'send-message', message: { type: 'secret-request', secretRequest: { target: { kind: 'box-env', name: 'CARD_TOKEN' } } } };
  const session = { id: 'bot-A', db: { getEntryById: () => entry, updateTranscriptEntry: (_id, fn) => (entry = fn(entry)) } };
  const legacy = {};
  const tm = { sessions: { async ensureActionTarget() {}, activeSession: session, inMemoryTranscriptAgentId: session.id },
    widgetResponses: { submitSecret() {}, routeSecret(_botId, target, value) { legacy[target.name] = value; return true; } } };
  const vaultCard = { boxEnv: boxTransitionEnabled({}), save: async input => vault.saveCard(input).id };
  installAgentBoundCards(tm, { vaultCard });
  await tm.widgetResponses.submitSecret('card', FAKE, session.id);
  assert.ok(entry.secretProvided);
  assert.ok(isBoxReference(legacy.CARD_TOKEN));
  noValue(JSON.stringify(legacy), FAKE, B64);
  assert.deepEqual(vault.list().entries[0].allowedBots, ['bot-A']);
  assert.equal(vault.list().audit[0].botId, 'bot-A');
  assert.throws(() => vault.saveCard({ name: 'CARD_TOKEN', botId: 'bot-B', value: FAKE_2 }), { status: 409 });
  const file = join(dir, 'fixture.cjs');
  await writeFile(file, await readFile(new URL('./fixtures/box-secrets-apply-loop-7891cb0.cjs', import.meta.url)));
  await patchBoxSecretsApplyLoop(file);
  const updates = [];
  let enabled = true;
  const Applier = runInNewContext(`${await readFile(file, 'utf8')}\nBoxSecretsApplier`, {
    effectiveBoxSecrets: value => value, buildBoxSecretsEnv: value => value,
    [BOX_ENV_RESOLVER]: secrets => vault.resolveBoxEnvironment(secrets, enabled),
  });
  const applier = Object.assign(new Applier(), { desired: legacy, desiredGeneration: 1, appliedGeneration: 0,
    appliedWaiters: [], log() {}, applyToBox: (_ctx, update) => { updates.push(update); } });
  await applier.runApplyLoop({});
  assert.equal(updates[0].env.CARD_TOKEN, FAKE);
  enabled = false;
  applier.desiredGeneration++;
  await applier.runApplyLoop({});
  assert.equal(updates[1].env.CARD_TOKEN, undefined);
  assert.equal(updates[1].replace, true);
  vaultCard.boxEnv = false;
  entry = { ...entry, secretProvided: false, message: { ...entry.message, secretRequest: { target: { kind: 'box-env', name: 'VAULT_ONLY' } } } };
  await tm.widgetResponses.submitSecret('card', FAKE_2, session.id);
  assert.ok(entry.secretProvided);
  assert.equal(legacy.VAULT_ONLY, undefined);
  assert.equal(vault.redactor()(FAKE_2), '[凭证:VAULT_ONLY]');
});

test('model POST, console and durable tool outputs strip known credentials without changing authorization headers', async t => {
  const { dir, keyFile, vault } = await fixture(t);
  envFor(t, { ROKBOT_DATA_DIR: dir, ROKBOT_VAULT_KEY_FILE: keyFile, SAND_DATA_ROOT: dir });
  vault.create({ name: 'TEST_KEY', value: FAKE });
  const auth = { authorization: 'Bearer fake-model-service-auth' };
  await postWithFallback({ url: 'https://model.invalid', apiKey: 'fake-model-service-auth', headers: auth, state: { dropped: new Set() },
    build: () => ({ messages: [{ role: 'user', content: FAKE }, { role: 'tool', content: B64 }] }),
    fetchImpl: async (_url, request) => {
      assert.equal(request.headers, auth);
      assert.deepEqual(JSON.parse(request.body).messages.map(row => row.content), ['[凭证:TEST_KEY]', '[凭证:TEST_KEY]']);
      return { ok: true };
    } });
  const logs = [];
  const output = { log: (_, text) => logs.push(text) };
  installVaultConsole(dir, output);
  output.log('Tool failed: %s', FAKE); assert.deepEqual(logs, ['Tool failed: [凭证:TEST_KEY]']);
  const args = { descriptor: { toolCallId: 'fake-tool', toolName: 'Read' }, argumentsText: '{}',
    captureDelivery: () => ({ output: B64 }),
    execute: async () => {
      captureToolCompletion('fake-tool', { toBinary: () => Buffer.from(`proto\0${FAKE}`) });
      return { result: FAKE };
    } };
  const run = input => withToolJournalScope('test-agent', () => runJournaledTool(input));
  assert.deepEqual(await run(args), { result: '[凭证:TEST_KEY]' });
  const files = await readdir(join(dir, 'tool-execution-journal'), { recursive: true });
  const results = files.filter(file => file.endsWith('/result.v8'));
  assert.equal(results.length, 1);
  noValue((await readFile(join(dir, 'tool-execution-journal', results[0]))).toString(), FAKE, B64);
  await run({ ...args, execute: () => assert.fail('must replay, not re-execute'), onReplay(delivery, result, completion) {
    assert.equal(completion, undefined);
    assert.deepEqual(delivery, { output: '[凭证:TEST_KEY]' });
    assert.equal(result.result, '[凭证:TEST_KEY]');
  } });
});

test('deploy provisions a root-only key and the archive transport does not mount it', () => {
  execFileSync('python3', ['-B', fileURLToPath(new URL('./vault_deployment.py', import.meta.url))]);
});

test('trusted export filter scrubs before output and emits nothing with a missing key', async t => {
  const { dir, keyFile, vault } = await fixture(t);
  vault.create({ name: 'EXPORT_KEY', value: FAKE });
  const script = fileURLToPath(new URL('../tools/vault-redact.mjs', import.meta.url));
  const run = () => spawnSync(process.execPath, [script], { encoding: 'utf8', input: `# Markdown\n${B64}\n`,
    env: { ...process.env, ROKBOT_DATA_DIR: dir, ROKBOT_VAULT_KEY_FILE: keyFile } });
  const ok = run();
  assert.equal(ok.status, 0);
  assert.equal(ok.stdout, '# Markdown\n[凭证:EXPORT_KEY]\n');
  await rm(keyFile);
  const fail = run();
  assert.equal(fail.status, 1);
  assert.equal(fail.stdout, '');
  noValue(fail.stderr, FAKE, B64);
});
