import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

import {
  ROKBOT_APP_UI_DIRECTIVE_MARKER,
  ROKBOT_REMOVED_UPSTREAM_ANCHORS,
  ROKBOT_SETTINGS_ANCHOR_IDS,
  ROKBOT_SETTINGS_LEGACY_ALIASES,
  buildRokBotAppUiDirective,
  buildRokBotSettingsLinksClause,
  rewriteRokBotSettingsGuidance,
} from '../runtime/rokbot-settings-catalog.mjs';
import { sanitizeSelfHostedPromptText } from '../runtime/local-state-tools.mjs';
import { installLocalPromptPolicy } from '../runtime/prompt-runtime.mjs';

test('ROKBOT_SETTINGS_ANCHOR_IDS contains all real RokBot settings and excludes removed cloud-only anchors', () => {
  const expected = [
    'general', 'account', 'connection', 'appearance', 'theme', 'accent',
    'avatar-style', 'list-arrangement', 'language', 'timezone', 'voice',
    'input-suggestions', 'spell-check', 'microphone', 'hardware-acceleration',
    'network-debugger', 'notifications', 'notification-sound-enabled',
    'notification-sound', 'proactive-interaction', 'model', 'usage',
    'computer', 'remote-desktop', 'computers', 'local-execution',
    'connected-apps', 'migrate', 'data-sharing', 'import-memory',
    'auto-review', 'auto-review-rules', 'permissions', 'updates',
    'update-status', 'about',
  ];
  for (const id of expected) {
    assert.ok(ROKBOT_SETTINGS_ANCHOR_IDS.includes(id), `missing canonical anchor: ${id}`);
  }
  for (const removed of ROKBOT_REMOVED_UPSTREAM_ANCHORS) {
    assert.ok(!ROKBOT_SETTINGS_ANCHOR_IDS.includes(removed), `removed anchor leaked: ${removed}`);
  }
  assert.equal(ROKBOT_SETTINGS_LEGACY_ALIASES['usage-and-billing'], 'usage');
  assert.equal(ROKBOT_SETTINGS_LEGACY_ALIASES['update-channel'], 'updates');
  assert.equal(ROKBOT_SETTINGS_LEGACY_ALIASES['update-computer'], 'remote-desktop');
  assert.equal(ROKBOT_SETTINGS_LEGACY_ALIASES['rokbot-about'], 'about');
});

test('sanitizeSelfHostedPromptText rewrites verbose and concise upstream SendToUser guidance and app-ui.md', () => {
  const verbose = [
    'The chat renders Grok Bot deep links as pills that open the target. Write [Update Track](grokbot://app/v1/settings?id=update-channel), not "Settings, Updates, Update Track".',
    'A settings row is [label](grokbot://app/v1/settings?id=<anchor>), where <anchor> is one of: account, theme, plan, billing, update-channel, update-computer, reset-computer. Stuck or reset? Link update-computer first, then reset-computer.',
    '## The RokBot app UI',
    'A verified map of RokBot\'s interface (settings tabs, the per-agent info pane, box recovery, deleting an agent) is at /home/box/reference/app-ui.md. Read it before guiding the user around the app or naming a UI path, and use only paths it lists; when unsure, say so.',
  ].join('\n\n');

  const cleaned = sanitizeSelfHostedPromptText(verbose);
  assert.match(cleaned, /grokbot:\/\/app\/v1\/settings\?id=usage/);
  assert.match(cleaned, /grokbot:\/\/app\/v1\/settings\?id=model/);
  assert.match(cleaned, /grokbot:\/\/app\/v1\/settings\?id=input-suggestions/);
  assert.match(cleaned, /proactive-interaction/);
  assert.match(cleaned, /avatar-style/);
  assert.match(cleaned, /remote-desktop/);
  assert.match(cleaned, /Never emit removed cloud-only anchors/);
  assert.ok(cleaned.includes(ROKBOT_APP_UI_DIRECTIVE_MARKER));
  assert.doesNotMatch(cleaned, /grokbot:\/\/app\/v1\/settings\?id=update-channel/);
  assert.doesNotMatch(cleaned, /grokbot:\/\/app\/v1\/settings\?id=update-computer/);
  assert.doesNotMatch(cleaned, /is at \/home\/box\/reference\/app-ui\.md/);

  const concise = [
    'Link app places as pills, e.g. [Update Track](grokbot://app/v1/settings?id=update-channel), never a click-path.',
    'Settings: [label](grokbot://app/v1/settings?id=<anchor>), <anchor> of the owner\'s account: account, plan, billing, update-channel. When stuck, link update-computer before reset-computer.',
  ].join(' ');
  const cleanedConcise = rewriteRokBotSettingsGuidance(concise);
  assert.match(cleanedConcise, /grokbot:\/\/app\/v1\/settings\?id=usage/);
  assert.match(cleanedConcise, /grokbot:\/\/app\/v1\/settings\?id=remote-desktop/);
  assert.doesNotMatch(cleanedConcise, /grokbot:\/\/app\/v1\/settings\?id=update-channel/);
  assert.equal(buildRokBotSettingsLinksClause({ concise: true }).includes('input-suggestions'), true);
});

test('installLocalPromptPolicy injects RokBot app UI directive on parent turns when library is present, and preserves null-library behavior', async t => {
  const dir = await mkdtemp(join(tmpdir(), 'rokbot-settings-prompt-'));
  t.after(() => rm(dir, { recursive: true, force: true }));

  const fakeLibrary = {
    getPromptToolsRecoveryBindings: () => null,
  };
  const prompts = await installLocalPromptPolicy(dir, fakeLibrary, {
    pollMs: 60_000,
    memoryMounts: false,
    taskProgressGuide: false,
  });
  t.after(() => prompts.close());

  const render = prompts.snapshot();
  const parentPrompt = render('parent', 'You are Grok Bot.\n\n## The Grok Bot app UI\nA verified map of Grok Bot\'s interface is at /home/box/reference/app-ui.md.');
  assert.ok(parentPrompt.includes(ROKBOT_APP_UI_DIRECTIVE_MARKER));
  assert.match(parentPrompt, /`usage` \(用量 \/ Usage:/);
  assert.match(parentPrompt, /`input-suggestions` \(输入建议 \/ Input suggestions:/);
  assert.match(parentPrompt, /`proactive-interaction` \(主动互动 \/ Proactive interactions:/);
  assert.doesNotMatch(parentPrompt, /is at \/home\/box\/reference\/app-ui\.md/);

  // Duplicate directive is not appended twice when already rewritten.
  assert.equal(parentPrompt.split(ROKBOT_APP_UI_DIRECTIVE_MARKER).length, 2);

  // Subagents do not receive parent UI directive.
  const subPrompt = render('computerUse', 'You are Grok Bot subagent.');
  assert.ok(!subPrompt.includes(ROKBOT_APP_UI_DIRECTIVE_MARKER));
});
