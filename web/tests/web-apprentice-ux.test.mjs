// The Web client ships and installs the "apprentice" interface of the desktop apps
// (mac/clients/desktop/apprentice-ux.cjs, ux-bridge.mjs).
import assert from 'node:assert/strict';
import { mkdir, mkdtemp, readFile, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import path from 'node:path';
import test from 'node:test';
import { fileURLToPath } from 'node:url';
import { bundleFiles, readWebIcons, webIndexHtml } from '../patchers/patch.mjs';

const HERE = path.dirname(fileURLToPath(import.meta.url));
const REPO = path.resolve(HERE, '../..');

test('bridge.js imports the interface and installs it with the shared request bridge', async () => {
  const bridge = await readFile(path.join(REPO, 'web/client/bridge.js'), 'utf8');
  assert.ok(bridge.includes("import './desktop/apprentice-ux.js';"));
  // 「添加新设备」 (add-device.cjs) is there before the interface that puts it in the account menu.
  assert.ok(bridge.indexOf("import './desktop/add-device.js';") > 0 && bridge.indexOf("import './desktop/add-device.js';") < bridge.indexOf("import './desktop/apprentice-ux.js';"));
  assert.ok(bridge.includes("import { createUxBridge } from './desktop/ux-bridge.mjs';"));
  assert.match(bridge, /createUxBridge\(\{ request: gateway\.request, command: gateway\.command, openAgent, version: \(\) => androidBoot\.appVersion \|\| '', openFeedback \}\)/);
  assert.match(bridge, /installApprenticeUx\?\.\(\{[\s\S]*?openSettings: \(\) => emit\('open-settings', \{\}\)/);
  assert.match(bridge, /RokBotApprenticeUx\?\.installApprenticeUx\?\.\(\{[\s\S]*?call: \(action, payload\) => uxBridge\.handle\(\{ \.\.\.payload, action \}\)/);
  assert.match(bridge, /installApprenticeUx\?\.\(\{[\s\S]*?onProgress: callback => window\.localBot\.onTaskProgress/);
});

test('the bundle carries both files under client/desktop', async t => {
  const dist = await mkdtemp(path.join(tmpdir(), 'rokbot-web-apprentice-'));
  t.after(() => rm(dist, { recursive: true, force: true }));
  await mkdir(path.join(dist, 'renderer/assets'), { recursive: true });
  const csp = '<meta http-equiv="Content-Security-Policy" content="default-src \'self\'; connect-src \'self\' ws: sand-media:; frame-src sand-html-preview: sand-canvas: sand-mcp-app:;" />';
  await writeFile(path.join(dist, 'renderer/index.html'), webIndexHtml(
    `<!doctype html><html><head>${csp}</head><body><div id="root"></div><script type="module" crossorigin src="./assets/index-Demo.js"></script></body></html>`,
  ));
  await writeFile(path.join(dist, 'renderer/assets/index-Demo.js'), 'export {};\n');
  const { icon, icon512 } = await readWebIcons(REPO);
  const build = { rendererVersion: '1.7.0', recommended: true, sourceAsarSha256: 'a'.repeat(64), builtAt: '2026-01-01T00:00:00.000Z' };
  const files = await bundleFiles({ dist, preload: 'module.exports = {};', vncPreload: 'module.exports = {};', icon, icon512, build });
  assert.deepEqual(files.get('client/desktop/apprentice-ux.js'), await readFile(path.join(REPO, 'mac/clients/desktop/apprentice-ux.cjs')));
  assert.deepEqual(files.get('client/desktop/ux-bridge.mjs'), await readFile(path.join(REPO, 'mac/clients/desktop/ux-bridge.mjs')));
  assert.deepEqual(files.get('client/desktop/add-device.js'), await readFile(path.join(REPO, 'mac/clients/desktop/add-device.cjs')));
  assert.deepEqual(files.get('client/desktop/add-device-bridge.mjs'), await readFile(path.join(REPO, 'mac/clients/desktop/add-device-bridge.mjs')));
});

test('ux-bridge.mjs runs in a browser: no Node module is imported', async () => {
  const source = await readFile(path.join(REPO, 'mac/clients/desktop/ux-bridge.mjs'), 'utf8');
  // Only its sibling of 「添加新设备」, which is packaged next to it (client/desktop/add-device-bridge.mjs).
  assert.deepEqual(source.match(/^[ \t]*import\s.*$/gm), ["import { createAddDeviceBridge } from './add-device-bridge.mjs';"]);
  assert.doesNotMatch(source, /require\(/);
  const sibling = await readFile(path.join(REPO, 'mac/clients/desktop/add-device-bridge.mjs'), 'utf8');
  assert.doesNotMatch(sibling, /^\s*import\s/m);
  assert.doesNotMatch(sibling, /require\(/);
});
