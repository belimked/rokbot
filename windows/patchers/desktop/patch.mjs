#!/usr/bin/env node
// Build the Windows x64 client from the official Grok Bot installer: verify the
// pinned original, replace the main process with the local client, apply the
// Windows recipes, repack, record the new ASAR integrity in the executable and
// produce a portable folder, a portable zip and a per-user installer. The
// recommended release is built by default; an older pinned release (see
// inputs.mjs) is chosen by --version or recognised from --source.
import { readFile, writeFile, mkdir, mkdtemp, rm, stat, lstat, cp, rmdir } from 'node:fs/promises';
import { createHash } from 'node:crypto';
import { createRequire } from 'node:module';
import { fileURLToPath } from 'node:url';
import { createReadStream } from 'node:fs';
import path from 'node:path';
import os from 'node:os';
import { applyReleaseRecipes } from '../../../mac/patchers/desktop/release-recipes.mjs';
import { extractNotificationPolicy } from '../../../mac/patchers/desktop/extract-policy.mjs';
import { acquireDesktopSource } from '../../../mac/patchers/desktop/download-original.mjs';
import { patchDesktopUpdateSettingsUi, resolveDesktopUpdateConfig } from './update-config.mjs';
import { appVersionArg, resolveAppVersion, windowsFixedVersion } from '../../../mac/patchers/desktop/app-version.mjs';
import { replaceAsarIntegrity, replaceResources, stripAuthenticode } from './pe.mjs';
import {
  APP_DISPLAY_NAME,
  APP_USER_MODEL_ID,
  PROFILE_DISPLAY_PATH,
  WINDOWS_PE_VERSION_STRINGS,
  resolveRokBotWindowsLogoPaths,
  resolveSetupStubSource,
  resolveWindowsTailcatSource,
  stageLocalClientWindowsIcons,
  verifyRokBotWindowsIcons,
} from './brand-assets.mjs';
import { unpackOriginal } from './original.mjs';
import { withInstallerDiagnostic } from './input-diagnostic.mjs';
import { selectWindowsRelease, windowsReleases } from './inputs.mjs';
export { carveSevenZip } from './original.mjs';
import { writeZip } from './zip.mjs';
import { checkOutputLocation, publishBuild, writeSetup } from './output.mjs';

const here = path.dirname(fileURLToPath(import.meta.url));
const windowsRoot = path.resolve(here, '../..');
const repo = path.resolve(windowsRoot, '..');
const releases = (await windowsReleases()).map(({ supported }) => supported.version);
const APP = APP_DISPLAY_NAME, EXE = 'Grok Bot.exe';
const args = process.argv.slice(2);
const arg = name => { const index = args.indexOf(name); return index >= 0 ? args[index + 1] : null; };
if (args.includes('--help')) {
  const [recommended, ...older] = releases;
  console.log(`node windows/patchers/desktop/patch.mjs [--source <Grok_Bot_${recommended}_Setup.exe | app-64.7z | 安装目录>] [--version <${releases.join('|')}>]
    [--output <目录>] [--app-version <x.y.z>] [--update-url <URL> (--update-public-key <SPKI Base64|PEM> | --update-public-key-file <文件>)] [--no-installer] [--verify-only] [--allow-cross-platform]
推荐官方 ${recommended}；${older.length ? `${older.join('、')} 是回退版本，${recommended} 用不了时再用。` : ''}--source 指定的官方原版按摘要自动识别版本。
省略 --source 时自动下载并校验 ${recommended}（或 --version 指定的版本）Windows x64 原版。默认输出到 windows/output/。
--app-version 设置 RokBot 对外版本号（package.json、exe 版本资源、安装包与文件名），不低于官方输入版本；默认与官方版本相同。
--update-url / --update-public-key / --update-public-key-file 为客户端启用签名验证的自动更新。`);
  process.exit(0);
}
const updateConfig = await resolveDesktopUpdateConfig(args);
const requestedAppVersion = appVersionArg(args);
if (!args.includes('--verify-only') && !args.includes('--allow-cross-platform') && process.platform !== 'win32') throw new Error('Windows 客户端需要在 Windows 上生成。');
const startedAt = performance.now();
const outputRoot = path.resolve(arg('--output') ?? path.join(windowsRoot, 'output'));
const appOutput = path.join(outputRoot, APP);
const sha = bytes => createHash('sha256').update(bytes).digest('hex');
async function hashFile(filename) {
  const hash = createHash('sha256');
  for await (const chunk of createReadStream(filename)) hash.update(chunk);
  return hash.digest('hex');
}

function unpackedFiles(header, prefix = '') {
  const result = [];
  for (const [name, entry] of Object.entries(header.files ?? {})) {
    const relative = prefix ? `${prefix}/${name}` : name;
    if (entry.files) result.push(...unpackedFiles(entry, relative));
    else if (entry.unpacked) result.push(relative);
  }
  return result;
}

const temporary = await mkdtemp(path.join(os.tmpdir(), 'rokbot-windows-patch-'));
let stage, createdRoot;
async function build() {
  const explicitSource = arg('--source');
  const { directory, supported, recipesDir } = await selectWindowsRelease({ source: explicitSource, version: arg('--version') });
  const appVersion = resolveAppVersion(requestedAppVersion, supported.version);
  const portableZip = path.join(outputRoot, `RokBot-${appVersion}-x64-portable.zip`);
  const setupExe = path.join(outputRoot, `RokBot-${appVersion}-x64-Setup.exe`);
  const manifestPath = path.join(outputRoot, `RokBot-${appVersion}-x64.patch.json`);
  const source = await acquireDesktopSource({ source: explicitSource, cacheDirectory: path.join(windowsRoot, '.cache'), supported,
    onDownload: ({ version }) => console.error(`正在下载 Grok Bot ${version} Windows x64…`) });
  const app = await withInstallerDiagnostic(unpackOriginal(source, temporary, supported), explicitSource && source, supported, releases);
  const originalExe = path.join(app, EXE), originalAsar = path.join(app, 'resources/app.asar');
  const [exeSha256, asarSha256] = await Promise.all([hashFile(originalExe), hashFile(originalAsar)]);
  if (exeSha256 !== supported.exeSha256 || asarSha256 !== supported.asarSha256)
    throw new Error(`不支持此发行包。仅支持未经修改的 Grok Bot ${supported.version} Windows ${supported.architecture}；程序或 ASAR 摘要不匹配。`);
  const targets = [appOutput, portableZip, manifestPath, ...(args.includes('--no-installer') ? [] : [setupExe])];
  let asar;
  try { asar = createRequire(path.join(repo, 'mac/patchers/desktop/package.json'))('@electron/asar'); }
  catch { throw new Error('缺少 @electron/asar；执行 npm install --prefix mac/patchers/desktop。'); }

  const unpacked = path.join(temporary, 'app');
  asar.extractAll(originalAsar, unpacked);
  const originalUnpacked = new Set(unpackedFiles(asar.getRawHeader(originalAsar).header));
  const notificationPolicy = await extractNotificationPolicy(unpacked, directory)
    .catch(error => {
      // A release that ships no decider (or renames it) gets the empty policy instead.
      console.warn(`[notification-policy] ${error.message}`);
      return null;
    });
  const pkgPath = path.join(unpacked, 'package.json');
  const pkg = JSON.parse(await readFile(pkgPath, 'utf8'));
  if (pkg.version !== supported.version) throw new Error('ASAR 包版本不一致。');
  if (sha(asar.getRawHeader(originalAsar).headerString) !== supported.asarHeaderSha256) throw new Error('ASAR header fingerprint mismatch');
  const patchStarted = performance.now();
  if (recipesDir) await applyReleaseRecipes(unpacked, recipesDir);
  await patchDesktopUpdateSettingsUi(unpacked);
  const patchSeconds = Number(((performance.now() - patchStarted) / 1000).toFixed(3));
  console.log(JSON.stringify({ verified: true, recipesVerified: Boolean(recipesDir), version: supported.version, appVersion, recommended: supported.version === releases[0],
    architecture: supported.architecture, asarSha256 }));
  if (args.includes('--verify-only')) return;
  await checkOutputLocation(source, outputRoot, targets);
  createdRoot = await mkdir(outputRoot, { recursive: true });
  stage = await mkdtemp(path.join(outputRoot, '.rokbot-build-'));
  const stagedApp = path.join(stage, APP);
  await cp(app, stagedApp, { recursive: true, filter: async name => {
    if ((await lstat(name)).isSymbolicLink()) throw new Error(`Source contains a link: ${name}`);
    return true;
  } });
  const previousMain = pkg.main;
  pkg.main = 'local-client/main.mjs';
  pkg.version = appVersion; // app.getVersion() and the updater compare against this.
  await writeFile(pkgPath, JSON.stringify(pkg, null, 2));
  const clients = path.join(repo, 'mac/clients');
  await cp(path.join(clients, 'desktop'), path.join(unpacked, 'local-client'), { recursive: true,
    filter: filename => !['notification-policy.mjs', 'notification-decider.mjs'].includes(path.basename(filename)) });
  await writeFile(path.join(unpacked, 'local-client/notification-policy.mjs'),
    notificationPolicy ?? await readFile(path.join(clients, 'desktop/notification-decider.mjs')));
  await cp(path.join(clients, 'shared'), path.join(unpacked, 'shared'), { recursive: true });
  const { icoPath, iconPngPath, rendererIconPngPath } = resolveRokBotWindowsLogoPaths(repo);
  await stageLocalClientWindowsIcons({ unpackedDir: unpacked, icoPath, iconPngPath, rendererIconPngPath });

  const outAsar = path.join(stagedApp, 'resources/app.asar');
  await rm(outAsar);
  await rm(`${outAsar}.unpacked`, { recursive: true, force: true });
  await asar.createPackageWithOptions(unpacked, outAsar, {
    // ASAR matches `unpack` against the full source path. Use basename patterns and
    // relative directory rules so a hidden staging ancestor cannot mask native files.
    unpack: '{*.node,onepassword-connection-service.cjs}',
    unpackDir: '{dist/native,dist/deps}',
  });
  // Native modules, helpers and their loaders stay outside the archive exactly as shipped.
  const patchedUnpacked = new Set(unpackedFiles(asar.getRawHeader(outAsar).header));
  const missing = [...originalUnpacked].filter(name => !patchedUnpacked.has(name));
  const extra = [...patchedUnpacked].filter(name => !originalUnpacked.has(name));
  if (missing.length || extra.length) throw new Error(`解包文件与原版不一致：${[...missing, ...extra].slice(0, 5).join(', ')}`);
  const iconVerification = await verifyRokBotWindowsIcons({ icoPath, iconPngPath, rendererIconPngPath, outAsarPath: outAsar, asarModule: asar });
  const headerSha256 = sha(asar.getRawHeader(outAsar).headerString);

  // The executable embeds the expected ASAR header hash; its Authenticode signature
  // cannot survive that change and is removed rather than left invalid.
  // Replace PE icon and version resources with RokBot branding after stripping Authenticode.
  const exePath = path.join(stagedApp, EXE);
  const exeWithIntegrity = stripAuthenticode(
    replaceAsarIntegrity(await readFile(exePath), supported.asarHeaderSha256, headerSha256),
  );
  const exe = replaceResources(exeWithIntegrity, {
    ico: await readFile(icoPath),
    versionStrings: { ...WINDOWS_PE_VERSION_STRINGS, FileVersion: appVersion, ProductVersion: appVersion },
    fixedVersion: windowsFixedVersion(appVersion),
  });
  await writeFile(exePath, exe);
  await cp(resolveWindowsTailcatSource(windowsRoot), path.join(stagedApp, 'resources/rokbot-tailcat.exe'));
  await cp(path.join(repo, 'mac/network/TAILCAT-LICENSE'), path.join(stagedApp, 'resources/TAILCAT-LICENSE'));
  if (await hashFile(originalAsar) !== asarSha256) throw new Error('原版文件意外变化。');

  if (updateConfig) {
    await writeFile(path.join(stagedApp, 'resources/rokbot-local-update.json'), JSON.stringify(updateConfig, null, 2) + '\n');
  }
  const manifest = { patchedAt: new Date().toISOString(), version: appVersion, upstreamVersion: supported.version,
    architecture: supported.architecture, originalAsarSha256: asarSha256, patchedAsarSha256: await hashFile(outAsar),
    asarHeaderSha256: headerSha256, originalEntry: previousMain, patchedEntry: pkg.main, appUserModelId: APP_USER_MODEL_ID,
    executable: { originalSha256: exeSha256, patchedSha256: sha(exe), signature: 'removed', resourcesPatched: true },
    profile: PROFILE_DISPLAY_PATH, automaticUpdates: Boolean(updateConfig), ...(updateConfig ?? {}), computerUse: 'unavailable on Windows',
    ...iconVerification, unpackedFiles: patchedUnpacked.size, timings: { patchSeconds } };
  await writeFile(path.join(stagedApp, 'resources/rokbot-local.patch.json'), JSON.stringify(manifest, null, 2));
  Object.assign(manifest, { source, output: appOutput }); // Machine paths belong only in the local build report.

  const staged = name => path.join(stage, path.basename(name));
  const zip = await writeZip(stagedApp, staged(portableZip), { prefix: APP, comment: appVersion });
  manifest.portableZip = { path: portableZip, bytes: zip.bytes, entries: zip.entries, sha256: await hashFile(staged(portableZip)) };
  if (!args.includes('--no-installer')) {
    const stub = resolveSetupStubSource(windowsRoot);
    await writeSetup(stub, staged(portableZip), staged(setupExe), zip.bytes);
    manifest.installer = { path: setupExe, bytes: (await stat(staged(setupExe))).size, sha256: await hashFile(staged(setupExe)) };
  }
  manifest.timings.totalSeconds = Number(((performance.now() - startedAt) / 1000).toFixed(3));
  const report = JSON.stringify(manifest, null, 2);
  await writeFile(staged(manifestPath), report, { flag: 'wx' });
  await checkOutputLocation(source, outputRoot, targets);
  const files = [
    { source: staged(portableZip), destination: portableZip, sha256: manifest.portableZip.sha256 },
    { source: staged(manifestPath), destination: manifestPath, sha256: sha(report) },
  ];
  if (manifest.installer) files.push({ source: staged(setupExe), destination: setupExe, sha256: manifest.installer.sha256 });
  await publishBuild(stagedApp, appOutput, files);
  console.log(report);
}
try {
  await build();
} catch (error) {
  console.error(error.message); process.exitCode = 1;
} finally {
  try {
    if (stage) await rm(stage, { recursive: true, force: true });
    if (createdRoot && process.exitCode === 1) {
      for (let dir = outputRoot; ; dir = path.dirname(dir)) {
        try { await rmdir(dir); } catch (error) { if (error.code === 'ENOTEMPTY') break; throw error; }
        if (dir === createdRoot) break;
      }
    }
  } finally { await rm(temporary, { recursive: true, force: true }); }
}
