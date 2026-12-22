// "+" → "Take on an apprentice" opens a small form, and an apprentice learning its job (the Host's
// word) shows its card above the input, in a real browser (headless Chromium).
// Opt-in: ROKBOT_TEST_PLAYWRIGHT_CORE=/path/to/node_modules/playwright-core [ROKBOT_TEST_CHROMIUM=/path/to/chrome] node --test web/tests/apprentice-hire-form.browser.test.mjs
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { createRequire } from 'node:module';
import { fileURLToPath } from 'node:url';

const REPO = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../..');
const PW = process.env.ROKBOT_TEST_PLAYWRIGHT_CORE;
const SHOTS = process.env.ROKBOT_TEST_SCREENSHOTS;

const PAGE = `<!doctype html><html lang="zh-CN"><body style="font:14px system-ui;margin:0">
<div id="root"><div data-theme="light" style="display:flex;height:100vh">
<nav class="sand-agents-sidebar" style="width:240px;border-right:1px solid #ddd;padding:8px">
  <button type="button" aria-label="新建 Bot" id="plus">＋</button>
  <div class="sand-agent-item" data-agent-id="learner-1" aria-current="page"><span class="sand-agent-item__name">外贸跟单</span></div>
  <div class="sand-agent-item" data-agent-id="worker-1"><span class="sand-agent-item__name">小李</span></div>
</nav>
<main class="sand-chat" style="flex:1;display:flex;flex-direction:column">
  <div class="sand-virtual-transcript" style="flex:1"></div>
  <div><form class="sand-prompt-form"><textarea id="input"></textarea></form></div>
  <div class="rok-of"><section class="rok-of__drawer" aria-label="外贸跟单"><h2 id="of-learner">外贸跟单</h2></section>
    <section class="rok-of__drawer" aria-label="小李"><h2 id="of-worker">小李<span class="rok-of__tag">学习中</span></h2></section></div>
</main>
</div></div></body></html>`;

function install() {
  window.calls = [];
  window.learning = { 'learner-1': { state: 'learning', startedAt: Date.now() - 60_000 } };
  const agents = () => [
    { id: 'learner-1', name: '外贸跟单', title: '外贸跟单', hasDuties: false, isGroup: false, createdAt: Date.now() - 60_000 },
    { id: 'worker-1', name: '小李', title: '', hasDuties: false, isGroup: false, createdAt: Date.now() - 60_000 },
  ];
  window.ux = window.RokBotApprenticeUx.installApprenticeUx({
    document, window, locale: 'zh-CN', getViewingAgentId: () => document.querySelector('[aria-current="page"]')?.getAttribute('data-agent-id'),
    call: async (action, payload) => {
      window.calls.push([action, payload ?? null]);
      if (action === 'interface') return {};
      if (action === 'state') return { agents: agents(), items: [] };
      if (action === 'learning') return { available: true, items: window.learning };
      if (action === 'hire') return { agentId: 'new-1' };
      return {};
    },
  });
}

test('the hire form asks for the position, sends it with the name and duties; a learning apprentice shows its card', { skip: !PW && 'set ROKBOT_TEST_PLAYWRIGHT_CORE' }, async t => {
  const { chromium } = createRequire(import.meta.url)(PW);
  const browser = await chromium.launch(process.env.ROKBOT_TEST_CHROMIUM ? { executablePath: process.env.ROKBOT_TEST_CHROMIUM } : {});
  t.after(() => browser.close());
  const page = await browser.newPage({ viewport: { width: 760, height: 560 } });
  await page.setContent(PAGE);
  await page.addScriptTag({ content: fs.readFileSync(path.join(REPO, 'mac/clients/desktop/apprentice-ux.cjs'), 'utf8') });
  await page.evaluate(install);
  await page.waitForSelector('.rokbot-ux-learning');

  // The card of an apprentice learning: the Host's word, the input stays usable.
  const card = () => page.evaluate(() => {
    const node = document.querySelector('.rokbot-ux-learning');
    return node && { phase: node.getAttribute('data-phase'), text: node.querySelector('.rokbot-ux-learning__text').textContent };
  });
  assert.deepEqual(await card(), { phase: 'learning', text: '正在学习这份工作，学完会告诉你。建议等学完再派活。' });
  assert.equal(await page.evaluate(() => document.getElementById('input').disabled), false);
  if (SHOTS) await page.screenshot({ path: path.join(SHOTS, 'apprentice-learning-card.png') });
  // The office's drawer: the Host's word, not the office's guess (a Bot without a position).
  const tags = () => page.evaluate(() => ['of-learner', 'of-worker'].map(id => {
    const heading = document.getElementById(id), own = heading.querySelector('.rok-of__tag');
    const after = getComputedStyle(heading, '::after').content;
    return [after === 'none' ? '' : after.replace(/"/g, ''), own ? getComputedStyle(own).display !== 'none' : null];
  }));
  assert.deepEqual(await tags(), [['学习中', null], ['', false]]);

  // "+" → "Take on an apprentice" opens the form; the position field has the focus.
  const openForm = async () => {
    await page.click('#plus');
    await page.click('.rokbot-ux-menu[role="menu"] [role="menuitem"] >> nth=0');
    await page.waitForSelector('.rokbot-ux-hire');
  };
  await openForm();
  assert.equal(await page.textContent('.rokbot-ux-hire__title'), '招一个学徒');
  assert.equal(await page.evaluate(() => document.activeElement?.name), 'title');
  // Sending without a position is refused with a reason, and nothing is asked of the Host.
  await page.keyboard.press('Enter');
  assert.equal(await page.evaluate(() => document.querySelector('[name="title"]').getAttribute('aria-invalid')), 'true');
  assert.equal(await page.textContent('.rokbot-ux-hire__error'), '先写上岗位');
  assert.equal(await page.evaluate(() => window.calls.filter(([action]) => action === 'hire').length), 0);
  // A suggested position fills the field.
  await page.click('.rokbot-ux-hire__jobs .rokbot-ux-chip >> nth=1');
  assert.equal(await page.inputValue('[name="title"]'), '文员');
  await page.fill('[name="title"]', '外贸跟单');
  await page.fill('[name="duties"]', '跟进订单');
  // Enter in the duties starts a new line; it does not send.
  await page.focus('[name="duties"]');
  await page.keyboard.press('End');
  await page.keyboard.press('Enter');
  await page.keyboard.type('核对单据');
  assert.equal(await page.evaluate(() => window.calls.filter(([action]) => action === 'hire').length), 0);
  // Tab stays in the form.
  await page.focus('.rokbot-ux-hire [data-part="submit"]');
  await page.keyboard.press('Tab');
  assert.equal(await page.evaluate(() => document.activeElement?.name), 'title');
  if (SHOTS) await page.screenshot({ path: path.join(SHOTS, 'apprentice-hire-form.png') });
  await page.click('.rokbot-ux-hire [data-part="submit"]');
  await page.waitForSelector('.rokbot-ux-hire', { state: 'detached' });
  const hire = await page.evaluate(() => window.calls.find(([action]) => action === 'hire')[1]);
  assert.equal(hire.title, '外贸跟单');
  assert.equal(hire.name, '');
  assert.equal(hire.duties, '跟进订单\n核对单据');
  assert.match(hire.requestId, /^[0-9a-f-]{36}$/);

  // Escape closes it and gives the focus back to "+".
  await openForm();
  await page.keyboard.press('Escape');
  await page.waitForSelector('.rokbot-ux-hire', { state: 'detached' });
  assert.equal(await page.evaluate(() => document.activeElement?.id), 'plus');

  // The Host says it is done: the card goes.
  await page.evaluate(() => { window.learning = { 'learner-1': { state: 'done', startedAt: 1 } }; return window.ux.refresh(); });
  await page.waitForTimeout(150);
  assert.equal(await card(), null);
  assert.deepEqual(await tags(), [['', null], ['', false]]);

  // A Bot without a position (the office's dialog left it empty) is asked for one.
  await page.evaluate(() => {
    document.querySelector('[data-agent-id="learner-1"]').removeAttribute('aria-current');
    document.querySelector('[data-agent-id="worker-1"]').setAttribute('aria-current', 'page');
    return window.ux.refresh();
  });
  await page.waitForTimeout(150);
  const asked = await card();
  assert.equal(asked.phase, 'ask');
  assert.match(asked.text, /^告诉它做什么岗位/);

  // The interface taken away: the office's own tag is back.
  await page.evaluate(() => window.ux.destroy());
  assert.deepEqual(await tags(), [['', null], ['', true]]);
});
