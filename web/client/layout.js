// Layout for phone-width windows: the parts CSS alone cannot express.

/** Below this width the window is a phone: the Bot list and a conversation are separate screens. */
export const PHONE_QUERY = '(max-width: 599px)';

const BACK_ICON = '<svg width="24" height="24" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" '
  + 'stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M15 5l-7 7 7 7"/></svg>';
const MORE_ICON = '<svg width="20" height="20" viewBox="0 0 24 24" fill="currentColor" aria-hidden="true">'
  + '<circle cx="5" cy="12" r="1.8"/><circle cx="12" cy="12" r="1.8"/><circle cx="19" cy="12" r="1.8"/></svg>';
const CLOCK_ICON = '<svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" '
  + 'stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><circle cx="12" cy="12" r="9"/><path d="M12 7v5l3 2"/></svg>';
const FOLDER_ICON = '<svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" '
  + 'stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">'
  + '<path d="M3 6a2 2 0 0 1 2-2h5l2 2h7a2 2 0 0 1 2 2v10a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2z"/></svg>';
const MONITOR_ICON = '<svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" '
  + 'stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">'
  + '<rect x="3" y="4" width="18" height="12" rx="2"/><path d="M8 20h8M12 16v4"/></svg>';
const CHEVRON_ICON = '<svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" '
  + 'stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M9 6l6 6-6 6"/></svg>';
const REPLY_SWIPE_ICON = '<svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" '
  + 'stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">'
  + '<polyline points="9 14 4 9 9 4"/><path d="M20 20v-7a4 4 0 0 0-4-4H4"/></svg>';
const CLOSE_ICON = '<svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" '
  + 'stroke-linecap="round" aria-hidden="true"><path d="M6 6l12 12M18 6L6 18"/></svg>';
const DOC_ICON = '<svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" '
  + 'stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">'
  + '<path d="M14 3H7a2 2 0 0 0-2 2v14a2 2 0 0 0 2 2h10a2 2 0 0 0 2-2V8z"/><path d="M14 3v5h5"/><path d="M9 13h6M9 17h4"/></svg>';
const BOT_HEAD_ICON = '<svg width="22" height="22" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" '
  + 'stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">'
  + '<rect x="4" y="7" width="16" height="12" rx="4"/><path d="M12 3v4"/><circle cx="9.5" cy="13" r="1.2" fill="currentColor"/>'
  + '<circle cx="14.5" cy="13" r="1.2" fill="currentColor"/></svg>';
const USERS_ICON = '<svg width="22" height="22" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" '
  + 'stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">'
  + '<circle cx="9" cy="8" r="3"/><path d="M3 19a6 6 0 0 1 12 0"/><circle cx="17" cy="9" r="2.5"/><path d="M16 19a5 5 0 0 1 5-4.8"/></svg>';
const GRID_PLUS_ICON = '<svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" '
  + 'stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">'
  + '<rect x="3" y="3" width="7" height="7" rx="1.5"/><rect x="14" y="3" width="7" height="7" rx="1.5"/>'
  + '<rect x="3" y="14" width="7" height="7" rx="1.5"/><path d="M17.5 14v7M14 17.5h7"/></svg>';
const PALETTE_ICON = '<svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" '
  + 'stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">'
  + '<circle cx="12" cy="12" r="9"/><circle cx="9" cy="10" r="1.2" fill="currentColor"/>'
  + '<circle cx="14" cy="9" r="1.2" fill="currentColor"/><circle cx="15.5" cy="13.5" r="1.2" fill="currentColor"/></svg>';
const GLOBE_ICON = '<svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" '
  + 'stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">'
  + '<circle cx="12" cy="12" r="9"/><path d="M3 12h18M12 3a14 14 0 0 1 0 18M12 3a14 14 0 0 0 0 18"/></svg>';
const CPU_ICON = '<svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" '
  + 'stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">'
  + '<rect x="6" y="6" width="12" height="12" rx="2"/><path d="M9 2v4M15 2v4M9 18v4M15 18v4M2 9h4M2 15h4M18 9h4M18 15h4"/></svg>';
const CHART_ICON = '<svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" '
  + 'stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">'
  + '<path d="M4 19h16"/><path d="M7 16v-5M12 16V8M17 16v-8"/></svg>';
const SPARKLES_ICON = '<svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" '
  + 'stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">'
  + '<path d="M12 3l1.8 4.8L18.5 9.5l-4.7 1.8L12 16l-1.8-4.7L5.5 9.5l4.7-1.7z"/></svg>';
const LINK_ICON = '<svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" '
  + 'stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">'
  + '<path d="M10 13a5 5 0 0 0 7.07 0l2.83-2.83a5 5 0 0 0-7.07-7.07L11 4.93"/>'
  + '<path d="M14 11a5 5 0 0 0-7.07 0L4.1 13.83a5 5 0 0 0 7.07 7.07L13 19.07"/></svg>';
const BELL_ICON = '<svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" '
  + 'stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">'
  + '<path d="M18 8a6 6 0 1 0-12 0c0 7-3 9-3 9h18s-3-2-3-9"/><path d="M13.7 21a2 2 0 0 1-3.4 0"/></svg>';
const SLIDERS_ICON = '<svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" '
  + 'stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">'
  + '<path d="M4 6h10M18 6h2M4 12h4M12 12h8M4 18h12M20 18h0"/>'
  + '<circle cx="16" cy="6" r="2"/><circle cx="10" cy="12" r="2"/><circle cx="18" cy="18" r="2"/></svg>';
const INFO_ICON = '<svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" '
  + 'stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">'
  + '<circle cx="12" cy="12" r="9"/><path d="M12 11v5"/><path d="M12 8h.01"/></svg>';
const ROKBOT_LOGO_SVG = '<svg width="56" height="56" viewBox="0 0 64 64" fill="none" aria-hidden="true">'
  + '<defs><linearGradient id="rokbotTileBg" x1="0" y1="0" x2="64" y2="64" gradientUnits="userSpaceOnUse">'
  + '<stop offset="0" stop-color="#F4FBFE"/><stop offset="1" stop-color="#C9EEF7"/></linearGradient>'
  + '<linearGradient id="rokbotHeadBg" x1="16" y1="16" x2="48" y2="48" gradientUnits="userSpaceOnUse">'
  + '<stop offset="0" stop-color="#242936"/><stop offset="1" stop-color="#12141B"/></linearGradient></defs>'
  + '<rect width="64" height="64" rx="19" fill="url(#rokbotTileBg)"/>'
  + '<rect x="13" y="17" width="38" height="30" rx="11" fill="url(#rokbotHeadBg)"/>'
  + '<rect x="22" y="28" width="6" height="10" rx="3" transform="rotate(-8 25 33)" fill="#FFFFFF"/>'
  + '<rect x="36" y="28" width="6" height="10" rx="3" transform="rotate(8 39 33)" fill="#FFFFFF"/>'
  + '<circle cx="48" cy="15" r="3.5" fill="#38BDF8"/></svg>';

const SWIPE_SLOP_PX = 10;
const SWIPE_TRIGGER_PX = 56;
const SWIPE_MAX_PX = 76;
const TS_PEEK_MAX_PX = 82;
const TS_PEEK_FULL_PX = 48;
const TS_PEEK_OPEN_PX = 76;
const TS_PEEK_HOLD_PX = 32;
const EDGE_SWIPE_WIDTH_PX = 24;
const SHEET_DISMISS_THRESHOLD_PX = 72;
const SHEET_DISMISS_VELOCITY = 0.5;
const LONG_PRESS_MS = 450;
const LONG_PRESS_MOVE_PX = 8;
const VIEWER_MIN_ZOOM = 1;
const VIEWER_MAX_ZOOM = 4;
const VIEWER_DOUBLE_TAP_ZOOM = 2.5;
const REPLY_LABEL_RE = /reply|回复|回覆|respond|antworten|répondre|responder|rispondi|ответить|返信|답장/i;
const EXPAND_LABEL_RE = /expand|展开|展開|fullscreen|全屏|全螢幕/i;

/** Normalizes 1.2.3 single-character unread divider labels ("新" -> "新消息", "New" -> "NEW"). */
export function normalizeUnreadDividerText(text) {
  if (typeof text !== 'string') return '';
  const trimmed = text.trim();
  if (trimmed === '新') return '新消息';
  if (trimmed === 'New' || trimmed === 'new') return 'NEW';
  return trimmed;
}

/** Resolves the target mode when backing out of a Bot Details subpage on phone. */
export function resolveBotSubpageBackAction({ infoMode, infoReturn = null }) {
  const prevMode = infoMode || 'profile';
  const returnMode = (prevMode === 'edit' || prevMode === 'instructions') ? infoReturn : null;
  const nextMode = returnMode ?? 'profile';
  return {
    nextMode,
    nextReturn: null,
    shouldClickPaneBack: prevMode === 'edit' || prevMode === 'instructions' || prevMode === 'library',
    doublePaneBack: prevMode === 'library',
    shouldRefreshProfile: !returnMode,
  };
}

/** Classifies a horizontal touch gesture so edge-back never collides with message swipe-reply. */
export function classifySwipeGesture({
  startX,
  dx,
  dy,
  slop = SWIPE_SLOP_PX,
  edgeWidth = EDGE_SWIPE_WIDTH_PX,
  hasAnchor = false,
  canConsume = false,
}) {
  if (!Number.isFinite(dx) || !Number.isFinite(dy)) return 'cancel';
  if (Math.max(Math.abs(dx), Math.abs(dy)) < slop) return 'pending';
  if (Math.abs(dx) <= Math.abs(dy) * 1.2 || canConsume) return 'cancel';
  if (dx > 0) {
    if (Number.isFinite(startX) && startX <= edgeWidth) return 'edge-back';
    return hasAnchor ? 'reply' : 'cancel';
  }
  return 'peek';
}

/** Returns true when a bottom-sheet downward drag should dismiss the sheet. */
export function shouldDismissBottomSheet({ dy, velocityY = 0, threshold = SHEET_DISMISS_THRESHOLD_PX, velocityThreshold = SHEET_DISMISS_VELOCITY }) {
  if (!Number.isFinite(dy) || dy <= 0) return false;
  return dy > threshold || (dy > 24 && Number.isFinite(velocityY) && velocityY >= velocityThreshold);
}

/** Clamps an image viewer zoom factor into [1, 4]. */
export function clampImageViewerZoom(scale, min = VIEWER_MIN_ZOOM, max = VIEWER_MAX_ZOOM) {
  if (!Number.isFinite(scale)) return min;
  return Math.min(max, Math.max(min, scale));
}

/** Toggles between 1x and 2.5x on double-tap inside the image viewer. */
export function computeDoubleTapScale(currentScale, target = VIEWER_DOUBLE_TAP_ZOOM) {
  return Number.isFinite(currentScale) && currentScale > 1.15 ? 1 : target;
}

/** Maps Settings phone view state after a Back trigger. */
export function nextSettingsViewAfterBack(currentView) {
  return currentView === 'subpage' ? 'hub' : 'close';
}

/** Resolves the highest-priority target in the mobile back stack. */
export function resolveMobileBackTarget(state = {}) {
  if (state.chooserOpen) return 'chooser';
  if (state.groupCreateOpen) return 'groupCreate';
  if (state.overlayOpen) return 'overlay';
  if (state.imageViewerOpen) return 'imageViewer';
  if (state.computerStageOpen) return 'computerStage';
  if (state.settingsOpen) return state.settingsView === 'subpage' ? 'settingsSubpage' : 'settingsHub';
  if (state.detailsOpen) return state.detailsMode && state.detailsMode !== 'profile' ? 'detailsSubpage' : 'detailsHub';
  if (state.searchOrPluginsOpen) return 'searchOrPlugins';
  if (state.isPhone && state.screen === 'chat') return 'chat';
  return null;
}

/** Maps available Settings items/anchors into Android's Settings Home InsetGroup sections. */
export function buildSettingsHubSections({
  zh = false,
  navKeys = [],
  generalAnchors = [],
  accountName = '',
  themeLabel = '',
  languageLabel = '',
  hasUsage = true,
  hasModel = true,
  hasSuggestions = true,
  hasUpdates = false,
  hasMigration = false,
  hasComputer = false,
} = {}) {
  const keys = new Set(navKeys);
  const anchors = new Set(generalAnchors);
  const t = (zhText, enText) => (zh ? zhText : enText);
  const hasKey = k => keys.has(k);
  const hasAnchor = a => anchors.has(a);
  const modelKey = keys.has('virtual:model') ? 'virtual:model' : keys.has('model') ? 'model' : 'general';
  const usageKey = keys.has('virtual:usage') ? 'virtual:usage' : keys.has('usage') ? 'usage' : 'general';
  const notifyKey = keys.has('virtual:notifications') ? 'virtual:notifications' : keys.has('notifications') ? 'notifications' : 'general';
  const dataKey = keys.has('virtual:data') ? 'virtual:data' : keys.has('migrate') ? 'migrate' : 'general';

  const accountRows = [
    {
      id: 'account',
      kind: 'account',
      title: accountName || t('本地工作区', 'Local Workspace'),
      subtitle: 'RokBot Host',
      target: { navKey: 'general', anchor: 'account' },
    },
  ];
  if (hasUsage || hasKey('usage') || hasKey('virtual:usage')) {
    accountRows.push({
      id: 'usage-shortcut',
      icon: 'chart',
      title: t('用量', 'Usage'),
      target: { navKey: usageKey, anchor: 'usage' },
    });
  }

  const rokbotRows = [
    { id: 'avatar-style', icon: 'palette', title: t('Bot 图标样式', 'Bot Icon Style'), target: { navKey: 'general', anchor: 'avatar-style' } },
    { id: 'appearance', icon: 'palette', title: t('外观', 'Appearance'), value: themeLabel, target: { navKey: 'general', anchor: 'theme' } },
    { id: 'language', icon: 'globe', title: t('语言', 'Language'), value: languageLabel, target: { navKey: 'general', anchor: 'language' } },
  ];
  if (hasUsage || hasKey('usage') || hasKey('virtual:usage')) {
    rokbotRows.push({ id: 'usage', icon: 'chart', title: t('用量', 'Usage'), target: { navKey: usageKey, anchor: 'usage' } });
  }
  if (hasModel || hasKey('model') || hasKey('virtual:model')) {
    rokbotRows.push({ id: 'model', icon: 'cpu', title: t('模型配置', 'Model Settings'), target: { navKey: modelKey, anchor: 'model' } });
  }
  if (hasSuggestions || hasKey('input-suggestions')) {
    rokbotRows.push({ id: 'input-suggestions', icon: 'sparkles', title: t('输入建议', 'Input Suggestions'), target: { navKey: 'input-suggestions' } });
  }
  if (hasMigration || hasKey('migrate') || hasKey('virtual:data') || hasAnchor('data-sharing')) {
    rokbotRows.push({ id: 'migration', icon: 'sliders', title: t('数据迁移', 'Data Migration'), target: { navKey: dataKey, anchor: 'data-sharing' } });
  }
  rokbotRows.push({ id: 'connection', icon: 'link', title: t('连接与诊断', 'Connection & Diagnostics'), target: { navKey: 'general', anchor: 'connection' } });
  if (hasUpdates || hasKey('updates') || hasKey('about')) {
    rokbotRows.push({ id: 'updates', icon: 'info', title: t('应用更新', 'App Updates'), target: { navKey: hasKey('updates') ? 'updates' : 'about' } });
  }
  rokbotRows.push({
    id: 'about',
    icon: 'info',
    title: t('关于与免责声明', 'About & Disclaimer'),
    target: { navKey: hasKey('about') ? 'about' : hasKey('updates') ? 'updates' : 'about', anchor: 'rokbot-about' },
  });

  const botRows = [
    { id: 'timezone', icon: 'globe', title: t('时区', 'Time zone'), target: { navKey: 'general', anchor: 'timezone' } },
  ];
  if (hasComputer || hasKey('computer') || hasKey('computers')) {
    botRows.push({ id: 'bot-computer', icon: 'monitor', title: t('Bot 电脑', 'Bot computer'), target: { navKey: hasKey('computer') ? 'computer' : 'computers' } });
  }
  botRows.push({ id: 'import-memory', icon: 'doc', title: t('导入记忆', 'Import memory'), target: { navKey: dataKey, anchor: 'import-memory' } });

  const prefRows = [
    { id: 'notifications', icon: 'bell', title: t('通知', 'Notifications'), target: { navKey: notifyKey, anchor: 'notifications' } },
    { id: 'proactive', icon: 'sparkles', title: t('主动互动', 'Proactive Interaction'), target: { navKey: 'proactive-interaction' } },
    { id: 'general-prefs', icon: 'sliders', title: t('通用偏好', 'Preferences'), target: { navKey: 'general', anchor: 'spell-check' } },
  ];

  return [
    { id: 'account-group', label: '', rows: accountRows },
    {
      id: 'connect-apps-group',
      label: '',
      rows: [{
        id: 'connect-apps',
        icon: 'grid-plus',
        title: t('连接应用', 'Connect apps'),
        subtitle: t('搜索插件', 'Search plugins'),
        action: 'connect-apps',
      }],
    },
    { id: 'rokbot-group', label: 'rokbot', rows: rokbotRows },
    { id: 'bot-group', label: 'Bot', rows: botRows },
    { id: 'prefs-group', label: t('偏好设置', 'Preferences'), rows: prefRows },
    {
      id: 'sign-out-group',
      label: '',
      rows: [{
        id: 'sign-out',
        danger: true,
        title: t('退出登录', 'Sign Out'),
        action: 'sign-out',
      }],
    },
  ];
}

/** Maps a right-swipe delta (`dx > 0`) to bounded bubble translation with rubber-band resistance beyond `threshold`. */
export function swipeReplyDisplacement(dx, threshold = SWIPE_TRIGGER_PX, maxDrag = SWIPE_MAX_PX) {
  if (!Number.isFinite(dx) || dx <= 0) return 0;
  if (dx <= threshold) return dx;
  return Math.min(threshold + Math.sqrt(dx - threshold) * 2, maxDrag);
}

/** Maps a left-swipe delta (`dx < 0`) to timestamp peek offset (`0..82px`) and reveal progress (`0..1`). */
export function timestampPeekAmount(dx, maxPeek = TS_PEEK_MAX_PX, fullPx = TS_PEEK_FULL_PX) {
  if (!Number.isFinite(dx) || dx >= 0) return { peekPx: 0, progress: 0 };
  const peekPx = Math.min(-dx, maxPeek);
  return { peekPx, progress: Math.min(1, peekPx / fullPx) };
}

/** Resolves the native Reply button rendered inside `.sand-message-hover-actions` of an action anchor. */
export function findReplyActionButton(anchor) {
  if (!anchor) return null;
  const buttons = [...anchor.querySelectorAll('.sand-message-hover-actions button')];
  if (!buttons.length) return null;
  const labeled = buttons.find(btn => REPLY_LABEL_RE.test(btn.getAttribute('aria-label') || ''));
  if (labeled) return labeled;
  const nonMenu = buttons.filter(btn =>
    !btn.hasAttribute('aria-haspopup') && !EXPAND_LABEL_RE.test(btn.getAttribute('aria-label') || ''),
  );
  return nonMenu.length ? nonMenu[nonMenu.length - 1] : null;
}

const fittedFrames = new WeakMap();
/**
 * Image attachments get a fixed inline size (for example 320 x 180) chosen for desktop
 * message columns. On a phone the column can be narrower, so the frame is scaled down
 * with its aspect ratio kept. A later render that restores the size is fitted again.
 */
export function fitAttachmentFrames(root = document) {
  for (const frame of root.querySelectorAll('.sand-attachment__image-frame[style]')) {
    const currentWidth = frame.style.width, currentHeight = frame.style.height;
    if (!currentWidth.endsWith('px') || !currentHeight.endsWith('px')) continue;
    const last = fittedFrames.get(frame);
    const unchanged = last && currentWidth === last.fittedWidth && currentHeight === last.fittedHeight;
    const width = unchanged ? last.width : Number.parseFloat(currentWidth);
    const height = unchanged ? last.height : Number.parseFloat(currentHeight);
    const available = frame.parentElement?.clientWidth ?? 0;
    if (!(width > 0 && height > 0 && available > 0)) continue;
    const fittedWidth = `${Math.min(width, available)}px`;
    const fittedHeight = `${width > available ? Math.round(height * available / width) : height}px`;
    if (width > available) fittedFrames.set(frame, { width, height, fittedWidth, fittedHeight });
    else fittedFrames.delete(frame);
    if (currentWidth !== fittedWidth) frame.style.width = fittedWidth;
    if (currentHeight !== fittedHeight) frame.style.height = fittedHeight;
  }
}

/** The large Bot computer view stays mounted after it is closed; only its visibility changes. */
export function computerStageOpen(root = document) {
  const stage = root.querySelector('.sand-computer-fullscreen');
  return stage != null && getComputedStyle(stage).visibility !== 'hidden';
}

/** True while the details pane covers the conversation as a full-screen layer (android.css). */
export function paneLayerOpen(root = document) {
  const pane = root.querySelector('.sand-info-pane[data-open="true"]');
  return pane != null && matchMedia('(max-width: 791px)').matches && getComputedStyle(pane).visibility !== 'hidden';
}

/**
 * Which phone screen should show after the selected Bot changed from `previous` to `current`.
 * In the list, a Bot the user just created opens its conversation (`creating`: the user pressed
 * "Create" a moment ago, and the Host may take a while to answer); any other change (deleting
 * the selected Bot, the list loading) keeps the list. In a conversation the screen stays, unless
 * the Bot was deleted (`previousListed` is false), which returns to the list.
 */
export function screenAfterAgentChange({ previous, current, screen, previousListed, currentKnown, userCaused, creating = false }) {
  if (previous === undefined || previous === current) return screen;
  if (screen === 'chat') return previous !== null && !previousListed ? 'list' : 'chat';
  if (current !== null && creating) return 'chat';
  return current !== null && !currentKnown && userCaused ? 'chat' : 'list';
}

/**
 * When a Bot was last active, as the official phone app shows it at the right of each row:
 * the time for today, "Yesterday", the weekday within a week, otherwise the date.
 */
export function activityTime(at, now = Date.now(), locale = 'en') {
  if (!Number.isFinite(at) || at <= 0) return null;
  const date = new Date(at), today = new Date(now);
  const day = value => new Date(value.getFullYear(), value.getMonth(), value.getDate()).getTime();
  const days = Math.round((day(today) - day(date)) / 86_400_000);
  if (days <= 0) return date.toLocaleTimeString(locale, { hour: 'numeric', minute: '2-digit' });
  if (days === 1) {
    const word = new Intl.RelativeTimeFormat(locale, { numeric: 'auto' }).format(-1, 'day');
    return word.charAt(0).toLocaleUpperCase(locale) + word.slice(1);
  }
  if (days < 7) return date.toLocaleDateString(locale, { weekday: 'long' });
  return date.toLocaleDateString(locale, date.getFullYear() === today.getFullYear()
    ? { month: 'short', day: 'numeric' } : { year: 'numeric', month: 'short', day: 'numeric' });
}
// Called by the patched Bot row (patchers/renderer-patches.mjs).
globalThis.rokbotActivityTime = at => activityTime(at, Date.now(), document.documentElement.lang || navigator.language);

/**
 * Formats the unread jump pill like the official phone app ("1个未读" / "1 unread")
 * from the desktop button's `title` ("1 条未读消息" / "1 unread message").
 */
export function formatMoreUnreadsLabel(title, zh = isZhLocale()) {
  const match = typeof title === 'string' ? title.match(/\d[\d,]*/) : null;
  if (!match) return null;
  const count = Number.parseInt(match[0].replaceAll(',', ''), 10);
  if (!Number.isFinite(count) || count <= 0) return null;
  if (/未讀/.test(title)) return `${count}個未讀`;
  const useZh = /未读/.test(title) ? true : /\bunread\b/i.test(title) ? false : zh;
  return useZh ? `${count}个未读` : `${count} unread`;
}

const phone = {
  query: null,
  screen: 'list',
  agent: undefined,
  known: new Set(),
  deleted: null,
  newChat: false,
  interactedAt: -Infinity,
  creatingAt: -Infinity,
  shownAt: -Infinity,
  fieldPointerAt: -Infinity,
  back: null,
  infoOpen: false,
  infoMode: 'profile',
  infoReturn: null,
  infoPaneEl: null,
  libraryDialogSeen: false,
  bypassCapture: false,
  swipeSuppressedUntil: -Infinity,
  longPressSuppressedUntil: -Infinity,
  profileEl: null,
  profileState: new Map(),
  chooserEl: null,
  settingsLayoutEl: null,
  settingsHubEl: null,
  settingsView: 'hub',
  settingsSectionTitle: '',
  pendingSettingsTarget: null,
};

export function isPhone() {
  return Boolean(document.documentElement?.classList?.contains?.('rokbot-phone'));
}

function setScreen(screen) {
  phone.screen = screen;
  const classes = document.documentElement.classList;
  classes.toggle('rokbot-view-chat', screen === 'chat');
  classes.toggle('rokbot-view-list', screen === 'list');
  if (screen === 'chat') phone.shownAt = performance.now();
  else {
    const active = document.activeElement;
    if (active instanceof HTMLElement && active.closest('.sand-chat')) active.blur();
  }
}

/** Shows the conversation screen (a Bot was opened, for example from a notification). */
export function showConversation() {
  setScreen('chat');
}

/** The back gesture in a conversation returns to the Bot list. */
export function phoneBack() {
  if (!isPhone() || phone.screen !== 'chat') return false;
  setScreen('list');
  return true;
}

function currentAgentId() {
  return document.querySelector('.sand-agents-sidebar .sand-agent-item[aria-current="page"]')?.dataset.agentId ?? null;
}

function listedAgents() {
  return new Set([...document.querySelectorAll('.sand-agents-sidebar .sand-agent-item[data-agent-id]')].map(row => row.dataset.agentId));
}

function backButton() {
  if (phone.back) return phone.back;
  const button = document.createElement('button');
  button.type = 'button';
  button.className = 'rokbot-nav-back';
  button.innerHTML = BACK_ICON;
  button.addEventListener('click', () => setScreen('list'));
  return phone.back = button;
}

function isZhLocale() {
  return (document.documentElement.lang || navigator.language || '').toLowerCase().startsWith('zh');
}

function profileStrings() {
  return isZhLocale() ? {
    back: '返回',
    more: '更多操作',
    edit: '编辑',
    statusTitle: '模型与状态',
    model: '模型',
    usage: '用量',
    tasks: '任务进度',
    proactive: '主动互动',
    proactiveTitle: '主动互动',
    globalProactive: '全局主动互动设置',
    routines: '定时任务',
    library: '资料库',
    computer: '电脑',
    instructions: '指令',
    notify: '通知',
    notifyCaption: 'Bot完成任务或等你处理时通知你',
    activeCount: n => `${n}已开启`,
    tasksCount: n => (n > 0 ? `${n} 进行中` : ''),
    idle: '空闲',
    viewTasks: '查看任务进度',
    proactiveMode: '主动模式',
    proactiveStyle: '互动风格',
    proactiveQuiet: '免打扰时段',
    quietInherit: r => (r ? `跟随全局（${r}）` : '跟随全局（已关闭）'),
    quietCustom: '自定义时段',
    quietOff: '不免打扰（全天）',
    modeInherit: '跟随默认',
    modeFull: '完整主动互动',
    modeTaskOnly: '仅任务节点汇报',
    modeOff: '关闭',
    styleAuto: '跟随人设自动适配',
    styleExecutive: '执行助理',
    styleCompanion: '温暖伙伴',
    styleCoach: '督促教练',
    styleResearcher: '情报研究',
    styleConcise: '极简克制',
    save: '保存',
    test: '测试互动',
    saved: '已保存',
  } : {
    back: 'Back',
    more: 'More options',
    edit: 'Edit',
    statusTitle: 'Model & Status',
    model: 'Model',
    usage: 'Usage',
    tasks: 'Task Progress',
    proactive: 'Proactive Interaction',
    proactiveTitle: 'Proactive Interaction',
    globalProactive: 'Global proactive settings',
    routines: 'Routines',
    library: 'Library',
    computer: 'Computer',
    instructions: 'Instructions',
    notify: 'Notifications',
    notifyCaption: 'Notify when this Bot finishes a task or needs your input',
    activeCount: n => `${n} active`,
    tasksCount: n => (n > 0 ? `${n} active` : ''),
    idle: 'Idle',
    viewTasks: 'View task progress',
    proactiveMode: 'Mode',
    proactiveStyle: 'Style',
    proactiveQuiet: 'Quiet hours',
    quietInherit: r => (r ? `Follow global (${r})` : 'Follow global (off)'),
    quietCustom: 'Custom hours',
    quietOff: 'No quiet hours (24/7)',
    modeInherit: 'Inherit default',
    modeFull: 'Full proactive',
    modeTaskOnly: 'Task milestones only',
    modeOff: 'Off',
    styleAuto: 'Auto-adapt',
    styleExecutive: 'Executive Assistant',
    styleCompanion: 'Warm Companion',
    styleCoach: 'Accountability Coach',
    styleResearcher: 'Research Analyst',
    styleConcise: 'Minimal & Quiet',
    save: 'Save',
    test: 'Test check-in',
    saved: 'Saved',
  };
}

function formatCompactCount(n) {
  const value = Number(n);
  if (!Number.isFinite(value) || value <= 0) return '0';
  if (value >= 1e6) return `${(value / 1e6).toFixed(value >= 1e7 ? 0 : 1)}M`;
  if (value >= 1e3) return `${(value / 1e3).toFixed(value >= 1e4 ? 0 : 1)}k`;
  return String(Math.round(value));
}

function formatPhoneEffort(effort, zh) {
  if (!effort || effort === 'default') return '';
  if (!zh) return effort;
  const map = {
    none: '无推理',
    minimal: '极低',
    low: '低',
    medium: '中',
    high: '高',
    xhigh: '极高',
    max: '最大',
  };
  return map[effort] || effort;
}

/** Formats the Model row subtitle for the phone Bot Details hub (matching Android BotProfileCardBridge). */
export function formatPhoneModelDetail(modelRes, agentId, zh = true) {
  if (!modelRes || modelRes.ok === false) {
    if (modelRes?.status === 403 || modelRes?.canConfigureModel === false || modelRes?.adminRequired) {
      return zh ? '需管理员权限查看' : 'Admin permission required';
    }
    return zh ? '暂无法获取模型配置' : 'Model config unavailable';
  }
  const cfg = modelRes.config ?? modelRes;
  if (cfg?.adminRequired === true) {
    return zh ? '需管理员权限查看' : 'Admin permission required';
  }
  const profiles = new Map(
    (Array.isArray(cfg?.profiles) ? cfg.profiles : [])
      .filter(p => p && p.id)
      .map(p => [p.id, p]),
  );
  const summarizeRoute = route => {
    if (!route?.profileId) return '';
    const pf = profiles.get(route.profileId);
    const display = String(pf?.name || pf?.model || route.profileId).trim();
    const effort = formatPhoneEffort(String(route.effort || '').trim(), zh);
    return effort ? `${display} · ${effort}` : display;
  };
  const botRoute = agentId && cfg?.botRoutes && typeof cfg.botRoutes === 'object' ? cfg.botRoutes[agentId] : null;
  const dedicated = summarizeRoute(botRoute);
  if (dedicated) return dedicated;
  const defSummary = summarizeRoute(cfg?.defaultRoute) || (typeof cfg?.model === 'string' ? cfg.model.trim() : '');
  if (defSummary) return zh ? `跟随默认模型（${defSummary}）` : `Follow default (${defSummary})`;
  return zh ? '未配置模型' : 'Model not configured';
}

/** Formats today's Usage row subtitle for the phone Bot Details hub (matching Android BotProfileCardBridge). */
export function formatPhoneUsageDetail(usageRes, zh = true) {
  if (!usageRes || usageRes.ok === false) {
    if (usageRes?.status === 403) return zh ? '需管理员权限查看' : 'Admin permission required';
    return zh ? '今日用量暂不可用' : "Today's usage unavailable";
  }
  const periods = Array.isArray(usageRes.periods) ? usageRes.periods : [];
  const todayPeriod = periods.find(p => p && p.id === 'today');
  const totals = usageRes.totals ?? todayPeriod ?? usageRes;
  const total = Number.isFinite(totals?.total)
    ? Math.max(0, totals.total)
    : Math.max(0, Number(totals?.input || 0)) + Math.max(0, Number(totals?.output || 0));
  const requests = Math.max(0, Math.round(Number(totals?.requests || 0)));
  const tokText = formatCompactCount(total);
  return zh
    ? `今日 ${tokText} tokens · ${requests} 次请求`
    : `Today ${tokText} tokens · ${requests} ${requests === 1 ? 'request' : 'requests'}`;
}

/** Formats the Task Progress row subtitle for the phone Bot Details hub (matching Android BotProfileCardBridge). */
export function formatPhoneTasksDetail(snap, zh = true) {
  if (!snap || typeof snap !== 'object') {
    return zh ? '查看任务进度与后台状态' : 'View task progress & background status';
  }
  const workers = Array.isArray(snap.workers) ? snap.workers : [];
  let runningWorkers = workers.filter(w => w && w.status === 'running').length;
  if (runningWorkers === 0 && workers.length > 0) runningWorkers = workers.length;
  const currentTasks = countCurrentTasksSnapshot(snap);
  const open = Number.isFinite(snap.activeProgress?.open) ? Math.max(0, snap.activeProgress.open) : currentTasks;
  const blocked = Number.isFinite(snap.activeProgress?.blocked)
    ? Math.max(0, snap.activeProgress.blocked)
    : (Array.isArray(snap.tasks) ? snap.tasks.filter(t => t && (t.status === 'for_review' || t.status === 'blocked')).length : 0);
  if (runningWorkers > 0 && open > 0) {
    return zh ? `执行中 · ${runningWorkers} 个后台任务 · ${open} 项待办` : `Running · ${runningWorkers} workers · ${open} open`;
  }
  if (runningWorkers > 0) {
    return zh ? `执行中 · ${runningWorkers} 个后台任务` : `Running · ${runningWorkers} workers`;
  }
  if (snap.isRunning === true) return zh ? '任务进行中' : 'Task in progress';
  if (blocked > 0) return zh ? `${open} 项待办 · ${blocked} 项受阻` : `${open} open · ${blocked} blocked`;
  if (open > 0) return zh ? `${open} 项待完成` : `${open} open`;
  return zh ? '暂无进行中的任务' : 'No active tasks';
}

/** Formats the Proactive Interaction row subtitle for the phone Bot Details hub. */
export function formatPhoneProactiveDetail(proactiveAll, proactiveBot, agentId, zh = true) {
  const defaults = proactiveAll?.defaults;
  if (!defaults) return zh ? '管理主动互动与人格策略' : 'Manage proactive interactions';
  const botCfg = (agentId && proactiveAll?.bots?.[agentId]) || proactiveBot || null;
  const rawMode = String(botCfg?.mode || 'inherit').trim();
  const effectiveMode = (!rawMode || rawMode === 'inherit') ? String(defaults.mode || 'full').trim() : rawMode;
  if (defaults.enabled === false || effectiveMode === 'off') return zh ? '已关闭' : 'Off';
  const modeLabel = effectiveMode === 'task_only'
    ? (zh ? '仅任务节点' : 'Task milestones')
    : (zh ? '完整互动' : 'Full proactive');
  const styleMap = zh
    ? { executive: '执行助理', companion: '温暖伙伴', coach: '督促教练', researcher: '情报研究', concise: '极简克制' }
    : { executive: 'Executive', companion: 'Companion', coach: 'Coach', researcher: 'Researcher', concise: 'Minimal' };
  const style = String(botCfg?.styleOverride || '').trim();
  const personaText = (style && style !== 'auto')
    ? (styleMap[style] || style)
    : String((zh ? proactiveBot?.persona?.labelZh : proactiveBot?.persona?.labelEn) || '').trim();
  const prefix = zh ? '已开启' : 'On';
  return personaText ? `${prefix} · ${modeLabel} · ${personaText}` : `${prefix} · ${modeLabel}`;
}

function runBypassed(fn) {
  phone.bypassCapture = true;
  try { return fn(); }
  finally { phone.bypassCapture = false; }
}

function triggerClick(element) {
  if (!element) return;
  if (typeof PointerEvent === 'function') {
    element.dispatchEvent(new PointerEvent('pointerdown', {
      bubbles: true, cancelable: true, pointerId: 1, pointerType: 'touch', isPrimary: true, button: 0, buttons: 1,
    }));
  }
  element.dispatchEvent(new MouseEvent('mousedown', { bubbles: true, cancelable: true, button: 0, buttons: 1, view: window }));
  if (typeof PointerEvent === 'function') {
    element.dispatchEvent(new PointerEvent('pointerup', {
      bubbles: true, cancelable: true, pointerId: 1, pointerType: 'touch', isPrimary: true, button: 0, buttons: 0,
    }));
  }
  element.dispatchEvent(new MouseEvent('mouseup', { bubbles: true, cancelable: true, button: 0, buttons: 0, view: window }));
  element.click();
}

function openBotContextMenu() {
  const currentItem = document.querySelector('.sand-agents-sidebar .sand-agent-item[aria-current="page"]');
  if (!currentItem) return false;
  currentItem.dispatchEvent(new MouseEvent('contextmenu', {
    bubbles: true, cancelable: true, button: 2, buttons: 2, clientX: innerWidth - 28, clientY: 56, view: window,
  }));
  return true;
}

function getAgentProfileEntry(agentId) {
  let entry = phone.profileState.get(agentId);
  if (!entry) {
    let notify = true;
    try {
      const saved = localStorage.getItem(`rokbot.notify.${agentId}`);
      if (saved === 'false') notify = false;
    } catch {}
    entry = {
      notify,
      activeRoutines: null,
      openTasks: null,
      taskSnap: null,
      modelRes: null,
      usageRes: null,
      proactiveAll: null,
      proactiveBot: null,
      loadedFor: '',
      loading: false,
    };
    phone.profileState.set(agentId, entry);
  }
  return entry;
}

function countCurrentTasksSnapshot(snap) {
  if (!snap || typeof snap !== 'object') return 0;
  const tasks = Array.isArray(snap.tasks) ? snap.tasks : [];
  const workers = Array.isArray(snap.workers) ? snap.workers : [];
  const isRunning = snap.isRunning === true;
  const filterFn = globalThis.RokBotTasksProactive?.filterCurrentTasks;
  if (typeof filterFn === 'function') {
    return filterFn(tasks, { isRunning, workers }).length;
  }
  const nowMs = Date.now();
  const hasWorker = workers.some(w => w && w.status === 'running');
  return tasks.filter(t => {
    if (!t || t.status === 'done' || t.status === 'canceled') return false;
    const stamp = Number(t.updatedAtMs || t.createdAtMs || 0);
    if (stamp > 0) {
      const age = nowMs - stamp;
      if (age > 24 * 60 * 60 * 1000) return false;
      if (t.status === 'in_progress' && !isRunning && !hasWorker && age > 6 * 60 * 60 * 1000) return false;
    }
    return true;
  }).length;
}

function ensurePhoneLiveSubscriptions() {
  if (phone.profileLiveSubscribed) return;
  const lb = globalThis.window?.localBot;
  if (!lb) return;
  if (typeof lb.onTaskProgress !== 'function' && typeof lb.onAutomations !== 'function') return;
  phone.profileLiveSubscribed = true;
  lb.onTaskProgress?.(payload => {
    if (!payload?.agentId) return;
    const entry = getAgentProfileEntry(payload.agentId);
    if (payload.snapshot) {
      entry.taskSnap = payload.snapshot;
      entry.openTasks = countCurrentTasksSnapshot(payload.snapshot);
    }
    if (phone.infoOpen && (phone.agent || currentAgentId()) === payload.agentId) renderBotProfile();
  });
  lb.onAutomations?.(payload => {
    if (!payload?.agentId || !Array.isArray(payload.automations)) return;
    const entry = getAgentProfileEntry(payload.agentId);
    entry.activeRoutines = countActiveRoutines(payload.automations);
    if (phone.infoOpen && (phone.agent || currentAgentId()) === payload.agentId) renderBotProfile();
  });
}

function countDomWorkflows(pane) {
  if (!pane) return null;
  const rows = pane.querySelectorAll('[data-automation-row]');
  if (rows.length > 0) return rows.length;
  return null;
}

/** Routines that are switched on; the Host marks a paused one with `isEnabled: false`. */
export function countActiveRoutines(list) {
  return list.filter(item => item && item.isEnabled !== false && item.enabled !== false && item.paused !== true).length;
}

function refreshBotProfileData(agentId) {
  const api = globalThis.__rokbotProfile;
  if (!agentId || !api) return;
  ensurePhoneLiveSubscriptions();
  const entry = getAgentProfileEntry(agentId);
  if (entry.loading || entry.loadedFor === agentId) return;
  entry.loading = true;
  Promise.all([
    api.getAgent?.(agentId).catch(() => null),
    api.getAutomations?.(agentId).catch(() => null),
    api.getModelConfig?.().catch(() => null),
    api.getUsage?.(agentId).catch(() => null),
    globalThis.window?.localBot?.tasksGet?.(agentId).catch(() => null),
    globalThis.window?.localBot?.proactiveSettingsGet?.().catch(() => null),
  ]).then(([agentRes, wfRes, modelRes, usageRes, taskRes, proactiveRes]) => {
    const agentObj = agentRes?.agent ?? agentRes;
    if (typeof agentObj?.notifyOnUpdatesEnabled === 'boolean') {
      entry.notify = agentObj.notifyOnUpdatesEnabled;
    }
    const list = Array.isArray(wfRes?.automations) ? wfRes.automations
      : Array.isArray(wfRes) ? wfRes : null;
    if (list) entry.activeRoutines = countActiveRoutines(list);
    if (modelRes) entry.modelRes = modelRes;
    if (usageRes) entry.usageRes = usageRes;
    if (taskRes?.snapshot) {
      entry.taskSnap = taskRes.snapshot;
      entry.openTasks = countCurrentTasksSnapshot(taskRes.snapshot);
    }
    if (proactiveRes?.settings) entry.proactiveAll = proactiveRes.settings;
    if (Array.isArray(proactiveRes?.bots)) {
      entry.proactiveBot = proactiveRes.bots.find(b => b?.agentId === agentId) ?? null;
    }
    entry.loadedFor = agentId;
    entry.loading = false;
    renderBotProfile();
  }).catch(() => { entry.loading = false; });
}

function closeInfoPane() {
  const pane = document.querySelector('.sand-info-pane[data-open="true"]');
  if (!pane) return;
  runBypassed(() => {
    const backBtns = [...pane.querySelectorAll('.sand-info-pane__back button')];
    for (const btn of backBtns) btn.click();
    setTimeout(() => {
      runBypassed(() => {
        const stillOpen = document.querySelector('.sand-info-pane[data-open="true"]');
        if (!stillOpen) return;
        const closeBtn = [...stillOpen.querySelectorAll('.sand-info-pane__actions button')].pop();
        if (closeBtn) closeBtn.click();
        else document.querySelector('.sand-chat-header__identity')?.click();
      });
    }, backBtns.length > 0 ? 40 : 0);
  });
}

function waitForElement(finder, onFound, timeoutMs = 900) {
  const start = performance.now();
  const step = () => {
    const el = finder();
    if (el) { onFound(el); return; }
    if (performance.now() - start < timeoutMs) requestAnimationFrame(step);
  };
  requestAnimationFrame(step);
}

function syncSubpageClasses() {
  const classes = document.documentElement.classList;
  const pane = isPhone() ? document.querySelector('.sand-info-pane[data-open="true"]') : null;
  // Only the Overview page is split into Routines and Computer; once the pane shows one of its
  // own subpages (Settings, Library) it must not be hidden by these rules.
  const overview = pane != null && !pane.querySelector('.sand-info-pane__back');
  classes.toggle('rokbot-subpage-routines', overview && phone.infoMode === 'routines');
  classes.toggle('rokbot-subpage-computer', overview && phone.infoMode === 'computer');
}

function openPhoneSettingsTarget(target, sectionTitle = '') {
  phone.pendingSettingsTarget = { ...target, title: sectionTitle, at: Date.now() };
  globalThis.__rokbotPendingSettingsTarget = target;
  try {
    const ev = typeof CustomEvent === 'function'
      ? new CustomEvent('rokbot-local:open-settings-target', { detail: target })
      : new Event('rokbot-local:open-settings-target');
    window.dispatchEvent(ev);
  } catch {}
  closeInfoPane();
  setTimeout(() => {
    if (document.querySelector('.sand-settings-layout')) {
      syncSettingsHub();
      return;
    }
    if (typeof globalThis.__rokbotProfile?.openSettings === 'function') {
      globalThis.__rokbotProfile.openSettings();
      return;
    }
    const isMac = /mac/i.test(String(navigator?.platform || ''));
    window.dispatchEvent(new KeyboardEvent('keydown', {
      key: ',',
      code: 'Comma',
      metaKey: isMac,
      ctrlKey: !isMac,
      bubbles: true,
      cancelable: true,
    }));
  }, 70);
}

function openInfoSubpage(mode, { focusName = false } = {}) {
  const pane = document.querySelector('.sand-info-pane[data-open="true"]');
  if (!pane) return;
  if (mode === 'proactive') {
    phone.infoMode = 'proactive';
    phone.infoReturn = null;
    document.documentElement.classList.add('rokbot-bot-profile-open');
    syncSubpageClasses();
    renderBotProfile();
    return;
  }
  phone.infoMode = mode;
  phone.infoReturn = null;
  if (mode === 'library') phone.libraryDialogSeen = false;
  const keepHub = mode === 'library';
  document.documentElement.classList.toggle('rokbot-bot-profile-open', keepHub);
  syncSubpageClasses();
  if (phone.profileEl) phone.profileEl.hidden = !keepHub;

  const returnToOverview = () => {
    runBypassed(() => {
      const backBtn = pane.querySelector('.sand-info-pane__back button');
      if (backBtn) backBtn.click();
    });
  };

  if (mode === 'edit' || mode === 'instructions') {
    runBypassed(() => {
      const settingsRow = pane.querySelector('[data-info-row="settings"]');
      if (settingsRow) settingsRow.click();
    });
    if (focusName) {
      waitForElement(
        () => pane.querySelector('.sand-info-pane__section-content input'),
        input => { input.focus(); input.select?.(); },
      );
    } else if (mode === 'instructions') {
      waitForElement(
        () => pane.querySelector('.sand-info-pane__section-content textarea, .sand-info-pane__section-content [contenteditable="true"], .sand-info-pane__section-content input'),
        field => {
          field.scrollIntoView?.({ block: 'center', behavior: 'smooth' });
          if (field.tagName !== 'INPUT') field.focus?.({ preventScroll: true });
        },
      );
    }
    return;
  }

  if (mode === 'library') {
    const clickLibraryButton = () => {
      waitForElement(
        () => [...pane.querySelectorAll('button, [role="button"]')].find(
          btn => !btn.closest('.rokbot-bot-profile') && /library files|资料库/i.test(btn.textContent || ''),
        ),
        btn => runBypassed(() => btn.click()),
      );
    };
    const settingsRow = pane.querySelector('[data-info-row="settings"]');
    if (settingsRow) {
      runBypassed(() => settingsRow.click());
      clickLibraryButton();
    } else {
      clickLibraryButton();
    }
    return;
  }

  if (mode === 'computer' || mode === 'routines') {
    returnToOverview();
    waitForElement(
      () => !pane.querySelector('.sand-info-pane__back button')
        ? pane.querySelector('.sand-info-pane__section-content .ui-scroll-area__viewport, .sand-info-pane__section-content')
        : null,
      scroller => { scroller.scrollTop = 0; },
    );
  }
}

function ensureBotProfile(inner) {
  if (phone.profileEl && phone.profileEl.parentElement === inner) return phone.profileEl;
  const root = document.createElement('div');
  root.className = 'rokbot-bot-profile';
  root.hidden = true;
  root.innerHTML = `
    <div class="rokbot-bot-profile__hub">
      <div class="rokbot-bot-profile__topbar">
        <button type="button" class="rokbot-bot-profile__icon-btn rokbot-bot-profile__back">${BACK_ICON}</button>
        <div class="rokbot-bot-profile__right">
          <button type="button" class="rokbot-bot-profile__icon-btn rokbot-bot-profile__more">${MORE_ICON}</button>
        </div>
      </div>
      <div class="rokbot-bot-profile__hero">
        <div class="rokbot-bot-profile__avatar"></div>
        <h2 class="rokbot-bot-profile__name"></h2>
        <button type="button" class="rokbot-bot-profile__edit" data-profile-action="edit"></button>
      </div>
      <div class="rokbot-bot-profile__group-label" data-profile-label="statusTitle"></div>
      <div class="rokbot-bot-profile__card" data-profile-card="status">
        <button type="button" class="rokbot-bot-profile__row" data-profile-action="model">
          <span class="rokbot-bot-profile__row-stack">
            <span class="rokbot-bot-profile__row-title" data-profile-label="model"></span>
            <span class="rokbot-bot-profile__row-sub" data-profile-meta="model"></span>
          </span>
          <span class="rokbot-bot-profile__row-right">${CHEVRON_ICON}</span>
        </button>
        <button type="button" class="rokbot-bot-profile__row" data-profile-action="usage">
          <span class="rokbot-bot-profile__row-stack">
            <span class="rokbot-bot-profile__row-title" data-profile-label="usage"></span>
            <span class="rokbot-bot-profile__row-sub" data-profile-meta="usage"></span>
          </span>
          <span class="rokbot-bot-profile__row-right">${CHEVRON_ICON}</span>
        </button>
        <button type="button" class="rokbot-bot-profile__row" data-profile-action="tasks">
          <span class="rokbot-bot-profile__row-stack">
            <span class="rokbot-bot-profile__row-title" data-profile-label="tasks"></span>
            <span class="rokbot-bot-profile__row-sub" data-profile-meta="tasks"></span>
          </span>
          <span class="rokbot-bot-profile__row-right">${CHEVRON_ICON}</span>
        </button>
        <button type="button" class="rokbot-bot-profile__row" data-profile-action="proactive">
          <span class="rokbot-bot-profile__row-stack">
            <span class="rokbot-bot-profile__row-title" data-profile-label="proactive"></span>
            <span class="rokbot-bot-profile__row-sub" data-profile-meta="proactive"></span>
          </span>
          <span class="rokbot-bot-profile__row-right">${CHEVRON_ICON}</span>
        </button>
      </div>
      <div class="rokbot-bot-profile__card">
        <button type="button" class="rokbot-bot-profile__row" data-profile-action="routines">
          <span class="rokbot-bot-profile__row-left">
            <span class="rokbot-bot-profile__row-icon">${CLOCK_ICON}</span>
            <span data-profile-label="routines"></span>
          </span>
          <span class="rokbot-bot-profile__row-right">
            <span data-profile-meta="routines"></span>
            ${CHEVRON_ICON}
          </span>
        </button>
        <button type="button" class="rokbot-bot-profile__row" data-profile-action="library">
          <span class="rokbot-bot-profile__row-left">
            <span class="rokbot-bot-profile__row-icon">${FOLDER_ICON}</span>
            <span data-profile-label="library"></span>
          </span>
          <span class="rokbot-bot-profile__row-right">${CHEVRON_ICON}</span>
        </button>
        <button type="button" class="rokbot-bot-profile__row" data-profile-action="computer">
          <span class="rokbot-bot-profile__row-left">
            <span class="rokbot-bot-profile__row-icon">${MONITOR_ICON}</span>
            <span data-profile-label="computer"></span>
          </span>
          <span class="rokbot-bot-profile__row-right">
            <span data-profile-meta="computer"></span>
            ${CHEVRON_ICON}
          </span>
        </button>
      </div>
      <div class="rokbot-bot-profile__card">
        <button type="button" class="rokbot-bot-profile__row" data-profile-action="instructions">
          <span class="rokbot-bot-profile__row-left">
            <span class="rokbot-bot-profile__row-icon">${DOC_ICON}</span>
            <span data-profile-label="instructions"></span>
          </span>
          <span class="rokbot-bot-profile__row-right">${CHEVRON_ICON}</span>
        </button>
      </div>
      <div class="rokbot-bot-profile__card">
        <div class="rokbot-bot-profile__row" role="group">
          <span class="rokbot-bot-profile__row-left">
            <span data-profile-label="notify"></span>
          </span>
          <button type="button" role="switch" aria-checked="true" class="rokbot-bot-profile__switch" data-profile-toggle="notify">
            <span class="rokbot-bot-profile__switch-thumb"></span>
          </button>
        </div>
      </div>
      <p class="rokbot-bot-profile__caption"></p>
    </div>
    <div class="rokbot-bot-profile__proactive-view" hidden>
      <div class="rokbot-bot-profile__topbar">
        <button type="button" class="rokbot-bot-profile__icon-btn rokbot-bot-profile__proactive-back">${BACK_ICON}</button>
        <h2 class="rokbot-bot-profile__proactive-title" data-profile-label="proactiveTitle"></h2>
      </div>
      <div class="rokbot-bot-profile__card" data-mobile-proactive="card">
        <label class="rokbot-bot-profile__row">
          <span class="rokbot-bot-profile__row-left">
            <span data-profile-label="proactiveMode"></span>
          </span>
          <select class="rokbot-bot-profile__row-select" data-mobile-proactive="mode">
            <option value="inherit"></option>
            <option value="full"></option>
            <option value="task_only"></option>
            <option value="off"></option>
          </select>
        </label>
        <label class="rokbot-bot-profile__row">
          <span class="rokbot-bot-profile__row-left">
            <span data-profile-label="proactiveStyle"></span>
          </span>
          <select class="rokbot-bot-profile__row-select" data-mobile-proactive="style">
            <option value="auto"></option>
            <option value="executive"></option>
            <option value="companion"></option>
            <option value="coach"></option>
            <option value="researcher"></option>
            <option value="concise"></option>
          </select>
        </label>
        <label class="rokbot-bot-profile__row">
          <span class="rokbot-bot-profile__row-left">
            <span data-profile-label="proactiveQuiet"></span>
          </span>
          <select class="rokbot-bot-profile__row-select" data-mobile-proactive="quietMode">
            <option value="inherit"></option>
            <option value="custom"></option>
            <option value="off"></option>
          </select>
        </label>
        <div class="rokbot-bot-profile__quiet-times" data-mobile-proactive="quietTimes" hidden>
          <input type="time" class="rokbot-bot-profile__time-input" data-mobile-proactive="quietStart" value="22:30" />
          <span>–</span>
          <input type="time" class="rokbot-bot-profile__time-input" data-mobile-proactive="quietEnd" value="08:00" />
        </div>
        <div class="rokbot-bot-profile__proactive-actions">
          <button type="button" class="rokbot-bot-profile__pill" data-mobile-proactive="test"></button>
          <button type="button" class="rokbot-bot-profile__pill rokbot-bot-profile__pill--primary" data-mobile-proactive="save"></button>
          <span class="rokbot-bot-profile__proactive-status" data-mobile-proactive="status"></span>
        </div>
      </div>
      <div class="rokbot-bot-profile__card">
        <button type="button" class="rokbot-bot-profile__row" data-profile-action="global-proactive">
          <span class="rokbot-bot-profile__row-left">
            <span class="rokbot-bot-profile__row-icon">${SPARKLES_ICON}</span>
            <span data-profile-label="globalProactive"></span>
          </span>
          <span class="rokbot-bot-profile__row-right">${CHEVRON_ICON}</span>
        </button>
      </div>
    </div>
  `;

  root.querySelector('.rokbot-bot-profile__back').addEventListener('click', closeInfoPane);
  root.querySelector('.rokbot-bot-profile__proactive-back').addEventListener('click', () => popBotSubpageToHub());
  root.querySelector('.rokbot-bot-profile__more').addEventListener('click', () => {
    const controls = [...document.querySelectorAll('.sand-chat-header__controls button:not(.rokbot-chat-more-btn)')];
    if (controls.length >= 2) { triggerClick(controls[1]); return; }
    if (!openBotContextMenu() && controls[0]) triggerClick(controls[0]);
  });
  for (const actionBtn of root.querySelectorAll('[data-profile-action]')) {
    actionBtn.addEventListener('click', () => {
      const action = actionBtn.dataset.profileAction;
      const agentId = phone.agent || currentAgentId();
      const s = profileStrings();
      const title = document.querySelector('.sand-chat-header__title')?.textContent?.trim() || 'Bot';
      if (action === 'model') {
        openPhoneSettingsTarget({ group: 'models', section: 'model', agentId: agentId || '', agentName: title }, s.model);
        return;
      }
      if (action === 'usage') {
        openPhoneSettingsTarget({ group: 'models', section: 'usage', agentId: agentId || '', agentName: title, range: 'today' }, s.usage);
        return;
      }
      if (action === 'global-proactive') {
        openPhoneSettingsTarget({ group: 'notifications', section: 'proactive-interaction' }, s.proactive);
        return;
      }
      if (action === 'tasks') {
        closeInfoPane();
        if (agentId) globalThis.__rokbotTasksProactiveController?.openDrawer?.(agentId);
        return;
      }
      openInfoSubpage(action);
    });
  }
  const mMode = root.querySelector('[data-mobile-proactive="mode"]');
  const mStyle = root.querySelector('[data-mobile-proactive="style"]');
  const mQuietMode = root.querySelector('[data-mobile-proactive="quietMode"]');
  const mQuietTimes = root.querySelector('[data-mobile-proactive="quietTimes"]');
  const mQuietStart = root.querySelector('[data-mobile-proactive="quietStart"]');
  const mQuietEnd = root.querySelector('[data-mobile-proactive="quietEnd"]');
  const mSave = root.querySelector('[data-mobile-proactive="save"]');
  const mTest = root.querySelector('[data-mobile-proactive="test"]');
  const mStatus = root.querySelector('[data-mobile-proactive="status"]');
  for (const el of [mMode, mStyle, mQuietMode, mQuietStart, mQuietEnd]) {
    el?.addEventListener('change', () => { el.dataset.dirty = '1'; });
  }
  mQuietMode?.addEventListener('change', () => {
    if (mQuietTimes) mQuietTimes.hidden = mQuietMode.value !== 'custom';
  });
  mSave?.addEventListener('click', () => {
    const agentId = phone.agent || currentAgentId();
    const putFn = globalThis.window?.localBot?.proactiveSettingsPut;
    if (!agentId || typeof putFn !== 'function' || mSave.disabled) return;
    const entry = getAgentProfileEntry(agentId);
    const current = entry.proactiveAll ?? { defaults: {}, bots: {} };
    const nextBots = { ...(current.bots ?? {}) };
    const defQ = current.defaults?.quietHours ?? { start: '22:30', end: '08:00' };
    const botCfg = {
      ...(nextBots[agentId] ?? {}),
      mode: mMode?.value || 'inherit',
      styleOverride: mStyle?.value || 'auto',
    };
    const qMode = mQuietMode?.value || 'inherit';
    if (qMode === 'inherit') delete botCfg.quietHours;
    else {
      botCfg.quietHours = {
        enabled: qMode !== 'off',
        start: mQuietStart?.value || defQ.start || '22:30',
        end: mQuietEnd?.value || defQ.end || '08:00',
      };
    }
    nextBots[agentId] = botCfg;
    mSave.disabled = true;
    void putFn({ defaults: current.defaults, bots: nextBots }).then(res => {
      if (res?.settings) entry.proactiveAll = res.settings;
      for (const el of [mMode, mStyle, mQuietMode, mQuietStart, mQuietEnd]) if (el) el.dataset.dirty = '';
      if (mStatus) mStatus.textContent = profileStrings().saved;
      renderBotProfile();
    }).catch(err => {
      if (mStatus) mStatus.textContent = String(err?.message || '');
    }).finally(() => { mSave.disabled = false; });
  });
  mTest?.addEventListener('click', () => {
    const agentId = phone.agent || currentAgentId();
    const trigFn = globalThis.window?.localBot?.proactiveTrigger;
    if (!agentId || typeof trigFn !== 'function' || mTest.disabled) return;
    mTest.disabled = true;
    void trigFn(agentId, {}).then(res => {
      if (mStatus) mStatus.textContent = res?.preview || res?.decision || '';
    }).catch(err => {
      if (mStatus) mStatus.textContent = String(err?.message || '');
    }).finally(() => { mTest.disabled = false; });
  });
  const notifySwitch = root.querySelector('[data-profile-toggle="notify"]');
  notifySwitch.addEventListener('click', () => {
    const agentId = phone.agent || currentAgentId();
    if (!agentId) return;
    const entry = getAgentProfileEntry(agentId);
    const prev = entry.notify;
    const next = !prev;
    entry.notify = next;
    notifySwitch.setAttribute('aria-checked', String(next));
    try { localStorage.setItem(`rokbot.notify.${agentId}`, String(next)); } catch {}
    const api = globalThis.__rokbotProfile;
    if (api?.setNotify) {
      api.setNotify(agentId, next).catch(() => {
        entry.notify = prev;
        notifySwitch.setAttribute('aria-checked', String(prev));
        try { localStorage.setItem(`rokbot.notify.${agentId}`, String(prev)); } catch {}
      });
    }
  });

  inner.append(root);
  phone.profileEl = root;
  return root;
}

function setText(el, text) {
  if (el && el.textContent !== text) el.textContent = text;
}

function setAttr(el, name, value) {
  if (el && el.getAttribute(name) !== value) el.setAttribute(name, value);
}

function renderBotProfile() {
  const pane = document.querySelector('.sand-info-pane[data-open="true"]');
  const inner = pane?.querySelector('.sand-info-pane__inner');
  const open = isPhone() && pane != null && inner != null;
  if (!open) {
    if (phone.infoOpen) {
      phone.infoOpen = false;
      phone.infoMode = 'profile';
      phone.infoPaneEl = null;
      phone.libraryDialogSeen = false;
    }
    document.documentElement.classList.remove('rokbot-bot-profile-open', 'rokbot-subpage-routines', 'rokbot-subpage-computer');
    if (phone.profileEl && !phone.profileEl.hidden) phone.profileEl.hidden = true;
    return;
  }
  if (!phone.infoOpen) {
    phone.infoOpen = true;
    phone.infoMode = 'profile';
    phone.infoPaneEl = pane;
    phone.libraryDialogSeen = false;
    const agentId = phone.agent || currentAgentId();
    if (agentId) {
      const entry = getAgentProfileEntry(agentId);
      entry.loadedFor = '';
      refreshBotProfileData(agentId);
    }
  } else if (phone.infoPaneEl !== pane) {
    phone.infoPaneEl = pane;
  }
  if (phone.infoMode === 'library') {
    const libDialog = [...document.querySelectorAll('[role="dialog"]')].find(
      d => /library files|shared files|资料库/i.test(d.textContent || ''),
    );
    if (libDialog) {
      phone.libraryDialogSeen = true;
    } else if (phone.libraryDialogSeen) {
      phone.libraryDialogSeen = false;
      phone.infoMode = 'profile';
      runBypassed(() => pane.querySelector('.sand-info-pane__back button')?.click());
    }
  }
  const root = ensureBotProfile(inner);
  const showHub = phone.infoMode === 'profile'
    || phone.infoMode === 'proactive'
    || (phone.infoMode === 'library' && phone.libraryDialogSeen);
  document.documentElement.classList.toggle('rokbot-bot-profile-open', showHub);
  syncSubpageClasses();
  if (root.hidden === showHub) root.hidden = !showHub;
  if (!showHub) return;

  const hubEl = root.querySelector('.rokbot-bot-profile__hub');
  const proactiveEl = root.querySelector('.rokbot-bot-profile__proactive-view');
  const showProactiveView = phone.infoMode === 'proactive';
  if (hubEl) hubEl.hidden = showProactiveView;
  if (proactiveEl) proactiveEl.hidden = !showProactiveView;

  const s = profileStrings();
  const zh = isZhLocale();
  const title = document.querySelector('.sand-chat-header__title')?.textContent?.trim() || 'Bot';
  setAttr(root.querySelector('.rokbot-bot-profile__back'), 'aria-label', s.back);
  setAttr(root.querySelector('.rokbot-bot-profile__proactive-back'), 'aria-label', s.back);
  setAttr(root.querySelector('.rokbot-bot-profile__more'), 'aria-label', s.more);
  setText(root.querySelector('.rokbot-bot-profile__name'), title);
  setText(root.querySelector('.rokbot-bot-profile__edit'), s.edit);
  setText(root.querySelector('[data-profile-label="statusTitle"]'), s.statusTitle);
  setText(root.querySelector('[data-profile-label="model"]'), s.model);
  setText(root.querySelector('[data-profile-label="usage"]'), s.usage);
  setText(root.querySelector('[data-profile-label="tasks"]'), s.tasks);
  setText(root.querySelector('[data-profile-label="proactive"]'), s.proactive);
  setText(root.querySelector('[data-profile-label="proactiveTitle"]'), s.proactiveTitle);
  setText(root.querySelector('[data-profile-label="globalProactive"]'), s.globalProactive);
  setText(root.querySelector('[data-profile-label="routines"]'), s.routines);
  setText(root.querySelector('[data-profile-label="library"]'), s.library);
  setText(root.querySelector('[data-profile-label="computer"]'), s.computer);
  setText(root.querySelector('[data-profile-label="instructions"]'), s.instructions);
  setText(root.querySelector('[data-profile-label="notify"]'), s.notify);
  setText(root.querySelector('.rokbot-bot-profile__caption'), s.notifyCaption);

  function copyClonedCanvasBitmaps(source, clone) {
    const list = node => [
      ...(node?.tagName?.toLowerCase() === 'canvas' ? [node] : []),
      ...(node?.querySelectorAll?.('canvas') ?? []),
    ];
    const srcList = list(source);
    const dstList = list(clone);
    for (let i = 0; i < Math.min(srcList.length, dstList.length); i += 1) {
      const src = srcList[i];
      const dst = dstList[i];
      if (!src || !dst || !(src.width > 0) || !(src.height > 0)) continue;
      try {
        dst.width = src.width;
        dst.height = src.height;
        dst.getContext?.('2d')?.drawImage?.(src, 0, 0);
      } catch {}
    }
  }

  const avatarSlot = root.querySelector('.rokbot-bot-profile__avatar');
  if (avatarSlot) {
    // Same mark as the header, re-sized for the profile well: stripping the inline size of the
    // official still <img> left a 0x0 picture in the well (a blank square) on both layouts.
    const headerAvatar = document.querySelector('.sand-chat-header__avatar > *, .sand-chat-header__avatar');
    const styleAttr = headerAvatar?.getAttribute?.('data-rokbot-avatar-style') || '';
    const shapeAttr = headerAvatar?.getAttribute?.('data-rokbot-avatar-shape') || '';
    const inlineStyle = headerAvatar?.getAttribute?.('style') || '';
    const key = headerAvatar ? `${styleAttr}|${shapeAttr}|${inlineStyle}|${headerAvatar.outerHTML.slice(0, 120)}|${title}` : '';
    if (avatarSlot.dataset.key !== key) {
      avatarSlot.dataset.key = key;
      const clone = headerAvatar ? headerAvatar.cloneNode(true) : null;
      if (clone) {
        copyClonedCanvasBitmaps(headerAvatar, clone);
        for (const el of clone.querySelectorAll?.('span, div') ?? []) {
          if (el.closest?.('svg')) continue;
          el.style.width = '100%';
          el.style.height = '100%';
          el.style.maxWidth = '100%';
          el.style.maxHeight = '100%';
        }
        const fill = [clone, ...(clone.matches?.('img, svg, canvas, video, picture') ? [clone] : []),
          ...(clone.querySelectorAll?.('img, svg, canvas, video, picture') ?? [])];
        for (const el of fill) {
          el.style.width = '100%';
          el.style.height = '100%';
          el.style.display = 'block';
          if (el.tagName?.toLowerCase() === 'img') el.style.objectFit = 'contain';
        }
      }
      let swapped = false;
      const fallback = () => {
        if (swapped) return;
        swapped = true;
        const initial = document.createElement('span');
        initial.className = 'rokbot-bot-profile__avatar-fallback';
        initial.textContent = String(title || 'Bot').trim().slice(0, 1).toUpperCase() || 'B';
        avatarSlot.replaceChildren(initial);
      };
      if (clone) {
        avatarSlot.replaceChildren(clone);
        const img = clone.matches?.('img') ? clone : clone.querySelector?.('img');
        if (img) {
          if (img.complete && img.naturalWidth === 0 && img.getAttribute('src')) fallback();
          else img.addEventListener('error', fallback, { once: true });
        }
      } else {
        fallback();
      }
    }
  }

  const agentId = phone.agent || currentAgentId();
  const entry = agentId ? getAgentProfileEntry(agentId) : null;
  const domCount = countDomWorkflows(pane);
  const routineCount = entry?.activeRoutines ?? domCount;
  setText(
    root.querySelector('[data-profile-meta="routines"]'),
    typeof routineCount === 'number' ? s.activeCount(routineCount) : '',
  );

  const computerText = pane.querySelector('[class*="computer"] [class*="status"], .sand-computer-card__status')?.textContent?.trim() || s.idle;
  setText(root.querySelector('[data-profile-meta="computer"]'), computerText);

  setAttr(root.querySelector('[data-profile-toggle="notify"]'), 'aria-checked', String(entry ? entry.notify !== false : true));

  setText(
    root.querySelector('[data-profile-meta="model"]'),
    entry?.modelRes ? formatPhoneModelDetail(entry.modelRes, agentId, zh) : (zh ? '加载中…' : 'Loading…'),
  );
  setText(
    root.querySelector('[data-profile-meta="usage"]'),
    entry?.usageRes ? formatPhoneUsageDetail(entry.usageRes, zh) : (zh ? '加载中…' : 'Loading…'),
  );
  setText(
    root.querySelector('[data-profile-meta="tasks"]'),
    formatPhoneTasksDetail(entry?.taskSnap, zh),
  );
  setText(
    root.querySelector('[data-profile-meta="proactive"]'),
    formatPhoneProactiveDetail(entry?.proactiveAll, entry?.proactiveBot, agentId, zh),
  );
  setText(root.querySelector('[data-profile-label="proactiveMode"]'), s.proactiveMode);
  setText(root.querySelector('[data-profile-label="proactiveStyle"]'), s.proactiveStyle);
  setText(root.querySelector('[data-profile-label="proactiveQuiet"]'), s.proactiveQuiet);
  setText(root.querySelector('[data-mobile-proactive="save"]'), s.save);
  setText(root.querySelector('[data-mobile-proactive="test"]'), s.test);
  const botCfg = entry?.proactiveAll?.bots?.[agentId] ?? {};
  const defQ = entry?.proactiveAll?.defaults?.quietHours ?? { enabled: true, start: '22:30', end: '08:00' };
  const defRange = defQ.enabled === false ? '' : `${defQ.start || '22:30'}–${defQ.end || '08:00'}`;
  const fillSelectOpts = (sel, opts) => {
    if (!sel) return;
    for (const [val, lbl] of opts) {
      const opt = sel.querySelector(`option[value="${val}"]`);
      if (opt && opt.textContent !== lbl) opt.textContent = lbl;
    }
  };
  const mMode = root.querySelector('[data-mobile-proactive="mode"]');
  fillSelectOpts(mMode, [['inherit', s.modeInherit], ['full', s.modeFull], ['task_only', s.modeTaskOnly], ['off', s.modeOff]]);
  if (mMode && mMode.dataset.dirty !== '1') mMode.value = botCfg.mode || 'inherit';
  const mStyle = root.querySelector('[data-mobile-proactive="style"]');
  fillSelectOpts(mStyle, [['auto', s.styleAuto], ['executive', s.styleExecutive], ['companion', s.styleCompanion], ['coach', s.styleCoach], ['researcher', s.styleResearcher], ['concise', s.styleConcise]]);
  if (mStyle && mStyle.dataset.dirty !== '1') mStyle.value = botCfg.styleOverride || 'auto';
  const mQuietMode = root.querySelector('[data-mobile-proactive="quietMode"]');
  fillSelectOpts(mQuietMode, [['inherit', s.quietInherit(defRange)], ['custom', s.quietCustom], ['off', s.quietOff]]);
  if (mQuietMode && mQuietMode.dataset.dirty !== '1') {
    const bq = botCfg.quietHours;
    mQuietMode.value = !bq ? 'inherit' : (bq.enabled === false ? 'off' : 'custom');
  }
  const mQuietStart = root.querySelector('[data-mobile-proactive="quietStart"]');
  const mQuietEnd = root.querySelector('[data-mobile-proactive="quietEnd"]');
  if (mQuietStart && mQuietStart.dataset.dirty !== '1') mQuietStart.value = botCfg.quietHours?.start || defQ.start || '22:30';
  if (mQuietEnd && mQuietEnd.dataset.dirty !== '1') mQuietEnd.value = botCfg.quietHours?.end || defQ.end || '08:00';
  const mQuietTimes = root.querySelector('[data-mobile-proactive="quietTimes"]');
  if (mQuietTimes && mQuietMode) mQuietTimes.hidden = mQuietMode.value !== 'custom';
}

const SETTINGS_ICONS = {
  palette: PALETTE_ICON,
  globe: GLOBE_ICON,
  cpu: CPU_ICON,
  chart: CHART_ICON,
  sparkles: SPARKLES_ICON,
  link: LINK_ICON,
  bell: BELL_ICON,
  sliders: SLIDERS_ICON,
  info: INFO_ICON,
  monitor: MONITOR_ICON,
  doc: DOC_ICON,
  'grid-plus': GRID_PLUS_ICON,
};

function isVisibleEl(el) {
  if (!(el instanceof Element)) return false;
  const box = el.getBoundingClientRect();
  return box.width > 0 && box.height > 0 && getComputedStyle(el).visibility !== 'hidden';
}

function dispatchEscapeOn(target) {
  const el = target instanceof Element ? target : (document.activeElement instanceof Element ? document.activeElement : document.body);
  for (const type of ['keydown', 'keyup']) {
    el.dispatchEvent(new KeyboardEvent(type, { key: 'Escape', code: 'Escape', keyCode: 27, which: 27, bubbles: true, cancelable: true }));
  }
}

function popBotSubpageToHub() {
  const res = resolveBotSubpageBackAction({ infoMode: phone.infoMode, infoReturn: phone.infoReturn });
  phone.infoReturn = res.nextReturn;
  phone.infoMode = res.nextMode;
  if (res.shouldClickPaneBack) {
    runBypassed(() => {
      const pane = document.querySelector('.sand-info-pane[data-open="true"]');
      pane?.querySelector('.sand-info-pane__back button')?.click();
      if (res.doublePaneBack) {
        setTimeout(() => runBypassed(() => {
          document.querySelector('.sand-info-pane[data-open="true"] .sand-info-pane__back button')?.click();
        }), 40);
      }
    });
  }
  const agentId = phone.agent || currentAgentId();
  if (agentId && res.shouldRefreshProfile) {
    getAgentProfileEntry(agentId).loadedFor = '';
    refreshBotProfileData(agentId);
  }
  requestAnimationFrame(renderBotProfile);
  renderBotProfile();
}

function closeChooserSheet() {
  if (!phone.chooserEl) return false;
  phone.chooserEl.remove();
  phone.chooserEl = null;
  document.documentElement.classList.remove('rokbot-chooser-open');
  return true;
}

function isHeaderNewBotButton(button) {
  return Boolean(button)
    && Boolean(button.closest('.sand-agents-sidebar__new-actions'))
    && !button.closest('.rokbot-list-mode-toggle, .sand-agents-sidebar__collapse, .sand-agents-sidebar__search, [data-rokbot-group-create="1"]');
}

/** Extracts display name and avatar initial from an account trigger button without duplicating the avatar disc text. */
export function extractAccountDisplay(accountBtn) {
  if (!accountBtn) return { name: '', initial: 'R' };
  const avatarText = accountBtn.querySelector?.('.sand-kit-base-avatar')?.textContent?.trim() || '';
  const clone = accountBtn.cloneNode ? accountBtn.cloneNode(true) : null;
  if (clone?.querySelectorAll) {
    for (const el of clone.querySelectorAll('.sand-kit-base-avatar, svg')) el.remove();
  }
  const name = (clone?.textContent ?? accountBtn.textContent ?? '').replace(/\s+/g, ' ').trim();
  const initial = avatarText || (name || 'R').slice(0, 1).toUpperCase();
  return { name, initial };
}

function openChooserSheet(newBotTrigger) {
  closeChooserSheet();
  const zh = isZhLocale();
  const backdrop = document.createElement('div');
  backdrop.className = 'rokbot-chooser-backdrop';
  backdrop.innerHTML = `
    <div class="rokbot-chooser-sheet" role="dialog" aria-modal="true" aria-labelledby="rokbot-chooser-title">
      <div class="rokbot-sheet-handle" aria-hidden="true"></div>
      <h2 id="rokbot-chooser-title" class="rokbot-chooser-title">${zh ? '新建' : 'Create'}</h2>
      <div class="rokbot-chooser-card">
        <button type="button" class="rokbot-chooser-row" data-chooser-action="new-bot">
          <span class="rokbot-chooser-icon">${BOT_HEAD_ICON}</span>
          <span class="rokbot-chooser-row-text">
            <span class="rokbot-chooser-row-title">${zh ? '新建 Bot' : 'New Bot'}</span>
            <span class="rokbot-chooser-row-sub">${zh ? '创建一个新的专属 AI 助手' : 'Create a dedicated AI assistant'}</span>
          </span>
          <span class="rokbot-chooser-chevron">${CHEVRON_ICON}</span>
        </button>
        <button type="button" class="rokbot-chooser-row" data-chooser-action="new-group">
          <span class="rokbot-chooser-icon">${USERS_ICON}</span>
          <span class="rokbot-chooser-row-text">
            <span class="rokbot-chooser-row-title">${zh ? '新建群组' : 'New Group'}</span>
            <span class="rokbot-chooser-row-sub">${zh ? '拉多个 Bot 在同一群聊中协作' : 'Bring multiple Bots into one chat'}</span>
          </span>
          <span class="rokbot-chooser-chevron">${CHEVRON_ICON}</span>
        </button>
      </div>
    </div>
  `;
  backdrop.addEventListener('click', event => {
    if (event.target === backdrop) closeChooserSheet();
  });
  backdrop.querySelector('[data-chooser-action="new-bot"]').addEventListener('click', () => {
    closeChooserSheet();
    const target = newBotTrigger?.isConnected
      ? newBotTrigger
      : [...document.querySelectorAll('.sand-agents-sidebar__new-actions button')].find(isHeaderNewBotButton);
    if (target) runBypassed(() => triggerClick(target));
  });
  backdrop.querySelector('[data-chooser-action="new-group"]').addEventListener('click', () => {
    closeChooserSheet();
    const groupBtn = document.querySelector('button[data-rokbot-group-create="1"]');
    if (groupBtn) runBypassed(() => triggerClick(groupBtn));
    else globalThis.RokBotGroupCreate?.open?.();
  });
  document.body.appendChild(backdrop);
  phone.chooserEl = backdrop;
  document.documentElement.classList.add('rokbot-chooser-open');
}

function syncBotListMobile() {
  for (const header of document.querySelectorAll('.sand-agents-section__header')) {
    const collapsed = header.getAttribute('aria-expanded') === 'false';
    const next = collapsed ? 'true' : 'false';
    if (header.dataset.collapsed !== next) header.dataset.collapsed = next;
  }
  for (const row of document.querySelectorAll('.sand-agents-sidebar .sand-agent-item')) {
    const running = Boolean(
      row.querySelector('.sand-agent-item__activity, .sand-kit-working-badge, .sand-agent-item__corner-dot[data-kind="running"]')
      || row.getAttribute('aria-label')?.match(/working|running|工作中/i),
    );
    const runVal = running ? 'true' : 'false';
    if (row.dataset.rokbotRunning !== runVal) row.dataset.rokbotRunning = runVal;
    const avatar = row.querySelector('.sand-agent-item__avatar');
    if (avatar) {
      const existing = avatar.querySelector('.rokbot-agent-active-dot');
      if (running && !avatar.querySelector('.sand-agent-item__corner-dot')) {
        if (!existing) {
          const dot = document.createElement('span');
          dot.className = 'rokbot-agent-active-dot';
          dot.setAttribute('aria-hidden', 'true');
          avatar.appendChild(dot);
        }
      } else if (existing) {
        existing.remove();
      }
    }
    const trailing = row.querySelector('.sand-agent-item__trailing[role="status"]');
    if (trailing) {
      const label = trailing.getAttribute('aria-label') || '';
      const attention = trailing.dataset.status === 'needs-attention'
        || /attention|blocked|pending|待处理|等你/i.test(label);
      if (attention) {
        row.dataset.rokbotAttention = 'true';
        delete row.dataset.rokbotUnread;
      } else {
        row.dataset.rokbotUnread = 'true';
        delete row.dataset.rokbotAttention;
      }
    } else {
      delete row.dataset.rokbotUnread;
      delete row.dataset.rokbotAttention;
    }
  }
}

function syncChatAndSearchMobile() {
  const controls = document.querySelector('.sand-chat-header__controls');
  if (controls) {
    const hasNativeMore = [...controls.querySelectorAll('button:not(.rokbot-chat-more-btn)')]
      .some(btn => /more|更多|options|菜单/i.test(btn.getAttribute('aria-label') || ''));
    let moreBtn = controls.querySelector('.rokbot-chat-more-btn');
    if (!hasNativeMore) {
      if (!moreBtn) {
        moreBtn = document.createElement('button');
        moreBtn.type = 'button';
        moreBtn.className = 'sand-kit-icon-button rokbot-chat-more-btn';
        moreBtn.innerHTML = MORE_ICON;
        moreBtn.addEventListener('click', () => {
          if (!openBotContextMenu()) {
            const fallback = controls.querySelector('button:not(.rokbot-chat-more-btn)');
            if (fallback) triggerClick(fallback);
          }
        });
        controls.appendChild(moreBtn);
      }
      setAttr(moreBtn, 'aria-label', isZhLocale() ? '更多操作' : 'More options');
    } else if (moreBtn) {
      moreBtn.remove();
    }
  }

  for (const label of document.querySelectorAll('.sand-unread-divider__label')) {
    const normalized = normalizeUnreadDividerText(label.textContent || '');
    if (normalized && label.textContent !== normalized) label.textContent = normalized;
  }

  const palette = document.querySelector('.sand-command-palette');
  if (palette) {
    const input = palette.querySelector('input');
    const row = input?.parentElement;
    if (row && !row.querySelector('.rokbot-search-cancel')) {
      const cancelBtn = document.createElement('button');
      cancelBtn.type = 'button';
      cancelBtn.className = 'rokbot-search-cancel';
      cancelBtn.textContent = isZhLocale() ? '取消' : 'Cancel';
      cancelBtn.addEventListener('click', event => {
        event.preventDefault();
        event.stopPropagation();
        dispatchEscapeOn(input);
        if (palette.isConnected) dispatchEscapeOn(palette);
      });
      row.appendChild(cancelBtn);
    } else if (row) {
      const cancelBtn = row.querySelector('.rokbot-search-cancel');
      setText(cancelBtn, isZhLocale() ? '取消' : 'Cancel');
    }
  }
}

function syncImageViewerOverlay() {
  const viewer = document.querySelector('.sand-media-viewer');
  if (!viewer) return;
  const topBar = viewer.querySelector('.sand-media-viewer__top-bar');
  if (!topBar) return;
  const thumbs = [...viewer.querySelectorAll('.sand-media-viewer__thumb')];
  let counter = topBar.querySelector('.rokbot-viewer-counter');
  if (thumbs.length > 1) {
    const idx = Math.max(0, thumbs.findIndex(el => el.getAttribute('aria-current') === 'true'));
    if (!counter) {
      counter = document.createElement('span');
      counter.className = 'rokbot-viewer-counter';
      topBar.appendChild(counter);
    }
    setText(counter, `${idx + 1} / ${thumbs.length}`);
  } else if (counter) {
    counter.remove();
  }
}

function closeSettingsDialog() {
  const layout = document.querySelector('.sand-settings-layout');
  if (!layout) return false;
  const closeBtn = layout.querySelector('.sand-settings-panel__close, .sand-settings-panel > .sand-kit-icon-button:first-child');
  if (closeBtn) {
    runBypassed(() => closeBtn.click());
    return true;
  }
  dispatchEscapeOn(layout.closest('[role="dialog"], [data-component="base-dialog-popup"]') || layout);
  return true;
}

function findOfficialSettingsTab(layout, key) {
  if (!layout) return null;
  const navRow = layout.querySelector(`.rokbot-settings-nav-list__row[data-rokbot-settings-row="${key}"]`);
  if (navRow) return navRow;
  if (key === 'input-suggestions') return layout.querySelector('[data-rokbot-suggestions-nav="1"]');
  const cleanKey = key.replace(/^virtual:/, '');
  if (cleanKey === 'proactive' || cleanKey === 'proactive-interaction') {
    const proactiveNav = layout.querySelector('[data-rokbot-proactive-nav]');
    if (proactiveNav) return proactiveNav;
  }
  if (cleanKey === 'about') {
    const aboutNav = layout.querySelector('[data-rokbot-about-nav="1"]');
    if (aboutNav) return aboutNav;
  }
  const navButtons = [...layout.querySelectorAll('.sand-settings-nav__item')];
  const byAria = navButtons.find(btn => btn.getAttribute('aria-controls') === `sand-settings-panel-${cleanKey}`);
  if (byAria) return byAria;
  if (cleanKey === 'general') return navButtons[0] ?? null;
  const patterns = {
    model: /^(模型|模型配置|models?|model settings?)$/i,
    usage: /^(用量|使用情况|usage)$/i,
    notifications: /^(通知|notifications?)$/i,
    computer: /^(电脑|bot 电脑|computers?)$/i,
    computers: /^(电脑|bot 电脑|computers?)$/i,
    migrate: /^(迁移|数据迁移|migration|migrate)$/i,
    updates: /^(更新|应用更新|updates?|app updates?)$/i,
    about: /^(关于|關於|about)$/i,
  };
  const re = patterns[cleanKey];
  if (re) {
    const direct = navButtons.find(btn => re.test((btn.textContent || '').trim()));
    if (direct) return direct;
    if (cleanKey === 'about') {
      return navButtons.find(btn => patterns.updates.test((btn.textContent || '').trim())
        || btn.getAttribute('aria-controls') === 'sand-settings-panel-updates') ?? null;
    }
  }
  return null;
}

function scrollSettingsAnchorIntoView(layout, anchor) {
  if (!layout || !anchor) return;
  const panel = layout.querySelector('.sand-settings-panel');
  if (!panel) return;
  const findTarget = () => {
    if (anchor === 'avatar-style') return panel.querySelector('.rok-avatar-settings, [data-rokbot-section="avatar"], #sand-setting-avatar-style');
    if (anchor === 'connection') return panel.querySelector('.rok-conn-card, [data-rokbot-connection]');
    if (anchor === 'rokbot-about') return panel.querySelector('[data-rokbot-about-settings="1"]');
    if (anchor === 'migrate') return panel.querySelector('#sand-setting-migrate, [data-setting-anchor="migrate"], [data-rokbot-migrate-settings="1"]');
    return panel.querySelector(`[data-setting-anchor="${anchor}"], #sand-setting-${anchor}, [data-rokbot-section="${anchor}"], section:has(#sand-setting-${anchor})`);
  };
  waitForElement(findTarget, target => {
    target.scrollIntoView?.({ block: 'start', behavior: 'smooth' });
  }, 500);
}

function activateSettingsHubRow(layout, rowMeta) {
  if (!layout || !rowMeta) return;
  if (rowMeta.action === 'connect-apps') {
    const connectTab = findOfficialSettingsTab(layout, 'connected-apps');
    if (connectTab) {
      phone.settingsView = 'subpage';
      phone.settingsSectionTitle = rowMeta.title;
      connectTab.click();
      syncSettingsHub();
      return;
    }
    closeSettingsDialog();
    setTimeout(() => {
      const btn = document.querySelector('.sand-agents-sidebar__footer button:not([aria-haspopup="menu"])');
      if (btn) runBypassed(() => triggerClick(btn));
    }, 60);
    return;
  }
  if (rowMeta.action === 'sign-out') {
    const gen = findOfficialSettingsTab(layout, 'general');
    if (gen) gen.click();
    const findSignOut = () => [...layout.querySelectorAll('.sand-settings-panel button')]
      .find(btn => /^(Sign Out|退出登录)$/i.test((btn.textContent || '').trim()));
    const direct = findSignOut();
    if (direct) {
      direct.click();
    } else {
      waitForElement(findSignOut, btn => btn.click(), 600);
    }
    return;
  }
  phone.settingsView = 'subpage';
  phone.settingsSectionTitle = rowMeta.title || '';
  const target = rowMeta.target;
  if (target?.navKey) {
    const tab = findOfficialSettingsTab(layout, target.navKey) || findOfficialSettingsTab(layout, 'general');
    if (tab) tab.click();
  }
  syncSettingsHub();
  if (target?.anchor) {
    requestAnimationFrame(() => scrollSettingsAnchorIntoView(layout, target.anchor));
  }
}

function syncSettingsHub() {
  if (typeof document === 'undefined' || typeof document.querySelector !== 'function') return;
  const layout = document.querySelector('.sand-settings-layout');
  const active = isPhone() && layout != null;
  if (!active) {
    document.documentElement?.classList?.remove?.('rokbot-settings-hub', 'rokbot-settings-subpage');
    if (layout) layout.removeAttribute?.('data-rokbot-settings-view');
    if (phone.settingsHubEl) {
      phone.settingsHubEl.remove?.();
      phone.settingsHubEl = null;
    }
    document.querySelectorAll?.('.rokbot-settings-subpage-bar').forEach(el => el.remove?.());
    if (!layout) {
      phone.settingsLayoutEl = null;
      phone.settingsView = 'hub';
      phone.settingsSectionTitle = '';
    }
    return;
  }

  if (phone.settingsLayoutEl !== layout) {
    phone.settingsLayoutEl = layout;
    phone.settingsView = 'hub';
    phone.settingsSectionTitle = '';
  }

  if (!phone.pendingSettingsTarget && globalThis.__rokbotPendingSettingsTarget) {
    phone.pendingSettingsTarget = { ...globalThis.__rokbotPendingSettingsTarget };
  }
  if (phone.pendingSettingsTarget) {
    const pending = phone.pendingSettingsTarget;
    if (Date.now() - (pending.at || 0) > 2500) {
      phone.pendingSettingsTarget = null;
    } else {
      const VIRTUAL_HUB_SECTIONS = new Set(['model', 'usage', 'notifications', 'data']);
      const targetKey = VIRTUAL_HUB_SECTIONS.has(pending.section)
        ? `virtual:${pending.section}`
        : pending.section;
      const tab = (targetKey ? findOfficialSettingsTab(layout, targetKey) : null)
        || (pending.section ? findOfficialSettingsTab(layout, pending.section) : null);
      if (tab) {
        phone.pendingSettingsTarget = null;
        phone.settingsView = 'subpage';
        phone.settingsSectionTitle = pending.title || '';
        tab.click();
        if (pending.action === 'connection') {
          requestAnimationFrame(() => {
            try { window.dispatchEvent(new Event('rokbot-local:connect-request')); } catch {}
          });
        }
        if (pending.anchor) {
          requestAnimationFrame(() => scrollSettingsAnchorIntoView(layout, pending.anchor));
        }
      } else if (!pending.waiting) {
        pending.waiting = true;
        requestAnimationFrame(() => syncSettingsHub());
      }
    }
  }

  const view = phone.settingsView === 'subpage' ? 'subpage' : 'hub';
  layout.setAttribute('data-rokbot-settings-view', view);
  document.documentElement.classList.toggle('rokbot-settings-hub', view === 'hub');
  document.documentElement.classList.toggle('rokbot-settings-subpage', view === 'subpage');

  const panel = layout.querySelector('.sand-settings-panel');
  if (panel) {
    let bar = panel.querySelector('.rokbot-settings-subpage-bar');
    if (!bar) {
      bar = document.createElement('div');
      bar.className = 'rokbot-settings-subpage-bar';
      bar.innerHTML = `
        <button type="button" class="rokbot-settings-subpage-back">${BACK_ICON}</button>
        <span class="rokbot-settings-subpage-title"></span>
      `;
      bar.querySelector('.rokbot-settings-subpage-back').addEventListener('click', event => {
        event.preventDefault();
        event.stopPropagation();
        phone.settingsView = 'hub';
        syncSettingsHub();
      });
      panel.prepend(bar);
    }
    setAttr(bar.querySelector('.rokbot-settings-subpage-back'), 'aria-label', isZhLocale() ? '返回' : 'Back');
    const fallbackTitle = panel.querySelector('.sand-settings-pane-header h2')?.textContent?.trim()
      || layout.querySelector('.rokbot-settings-nav-list__row[aria-current="page"], .sand-settings-nav__item[aria-current="page"]')?.textContent?.trim()
      || (isZhLocale() ? '设置' : 'Settings');
    setText(bar.querySelector('.rokbot-settings-subpage-title'), phone.settingsSectionTitle || fallbackTitle);
  }

  const navKeys = [...layout.querySelectorAll('.rokbot-settings-nav-list__row[data-rokbot-settings-row]')]
    .map(el => el.getAttribute('data-rokbot-settings-row') || '')
    .filter(Boolean);
  const officialNavKeys = [...layout.querySelectorAll('.sand-settings-nav__item')]
    .map(el => (el.getAttribute('aria-controls') || '').replace(/^sand-settings-panel-/, ''))
    .filter(Boolean);
  const allKeys = [...new Set([...navKeys, ...officialNavKeys])];
  const generalAnchors = [...layout.querySelectorAll('.sand-settings-panel [data-setting-anchor]')]
    .map(el => el.getAttribute('data-setting-anchor') || '')
    .filter(Boolean);
  const accountBtn = document.querySelector('.sand-agents-sidebar__footer button[aria-haspopup="menu"]');
  const { name: accountName, initial } = extractAccountDisplay(accountBtn);
  const zh = isZhLocale();
  const themeDark = (document.documentElement.dataset.theme || '').includes('dark');
  const themeLabel = zh ? (themeDark ? '深色' : '浅色') : (themeDark ? 'Dark' : 'Light');
  const languageLabel = zh ? '简体中文' : 'English';

  const sections = buildSettingsHubSections({
    zh,
    navKeys: allKeys,
    generalAnchors,
    accountName,
    themeLabel,
    languageLabel,
    hasUsage: true,
    hasModel: true,
    hasSuggestions: true,
    hasUpdates: allKeys.some(k => /update|about/i.test(k)),
    hasMigration: allKeys.some(k => /migrate|data/i.test(k)),
    hasComputer: allKeys.some(k => /computer/i.test(k)),
  });

  const sig = JSON.stringify({ sections, view, themeLabel, accountName });
  let hub = layout.querySelector('.rokbot-settings-hub');
  if (!hub) {
    hub = document.createElement('div');
    hub.className = 'rokbot-settings-hub';
    layout.prepend(hub);
  }
  phone.settingsHubEl = hub;
  if (hub.dataset.sig === sig) return;
  hub.dataset.sig = sig;

  const appVersion = globalThis.__rokbotAndroidBoot?.appVersion || '1.7.0';
  hub.textContent = '';

  const topbar = document.createElement('div');
  topbar.className = 'rokbot-settings-hub__topbar';
  const closeBtn = document.createElement('button');
  closeBtn.type = 'button';
  closeBtn.className = 'rokbot-settings-hub__close';
  closeBtn.setAttribute('aria-label', zh ? '关闭' : 'Close');
  closeBtn.innerHTML = CLOSE_ICON;
  closeBtn.addEventListener('click', closeSettingsDialog);
  topbar.appendChild(closeBtn);
  hub.appendChild(topbar);

  for (const group of sections) {
    if (group.label) {
      const labelEl = document.createElement('div');
      labelEl.className = 'rokbot-settings-group-label';
      labelEl.textContent = group.label;
      hub.appendChild(labelEl);
    }
    const card = document.createElement('div');
    card.className = 'rokbot-settings-card';
    for (const rowMeta of group.rows) {
      const row = document.createElement('button');
      row.type = 'button';
      row.className = `rokbot-settings-row${rowMeta.danger ? ' rokbot-settings-row--danger' : ''}`;
      row.dataset.settingsRowId = rowMeta.id;
      if (rowMeta.kind === 'account') {
        const avatar = document.createElement('span');
        avatar.className = 'rokbot-settings-row__avatar';
        avatar.textContent = initial;
        row.appendChild(avatar);
      } else if (rowMeta.icon && SETTINGS_ICONS[rowMeta.icon]) {
        const iconEl = document.createElement('span');
        iconEl.className = 'rokbot-settings-row__icon';
        iconEl.innerHTML = SETTINGS_ICONS[rowMeta.icon];
        row.appendChild(iconEl);
      }
      const textWrap = document.createElement('span');
      textWrap.className = 'rokbot-settings-row__text';
      const titleEl = document.createElement('span');
      titleEl.className = 'rokbot-settings-row__title';
      titleEl.textContent = rowMeta.title;
      textWrap.appendChild(titleEl);
      if (rowMeta.subtitle) {
        const subEl = document.createElement('span');
        subEl.className = 'rokbot-settings-row__sub';
        subEl.textContent = rowMeta.subtitle;
        textWrap.appendChild(subEl);
      }
      row.appendChild(textWrap);
      if (rowMeta.value) {
        const valEl = document.createElement('span');
        valEl.className = 'rokbot-settings-row__value';
        valEl.textContent = rowMeta.value;
        row.appendChild(valEl);
      }
      if (!rowMeta.danger) {
        const chev = document.createElement('span');
        chev.className = 'rokbot-settings-row__chevron';
        chev.innerHTML = CHEVRON_ICON;
        row.appendChild(chev);
      }
      row.addEventListener('click', () => activateSettingsHubRow(layout, rowMeta));
      card.appendChild(row);
    }
    hub.appendChild(card);
  }

  const footer = document.createElement('div');
  footer.className = 'rokbot-settings-footer';
  footer.innerHTML = `
    <div class="rokbot-settings-footer__logo">${ROKBOT_LOGO_SVG}</div>
    <div class="rokbot-settings-footer__title">rokbot</div>
    <div class="rokbot-settings-footer__version">${appVersion}</div>
    <a class="rokbot-settings-footer__link" href="https://github.com/hongfaqiu/rokbot" target="_blank" rel="noopener noreferrer">github.com/hongfaqiu/rokbot</a>
  `;
  hub.appendChild(footer);
}

/** Handles the full hierarchical mobile back stack across overlays, settings, details, search, and chat. */
export function mobileBack() {
  const settingsLayout = document.querySelector('.sand-settings-layout');
  const settingsDialog = settingsLayout?.closest('[role="dialog"], [data-component="base-dialog-popup"]') || null;
  const searchPalette = document.querySelector('.sand-command-palette');
  const pluginsLayout = document.querySelector('.sand-plugins-layout');
  const overlays = [...document.querySelectorAll('[role="dialog"], [role="alertdialog"], [role="menu"], [role="listbox"], [aria-modal="true"], [data-radix-popper-content-wrapper]')]
    .filter(el => {
      if (!isVisibleEl(el)) return false;
      if (el === settingsDialog || el === searchPalette) return false;
      if (settingsDialog && el.contains(settingsDialog)) return false;
      if (pluginsLayout && (el === pluginsLayout || el.contains(pluginsLayout))) return false;
      return true;
    });
  const groupCreateEl = document.querySelector('.rokbot-group-create__backdrop:not([hidden])');
  const viewerEl = document.querySelector('.sand-media-viewer');

  const target = resolveMobileBackTarget({
    chooserOpen: Boolean(phone.chooserEl && phone.chooserEl.isConnected),
    groupCreateOpen: Boolean(groupCreateEl && isVisibleEl(groupCreateEl)),
    overlayOpen: overlays.length > 0,
    imageViewerOpen: Boolean(viewerEl && isVisibleEl(viewerEl)),
    computerStageOpen: computerStageOpen(),
    settingsOpen: Boolean(isPhone() && settingsLayout && isVisibleEl(settingsLayout)),
    settingsView: phone.settingsView,
    detailsOpen: paneLayerOpen(),
    detailsMode: phone.infoMode,
    searchOrPluginsOpen: Boolean((searchPalette && isVisibleEl(searchPalette)) || (pluginsLayout && isVisibleEl(pluginsLayout))),
    isPhone: isPhone(),
    screen: phone.screen,
  });

  if (target === 'chooser') return closeChooserSheet() ? 'handled' : 'exit';
  if (target === 'groupCreate') {
    const close = groupCreateEl.querySelector('.rokbot-group-create__back, .rokbot-group-create__close, button[aria-label*="返回"], button[aria-label*="Back"], button');
    if (close) close.click();
    else dispatchEscapeOn(groupCreateEl);
    return 'handled';
  }
  if (target === 'overlay') {
    const top = overlays[overlays.length - 1];
    dispatchEscapeOn(top);
    return 'handled';
  }
  if (target === 'imageViewer') {
    const close = viewerEl.querySelector('.sand-media-viewer__close');
    if (close) close.click();
    else dispatchEscapeOn(viewerEl);
    return 'handled';
  }
  if (target === 'computerStage') {
    const close = document.querySelector('.sand-computer-fullscreen .sand-computer-top-bar__actions button:last-child, .sand-computer-fullscreen .sand-computer-top-bar__actions button');
    if (close) close.click();
    return 'handled';
  }
  if (target === 'settingsSubpage') {
    phone.settingsView = 'hub';
    syncSettingsHub();
    return 'handled';
  }
  if (target === 'settingsHub') {
    closeSettingsDialog();
    return 'handled';
  }
  if (target === 'detailsSubpage') {
    popBotSubpageToHub();
    return 'handled';
  }
  if (target === 'detailsHub') {
    closeInfoPane();
    return 'handled';
  }
  if (target === 'searchOrPlugins') {
    if (searchPalette && isVisibleEl(searchPalette)) dispatchEscapeOn(searchPalette);
    else if (pluginsLayout) {
      const backBtn = pluginsLayout.querySelector(':scope > .sand-kit-icon-button');
      if (backBtn) backBtn.click();
      else dispatchEscapeOn(pluginsLayout);
    }
    return 'handled';
  }
  if (target === 'chat') {
    return phoneBack() ? 'handled' : 'exit';
  }
  return 'exit';
}

function updatePhone() {
  const chat = document.querySelector('.sand-chat');
  const button = backButton();
  setAttr(button, 'aria-label', isZhLocale() ? '返回' : 'Back');
  if (chat && button.parentElement !== chat) chat.append(button);

  const current = currentAgentId(), listed = listedAgents(), now = performance.now();
  if (current !== phone.agent) {
    const previous = phone.agent;
    phone.agent = current;
    phone.infoMode = 'profile';
    const creating = current !== null && now - phone.creatingAt < 20000;
    const next = screenAfterAgentChange({ previous, current, screen: phone.screen,
      previousListed: previous == null || listed.has(previous), currentKnown: current == null || phone.known.has(current),
      userCaused: now - phone.interactedAt < 2000, creating });
    if (creating) phone.creatingAt = -Infinity;
    if (next !== phone.screen) setScreen(next);
    // A deleted Bot's row can stay in the list while it animates out; look again shortly.
    if (phone.screen === 'chat' && previous) {
      phone.deleted = { id: previous, until: now + 3000 };
      setTimeout(updatePhone, 1200);
    }
  }
  if (phone.deleted && (now > phone.deleted.until || phone.screen !== 'chat')) phone.deleted = null;
  if (phone.deleted && !listed.has(phone.deleted.id)) {
    phone.deleted = null;
    setScreen('list');
  }
  for (const id of listed) phone.known.add(id);
  // "New group chat" replaces the conversation with an empty one; show it.
  const newChat = document.querySelector('.sand-chat .sand-new-chat-stage') != null;
  if (newChat && !phone.newChat && now - phone.interactedAt < 2000) setScreen('chat');
  phone.newChat = newChat;

  // The details pane has no title of its own on its first page; show the Bot's name (or dedicated subpage title).
  const top = document.querySelector('.sand-info-pane[data-open="true"] .sand-info-pane__top');
  if (top) {
    const s = profileStrings();
    const title = top.querySelector('.sand-info-pane__subpage-title') ? ''
      : phone.infoMode === 'routines' ? s.routines
      : phone.infoMode === 'computer' ? s.computer
      : document.querySelector('.sand-chat-header__title')?.textContent?.trim() ?? '';
    if (title && top.dataset.rokbotTitle !== title) top.dataset.rokbotTitle = title;
    else if (!title && top.dataset.rokbotTitle !== undefined) delete top.dataset.rokbotTitle;
  }
  renderBotProfile();
  if (phone.screen === 'chat' && !current && !newChat && listed.size > 0 && now - phone.shownAt > 2000) {
    setScreen('list');
  }
  if (isPhone()) {
    for (const element of [document.documentElement, document.body, chat, document.querySelector('.sand-virtual-transcript')]) {
      if (element && element.scrollLeft !== 0) element.scrollLeft = 0;
    }
    for (const btn of document.querySelectorAll('.sand-agents-more-unreads')) {
      const label = formatMoreUnreadsLabel(btn.getAttribute('title'));
      if (label) {
        if (btn.dataset.rokbotLabel !== label) btn.dataset.rokbotLabel = label;
      } else if (btn.dataset.rokbotLabel !== undefined) {
        delete btn.dataset.rokbotLabel;
      }
    }
    addMarketplaceEntry();
    syncBotListMobile();
    syncChatAndSearchMobile();
    syncImageViewerOverlay();
  }
  syncSettingsHub();
}

/**
 * The official phone app reaches the marketplace from the account sheet, and on a phone
 * android.css hides the marketplace button next to the account. While the account menu is
 * open it gets an entry that presses that button.
 */
function addMarketplaceEntry() {
  const account = document.querySelector('.sand-agents-sidebar__footer button[aria-haspopup="menu"][aria-expanded="true"]');
  const menu = account && document.getElementById(account.getAttribute('aria-controls'));
  if (!menu || menu.querySelector('.rokbot-marketplace-entry')) return;
  const marketplace = account.closest('.sand-agents-sidebar__footer').querySelector('button:not([aria-haspopup])');
  const template = [...menu.querySelectorAll('[role="menuitem"]')].find(item => !item.hasAttribute('aria-haspopup'));
  const label = marketplace?.textContent.trim();
  if (!label || !template) return;
  const entry = template.cloneNode(true);
  entry.removeAttribute('id');
  entry.classList.add('rokbot-marketplace-entry');
  entry.querySelector('[data-component="menu-item-content"]').textContent = label;
  const icon = entry.querySelector('.ui-icon'), source = marketplace.querySelector('.ui-icon');
  if (icon && source) {
    icon.dataset.iconName = source.dataset.iconName ?? '';
    icon.style.cssText = source.style.cssText;
  }
  entry.addEventListener('click', () => {
    account.click();
    marketplace.click();
  });
  menu.querySelector('[role^="menuitem"]').before(entry);
}

function dispatchHoverEdge(anchor, type) {
  if (!anchor?.isConnected) return;
  const entering = type === 'pointerenter';
  const bubblePointer = entering ? 'pointerover' : 'pointerout';
  const bubbleMouse = entering ? 'mouseover' : 'mouseout';
  const directMouse = entering ? 'mouseenter' : 'mouseleave';
  const relatedTarget = document.body;
  if (typeof PointerEvent === 'function') {
    anchor.dispatchEvent(new PointerEvent(bubblePointer, { bubbles: true, cancelable: false, pointerId: 1, pointerType: 'mouse', relatedTarget }));
    anchor.dispatchEvent(new PointerEvent(type, { bubbles: false, cancelable: false, pointerId: 1, pointerType: 'mouse', relatedTarget }));
  }
  anchor.dispatchEvent(new MouseEvent(bubbleMouse, { bubbles: true, cancelable: false, relatedTarget }));
  anchor.dispatchEvent(new MouseEvent(directMouse, { bubbles: false, cancelable: false, relatedTarget }));
}

function triggerSwipeReply(anchor) {
  if (!anchor?.isConnected) return;
  const root = document.documentElement;
  root.classList.add('rokbot-swipe-probing');
  dispatchHoverEdge(anchor, 'pointerenter');

  const cleanup = () => {
    dispatchHoverEdge(anchor, 'pointerleave');
    root.classList.remove('rokbot-swipe-probing');
  };

  const focusPrompt = () => {
    phone.fieldPointerAt = performance.now();
    const prompt = document.querySelector('.sand-prompt-form [contenteditable="true"], .sand-prompt-form textarea');
    if (prompt instanceof HTMLElement) prompt.focus({ preventScroll: true });
  };

  let frames = 0;
  const step = () => {
    const btn = findReplyActionButton(anchor);
    if (btn) {
      runBypassed(() => btn.click());
      cleanup();
      requestAnimationFrame(focusPrompt);
      return;
    }
    if (++frames < 12 && anchor.isConnected) {
      requestAnimationFrame(step);
      return;
    }
    // Fallback: open message context menu silently if hover toolbar wasn't mounted.
    const rect = anchor.getBoundingClientRect();
    anchor.dispatchEvent(new MouseEvent('contextmenu', {
      bubbles: true, cancelable: true, button: 2, buttons: 2,
      clientX: rect.left + rect.width / 2, clientY: rect.top + rect.height / 2, view: window,
    }));
    let menuFrames = 0;
    const pickMenuItem = () => {
      const item = [...document.querySelectorAll('[role="menuitem"]')].find(el => REPLY_LABEL_RE.test(el.textContent || ''));
      if (item) {
        runBypassed(() => item.click());
        cleanup();
        requestAnimationFrame(focusPrompt);
        return;
      }
      if (++menuFrames < 8) requestAnimationFrame(pickMenuItem);
      else cleanup();
    };
    requestAnimationFrame(pickMenuItem);
  };
  requestAnimationFrame(step);
}

function canConsumeHorizontalSwipe(target, transcript, direction) {
  const sel = window.getSelection();
  if (sel && !sel.isCollapsed && sel.toString().length > 0) return true;
  if (!(target instanceof Element)) return false;
  if (target.closest('input, textarea, [contenteditable]:not([contenteditable="false"]), video, [role="slider"]')) return true;
  for (let node = target; node && node !== transcript; node = node.parentElement) {
    if (node.scrollWidth - node.clientWidth <= 1) continue;
    const overflowX = getComputedStyle(node).overflowX;
    if (overflowX !== 'auto' && overflowX !== 'scroll') continue;
    if (direction === 'left' && node.scrollLeft < node.scrollWidth - node.clientWidth - 1) return true;
    if (direction === 'right' && node.scrollLeft > 1) return true;
  }
  return false;
}

function installMessageSwipeReply() {
  let active = null;
  let peekRaf = 0;
  let peekTimer = 0;
  let currentPeek = 0;
  let currentHosts = [];

  const resolvePeekHosts = transcript => {
    const hosts = [transcript];
    const log = transcript?.querySelector('[role="log"].sand--default-marker');
    if (log && log !== transcript) hosts.push(log);
    return hosts;
  };

  const applyTsPeek = (hosts, peekPx) => {
    currentPeek = peekPx;
    const progress = Math.min(1, Math.max(0, peekPx / TS_PEEK_FULL_PX));
    for (const host of hosts) {
      if (!host?.isConnected) continue;
      if (peekPx > 0) {
        if (!host.hasAttribute('data-peeking')) host.setAttribute('data-peeking', '');
        host.style.setProperty('--sand-ts-peek', `${peekPx.toFixed(1)}px`);
        host.style.setProperty('--sand-ts-progress', progress.toFixed(3));
      } else {
        host.removeAttribute('data-peeking');
        host.style.removeProperty('--sand-ts-peek');
        host.style.removeProperty('--sand-ts-progress');
      }
    }
  };

  const cancelPeekTween = () => {
    if (peekTimer) { clearTimeout(peekTimer); peekTimer = 0; }
    if (peekRaf) { cancelAnimationFrame(peekRaf); peekRaf = 0; }
  };

  const collapseTsPeek = immediate => {
    cancelPeekTween();
    if (!currentHosts.length || currentPeek <= 0 || immediate) {
      applyTsPeek(currentHosts, 0);
      currentHosts = [];
      return;
    }
    const hosts = currentHosts;
    const startPeek = currentPeek;
    const startAt = performance.now();
    const duration = 300;
    const step = now => {
      const t = Math.min(1, (now - startAt) / duration);
      const eased = 1 - Math.pow(1 - t, 3);
      applyTsPeek(hosts, startPeek * (1 - eased));
      if (t < 1) {
        peekRaf = requestAnimationFrame(step);
      } else {
        peekRaf = 0;
        applyTsPeek(hosts, 0);
        currentHosts = [];
      }
    };
    peekRaf = requestAnimationFrame(step);
  };

  const clearReplyVisuals = (anchor, badge, immediate) => {
    if (!anchor) return;
    anchor.classList.remove('rokbot-swipe-dragging');
    anchor.style.removeProperty('--rokbot-swipe-drag');
    if (!badge) return;
    badge.classList.remove('rokbot-swipe-reply-badge--active', 'rokbot-swipe-reply-badge--ready');
    badge.style.opacity = '0';
    badge.style.transform = 'translateY(-50%) scale(0.55)';
    if (immediate) badge.remove();
    else setTimeout(() => { if (!badge.classList.contains('rokbot-swipe-reply-badge--active')) badge.remove(); }, 220);
  };

  addEventListener('scroll', () => {
    if (!active && currentPeek > 0) collapseTsPeek(true);
  }, { passive: true, capture: true });

  addEventListener('touchstart', event => {
    active = null;
    if (!isPhone() || event.touches.length !== 1 || !(event.target instanceof Element)) return;
    const touch = event.touches[0];
    // Left-edge swipe-right back works on chat, details, settings, search, and connected apps.
    if (touch.clientX <= EDGE_SWIPE_WIDTH_PX && !event.target.closest('.sand-media-viewer')) {
      const canEdgeBack = phone.screen === 'chat'
        || paneLayerOpen()
        || document.querySelector('.sand-settings-layout, .sand-command-palette, .sand-plugins-layout') != null;
      if (canEdgeBack) {
        active = {
          transcript: null,
          anchor: null,
          target: event.target,
          row: null,
          startX: touch.clientX,
          startY: touch.clientY,
          startAt: performance.now(),
          startPeek: currentPeek,
          mode: '', // 'edge-back' | 'reply' | 'peek'
          committed: false,
          thresholdReached: false,
          badge: null,
          replyAllowed: false,
          edgeCandidate: true,
        };
        return;
      }
    }
    if (phone.screen !== 'chat' || paneLayerOpen() || computerStageOpen()) return;
    const transcript = event.target.closest('.sand-virtual-transcript');
    if (!transcript) {
      if (currentPeek > 0) collapseTsPeek(false);
      return;
    }
    cancelPeekTween();
    const anchor = event.target.closest('.sand-message-action-anchor');
    active = {
      transcript,
      anchor,
      target: event.target,
      row: anchor?.closest('.sand-transcript-row') || anchor?.parentElement || null,
      startX: touch.clientX,
      startY: touch.clientY,
      startAt: performance.now(),
      startPeek: currentPeek,
      mode: '', // 'reply' | 'peek'
      committed: false,
      thresholdReached: false,
      badge: null,
      replyAllowed: !!anchor,
      edgeCandidate: false,
    };
  }, { passive: true, capture: true });

  addEventListener('touchmove', event => {
    if (!active || event.touches.length !== 1) return;
    const touch = event.touches[0];
    const dx = touch.clientX - active.startX;
    const dy = touch.clientY - active.startY;
    if (!active.mode) {
      const canConsume = active.transcript
        ? canConsumeHorizontalSwipe(active.target, active.transcript, dx > 0 ? 'right' : 'left')
        : false;
      const nextMode = classifySwipeGesture({
        startX: active.edgeCandidate ? active.startX : EDGE_SWIPE_WIDTH_PX + 1,
        dx,
        dy,
        hasAnchor: !!active.anchor,
        canConsume,
      });
      if (nextMode === 'pending') return;
      if (nextMode === 'cancel') {
        if (currentPeek > 0) collapseTsPeek(true);
        active = null;
        return;
      }
      if (nextMode === 'edge-back') {
        if (currentPeek > 0) collapseTsPeek(true);
        active.mode = 'edge-back';
      } else if (nextMode === 'reply') {
        if (currentPeek > 0) collapseTsPeek(true);
        active.mode = 'reply';
        document.documentElement.classList.add('rokbot-swipe-probing');
        dispatchHoverEdge(active.anchor, 'pointerenter');
        const state = active;
        requestAnimationFrame(() => {
          if (active !== state || !state.anchor.isConnected) return;
          if (state.anchor.querySelector('.sand-message-hover-actions')) {
            state.replyAllowed = findReplyActionButton(state.anchor) != null;
            if (!state.replyAllowed && state.badge) state.badge.style.display = 'none';
          }
        });
        if (active.row) {
          const badge = document.createElement('span');
          badge.className = 'rokbot-swipe-reply-badge rokbot-swipe-reply-badge--active';
          badge.setAttribute('aria-hidden', 'true');
          badge.innerHTML = REPLY_SWIPE_ICON;
          active.row.appendChild(badge);
          active.badge = badge;
        }
      } else {
        active.mode = 'peek';
        currentHosts = resolvePeekHosts(active.transcript);
      }
    }

    if (active.mode === 'edge-back') {
      event.preventDefault();
      const dt = Math.max(1, performance.now() - active.startAt);
      const vx = dx / dt;
      const ready = dx >= SWIPE_TRIGGER_PX || (dx >= 36 && vx >= 0.35);
      if (ready && !active.thresholdReached) {
        active.thresholdReached = true;
        try { navigator.vibrate?.(10); } catch {}
      } else if (!ready) {
        active.thresholdReached = false;
      }
      active.committed = ready;
      return;
    }

    if (active.mode === 'peek') {
      event.preventDefault();
      const { peekPx } = timestampPeekAmount(dx - active.startPeek);
      applyTsPeek(currentHosts, peekPx);
      return;
    }

    if (!active.replyAllowed) return;
    event.preventDefault();
    const drag = swipeReplyDisplacement(dx);
    const progress = Math.min(1, Math.max(0, (dx - 6) / (SWIPE_TRIGGER_PX - 6)));
    active.anchor.classList.add('rokbot-swipe-dragging');
    active.anchor.style.setProperty('--rokbot-swipe-drag', `${drag.toFixed(1)}px`);
    const ready = dx >= SWIPE_TRIGGER_PX;
    if (active.badge) {
      active.badge.style.opacity = String(progress);
      active.badge.style.transform = `translateY(-50%) scale(${(0.55 + 0.45 * progress).toFixed(3)})`;
      active.badge.classList.toggle('rokbot-swipe-reply-badge--ready', ready);
    }
    if (ready && !active.thresholdReached) {
      active.thresholdReached = true;
      try { navigator.vibrate?.(10); } catch {}
    } else if (!ready) {
      active.thresholdReached = false;
    }
    active.committed = ready;
  }, { passive: false, capture: true });

  const finish = event => {
    if (!active) return;
    const state = active;
    active = null;
    if (state.mode === 'edge-back') {
      if (event.type === 'touchend' && state.committed) {
        phone.swipeSuppressedUntil = performance.now() + 250;
        mobileBack();
      }
      return;
    }
    if (state.mode === 'peek') {
      if (event.type === 'touchcancel' || currentPeek < TS_PEEK_HOLD_PX) {
        collapseTsPeek(event.type === 'touchcancel');
      } else {
        applyTsPeek(currentHosts, Math.max(currentPeek, TS_PEEK_OPEN_PX));
        peekTimer = setTimeout(() => { peekTimer = 0; collapseTsPeek(false); }, 1050);
      }
      return;
    }
    if (state.mode !== 'reply') {
      document.documentElement.classList.remove('rokbot-swipe-probing');
      return;
    }
    const committed = event.type === 'touchend' && state.committed && state.replyAllowed;
    clearReplyVisuals(state.anchor, state.badge, event.type === 'touchcancel');
    if (committed) {
      phone.swipeSuppressedUntil = performance.now() + 250;
      triggerSwipeReply(state.anchor);
    } else {
      dispatchHoverEdge(state.anchor, 'pointerleave');
      setTimeout(() => { if (!active) document.documentElement.classList.remove('rokbot-swipe-probing'); }, 16);
    }
  };

  addEventListener('touchend', finish, { passive: true, capture: true });
  addEventListener('touchcancel', finish, { passive: true, capture: true });
}

function findSwipeableBottomSheet(target) {
  if (!(target instanceof Element)) return null;
  const chooser = target.closest('.rokbot-chooser-sheet');
  if (chooser) return { el: chooser, kind: 'chooser' };
  const menu = target.closest('[data-component="menu-popup"], [data-component="select-popup"], .ui-menu:not(.ui-menu--virtualized)');
  if (menu) return { el: menu, kind: 'escape' };
  const dialog = target.closest('.ui-dialog, [data-component="base-dialog-popup"], [data-component="base-alert-dialog-popup"]');
  if (dialog && !dialog.classList.contains('sand-command-palette')
    && !dialog.querySelector('.sand-settings-layout, .sand-plugins-layout')) {
    return { el: dialog, kind: 'escape' };
  }
  return null;
}

function installSheetSwipeDismiss() {
  let drag = null;
  const isAtScrollTop = (target, root) => {
    for (let node = target; node && node !== root; node = node.parentElement) {
      if (node.scrollHeight - node.clientHeight > 2 && node.scrollTop > 1) return false;
    }
    return root.scrollTop <= 1;
  };
  addEventListener('touchstart', event => {
    drag = null;
    if (!isPhone() || event.touches.length !== 1 || !(event.target instanceof Element)) return;
    const sheet = findSwipeableBottomSheet(event.target);
    if (!sheet || !isAtScrollTop(event.target, sheet.el)) return;
    const touch = event.touches[0];
    drag = {
      ...sheet,
      startX: touch.clientX,
      startY: touch.clientY,
      startAt: performance.now(),
      dragging: false,
      dy: 0,
    };
  }, { passive: true, capture: true });

  addEventListener('touchmove', event => {
    if (!drag || event.touches.length !== 1) return;
    const touch = event.touches[0];
    const dx = touch.clientX - drag.startX;
    const dy = touch.clientY - drag.startY;
    if (!drag.dragging) {
      if (Math.max(Math.abs(dx), Math.abs(dy)) < SWIPE_SLOP_PX) return;
      if (dy <= 0 || dy <= Math.abs(dx) * 1.2) { drag = null; return; }
      drag.dragging = true;
      drag.el.style.transition = 'none';
    }
    event.preventDefault();
    drag.dy = Math.max(0, dy);
    drag.el.style.setProperty('--rokbot-sheet-drag', `${drag.dy.toFixed(1)}px`);
    drag.el.style.transform = `translate3d(0, ${drag.dy.toFixed(1)}px, 0)`;
  }, { passive: false, capture: true });

  const end = event => {
    if (!drag) return;
    const state = drag;
    drag = null;
    if (!state.dragging) return;
    const dt = Math.max(1, performance.now() - state.startAt);
    const velocityY = state.dy / dt;
    state.el.style.transition = '';
    state.el.style.removeProperty('--rokbot-sheet-drag');
    state.el.style.transform = '';
    if (event.type === 'touchend' && shouldDismissBottomSheet({ dy: state.dy, velocityY })) {
      if (state.kind === 'chooser') closeChooserSheet();
      else dispatchEscapeOn(state.el);
    }
  };
  addEventListener('touchend', end, { passive: true, capture: true });
  addEventListener('touchcancel', end, { passive: true, capture: true });
}

function installLongPressContextMenu() {
  let pending = null;
  const cancel = () => {
    if (!pending) return;
    clearTimeout(pending.timer);
    pending = null;
  };
  addEventListener('scroll', cancel, { passive: true, capture: true });
  addEventListener('touchstart', event => {
    cancel();
    if (!isPhone() || event.touches.length !== 1 || !(event.target instanceof Element)) return;
    const row = event.target.closest('.sand-agents-sidebar .sand-agent-item');
    const msg = !row ? event.target.closest('.sand-virtual-transcript .sand-message-action-anchor') : null;
    const target = row || msg;
    if (!target) return;
    if (msg && event.target.closest('button, a, input, textarea, [contenteditable="true"]')) return;
    const touch = event.touches[0];
    const startX = touch.clientX;
    const startY = touch.clientY;
    const timer = setTimeout(() => {
      pending = null;
      if (!target.isConnected) return;
      phone.longPressSuppressedUntil = performance.now() + 450;
      try { navigator.vibrate?.(10); } catch {}
      target.dispatchEvent(new MouseEvent('contextmenu', {
        bubbles: true, cancelable: true, button: 2, buttons: 2, clientX: startX, clientY: startY, view: window,
      }));
    }, LONG_PRESS_MS);
    pending = { startX, startY, timer };
  }, { passive: true, capture: true });

  addEventListener('touchmove', event => {
    if (!pending || event.touches.length !== 1) { cancel(); return; }
    const touch = event.touches[0];
    if (Math.hypot(touch.clientX - pending.startX, touch.clientY - pending.startY) > LONG_PRESS_MOVE_PX) cancel();
  }, { passive: true, capture: true });
  addEventListener('touchend', cancel, { passive: true, capture: true });
  addEventListener('touchcancel', cancel, { passive: true, capture: true });
}

function installImageViewerGestures() {
  const state = {
    viewer: null,
    scale: 1,
    tx: 0,
    ty: 0,
    mode: '', // 'pan' | 'dismiss' | 'pinch'
    startX: 0,
    startY: 0,
    startTx: 0,
    startTy: 0,
    startDist: 0,
    startScale: 1,
    startAt: 0,
    moved: false,
    lastTapAt: 0,
    lastTapX: 0,
    lastTapY: 0,
    singleTapTimer: 0,
  };

  const applyTransform = (viewer, img, animate = false) => {
    if (!img) return;
    img.style.transition = animate ? 'transform 220ms cubic-bezier(0.2, 0.8, 0.2, 1)' : 'none';
    img.style.transformOrigin = 'center center';
    img.style.transform = state.scale === 1 && state.tx === 0 && state.ty === 0
      ? ''
      : `translate3d(${state.tx.toFixed(1)}px, ${state.ty.toFixed(1)}px, 0) scale(${state.scale.toFixed(3)})`;
    viewer?.style.setProperty('--rokbot-viewer-scale', state.scale.toFixed(3));
    viewer?.style.setProperty('--rokbot-viewer-tx', `${state.tx.toFixed(1)}px`);
    viewer?.style.setProperty('--rokbot-viewer-ty', `${state.ty.toFixed(1)}px`);
  };

  const clampPan = (img, tx, ty, scale) => {
    if (!img || scale <= 1.02) return { tx: 0, ty: 0 };
    const rect = img.getBoundingClientRect();
    const baseW = rect.width / scale || innerWidth;
    const baseH = rect.height / scale || innerHeight;
    const maxX = Math.max(0, (baseW * scale - innerWidth) / 2);
    const maxY = Math.max(0, (baseH * scale - innerHeight) / 2);
    return {
      tx: Math.min(maxX, Math.max(-maxX, tx)),
      ty: Math.min(maxY, Math.max(-maxY, ty)),
    };
  };

  const reset = viewer => {
    state.scale = 1;
    state.tx = 0;
    state.ty = 0;
    if (viewer) {
      viewer.style.removeProperty('--rokbot-viewer-drag-y');
      viewer.style.transform = '';
      applyTransform(viewer, viewer.querySelector('.sand-media-viewer__image'), false);
    }
  };

  addEventListener('touchstart', event => {
    if (!isPhone() || !(event.target instanceof Element)) return;
    const viewer = event.target.closest('.sand-media-viewer');
    if (!viewer) {
      if (state.viewer) { state.viewer = null; reset(null); }
      return;
    }
    if (event.target.closest('.sand-media-viewer__top-bar, .sand-media-viewer__filmstrip')) return;
    if (state.viewer !== viewer) {
      state.viewer = viewer;
      reset(viewer);
    }
    const img = viewer.querySelector('.sand-media-viewer__image');
    if (event.touches.length === 2) {
      clearTimeout(state.singleTapTimer);
      const [a, b] = event.touches;
      state.mode = 'pinch';
      state.startDist = Math.max(1, Math.hypot(b.clientX - a.clientX, b.clientY - a.clientY));
      state.startScale = state.scale;
      state.moved = true;
      return;
    }
    if (event.touches.length === 1) {
      const t = event.touches[0];
      state.startX = t.clientX;
      state.startY = t.clientY;
      state.startTx = state.tx;
      state.startTy = state.ty;
      state.startAt = performance.now();
      state.moved = false;
      state.mode = state.scale > 1.05 ? 'pan' : 'dismiss';
      if (img) img.style.transition = 'none';
    }
  }, { passive: true, capture: true });

  addEventListener('touchmove', event => {
    if (!state.viewer || !state.viewer.isConnected) return;
    const img = state.viewer.querySelector('.sand-media-viewer__image');
    if (state.mode === 'pinch' && event.touches.length === 2) {
      event.preventDefault();
      const [a, b] = event.touches;
      const dist = Math.hypot(b.clientX - a.clientX, b.clientY - a.clientY);
      state.scale = clampImageViewerZoom(state.startScale * (dist / state.startDist));
      const clamped = clampPan(img, state.tx, state.ty, state.scale);
      state.tx = clamped.tx;
      state.ty = clamped.ty;
      applyTransform(state.viewer, img, false);
      return;
    }
    if (event.touches.length !== 1 || !state.mode) return;
    const t = event.touches[0];
    const dx = t.clientX - state.startX;
    const dy = t.clientY - state.startY;
    if (Math.max(Math.abs(dx), Math.abs(dy)) > 6) state.moved = true;
    if (state.mode === 'pan') {
      event.preventDefault();
      const clamped = clampPan(img, state.startTx + dx, state.startTy + dy, state.scale);
      state.tx = clamped.tx;
      state.ty = clamped.ty;
      applyTransform(state.viewer, img, false);
      return;
    }
    if (state.mode === 'dismiss' && dy > 8 && dy > Math.abs(dx) * 1.1) {
      event.preventDefault();
      state.viewer.style.transition = 'none';
      state.viewer.style.setProperty('--rokbot-viewer-drag-y', `${dy.toFixed(1)}px`);
      state.viewer.style.transform = `translate3d(0, ${dy.toFixed(1)}px, 0)`;
    }
  }, { passive: false, capture: true });

  addEventListener('touchend', event => {
    if (!state.viewer || !state.viewer.isConnected) { state.mode = ''; return; }
    const viewer = state.viewer;
    const img = viewer.querySelector('.sand-media-viewer__image');
    if (state.mode === 'pinch' && event.touches.length < 2) {
      state.mode = '';
      if (state.scale <= 1.05) {
        state.scale = 1;
        state.tx = 0;
        state.ty = 0;
        applyTransform(viewer, img, true);
      }
      return;
    }
    if (state.mode === 'dismiss' && state.moved) {
      const dragY = Number.parseFloat(viewer.style.getPropertyValue('--rokbot-viewer-drag-y') || '0') || 0;
      const dt = Math.max(1, performance.now() - state.startAt);
      const vy = dragY / dt;
      viewer.style.transition = 'transform 200ms ease';
      viewer.style.removeProperty('--rokbot-viewer-drag-y');
      viewer.style.transform = '';
      state.mode = '';
      if (shouldDismissBottomSheet({ dy: dragY, velocityY: vy, threshold: 90 })) {
        viewer.querySelector('.sand-media-viewer__close')?.click();
      }
      return;
    }
    if (!state.moved && (state.mode === 'dismiss' || state.mode === 'pan')) {
      const now = performance.now();
      const isDouble = now - state.lastTapAt < 300
        && Math.hypot(state.startX - state.lastTapX, state.startY - state.lastTapY) < 28;
      if (isDouble) {
        clearTimeout(state.singleTapTimer);
        state.lastTapAt = 0;
        state.scale = computeDoubleTapScale(state.scale);
        state.tx = 0;
        state.ty = 0;
        applyTransform(viewer, img, true);
      } else {
        state.lastTapAt = now;
        state.lastTapX = state.startX;
        state.lastTapY = state.startY;
        state.singleTapTimer = setTimeout(() => {
          if (!viewer.isConnected) return;
          if (viewer.getAttribute('data-chrome-hidden') === 'true') viewer.removeAttribute('data-chrome-hidden');
          else viewer.setAttribute('data-chrome-hidden', 'true');
        }, 260);
      }
    }
    state.mode = '';
  }, { passive: true, capture: true });
}

function installPhone() {
  phone.query = matchMedia(PHONE_QUERY);
  const apply = () => {
    document.documentElement.classList.toggle('rokbot-phone', phone.query.matches);
    setScreen(phone.screen);
    if (!phone.query.matches) closeChooserSheet();
    syncSettingsHub();
  };
  phone.query.addEventListener('change', apply);
  apply();
  installMessageSwipeReply();
  installSheetSwipeDismiss();
  installLongPressContextMenu();
  installImageViewerGestures();

  addEventListener('keydown', event => {
    if (!isPhone() || event.key !== 'Escape') return;
    if (phone.chooserEl && phone.chooserEl.isConnected) {
      event.preventDefault();
      event.stopPropagation();
      event.stopImmediatePropagation();
      closeChooserSheet();
      return;
    }
    const settingsLayout = document.querySelector('.sand-settings-layout');
    if (settingsLayout && phone.settingsView === 'subpage') {
      const settingsDialog = settingsLayout.closest('[role="dialog"], [data-component="base-dialog-popup"]');
      const innerPopup = [...document.querySelectorAll('[role="alertdialog"], [role="menu"], [role="listbox"], [data-radix-popper-content-wrapper]')]
        .some(el => isVisibleEl(el) && el !== settingsDialog && !(settingsDialog && el.contains(settingsDialog)));
      if (!innerPopup) {
        event.preventDefault();
        event.stopPropagation();
        event.stopImmediatePropagation();
        phone.settingsView = 'hub';
        syncSettingsHub();
      }
    }
  }, true);

  addEventListener('click', event => {
    if (!isPhone() || !(event.target instanceof Element)) return;
    if (!phone.bypassCapture && (phone.swipeSuppressedUntil > performance.now() || phone.longPressSuppressedUntil > performance.now())) {
      if (event.target.closest('.sand-virtual-transcript, .sand-agents-sidebar .sand-agent-item')) {
        event.preventDefault();
        event.stopPropagation();
        return;
      }
    }
    if (!phone.bypassCapture) {
      const newBotBtn = event.target.closest('.sand-agents-sidebar__new-actions button');
      if (isHeaderNewBotButton(newBotBtn)) {
        event.preventDefault();
        event.stopPropagation();
        event.stopImmediatePropagation();
        openChooserSheet(newBotBtn);
        return;
      }
    }
    if (event.target.closest('.sand-chat-header__identity')) {
      phone.infoMode = 'profile';
      phone.libraryDialogSeen = false;
      requestAnimationFrame(renderBotProfile);
    }
    if (phone.infoOpen && phone.infoMode === 'profile') {
      const renameItem = event.target.closest('[role="menuitem"]');
      if (renameItem && /rename|重命名/i.test(renameItem.textContent || '')) {
        event.preventDefault();
        event.stopPropagation();
        const menuTarget = renameItem.closest('[role="menu"], [data-component="menu-popup"]') || document.activeElement || document;
        dispatchEscapeOn(menuTarget);
        openInfoSubpage('edit', { focusName: true });
        return;
      }
    }
    if (!phone.bypassCapture && (phone.infoMode === 'routines' || phone.infoMode === 'computer')
      && event.target.closest('.sand-info-pane__top:not(:has(.sand-info-pane__back)) .sand-info-pane__actions > button:not(:last-child)')) {
      // The gear on the Routines / Computer page opens the Bot's Settings; Back returns here.
      phone.infoReturn = phone.infoMode;
      phone.infoMode = 'edit';
      syncSubpageClasses();
      return;
    }
    if (!phone.bypassCapture && phone.infoMode !== 'profile') {
      const subpageBack = event.target.closest('.sand-info-pane__back button')
        || event.target.closest('.sand-info-pane__actions button[aria-label*="关闭" i], .sand-info-pane__actions button[aria-label*="Close" i]')
        || event.target.closest('.sand-info-pane__top:not(:has(.sand-info-pane__back)) .sand-info-pane__actions > button:last-child');
      if (subpageBack) {
        event.preventDefault();
        event.stopPropagation();
        event.stopImmediatePropagation();
        popBotSubpageToHub();
        return;
      }
    }
    // "Create" in the new Bot sheet: the new Bot's conversation opens once the Host has made it.
    if (event.target.closest('.sand-create-bot-dialog > :last-child > button[data-variant="primary"]'))
      phone.creatingAt = performance.now();
    // A Bot opened from the list or from search shows its conversation.
    if (event.target.closest('.sand-agents-sidebar .sand-agent-item')
      || event.target.closest('.sand-command-palette [role="option"]')?.querySelector('.sand-kit-base-avatar, .sand-grok-bot-mark'))
      setScreen('chat');
  }, true);
  for (const type of ['pointerup', 'keydown'])
    addEventListener(type, () => { phone.interactedAt = performance.now(); }, true);
  addEventListener('pointerdown', event => {
    if (event.target instanceof Element && event.target.closest('textarea, input, [contenteditable="true"]'))
      phone.fieldPointerAt = performance.now();
  }, true);
  // Opening a conversation should not raise the keyboard: the desktop interface focuses the
  // message field when a Bot is selected. A tap on the field itself still focuses it.
  addEventListener('focusin', event => {
    if (!isPhone() || phone.screen !== 'chat' || !(event.target instanceof HTMLElement)) return;
    if (!event.target.closest('.sand-chat') || !event.target.matches('textarea, input, [contenteditable="true"]')) return;
    const now = performance.now();
    if (now - phone.shownAt < 800 && now - phone.fieldPointerAt > 800) event.target.blur();
  }, true);
}

export function installLayoutFixes() {
  let scheduled = false;
  installPhone();
  // The desktop interface hands focus back to the message field, for example after the
  // large computer view closes. Under the pane layer that field is out of sight, and on a
  // phone a focused field also raises the keyboard; so nothing covered keeps the focus.
  const releaseCoveredFocus = () => {
    const active = document.activeElement;
    if (active instanceof HTMLElement && active.closest('.sand-chat') && paneLayerOpen()) active.blur();
  };
  const run = () => {
    scheduled = false;
    fitAttachmentFrames();
    // Enter sends the message, as on the desktop; the on-screen keyboard labels the key that way.
    const prompt = document.querySelector('.sand-prompt-form [contenteditable="true"]');
    if (prompt && prompt.getAttribute('enterkeyhint') !== 'send') prompt.setAttribute('enterkeyhint', 'send');
    // android.css moves the details pane layer aside while the large computer view is open.
    document.documentElement.classList.toggle('rokbot-computer-stage', computerStageOpen());
    releaseCoveredFocus();
    updatePhone();
  };
  const schedule = () => { if (!scheduled) { scheduled = true; requestAnimationFrame(run); } };
  new MutationObserver(mutations => {
    for (const m of mutations) {
      if (m.attributeName === 'data-open' && m.target instanceof Element && m.target.classList.contains('sand-info-pane')) {
        if (m.target.getAttribute('data-open') !== 'true') {
          phone.infoOpen = false;
          phone.infoMode = 'profile';
          phone.libraryDialogSeen = false;
        }
      }
    }
    if (mutations.every(m => m.target instanceof Element && m.target.closest('.rokbot-bot-profile, .rokbot-settings-hub, .rokbot-settings-subpage-bar, .rokbot-chooser-backdrop, .rokbot-chat-more-btn, .rokbot-search-cancel, .rokbot-viewer-counter, .rokbot-agent-active-dot'))) return;
    schedule();
  }).observe(document.documentElement,
    { childList: true, subtree: true, attributes: true, attributeFilter: ['style', 'class', 'aria-current', 'data-open', 'title'] });
  addEventListener('rokbot-local:open-settings-target', event => {
    if (!isPhone()) return;
    const detail = event?.detail;
    if (!detail || typeof detail !== 'object') return;
    phone.pendingSettingsTarget = { ...detail, at: Date.now() };
    if (document.querySelector('.sand-settings-layout')) {
      syncSettingsHub();
    }
  });
  addEventListener('resize', schedule);
  addEventListener('focusin', schedule, true);
  schedule();
}
