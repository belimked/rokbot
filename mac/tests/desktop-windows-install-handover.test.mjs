import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import fs from 'node:fs';
import { mkdtemp, rm, writeFile } from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import test from 'node:test';
import { loadManifestSigningKey, signDesktopUpdateManifest } from '../../ci/release-sign.mjs';
import {
  buildWindowsInstallerHandover,
  createDesktopUpdater,
  describeInstallFailure,
  INSTALL_RESULT_FILENAME,
  WINDOWS_SETUP_HANDOVER_MARKER,
  windowsInstallDirOf,
  windowsInstallerSupportsHandover,
} from '../clients/desktop/updater.mjs';

// Windows 1.3.2 → 1.3.3: the silent installer failed with no trace, and the client only said
// "安装失败…请检查应用安装目录权限". The hand-over and the failure report are covered here.

const sha256 = buf => createHash('sha256').update(buf).digest('hex');
const repoRoot = path.resolve(path.dirname(new URL(import.meta.url).pathname), '../..');

function fakeSetup(stub) {
  const payload = Buffer.from('PK fake payload');
  const footer = Buffer.alloc(32);
  footer.writeBigUInt64LE(BigInt(stub.length), 0);
  footer.writeBigUInt64LE(BigInt(payload.length), 8);
  footer.write('ROKBOT-SETUP-V1\0', 16, 'latin1');
  return Buffer.concat([stub, payload, footer]);
}

async function tempDir(t, prefix) {
  const dir = await mkdtemp(path.join(os.tmpdir(), prefix));
  t.after(() => rm(dir, { recursive: true, force: true }));
  return dir;
}

test('only installers whose stub carries the hand-over marker get the new options', async t => {
  const dir = await tempDir(t, 'rokbot-handover-');
  const modern = path.join(dir, 'ready-stable-1.3.4.exe');
  const legacy = path.join(dir, 'ready-stable-1.3.3.exe');
  const markerInPayload = path.join(dir, 'payload-only.exe');
  await writeFile(modern, fakeSetup(Buffer.from(`MZ stub ${WINDOWS_SETUP_HANDOVER_MARKER} rest`)));
  await writeFile(legacy, fakeSetup(Buffer.from('MZ old stub')));
  // A marker that only appears in the payload (e.g. a file in the app) does not count.
  const stub = Buffer.from('MZ old stub');
  const payload = Buffer.from(`PK ${WINDOWS_SETUP_HANDOVER_MARKER}`);
  const footer = Buffer.alloc(32);
  footer.writeBigUInt64LE(BigInt(stub.length), 0);
  footer.writeBigUInt64LE(BigInt(payload.length), 8);
  footer.write('ROKBOT-SETUP-V1\0', 16, 'latin1');
  await writeFile(markerInPayload, Buffer.concat([stub, payload, footer]));
  assert.equal(await windowsInstallerSupportsHandover(modern), true);
  assert.equal(await windowsInstallerSupportsHandover(legacy), false);
  assert.equal(await windowsInstallerSupportsHandover(markerInPayload), false);
  assert.equal(await windowsInstallerSupportsHandover(path.join(dir, 'missing.exe')), false);
  await writeFile(path.join(dir, 'tiny.exe'), 'MZ');
  assert.equal(await windowsInstallerSupportsHandover(path.join(dir, 'tiny.exe')), false);
});

test('the shipped setup stub supports the hand-over', async () => {
  const stub = fs.readFileSync(path.join(repoRoot, 'windows/dist/installer/rokbot-setup-stub.exe'));
  assert.ok(stub.includes(Buffer.from(WINDOWS_SETUP_HANDOVER_MARKER)), 'rebuild the stub from windows/installer');
  assert.ok(stub.includes(Buffer.from('--wait-pid=')) && stub.includes(Buffer.from('--result=')));
});

test('a new installer is started directly with --wait-pid, --result and /D= last', () => {
  const installerPath = 'C:\\Users\\张 三\\AppData\\Roaming\\RokBot Local\\updates\\ready-stable-1.3.4.exe';
  const handover = buildWindowsInstallerHandover({
    installerPath,
    pid: 4242,
    installDir: 'C:\\Users\\张 三\\AppData\\Local\\Programs\\RokBot Local\\',
    resultFile: 'C:\\Users\\张 三\\AppData\\Roaming\\RokBot Local\\updates\\install-result.json',
    supportsHandover: true,
  });
  assert.equal(handover.command, installerPath);
  assert.deepEqual(handover.args, [
    '/S', '/LAUNCH', '--wait-pid=4242',
    '--result=C:\\Users\\张 三\\AppData\\Roaming\\RokBot Local\\updates\\install-result.json',
    '/D=C:\\Users\\张 三\\AppData\\Local\\Programs\\RokBot Local',
  ]);
  assert.equal(handover.options.detached, true);
  assert.equal(handover.options.windowsHide, true);
  assert.equal(handover.options.stdio, 'ignore');
  assert.equal(handover.options.cwd, path.dirname(installerPath));

  // A portable copy (no receipt) passes no /D=, so the installer keeps its own default.
  assert.deepEqual(buildWindowsInstallerHandover({ installerPath, pid: 1, supportsHandover: true }).args, ['/S', '/LAUNCH', '--wait-pid=1']);

  // Installers built before the hand-over keep the PowerShell Wait-Process path (1.3.2 behaviour).
  const legacy = buildWindowsInstallerHandover({ installerPath: "C:\\it's\\setup.exe", pid: 7, installDir: 'C:\\x', supportsHandover: false });
  assert.equal(legacy.command, 'powershell.exe');
  const script = legacy.args.at(-1);
  assert.match(script, /Wait-Process -Id 7 /);
  assert.match(script, /'C:\\it''s\\setup\.exe'/);
  assert.match(script, /'\/S','\/LAUNCH'/);
  assert.equal(legacy.options.detached, true);
});

test('/D= is only derived from a Setup.exe installation (receipt next to the executable)', async t => {
  const dir = await tempDir(t, 'rokbot-installdir-');
  const installed = path.join(dir, 'RokBot Local');
  const portable = path.join(dir, 'portable');
  fs.mkdirSync(installed);
  fs.mkdirSync(portable);
  fs.writeFileSync(path.join(installed, '.rokbot-installation.json'), JSON.stringify({ format: 1, directory: installed.toUpperCase() }));
  assert.equal(await windowsInstallDirOf(path.join(installed, 'Grok Bot.exe')), installed.toUpperCase());
  assert.equal(await windowsInstallDirOf(path.join(portable, 'Grok Bot.exe')), '');
  assert.equal(await windowsInstallDirOf(''), '');
  // A receipt for another spelling of the folder (8.3 name, moved copy): leave it to the registry.
  fs.writeFileSync(path.join(portable, '.rokbot-installation.json'), JSON.stringify({ format: 1, directory: 'C:\\ROKBOT~1' }));
  assert.equal(await windowsInstallDirOf(path.join(portable, 'Grok Bot.exe')), '');
  fs.writeFileSync(path.join(portable, '.rokbot-installation.json'), 'damaged');
  assert.equal(await windowsInstallDirOf(path.join(portable, 'Grok Bot.exe')), '');
});

test('describeInstallFailure prefers what the installer recorded', () => {
  const base = { version: '1.3.3', appVersion: '1.3.2', platform: 'win32' };
  assert.deepEqual(
    describeInstallFailure({ ...base, installError: { code: 'install_in_use', message: '更新至 1.3.3 安装失败（安装程序退出码 3）：…', log: 'C:\\l\\setup.log' } }),
    { code: 'install_in_use', message: '更新至 1.3.3 安装失败（安装程序退出码 3）：…', log: 'C:\\l\\setup.log' },
  );
  assert.equal(describeInstallFailure({ ...base, installResult: { ok: false, code: 'install_failed', message: 'move …: Access is denied.', log: 'L' } }).message, 'move …: Access is denied.');
  const elsewhere = describeInstallFailure({ ...base, installResult: { ok: true, directory: 'D:\\RokBot Local', log: 'L' }, runningDir: 'C:\\Portable' });
  assert.equal(elsewhere.code, 'install_other_location');
  assert.match(elsewhere.message, /D:\\RokBot Local/);
  assert.match(elsewhere.message, /C:\\Portable/);
  const none = describeInstallFailure(base);
  assert.equal(none.code, 'install_failed');
  assert.match(none.message, /^更新至 1\.3\.3 安装失败，当前仍为 1\.3\.2/);
  assert.match(none.message, /没有留下结果记录/);
  assert.match(none.message, /installer-logs/);
  assert.doesNotMatch(describeInstallFailure({ ...base, platform: 'darwin' }).message, /installer-logs/);
});

async function stagedUpdater(t, { appVersion = '1.3.2', onInstallFile = async () => {} } = {}) {
  const dir = t.dir ??= await tempDir(t, 'rokbot-install-report-');
  const key = t.key ??= await loadManifestSigningKey(path.join(dir, 'key.json'));
  const payload = Buffer.from('rokbot-setup-1.3.3');
  const manifest = signDesktopUpdateManifest({
    platform: 'win32-x64', track: 'stable', version: '1.3.3', sha256: sha256(payload), size: payload.length,
    url: 'https://updates.example/RokBot-1.3.3-Setup.exe', publishedAt: '2026-12-04T08:00:00.000Z',
  }, key.privateKey);
  return createDesktopUpdater({
    appVersion, platformId: 'win32-x64', profileDir: dir, retryDelayMs: 5, onInstallFile,
    execPath: path.join(dir, 'app', 'Grok Bot.exe'),
    config: { updateUrl: 'https://updates.example', updatePublicKey: key.publicKeySpkiBase64 },
    fetchImpl: async url => url.includes('/win32-x64.json')
      ? new Response(JSON.stringify(manifest), { status: 200 })
      : new Response(payload, { status: 200, headers: { 'content-length': String(payload.length) } }),
  });
}

test('a failed silent install reports the installer error, its log, and keeps the installer to run by hand', async t => {
  const first = await stagedUpdater(t);
  await first.check({ download: true });
  await first.quitAndInstall({ expectedVersion: '1.3.3' });
  const updates = path.join(t.dir, 'updates');
  // What the new installer writes on failure (windows/installer/setuplog.go writeResultFiles).
  const message = '更新至 1.3.3 安装失败（安装程序退出码 1）：move C:\\…\\app.asar: Access is denied.\n安装日志：C:\\L\\setup-1.log';
  fs.writeFileSync(path.join(updates, 'install-error.json'), JSON.stringify({ version: '1.3.3', code: 'install_failed', message, at: 1700000000000, log: 'C:\\L\\setup-1.log', exitCode: 1 }));
  fs.writeFileSync(path.join(updates, INSTALL_RESULT_FILENAME), JSON.stringify({ ok: false, exitCode: 1, log: 'C:\\L\\setup-1.log' }));
  fs.writeFileSync(path.join(updates, 'failed-stable-1.3.1.exe'), 'older failure');

  t.mock.method(console, 'warn', () => {});
  const second = await stagedUpdater(t);
  const last = second.status().state.lastCheck;
  assert.equal(second.status().state.type, 'idle');
  assert.equal(last.result, 'error');
  assert.equal(last.errorMessage, message);
  assert.equal(last.installLog, 'C:\\L\\setup-1.log');
  assert.equal(last.installerFile, path.join(updates, 'failed-stable-1.3.3.exe'));
  assert.equal(fs.readFileSync(last.installerFile, 'utf8'), 'rokbot-setup-1.3.3');
  assert.equal(fs.existsSync(path.join(updates, 'ready-stable-1.3.3.exe')), false, 'the update is not offered again as ready');
  assert.equal(fs.existsSync(path.join(updates, 'failed-stable-1.3.1.exe')), false, 'only the newest failed installer is kept');
  assert.equal(fs.existsSync(path.join(updates, 'install-error.json')), false);
  assert.equal(fs.existsSync(path.join(updates, INSTALL_RESULT_FILENAME)), false);
  assert.equal(fs.existsSync(path.join(updates, 'pending-stable.json')), false);
});

test('without any installer record the message says the installer left no trace', async t => {
  const first = await stagedUpdater(t);
  await first.check({ download: true });
  await first.quitAndInstall({ expectedVersion: '1.3.3' });
  t.mock.method(console, 'warn', () => {});
  const last = (await stagedUpdater(t)).status().state.lastCheck;
  assert.match(last.errorMessage, /更新至 1\.3\.3 安装失败，当前仍为 1\.3\.2/);
  assert.match(last.errorMessage, /没有留下结果记录/);
  assert.equal(last.installLog, undefined);
  assert.ok(last.installerFile.endsWith('failed-stable-1.3.3.exe'));
});

test('after a successful upgrade the kept failed installer is removed', async t => {
  const first = await stagedUpdater(t);
  await first.check({ download: true });
  await first.quitAndInstall({ expectedVersion: '1.3.3' });
  const updates = path.join(t.dir, 'updates');
  fs.writeFileSync(path.join(updates, 'failed-stable-1.3.1.exe'), 'older failure');
  const upgraded = await stagedUpdater(t, { appVersion: '1.3.3' });
  assert.equal(upgraded.status().state.type, 'idle');
  assert.equal(upgraded.status().state.lastCheck, undefined);
  assert.equal(fs.existsSync(path.join(updates, 'failed-stable-1.3.1.exe')), false);
  assert.equal(fs.existsSync(path.join(updates, 'pending-stable.json')), false);
});
