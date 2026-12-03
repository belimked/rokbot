// Exercises the desktop updater's app.asar handling and prints one JSON line of results.
// Runs under plain Node (optionally with --import ./electron-asar-shim.mjs), under Electron with
// ELECTRON_RUN_AS_NODE=1, and as an Electron main-process entry script.
//
//   node [--import <shim>] asar-fs-probe.mjs <work dir>
import { createHash, generateKeyPairSync, sign } from 'node:crypto';
import http from 'node:http';
import path from 'node:path';

const clients = new URL('../../clients/', import.meta.url);
const delta = await import(new URL('shared/delta.mjs', clients));
const updaterMod = await import(new URL('desktop/updater.mjs', clients));
const asarInstall = await import(new URL('desktop/asar-install.mjs', clients));
// Fixture files are written with the raw module when it exists so that writing them does not
// depend on the code under test; pre-fix trees fall back to node:fs (writes are not wrapped).
let rawFs = null;
try { rawFs = await import(new URL('shared/raw-fs.mjs', clients)); } catch {}
const fsp = await import('node:fs/promises');
const write = rawFs?.writeFile ?? fsp.writeFile;
const mkdir = rawFs?.mkdir ?? fsp.mkdir;

const work = path.resolve(process.argv[2] ?? '.');
const sha = bytes => createHash('sha256').update(bytes).digest('hex');

function syntheticAsar(files, payload) {
  const json = Buffer.from(JSON.stringify({ files }), 'utf8');
  // Same layout as @electron/asar, so Electron itself accepts it as an archive.
  const aligned = 8 + Math.ceil(json.length / 4) * 4;
  const buf = Buffer.alloc(8 + aligned + Buffer.byteLength(payload));
  buf.writeUInt32LE(4, 0);
  buf.writeUInt32LE(aligned, 4);
  buf.writeUInt32LE(aligned - 4, 8);
  buf.writeInt32LE(json.length, 12);
  json.copy(buf, 16);
  buf.write(payload, 8 + aligned, 'utf8');
  return { bytes: buf, sha256: sha(buf), headerSha256: sha(json) };
}

const results = { runtime: process.versions.electron ? `electron ${process.versions.electron}` : `node ${process.version}`,
  runAsNode: process.env.ELECTRON_RUN_AS_NODE === '1', rawFs: rawFs?.rawFsSource?.() ?? null };
const step = async (name, fn) => {
  try {
    results[name] = { ok: true, value: await fn() };
  } catch (err) {
    results[name] = { ok: false, error: String(err?.message ?? err) };
  }
};

const resources = path.join(work, 'Resources');
const profile = path.join(work, 'profile');
await mkdir(resources, { recursive: true });
await mkdir(profile, { recursive: true });
const oldAsar = syntheticAsar({ 'index.js': { size: 3, offset: '0' } }, 'X'.repeat(40000));
const newAsar = syntheticAsar({ 'index.js': { size: 3, offset: '0' }, 'new.js': { size: 6, offset: '40000' } }, `${'X'.repeat(40000)}rokbot`);
const appAsar = path.join(resources, 'app.asar');
await write(appAsar, oldAsar.bytes);
const execPath = path.join(work, 'RokBot');
await write(execPath, '#!/bin/sh\n', { mode: 0o755 });
const deltaBytes = delta.createDeltaBuffer(oldAsar.bytes, newAsar.bytes);
const deltaFile = path.join(work, 'asar.rbdelta');
await write(deltaFile, deltaBytes);

// verifyMacAppBundle's pre-check (31ad7dc): access(app.asar, R_OK) before reading the header.
await step('accessAppAsar', async () => {
  await (rawFs?.access ?? fsp.access)(appAsar, fsp.constants.R_OK);
  return 'readable';
});

// The exact calls the update path makes on a real app.asar.
await step('readAsarHeaderInfo', async () => {
  const hdr = await delta.readAsarHeaderInfo(appAsar);
  if (hdr.headerSha256 !== oldAsar.headerSha256) throw new Error('header digest mismatch');
  return hdr.headerSha256.slice(0, 12);
});
await step('sha256File', async () => {
  const digest = await delta.sha256File(appAsar);
  if (digest !== oldAsar.sha256) throw new Error('digest mismatch');
  return digest.slice(0, 12);
});
await step('applyDeltaFile', async () => {
  const out = path.join(work, 'out', 'target.asar');
  const res = await delta.applyDeltaFile(appAsar, deltaFile, out, { expectedTargetSha256: newAsar.sha256 });
  const hdr = await delta.readAsarHeaderInfo(out);
  if (hdr.headerSha256 !== newAsar.headerSha256) throw new Error('target header mismatch');
  return res.size;
});
await step('canApplyAsarUpdateLinux', async () => {
  const ok = await asarInstall.canApplyAsarUpdate({ resourcesDir: resources, execPath, platform: 'linux' });
  if (!ok) throw new Error('canApplyAsarUpdate returned false');
  return ok;
});
if (rawFs) {
  await step('rawRmStageDir', async () => {
    const stage = path.join(work, 'stage', 'RokBot.app', 'Contents', 'Resources');
    await mkdir(stage, { recursive: true });
    await write(path.join(stage, 'app.asar'), oldAsar.bytes);
    await rawFs.rm(path.join(work, 'stage'), { recursive: true, force: true });
    const left = await rawFs.stat(path.join(work, 'stage')).then(() => true, () => false);
    if (left) throw new Error('stage dir still present');
    return 'removed';
  });
}

// End to end: a signed feed offering an ASAR delta, as the Host serves it.
const { publicKey, privateKey } = generateKeyPairSync('ec', { namedCurve: 'prime256v1' });
const spki = publicKey.export({ format: 'der', type: 'spki' }).toString('base64');
const full = Buffer.from('full-package-payload');
const server = http.createServer((req, res) => {
  const pathname = new URL(req.url, 'http://127.0.0.1').pathname;
  if (pathname.endsWith('/darwin-arm64.json')) {
    res.writeHead(200, { 'content-type': 'application/json' });
    res.end(JSON.stringify(feed));
  } else if (pathname.endsWith('/asar.rbdelta')) {
    res.writeHead(200, { 'content-length': String(deltaBytes.length) });
    res.end(deltaBytes);
  } else if (pathname.endsWith('/RokBot-9.9.9.zip')) {
    res.writeHead(200, { 'content-length': String(full.length) });
    res.end(full);
  } else {
    res.writeHead(404);
    res.end();
  }
});
await new Promise(resolve => server.listen(0, '127.0.0.1', resolve));
const base = `http://127.0.0.1:${server.address().port}/updates`;
const flat = {
  schema: updaterMod.DESKTOP_UPDATE_SCHEMA,
  platform: 'darwin-arm64',
  track: 'stable',
  version: '9.9.9',
  sha256: sha(full),
  size: full.length,
  url: `${base}/RokBot-9.9.9.zip`,
  publishedAt: '2026-12-03T00:00:00.000Z',
  asarDeltas: [{
    baseSha256: oldAsar.sha256, baseSize: oldAsar.bytes.length, baseHeaderSha256: oldAsar.headerSha256,
    targetSha256: newAsar.sha256, targetSize: newAsar.bytes.length, targetHeaderSha256: newAsar.headerSha256,
    sha256: sha(deltaBytes), size: deltaBytes.length, url: `${base}/asar.rbdelta`,
  }],
};
const feed = {
  ...flat,
  signatureAlgorithm: 'ecdsa-p256-sha256',
  signature: sign('sha256', Buffer.from(updaterMod.canonicalDesktopPayload(flat), 'utf8'), privateKey).toString('base64'),
  deltasSignature: sign('sha256', Buffer.from(delta.canonicalDesktopDeltasPayload(flat), 'utf8'), privateKey).toString('base64'),
};

const installs = [];
const makeUpdater = () => updaterMod.createDesktopUpdater({
  appVersion: '1.0.0',
  platformId: 'darwin-arm64',
  profileDir: profile,
  resourcesDir: resources,
  execPath,
  config: { updateUrl: base, updatePublicKey: spki },
  canUseAsarUpdate: async () => true,
  onInstallAsar: async info => { installs.push(info); },
  onInstallFile: async file => { installs.push({ file }); },
  retryDelayMs: 0,
});
try {
  const updater = makeUpdater();
  await step('updaterStagesAsarDelta', async () => {
    const snap = await updater.check({ download: true });
    if (snap.state.type !== 'ready') throw new Error(`state ${snap.state.type}`);
    const pending = JSON.parse(await (rawFs?.readFile ?? fsp.readFile)(path.join(profile, 'updates', 'pending-stable.json'), 'utf8'));
    if (pending.kind !== 'asar') throw new Error(`staged ${pending.kind} (full package) instead of the ASAR delta`);
    return pending.kind;
  });
  await step('updaterRestoresStagedAsar', async () => {
    const again = makeUpdater();
    const snap = again.status();
    if (snap.state.type !== 'ready') throw new Error(`state after restart ${snap.state.type}`);
    await again.quitAndInstall();
    const last = installs.at(-1);
    if (!last?.asarFile) throw new Error('ASAR install not handed over');
    return path.basename(last.asarFile);
  });
} finally {
  server.close();
}

process.stdout.write(`${JSON.stringify(results)}\n`);
process.exit(0);
