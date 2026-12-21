// The account menu's "Feedback" (我要反馈/吐槽) and the system assistant's menus, in a real browser
// (headless Chromium) on a page shaped like the official sidebar and menus.
// Opt-in: ROKBOT_TEST_PLAYWRIGHT_CORE=/path/to/node_modules/playwright-core [ROKBOT_TEST_CHROMIUM=/path/to/chrome] node --test web/tests/feedback-menu.browser.test.mjs
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { createRequire } from 'node:module';
import { fileURLToPath } from 'node:url';

const REPO = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../..');
const PW = process.env.ROKBOT_TEST_PLAYWRIGHT_CORE;
const SHOTS = process.env.ROKBOT_TEST_SCREENSHOTS;

const item = (icon, label, extra = '') => `<div role="menuitem" tabindex="-1" id="item-${icon}" style="display:flex;gap:8px;align-items:center;padding:6px 10px">
  <span data-component="menu-item-left"><svg data-icon-name="${icon}" class="official-icon" width="16" height="16"></svg></span><span>${label}</span>${extra}</div>`;
const PAGE = `<!doctype html><html lang="zh-CN"><body style="font:14px system-ui">
<div id="root"><div data-theme="light">
<nav class="sand-agents-sidebar" style="width:260px">
  <div class="sand-agent-item" data-agent-id="helper-1"><span class="sand-agent-item__name">系统助手</span></div>
  <div class="sand-agent-item" data-agent-id="worker-1"><span class="sand-agent-item__name">小李</span></div>
  <div class="sand-agents-sidebar__footer"><div data-sidebar-account><button type="button" id="account" style="width:32px;height:32px;border-radius:50%">我</button></div></div>
</nav>
<div role="menu" id="account-menu" style="width:220px;border:1px solid #ddd">
  ${item('book', '帮助')}${item('gear', '设置', '<kbd>⌘,</kbd>')}${item('arrow-bracket-from-left', '退出登录')}
</div>
<div role="menu" id="row-menu">${item('pencil', '重命名')}${item('trash', '删除')}</div>
</div></div></body></html>`;

function install() {
  window.calls = [];
  window.unread = 2;
  window.available = true;
  document.getElementById('account-menu').addEventListener('keydown', event => { if (event.key === 'Escape') window.closedWith = 'Escape'; });
  window.ux = window.RokBotApprenticeUx.installApprenticeUx({
    document, window, locale: 'zh-CN', getViewingAgentId: () => 'worker-1',
    call: async (action, payload) => {
      window.calls.push(action);
      if (action === 'interface') return { systemAssistants: ['helper-1'] };
      if (action === 'state') return { agents: [], items: [] };
      if (action === 'about') return { version: '1.7.3' };
      if (action === 'account') return { admin: false };
      if (action === 'feedback-unread') return { available: window.available, unread: window.unread };
      if (action === 'feedback') return { available: true };
      return {};
    },
  });
}

test('"Feedback" sits above Settings, shows a red dot for unread replies and clears it when opened', { skip: !PW && 'set ROKBOT_TEST_PLAYWRIGHT_CORE' }, async t => {
  const { chromium } = createRequire(import.meta.url)(PW);
  const browser = await chromium.launch(process.env.ROKBOT_TEST_CHROMIUM ? { executablePath: process.env.ROKBOT_TEST_CHROMIUM } : {});
  t.after(() => browser.close());
  const page = await browser.newPage({ viewport: { width: 520, height: 420 } });
  await page.setContent(PAGE);
  await page.addScriptTag({ content: fs.readFileSync(path.join(REPO, 'mac/clients/desktop/apprentice-ux.cjs'), 'utf8') });
  await page.evaluate(install);
  await page.waitForSelector('[data-rokbot-ux-feedback]');
  await page.waitForTimeout(200);

  const menu = () => page.evaluate(() => [...document.querySelectorAll('#account-menu [role="menuitem"]')]
    .filter(node => getComputedStyle(node).display !== 'none').map(node => node.textContent.trim()));
  assert.deepEqual(await menu(), ['我要反馈/吐槽', '设置⌘,', '退出登录1.7.3'], 'Help is hidden, Feedback is right above Settings, without the shortcut');
  const dots = () => page.evaluate(() => ({
    account: document.getElementById('account').hasAttribute('data-rokbot-ux-unread-dot')
      && getComputedStyle(document.getElementById('account'), '::after').content !== 'none',
    item: getComputedStyle(document.querySelector('[data-rokbot-ux-feedback] .rokbot-ux-feedback__dot')).display !== 'none',
  }));
  assert.deepEqual(await dots(), { account: true, item: true });
  assert.equal(await page.evaluate(() => document.querySelector('[data-rokbot-ux-feedback] [data-icon-name]').getAttribute('data-icon-name')), 'rokbot-feedback');
  assert.equal(await page.evaluate(() => document.querySelectorAll('[id="item-gear"]').length), 1, 'no id is copied');
  if (SHOTS) await page.screenshot({ path: path.join(SHOTS, 'feedback-menu-unread.png') });

  // Opening the window: one request, the official menu is told to close, the dots go.
  await page.click('[data-rokbot-ux-feedback]');
  await page.waitForTimeout(100);
  assert.equal(await page.evaluate(() => window.calls.filter(action => action === 'feedback').length), 1);
  assert.equal(await page.evaluate(() => window.closedWith), 'Escape');
  assert.deepEqual(await dots(), { account: false, item: false });
  // The same replies asked again keep it clear; a new reply brings the dot back.
  await page.evaluate(() => window.ux.refresh());
  assert.deepEqual(await dots(), { account: false, item: false });
  await page.evaluate(() => { window.unread = 3; return window.ux.refresh(); });
  await page.waitForTimeout(100);
  assert.deepEqual(await dots(), { account: true, item: true });

  // Keyboard: Enter on the item opens it too.
  await page.focus('[data-rokbot-ux-feedback]');
  await page.keyboard.press('Enter');
  await page.waitForTimeout(100);
  assert.equal(await page.evaluate(() => window.calls.filter(action => action === 'feedback').length), 2);

  // A Host without a help center: no entry and no dot.
  await page.evaluate(() => { window.available = false; return window.ux.refresh(); });
  await page.waitForTimeout(100);
  assert.deepEqual(await menu(), ['设置⌘,', '退出登录1.7.3']);
  assert.equal(await page.evaluate(() => document.getElementById('account').hasAttribute('data-rokbot-ux-unread-dot')), false);
});

test('the system assistant\'s menu leaves out "Delete"; other members keep it', { skip: !PW && 'set ROKBOT_TEST_PLAYWRIGHT_CORE' }, async t => {
  const { chromium } = createRequire(import.meta.url)(PW);
  const browser = await chromium.launch(process.env.ROKBOT_TEST_CHROMIUM ? { executablePath: process.env.ROKBOT_TEST_CHROMIUM } : {});
  t.after(() => browser.close());
  const page = await browser.newPage();
  await page.setContent(PAGE);
  await page.addScriptTag({ content: fs.readFileSync(path.join(REPO, 'mac/clients/desktop/apprentice-ux.cjs'), 'utf8') });
  await page.evaluate(install);
  await page.waitForTimeout(200);
  const rowMenu = () => page.evaluate(() => [...document.querySelectorAll('#row-menu [role="menuitem"]')]
    .filter(node => getComputedStyle(node).display !== 'none').map(node => node.textContent.trim()));
  await page.dispatchEvent('[data-agent-id="helper-1"]', 'contextmenu');
  await page.evaluate(() => { document.getElementById('row-menu').append(document.createElement('i')); });
  await page.waitForTimeout(150);
  assert.deepEqual(await rowMenu(), ['重命名']);
  await page.dispatchEvent('[data-agent-id="worker-1"]', 'contextmenu');
  await page.evaluate(() => { document.getElementById('row-menu').append(document.createElement('i')); });
  await page.waitForTimeout(150);
  assert.deepEqual(await rowMenu(), ['重命名', '删除']);
});
