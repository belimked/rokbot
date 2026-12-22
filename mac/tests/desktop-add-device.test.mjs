// 「添加新设备」 of the desktop apps and the Web client: what the bridge asks of the Host
// (mac/clients/desktop/add-device-bridge.mjs through ux-bridge.mjs) and the words and pure helpers
// of the dialog (add-device.cjs). The dialog itself runs in a real browser in
// web/tests/add-device-menu.browser.test.mjs.
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { createRequire } from 'node:module';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { ADD_DEVICE_ACTIONS, shownAddress } from '../clients/desktop/add-device-bridge.mjs';
import { createUxBridge } from '../clients/desktop/ux-bridge.mjs';

const require = createRequire(import.meta.url);
const DESKTOP = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../clients/desktop');
const addDevice = require(path.join(DESKTOP, 'add-device.cjs'));
const ux = require(path.join(DESKTOP, 'apprentice-ux.cjs'));

const ID = '3f2b8a1c-4d5e-4f60-8a7b-9c0d1e2f3a4b';
const failure = (status, message = 'x') => Object.assign(new Error(message), { httpStatus: status });
const TAILCAT = `tailcat://connect/tc${'a'.repeat(40)}?port=8000`;

function harness(routes = {}, clientAddress) {
  const requests = [];
  const bridge = createUxBridge({
    request: async (endpoint, body, signal, method) => {
      requests.push({ endpoint, body, method });
      const route = routes[`${method} ${endpoint}`];
      if (route === undefined) throw failure(404, 'Not found');
      if (route instanceof Error) throw route;
      return typeof route === 'function' ? route(body) : route;
    },
    command: async () => null,
    timeout: () => undefined,
    ...(clientAddress === undefined ? {} : { clientAddress }),
  });
  return { bridge, requests };
}

test('an older Host (404) or the switch off (403): no entry, and nothing breaks', async () => {
  assert.deepEqual(ADD_DEVICE_ACTIONS, ['add-device-available', 'add-device-create', 'add-device-status']);
  assert.deepEqual(await harness().bridge.handle({ action: 'add-device-available' }), { available: false });
  assert.deepEqual(await harness({ 'GET /local/pairing-codes': failure(403, '管理员已关闭') }).bridge.handle({ action: 'add-device-available' }), { available: false });
  assert.deepEqual(await harness({ 'GET /local/pairing-codes': { available: false } }).bridge.handle({ action: 'add-device-available' }), { available: false });
  assert.deepEqual(await harness().bridge.handle({ action: 'add-device-create' }), { available: false });
  assert.deepEqual(await harness({ 'POST /local/pairing-codes': failure(403) }).bridge.handle({ action: 'add-device-create' }), { available: false });
  assert.deepEqual(await harness().bridge.handle({ action: 'add-device-status', id: ID }), { status: 'expired' });
  // Not connected: an error, which the menu takes as "not known yet".
  await assert.rejects(harness({ 'GET /local/pairing-codes': failure(502, 'Bad gateway') }).bridge.handle({ action: 'add-device-available' }), /Bad gateway/);
});

test('the addresses: the Host\'s, or the one this desktop connected with; nothing that is not an address', async () => {
  const offer = { available: true, serverUrl: 'https://rokbot.example.test/', webUrl: 'https://rokbot.example.test:8443/web/' };
  assert.deepEqual(await harness({ 'GET /local/pairing-codes': offer }).bridge.handle({ action: 'add-device-available' }),
    { available: true, serverUrl: 'https://rokbot.example.test', webUrl: 'https://rokbot.example.test:8443/web' });
  assert.deepEqual(await harness({ 'GET /local/pairing-codes': offer }, () => 'https://office.example.test:8000').bridge.handle({ action: 'add-device-available' }),
    { available: true, serverUrl: 'https://office.example.test:8000', webUrl: 'https://rokbot.example.test:8443/web' }, 'the desktop\'s own address first');
  assert.equal((await harness({ 'GET /local/pairing-codes': offer }, () => TAILCAT).bridge.handle({ action: 'add-device-available' })).serverUrl, TAILCAT, 'a Tailcat link stays the link');
  assert.equal((await harness({ 'GET /local/pairing-codes': offer }, () => { throw new Error('x'); }).bridge.handle({ action: 'add-device-available' })).serverUrl, 'https://rokbot.example.test');
  for (const odd of ['javascript:alert(1)', 'https://user:pass@example.test', 'file:///etc/passwd', '', 7, null, 'x'.repeat(3000), 'tailcat://connect/xyz?port=1'])
    assert.equal(shownAddress(odd), null, String(odd).slice(0, 40));
  assert.equal(shownAddress('http://192.0.2.10:8000/?a=1#b'), 'http://192.0.2.10:8000');
  assert.deepEqual(await harness({ 'GET /local/pairing-codes': { available: true, serverUrl: 'data:x', webUrl: null } }).bridge.handle({ action: 'add-device-available' }),
    { available: true, serverUrl: null, webUrl: null });
});

test('a code: only the fields the dialog shows; any userId the page might add is not sent', async () => {
  const made = { id: ID, pairingKey: 'ABC234', expiresAt: '2026-01-01T00:05:00Z', ttlSeconds: 299.6, serverUrl: 'https://rokbot.example.test', webUrl: null, userId: 'someone', token: 'secret' };
  const { bridge, requests } = harness({ 'POST /local/pairing-codes': made });
  assert.deepEqual(await bridge.handle({ action: 'add-device-create', userId: 'someone-else' }),
    { available: true, id: ID, pairingKey: 'ABC234', ttlSeconds: 300, serverUrl: 'https://rokbot.example.test', webUrl: null });
  assert.deepEqual(requests, [{ endpoint: '/local/pairing-codes', body: {}, method: 'POST' }]);
  for (const odd of [{ ...made, pairingKey: 'abc' }, { ...made, id: '../x' }, { ...made, ttlSeconds: 0 }, null])
    assert.deepEqual(await harness({ 'POST /local/pairing-codes': odd }).bridge.handle({ action: 'add-device-create' }), { available: true, failed: 'other' });
  assert.deepEqual(await harness({ 'POST /local/pairing-codes': failure(429, '生成配对码太频繁了，请 3 分钟后再试') }).bridge.handle({ action: 'add-device-create' }),
    { available: true, failed: 'too-many', message: '生成配对码太频繁了，请 3 分钟后再试' });
  assert.deepEqual(await harness({ 'POST /local/pairing-codes': failure(500) }).bridge.handle({ action: 'add-device-create' }), { available: true, failed: 'other' });
});

test('the state of a code: pending, used or expired, asked by its id only', async () => {
  for (const status of ['pending', 'used', 'expired'])
    assert.deepEqual(await harness({ [`GET /local/pairing-codes/${ID}`]: { status } }).bridge.handle({ action: 'add-device-status', id: ID }), { status });
  assert.deepEqual(await harness({ [`GET /local/pairing-codes/${ID}`]: { status: 'odd' } }).bridge.handle({ action: 'add-device-status', id: ID }), { status: 'expired' });
  for (const id of ['', '../../admin', `${ID}/x`, undefined]) await assert.rejects(harness().bridge.handle({ action: 'add-device-status', id }), /Invalid request/);
  await assert.rejects(harness({ [`GET /local/pairing-codes/${ID}`]: failure(500, 'Down') }).bridge.handle({ action: 'add-device-status', id: ID }), /Down/, 'asked again later');
});

test('the dialog\'s words: both languages, the ones asked for, nothing that names the technique', () => {
  assert.deepEqual(Object.keys(addDevice.TEXT.en).sort(), Object.keys(addDevice.TEXT.zh).sort());
  const zh = addDevice.TEXT.zh;
  assert.equal(zh.menu, '添加新设备');
  assert.equal(zh.title, '添加新设备');
  assert.equal(addDevice.textOf(true, 'valid', { minutes: 5 }), '5 分钟内有效，只能用一次');
  assert.equal(zh.how, '在新设备上打开 RokBot，填上面的地址和配对码。');
  assert.equal(zh.used, '新设备已连上');
  assert.match(zh.expired, /^已过期/);
  assert.match(zh.warn, /不要把配对码发给别人/);
  assert.deepEqual([zh.copy, zh.regenerate, zh.close], ['复制', '重新生成', '关闭']);
  assert.equal(addDevice.TEXT.en.menu, 'Add a new device');
  // The apprentice interface's banned words, the product name RokBot aside.
  for (const [language, table] of Object.entries(addDevice.TEXT)) for (const [key, value] of Object.entries(table)) {
    for (const word of ux.BANNED_WORDS) assert.ok(!value.replace(/RokBot/g, '').toLowerCase().includes(word.toLowerCase()), `${language} ${key}: "${value}" contains "${word}"`);
  }
});

test('the countdown and what 复制 puts on the clipboard', () => {
  assert.equal(addDevice.formatLeft(300_000), '5:00');
  assert.equal(addDevice.formatLeft(299_001), '5:00');
  assert.equal(addDevice.formatLeft(59_000), '0:59');
  assert.equal(addDevice.formatLeft(-5), '0:00');
  const code = { pairingKey: 'ABC234', serverUrl: 'https://rokbot.example.test', webUrl: 'https://rokbot.example.test:8443/web' };
  assert.equal(addDevice.copyText(code, true), '服务地址: https://rokbot.example.test\n网页版地址: https://rokbot.example.test:8443/web\n配对码: ABC234');
  assert.equal(addDevice.copyText({ ...code, webUrl: null }, false), 'Server address: https://rokbot.example.test\nPairing code: ABC234');
  assert.equal(addDevice.copyText(null, true), '');
  assert.equal(addDevice.POLL_MS, 3000);
});

test('the account menu puts it above Feedback; the desktop requires it, the Web loads it first', () => {
  const source = fs.readFileSync(path.join(DESKTOP, 'apprentice-ux.cjs'), 'utf8');
  assert.match(source, /require\('\.\/add-device\.cjs'\)/);
  assert.match(source, /return globalThis\.RokBotAddDevice \?\? null;/);
  assert.match(source, /syncFeedbackItem\(popup, settingsItem\);\s*addDevice\?\.syncItem\(popup, settingsItem\);/);
  assert.match(source, /addDevice\?\.destroy\(\)/);
  const dialog = fs.readFileSync(path.join(DESKTOP, 'add-device.cjs'), 'utf8');
  // Nothing typed or copied in the dialog reaches the official interface or the chat.
  assert.match(dialog, /for \(const type of KEY_EVENTS\) veil\.addEventListener\(type, event => event\.stopPropagation\(\)\);/);
  const main = fs.readFileSync(path.join(DESKTOP, 'main.mjs'), 'utf8');
  assert.match(main, /clientAddress: \(\) => config\?\.publicServer \|\| config\?\.address \|\| \(!config\?\.tailcat && config\?\.server\) \|\| null/);
  // In the preload, without a DOM: it loads and does nothing.
  assert.equal(typeof addDevice.createAddDevice, 'function');
});
