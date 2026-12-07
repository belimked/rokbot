// Settings dialog grouping for the Web client and the desktop apps.
//
// The official settings dialog lists its top-level entries in a flat `nav.sand-settings-nav`
// (and in newer releases packs Account, Appearance, Notifications, Models, Usage, Voice, System
// and Migration together inside one long General pane). This module keeps every official nav
// button and settings panel mounted (React keeps all state and handlers intact), hides the flat
// nav buttons, and renders a grouped functional navigation following the Android settings menu:
//   - 通用与外观 (General & appearance): 常规/账户/外观/语言/系统 + 输入建议
//   - 通知 (Notifications): 通知声音与通知偏好
//   - 模型与用量 (Models & usage): 模型配置、用量
//   - 电脑与连接 (Computers): 电脑、消息、已连接应用
//   - 数据与迁移 (Data & migration): 数据迁移、数据共享、保险库、权限
//   - 关于 (About): 更新、关于
//
// In both layouts (flat multi-tab nav OR consolidated General pane with <section> blocks),
// clicking any group or item activates the real official tab and displays its real settings
// content directly in `.sand-settings-panel` without deleting or altering any setting.
// Pure helpers (catalog, groupOf, classifyGeneralSection, overflows) have no DOM dependency.
(function (root, factory) {
  const api = factory();
  if (typeof module === 'object' && module && module.exports) module.exports = api;
  if (root && typeof root === 'object') root.RokBotSettingsNav = api;
})(typeof globalThis !== 'undefined' ? globalThis : this, function () {
  'use strict';

  // Upstream compound section keys; matched by the suffix after the brand prefix.
  const LEGACY_SUFFIXES = ['bot-usage', 'bot-updates'];
  function officialKey(key) {
    for (const suffix of LEGACY_SUFFIXES) if (key.endsWith(`-${suffix}`)) return suffix;
    return key;
  }

  // Pages outside the official nav list (输入建议 added by composer-assist.cjs, grouped inside 通用与外观).
  const PAGE_KEYS = [];
  const PAGE_LABELS = {};

  const GROUP_ORDER = ['general', 'notifications', 'models', 'computer', 'data', 'about'];
  const GROUP_LABELS = {
    general: { zh: '通用与外观', en: 'General & appearance' },
    notifications: { zh: '通知', en: 'Notifications' },
    models: { zh: '模型与用量', en: 'Models & usage' },
    computer: { zh: '电脑与连接', en: 'Computers' },
    data: { zh: '数据与迁移', en: 'Data & migration' },
    about: { zh: '关于', en: 'About' },
  };
  const GROUP_ICONS = {
    general: 'sliders', notifications: 'bell', models: 'cpu', computer: 'monitor', data: 'database', about: 'info',
  };
  const VIRTUAL_SECTIONS = [
    { id: 'notifications', group: 'notifications', label: { zh: '通知', en: 'Notifications' } },
    { id: 'model', group: 'models', label: { zh: '模型配置', en: 'Models' } },
    { id: 'usage', group: 'models', label: { zh: '模型用量', en: 'Usage' } },
    { id: 'data', group: 'data', label: { zh: '数据与迁移', en: 'Data & migration' } },
  ];
  const VIRTUAL_SECTION_MAP = new Map(VIRTUAL_SECTIONS.map(entry => [entry.id, entry]));

  // Preferred order inside a group.
  const SECTION_ORDER = [
    'general', 'account', 'connection', 'appearance', 'theme', 'accent', 'avatar-style', 'list-arrangement',
    'bot', 'bot-color', 'language', 'timezone', 'voice', 'spell-check',
    'microphone', 'network-debugger', 'hardware-acceleration', 'security', 'passkeys', 'security-keys',
    'selfie', 'input-suggestions',
    'notifications', 'notification-sound-enabled', 'notification-sound', 'proactive-interaction',
    'model', 'usage-and-billing', 'usage', 'plan', 'manage-plan', 'personal-usage', 'usage-limits', 'on-demand',
    'billing', 'usage-breakdown', 'bot-usage', 'cancel-trial', 'usage-resets', 'additional-usage', 'my-plan',
    'computer', 'remote-desktop', 'your-computer', 'computers', 'manage-devices', 'computer-use', 'bot-computer', 'computer-status',
    'local-execution', 'egress', 'integrations', 'connected-apps', 'messages', 'messages-send',
    'messages-send-without-asking', 'messages-allowed-recipients', 'update-computer', 'reset-computer',
    'migrate', 'data-sharing', 'import-memory', 'vault', 'permissions', 'threads', 'linked-numbers', 'contacts',
    'reference-photos', 'auto-review', 'auto-review-rules', 'team-bot-link-previews', 'always-ask-rules',
    'allow-without-asking-rules',
    'update-status', 'updates', 'rokbot-updates', 'update-channel', 'automatic-updates', 'bot-updates', 'system', 'about',
  ];

  const GROUP_KEYS = {
    general: [
      'general', 'account', 'connection', 'appearance', 'theme', 'accent', 'avatar-style', 'list-arrangement',
      'bot', 'bot-color', 'language', 'timezone', 'voice', 'spell-check',
      'microphone', 'network-debugger', 'hardware-acceleration', 'hardware-acceleration-restart', 'security',
      'passkeys', 'security-keys', 'selfie', 'input-suggestions',
    ],
    notifications: ['notifications', 'notification-sound-enabled', 'notification-sound', 'proactive-interaction'],
    models: [
      'model', 'usage-and-billing', 'usage', 'plan', 'manage-plan', 'personal-usage', 'usage-limits',
      'additional-usage', 'my-plan', 'on-demand', 'billing', 'usage-breakdown', 'bot-usage',
      'cancel-trial', 'usage-resets',
    ],
    computer: [
      'computer', 'remote-desktop', 'your-computer', 'computers', 'manage-devices', 'computer-use', 'bot-computer',
      'computer-status', 'local-execution', 'egress', 'integrations', 'connected-apps', 'messages',
      'messages-send', 'messages-send-without-asking', 'messages-allowed-recipients', 'update-computer',
      'reset-computer',
    ],
    data: [
      'migrate', 'vault', 'permissions', 'data-sharing', 'import-memory', 'threads', 'linked-numbers', 'contacts',
      'reference-photos', 'auto-review', 'auto-review-rules', 'team-bot-link-previews', 'always-ask-rules',
      'allow-without-asking-rules', 'team-bot-connector-preferences', 'team-bot-connector-shared-space-allowlist',
    ],
    about: [
      'update-status', 'updates', 'rokbot-updates', 'update-channel', 'automatic-updates', 'bot-updates', 'system', 'about',
    ],
  };

  const GROUP_LABEL_PATTERNS = [
    ['general', /^(常规|常規|通用|一般|general)$/i],
    ['general', /^(账户|帳戶|账号|帳號|account)$/i],
    ['general', /^(外观|外觀|appearance|theme)$/i],
    ['general', /^(语言|語言|language)$/i],
    ['general', /^(机器人|機器人|bot)$/i],
    ['general', /^(系统|系統|system)$/i],
    ['notifications', /^(通知|通知声音|通知聲音|notifications?)$/i],
    ['models', /^(模型|模型配置|model|models|model settings?)$/i],
    ['models', /^(使用情况|使用情況|使用情况和账单|用量|用量与账单|usage|usage and billing|usage & billing)$/i],
    ['computer', /^(电脑|電腦|computer|computers)$/i],
    ['computer', /^(消息|集成|已连接应用|已連接應用|integrations?|messaging|connected apps?)$/i],
    ['computer', /^(本地执行|本地執行|local execution)$/i],
    ['data', /^(数据|資料|data|data sharing|数据共享)$/i],
    ['data', /^(迁移|数据迁移|資料移轉|migration|data migration|migrate)$/i],
    ['data', /^(保险库|保險庫|vault)$/i],
    ['data', /^(权限|權限|permissions?)$/i],
    ['about', /^(关于|關於|about)$/i],
    ['about', /^(更新|应用更新|检查更新|updates?|app updates?|check for updates)$/i],
  ];

  // Icons in the style of the official nav glyphs (15px, stroke follows currentColor).
  const ICON = body => '<svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" '
    + 'stroke-width="1.5" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">' + body + '</svg>';
  const GROUP_ICON_SVG = {
    general: ICON('<path d="M4 6h10M18 6h2M4 12h4M12 12h8M4 18h12M20 18h0"/><circle cx="16" cy="6" r="2"/><circle cx="10" cy="12" r="2"/><circle cx="18" cy="18" r="2"/>'),
    notifications: ICON('<path d="M18 8a6 6 0 1 0-12 0c0 7-3 9-3 9h18s-3-2-3-9"/><path d="M13.7 21a2 2 0 0 1-3.4 0"/>'),
    models: ICON('<rect x="6" y="6" width="12" height="12" rx="2"/><path d="M9 2v4M15 2v4M9 18v4M15 18v4M2 9h4M2 15h4M18 9h4M18 15h4"/>'),
    computer: ICON('<rect x="3" y="4" width="18" height="12" rx="2"/><path d="M8 20h8M12 16v4"/>'),
    data: ICON('<ellipse cx="12" cy="5" rx="8" ry="3"/><path d="M4 5v14c0 1.7 3.6 3 8 3s8-1.3 8-3V5"/><path d="M4 12c0 1.7 3.6 3 8 3s8-1.3 8-3"/>'),
    about: ICON('<circle cx="12" cy="12" r="9"/><path d="M12 11v5"/><path d="M12 8h.01"/>'),
    'input-suggestions': ICON('<path d="M20 12.5a7.5 7.5 0 0 1-11.06 6.6L4 20.5l1.4-4.5A7.5 7.5 0 1 1 20 12.5z"/><path d="M12.5 8.6l.75 1.95 1.95.75-1.95.75-.75 1.95-.75-1.95-1.95-.75 1.95-.75z"/>'),
  };

  function isZh(lang) {
    return /^zh\b/i.test(String(lang || ''));
  }

  function labelOf(group, lang) {
    const entry = GROUP_LABELS[group] || PAGE_LABELS[group];
    return entry ? (isZh(lang) ? entry.zh : entry.en) : group;
  }

  function composedText(el) {
    return (el?.textContent || '').replace(/\s+/g, ' ').trim();
  }

  /**
   * Stable key for an official nav button.
   * Official React 1.3.x only sets `aria-controls="sand-settings-panel-<key>"` on the currently
   * active tab, so once resolved we normalize known labels to canonical keys where possible and
   * fall back to `label:<text>`.
   */
  const LABEL_TO_KEY = [
    [/^(常规|常規|通用|一般|general)$/i, 'general'],
    [/^(电脑|電腦|computer|computers)$/i, 'computer'],
    [/^(更新|应用更新|检查更新|updates?|app updates?)$/i, 'updates'],
    [/^(使用情况|使用情況|使用情况和账单|用量|用量与账单|usage|usage and billing|usage & billing)$/i, 'usage'],
    [/^(保险库|保險庫|vault)$/i, 'vault'],
    [/^(权限|權限|permissions?)$/i, 'permissions'],
    [/^(消息|集成|integrations?|messaging)$/i, 'integrations'],
    [/^(已连接应用|已連接應用|connected apps?)$/i, 'connected-apps'],
    [/^(通知|notifications?)$/i, 'notifications'],
    [/^(模型|模型配置|model|models|model settings?)$/i, 'model'],
    [/^(输入建议|輸入建議|input suggestions)$/i, 'input-suggestions'],
    [/^(主动互动|主動互動|proactive|proactive interactions?)$/i, 'proactive-interaction'],
    [/^(关于|關於|about)$/i, 'about'],
  ];

  function sectionKey(el) {
    if (!el) return '';
    if (el.getAttribute?.('data-rokbot-suggestions-nav') === '1') return 'input-suggestions';
    if (el.getAttribute?.('data-rokbot-proactive-nav') === '1') return 'proactive-interaction';
    if (el.getAttribute?.('data-rokbot-about-nav') === '1') return 'about';
    const controls = el.getAttribute?.('aria-controls') || '';
    const match = /^sand-settings-panel-(.+)$/.exec(controls);
    if (match) return match[1];
    const text = composedText(el).toLowerCase().replace(/\s*[:：]$/, '');
    if (!text) return '';
    for (const [pattern, key] of LABEL_TO_KEY) if (pattern.test(text)) return key;
    return `label:${text}`;
  }

  /** The functional group an official section key belongs to (never drops an unknown key). */
  function groupOf(rawKey) {
    const key = officialKey(String(rawKey || '').toLowerCase());
    if (!key) return 'general';
    if (key === 'input-suggestions') return 'general';
    for (const group of GROUP_ORDER) if ((GROUP_KEYS[group] || []).includes(key)) return group;
    if (key.startsWith('label:')) {
      const text = key.slice(6);
      if (/^(输入建议|輸入建議|input suggestions)$/i.test(text)) return 'general';
      for (const [group, pattern] of GROUP_LABEL_PATTERNS) if (pattern.test(text)) return group;
      return 'general';
    }
    if (/^usage|^plan$|^personal-usage|^bot-usage$|^billing/.test(key)) return 'models';
    if (/^update|updates$|^bot-updates$/.test(key)) return 'about';
    if (/^notification/.test(key)) return 'notifications';
    if (/^(computer|computers|messages|your-computer|local-execution|egress|integrations|connected-apps)/.test(key)) return 'computer';
    if (/^(migrate|vault|permissions|data|import-memory|threads|contacts|linked-numbers|auto-review|always-ask|allow-without)/.test(key)) return 'data';
    if (/^model/.test(key)) return 'models';
    return 'general';
  }

  /** The group of a standalone injected page (if any), or null. */
  function pageGroupOf(key) {
    const raw = String(key || '');
    const text = raw.startsWith('label:') ? raw.slice(6) : '';
    for (const [pattern, group] of PAGE_KEYS) if (pattern.test(text)) return group;
    return null;
  }

  /**
   * Classifies a `<section>` inside the consolidated General settings pane (`.sand-settings-general`
   * or `.sand-settings-pane`) into its virtual sub-section (`'general' | 'notifications' | 'model' | 'usage' | 'data'`).
   * Unknown sections default to `'general'` so no setting is ever hidden or lost.
   */
  function classifyGeneralSection(input) {
    if (!input) return 'general';
    const explicit = input.getAttribute?.('data-rokbot-section') || input.dataset?.rokbotSection || '';
    if (explicit === 'model' || explicit === 'usage' || explicit === 'notifications' || explicit === 'data' || explicit === 'general') {
      return explicit;
    }
    // Accept either a DOM Element or a plain descriptor `{ heading, id, isMigrate, anchors }` for unit tests.
    const isMigrate = Boolean(
      input.isMigrate
      || input.getAttribute?.('data-rokbot-migrate-settings') === '1'
      || input.querySelector?.('[data-rokbot-migrate-settings]'),
    );
    if (isMigrate) return 'data';

    const anchors = Array.isArray(input.anchors) ? input.anchors : [];
    const ids = [];
    if (typeof input.id === 'string' && input.id) ids.push(input.id);
    if (typeof input.getAttribute === 'function') {
      const elId = input.getAttribute('id');
      if (elId) ids.push(elId);
      for (const node of input.querySelectorAll?.('[id^="sand-setting-"], [data-setting-anchor], [data-rokbot-section]') ?? []) {
        const secAttr = node.getAttribute?.('data-rokbot-section');
        if (secAttr === 'model' || secAttr === 'usage' || secAttr === 'notifications' || secAttr === 'data') return secAttr;
        const nid = node.getAttribute?.('id');
        const anchor = node.getAttribute?.('data-setting-anchor');
        if (nid) ids.push(nid.replace(/^sand-setting-/, ''));
        if (anchor) ids.push(anchor);
      }
    }
    const allIds = [...anchors, ...ids].map(v => String(v || '').toLowerCase());
    for (const id of allIds) {
      if (/^notification/.test(id)) return 'notifications';
      if (/^model/.test(id)) return 'model';
      if (/^(usage|plan|billing)/.test(id)) return 'usage';
      if (/^(data-sharing|import-memory|migrate|vault|auto-review|permissions)/.test(id)) return 'data';
    }

    let heading = typeof input.heading === 'string' ? input.heading : '';
    if (!heading && typeof input.querySelector === 'function') {
      const h = input.querySelector('h3, h2, .rokbot-sug-settings__heading');
      heading = composedText(h);
    }
    const text = heading.trim();
    if (/^(通知|通知声音|通知聲音|notifications?)/i.test(text)) return 'notifications';
    if (/^(对话模型|對話模型|模型配置|模型|chat models?|models?|model settings?)/i.test(text)) return 'model';
    if (/^(模型用量|用量|使用情况|使用情況|usage)/i.test(text)) return 'usage';
    if (/^(迁移|数据迁移|資料移轉|数据共享|导入记忆|導入記憶|数据|資料|migration|data migration|data sharing|import memory|privacy|data)/i.test(text)) return 'data';
    return 'general';
  }

  function rankOf(rawKey) {
    const index = SECTION_ORDER.indexOf(officialKey(String(rawKey || '')));
    return index < 0 ? SECTION_ORDER.length : index;
  }

  // Non-section header labels that should not become nav rows (note: 常规/通用/general IS a real tab!).
  const FOREIGN = /^(设置|設定|settings?|options?|选项|選項|分区|分區|sections?)$/i;

  /**
   * Groups official nav rows by function.
   * `items`: [{ key, text }] in official order.
   * Returns [{ group, label, rows: [key...] }] in GROUP_ORDER (with standalone pages first); empty groups omitted.
   */
  function catalog(items = [], { label = false } = {}) {
    const buckets = new Map();
    const rank = new Map();
    items.forEach((item, index) => {
      const key = item && item.key ? String(item.key) : '';
      const text = (item && item.text ? String(item.text) : '').trim().toLowerCase();
      if (FOREIGN.test(text)) return;
      if (key.startsWith('label:') && FOREIGN.test(key.slice(6))) return;
      const group = pageGroupOf(key) || groupOf(key);
      if (!buckets.has(group)) { buckets.set(group, []); rank.set(group, []); }
      buckets.get(group).push(key);
      rank.get(group).push([rankOf(key), index]);
    });
    const ordered = [...Object.keys(PAGE_LABELS).filter(group => buckets.has(group)), ...GROUP_ORDER];
    return ordered.filter(group => buckets.has(group)).map(group => {
      const keys = buckets.get(group);
      const order = rank.get(group);
      const sorted = keys
        .map((key, i) => ({ key, rank: order[i] }))
        .sort((a, b) => (a.rank[0] - b.rank[0]) || (a.rank[1] - b.rank[1]))
        .map(entry => entry.key);
      return { group, label: labelOf(group, label), rows: sorted };
    });
  }

  /** Floating-point-safe vertical overflow check: true when content exceeds its scroll viewport. */
  function overflows(metrics) {
    if (!metrics) return false;
    const { clientHeight = 0, scrollHeight = 0 } = metrics;
    return scrollHeight - clientHeight > 1;
  }

  // ---- DOM ------------------------------------------------------------------------------------

  const STYLE_ID = 'rokbot-settings-nav-style';
  const STYLE = `
/* Keep the official settings panel and all its controls visible; only replace the flat left
   navigation with the grouped list while keeping official nav buttons mounted for React. */
.rokbot-settings-grouped .sand-settings-nav {
  overflow-y: auto !important;
  overscroll-behavior: contain;
}
.rokbot-settings-nav-host {
  display: flex;
  flex-direction: column;
  flex: 1 1 auto;
  min-height: 0;
  width: 100%;
}
.rokbot-settings-nav-list {
  display: flex;
  flex-direction: column;
  gap: 2px;
  width: 100%;
  padding: 0;
}
.rokbot-settings-nav-list__section {
  display: flex;
  flex-direction: column;
  gap: 1px;
  margin-top: 10px;
}
.rokbot-settings-nav-list__section:first-child {
  margin-top: 0;
}
.rokbot-settings-nav-list__group {
  display: flex;
  align-items: center;
  gap: 9px;
  width: 100%;
  min-height: 28px;
  padding: 5px 9px;
  border: 0;
  border-radius: 8px;
  background: transparent;
  color: var(--sand-text-secondary, color-mix(in srgb, currentColor 68%, transparent));
  font-family: inherit;
  font-size: var(--sand-font-size-xs, 12px);
  line-height: var(--sand-line-height-xs, 16px);
  font-weight: var(--sand-font-weight-medium, 500);
  letter-spacing: 0.01em;
  text-align: left;
  cursor: pointer;
  transition: background-color 120ms ease, color 120ms ease;
}
.rokbot-settings-nav-list__group:hover {
  background: var(--sand-bg-secondary, color-mix(in srgb, currentColor 5%, transparent));
  color: var(--sand-text-primary, inherit);
}
.rokbot-settings-nav-list__group[aria-current="page"] {
  color: var(--sand-text-primary, inherit);
}
.rokbot-settings-nav-list__icon {
  display: inline-flex;
  align-items: center;
  justify-content: center;
  flex: none;
  width: 15px;
  height: 15px;
  color: var(--sand-icon-secondary, currentColor);
}
.rokbot-settings-nav-list__group:hover .rokbot-settings-nav-list__icon,
.rokbot-settings-nav-list__group[aria-current="page"] .rokbot-settings-nav-list__icon {
  color: var(--sand-icon-primary, currentColor);
}
.rokbot-settings-nav-list__label {
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
  flex: 1 1 auto;
  min-width: 0;
}
.rokbot-settings-nav-list__count {
  font-size: var(--sand-font-size-xxs, 11px);
  line-height: var(--sand-line-height-xxs, 16px);
  font-weight: 400;
  color: var(--sand-text-quaternary, color-mix(in srgb, currentColor 42%, transparent));
  font-variant-numeric: tabular-nums;
  flex: none;
}
.rokbot-settings-nav-list__row {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 9px;
  width: 100%;
  min-height: 32px;
  padding: 7px 9px 7px 33px;
  border: 0;
  border-radius: 8px;
  background: transparent;
  color: var(--sand-text-primary, inherit);
  font-family: inherit;
  font-size: var(--cursor-font-size-base, 13px);
  line-height: var(--cursor-line-height-base, 18px);
  font-weight: var(--sand-font-weight-regular, 400);
  text-align: left;
  cursor: pointer;
  transition: background-color 120ms ease, color 120ms ease;
}
.rokbot-settings-nav-list__row:hover {
  background: var(--sand-bg-secondary, color-mix(in srgb, currentColor 6%, transparent));
}
.rokbot-settings-nav-list__row[aria-current="page"],
.rokbot-settings-nav-list__row[data-active="true"] {
  background: var(--sand-bg-active, color-mix(in srgb, currentColor 8%, transparent));
  color: var(--sand-text-primary, inherit);
}
.rokbot-settings-nav-list__group:focus-visible,
.rokbot-settings-nav-list__row:focus-visible {
  outline: 2px solid var(--sand-border-focus-primary, #1e86fc);
  outline-offset: -2px;
}
.rokbot-settings-nav-list__row--direct {
  padding-inline-start: 9px;
}
.rokbot-settings-nav-list__row-text {
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
  flex: 1 1 auto;
  min-width: 0;
}
.rokbot-settings-nav-list__row-icon {
  display: inline-flex;
  align-items: center;
  justify-content: center;
  flex: none;
  width: 15px;
  height: 15px;
  color: var(--sand-icon-primary, currentColor);
}
/* General-pane section filtering when a functional group (通知 / 模型与用量 / 数据与迁移 / 通用与外观) is chosen. */
[data-rokbot-section-hidden="1"] {
  display: none !important;
}
@media (max-width: 700px) {
  html.rokbot-android .rokbot-settings-nav-host,
  html.rokbot-android .rokbot-settings-nav-list,
  html.rokbot-android .rokbot-settings-nav-list__section {
    flex-direction: row !important;
    align-items: center !important;
    width: auto !important;
    margin-top: 0 !important;
    padding: 0 !important;
    gap: 4px !important;
  }
  html.rokbot-android .rokbot-settings-nav-list__group {
    display: none !important;
  }
  html.rokbot-android .rokbot-settings-nav-list__row {
    width: auto !important;
    padding: 0 12px !important;
    min-height: 36px !important;
    white-space: nowrap !important;
  }
}
`;

  function ensureStyle(doc) {
    if (doc.getElementById(STYLE_ID)) return;
    const style = doc.createElement('style');
    style.id = STYLE_ID;
    style.textContent = STYLE;
    (doc.head || doc.documentElement).appendChild(style);
  }

  function navItems(nav) {
    return [...nav.children].filter(el => el.classList && el.classList.contains('sand-settings-nav__item'));
  }

  function isActive(el) {
    return el.getAttribute?.('aria-current') === 'page' || el.getAttribute?.('data-active') === 'true';
  }

  function setActive(el, active) {
    if (!el) return;
    if (active) {
      if (el.getAttribute?.('aria-current') !== 'page') el.setAttribute('aria-current', 'page');
      if (el.getAttribute?.('data-active') !== 'true') el.setAttribute('data-active', 'true');
    } else {
      if (el.hasAttribute?.('aria-current')) el.removeAttribute('aria-current');
      if (el.hasAttribute?.('data-active')) el.removeAttribute('data-active');
    }
  }

  /**
   * Collects the `<section>` blocks inside the consolidated General settings pane (if open),
   * including sibling `<section data-rokbot-migrate-settings="1">` mounted by migrate-settings.cjs.
   */
  function generalSectionsOf(panel) {
    if (!panel) return [];
    const generalRoot = panel.querySelector('.sand-settings-general');
    const pane = panel.querySelector('.sand-settings-pane');
    const out = [];
    const seen = new Set();
    const push = el => {
      if (!el || seen.has(el)) return;
      const tag = String(el.tagName || '').toUpperCase();
      if (tag === 'STYLE' || tag === 'SCRIPT') return;
      seen.add(el);
      out.push(el);
    };
    if (generalRoot) {
      for (const child of generalRoot.children || []) push(child);
    }
    if (pane) {
      for (const child of pane.children || []) {
        if (child === generalRoot) continue;
        if (child.getAttribute?.('data-rokbot-migrate-settings') === '1'
          || String(child.tagName || '').toUpperCase() === 'SECTION') {
          push(child);
        }
      }
    }
    return out;
  }

  /**
   * Mounts the grouped navigation into the official settings dialog.
   * @param {object} options
   * @param {Document} options.document
   * @param {string} [options.locale]
   * @param {(status: {view: string, group: string|null, hidden: boolean}) => void} [options.onChange]
   */
  function installSettingsNav({ document: doc = globalThis.document, locale: initialLocale = '', onChange, wasHidden } = {}) {
    if (!doc) {
      return {
        sync() {}, showGroup() {}, showAll() {}, setLocale() {},
        get hidden() { return false; }, get view() { return 'closed'; }, get groups() { return []; }, destroy() {},
      };
    }
    if (typeof initialLocale === 'function') initialLocale = '';
    let locale = initialLocale;
    let destroyed = false;
    ensureStyle(doc);

    let status = { view: 'closed', group: null, hidden: false };
    let rows = new Map();        // official nav button -> { official, row, group, key }
    let renderedEls = [];        // ordered official nav buttons from last render()
    let virtualRows = new Map(); // virtual section id -> { row, section, group, official }
    let groups = [];             // [{ group, button, count, label, cells, virtual }]
    let detectedVirtualSections = new Set(); // 'notifications' | 'model' | 'usage' | 'data'
    let activeVirtualGroup = null;           // 'general' | 'notifications' | 'model' | 'usage' | 'data' | null
    let generalOfficialBtn = null;
    let pendingRetryTimer = 0;
    let scrollRetryTimer = 0;
    const isHidden = wasHidden || (el => el.hidden === true || el.hasAttribute?.('hidden') || el.style.display === 'none');
    const win = doc.defaultView || (typeof globalThis.window !== 'undefined' ? globalThis.window : null);

    function setRootGrouped(enabled) {
      const cl = doc.documentElement?.classList;
      if (!cl) return;
      if (typeof cl.contains !== 'function') {
        if (enabled) cl.add?.('rokbot-settings-grouped');
        else cl.remove?.('rokbot-settings-grouped');
        return;
      }
      if (enabled) {
        if (!cl.contains('rokbot-settings-grouped')) cl.add('rokbot-settings-grouped');
      } else if (cl.contains('rokbot-settings-grouped')) {
        cl.remove('rokbot-settings-grouped');
      }
    }

    const report = () => { try { onChange?.(status); } catch {} };

    function layoutOf() {
      return doc.querySelector('.sand-settings-layout');
    }

    function officialNavOf(layout) {
      return [...(layout?.children || [])].find(el => el.classList && el.classList.contains('sand-settings-nav')) || null;
    }

    function panelOf(layout) {
      return [...(layout?.children || [])].find(el => el.classList && el.classList.contains('sand-settings-panel')) || null;
    }

    function hostOf(nav) {
      const existing = [...nav.children].find(el => el.classList && el.classList.contains('rokbot-settings-nav-host'));
      if (existing) return existing;
      const host = doc.createElement('div');
      host.className = 'rokbot-settings-nav-host';
      nav.appendChild(host);
      return host;
    }

    function stableKey(el) {
      if (el.dataset?.rokbotNavKey) return el.dataset.rokbotNavKey;
      const key = sectionKey(el);
      if (key && el.dataset) el.dataset.rokbotNavKey = key;
      return key;
    }

    function click(el) {
      if (!el) return;
      const hiddenByUs = el.style.display === 'none';
      if (hiddenByUs) el.style.display = '';
      try { el.click(); } finally {
        if (hiddenByUs) {
          el.style.display = 'none';
          Promise.resolve().then(() => { try { sync(); } catch {} });
        }
      }
    }

    function scrollPaneToTop(panel) {
      if (!panel) return;
      const scroller = panel.querySelector?.('.sand-settings-scroll, .ui-scroll-area__viewport, .sand-settings-panel__body');
      if (scroller && typeof scroller.scrollTop === 'number') scroller.scrollTop = 0;
    }

    function clearSectionFilter(panel) {
      if (!panel) return;
      for (const el of panel.querySelectorAll?.('[data-rokbot-section-hidden]') ?? []) {
        el.removeAttribute('data-rokbot-section-hidden');
      }
      for (const el of panel.querySelectorAll?.('[data-rokbot-virtual-solo]') ?? []) {
        el.removeAttribute('data-rokbot-virtual-solo');
      }
    }

    function panelTitleEl(panel) {
      if (!panel) return null;
      for (const child of panel.children || []) {
        if (child.classList?.contains('rokbot-sug-page')
          || child.classList?.contains('rokbot-about-page')
          || child.classList?.contains('rokbot-proactive-page')) continue;
        if (String(child.tagName || '').toUpperCase() === 'H2') return child;
        if (child.classList?.contains('sand-settings-pane-header')
          || String(child.tagName || '').toUpperCase() === 'HEADER'
          || child.querySelector) {
          const h2 = child.querySelector?.('h2');
          if (h2 && !h2.closest?.('.sand-settings-pane')
            && !h2.closest?.('.rokbot-sug-page')
            && !h2.closest?.('.rokbot-about-page')
            && !h2.closest?.('.rokbot-proactive-page')) return h2;
        }
      }
      return null;
    }

    function virtualSectionLabel(sectionId) {
      const meta = VIRTUAL_SECTION_MAP.get(sectionId);
      if (!meta) return '';
      return isZh(locale) ? meta.label.zh : meta.label.en;
    }

    function syncHeaderTitle(panel) {
      if (!panel || panel.classList?.contains('rokbot-sug-page-open') || panel.classList?.contains('rokbot-about-page-open') || panel.classList?.contains('rokbot-proactive-page-open')) return;
      const h2 = panelTitleEl(panel);
      if (!h2) return;
      const nav = layoutOf() && officialNavOf(layoutOf());
      const activeOfficial = nav ? navItems(nav).find(el => !el.closest('.rokbot-settings-nav-host') && isActive(el)) : null;
      const virtualMeta = activeOfficial === generalOfficialBtn && activeVirtualGroup && activeVirtualGroup !== 'general'
        ? VIRTUAL_SECTION_MAP.get(activeVirtualGroup)
        : null;
      if (virtualMeta) {
        if (h2.dataset && h2.dataset.rokbotOrigTitle === undefined) {
          h2.dataset.rokbotOrigTitle = h2.textContent || '';
        }
        const nextTitle = isZh(locale) ? virtualMeta.label.zh : virtualMeta.label.en;
        if (h2.textContent !== nextTitle) h2.textContent = nextTitle;
      } else if (h2.dataset && h2.dataset.rokbotOrigTitle !== undefined) {
        const orig = h2.dataset.rokbotOrigTitle;
        delete h2.dataset.rokbotOrigTitle;
        if (h2.textContent !== orig) h2.textContent = orig;
      }
    }

    function applySectionFilter(panel) {
      if (!panel) return;
      const sections = generalSectionsOf(panel);
      if (!sections.length) return;
      if (!activeVirtualGroup || panel.classList?.contains('rokbot-sug-page-open') || panel.classList?.contains('rokbot-about-page-open') || panel.classList?.contains('rokbot-proactive-page-open')) {
        clearSectionFilter(panel);
        return;
      }
      // Only filter when the general pane actually contains sections for multiple groups.
      const present = new Set(sections.map(el => classifyGeneralSection(el)));
      if (present.size <= 1 || !present.has(activeVirtualGroup)) {
        clearSectionFilter(panel);
        return;
      }
      for (const el of sections) {
        const sec = classifyGeneralSection(el);
        if (sec === activeVirtualGroup) {
          if (el.hasAttribute?.('data-rokbot-section-hidden')) el.removeAttribute('data-rokbot-section-hidden');
          if (activeVirtualGroup !== 'general') {
            if (el.getAttribute?.('data-rokbot-virtual-solo') !== '1') el.setAttribute('data-rokbot-virtual-solo', '1');
          } else if (el.hasAttribute?.('data-rokbot-virtual-solo')) {
            el.removeAttribute('data-rokbot-virtual-solo');
          }
        } else {
          if (el.getAttribute?.('data-rokbot-section-hidden') !== '1') {
            el.setAttribute('data-rokbot-section-hidden', '1');
          }
          if (el.hasAttribute?.('data-rokbot-virtual-solo')) el.removeAttribute('data-rokbot-virtual-solo');
        }
      }
    }

    function scanVirtualGroups(panel, officialKeys) {
      if (!panel || !generalOfficialBtn) return;
      const sections = generalSectionsOf(panel);
      if (!sections.length) return;
      const buckets = new Set(sections.map(el => classifyGeneralSection(el)));
      if (buckets.size <= 1) return;
      for (const meta of VIRTUAL_SECTIONS) {
        if (!buckets.has(meta.id)) continue;
        // Only synthesize a virtual entry when no official top-level button already owns that group.
        const hasDedicatedOfficial = officialKeys.some(key => key !== 'general' && key !== 'proactive-interaction' && groupOf(key) === meta.group);
        if (!hasDedicatedOfficial) detectedVirtualSections.add(meta.id);
      }
    }

    function activateVirtualGroup(sectionId) {
      const layout = layoutOf();
      const panel = panelOf(layout);
      activeVirtualGroup = sectionId;
      if (generalOfficialBtn) {
        if (!isActive(generalOfficialBtn)
          || panel?.classList?.contains('rokbot-sug-page-open')
          || panel?.classList?.contains('rokbot-about-page-open')
          || panel?.classList?.contains('rokbot-proactive-page-open')) {
          click(generalOfficialBtn);
        }
      }
      applySectionFilter(panel);
      syncHeaderTitle(panel);
      scrollPaneToTop(panel);
      syncActive();
      const parentGroup = VIRTUAL_SECTION_MAP.get(sectionId)?.group ?? sectionId;
      status = { view: 'group', group: parentGroup, section: sectionId, hidden: false };
      report();
    }

    function activateOfficial(official, group) {
      const layout = layoutOf();
      const panel = panelOf(layout);
      if (official === generalOfficialBtn && detectedVirtualSections.size > 0) {
        activeVirtualGroup = 'general';
      } else {
        activeVirtualGroup = null;
        clearSectionFilter(panel);
      }
      click(official);
      applySectionFilter(panel);
      syncHeaderTitle(panel);
      scrollPaneToTop(panel);
      syncActive();
      status = { view: 'group', group, hidden: false };
      report();
    }

    function render(nav, items) {
      const list = catalog(items.map(item => ({ key: item.key, text: composedText(item.el) })), { label: locale });
      // Fold virtual sections discovered from the consolidated General pane into GROUP_ORDER.
      const byGroup = new Map(list.map(entry => [entry.group, entry]));
      const virtualSectionsByGroup = new Map();
      for (const meta of VIRTUAL_SECTIONS) {
        if (!detectedVirtualSections.has(meta.id)) continue;
        const existingEntry = byGroup.get(meta.group);
        const hasDedicatedOfficial = existingEntry && !existingEntry.virtual
          && (existingEntry.rows || []).some(key => key !== 'proactive-interaction');
        if (hasDedicatedOfficial) continue;
        if (!virtualSectionsByGroup.has(meta.group)) virtualSectionsByGroup.set(meta.group, []);
        virtualSectionsByGroup.get(meta.group).push(meta.id);
      }
      for (const [vGroup, secIds] of virtualSectionsByGroup.entries()) {
        const extraRows = byGroup.get(vGroup)?.rows || [];
        byGroup.set(vGroup, { group: vGroup, label: labelOf(vGroup, locale), rows: extraRows, virtual: true, sections: secIds });
      }
      const orderedGroups = GROUP_ORDER.filter(g => byGroup.has(g)).map(g => byGroup.get(g));

      const host = hostOf(nav);
      host.textContent = '';
      const rootEl = doc.createElement('div');
      rootEl.className = 'rokbot-settings-nav-list';
      rootEl.setAttribute('role', 'list');

      rows = new Map();
      virtualRows = new Map();
      groups = [];
      const usedOfficial = new Set();

      for (const entry of orderedGroups) {
        const sectionEl = doc.createElement('div');
        sectionEl.className = 'rokbot-settings-nav-list__section';
        sectionEl.setAttribute('data-rokbot-settings-section', entry.group);

        const groupBtn = doc.createElement('button');
        groupBtn.type = 'button';
        groupBtn.className = 'rokbot-settings-nav-list__group';
        groupBtn.setAttribute('data-rokbot-settings-group', entry.group);
        const icon = doc.createElement('span');
        icon.className = 'rokbot-settings-nav-list__icon';
        icon.innerHTML = GROUP_ICON_SVG[entry.group] || '';
        const text = doc.createElement('span');
        text.className = 'rokbot-settings-nav-list__label';
        text.textContent = entry.label;
        const count = doc.createElement('span');
        count.className = 'rokbot-settings-nav-list__count';
        groupBtn.append(icon, text, count);

        // Standalone injected page (e.g. 输入建议): render as a direct single row without redundant group chrome.
        if (PAGE_LABELS[entry.group]) {
          const official = items.find(item => entry.rows.includes(item.key) && !usedOfficial.has(item.el))?.el || null;
          if (!official) continue;
          usedOfficial.add(official);
          const row = doc.createElement('button');
          row.type = 'button';
          row.className = 'rokbot-settings-nav-list__row rokbot-settings-nav-list__row--direct';
          row.setAttribute('data-rokbot-settings-row', entry.rows[0]);
          row.setAttribute('data-rokbot-settings-page', entry.group);
          const rIcon = doc.createElement('span');
          rIcon.className = 'rokbot-settings-nav-list__row-icon';
          rIcon.innerHTML = GROUP_ICON_SVG[entry.group] || '';
          const rLabel = doc.createElement('span');
          rLabel.className = 'rokbot-settings-nav-list__row-text';
          rLabel.textContent = composedText(official) || entry.label;
          row.append(rIcon, rLabel);
          row.addEventListener('click', () => activateOfficial(official, entry.group));
          sectionEl.appendChild(row);
          rootEl.appendChild(sectionEl);
          const cell = { official, row, group: entry.group, key: entry.rows[0] };
          rows.set(official, cell);
          groups.push({ group: entry.group, button: row, count, label: entry.label, cells: [cell], page: true });
          continue;
        }

        sectionEl.appendChild(groupBtn);

        if (entry.virtual && generalOfficialBtn) {
          const secIds = entry.sections || [entry.group];
          const vCells = [];
          for (const secId of secIds) {
            const row = doc.createElement('button');
            row.type = 'button';
            row.className = 'rokbot-settings-nav-list__row';
            row.setAttribute('data-rokbot-settings-row', `virtual:${secId}`);
            const rLabel = doc.createElement('span');
            rLabel.className = 'rokbot-settings-nav-list__row-text';
            rLabel.textContent = virtualSectionLabel(secId) || entry.label;
            row.appendChild(rLabel);
            row.addEventListener('click', () => activateVirtualGroup(secId));
            sectionEl.appendChild(row);
            virtualRows.set(secId, { row, section: secId, group: entry.group, official: generalOfficialBtn });
            vCells.push({
              official: generalOfficialBtn,
              row,
              group: entry.group,
              section: secId,
              key: `virtual:${secId}`,
              virtual: true,
            });
          }
          for (const key of entry.rows || []) {
            const official = items.find(item => item.key === key && !usedOfficial.has(item.el))?.el;
            if (!official) continue;
            usedOfficial.add(official);
            const row = doc.createElement('button');
            row.type = 'button';
            row.className = 'rokbot-settings-nav-list__row';
            row.setAttribute('data-rokbot-settings-row', key);
            const label = doc.createElement('span');
            label.className = 'rokbot-settings-nav-list__row-text';
            label.textContent = composedText(official);
            row.appendChild(label);
            row.addEventListener('click', () => activateOfficial(official, entry.group));
            sectionEl.appendChild(row);
            const cell = { official, row, group: entry.group, key };
            rows.set(official, cell);
            vCells.push(cell);
          }
          groupBtn.addEventListener('click', () => activateVirtualGroup(secIds[0]));
          count.textContent = vCells.length > 1 ? String(vCells.length) : '';
          rootEl.appendChild(sectionEl);
          groups.push({
            group: entry.group,
            button: groupBtn,
            count,
            label: entry.label,
            cells: vCells,
            virtual: true,
          });
          continue;
        }

        const groupCells = [];
        for (const key of entry.rows) {
          const official = items.find(item => item.key === key && !usedOfficial.has(item.el))?.el;
          if (!official) continue;
          usedOfficial.add(official);
          const row = doc.createElement('button');
          row.type = 'button';
          row.className = 'rokbot-settings-nav-list__row';
          row.setAttribute('data-rokbot-settings-row', key);
          const label = doc.createElement('span');
          label.className = 'rokbot-settings-nav-list__row-text';
          label.textContent = composedText(official);
          row.appendChild(label);
          row.addEventListener('click', () => activateOfficial(official, entry.group));
          sectionEl.appendChild(row);
          const cell = { official, row, group: entry.group, key };
          rows.set(official, cell);
          groupCells.push(cell);
        }
        if (groupCells.length === 0) continue;

        groupBtn.addEventListener('click', () => activateOfficial(groupCells[0].official, entry.group));
        count.textContent = groupCells.length > 1 ? String(groupCells.length) : '';
        rootEl.appendChild(sectionEl);
        groups.push({ group: entry.group, button: groupBtn, count, label: entry.label, cells: groupCells });
      }

      host.appendChild(rootEl);

      // Hide the flat official buttons while keeping them mounted inside nav so React & composer-assist keep working.
      for (const item of items) {
        if (!item.el.hidden) item.el.hidden = true;
        if (item.el.getAttribute?.('data-rokbot-hidden') !== '1') item.el.setAttribute('data-rokbot-hidden', '1');
        if (item.el.style.display !== 'none') {
          item.el.dataset.rokbotPrevDisplay = item.el.style.display || '';
          item.el.style.display = 'none';
        }
      }
      renderedEls = items.map(item => item.el);
      for (const group of groups) {
        if (group.virtual || group.page) continue;
        const visible = group.cells.filter(cell => !isHidden(cell.official));
        if (visible.length === 0 && !group.cells.some(c => c.official.getAttribute?.('data-rokbot-hidden') === '1')) {
          group.button.hidden = true;
        }
      }
    }

    function syncActive() {
      const layout = layoutOf();
      const nav = layout && officialNavOf(layout);
      const panel = layout && panelOf(layout);
      if (!nav) return;
      const sugOpen = Boolean(panel?.classList?.contains('rokbot-sug-page-open'));
      const aboutOpen = Boolean(panel?.classList?.contains('rokbot-about-page-open'));
      const proactiveOpen = Boolean(panel?.classList?.contains('rokbot-proactive-page-open'));
      const activeOfficial = navItems(nav).find(el => !el.closest('.rokbot-settings-nav-host') && isActive(el)) || null;
      const entry = activeOfficial ? rows.get(activeOfficial) : null;

      // Determine the active functional group (respecting virtual section filter when on the General tab).
      let activeGroup = null;
      if (sugOpen) activeGroup = 'general';
      else if (aboutOpen) activeGroup = 'about';
      else if (proactiveOpen) activeGroup = 'notifications';
      else if (activeOfficial === generalOfficialBtn && activeVirtualGroup) {
        activeGroup = VIRTUAL_SECTION_MAP.get(activeVirtualGroup)?.group ?? activeVirtualGroup;
      } else if (entry) {
        activeGroup = entry.group;
      }

      for (const group of groups) {
        setActive(group.button, Boolean(activeGroup) && group.group === activeGroup);
      }
      for (const cell of rows.values()) {
        const match = sugOpen
          ? cell.key === 'input-suggestions'
          : aboutOpen
            ? cell.key === 'about'
            : proactiveOpen
              ? cell.key === 'proactive-interaction'
              : (cell.official === activeOfficial && !(cell.official === generalOfficialBtn && activeVirtualGroup && activeVirtualGroup !== 'general'));
        setActive(cell.row, match);
      }
      for (const [vSection, vCell] of virtualRows.entries()) {
        const match = !sugOpen && !aboutOpen && !proactiveOpen && activeOfficial === generalOfficialBtn && activeVirtualGroup === vSection;
        setActive(vCell.row, match);
      }
    }

    function showSection(sectionId) {
      if (!sectionId) return false;
      if (virtualRows.has(sectionId)) {
        activateVirtualGroup(sectionId);
        return true;
      }
      for (const cell of rows.values()) {
        if (cell.key === sectionId || (sectionId === 'usage' && /^usage|^plan|^billing/.test(cell.key))) {
          activateOfficial(cell.official, cell.group);
          return true;
        }
      }
      return false;
    }

    function showGroup(group) {
      if (virtualRows.has(group)) {
        activateVirtualGroup(group);
        return;
      }
      if (group === 'input-suggestions') {
        void showSection('input-suggestions');
        return;
      }
      const entry = groups.find(item => item.group === group);
      if (!entry) return;
      if (entry.virtual) {
        const firstSection = entry.cells[0]?.section || group;
        activateVirtualGroup(firstSection);
        return;
      }
      const first = entry.cells[0]?.official;
      if (first) activateOfficial(first, group);
    }

    function showAll() {
      const layout = layoutOf();
      if (!layout) return;
      const panel = panelOf(layout);
      activeVirtualGroup = null;
      clearSectionFilter(panel);
      syncHeaderTitle(panel);
      syncActive();
      status = { view: 'all', group: null, hidden: false };
      report();
    }

    function findAnchorElement(panel, anchor) {
      if (!panel || !anchor) return null;
      const direct = panel.querySelector?.(`[id="sand-setting-${anchor}"]`)
        || panel.querySelector?.(`[data-setting-anchor="${anchor}"]`)
        || panel.querySelector?.(`[data-rokbot-section="${anchor}"]`);
      if (direct) return direct;
      if (anchor === 'migrate') return panel.querySelector?.('[data-rokbot-migrate-settings="1"]');
      if (anchor === 'avatar-style') return panel.querySelector?.('.rok-avatar-settings');
      return null;
    }

    function scrollAnchorTarget(anchor, attempt = 0) {
      if (scrollRetryTimer) {
        win?.clearTimeout?.(scrollRetryTimer);
        scrollRetryTimer = 0;
      }
      if (destroyed || !anchor) return;
      const panel = panelOf(layoutOf());
      const targetEl = findAnchorElement(panel, anchor);
      if (targetEl) {
        targetEl.scrollIntoView?.({ block: 'start', behavior: 'smooth' });
        return;
      }
      if (attempt < 8 && typeof win?.setTimeout === 'function') {
        scrollRetryTimer = win.setTimeout(() => {
          scrollRetryTimer = 0;
          scrollAnchorTarget(anchor, attempt + 1);
        }, 50);
      }
    }

    function dispatchTargetFollowUp(target) {
      if (!win || !target) return;
      if (target.section === 'model' && target.agentId) {
        win.__rokbotPendingModelTarget = { agentId: target.agentId, agentName: target.agentName || '' };
        try {
          const ev = typeof win.CustomEvent === 'function'
            ? new win.CustomEvent('rokbot-local:model-focus-request', { detail: win.__rokbotPendingModelTarget })
            : new Event('rokbot-local:model-focus-request');
          win.dispatchEvent?.(ev);
        } catch {}
      } else if (target.section === 'usage' && (target.agentId || target.range)) {
        win.__rokbotPendingUsageFilter = {
          ...(target.agentId ? { agentId: target.agentId } : {}),
          ...(target.range ? { range: target.range } : {}),
        };
        try {
          const ev = typeof win.CustomEvent === 'function'
            ? new win.CustomEvent('rokbot-local:usage-filter-request', { detail: win.__rokbotPendingUsageFilter })
            : new Event('rokbot-local:usage-filter-request');
          win.dispatchEvent?.(ev);
        } catch {}
      }
      if (target.action === 'connection') {
        const fire = () => {
          try { win.dispatchEvent?.(new Event('rokbot-local:connect-request')); } catch {}
        };
        if (typeof win.requestAnimationFrame === 'function') win.requestAnimationFrame(fire);
        else fire();
      }
      if (target.anchor) {
        scrollAnchorTarget(target.anchor, 0);
      }
    }

    function applyPendingTarget() {
      const target = win?.__rokbotPendingSettingsTarget;
      if (!target || !layoutOf()) return;
      if (target.at && Date.now() - target.at > 2500) {
        win.__rokbotPendingSettingsTarget = null;
        return;
      }
      const section = target.section || target.group;
      if (!section) {
        win.__rokbotPendingSettingsTarget = null;
        return;
      }
      const hasVirtual = virtualRows.has(section);
      const hasOfficial = [...rows.values()].some(c => c.key === section || (section === 'usage' && /^usage|^plan|^billing/.test(c.key)));
      const hasGroup = groups.some(g => g.group === section);
      if (!hasVirtual && !hasOfficial && !hasGroup) {
        if (!pendingRetryTimer && typeof win?.setTimeout === 'function') {
          pendingRetryTimer = win.setTimeout(() => {
            pendingRetryTimer = 0;
            if (!destroyed && win?.__rokbotPendingSettingsTarget && layoutOf()) sync();
          }, 40);
        }
        return;
      }
      win.__rokbotPendingSettingsTarget = null;
      if (!showSection(section)) showGroup(section);
      dispatchTargetFollowUp(target);
    }

    const onOpenSettingsTarget = () => {
      if (layoutOf()) sync();
    };
    win?.addEventListener?.('rokbot-local:open-settings-target', onOpenSettingsTarget);

    function sync() {
      if (destroyed) return;
      const layout = layoutOf();
      if (!layout) {
        if (pendingRetryTimer) { win?.clearTimeout?.(pendingRetryTimer); pendingRetryTimer = 0; }
        if (scrollRetryTimer) { win?.clearTimeout?.(scrollRetryTimer); scrollRetryTimer = 0; }
        const was = status.view;
        status = { view: 'closed', group: null, hidden: false };
        activeVirtualGroup = null;
        detectedVirtualSections = new Set();
        generalOfficialBtn = null;
        for (const official of rows.keys()) {
          official.hidden = false;
          official.removeAttribute('data-rokbot-hidden');
          if (official.dataset?.rokbotPrevDisplay !== undefined) {
            official.style.display = official.dataset.rokbotPrevDisplay;
            delete official.dataset.rokbotPrevDisplay;
          }
        }
        rows = new Map();
        renderedEls = [];
        virtualRows = new Map();
        groups = [];
        setRootGrouped(false);
        if (was !== 'closed') report();
        return;
      }

      setRootGrouped(true);
      const nav = officialNavOf(layout);
      const panel = panelOf(layout);
      if (!nav) return;

      const items = navItems(nav)
        .filter(el => !el.closest('[data-rokbot-settings-group]') && !el.closest('.rokbot-settings-nav-host'))
        .map(el => ({ el, key: stableKey(el) }));

      generalOfficialBtn = items.find(item => item.key === 'general')?.el || null;

      // Discover virtual sub-sections inside the General pane (e.g. 通知, 模型配置, 模型用量, 数据与迁移).
      scanVirtualGroups(panel, items.map(item => item.key));

      const signature = items.map(item => item.key).join('|') + '::' + [...detectedVirtualSections].sort().join(',');
      if (renderedEls.length !== items.length
        || renderedEls.some((el, idx) => el !== items[idx].el)
        || nav.dataset.rokbotSettingsSignature !== signature) {
        nav.dataset.rokbotSettingsSignature = signature;
        render(nav, items);
      } else {
        for (const item of items) {
          const cell = rows.get(item.el);
          const labelNode = cell?.row?.querySelector?.('.rokbot-settings-nav-list__row-text');
          const nextText = composedText(item.el);
          if (labelNode && nextText && labelNode.textContent !== nextText) labelNode.textContent = nextText;
        }
      }

      // If we just opened on a consolidated General pane with virtual sections, default filter to 'general'.
      if (status.view === 'closed') {
        if (detectedVirtualSections.size > 0 && generalOfficialBtn && isActive(generalOfficialBtn)) {
          activeVirtualGroup = 'general';
        }
        status = { view: 'all', group: activeVirtualGroup, hidden: false };
      }

      applySectionFilter(panel);
      syncHeaderTitle(panel);
      syncActive();
      applyPendingTarget();
    }

    return {
      sync,
      showGroup,
      showSection,
      showAll,
      setLocale(next) {
        if (typeof next !== 'string' || next === locale) return;
        locale = next;
        for (const group of groups) {
          group.label = labelOf(group.group, locale);
          const labelNode = group.button.querySelector?.('.rokbot-settings-nav-list__label')
            || group.button.querySelector?.('.rokbot-settings-nav-list__row-text');
          if (labelNode) labelNode.textContent = group.label;
          if (group.virtual) {
            for (const cell of group.cells) {
              const vLabel = cell.row?.querySelector?.('.rokbot-settings-nav-list__row-text');
              if (vLabel) vLabel.textContent = virtualSectionLabel(cell.section) || group.label;
            }
          }
        }
        const panel = panelOf(layoutOf());
        syncHeaderTitle(panel);
      },
      get hidden() { return false; },
      get view() { return status.view; },
      get activeGroup() { return activeVirtualGroup; },
      get groups() {
        return groups.map(group => ({
          group: group.group,
          label: group.label,
          virtual: Boolean(group.virtual),
          rows: group.cells.map(cell => ({
            key: cell.key,
            text: cell.virtual ? (virtualSectionLabel(cell.section) || group.label) : composedText(cell.official),
          })),
        }));
      },
      destroy() {
        destroyed = true;
        if (pendingRetryTimer) { win?.clearTimeout?.(pendingRetryTimer); pendingRetryTimer = 0; }
        if (scrollRetryTimer) { win?.clearTimeout?.(scrollRetryTimer); scrollRetryTimer = 0; }
        win?.removeEventListener?.('rokbot-local:open-settings-target', onOpenSettingsTarget);
        setRootGrouped(false);
        const layout = layoutOf();
        const panel = panelOf(layout);
        clearSectionFilter(panel);
        const h2 = panelTitleEl(panel);
        if (h2?.dataset && h2.dataset.rokbotOrigTitle !== undefined) {
          h2.textContent = h2.dataset.rokbotOrigTitle;
          delete h2.dataset.rokbotOrigTitle;
        }
        const groupNav = layout && officialNavOf(layout);
        if (groupNav) {
          for (const el of navItems(groupNav)) {
            el.hidden = false;
            el.removeAttribute('data-rokbot-hidden');
            if (el.dataset?.rokbotPrevDisplay !== undefined) {
              el.style.display = el.dataset.rokbotPrevDisplay;
              delete el.dataset.rokbotPrevDisplay;
            }
          }
          delete groupNav.dataset.rokbotSettingsSignature;
          groupNav.querySelector('.rokbot-settings-nav-host')?.remove();
        }
        doc.getElementById(STYLE_ID)?.remove();
        rows = new Map();
        renderedEls = [];
        virtualRows = new Map();
        groups = [];
        detectedVirtualSections = new Set();
        activeVirtualGroup = null;
        status = { view: 'closed', group: null, hidden: false };
      },
    };
  }

  return {
    GROUP_ORDER,
    GROUP_LABELS,
    GROUP_ICONS,
    GROUP_KEYS,
    SECTION_ORDER,
    catalog,
    groupOf,
    classifyGeneralSection,
    sectionKey,
    labelOf,
    overflows,
    installSettingsNav,
  };
});
