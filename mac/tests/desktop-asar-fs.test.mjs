// Regression: the desktop updater must read app.asar files inside Electron.
//
// Electron's main process wraps fs so that a path ending in `.asar` is an archive directory:
// open/readFile/createReadStream/access on `.../app.asar` fail with
// "ENOENT,  not found in .../app.asar" and stat reports a directory. Every Mac full-package
// update died in verifyMacAppBundle with "更新包无法读取 app.asar 完整性头：ENOENT,  not found
// in …/RokBot.app/Contents/Resources/app.asar", and ASAR deltas never applied on any platform.
// Unit tests run in plain Node, which has no such wrapping, so they never saw it.
//
// fixtures/electron-asar-shim.mjs reproduces the wrapping in Node; fixtures/asar-fs-probe.mjs
// runs the real update code paths (header digest, hashing, delta apply, ASAR delta staging and
// restore) and reports each step. With ROKBOT_TEST_ELECTRON=<electron binary> the same probe
// also runs in real Electron, both with ELECTRON_RUN_AS_NODE and as a main-process app.
import assert from 'node:assert/strict';
import { execFile, execFileSync } from 'node:child_process';
import { existsSync } from 'node:fs';
import { cp, mkdir, mkdtemp, readFile, rm, stat, writeFile } from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import test from 'node:test';
import { fileURLToPath } from 'node:url';
import { promisify } from 'node:util';
import * as rawFs from '../clients/shared/raw-fs.mjs';

const execFileAsync = promisify(execFile);
const macRoot = fileURLToPath(new URL('..', import.meta.url));
const shim = path.join(macRoot, 'tests/fixtures/electron-asar-shim.mjs');
const STEPS = [
  'accessAppAsar',
  'readAsarHeaderInfo',
  'sha256File',
  'applyDeltaFile',
  'canApplyAsarUpdateLinux',
  'rawRmStageDir',
  'updaterStagesAsarDelta',
  'updaterRestoresStagedAsar',
];
const ELECTRON_ASAR_ERROR = /^ENOENT, {2}not found in .*app\.asar$/;

async function runProbe(root, { command = process.execPath, args = [], env = {} } = {}) {
  const work = await mkdtemp(path.join(os.tmpdir(), 'rokbot-asar-probe-'));
  try {
    const probe = path.join(root, 'tests/fixtures/asar-fs-probe.mjs');
    const { stdout } = await execFileAsync(command, [...args, probe, work], {
      env: { ...process.env, ...env },
      timeout: 120000,
    });
    return JSON.parse(stdout.trim().split('\n').at(-1));
  } finally {
    await rm(work, { recursive: true, force: true });
  }
}

function assertAllPass(results, label) {
  for (const name of STEPS) {
    assert.equal(results[name]?.ok, true, `${label}: ${name} failed: ${results[name]?.error}`);
  }
}

// A copy of mac/ whose raw-fs is plain node:fs: the code paths of this tree, minus the fix.
async function unfixedCopy(t) {
  const dir = await mkdtemp(path.join(os.tmpdir(), 'rokbot-unfixed-'));
  t.after(() => rm(dir, { recursive: true, force: true }));
  await cp(path.join(macRoot, 'clients'), path.join(dir, 'clients'), { recursive: true });
  await mkdir(path.join(dir, 'tests'), { recursive: true });
  await cp(path.join(macRoot, 'tests/fixtures'), path.join(dir, 'tests/fixtures'), { recursive: true });
  await writeFile(path.join(dir, 'clients/shared/raw-fs.mjs'), [
    "import * as fs from 'node:fs';",
    "export { constants, createReadStream, readFileSync, rmSync, statSync } from 'node:fs';",
    "export { access, copyFile, lstat, mkdir, open, readFile, rename, rm, stat, writeFile } from 'node:fs/promises';",
    "export const rawFsSource = () => 'node:fs (unfixed)';",
    'void fs;',
    '',
  ].join('\n'));
  return dir;
}

test('raw-fs falls back to node:fs outside Electron', () => {
  assert.equal(rawFs.rawFsSource(), 'node:fs');
});

test('the shim reproduces Electron: app.asar is an archive directory to plain fs', async () => {
  const { stdout } = await execFileAsync(process.execPath, ['--import', shim, '--input-type=module', '-e', `
    import fs from 'node:fs';
    import { open, access, stat } from 'node:fs/promises';
    import { createRequire } from 'node:module';
    const dir = fs.mkdtempSync(${JSON.stringify(path.join(os.tmpdir(), 'rokbot-shim-'))});
    const asar = dir + '/app.asar';
    fs.writeFileSync(asar, 'x');
    const out = {};
    for (const [name, fn] of Object.entries({ open: () => open(asar), access: () => access(asar) })) {
      try { await fn(); out[name] = 'ok'; } catch (err) { out[name] = err.message; }
    }
    out.statIsDirectory = (await stat(asar)).isDirectory();
    const original = createRequire(import.meta.url)('original-fs');
    out.originalStatIsFile = (await original.promises.stat(asar)).isFile();
    out.originalRead = original.readFileSync(asar, 'utf8');
    // Recursive fs.rm walks into the archive (Electron fails the same way, with ENOTEMPTY).
    try { fs.rmSync(dir, { recursive: true, force: true }); out.recursiveRm = 'ok'; } catch (err) { out.recursiveRm = err.code; }
    original.unlinkSync(asar);
    fs.rmdirSync(dir);
    console.log(JSON.stringify(out));
  `]);
  const out = JSON.parse(stdout);
  assert.match(out.open, ELECTRON_ASAR_ERROR);
  assert.match(out.access, ELECTRON_ASAR_ERROR);
  assert.equal(out.statIsDirectory, true);
  assert.equal(out.originalStatIsFile, true);
  assert.equal(out.originalRead, 'x');
  assert.notEqual(out.recursiveRm, 'ok');
});

test('without the fix, asar-wrapped fs breaks the Mac integrity check and every ASAR delta', async t => {
  const results = await runProbe(await unfixedCopy(t), { args: ['--import', shim] });
  // verifyMacAppBundle: the 31ad7dc access pre-check and readAsarHeaderInfo both hit the wrapper.
  assert.match(results.accessAppAsar.error, ELECTRON_ASAR_ERROR);
  assert.match(results.readAsarHeaderInfo.error, ELECTRON_ASAR_ERROR);
  assert.match(results.sha256File.error, ELECTRON_ASAR_ERROR);
  assert.match(results.applyDeltaFile.error, ELECTRON_ASAR_ERROR);
  assert.equal(results.canApplyAsarUpdateLinux.ok, false);
  assert.equal(results.updaterStagesAsarDelta.ok, false);
});

test('with raw-fs, the update code reads app.asar through original-fs under asar-wrapped fs', async () => {
  const results = await runProbe(macRoot, { args: ['--import', shim] });
  assert.equal(results.rawFs, 'original-fs');
  assertAllPass(results, 'node + asar shim');
});

test('the probe passes in plain Node too', async () => {
  const results = await runProbe(macRoot);
  assert.equal(results.rawFs, 'node:fs');
  assertAllPass(results, 'plain node');
});

test('raw-fs injection and recursive rm walk with the injected primitives', async t => {
  const dir = await mkdtemp(path.join(os.tmpdir(), 'rokbot-rawfs-'));
  t.after(() => rm(dir, { recursive: true, force: true }));
  const nested = path.join(dir, 'stage/RokBot.app/Contents/Resources');
  await mkdir(nested, { recursive: true });
  await writeFile(path.join(nested, 'app.asar'), 'asar');
  const fs = await import('node:fs');
  const seen = [];
  const promises = new Proxy(fs.promises, {
    get(target, key) {
      const value = target[key];
      return typeof value === 'function' ? (...args) => { seen.push(key); return value.apply(target, args); } : value;
    },
  });
  const previous = rawFs.setRawFsForTesting({ ...fs, promises });
  try {
    assert.equal(rawFs.rawFsSource(), 'injected');
    assert.equal((await rawFs.stat(path.join(nested, 'app.asar'))).isFile(), true);
    await rawFs.rm(path.join(dir, 'stage'), { recursive: true, force: true });
    await rawFs.rm(path.join(dir, 'missing'), { force: true });
    await assert.rejects(rawFs.rm(path.join(dir, 'missing')), { code: 'ENOENT' });
  } finally {
    rawFs.setRawFsForTesting(previous);
  }
  assert.equal(existsSync(path.join(dir, 'stage')), false);
  assert.ok(seen.includes('unlink') && seen.includes('rmdir') && seen.includes('readdir'));
  assert.equal(rawFs.rawFsSource(), 'node:fs');
});

test('rmSync removes a staged asar and tolerates a missing one with force', async t => {
  const dir = await mkdtemp(path.join(os.tmpdir(), 'rokbot-rawfs-sync-'));
  t.after(() => rm(dir, { recursive: true, force: true }));
  const file = path.join(dir, 'asar-stable-1.3.2.asar');
  await writeFile(file, 'x');
  rawFs.rmSync(file, { force: true });
  rawFs.rmSync(file, { force: true });
  await assert.rejects(stat(file), { code: 'ENOENT' });
  assert.throws(() => rawFs.rmSync(file), { code: 'ENOENT' });
  await mkdir(path.join(dir, 'd'));
  assert.throws(() => rawFs.rmSync(path.join(dir, 'd')), { code: 'ERR_FS_EISDIR' });
});

test('update modules route every app.asar file operation through raw-fs', async () => {
  const read = rel => readFile(path.join(macRoot, rel), 'utf8');
  const delta = await read('clients/shared/delta.mjs');
  assert.match(delta, /from '\.\/raw-fs\.mjs'/);
  assert.doesNotMatch(delta, /from 'node:fs(\/promises)?'/);
  const macInstall = await read('clients/desktop/mac-install.mjs');
  assert.match(macInstall, /await rawAccess\(asarPath, constants\.R_OK\)/);
  const updater = await read('clients/desktop/updater.mjs');
  for (const call of ['rawStat(currentAsar)', 'rawStat(existing.asarFile)', 'rawStatSync(saved.asarInfo.asarFile)', 'rawReadFileSync(filePath)']) {
    assert.ok(updater.includes(call), `updater.mjs: ${call}`);
  }
  const asarInstall = await read('clients/desktop/asar-install.mjs');
  assert.match(asarInstall, /import \{[^}]*copyFile[^}]*rm[^}]*\} from '\.\.\/shared\/raw-fs\.mjs'/);
  assert.ok(asarInstall.includes('rawStat(trimmedAsarFile)'));
  assert.ok(!/process\.noAsar/.test(delta + macInstall + updater + asarInstall), 'no global process.noAsar toggle');
});

const electron = process.env.ROKBOT_TEST_ELECTRON;
const electronSkip = !electron ? 'set ROKBOT_TEST_ELECTRON to an Electron binary to run in real Electron' : false;

test('real Electron (ELECTRON_RUN_AS_NODE): fixed passes, unfixed reproduces the user error', { skip: electronSkip }, async t => {
  const fixed = await runProbe(macRoot, { command: electron, env: { ELECTRON_RUN_AS_NODE: '1' } });
  assert.match(fixed.runtime, /^electron /);
  assert.equal(fixed.rawFs, 'original-fs');
  assertAllPass(fixed, 'electron run-as-node');
  const unfixed = await runProbe(await unfixedCopy(t), { command: electron, env: { ELECTRON_RUN_AS_NODE: '1' } });
  assert.match(unfixed.readAsarHeaderInfo.error, ELECTRON_ASAR_ERROR);
  assert.match(unfixed.accessAppAsar.error, ELECTRON_ASAR_ERROR);
});

function hasXvfb() {
  try { execFileSync('which', ['xvfb-run'], { stdio: 'ignore' }); return true; } catch { return false; }
}

test('real Electron main process: fixed passes, unfixed reproduces the user error',
  { skip: electronSkip || (process.platform === 'linux' && !hasXvfb() ? 'xvfb-run not found' : false) }, async t => {
    const runMain = async root => {
      const work = await mkdtemp(path.join(os.tmpdir(), 'rokbot-asar-main-'));
      try {
        const out = path.join(work, 'result.json');
        const probeDir = path.join(work, 'w');
        await mkdir(probeDir);
        const argv = [path.join(root, 'tests/fixtures/electron-main-probe'), path.join(root, 'tests/fixtures/asar-fs-probe.mjs'), probeDir, out];
        const [cmd, args] = process.platform === 'linux'
          ? ['xvfb-run', ['-a', electron, '--no-sandbox', '--disable-gpu', ...argv]]
          : [electron, argv];
        const env = { ...process.env };
        delete env.ELECTRON_RUN_AS_NODE;
        await execFileAsync(cmd, args, { timeout: 120000, env });
        return JSON.parse(await readFile(out, 'utf8'));
      } finally {
        await rm(work, { recursive: true, force: true });
      }
    };
    const fixed = await runMain(macRoot);
    assert.equal(fixed.runAsNode, false);
    assert.equal(fixed.rawFs, 'original-fs');
    assertAllPass(fixed, 'electron main');
    const unfixed = await runMain(await unfixedCopy(t));
    assert.match(unfixed.readAsarHeaderInfo.error, ELECTRON_ASAR_ERROR);
    assert.match(unfixed.accessAppAsar.error, ELECTRON_ASAR_ERROR);
  });
