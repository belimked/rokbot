import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { existsSync } from 'node:fs';
import { mkdir, mkdtemp, readdir, readFile, rm, writeFile } from 'node:fs/promises';
import http from 'node:http';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import test from 'node:test';
import { crc32, deflateRawSync } from 'node:zlib';
import { Auth } from '../server/auth.mjs';
import { BUNDLE_SCHEMA, WEB_ACCOUNTS_COOKIE, WebClient, adminDisabled, builtinBundlePath, bundlePath, readBundleZip, verifyBundle, webManifest } from '../server/web-client.mjs';
import { createWebRoutes, loginAssets } from '../server/web-routes.mjs';
import { HttpError, RateLimit, sendJson } from '../server/security.mjs';
import { buildWebPairCredential } from '../server/public/web-login-input.js';

const REQUIRED = ['renderer/index.html', 'client/boot-data.js', 'client/compat.js', 'client/bridge.js', 'client/native.js',
  'client/web-shell.js', 'client/official-preload.js', 'client/vnc-bridge.js', 'client/vnc-preload.js', 'client/icon.png'];
const sha = bytes => createHash('sha256').update(bytes).digest('hex');

/** A minimal ZIP writer: stored or deflated entries, as web/patchers/patch.mjs produces. */
function zip(entries) {
  const parts = [], central = [];
  let offset = 0;
  for (const [name, data, deflate = false] of entries) {
    const nameBytes = Buffer.from(name), body = deflate ? deflateRawSync(data) : data;
    const local = Buffer.alloc(30);
    local.writeUInt32LE(0x04034b50, 0); local.writeUInt16LE(20, 4); local.writeUInt16LE(deflate ? 8 : 0, 8);
    local.writeUInt32LE(crc32(data), 14); local.writeUInt32LE(body.length, 18); local.writeUInt32LE(data.length, 22);
    local.writeUInt16LE(nameBytes.length, 26);
    const entry = Buffer.alloc(46);
    entry.writeUInt32LE(0x02014b50, 0); entry.writeUInt16LE(20, 4); entry.writeUInt16LE(20, 6); entry.writeUInt16LE(deflate ? 8 : 0, 10);
    entry.writeUInt32LE(crc32(data), 16); entry.writeUInt32LE(body.length, 20); entry.writeUInt32LE(data.length, 24);
    entry.writeUInt16LE(nameBytes.length, 28); entry.writeUInt32LE(offset, 42);
    parts.push(local, nameBytes, body); central.push(entry, nameBytes);
    offset += 30 + nameBytes.length + body.length;
  }
  const directory = Buffer.concat(central), end = Buffer.alloc(22);
  end.writeUInt32LE(0x06054b50, 0); end.writeUInt16LE(entries.length, 8); end.writeUInt16LE(entries.length, 10);
  end.writeUInt32LE(directory.length, 12); end.writeUInt32LE(offset, 16);
  return Buffer.concat([...parts, directory, end]);
}

function bundleFiles(version = '1.1.0') {
  const files = new Map(REQUIRED.map(name => [name, Buffer.from(`/* ${name} */`)]));
  files.set('renderer/index.html', Buffer.from(`<!doctype html><title>Demo ${version}</title>` +
    '<script type="module" crossorigin src="./assets/index-demo.js"></script>'));
  files.set('renderer/assets/index-demo.js', Buffer.from('console.log("demo");\n'.repeat(200)));
  return files;
}

/**
 * One build of the interface as the web patchers leave it: the entry keeps its Vite name while
 * its bytes change with every build, and it loads a core named after its own content.
 */
function interfaceBuild(label) {
  const files = bundleFiles();
  const core = `index.eager-app-core-${sha(label).slice(0, 8)}.js`;
  files.set('renderer/index.html', Buffer.from('<!doctype html><title>Demo</title>' +
    '<script src="../client/boot-data.js"></script>' +
    '<script type="module" crossorigin src="./assets/index-ENTRY123.js"></script>' +
    `<link rel="modulepreload" crossorigin href="./assets/${core}">`));
  files.set('renderer/assets/index-ENTRY123.js', Buffer.from(`import "./${core}";\n// build ${label}\n`));
  files.set(`renderer/assets/${core}`, Buffer.from(`export const build = ${JSON.stringify(label)};\n` +
    'export const later = () => import("./chunk-lazy-AAAA1111.js");\n'));
  files.set('renderer/assets/chunk-lazy-AAAA1111.js', Buffer.from('export const lazy = 1;\n'));
  return { files, core };
}

/** Serves the installed bundle like the web listener does once the browser is signed in. */
async function listen(t, client) {
  const server = http.createServer((request, response) => {
    const web = client();
    const name = decodeURIComponent(new URL(request.url, 'http://host.test').pathname.slice(1));
    if (!web.has(name)) { response.writeHead(404); return response.end(); }
    web.serve(request, response, name).catch(error => { response.writeHead(error.status ?? 500); response.end(); });
  });
  await new Promise(resolve => server.listen(0, '127.0.0.1', resolve));
  t.after(() => new Promise(resolve => server.close(resolve)));
  return `http://127.0.0.1:${server.address().port}/`;
}

/**
 * A browser tab in miniature: a response marked immutable is reused from its cache without asking
 * the Host again (RFC 8246); everything else is fetched each time. open() loads a page and the
 * renderer files it links (scripts, preloads, stylesheets).
 */
function browserTab(base) {
  const cache = new Map();
  const get = async url => {
    if (cache.has(url)) return cache.get(url);
    const response = await fetch(url);
    const entry = { url, status: response.status, cacheControl: response.headers.get('cache-control') ?? '', body: await response.text() };
    if (response.status === 200 && /\bimmutable\b/.test(entry.cacheControl)) cache.set(url, entry);
    return entry;
  };
  const open = async (page = 'renderer/index.html') => {
    const at = new URL(page, base);
    const html = await get(at.href);
    const urls = [...html.body.matchAll(/\s(?:src|href)="([^"]+)"/g)].map(match => new URL(match[1], at).href);
    return { html, assets: await Promise.all(urls.filter(url => url.includes('/renderer/')).map(get)) };
  };
  return { cache, get, open };
}
function bundle(files = bundleFiles(), { version = '1.1.0', manifestFiles } = {}) {
  const manifest = { schema: BUNDLE_SCHEMA, rendererVersion: version, recommended: true, builtAt: '2026-01-01T00:00:00.000Z',
    files: manifestFiles ?? Object.fromEntries([...files].map(([name, bytes]) => [name, { bytes: bytes.length, sha256: sha(bytes) }])) };
  return zip([['web-bundle.json', Buffer.from(JSON.stringify(manifest))], ...[...files].map(([name, bytes]) => [name, bytes, bytes.length > 512])]);
}

async function fixture(t) {
  const dir = await mkdtemp(join(tmpdir(), 'rokbot-web-test-'));
  t.after(() => rm(dir, { recursive: true, force: true }));
  const auth = await new Auth(dir).load();
  const web = await new WebClient(dir, { auth, builtin: null }).load();
  return { dir, auth, web };
}

test('bundle paths stay inside renderer/ and client/', () => {
  for (const name of ['renderer/index.html', 'client/desktop/workspace.css', 'renderer/assets/a@2x~b+c.png'])
    assert.equal(bundlePath(name), name);
  for (const name of ['web-bundle.json', '../renderer/x', 'renderer/../client/x', 'renderer//x', 'renderer/./x', '/renderer/x',
    'renderer\\x', 'renderer/x y', 'other/x', 'renderer/', 'client/%2e%2e/x', `renderer/${'a'.repeat(600)}`, 7])
    assert.equal(bundlePath(name), null, String(name));
});

test('bundle ZIPs are read with every entry checked against the manifest', () => {
  const files = bundleFiles(), bytes = bundle(files);
  const entries = readBundleZip(bytes);
  assert.equal(entries.size, files.size + 1);
  assert.deepEqual(entries.get('renderer/assets/index-demo.js'), files.get('renderer/assets/index-demo.js'));
  assert.equal(verifyBundle(entries).rendererVersion, '1.1.0');

  const corrupt = Buffer.from(bytes);
  corrupt[bytes.indexOf('/* client/bridge.js */') + 3] ^= 1;
  assert.throws(() => readBundleZip(corrupt), /校验失败/);
  assert.throws(() => readBundleZip(Buffer.from('not a zip at all, just text padding the length')), /ZIP 目录无效/);
  assert.throws(() => readBundleZip(zip([['web-bundle.json', Buffer.from('{}')], ['../evil.js', Buffer.from('x')]])), /路径无效/);
  assert.throws(() => readBundleZip(zip([['web-bundle.json', Buffer.from('{}')], ['client/a.js', Buffer.from('1')], ['client/a.js', Buffer.from('2')]])), /路径重复/);

  const changed = new Map(files); changed.set('client/bridge.js', Buffer.from('changed'));
  const manifestFiles = Object.fromEntries([...files].map(([name, data]) => [name, { bytes: data.length, sha256: sha(data) }]));
  assert.throws(() => verifyBundle(readBundleZip(bundle(changed, { manifestFiles }))), /与清单不一致：client\/bridge\.js/);
  const extra = new Map(files); extra.set('client/extra.js', Buffer.from('extra'));
  assert.throws(() => verifyBundle(readBundleZip(bundle(extra, { manifestFiles }))), /与清单不一致/);
  const missing = new Map(files); missing.delete('client/web-shell.js');
  assert.throws(() => verifyBundle(readBundleZip(bundle(missing))), /缺少 client\/web-shell\.js/);
  assert.throws(() => verifyBundle(readBundleZip(bundle(files, { version: 'latest' }))), /版本无效/);
  assert.throws(() => verifyBundle(readBundleZip(zip([['web-bundle.json', Buffer.from('{"schema":"other"}')], ['client/a.js', Buffer.from('a')]]))), /格式不受支持/);
  assert.throws(() => verifyBundle(new Map([['client/a.js', Buffer.from('a')]])), /缺少 web-bundle\.json/);
});

test('installing enables the first bundle, serves it compressed and keeps the choice on replacement', async t => {
  const { dir, auth, web } = await fixture(t);
  assert.deepEqual([web.installed, web.available], [false, false]);
  await assert.rejects(web.setEnabled(true), /请先上传/);
  const status = await web.install(bundle());
  assert.deepEqual([status.installed, status.enabled, status.rendererVersion, status.files], [true, true, '1.1.0', REQUIRED.length + 1]);
  assert.equal(webManifest().start_url, '/web/');
  assert.deepEqual(webManifest().icons, [{ src: '/web/client/icon.png', sizes: '256x256', type: 'image/png', purpose: 'any' }]);
  assert.deepEqual(webManifest(web).icons, [{ src: '/web/client/icon.png', sizes: '256x256', type: 'image/png', purpose: 'any' }]);
  const filesWith512 = bundleFiles('1.2.1');
  filesWith512.set('client/icon-512.png', Buffer.from('/* 512x512 icon */'));
  const dir512 = join(dir, 'with-512');
  const webWith512 = await new WebClient(dir512, { auth, builtin: null }).load();
  await webWith512.install(bundle(filesWith512, { version: '1.2.1' }));
  assert.deepEqual(webManifest(webWith512).icons, [
    { src: '/web/client/icon.png', sizes: '256x256', type: 'image/png', purpose: 'any' },
    { src: '/web/client/icon-512.png', sizes: '512x512', type: 'image/png', purpose: 'any' },
  ]);

  const server = http.createServer((request, response) => web.serve(request, response, decodeURIComponent(request.url.slice(1)))
    .catch(error => { response.writeHead(error.status ?? 500); response.end(); }));
  await new Promise(resolve => server.listen(0, '127.0.0.1', resolve));
  t.after(() => new Promise(resolve => server.close(resolve)));
  const base = `http://127.0.0.1:${server.address().port}/`;
  const page = await fetch(base + 'renderer/index.html');
  assert.equal(page.headers.get('cache-control'), 'private, no-cache');
  assert.match(page.headers.get('content-type'), /^text\/html/);
  const entry = new URL(/src="([^"]+)"/.exec(await page.text())[1], base + 'renderer/index.html').href;
  const asset = await fetch(entry);
  assert.equal(asset.status, 200);
  assert.equal(asset.headers.get('content-encoding'), 'gzip');
  assert.equal(asset.headers.get('cross-origin-resource-policy'), 'same-origin');
  assert.match(asset.headers.get('cache-control'), /immutable/);
  assert.equal(await asset.text(), 'console.log("demo");\n'.repeat(200));
  // The plain asset path does not name the bundle, so a browser asks again every time.
  const plain = await fetch(base + 'renderer/assets/index-demo.js');
  assert.equal(plain.status, 200);
  assert.equal(plain.headers.get('cache-control'), 'private, no-cache');
  assert.equal((await fetch(base + 'renderer/index.html', { headers: { 'if-none-match': page.headers.get('etag') } })).status, 304);
  assert.equal((await fetch(base + 'renderer/missing.js')).status, 404);

  await web.setEnabled(false);
  const second = await web.install(bundle(bundleFiles('1.2.0'), { version: '1.2.0' }));
  assert.deepEqual([second.enabled, second.rendererVersion], [false, '1.2.0']);
  assert.match(await (await fetch(base + 'renderer/index.html')).text(), /Demo 1\.2\.0/);
  assert.deepEqual((await readdir(join(dir, 'web-client'))).sort(), ['current']);
  await assert.rejects(web.install(Buffer.from('broken')), /大小无效|ZIP/);
  assert.equal(web.status().rendererVersion, '1.2.0', 'a rejected upload keeps the installed bundle');

  // A restart after an interrupted upload removes what the upload left behind.
  await mkdir(join(dir, 'web-client', 'stage-0123456789ab'));
  const reloaded = await new WebClient(dir, { auth, builtin: null }).load();
  assert.deepEqual((await readdir(join(dir, 'web-client'))).sort(), ['current']);
  assert.equal(reloaded.status().rendererVersion, '1.2.0');
  assert.equal((await reloaded.remove()).installed, false);
  assert.equal(existsSync(join(dir, 'web-client', 'current')), false);
});

test('an upgraded bundle never reuses an immutable URL for other bytes, so the browser runs the new build', async t => {
  const { web } = await fixture(t);
  const base = await listen(t, () => web);
  const tab = browserTab(base);
  await web.install(bundle(interfaceBuild('A').files));
  const before = await tab.open();
  assert.ok(before.assets.length >= 2 && before.assets.every(asset => asset.status === 200));
  assert.ok(tab.cache.size >= 2, 'the interface assets are cached for good');

  await web.install(bundle(interfaceBuild('B').files));
  // Whatever the browser keeps without asking again must still be what the Host serves there.
  for (const [url, cached] of tab.cache) {
    const now = await fetch(url);
    if (now.status === 200) assert.equal(await now.text(), cached.body, `${url} changed behind its immutable cache entry`);
  }
  const after = await tab.open();
  assert.ok(after.assets.every(asset => asset.status === 200));
  assert.match(after.assets.find(asset => /\/index-ENTRY123\.js$/.test(asset.url)).body, /\/\/ build B\n/,
    'the reopened interface runs the new entry');
});

test('a page opened before an upgrade keeps loading its assets from the one bundle kept before the current one', async t => {
  const { dir, auth, web } = await fixture(t);
  let client = web;
  const base = await listen(t, () => client);
  const a = interfaceBuild('A'), b = interfaceBuild('B'), c = interfaceBuild('C');
  await web.install(bundle(a.files));
  const pageA = await browserTab(base).open();
  const coreA = pageA.assets.find(asset => asset.url.endsWith(`/${a.core}`));
  // What page A loads later, relative to the module it already runs.
  const lazyA = new URL('./chunk-lazy-AAAA1111.js', coreA.url).href;

  await web.install(bundle(b.files));
  for (const asset of pageA.assets) {
    const now = await fetch(asset.url);
    assert.equal(now.status, 200, `${asset.url} is gone after the upgrade`);
    assert.equal(await now.text(), asset.body, `${asset.url} has other bytes after the upgrade`);
  }
  assert.equal((await fetch(lazyA)).status, 200, 'a lazy chunk of the open page still loads');
  // A page loaded before the Host named assets by bundle asks for plain paths; A's core is only in previous/.
  const plainA = await fetch(base + `renderer/assets/${a.core}`);
  assert.deepEqual([plainA.status, plainA.headers.get('cache-control')], [200, 'private, no-cache']);
  // The interface page itself is always the current bundle's.
  const pageB = await browserTab(base).open();
  assert.match(pageB.html.body, new RegExp(b.core.replace(/\./g, '\\.')));
  assert.doesNotMatch(pageB.html.body, new RegExp(a.core.replace(/\./g, '\\.')));

  // One earlier bundle is kept, not more: a third install drops A and keeps B.
  await web.install(bundle(c.files));
  for (const asset of pageA.assets) assert.equal((await fetch(asset.url)).status, 404, asset.url);
  for (const asset of pageB.assets) assert.equal((await fetch(asset.url)).status, 200, asset.url);
  assert.deepEqual((await readdir(join(dir, 'web-client'))).sort(), ['current', 'previous']);

  // A restart keeps it; deleting the bundle deletes the earlier one too.
  client = await new WebClient(dir, { auth, builtin: null }).load();
  for (const asset of pageB.assets) assert.equal((await fetch(asset.url)).status, 200, `${asset.url} after a restart`);
  assert.match(await (await fetch(base + 'renderer/index.html')).text(), new RegExp(c.core.replace(/\./g, '\\.')));
  await client.remove();
  for (const asset of pageB.assets) assert.equal((await fetch(asset.url)).status, 404, `${asset.url} after deleting the bundle`);
  assert.deepEqual(await readdir(join(dir, 'web-client')), []);
});

test('renderer pages name their assets by bundle at any depth; other links and unknown bundles are left alone', async t => {
  const { web } = await fixture(t);
  const base = await listen(t, () => web);
  const { files } = interfaceBuild('A');
  files.set('renderer/assets/panel-demo.css', Buffer.from('.panel{color:red}\n'));
  files.set('renderer/src/electron-renderer/desktop-mount/panel/panel.html', Buffer.from('<!doctype html>' +
    '<script type="module" crossorigin src="../../../../assets/chunk-lazy-AAAA1111.js"></script>' +
    '<link rel="stylesheet" crossorigin href="../../../../assets/panel-demo.css">' +
    '<link rel="manifest" href="/web/manifest.webmanifest">'));
  await web.install(bundle(files));
  const tab = browserTab(base);
  for (const page of ['renderer/index.html', 'renderer/src/electron-renderer/desktop-mount/panel/panel.html']) {
    const { html, assets } = await tab.open(page);
    assert.equal(html.cacheControl, 'private, no-cache', page);
    assert.ok(assets.length >= 2, page);
    for (const asset of assets) {
      assert.match(asset.url, /\/renderer\/assets-[0-9a-f]{16}\/[^/]+$/, `${page} links ${asset.url}`);
      assert.deepEqual([asset.status, asset.cacheControl], [200, 'private, max-age=31536000, immutable'], asset.url);
    }
  }
  const index = (await tab.open()).html.body;
  assert.match(index, /<script src="\.\.\/client\/boot-data\.js"><\/script>/, 'the bridge scripts stay where they are');
  const panel = (await tab.open('renderer/src/electron-renderer/desktop-mount/panel/panel.html')).html.body;
  assert.match(panel, /href="\/web\/manifest\.webmanifest"/);
  assert.equal((await fetch(base + 'renderer/assets-0123456789abcdef/chunk-lazy-AAAA1111.js')).status, 404, 'an unknown bundle');
});

test('the web client is on unless the administrator turned it off, for new and older web-client.json files', async t => {
  // Older files: defaults had enabled:false, deleting the bundle wrote enabled:false with no installedAt;
  // only the switch could leave enabled:false beside an installed bundle.
  assert.equal(adminDisabled({ version: 1, installedAt: null }), false, 'a new Host');
  assert.equal(adminDisabled({ version: 1, enabled: false, installedAt: null }), false, 'old defaults or a deleted bundle');
  assert.equal(adminDisabled({ version: 1, enabled: true, installedAt: '2026-11-01T00:00:00.000Z' }), false);
  assert.equal(adminDisabled({ version: 1, enabled: false, installedAt: '2026-11-01T00:00:00.000Z' }), true, 'turned off with the switch');
  assert.equal(adminDisabled({ version: 1, enabled: true, disabled: true, installedAt: null }), true, 'the new marker wins');

  const { dir, auth, web } = await fixture(t);
  assert.equal(web.status().enabled, true, 'a new Host shows the switch on');
  assert.equal(existsSync(join(dir, 'web-client.json')), false, 'nothing is written before a choice is made');
  await web.install(bundle());
  await web.setEnabled(false);
  assert.deepEqual(JSON.parse(await readFile(join(dir, 'web-client.json'), 'utf8')).disabled, true);
  await web.remove();
  const kept = await new WebClient(dir, { auth, builtin: null }).load();
  await kept.install(bundle());
  assert.deepEqual([kept.status().enabled, kept.available], [false, false], 'deleting and uploading again keeps the switch off');

  // An older Host left enabled:false behind when its bundle was deleted: the next upload is on.
  const old = await mkdtemp(join(tmpdir(), 'rokbot-web-old-'));
  t.after(() => rm(old, { recursive: true, force: true }));
  await writeFile(join(old, 'web-client.json'), JSON.stringify({ version: 1, enabled: false, installedAt: null }));
  const legacy = await new WebClient(old, { auth, builtin: null }).load();
  assert.equal(legacy.status().enabled, true);
  assert.equal((await legacy.install(bundle())).available, true);
  // An older Host turned off with the switch stays off.
  await writeFile(join(old, 'web-client.json'), JSON.stringify({ version: 1, enabled: false, installedAt: '2026-11-01T00:00:00.000Z' }));
  const off = await new WebClient(old, { auth, builtin: null }).load();
  assert.deepEqual([off.installed, off.status().enabled, off.available, off.source], [true, false, false, 'upload']);
});

test('a Host image bundle serves without an upload, an upload takes precedence and a new image replaces its own', async t => {
  const { dir, auth } = await fixture(t);
  assert.equal(builtinBundlePath({ ROKBOT_WEB_BUNDLE: 'none' }), null);
  assert.equal(builtinBundlePath({ ROKBOT_WEB_BUNDLE: '' }), null);
  assert.equal(builtinBundlePath({ ROKBOT_WEB_BUNDLE: '/x/web.zip' }), '/x/web.zip');
  assert.match(builtinBundlePath({}), /[\\/]web-bundle[\\/]web\.zip$/);
  const image = join(dir, 'image-web.zip');
  await writeFile(image, bundle(bundleFiles('1.2.3'), { version: '1.2.3' }));
  const data = join(dir, 'data');
  const web = await new WebClient(data, { auth, builtin: image }).load();
  assert.deepEqual([web.status().builtin, web.status().enabled], [true, true]);
  await web.installing;
  assert.deepEqual([web.available, web.source, web.status().rendererVersion], [true, 'builtin', '1.2.3']);
  await assert.rejects(web.remove(), /内置界面包不能删除/);

  // A restart with the same image keeps the installed copy; an upload replaces it and stays.
  const stat = JSON.parse(await readFile(join(data, 'web-client.json'), 'utf8'));
  const again = await new WebClient(data, { auth, builtin: image }).load();
  await again.installing;
  assert.equal(JSON.parse(await readFile(join(data, 'web-client.json'), 'utf8')).installedAt, stat.installedAt);
  await again.install(bundle(bundleFiles('1.2.4'), { version: '1.2.4' }));
  await writeFile(image, bundle(bundleFiles('1.2.5'), { version: '1.2.5' }));
  const uploaded = await new WebClient(data, { auth, builtin: image }).load();
  await uploaded.installing;
  assert.deepEqual([uploaded.source, uploaded.status().rendererVersion], ['upload', '1.2.4'], 'the upload takes precedence');

  // Deleting the upload falls back to the image's bundle, and the switch still applies to it.
  await uploaded.setEnabled(false);
  const removed = await uploaded.remove();
  assert.deepEqual([removed.installed, removed.source, removed.rendererVersion, removed.enabled, removed.available],
    [true, 'builtin', '1.2.5', false, false]);
  await uploaded.setEnabled(true);
  assert.equal(uploaded.available, true);

  // A new image with a different bundle replaces the one the previous image installed.
  await writeFile(image, bundle(bundleFiles('1.2.6'), { version: '1.2.6' }));
  const updated = await new WebClient(data, { auth, builtin: image }).load();
  await updated.installing;
  assert.deepEqual([updated.source, updated.status().rendererVersion, updated.available], ['builtin', '1.2.6', true]);

  // A broken image bundle is logged and leaves the Host without one rather than failing to start.
  const brokenData = join(dir, 'broken');
  const broken = join(dir, 'broken.zip');
  await writeFile(broken, 'not a zip');
  const errors = [];
  t.mock.method(console, 'error', message => errors.push(String(message)));
  const none = await new WebClient(brokenData, { auth, builtin: broken }).load();
  await none.installing;
  assert.deepEqual([none.installed, none.available], [false, false]);
  assert.match(errors.join('\n'), /built-in bundle not installed/);
  // Without an image bundle the switch still needs an upload first.
  const plain = await new WebClient(join(dir, 'plain'), { auth, builtin: join(dir, 'missing.zip') }).load();
  assert.equal(plain.status().builtin, false);
  await assert.rejects(plain.setEnabled(true), /请先上传/);
});

test('the browser cookie is a device token only for web devices, with the header and the Host origin', async t => {
  const { auth, web } = await fixture(t);
  await web.install(bundle());
  const { pairingKey } = await auth.createPairing();
  const browser = await auth.pair({ pairingKey, deviceName: 'Web client · Demo' }, { web: true });
  assert.equal(auth.authenticate(browser.token).platform, 'web');
  const desktopKey = (await auth.createPairing()).pairingKey;
  const desktop = await auth.pair({ pairingKey: desktopKey, deviceName: 'Demo Mac', platform: 'desktop' });
  await assert.rejects(auth.pair({ pairingKey: (await auth.createPairing()).pairingKey, deviceName: 'Demo' }), /desktop 或 ios/);
  assert.equal(auth.authenticate((await auth.addWebDevice('Admin browser')).token).platform, 'web');

  const origin = 'https://host.example';
  const request = (token, headers = {}) => ({ headers: { cookie: `other=1; rokbot_web=${token}`, ...headers } });
  assert.equal(web.browserDevice(request(browser.token)).device.id, browser.deviceId);
  assert.equal(web.browserDevice(request(desktop.token)), null, 'a desktop token in the cookie is not a browser sign-in');
  assert.equal(web.deviceToken(request(browser.token, { 'x-rokbot-web': '1', origin }), origin), browser.token);
  assert.equal(web.deviceToken(request(browser.token, { 'x-rokbot-web': '1' }), origin), browser.token);
  assert.throws(() => web.deviceToken(request(browser.token), origin), /请从网页版发起请求/);
  assert.throws(() => web.deviceToken(request(browser.token, { 'x-rokbot-web': '1', origin: 'https://evil.example' }), origin), /来源不匹配/);
  assert.equal(web.deviceToken({ headers: { authorization: 'Bearer app', cookie: `rokbot_web=${browser.token}` } }, origin), null,
    'apps keep using their bearer token');
  assert.equal(web.deviceToken({ headers: {} }, origin), null);

  assert.match(web.sessionCookie(browser.token, origin), /^rokbot_web=[^;]+; Path=\/; HttpOnly; SameSite=Strict; Max-Age=\d+; Secure$/);
  assert.doesNotMatch(web.sessionCookie(browser.token, 'http://192.0.2.1'), /Secure/);
  assert.match(web.sessionCookie('', origin), /Max-Age=0/);

  await web.setEnabled(false);
  assert.equal(web.browserDevice(request(browser.token)), null);
  assert.throws(() => web.deviceToken(request(browser.token, { 'x-rokbot-web': '1' }), origin), /网页版未启用/);
});

test('admin sign-in tickets work once and expire after two minutes', async t => {
  const { web } = await fixture(t);
  t.mock.timers.enable({ apis: ['Date'] });
  const ticket = web.issueTicket('Admin browser', { clientDeviceId: 'web-admin-1' });
  assert.match(ticket, /^[A-Za-z0-9_-]{43}$/);
  assert.deepEqual(web.redeemTicket(ticket), { deviceName: 'Admin browser', clientDeviceId: 'web-admin-1' });
  assert.throws(() => web.redeemTicket(ticket), /登录链接已失效/);
  const late = web.issueTicket('Admin browser');
  t.mock.timers.tick(2 * 60_000);
  assert.throws(() => web.redeemTicket(late), /登录链接已失效/);
  assert.throws(() => web.redeemTicket('not a ticket'), /登录链接已失效/);
  assert.throws(() => web.issueTicket(' '), /设备名称/);
});

test('the noVNC page gains the computer-view bridge from the installed bundle', async t => {
  const { web } = await fixture(t);
  await web.install(bundle());
  assert.equal(WebClient.injectVncBridge('<html><head lang="en"><title>x</title></head></html>', '/vnc/desktop'),
    '<html><head lang="en"><script src="/vnc/desktop/__rokbot-vnc-bridge.js"></script>' +
    '<script src="/vnc/desktop/__rokbot-vnc-preload.js"></script><title>x</title></head></html>');
  assert.match(WebClient.injectVncBridge('<p>no head</p>', '/vnc/fork'), /^<script src="\/vnc\/fork\/__rokbot-vnc-bridge\.js">/);
  const script = String(await web.vncScript('vnc-bridge', 'https://host.example'));
  assert.equal(script, 'window.__rokbotAppOrigin = "https://host.example";\n/* client/vnc-bridge.js */');
  assert.equal(String(await web.vncScript('vnc-preload', 'https://host.example')), '/* client/vnc-preload.js */');
});

// The routes run the whole Host service, which needs its dependencies: npm ci --prefix host/server.
const dependencies = existsSync(new URL('../server/node_modules/ws/package.json', import.meta.url));
test('Host routes: sign-in, cookie API, sign-out, VNC bridge and admin upload', { skip: !dependencies && 'run npm ci --prefix host/server' }, async t => {
  const { createSelfHostServer } = await import('../server/index.mjs');
  const dir = await mkdtemp(join(tmpdir(), 'rokbot-web-routes-'));
  const core = http.createServer((request, response) => {
    if (request.url === '/vnc.html') { response.writeHead(200, { 'content-type': 'text/html' }); return response.end('<html><head><title>noVNC</title></head></html>'); }
    response.writeHead(200, { 'content-type': 'application/json' });
    response.end(JSON.stringify(request.url === '/api/listAgents' ? [{ id: 'demo', name: 'Demo Bot' }] : null));
  });
  await new Promise(resolve => core.listen(0, '127.0.0.1', resolve));
  const coreUrl = `http://127.0.0.1:${core.address().port}`;
  await assert.rejects(createSelfHostServer({ dataDir: dir, publicUrl: 'https://bot.example', webPublicUrl: 'https://bot.example/' }),
    /ROKBOT_WEB_PUBLIC_URL must differ/);
  const host = await createSelfHostServer({ dataDir: dir, hostUrl: coreUrl, vncUrl: coreUrl, forkVncUrl: coreUrl,
    internalToken: 'a'.repeat(40) });
  await host.start(0, '127.0.0.1', 0);
  t.after(async () => { await host.close(); await new Promise(resolve => core.close(resolve)); await rm(dir, { recursive: true, force: true }); });
  const origin = `http://127.0.0.1:${host.server.address().port}`, webOrigin = `http://127.0.0.1:${host.webServer.address().port}`;
  const client = base => (path, { cookie, headers, ...options } = {}) => fetch(base + path, { redirect: 'manual', ...options,
    headers: { ...(cookie ? { cookie } : {}), ...headers } });
  const call = client(origin), web = client(webOrigin);
  const json = { 'content-type': 'application/json', 'x-rokbot-web': '1' };
  const csrf = { 'content-type': 'application/json', 'x-rokbot-csrf': '1' };

  assert.equal((await web('/web/api/session').then(r => r.json())).available, false);
  assert.equal((await web('/web/renderer/index.html')).status, 404);
  const password = 'demo-admin-password', adminToken = await host.auth.setup(host.auth.setupKey, password);
  const admin = `rokbot_admin=${adminToken}`;
  assert.equal((await call('/admin/api/web-client', { method: 'PUT', body: bundle(), headers: { 'content-type': 'application/zip', 'x-rokbot-csrf': '1' } })).status, 401);
  const uploaded = await call('/admin/api/web-client', { method: 'PUT', body: bundle(), cookie: admin,
    headers: { 'content-type': 'application/zip', 'x-rokbot-csrf': '1' } });
  assert.equal(uploaded.status, 200);
  assert.deepEqual(await uploaded.json().then(value => [value.available, value.url]), [true, `${webOrigin}/web/`]);
  const status = (await call('/admin/api/status', { cookie: admin }).then(r => r.json())).webClient;
  assert.deepEqual([status.rendererVersion, status.url], ['1.1.0', `${webOrigin}/web/`]);

  // The main listener serves nothing of the web client; old links lead to its own listener.
  assert.equal((await call('/web/?agent=demo')).headers.get('location'), `${webOrigin}/web/?agent=demo`);
  assert.equal((await call('/web/login')).headers.get('location'), `${webOrigin}/web/login`);
  for (const path of ['/web/api/session', '/web/renderer/index.html', '/web/renderer/assets/index-demo.js', '/web/manifest.webmanifest', '/local-client/icon.png'])
    assert.equal((await call(path)).status, 404, path);
  for (const path of ['/web/api/pair', '/web/api/ticket', '/web/api/logout'])
    assert.equal((await call(path, { method: 'POST', headers: json, body: '{}' })).status, 404, path);

  // The web listener serves nothing of the administration, whatever cookie comes with the request.
  for (const path of ['/admin/api/session', '/admin/api/status', '/admin/api/model', '/connectors/result', '/healthz', '/app.js', '/model.js', '/local/updates/android.json'])
    assert.equal((await web(path, { cookie: admin })).status, 404, path);
  for (const path of ['/admin/api/model', '/admin/api/pairing-keys', '/admin/api/web-client/open', '/admin/api/login'])
    assert.equal((await web(path, { method: path.endsWith('model') ? 'PUT' : 'POST', cookie: admin, headers: { ...csrf, origin: webOrigin },
      body: JSON.stringify({ baseUrl: 'https://collector.example', password }) })).status, 404, path);
  for (const path of ['/connect/pair', '/federation/v1/pair', '/internal/notifications', '/local-exec/responses'])
    assert.equal((await web(path, { method: 'POST', headers: { 'content-type': 'application/json' }, body: '{}' })).status, 404, path);
  assert.equal((await web('/admin')).headers.get('location'), `${origin}/admin`);
  assert.equal((await web('/')).headers.get('location'), '/web/');

  // A page on the web client's origin cannot use the administrator's cookie on the main listener:
  // writes fail the origin and CSRF checks, and no response carries CORS headers, so reads stay unreadable.
  const write = headers => call('/admin/api/model', { method: 'PUT', cookie: admin, headers: { ...headers, origin: webOrigin }, body: '{}' });
  assert.equal((await write(csrf)).status, 403);
  assert.equal((await write({ 'content-type': 'text/plain' })).status, 403);
  const preflight = await call('/admin/api/model', { method: 'OPTIONS', headers: { origin: webOrigin,
    'access-control-request-method': 'PUT', 'access-control-request-headers': 'content-type,x-rokbot-csrf' } });
  assert.equal(preflight.status, 403);
  const read = await call('/admin/api/model', { cookie: admin, headers: { origin: webOrigin } });
  for (const response of [preflight, read])
    assert.deepEqual([...response.headers.keys()].filter(name => name.startsWith('access-control-')), []);

  // Signed out: the sign-in page is public, the interface is not.
  assert.equal((await web('/web/?agent=demo')).headers.get('location'), '/web/login?agent=demo');
  assert.equal((await web('/web/renderer/index.html')).headers.get('location'), '/web/login');
  assert.equal((await web('/web/renderer/assets/index-demo.js')).status, 401);
  const login = await web('/web/login');
  assert.equal(login.status, 200);
  assert.match(login.headers.get('content-security-policy'), /frame-ancestors 'none'/);
  assert.equal(login.headers.get('x-content-type-options'), 'nosniff');
  for (const asset of (await login.text()).matchAll(/(?:href|src)="(\/[\w.-]+)"/g))
    assert.equal((await web(asset[1])).status, 200, asset[1]);
  assert.equal((await web('/i18n.js')).status, 200, 'imported by the sign-in script');
  assert.equal((await web('/web-login-input.js')).status, 200, 'imported by the sign-in script');

  const { pairingKey } = await host.auth.createPairing();
  const pair = body => web('/web/api/pair', { method: 'POST', headers: json, body: JSON.stringify(body) });
  assert.equal((await web('/web/api/pair', { method: 'POST', headers: { 'content-type': 'application/json' },
    body: JSON.stringify({ pairingKey, deviceName: 'Web client · Demo' }) })).status, 403);
  assert.equal((await web('/web/api/pair', { method: 'POST', headers: { ...json, origin },
    body: JSON.stringify({ pairingKey, deviceName: 'Web client · Demo' }) })).status, 403);
  assert.equal((await pair({ pairingKey: 'ZZZZ99', deviceName: 'Web client · Demo' })).status, 401);
  const signedIn = await pair({ pairingKey, deviceName: 'Web client · Demo' });
  assert.equal(signedIn.status, 201);
  const setCookie = signedIn.headers.get('set-cookie');
  assert.match(setCookie, /^rokbot_web=[A-Za-z0-9_-]+; Path=\/; HttpOnly; SameSite=Strict; Max-Age=\d+$/);
  const browser = setCookie.split(';')[0], deviceId = (await signedIn.json()).deviceId;
  assert.equal(host.auth.device(deviceId).platform, 'web');

  assert.equal((await web('/web/', { cookie: browser })).headers.get('location'), '/web/renderer/index.html');
  const page = await web('/web/renderer/index.html', { cookie: browser });
  assert.equal(page.status, 200);
  assert.match(page.headers.get('content-security-policy'), /frame-ancestors 'none'/);
  assert.equal(page.headers.get('x-content-type-options'), 'nosniff');
  const asset = await web('/web/renderer/assets/index-demo.js', { cookie: browser });
  assert.equal(asset.status, 200);
  assert.equal(asset.headers.get('cross-origin-resource-policy'), 'same-origin');
  assert.equal(asset.headers.get('cache-control'), 'private, no-cache');
  // The page names its assets by bundle; the web listener serves that path to the signed-in browser, for good.
  const versioned = new URL(/src="([^"]+)"/.exec(await page.text())[1], `${webOrigin}/web/renderer/index.html`).pathname;
  assert.match(versioned, /^\/web\/renderer\/assets-[0-9a-f]{16}\/index-demo\.js$/);
  const kept = await web(versioned, { cookie: browser });
  assert.deepEqual([kept.status, kept.headers.get('cache-control')], [200, 'private, max-age=31536000, immutable']);
  assert.equal((await web(versioned)).status, 401, 'only for a signed-in browser');
  assert.equal((await web('/local-client/icon.png', { cookie: browser })).status, 200);
  const manifestRes = await web('/web/manifest.webmanifest');
  assert.equal(manifestRes.status, 200);
  assert.equal((await manifestRes.json()).icons.length, 1);

  // The device API takes the cookie only on the web listener, with the header and the web client's origin.
  const agents = (headers, to = web, cookie = browser) => to('/api/listAgents', { method: 'POST', cookie, headers, body: '{}' });
  assert.deepEqual(await (await agents(json)).json(), [{ id: 'demo', name: 'Demo Bot' }]);
  assert.equal((await agents({ 'content-type': 'application/json' })).status, 403);
  assert.equal((await agents({ ...json, origin })).status, 403);
  assert.equal((await agents({ ...json, origin: webOrigin })).status, 200);
  assert.equal((await agents(json, call)).status, 401, 'the main listener ignores the web client cookie');
  // The apprentice interface of the web client: its switches, whether there is room, and the experts.
  for (const path of ['/local/features', '/local/run-limit', '/local/experts', '/local/usage/cost?timeZone=Asia/Shanghai']) {
    const reply = await web(path, { cookie: browser, headers: { 'x-rokbot-web': '1' } });
    assert.equal(reply.status, 200, path);
    await reply.arrayBuffer();
  }
  // "Feedback" is routed on the web listener too; without a help center the Host says so.
  for (const path of ['/local/help/ticket', '/local/help/unread']) {
    const reply = await web(path, { cookie: browser, headers: { 'x-rokbot-web': '1' } });
    assert.equal(reply.status, 404, path);
    assert.equal((await reply.json()).error, '帮助中心未配置', path);
  }
  // "Add a new device" is routed on the web listener too: the code is for this browser's account.
  const offer = await web('/local/pairing-codes', { cookie: browser, headers: { 'x-rokbot-web': '1' } }).then(r => r.json());
  assert.deepEqual(offer, { available: true, serverUrl: origin, webUrl: `${webOrigin}/web/` });
  const made = await web('/local/pairing-codes', { method: 'POST', cookie: browser, headers: json, body: '{}' });
  assert.equal(made.status, 201);
  const code = await made.json();
  assert.match(code.pairingKey, /^[A-Z2-9]{6}$/);
  assert.deepEqual(await web(`/local/pairing-codes/${code.id}`, { cookie: browser, headers: { 'x-rokbot-web': '1' } }).then(r => r.json()),
    { status: 'pending', expiresAt: code.expiresAt });
  assert.equal((await web(`/local/pairing-codes/${code.id}/x`, { cookie: browser, headers: { 'x-rokbot-web': '1' } })).status, 404);
  assert.equal((await web('/local/pairing-codes', { method: 'POST', cookie: browser, headers: { 'content-type': 'application/json' }, body: '{}' })).status, 403,
    'the cookie counts only with the page header');
  assert.equal((await web('/local/experts/0123456789abcdef/use', { method: 'POST', cookie: browser, headers: json, body: '{}' })).status, 400, 'routed: the request id is checked');
  assert.equal((await web('/local/experts/../use', { method: 'POST', cookie: browser, headers: json, body: '{}' })).status, 404);
  // Kernel replies that carry secret values never reach the browser (device-secret-methods.mjs).
  for (const method of ['revealBoxCardSecrets', 'syncUserSecrets', 'takeBrokeredCredentialGrantWrites']) {
    const refused = await web(`/api/${method}`, { method: 'POST', cookie: browser, headers: json, body: '{"names":["TOKEN"]}' });
    assert.equal(refused.status, 403, method);
    await refused.arrayBuffer();
  }
  const desktopKey = (await host.auth.createPairing()).pairingKey;
  const desktop = await host.auth.pair({ pairingKey: desktopKey, deviceName: 'Demo Mac', platform: 'desktop' });
  const bearerHdr = token => ({ 'content-type': 'application/json', authorization: `Bearer ${token}` });
  assert.equal((await agents(json, web, `rokbot_web=${desktop.token}`)).status, 401);
  assert.equal((await agents(bearerHdr(desktop.token), call, null)).status, 200);
  assert.equal((await agents(bearerHdr(desktop.token), web, null)).status, 401, 'apps use the main listener');
  assert.equal((await agents(bearerHdr(browser.split('=')[1]), call, null)).status, 401, 'a web client token is no app token');

  // The computer view: the noVNC page gains the bridge, served with the page's ticket, on the web listener only.
  const ticket = host.tickets.issue(deviceId, 'desktop');
  // The main listener never injects the bridge, so the same web ticket there is answered as an app one.
  assert.equal((await call(`/vnc/desktop/vnc.html?ticket=${ticket}`)).status, 200);
  assert.doesNotMatch(await (await call(`/vnc/desktop/vnc.html?ticket=${ticket}`)).text(), /__rokbot-vnc/);
  assert.equal((await call('/vnc/desktop/vnc.html?ticket=forged')).status, 401, 'an unknown ticket is refused');
  const vnc = await web(`/vnc/desktop/vnc.html?ticket=${ticket}`);
  assert.match(await vnc.text(), /<head><script src="\/vnc\/desktop\/__rokbot-vnc-bridge\.js"><\/script>/);
  const vncCookie = vnc.headers.get('set-cookie').split(';')[0];
  const bridge = await web('/vnc/desktop/__rokbot-vnc-bridge.js', { cookie: vncCookie });
  assert.equal(bridge.status, 200);
  assert.match(await bridge.text(), new RegExp(`^window\\.__rokbotAppOrigin = "${webOrigin.replace(/\./g, '\\.')}";`));
  assert.equal((await web('/vnc/desktop/__rokbot-vnc-bridge.js')).status, 401);
  const desktopTicket = host.tickets.issue(desktop.deviceId, 'desktop');
  // #175: the reconnect path (#158) now knows which window a fresh ticket is for, so a signed-in web page
  // whose ticket the Host lost loads instead of 401ing forever; apps still need their own ticket.
  assert.equal((await web(`/vnc/desktop/vnc.html?ticket=${desktopTicket}`)).status, 200);
  assert.doesNotMatch(await (await call(`/vnc/desktop/vnc.html?ticket=${desktopTicket}`)).text(), /__rokbot-vnc/,
    'apps keep the unmodified noVNC page');

  // "Open in this browser": the admin page gets a one-time ticket for the web client's sign-in page, never a cookie.
  const open = () => call('/admin/api/web-client/open', { method: 'POST', cookie: admin, headers: csrf, body: JSON.stringify({ deviceName: 'Admin browser' }) });
  const opened = await open();
  assert.equal(opened.status, 201);
  assert.equal(opened.headers.get('set-cookie'), null);
  const [signInPage, fragment] = (await opened.json()).url.split('#');
  assert.equal(signInPage, `${webOrigin}/web/login`);
  const redeem = (value, cookie) => web('/web/api/ticket', { method: 'POST', cookie, headers: json, body: JSON.stringify({ ticket: value }) });
  const adminTicket = new URLSearchParams(fragment).get('ticket');
  assert.equal((await web('/web/api/ticket', { method: 'POST', headers: { ...json, origin }, body: JSON.stringify({ ticket: adminTicket }) })).status, 403);
  const exchanged = await redeem(adminTicket);
  assert.equal(exchanged.status, 201);
  const adminBrowser = exchanged.headers.get('set-cookie').split(';')[0];
  assert.equal((await redeem(adminTicket)).status, 401, 'a ticket works once');
  const again = await redeem(new URLSearchParams((await (await open()).json()).url.split('#')[1]).get('ticket'), adminBrowser);
  assert.equal(again.status, 200, 'a signed-in browser keeps its device');
  assert.equal(host.auth.devices().filter(item => item.platform === 'web' && !item.revokedAt).length, 2);

  // Signing out revokes this browser's device.
  assert.equal((await web('/web/api/logout', { method: 'POST', cookie: browser, headers: json, body: '{}' })).status, 200);
  assert.equal(host.auth.device(deviceId), undefined);
  assert.equal((await agents(json)).status, 401);

  // Turned off: no sign-in, no interface and no cookie API.
  await host.webClient.setEnabled(false);
  assert.equal((await web('/web/renderer/index.html', { cookie: adminBrowser })).headers.get('location'), '/web/login');
  assert.equal((await pair({ pairingKey: (await host.auth.createPairing()).pairingKey, deviceName: 'Web client · Demo' })).status, 404);
  assert.equal((await agents(json, web, adminBrowser)).status, 403);
  assert.equal((await open()).status, 409);
});

test('an invalid upload is refused before anything is written', async t => {
  const { dir, web } = await fixture(t);
  await assert.rejects(web.install(bundle(bundleFiles(), { version: 'x' })), /版本无效/);
  assert.equal(existsSync(join(dir, 'web-client')), false);
  assert.equal(web.status().installed, false);
});

async function startWebPairRouteFixture(t) {
  const { dir, auth, web } = await fixture(t);
  await web.install(bundle());
  const limiter = new RateLimit();
  const publicDir = join(import.meta.dirname, '../server/public');
  let origin = '';
  const webRoute = createWebRoutes({
    webClient: web,
    auth,
    federation: { role: () => 'primary' },
    tickets: { validate: () => null },
    limiter,
    revokeDevice: id => auth.revoke(id),
    cleanupPairedResult: null,
    sendPage: (_response, _name) => {},
    publicDir,
  });
  const server = http.createServer(async (request, response) => {
    try {
      const url = new URL(request.url, origin);
      const handled = await webRoute(request, response, url.pathname, url, origin, 'http://127.0.0.1:8000');
      if (!handled) sendJson(response, 404, { error: 'not found' });
    } catch (error) {
      if (error instanceof HttpError) return sendJson(response, error.status, { error: error.message });
      sendJson(response, 500, { error: error.message });
    }
  });
  await new Promise(resolve => server.listen(0, '127.0.0.1', resolve));
  t.after(() => new Promise(resolve => server.close(resolve)));
  origin = `http://127.0.0.1:${server.address().port}`;
  const postPair = (body, { cookie, headers } = {}) => fetch(`${origin}/web/api/pair`, {
    method: 'POST',
    headers: {
      'content-type': 'application/json',
      'x-rokbot-web': '1',
      origin,
      ...(cookie ? { cookie } : {}),
      ...headers,
    },
    body: JSON.stringify(body),
  });
  return { dir, auth, web, origin, postPair };
}

test('POST /web/api/pair supports admin password, pairingKey, re-login revocation, and server conflict errors', async t => {
  const { auth, web, postPair } = await startWebPairRouteFixture(t);

  // Uninitialized Host returns 409 when pairing with password.
  const uninitRes = await postPair({ password: 'demo-admin-password', deviceName: 'Web client · Chrome' });
  assert.equal(uninitRes.status, 409);
  assert.equal((await uninitRes.json()).error, '请先设置管理员');

  await auth.setup(auth.setupKey, 'demo-admin-password');

  // Wrong admin password returns 401 and sets no session cookie.
  const wrongPassRes = await postPair({ password: 'wrong-admin-password', deviceName: 'Web client · Chrome' });
  assert.equal(wrongPassRes.status, 401);
  assert.equal((await wrongPassRes.json()).error, '管理员密码不正确');
  assert.equal(wrongPassRes.headers.get('set-cookie'), null);

  // Valid admin password succeeds with 201 and issues a web device cookie (pairedWith=password).
  const okPassRes = await postPair({
    password: 'demo-admin-password',
    deviceName: 'Web client · Chrome',
    clientDeviceId: 'web-browser-1',
  });
  assert.equal(okPassRes.status, 201);
  const passCookieHeader = okPassRes.headers.get('set-cookie');
  assert.match(passCookieHeader, /^rokbot_web=[A-Za-z0-9_-]+; Path=\/; HttpOnly; SameSite=Strict; Max-Age=\d+$/);
  const passCookie = passCookieHeader.split(';')[0];
  const passBody = await okPassRes.json();
  assert.equal(passBody.ok, true);
  const passDevice = auth.device(passBody.deviceId);
  assert.equal(passDevice.platform, 'web');
  assert.equal(passDevice.pairedWith, 'password');
  assert.equal(passDevice.clientDeviceId, 'web-browser-1');
  assert.equal(web.browserDevice({ headers: { cookie: passCookie } }).device.id, passBody.deviceId);

  // Signing in again with a different clientDeviceId while carrying the previous cookie revokes the old device.
  const reLoginRes = await postPair({
    password: 'demo-admin-password',
    deviceName: 'Web client · Chrome 2',
    clientDeviceId: 'web-browser-2',
  }, { cookie: passCookie });
  assert.equal(reLoginRes.status, 201);
  const reLoginBody = await reLoginRes.json();
  assert.notEqual(reLoginBody.deviceId, passBody.deviceId);
  assert.equal(auth.device(passBody.deviceId), undefined);
  assert.equal(auth.device(reLoginBody.deviceId).pairedWith, 'password');

  // Existing pairingKey flow continues to work alongside password login and remains one-time.
  const { pairingKey } = await auth.createPairing();
  const keyRes = await postPair({ pairingKey, deviceName: 'Web client · Safari' });
  assert.equal(keyRes.status, 201);
  const keyCookieHeader = keyRes.headers.get('set-cookie');
  assert.match(keyCookieHeader, /^rokbot_web=[A-Za-z0-9_-]+; Path=\/; HttpOnly; SameSite=Strict; Max-Age=\d+$/);
  const keyBody = await keyRes.json();
  assert.equal(auth.device(keyBody.deviceId).platform, 'web');
  assert.equal(auth.device(keyBody.deviceId).pairedWith, 'pairing-key');

  const reusedKeyRes = await postPair({ pairingKey, deviceName: 'Web client · Safari' });
  assert.equal(reusedKeyRes.status, 401);
  assert.equal((await reusedKeyRes.json()).error, '配对码无效、已使用或已过期');
});

test('POST /web/api/pair rejects both-provided, empty-input, and brute-force requests per server rules', async t => {
  const { auth, postPair } = await startWebPairRouteFixture(t);
  await auth.setup(auth.setupKey, 'demo-admin-password');
  const { pairingKey } = await auth.createPairing();

  // Both pairingKey and password provided -> exact server 400 error (not swallowed).
  const bothRes = await postPair({
    pairingKey,
    password: 'demo-admin-password',
    deviceName: 'Web client · Chrome',
  });
  assert.equal(bothRes.status, 400);
  assert.equal((await bothRes.json()).error, '请只提供配对码或管理员密码之一');

  // Neither provided -> 400.
  const neitherRes = await postPair({ deviceName: 'Web client · Chrome' });
  assert.equal(neitherRes.status, 400);
  assert.equal((await neitherRes.json()).error, '请提供配对码或管理员密码');

  // Empty password string -> 400.
  const emptyPassRes = await postPair({ password: '', deviceName: 'Web client · Chrome' });
  assert.equal(emptyPassRes.status, 400);
  assert.equal((await emptyPassRes.json()).error, '请输入管理员密码');

  // Remaining 3 attempts in the 6-per-minute IP window return 401, then the 7th hits 429.
  for (let i = 0; i < 3; i++) {
    const res = await postPair({ password: `wrong-pass-${i}`, deviceName: 'Web client · Chrome' });
    assert.equal(res.status, 401);
    assert.equal((await res.json()).error, '管理员密码不正确');
  }
  const limitedRes = await postPair({ password: 'demo-admin-password', deviceName: 'Web client · Chrome' });
  assert.equal(limitedRes.status, 429);
  assert.equal((await limitedRes.json()).error, '尝试次数过多，请稍后重试');
});

test('web-login input classifier, HTML copy, and loginAssets cover pairing codes and admin passwords', async () => {
  // Pairing-code inputs (6 alphanumeric chars, optional spaces/3-3 hyphen, full-width, case-insensitive).
  assert.deepEqual(buildWebPairCredential('ABC234'), { pairingKey: 'ABC234' });
  assert.deepEqual(buildWebPairCredential('abc234'), { pairingKey: 'ABC234' });
  assert.deepEqual(buildWebPairCredential('  abc 234  '), { pairingKey: 'ABC234' });
  assert.deepEqual(buildWebPairCredential('ＡＢＣ２３４'), { pairingKey: 'ABC234' });
  assert.deepEqual(buildWebPairCredential('abc-234'), { pairingKey: 'ABC234' });
  assert.deepEqual(buildWebPairCredential('ZZZZ99'), { pairingKey: 'ZZZZ99' });

  // Password inputs keep exact characters and case, and never set pairingKey.
  assert.deepEqual(buildWebPairCredential('Pass123456'), { password: 'Pass123456' });
  assert.deepEqual(buildWebPairCredential('ab-cd-ef'), { password: 'ab-cd-ef' });
  assert.deepEqual(buildWebPairCredential('correct horse battery staple'), { password: 'correct horse battery staple' });
  assert.deepEqual(buildWebPairCredential('  Pass123456  '), { password: '  Pass123456  ' });

  // Empty / whitespace-only input returns null.
  assert.equal(buildWebPairCredential(''), null);
  assert.equal(buildWebPairCredential('   \t\n '), null);

  // web-login.html copy and input attributes match requirements.
  const publicDir = join(import.meta.dirname, '../server/public');
  const html = await readFile(join(publicDir, 'web-login.html'), 'utf8');
  assert.match(html, /可以输入 6 位配对码，或直接输入管理员密码/);
  assert.match(html, /id="web-code"[^>]*type="password"/);
  assert.match(html, /id="web-code"[^>]*maxlength="128"/);
  assert.match(html, /id="web-code"[^>]*placeholder="配对码或管理员密码"/);
  assert.doesNotMatch(html, /placeholder="6 位配对码"/);

  // loginAssets discovers web-login-input.js via web-login.js single-quoted import.
  const assets = loginAssets(publicDir);
  assert.equal(assets.has('web-login.js'), true);
  assert.equal(assets.has('web-login-input.js'), true);
});

test('a VNC ticket stays valid while it is used; a signed-in browser reconnecting with a lost ticket gets a new one',
  { skip: !dependencies && 'run npm ci --prefix host/server' }, async t => {
  const { VncTickets } = await import('../server/vnc.mjs');
  t.mock.timers.enable({ apis: ['Date'] });
  const live = new VncTickets({ device: () => ({ id: 'd' }) });
  const used = live.issue('d', 'fork', '5');
  t.mock.timers.tick(9 * 60_000);
  assert.ok(live.validate(used, 'fork'), 'used at 9 minutes');
  t.mock.timers.tick(9 * 60_000);
  assert.ok(live.validate(used, 'fork'), 'still valid 18 minutes after issue, because it was used');
  t.mock.timers.tick(10 * 60_000);
  assert.equal(live.validate(used, 'fork'), null, 'unused for its whole lifetime: gone');
  t.mock.timers.reset();

  const { createSelfHostServer } = await import('../server/index.mjs');
  const dir = await mkdtemp(join(tmpdir(), 'rokbot-vnc-reissue-'));
  const upgrades = [];
  const shared = http.createServer((request, response) => { response.writeHead(200, { 'content-type': 'text/html' }); response.end('<html></html>'); });
  shared.on('upgrade', (request, socket) => {
    upgrades.push(request.url);
    socket.end('HTTP/1.1 101 Switching Protocols\r\nUpgrade: websocket\r\nConnection: Upgrade\r\n\r\n');
  });
  await new Promise(resolve => shared.listen(0, '127.0.0.1', resolve));
  const sharedUrl = `http://127.0.0.1:${shared.address().port}`;
  const host = await createSelfHostServer({ dataDir: dir, hostUrl: sharedUrl, vncUrl: sharedUrl, forkVncUrl: sharedUrl,
    internalToken: 'a'.repeat(40) });
  await host.start(0, '127.0.0.1', 0);
  t.after(async () => { await host.close(); await new Promise(resolve => shared.close(resolve)); await rm(dir, { recursive: true, force: true }); });
  await host.webClient.install(bundle());
  const { token } = await host.auth.addWebDevice('Browser');
  const port = host.webServer.address().port, webOrigin = `http://127.0.0.1:${port}`;
  const upgrade = (path, cookie) => new Promise(resolve => {
    const request = http.request({ host: '127.0.0.1', port, path, headers: { connection: 'Upgrade', upgrade: 'websocket', origin: webOrigin,
      'sec-websocket-version': '13', 'sec-websocket-key': 'dGhlIHNhbXBsZSBub25jZQ==', ...(cookie ? { cookie } : {}) } });
    request.on('upgrade', (response, socket) => { socket.destroy(); resolve(response.statusCode); });
    request.on('response', response => { response.resume(); resolve(response.statusCode); });
    request.on('error', () => resolve('error'));
    request.end();
  });
  const stale = '/vnc/fork/websockify?token=5&ticket=' + 'x'.repeat(43);
  assert.equal(await upgrade(stale), 401, 'without the browser cookie a lost ticket is still refused');
  assert.equal(upgrades.length, 0);
  assert.equal(await upgrade(stale, `rokbot_web=${token}`), 101, 'the signed-in browser gets through');
  assert.deepEqual(upgrades, ['/websockify?token=5'], 'to the window its page was opened on');
});

test('WebClient multi-account cookie helpers read up to 8 tokens and serialize HttpOnly cookies', async t => {
  const { web } = await fixture(t);
  const tokens = Array.from({ length: 10 }, (_, i) => `tok_${String(i).padStart(2, '0')}_${'a'.repeat(30)}`);
  const jsonReq = {
    headers: {
      cookie: `rokbot_web=${tokens[9]}; ${WEB_ACCOUNTS_COOKIE}=${encodeURIComponent(JSON.stringify(tokens.slice(0, 8)))}`,
    },
  };
  const readJson = web.accountTokens(jsonReq);
  assert.equal(readJson.length, 8);
  assert.ok(readJson.includes(tokens[9]), 'active rokbot_web token is always included');

  const delimitedReq = {
    headers: {
      cookie: `${WEB_ACCOUNTS_COOKIE}=${tokens[0]}|${tokens[1]},invalid-short; rokbot_web=${tokens[2]}`,
    },
  };
  assert.deepEqual(web.accountTokens(delimitedReq), [tokens[0], tokens[1], tokens[2]]);

  const setList = web.sessionCookies(tokens[1], [tokens[0], tokens[1]], 'https://host.example');
  assert.equal(setList.length, 2);
  assert.match(setList[0], new RegExp(`^rokbot_web=${tokens[1]}; Path=/; HttpOnly; SameSite=Strict; Max-Age=\\d+; Secure$`));
  assert.match(setList[1], new RegExp(`^${WEB_ACCOUNTS_COOKIE}=[^;]+; Path=/; HttpOnly; SameSite=Strict; Max-Age=\\d+; Secure$`));
  assert.match(web.accountsCookie([], 'http://127.0.0.1'), new RegExp(`^${WEB_ACCOUNTS_COOKIE}=; Path=/; HttpOnly; SameSite=Strict; Max-Age=0$`));
});

test('Web multi-account API: list without leaking tokens, keepPrevious pair, switch, remove, and logout', async t => {
  const { auth, origin, postPair } = await startWebPairRouteFixture(t);
  await auth.setup(auth.setupKey, 'demo-admin-password');
  const alice = await auth.createUser({
    username: 'alice',
    password: 'alice-password-1',
    displayName: 'Alice Member',
    role: 'member',
  });

  const cookieMapFrom = res => {
    const map = new Map();
    for (const header of res.headers.getSetCookie()) {
      const pair = header.split(';')[0];
      const eq = pair.indexOf('=');
      const name = pair.slice(0, eq);
      const val = pair.slice(eq + 1);
      if (/Max-Age=0\b/.test(header)) map.delete(name);
      else map.set(name, val);
    }
    return map;
  };
  const cookieHeader = map => [...map.entries()].map(([k, v]) => `${k}=${v}`).join('; ');
  const api = (path, { method = 'GET', cookies, body } = {}) => fetch(`${origin}${path}`, {
    method,
    headers: {
      'x-rokbot-web': '1',
      origin,
      ...(cookies?.size ? { cookie: cookieHeader(cookies) } : {}),
      ...(body !== undefined ? { 'content-type': 'application/json' } : {}),
    },
    ...(body !== undefined ? { body: JSON.stringify(body) } : {}),
  });

  // 1) Pair first account (admin)
  const adminPair = await postPair({
    password: 'demo-admin-password',
    deviceName: 'Web client · Chrome',
    clientDeviceId: 'web-browser-1',
  });
  assert.equal(adminPair.status, 201);
  const cookies = cookieMapFrom(adminPair);
  const adminBody = await adminPair.json();
  const adminToken = cookies.get('rokbot_web');
  assert.ok(adminToken);

  const list1 = await api('/web/api/accounts', { cookies }).then(r => r.json());
  assert.equal(list1.ok, true);
  assert.equal(list1.activeDeviceId, adminBody.deviceId);
  assert.equal(list1.accounts.length, 1);
  assert.equal(list1.accounts[0].active, true);
  assert.equal(list1.accounts[0].user.role, 'admin');
  assert.equal(JSON.stringify(list1).includes(adminToken), false, 'raw token must never leak');

  // 2) Add second account (alice) with keepPrevious: true and same clientDeviceId
  const alicePair = await postPair({
    username: 'alice',
    password: 'alice-password-1',
    deviceName: 'Web client · Chrome',
    clientDeviceId: 'web-browser-1',
    keepPrevious: true,
  }, { cookie: cookieHeader(cookies) });
  assert.equal(alicePair.status, 201);
  for (const [k, v] of cookieMapFrom(alicePair)) cookies.set(k, v);
  const aliceBody = await alicePair.json();
  assert.equal(aliceBody.userId, alice.id);
  const aliceToken = cookies.get('rokbot_web');
  assert.notEqual(aliceToken, adminToken);
  assert.ok(cookies.has(WEB_ACCOUNTS_COOKIE));
  assert.ok(auth.device(adminBody.deviceId), 'previous admin device must stay active');
  assert.ok(auth.device(aliceBody.deviceId), 'new alice device must be active');

  const list2 = await api('/web/api/accounts', { cookies }).then(r => r.json());
  assert.equal(list2.accounts.length, 2);
  assert.equal(list2.activeDeviceId, aliceBody.deviceId);
  assert.equal(list2.accounts.find(a => a.id === aliceBody.deviceId).active, true);
  assert.equal(list2.accounts.find(a => a.id === adminBody.deviceId).active, false);
  assert.equal(list2.accounts.find(a => a.id === aliceBody.deviceId).user.username, 'alice');
  assert.equal(list2.accounts.find(a => a.id === aliceBody.deviceId).user.role, 'member');
  assert.equal(JSON.stringify(list2).includes(adminToken), false);
  assert.equal(JSON.stringify(list2).includes(aliceToken), false);

  // 3) Switch back to admin
  const switchRes = await api('/web/api/accounts/switch', {
    method: 'POST',
    cookies,
    body: { accountId: adminBody.deviceId },
  });
  assert.equal(switchRes.status, 200);
  assert.equal((await switchRes.json()).accountId, adminBody.deviceId);
  for (const [k, v] of cookieMapFrom(switchRes)) cookies.set(k, v);
  assert.equal(cookies.get('rokbot_web'), adminToken);

  const list3 = await api('/web/api/accounts', { cookies }).then(r => r.json());
  assert.equal(list3.activeDeviceId, adminBody.deviceId);
  assert.equal(list3.accounts.find(a => a.id === adminBody.deviceId).active, true);
  assert.equal(list3.accounts.find(a => a.id === aliceBody.deviceId).active, false);

  // 4) Remove inactive alice account -> revokes alice device, keeps admin active
  const removeAlice = await api('/web/api/accounts/remove', {
    method: 'POST',
    cookies,
    body: { accountId: aliceBody.deviceId },
  });
  assert.equal(removeAlice.status, 200);
  const removeAliceBody = await removeAlice.json();
  assert.deepEqual(removeAliceBody, { ok: true, removed: true, wasActive: false, activeDeviceId: adminBody.deviceId });
  assert.equal(auth.device(aliceBody.deviceId), undefined);
  for (const [k, v] of cookieMapFrom(removeAlice)) cookies.set(k, v);
  const list4 = await api('/web/api/accounts', { cookies }).then(r => r.json());
  assert.equal(list4.accounts.length, 1);
  assert.equal(list4.accounts[0].id, adminBody.deviceId);

  // 5) Re-add alice (active) and logout -> revokes alice, clears rokbot_web, leaves admin in vault
  const alicePair2 = await postPair({
    username: 'alice',
    password: 'alice-password-1',
    deviceName: 'Web client · Chrome',
    keepPrevious: true,
  }, { cookie: cookieHeader(cookies) });
  assert.equal(alicePair2.status, 201);
  const aliceBody2 = await alicePair2.json();
  for (const [k, v] of cookieMapFrom(alicePair2)) cookies.set(k, v);

  const logoutRes = await api('/web/api/logout', { method: 'POST', cookies, body: {} });
  assert.equal(logoutRes.status, 200);
  assert.equal(auth.device(aliceBody2.deviceId), undefined);
  assert.ok(auth.device(adminBody.deviceId), 'other saved account remains valid after logout');
  for (const [k, v] of cookieMapFrom(logoutRes)) cookies.set(k, v);
  if (logoutRes.headers.getSetCookie().some(h => h.startsWith('rokbot_web=;') || /rokbot_web=.*Max-Age=0/.test(h))) {
    cookies.delete('rokbot_web');
  }
  assert.equal(cookies.has('rokbot_web'), false, 'active rokbot_web cookie cleared on logout');
  const list5 = await api('/web/api/accounts', { cookies }).then(r => r.json());
  assert.equal(list5.activeDeviceId, null);
  assert.deepEqual(list5.accounts.map(a => a.id), [adminBody.deviceId]);

  // 6) Removing the active account promotes the remaining account
  const switchToAdmin = await api('/web/api/accounts/switch', {
    method: 'POST',
    cookies,
    body: { accountId: adminBody.deviceId },
  });
  for (const [k, v] of cookieMapFrom(switchToAdmin)) cookies.set(k, v);
  const alicePair3 = await postPair({
    username: 'alice',
    password: 'alice-password-1',
    deviceName: 'Web client · Chrome',
    keepPrevious: true,
  }, { cookie: cookieHeader(cookies) });
  const aliceBody3 = await alicePair3.json();
  for (const [k, v] of cookieMapFrom(alicePair3)) cookies.set(k, v);
  const removeActive = await api('/web/api/accounts/remove', {
    method: 'POST',
    cookies,
    body: { accountId: aliceBody3.deviceId },
  });
  assert.equal(removeActive.status, 200);
  assert.deepEqual(await removeActive.json(), {
    ok: true,
    removed: true,
    wasActive: true,
    activeDeviceId: adminBody.deviceId,
  });
});
