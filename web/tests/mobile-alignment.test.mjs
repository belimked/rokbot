import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import path from 'node:path';
import test from 'node:test';
import { fileURLToPath } from 'node:url';
import vm from 'node:vm';
import {
  buildSettingsHubSections,
  clampImageViewerZoom,
  classifySwipeGesture,
  computeDoubleTapScale,
  extractAccountDisplay,
  formatPhoneModelDetail,
  formatPhoneProactiveDetail,
  formatPhoneTasksDetail,
  formatPhoneUsageDetail,
  nextSettingsViewAfterBack,
  normalizeUnreadDividerText,
  resolveBotSubpageBackAction,
  resolveMobileBackTarget,
  shouldDismissBottomSheet,
} from '../client/layout.js';

const REPO = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../..');

test('compat.js polyfills RokAvatarCanvas 1.2.3 controller handles for Map (Elt.setMarkGaze) and useRef (Ilt)', async () => {
  const compatSource = await readFile(path.join(REPO, 'web/client/compat.js'), 'utf8');
  const sandbox = {
    navigator: { userAgent: 'Chrome/120.0', language: 'en-US' },
    document: {
      readyState: 'complete',
      getElementById: () => null,
      addEventListener() {},
    },
    addEventListener() {},
    setTimeout() { return 1; },
    clearTimeout() {},
    setInterval() { return 2; },
  };
  sandbox.window = sandbox;
  sandbox.globalThis = sandbox;
  vm.runInNewContext(compatSource, sandbox);

  // Run inside the sandbox so we verify the polyfill against the sandbox's Object.prototype & Map.
  const result = vm.runInNewContext(`(() => {
    const calls = [];
    const engines = new Map();
    const mapHandle = {
      poke(kind) { calls.push(['poke', kind]); },
      setGaze(vec) { calls.push(['setGaze', vec]); },
    };
    engines.set('bot-1', mapHandle);
    engines.get('bot-1').gaze([0.25, -0.5]);
    engines.get('bot-1').setExpression('sleepy');

    const ref = {
      current: {
        poke(kind) { calls.push(['refPoke', kind]); },
        setGaze(vec) { calls.push(['refSetGaze', vec]); },
      },
    };
    ref.current.gaze([0, 0]);
    ref.current.setExpression('sleepy');

    const plain = { a: 1 };
    const plainGazeBefore = plain.gaze;
    const plainExprBefore = plain.setExpression;
    const keysBefore = Object.keys(plain);
    const jsonBefore = JSON.stringify(plain);
    plain.gaze = 'custom';
    const plainGazeAfter = plain.gaze;

    return { calls, plainGazeBefore, plainExprBefore, keysBefore, jsonBefore, plainGazeAfter };
  })()`, sandbox);

  assert.deepEqual(JSON.parse(JSON.stringify(result.calls)), [
    ['setGaze', [0.25, -0.5]],
    ['refSetGaze', [0, 0]],
  ]);
  assert.equal(result.plainGazeBefore, undefined);
  assert.equal(result.plainExprBefore, undefined);
  assert.deepEqual(JSON.parse(JSON.stringify(result.keysBefore)), ['a']);
  assert.equal(result.jsonBefore, '{"a":1}');
  assert.equal(result.plainGazeAfter, 'custom');
});

test('normalizeUnreadDividerText upgrades 1.2.3 single-character labels cleanly', () => {
  assert.equal(normalizeUnreadDividerText('新'), '新消息');
  assert.equal(normalizeUnreadDividerText(' 新 '), '新消息');
  assert.equal(normalizeUnreadDividerText('New'), 'NEW');
  assert.equal(normalizeUnreadDividerText('new'), 'NEW');
  assert.equal(normalizeUnreadDividerText('3 条新消息'), '3 条新消息');
  assert.equal(normalizeUnreadDividerText('新消息'), '新消息');
});

test('resolveBotSubpageBackAction returns to Bot Details Hub (never closes pane)', () => {
  assert.deepEqual(resolveBotSubpageBackAction({ infoMode: 'routines', infoReturn: null }), {
    nextMode: 'profile',
    nextReturn: null,
    shouldClickPaneBack: false,
    doublePaneBack: false,
    shouldRefreshProfile: true,
  });
  assert.deepEqual(resolveBotSubpageBackAction({ infoMode: 'computer', infoReturn: null }), {
    nextMode: 'profile',
    nextReturn: null,
    shouldClickPaneBack: false,
    doublePaneBack: false,
    shouldRefreshProfile: true,
  });
  assert.deepEqual(resolveBotSubpageBackAction({ infoMode: 'library', infoReturn: null }), {
    nextMode: 'profile',
    nextReturn: null,
    shouldClickPaneBack: true,
    doublePaneBack: true,
    shouldRefreshProfile: true,
  });
  assert.deepEqual(resolveBotSubpageBackAction({ infoMode: 'instructions', infoReturn: null }), {
    nextMode: 'profile',
    nextReturn: null,
    shouldClickPaneBack: true,
    doublePaneBack: false,
    shouldRefreshProfile: true,
  });
  assert.deepEqual(resolveBotSubpageBackAction({ infoMode: 'edit', infoReturn: 'routines' }), {
    nextMode: 'routines',
    nextReturn: null,
    shouldClickPaneBack: true,
    doublePaneBack: false,
    shouldRefreshProfile: false,
  });
  assert.deepEqual(resolveBotSubpageBackAction({ infoMode: 'proactive', infoReturn: null }), {
    nextMode: 'profile',
    nextReturn: null,
    shouldClickPaneBack: false,
    doublePaneBack: false,
    shouldRefreshProfile: true,
  });
});

test('classifySwipeGesture isolates left-edge swipe-back from message swipe-to-reply and peek', () => {
  assert.equal(classifySwipeGesture({ startX: 12, dx: 20, dy: 2, hasAnchor: true }), 'edge-back');
  assert.equal(classifySwipeGesture({ startX: 24, dx: 28, dy: 4, hasAnchor: false }), 'edge-back');
  assert.equal(classifySwipeGesture({ startX: 80, dx: 24, dy: 3, hasAnchor: true }), 'reply');
  assert.equal(classifySwipeGesture({ startX: 80, dx: 24, dy: 3, hasAnchor: false }), 'cancel');
  assert.equal(classifySwipeGesture({ startX: 80, dx: -20, dy: 2, hasAnchor: true }), 'peek');
  assert.equal(classifySwipeGesture({ startX: 10, dx: 6, dy: 2, hasAnchor: true }), 'pending');
  assert.equal(classifySwipeGesture({ startX: 10, dx: 20, dy: 24, hasAnchor: true }), 'cancel');
  assert.equal(classifySwipeGesture({ startX: 10, dx: 30, dy: 2, hasAnchor: true, canConsume: true }), 'cancel');
});

test('shouldDismissBottomSheet and Image Viewer zoom helpers obey Android thresholds', () => {
  assert.equal(shouldDismissBottomSheet({ dy: 73, velocityY: 0.1 }), true);
  assert.equal(shouldDismissBottomSheet({ dy: 30, velocityY: 0.55 }), true);
  assert.equal(shouldDismissBottomSheet({ dy: 40, velocityY: 0.2 }), false);
  assert.equal(shouldDismissBottomSheet({ dy: -20, velocityY: 1 }), false);

  assert.equal(clampImageViewerZoom(0.4), 1);
  assert.equal(clampImageViewerZoom(2.2), 2.2);
  assert.equal(clampImageViewerZoom(6.5), 4);
  assert.equal(clampImageViewerZoom(Number.NaN), 1);

  assert.equal(computeDoubleTapScale(1), 2.5);
  assert.equal(computeDoubleTapScale(2.5), 1);
  assert.equal(computeDoubleTapScale(1.1), 2.5);
});

test('nextSettingsViewAfterBack and resolveMobileBackTarget enforce hierarchical back stack order', () => {
  assert.equal(nextSettingsViewAfterBack('subpage'), 'hub');
  assert.equal(nextSettingsViewAfterBack('hub'), 'close');

  const base = {
    chooserOpen: false,
    groupCreateOpen: false,
    overlayOpen: false,
    imageViewerOpen: false,
    computerStageOpen: false,
    settingsOpen: false,
    settingsView: 'hub',
    detailsOpen: false,
    detailsMode: 'profile',
    searchOrPluginsOpen: false,
    isPhone: true,
    screen: 'chat',
  };
  assert.equal(resolveMobileBackTarget({ ...base, chooserOpen: true, overlayOpen: true }), 'chooser');
  assert.equal(resolveMobileBackTarget({ ...base, groupCreateOpen: true, overlayOpen: true }), 'groupCreate');
  assert.equal(resolveMobileBackTarget({ ...base, overlayOpen: true, imageViewerOpen: true }), 'overlay');
  assert.equal(resolveMobileBackTarget({ ...base, imageViewerOpen: true, computerStageOpen: true }), 'imageViewer');
  assert.equal(resolveMobileBackTarget({ ...base, computerStageOpen: true, settingsOpen: true }), 'computerStage');
  assert.equal(resolveMobileBackTarget({ ...base, settingsOpen: true, settingsView: 'subpage', detailsOpen: true }), 'settingsSubpage');
  assert.equal(resolveMobileBackTarget({ ...base, settingsOpen: true, settingsView: 'hub', detailsOpen: true }), 'settingsHub');
  assert.equal(resolveMobileBackTarget({ ...base, detailsOpen: true, detailsMode: 'routines', searchOrPluginsOpen: true }), 'detailsSubpage');
  assert.equal(resolveMobileBackTarget({ ...base, detailsOpen: true, detailsMode: 'profile', searchOrPluginsOpen: true }), 'detailsHub');
  assert.equal(resolveMobileBackTarget({ ...base, searchOrPluginsOpen: true }), 'searchOrPlugins');
  assert.equal(resolveMobileBackTarget(base), 'chat');
  assert.equal(resolveMobileBackTarget({ ...base, screen: 'list' }), null);
});

test('buildSettingsHubSections produces Android InsetGroup hierarchy with Sign Out preserved', () => {
  const en = buildSettingsHubSections({
    zh: false,
    navKeys: ['general', 'input-suggestions', 'virtual:model', 'virtual:usage', 'virtual:notifications', 'updates'],
    accountName: 'Alice',
    themeLabel: 'Light',
    languageLabel: 'English',
  });
  assert.deepEqual(en.map(g => g.id), [
    'account-group',
    'connect-apps-group',
    'rokbot-group',
    'bot-group',
    'prefs-group',
    'sign-out-group',
  ]);
  assert.equal(en[0].rows[0].title, 'Alice');
  assert.equal(en[0].rows[0].subtitle, 'RokBot Host');
  assert.equal(en[0].rows[1].title, 'Usage');
  assert.equal(en[1].rows[0].title, 'Connect apps');
  assert.ok(en[2].rows.some(r => r.id === 'avatar-style' && r.title === 'Bot Icon Style'));
  assert.ok(en[2].rows.some(r => r.id === 'input-suggestions' && r.title === 'Input Suggestions'));
  assert.ok(en[2].rows.some(r => r.id === 'about' && r.title === 'About & Disclaimer'));
  assert.ok(en[4].rows.some(r => r.id === 'proactive' && r.title === 'Proactive Interaction'));
  assert.equal(en[5].rows[0].title, 'Sign Out');
  assert.equal(en[5].rows[0].danger, true);

  const zh = buildSettingsHubSections({
    zh: true,
    navKeys: ['general', 'input-suggestions'],
    accountName: '林',
    themeLabel: '深色',
    languageLabel: '简体中文',
  });
  assert.equal(zh[0].rows[0].title, '林');
  assert.ok(zh[2].rows.some(r => r.id === 'about' && r.title === '关于与免责声明'));
  assert.equal(zh[5].rows[0].title, '退出登录');
});

test('extractAccountDisplay strips avatar disc text and prevents duplicated initials', () => {
  const avatarNode = { removed: false, remove() { this.removed = true; } };
  const clonedBtn = {
    textContent: '演示用户',
    querySelectorAll(sel) {
      assert.match(sel, /sand-kit-base-avatar/);
      return [avatarNode];
    },
  };
  const accountBtn = {
    textContent: '演演示用户',
    querySelector(sel) {
      return sel === '.sand-kit-base-avatar' ? { textContent: '演' } : null;
    },
    cloneNode(deep) {
      assert.equal(deep, true);
      return clonedBtn;
    },
  };
  assert.deepEqual(extractAccountDisplay(accountBtn), { name: '演示用户', initial: '演' });
  assert.equal(avatarNode.removed, true);
  assert.deepEqual(extractAccountDisplay(null), { name: '', initial: 'R' });
});

test('layout.js excludes .sand-agents-sidebar__search from + Chooser interception', async () => {
  const layoutSrc = await readFile(path.join(REPO, 'web/client/layout.js'), 'utf8');
  assert.match(layoutSrc, /isHeaderNewBotButton[\s\S]*?\.sand-agents-sidebar__search/);
});

test('layout.js and web-shell.js enforce Android Bot details, viewport tracking, zero emoji and zero legacy brand strings', async () => {
  const [layoutSrc, webShellSrc, compatSrc] = await Promise.all([
    readFile(path.join(REPO, 'web/client/layout.js'), 'utf8'),
    readFile(path.join(REPO, 'web/client/web-shell.js'), 'utf8'),
    readFile(path.join(REPO, 'web/client/compat.js'), 'utf8'),
  ]);

  assert.match(layoutSrc, /rokbot-settings-footer__link[\s\S]*?https:\/\/github\.com\/hongfaqiu\/rokbot/);
  assert.doesNotMatch(layoutSrc, /rokbot-bot-profile__share/, 'Share button removed from Bot Details topbar');
  const card1End = layoutSrc.indexOf('data-profile-action="computer"');
  const instrIdx = layoutSrc.indexOf('data-profile-action="instructions"');
  const notifyIdx = layoutSrc.indexOf('data-profile-toggle="notify"');
  assert.ok(card1End > 0 && instrIdx > card1End && notifyIdx > instrIdx, 'Instructions card sits between Card 1 and Notifications');

  assert.match(webShellSrc, /--rokbot-viewport-height/);
  assert.match(webShellSrc, /--rokbot-viewport-offset-top/);
  assert.match(webShellSrc, /mobileBack\(\)/);

  const emojiRe = /[\u{1F300}-\u{1FAFF}\u{2600}-\u{27BF}]/u;
  const legacyWord = ['g', 'r', 'o', 'k'].join('');
  const legacyRe = new RegExp(`${legacyWord}\\s*bot`, 'i');
  for (const [name, src] of [['layout.js', layoutSrc], ['web-shell.js', webShellSrc], ['compat.js', compatSrc]]) {
    assert.doesNotMatch(src, emojiRe, `${name} must contain zero emoji`);
    if (name !== 'compat.js') {
      assert.doesNotMatch(src.replace(new RegExp(`sand-${legacyWord}-bot-mark`, 'g'), ''), legacyRe, `${name} must contain zero legacy brand strings`);
    }
  }
});

test('phone Bot Details formatting helpers mirror Android BotProfileCardBridge', () => {
  const cfg = {
    ok: true,
    config: {
      profiles: [{ id: 'p1', name: '主力编程', model: 'sonnet' }],
      defaultRoute: { profileId: 'p1', effort: 'high' },
      botRoutes: { 'bot-1': { profileId: 'p1', effort: 'medium' } },
    },
  };
  assert.equal(formatPhoneModelDetail(cfg, 'bot-1', true), '主力编程 · 中');
  assert.equal(formatPhoneModelDetail(cfg, 'bot-2', true), '跟随默认模型（主力编程 · 高）');
  assert.equal(formatPhoneModelDetail({ ok: false, status: 403 }, 'bot-1', true), '需管理员权限查看');

  assert.equal(formatPhoneUsageDetail({ ok: true, totals: { total: 12345, requests: 6 } }, true), '今日 12k tokens · 6 次请求');
  assert.equal(formatPhoneUsageDetail({ ok: true, periods: [{ id: 'today', total: 450, requests: 1 }] }, false), 'Today 450 tokens · 1 request');

  assert.equal(formatPhoneTasksDetail({ workers: [{ status: 'running' }], tasks: [{ status: 'in_progress', title: 'Build' }] }, true), '执行中 · 1 个后台任务 · 1 项待办');
  assert.equal(formatPhoneTasksDetail({ isRunning: true, tasks: [], workers: [] }, true), '任务进行中');
  assert.equal(formatPhoneTasksDetail({ isRunning: false, tasks: [], workers: [] }, true), '暂无进行中的任务');

  assert.equal(formatPhoneProactiveDetail({ defaults: { enabled: true, mode: 'full' }, bots: {} }, { persona: { labelZh: '执行助理' } }, 'bot-1', true), '已开启 · 完整互动 · 执行助理');
  assert.equal(formatPhoneProactiveDetail({ defaults: { enabled: false, mode: 'full' }, bots: {} }, null, 'bot-1', true), '已关闭');
});

test('android.css and workspace.css enforce non-clipping Bot Details cards, full hero avatar sizing, and non-overlapping chat header', async () => {
  const [androidCss, workspaceCss] = await Promise.all([
    readFile(path.join(REPO, 'web/client/android.css'), 'utf8'),
    readFile(path.join(REPO, 'mac/clients/desktop/workspace.css'), 'utf8'),
  ]);
  assert.match(androidCss, /\.rokbot-bot-profile__card\s*\{[^}]*flex:\s*none;/);
  assert.match(androidCss, /\.rokbot-bot-profile__hub\s*>\s*\*,\s*[\r\n\s]*html\.rokbot-phone \.rokbot-bot-profile__proactive-view\s*>\s*\*\s*\{[^}]*flex:\s*none;/);
  assert.match(androidCss, /\.rokbot-bot-profile__avatar\s*>\s*\*,[\s\S]*?\.sand-agent-avatar[\s\S]*?width:\s*100% !important;/);
  assert.match(androidCss, /\.sand-prompt-shell:not\(#\\#\):not\(#\\#\):not\(#\\#\):not\(#\\#\)\s*\{[^}]*border:\s*0 !important;[^}]*outline:\s*0 !important;/);
  assert.match(androidCss, /html\.rokbot-phone\[data-theme\*="light"\]\s*\{[^}]*--rokbot-paper:\s*#FFFFFF;[^}]*--rokbot-label:\s*#111111;[^}]*--rokbot-label-time:\s*#B5B5BA;/);
  assert.match(androidCss, /\.sand-pinned-grid[\s\S]*?width:\s*88px !important;[\s\S]*?height:\s*88px !important;/);
  assert.match(androidCss, /\.sand-agent-item__avatar[\s\S]*?width:\s*50px !important;[\s\S]*?height:\s*50px !important;/);
  assert.match(workspaceCss, /html\.rokbot-phone \.sand-chat-header__identity-row:has\(> \.rokbot-task-capsule:not\(\[hidden\]\)\) > :not\(\.rokbot-task-capsule\)\s*\{[^}]*max-width:\s*calc\(100% - 110px\) !important;/);
  assert.match(workspaceCss, /html\.rokbot-phone \.sand-chat-header__identity\s*\{[^}]*flex:\s*0 1 auto !important;/);
});
