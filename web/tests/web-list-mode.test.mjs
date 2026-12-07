// Phone layout of the chat list header: the list order toggle (sort by last message, added by the
// desktop recipes) stays in the header beside New Bot as a round header button with a copper bell,
// and the bottom controls (Connect apps, Search) stay above the list.
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import test from 'node:test';

const css = await readFile(new URL('../client/android.css', import.meta.url), 'utf8');
const rule = selector => {
  const at = css.indexOf(`${selector} {`);
  assert.ok(at >= 0, `missing rule: ${selector}`);
  return css.slice(at, css.indexOf('}', at));
};
const X4 = ':not(#\\#):not(#\\#):not(#\\#):not(#\\#)';
const TOGGLE = 'html.rokbot-phone button.rokbot-list-mode-toggle';
const icon = name => decodeURIComponent(new RegExp(`--rokbot-${name}: url\\("data:image/svg\\+xml,([^"]+)"\\);`).exec(css)?.[1] ?? '');

test('phones: the toggle stays in the top-right header beside New Bot, the bottom row is as before', () => {
  // No phone rule takes the toggle out of the header (sand-agents-sidebar__new-actions), where the
  // official round header button style applies to it as to New Bot.
  for (const at of css.matchAll(/html\.rokbot-phone[^{}]*rokbot-list-mode-toggle[^{}]*\{([^}]*)\}/g)) {
    assert.doesNotMatch(at[1], /position|left:|right:|top:|bottom:/, at[0]);
  }
  assert.match(css, /html\.rokbot-phone :is\(\.rokbot-nav-back, \.sand-agents-sidebar__new-actions \.sand-kit-icon-button:not\(\.sand-agents-sidebar__search\)/);
  assert.doesNotMatch(css, /rokbot-list-mode-toggle ~/);
  assert.match(rule(`html.rokbot-phone button.sand-agents-sidebar__search${X4}`), /left: 72px !important/);
});

test('phones: the pressed toggle keeps the official selected tint', () => {
  const pressed = rule(`${TOGGLE}[aria-pressed="true"]${X4}`);
  assert.match(pressed, /--sand-bg-accent-secondary/);
  assert.match(pressed, /color: var\(--sand-text-accent-primary\) !important/);
});

test('phones: the list order toggle keeps the desktop bell SVG and selected tint', () => {
  assert.doesNotMatch(css, /rokbot-list-mode-toggle\s+\[data-rokbot-icon\]\s*>\s*svg\s*\{[^}]*display:\s*none/, 'never hides the desktop bell SVG');
  assert.doesNotMatch(css, /--rokbot-copper-bell-icon/, 'no copper bell override');
  assert.doesNotMatch(css, /--rokbot-copper-bell-on-icon/, 'no copper bell on override');
  const iconBox = rule(`${TOGGLE} [data-rokbot-icon]`);
  assert.match(iconBox, /display:\s*inline-flex !important/);
  assert.match(iconBox, /align-items:\s*center !important/);
  assert.match(iconBox, /justify-content:\s*center !important/);
});

test('phones: the bottom controls stay above the official list rows (z-index 10)', () => {
  for (const selector of [
    `html.rokbot-phone button.sand-agents-sidebar__search${X4}`,
    `html.rokbot-phone .sand-agents-sidebar__footer button:not([aria-haspopup="menu"])${X4}`,
  ]) {
    const z = Number(/z-index: (\d+) !important/.exec(rule(selector))?.[1]);
    assert.ok(z > 10, `${selector}: z-index ${z}`);
  }
});
