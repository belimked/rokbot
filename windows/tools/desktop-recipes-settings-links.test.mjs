import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import test from 'node:test';
import vm from 'node:vm';
import { gunzipSync } from 'node:zlib';
import { targetMeta } from './desktop-recipes/spec.mjs';

const addedBytes = recipe => Buffer.concat(
  recipe.ops.filter(op => op[0] === 'add').map(op => Buffer.from(op[1], 'base64')),
);

test('settings-links.js resolves canonical anchors, legacy aliases, previews, and pending open targets', async () => {
  const source = await readFile(new URL('./desktop-recipes/extensions/settings-links.js', import.meta.url), 'utf8');
  const events = [];
  const sandbox = {
    grokText: (zh, en) => `${zh}|${en}`,
    Event: class FakeEvent { constructor(type) { this.type = type; } },
    CustomEvent: class FakeCustomEvent { constructor(type, init) { this.type = type; this.detail = init?.detail; } },
  };
  sandbox.window = {
    CustomEvent: sandbox.CustomEvent,
    dispatchEvent: ev => events.push(ev),
  };
  sandbox.globalThis = sandbox;
  vm.runInNewContext(source, sandbox);

  const translate = ({ id, values }) => (id === 'X4z0C9' ? `Settings · ${values.section}` : 'Open');

  // Canonical RokBot custom & remapped anchors
  for (const [id, expectedTab, expectedSection, expectedAnchor] of [
    ['usage', 'general', 'usage', 'usage'],
    ['model', 'general', 'model', 'model'],
    ['input-suggestions', 'general', 'input-suggestions', 'input-suggestions'],
    ['proactive-interaction', 'general', 'proactive-interaction', 'proactive-interaction'],
    ['migrate', 'general', 'data', 'migrate'],
    ['avatar-style', 'general', 'general', 'avatar-style'],
    ['list-arrangement', 'general', 'general', 'list-arrangement'],
    ['voice', 'general', 'general', 'voice'],
    ['connection', 'general', 'general', 'account'],
    ['remote-desktop', 'computer', 'computer', 'remote-desktop'],
    ['updates', 'updates', 'updates', 'rokbot-updates'],
    ['about', 'updates', 'about', 'rokbot-about'],
  ]) {
    const preview = sandbox.rokSettingsLinkPreview(id, id, translate);
    assert.equal(preview?.kind, 'setting', id);
    assert.equal(preview?.icon?.name, 'gear', id);

    const open = sandbox.rokPrepareSettingsOpen(id, {});
    assert.equal(open?.tab, expectedTab, `${id} tab`);
    assert.equal(open?.anchor, expectedAnchor, `${id} anchor`);
    assert.equal(sandbox.window.__rokbotPendingSettingsTarget.section, expectedSection, id);
    assert.equal(sandbox.window.__rokbotPendingSettingsTarget.anchor, expectedAnchor, id);
    if (id === 'connection') {
      assert.equal(sandbox.window.__rokbotPendingSettingsTarget.action, 'connection');
    }
  }

  // Legacy upstream aliases never route to dead upstream tabs (`usage`, `update-channel`, `update-computer`)
  for (const [alias, expectedTab, expectedAnchor] of [
    ['usage-and-billing', 'general', 'usage'],
    ['plan', 'general', 'usage'],
    ['update-channel', 'updates', 'rokbot-updates'],
    ['update-computer', 'computer', 'remote-desktop'],
    ['reset-computer', 'computer', 'remote-desktop'],
  ]) {
    const res = sandbox.rokPrepareSettingsOpen(alias, {});
    assert.equal(res?.tab, expectedTab, `${alias} tab`);
    assert.equal(res?.anchor, expectedAnchor, `${alias} anchor`);
  }

  // Official anchors fall through preview (null) and classify clean pending target on open
  assert.equal(sandbox.rokSettingsLinkPreview('theme', 'Theme', translate), null);
  const themeOpen = sandbox.rokPrepareSettingsOpen('theme', {});
  assert.equal(themeOpen?.tab, 'general');
  assert.equal(themeOpen?.anchor, 'theme');
  assert.equal(sandbox.window.__rokbotPendingSettingsTarget.section, 'general');
  const soundOpen = sandbox.rokPrepareSettingsOpen('notification-sound', {});
  assert.equal(soundOpen?.tab, 'general');
  assert.equal(soundOpen?.anchor, 'notification-sound');
  assert.equal(sandbox.window.__rokbotPendingSettingsTarget.section, 'notifications');
  const reviewOpen = sandbox.rokPrepareSettingsOpen('auto-review', {});
  assert.equal(reviewOpen?.tab, 'general');
  assert.equal(reviewOpen?.anchor, 'auto-review');
  assert.equal(sandbox.window.__rokbotPendingSettingsTarget.section, 'data');

  // Descriptor fallback never throws for custom anchors
  const desc = sandbox.rokSettingsLabelDescriptor('avatar-style');
  assert.equal(desc.id, 'rokbot.setting.avatar-style');
  assert.match(desc.message, /Bot 图标样式/);
  assert.ok(events.some(e => e.type === 'rokbot-local:open-settings-target'));
});

for (const target of ['windows', 'mac', 'linux-x64', 'linux-arm64']) {
  test(`committed ${target} recipes wire RokBot settings deep-link anchors and handlers`, async () => {
    const meta = targetMeta(target);
    const recipesDir = new URL(`../../${meta.recipesRelativeDir}/`, import.meta.url);
    const manifest = JSON.parse(await readFile(new URL('manifest.json', recipesDir), 'utf8'));

    const epEntry = manifest.files.find(e => e.path.endsWith(meta.chunks.eagerPlatform));
    const eaEntry = manifest.files.find(e => e.path.endsWith(meta.chunks.eagerApp));
    assert.ok(epEntry && eaEntry);

    const epAdded = addedBytes(JSON.parse(gunzipSync(await readFile(new URL(epEntry.recipe, recipesDir))).toString('utf8'))).toString('utf8');
    const eaAdded = addedBytes(JSON.parse(gunzipSync(await readFile(new URL(eaEntry.recipe, recipesDir))).toString('utf8'))).toString('utf8');

    for (const anchor of ['input-suggestions', 'proactive-interaction', 'migrate', 'avatar-style', 'list-arrangement', 'voice', 'connection', 'remote-desktop']) {
      assert.ok(epAdded.includes(`\`${anchor}\``), `${target} eagerPlatform registers anchor ${anchor}`);
    }
    assert.ok(epAdded.includes('general'), `${target} eagerPlatform includes usage->general remap`);
    assert.ok(eaAdded.includes('rokSettingsLinkPreview'), `${target} eagerApp includes rokSettingsLinkPreview`);
    assert.ok(eaAdded.includes('rokPrepareSettingsOpen'), `${target} eagerApp includes rokPrepareSettingsOpen`);
    assert.ok(eaAdded.includes('rokSettingsLabelDescriptor'), `${target} eagerApp includes rokSettingsLabelDescriptor`);
    // #243: the settings preview must not read `t` before the block own `let t = rhe(...)`.
    assert.ok(eaAdded.includes('rokSettingsLinkPreview(e.id,e.id,r)'), `${target} eagerApp previews settings links with the route id, not the shadowed t`);
    assert.ok(!eaAdded.includes('rokSettingsLinkPreview(e.id,t,r)'), `${target} eagerApp does not pass the shadowed t to the preview`);
  });
}
