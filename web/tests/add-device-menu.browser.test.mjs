// 「添加新设备」 in the account menu (mac/clients/desktop/add-device.cjs through apprentice-ux.cjs), in a
// real browser (headless Chromium) on a page shaped like the official sidebar and account menu.
// Opt-in: ROKBOT_TEST_PLAYWRIGHT_CORE=/path/to/node_modules/playwright-core [ROKBOT_TEST_CHROMIUM=/path/to/chrome] node --test web/tests/add-device-menu.browser.test.mjs
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { createRequire } from 'node:module';
import { fileURLToPath } from 'node:url';

const REPO = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../..');
const PW = process.env.ROKBOT_TEST_PLAYWRIGHT_CORE;
const SHOTS = process.env.ROKBOT_TEST_SCREENSHOTS;
const skip = !PW && 'set ROKBOT_TEST_PLAYWRIGHT_CORE';

const item = (icon, label, extra = '') => `<div role="menuitem" tabindex="-1" id="item-${icon}" style="display:flex;gap:8px;align-items:center;padding:6px 10px">
  <span data-component="menu-item-left"><svg data-icon-name="${icon}" class="official-icon" width="16" height="16"></svg></span><span>${label}</span>${extra}</div>`;
const page = theme => `<!doctype html><html lang="zh-CN"><body style="font:14px system-ui;margin:0">
<div id="root"><div data-theme="${theme}" style="${theme === 'dark' ? '--sand-bg-elevated:#1f1f1f;--sand-text-primary:#ececec;--sand-text-secondary:rgba(236,236,236,.7);--sand-bg-primary:#ececec;--sand-text-inverted:#1c1c1c;--sand-bg-secondary:rgba(236,236,236,.08);background:#111;color:#ececec;' : ''}min-height:100vh">
<nav class="sand-agents-sidebar" style="width:260px">
  <div class="sand-agents-sidebar__footer"><div data-sidebar-account><button type="button" id="account" style="width:32px;height:32px;border-radius:50%">我</button></div></div>
</nav>
<div role="menu" id="account-menu" style="width:220px;border:1px solid #ddd">
  ${item('book', '帮助')}${item('gear', '设置', '<kbd>⌘,</kbd>')}${item('arrow-bracket-from-left', '退出登录')}
</div>
<textarea id="chat" aria-label="chat"></textarea>
</div></div></body></html>`;

const CODE_ID = n => `0000000${n}-0000-4000-8000-000000000000`;

function install() {
  window.calls = [];
  window.offer = { available: true, serverUrl: 'https://rokbot.example.test', webUrl: 'https://rokbot.example.test:8443/web' };
  window.codeStatus = 'pending';
  window.ttl = 300;
  window.createReply = null;
  window.made = 0;
  window.typed = [];
  window.copiedText = null;
  document.addEventListener('keydown', event => window.typed.push(event.key));
  document.getElementById('account-menu').addEventListener('keydown', event => { if (event.key === 'Escape') window.closedWith = 'Escape'; });
  Object.defineProperty(navigator, 'clipboard', { configurable: true, value: { writeText: async value => { window.copiedText = value; } } });
  window.ux = window.RokBotApprenticeUx.installApprenticeUx({
    document, window, locale: document.documentElement.lang, getViewingAgentId: () => '',
    call: async (action, payload) => {
      window.calls.push(action);
      if (action === 'interface') return {};
      if (action === 'state') return { agents: [], items: [] };
      if (action === 'about') return { version: '1.7.3' };
      if (action === 'account') return { admin: false };
      if (action === 'feedback-unread') return { available: true, unread: 0 };
      if (action === 'add-device-available') { if (window.offer === 'fail') throw new Error('Not connected.'); return window.offer; }
      if (action === 'add-device-create') {
        if (window.createReply) return window.createReply;
        window.made += 1;
        const key = ['ABC234', 'XYZ789', 'KMN456', 'PQR345'][(window.made - 1) % 4];
        return { available: true, id: `0000000${window.made}-0000-4000-8000-000000000000`, pairingKey: key, ttlSeconds: window.ttl,
          serverUrl: window.offer.serverUrl, webUrl: window.offer.webUrl };
      }
      if (action === 'add-device-status') return { status: window.codeStatus, asked: payload?.id };
      return {};
    },
  });
}

async function open(t, { theme = 'light', lang = 'zh-CN' } = {}) {
  const { chromium } = createRequire(import.meta.url)(PW);
  const browser = await chromium.launch(process.env.ROKBOT_TEST_CHROMIUM ? { executablePath: process.env.ROKBOT_TEST_CHROMIUM } : {});
  t.after(() => browser.close());
  const tab = await browser.newPage({ viewport: { width: 640, height: 640 } });
  await tab.setContent(page(theme).replace('lang="zh-CN"', `lang="${lang}"`));
  // The order of the Web client (bridge.js): add-device.js, then apprentice-ux.js.
  await tab.addScriptTag({ content: fs.readFileSync(path.join(REPO, 'mac/clients/desktop/add-device.cjs'), 'utf8') });
  await tab.addScriptTag({ content: fs.readFileSync(path.join(REPO, 'mac/clients/desktop/apprentice-ux.cjs'), 'utf8') });
  await tab.evaluate(install);
  await tab.waitForTimeout(200);
  return tab;
}

const menu = tab => tab.evaluate(() => [...document.querySelectorAll('#account-menu [role="menuitem"]')]
  .filter(node => getComputedStyle(node).display !== 'none').map(node => node.textContent.trim()));
const view = tab => tab.evaluate(() => {
  const box = document.querySelector('.rokbot-add-device');
  if (!box) return null;
  const part = name => box.querySelector(`[data-part="${name}"]`);
  const shown = node => Boolean(node) && !node.hidden && getComputedStyle(node).display !== 'none';
  return {
    title: box.querySelector('.rokbot-ux-dialog__title').textContent,
    server: part('server')?.textContent ?? null, web: part('web')?.textContent ?? null,
    labels: [...box.querySelectorAll('dt')].map(node => node.textContent),
    code: part('code').textContent, state: part('code').getAttribute('data-state'),
    status: shown(part('status')) ? part('status').textContent : '',
    how: box.querySelector('.rokbot-add-device__how').textContent, warn: box.querySelector('.rokbot-add-device__warn').textContent,
    copy: { text: part('copy').textContent, disabled: part('copy').disabled }, again: { text: part('regenerate').textContent, disabled: part('regenerate').disabled },
    focus: document.activeElement?.getAttribute('data-part') ?? document.activeElement?.id ?? document.activeElement?.tagName,
    modal: box.getAttribute('role') === 'dialog' && box.getAttribute('aria-modal') === 'true',
  };
});
const count = (tab, action) => tab.evaluate(name => window.calls.filter(item => item === name).length, action);

test('「添加新设备」 sits above Feedback; the dialog shows the addresses, the code and the countdown, copies, and keeps keys to itself', { skip }, async t => {
  const tab = await open(t);
  assert.deepEqual(await menu(tab), ['添加新设备', '我要反馈/吐槽', '设置⌘,', '退出登录1.7.3']);
  assert.equal(await tab.evaluate(() => document.querySelector('[data-rokbot-add-device] [data-icon-name]').getAttribute('data-icon-name')), 'rokbot-add-device');
  assert.equal(await tab.evaluate(() => document.querySelectorAll('[id="item-gear"]').length), 1, 'no id is copied');

  await tab.click('[data-rokbot-add-device]');
  await tab.waitForSelector('.rokbot-add-device [data-part="code"][data-state="pending"]');
  assert.equal(await tab.evaluate(() => window.closedWith), 'Escape', 'the official menu is told to close');
  const shown = await view(tab);
  assert.equal(shown.modal, true);
  assert.equal(shown.title, '添加新设备');
  assert.deepEqual(shown.labels, ['服务地址', '网页版地址']);
  assert.equal(shown.server, 'https://rokbot.example.test');
  assert.equal(shown.web, 'https://rokbot.example.test:8443/web');
  assert.equal(shown.code, 'ABC234');
  assert.match(shown.status, /^还剩 (5:00|4:5\d) · 5 分钟内有效，只能用一次$/);
  assert.equal(shown.how, '在新设备上打开 RokBot，填上面的地址和配对码。');
  assert.equal(shown.warn, '不要把配对码发给别人，拿到的人能登录你的账号。');
  assert.deepEqual([shown.copy, shown.again], [{ text: '复制', disabled: false }, { text: '重新生成', disabled: false }]);
  assert.equal(shown.focus, 'copy', 'focus waits on 「复制」');
  assert.equal(await tab.evaluate(() => document.querySelector('[data-part="code"]').getAttribute('aria-label')), '配对码: A B C 2 3 4');
  if (SHOTS) await tab.screenshot({ path: path.join(SHOTS, 'add-device-light.png') });

  // The countdown moves.
  const first = (await view(tab)).status;
  await tab.waitForTimeout(1200);
  assert.notEqual((await view(tab)).status, first);

  // 复制: both addresses and the code.
  await tab.keyboard.press('Enter');
  await tab.waitForTimeout(50);
  assert.equal(await tab.evaluate(() => window.copiedText), '服务地址: https://rokbot.example.test\n网页版地址: https://rokbot.example.test:8443/web\n配对码: ABC234');
  assert.equal((await view(tab)).copy.text, '已复制');

  // Keys pressed in the dialog never reach the page (nor the chat input behind it).
  await tab.evaluate(() => { window.typed = []; });
  await tab.keyboard.press('a');
  await tab.keyboard.press('Enter');
  assert.deepEqual(await tab.evaluate(() => window.typed), []);
  assert.equal(await tab.evaluate(() => document.getElementById('chat').value), '');

  // Tab goes round inside: copy → (wraps) close ✕ → close → regenerate → copy; Shift+Tab back.
  await tab.focus('.rokbot-add-device [data-part="copy"]');
  const order = [];
  for (let i = 0; i < 4; i++) { await tab.keyboard.press('Tab'); order.push((await view(tab)).focus); }
  assert.deepEqual(order, ['x', 'close', 'regenerate', 'copy']);
  await tab.keyboard.press('Shift+Tab');
  assert.equal((await view(tab)).focus, 'regenerate');
  // Focus that leaves the dialog (the official menu giving it back to its button) comes back.
  await tab.evaluate(() => document.getElementById('account').focus());
  assert.notEqual((await view(tab)).focus, 'account');

  // Esc closes; focus goes back to the account button; asking stops.
  await tab.keyboard.press('Escape');
  assert.equal(await view(tab), null);
  assert.equal(await tab.evaluate(() => document.activeElement?.id), 'account');
  const asked = await count(tab, 'add-device-status');
  await tab.waitForTimeout(3500);
  assert.equal(await count(tab, 'add-device-status'), asked, 'no request once the dialog is closed');
  assert.equal(await tab.evaluate(() => window.typed.includes('Escape')), false, 'Esc stayed in the dialog');
});

test('the code is used: 「新设备已连上」; generate again; it expires: 「已过期」', { skip }, async t => {
  const tab = await open(t);
  await tab.click('[data-rokbot-add-device]');
  await tab.waitForSelector('[data-part="code"][data-state="pending"]');
  await tab.evaluate(() => { window.codeStatus = 'used'; });
  await tab.waitForSelector('[data-part="code"][data-state="used"]', { timeout: 6000 });
  let shown = await view(tab);
  assert.equal(shown.status, '新设备已连上');
  assert.equal(shown.copy.disabled, true);
  assert.equal(shown.again.disabled, false);
  assert.equal(shown.focus, 'regenerate', 'focus leaves the 「复制」 that went off');
  assert.equal(await tab.evaluate(() => document.querySelector('[role="status"]').textContent), '新设备已连上', 'said to screen readers');
  const polled = await count(tab, 'add-device-status');
  await tab.waitForTimeout(3300);
  assert.equal(await count(tab, 'add-device-status'), polled, 'a used code is not asked about again');

  // Again, with a code that lives two seconds.
  await tab.evaluate(() => { window.codeStatus = 'pending'; window.ttl = 2; });
  await tab.click('[data-part="regenerate"]');
  await tab.waitForSelector('[data-part="code"][data-state="pending"]');
  shown = await view(tab);
  assert.equal(shown.code, 'XYZ789');
  assert.equal(await count(tab, 'add-device-create'), 2);
  await tab.waitForSelector('[data-part="code"][data-state="expired"]', { timeout: 4000 });
  shown = await view(tab);
  assert.equal(shown.status, '已过期，请重新生成');
  assert.equal(shown.copy.disabled, true);
  assert.equal(shown.again.disabled, false);
  if (SHOTS) await tab.screenshot({ path: path.join(SHOTS, 'add-device-expired.png') });

  // Too many tries: the Host's words.
  await tab.evaluate(() => { window.createReply = { available: true, failed: 'too-many', message: '生成配对码太频繁了，请 3 分钟后再试' }; });
  await tab.click('[data-part="regenerate"]');
  await tab.waitForSelector('[data-part="code"][data-state="failed"]');
  assert.equal((await view(tab)).status, '生成配对码太频繁了，请 3 分钟后再试');
  // The switch went off meanwhile: it says so, and the entry leaves the menu.
  await tab.evaluate(() => { window.createReply = { available: false }; window.offer = { available: false }; });
  await tab.click('[data-part="regenerate"]');
  await tab.waitForTimeout(150);
  assert.equal((await view(tab)).status, '管理员已关闭这个功能');
  await tab.click('[data-part="close"]');
  assert.equal(await view(tab), null);
  await tab.waitForTimeout(100);
  assert.deepEqual(await menu(tab), ['我要反馈/吐槽', '设置⌘,', '退出登录1.7.3']);
});

test('no entry on an older Host or with the switch off; no web line without a Web client', { skip }, async t => {
  // An older Host (the bridge answers available: false for its 404) and the switch off (403) look the same.
  const old = await open(t);
  await old.evaluate(() => { window.offer = { available: false }; return window.ux.refresh(); });
  await old.waitForTimeout(100);
  assert.deepEqual(await menu(old), ['我要反馈/吐槽', '设置⌘,', '退出登录1.7.3']);
  // A request that fails (no connection) does not add the entry either, nor break the menu.
  await old.evaluate(() => { window.offer = 'fail'; return window.ux.refresh(); });
  assert.deepEqual(await menu(old), ['我要反馈/吐槽', '设置⌘,', '退出登录1.7.3']);
  // On again (and with no Web client): the entry is back, the dialog has one address line.
  await old.evaluate(() => { window.offer = { available: true, serverUrl: 'https://rokbot.example.test', webUrl: null }; return window.ux.refresh(); });
  await old.waitForTimeout(100);
  assert.deepEqual(await menu(old), ['添加新设备', '我要反馈/吐槽', '设置⌘,', '退出登录1.7.3']);
  await old.click('[data-rokbot-add-device]');
  await old.waitForSelector('[data-part="code"][data-state="pending"]');
  const shown = await view(old);
  assert.deepEqual(shown.labels, ['服务地址']);
  assert.equal(shown.web, null);
  await old.click('[data-part="copy"]');
  assert.equal(await old.evaluate(() => window.copiedText), `服务地址: https://rokbot.example.test\n配对码: ${shown.code}`);
  // Closing by the ✕ and by a click on the dim background.
  await old.click('[data-part="x"]');
  assert.equal(await view(old), null);
  await old.click('[data-rokbot-add-device]');
  await old.waitForSelector('.rokbot-add-device');
  await old.mouse.click(5, 5);
  assert.equal(await view(old), null);
});

test('English and the dark theme', { skip }, async t => {
  const tab = await open(t, { theme: 'dark', lang: 'en' });
  assert.deepEqual(await menu(tab), ['Add a new device', 'Feedback', '设置⌘,', '退出登录1.7.3']);
  await tab.focus('[data-rokbot-add-device]');
  await tab.keyboard.press('Enter');
  await tab.waitForSelector('[data-part="code"][data-state="pending"]');
  const shown = await view(tab);
  assert.equal(shown.title, 'Add a new device');
  assert.deepEqual(shown.labels, ['Server address', 'Web address']);
  assert.match(shown.status, /^(5:00|4:5\d) left · Valid for 5 minutes, one use only$/);
  assert.equal(shown.how, 'On the new device, open RokBot and enter the address and pairing code above.');
  assert.equal(shown.warn, 'Do not send this code to anyone: whoever has it can sign in to your account.');
  assert.deepEqual([shown.copy.text, shown.again.text], ['Copy', 'Generate again']);
  // The dialog takes the theme's colours (light text on a dark surface).
  const colours = await tab.evaluate(() => {
    const box = getComputedStyle(document.querySelector('.rokbot-add-device'));
    return { background: box.backgroundColor, color: box.color };
  });
  assert.deepEqual(colours, { background: 'rgb(31, 31, 31)', color: 'rgb(236, 236, 236)' });
  if (SHOTS) await tab.screenshot({ path: path.join(SHOTS, 'add-device-dark-en.png') });
});
