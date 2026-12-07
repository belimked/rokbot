// Canonical RokBot settings catalog and AI guidance rewriter.
// Serves as the single source of truth for Host system prompts and SendToUser tool descriptions
// so the AI emits accurate `grokbot://app/v1/settings?id=<anchor>` links for RokBot's UI.

export const ROKBOT_APP_UI_DIRECTIVE_MARKER = '## RokBot app UI & settings links';

export const ROKBOT_SETTINGS_CATALOG = Object.freeze([
  // General & appearance
  Object.freeze({ id: 'general', group: 'general', zh: '常规', en: 'General', summary: 'general app settings', platforms: 'all' }),
  Object.freeze({ id: 'account', group: 'general', zh: '账户', en: 'Account', summary: 'profile name, avatar and Host account card', platforms: 'all' }),
  Object.freeze({ id: 'connection', group: 'general', zh: '账户与连接', en: 'Account & connection', summary: 'Host server URL, pairing, password, account switching and diagnostics', platforms: 'all' }),
  Object.freeze({ id: 'appearance', group: 'general', zh: '外观', en: 'Appearance', summary: 'theme, accent and appearance preferences', platforms: 'all' }),
  Object.freeze({ id: 'theme', group: 'general', zh: '主题', en: 'Theme', summary: 'System, Light or Dark color mode', platforms: 'all' }),
  Object.freeze({ id: 'accent', group: 'general', zh: '强调色', en: 'Accent color', summary: 'accent color', platforms: 'all' }),
  Object.freeze({ id: 'avatar-style', group: 'general', zh: 'Bot 图标样式', en: 'Bot icon style', summary: 'RokBot dynamic icon styles vs official orb', platforms: 'all' }),
  Object.freeze({ id: 'list-arrangement', group: 'general', zh: '会话列表', en: 'Chat list', summary: 'activity grouping vs default bot list order', platforms: 'desktop-web' }),
  Object.freeze({ id: 'language', group: 'general', zh: '语言', en: 'Language', summary: 'display language', platforms: 'all' }),
  Object.freeze({ id: 'timezone', group: 'general', zh: '时区', en: 'Time zone', summary: 'user time zone', platforms: 'all' }),
  Object.freeze({ id: 'voice', group: 'general', zh: '语音', en: 'Voice', summary: 'enable or disable realtime voice calls', platforms: 'desktop-web' }),
  Object.freeze({ id: 'input-suggestions', group: 'general', zh: '输入建议', en: 'Input suggestions', summary: 'AI reply suggestions, inline completion, quick phrases and voice habits', platforms: 'all' }),
  Object.freeze({ id: 'spell-check', group: 'general', zh: '拼写检查', en: 'Spell check', summary: 'spell checking', platforms: 'desktop' }),
  Object.freeze({ id: 'microphone', group: 'general', zh: '麦克风', en: 'Microphone', summary: 'microphone input device', platforms: 'desktop' }),
  Object.freeze({ id: 'hardware-acceleration', group: 'general', zh: '硬件加速', en: 'Hardware acceleration', summary: 'GPU hardware acceleration toggle', platforms: 'desktop' }),
  Object.freeze({ id: 'network-debugger', group: 'general', zh: '网络调试器', en: 'Network debugger', summary: 'network diagnostics', platforms: 'desktop' }),

  // Notifications
  Object.freeze({ id: 'notifications', group: 'notifications', zh: '通知', en: 'Notifications', summary: 'notification preferences and mobile push transports', platforms: 'all' }),
  Object.freeze({ id: 'notification-sound-enabled', group: 'notifications', zh: '通知声音开关', en: 'Notification sound toggle', summary: 'toggle notification sounds', platforms: 'all' }),
  Object.freeze({ id: 'notification-sound', group: 'notifications', zh: '通知提示音', en: 'Notification sound', summary: 'choose notification chime', platforms: 'all' }),
  Object.freeze({ id: 'proactive-interaction', group: 'notifications', zh: '主动互动', en: 'Proactive interactions', summary: 'autonomous follow-ups, persona outreach and per-Bot proactive settings', platforms: 'all' }),

  // Models & usage
  Object.freeze({ id: 'model', group: 'models', zh: '模型配置', en: 'Models', summary: 'model providers, chat models, default route, fallbacks and per-Bot overrides', platforms: 'all' }),
  Object.freeze({ id: 'usage', group: 'models', zh: '用量', en: 'Usage', summary: 'today / 7d / 30d token and request dashboard, per-model breakdown and CSV export', platforms: 'all' }),

  // Computers & connected apps
  Object.freeze({ id: 'computer', group: 'computer', zh: '电脑', en: 'Computer', summary: 'computer and execution settings', platforms: 'all' }),
  Object.freeze({ id: 'remote-desktop', group: 'computer', zh: '远程桌面', en: 'Remote desktop', summary: 'Bot runtime environment and Host management', platforms: 'desktop-web' }),
  Object.freeze({ id: 'computers', group: 'computer', zh: '已注册电脑', en: 'Computers', summary: 'manage paired computers and devices', platforms: 'all' }),
  Object.freeze({ id: 'local-execution', group: 'computer', zh: '本地执行', en: 'Local execution', summary: 'local execution workspace access', platforms: 'desktop' }),
  Object.freeze({ id: 'connected-apps', group: 'computer', zh: '已连接应用', en: 'Connected apps', summary: 'Host-provided apps and OAuth integrations', platforms: 'desktop-web' }),

  // Data & migration
  Object.freeze({ id: 'migrate', group: 'data', zh: '数据迁移', en: 'Data migration', summary: 'export or import bots, memories, notes and settings', platforms: 'all' }),
  Object.freeze({ id: 'data-sharing', group: 'data', zh: '数据共享', en: 'Data sharing', summary: 'data sharing preferences', platforms: 'all' }),
  Object.freeze({ id: 'import-memory', group: 'data', zh: '导入记忆', en: 'Import memory', summary: 'import external memory', platforms: 'all' }),
  Object.freeze({ id: 'auto-review', group: 'data', zh: '自动审查', en: 'Auto-review', summary: 'review actions before running', platforms: 'all' }),
  Object.freeze({ id: 'auto-review-rules', group: 'data', zh: '自动审查规则', en: 'Auto-review rules', summary: 'custom always-ask and allow rules', platforms: 'all' }),
  Object.freeze({ id: 'permissions', group: 'data', zh: '权限', en: 'Permissions', summary: 'tool and system permissions', platforms: 'all' }),

  // About & updates
  Object.freeze({ id: 'updates', group: 'about', zh: '应用更新', en: 'Updates', summary: 'current RokBot version, check for updates and restart to install', platforms: 'all' }),
  Object.freeze({ id: 'update-status', group: 'about', zh: '版本更新', en: 'Update status', summary: 'update check status and progress', platforms: 'all' }),
  Object.freeze({ id: 'about', group: 'about', zh: '关于', en: 'About', summary: 'app version, build info and project links', platforms: 'all' }),
]);

export const ROKBOT_SETTINGS_ANCHOR_IDS = Object.freeze(ROKBOT_SETTINGS_CATALOG.map((entry) => entry.id));

export const ROKBOT_REMOVED_UPSTREAM_ANCHORS = Object.freeze([
  'plan', 'billing', 'on-demand', 'cancel-trial', 'manage-plan', 'personal-usage', 'usage-limits',
  'additional-usage', 'usage-resets', 'my-plan', 'unified-plan',
  'update-channel', 'automatic-updates', 'update-computer', 'reset-computer',
  'security-keys', 'passkeys', 'vault', 'selfie', 'team-bots',
]);

export const ROKBOT_SETTINGS_LEGACY_ALIASES = Object.freeze({
  'usage-and-billing': 'usage',
  'usage-breakdown': 'usage',
  'grok-bot-usage': 'usage',
  'personal-usage': 'usage',
  'update-channel': 'updates',
  'automatic-updates': 'updates',
  'grok-bot-updates': 'updates',
  'rokbot-updates': 'updates',
  'update-computer': 'remote-desktop',
  'reset-computer': 'remote-desktop',
  'bot-computer': 'remote-desktop',
  'rokbot-about': 'about',
});

const GROUP_LABELS = Object.freeze({
  general: 'General & appearance',
  notifications: 'Notifications',
  models: 'Models & usage',
  computer: 'Computers & connections',
  data: 'Data & migration',
  about: 'About & updates',
});

function groupedAnchorsSummary({ concise = false } = {}) {
  const byGroup = new Map();
  for (const entry of ROKBOT_SETTINGS_CATALOG) {
    if (!byGroup.has(entry.group)) byGroup.set(entry.group, []);
    byGroup.get(entry.group).push(entry);
  }
  const parts = [];
  for (const [group, entries] of byGroup.entries()) {
    const label = GROUP_LABELS[group] || group;
    const list = entries
      .map((entry) => (concise ? entry.id : `${entry.id} (${entry.zh}/${entry.en})`))
      .join(', ');
    parts.push(`${label}: ${list}`);
  }
  return parts.join('; ');
}

export function buildRokBotSettingsLinksClause({ concise = false } = {}) {
  const grouped = groupedAnchorsSummary({ concise });
  if (concise) {
    return (
      `Settings: [label](grokbot://app/v1/settings?id=<anchor>), <anchor> one of: ${grouped}. ` +
      'Examples: [用量](grokbot://app/v1/settings?id=usage), [模型配置](grokbot://app/v1/settings?id=model), [输入建议](grokbot://app/v1/settings?id=input-suggestions). ' +
      'Never emit removed cloud-only anchors (plan, billing, on-demand, cancel-trial, update-channel, automatic-updates, update-computer, reset-computer, security-keys, passkeys, vault, selfie, team-bots). ' +
      'When computer recovery or Host management is needed, link [远程桌面](grokbot://app/v1/settings?id=remote-desktop).'
    );
  }
  return (
    `A settings link is [label](grokbot://app/v1/settings?id=<anchor>), where <anchor> is one of: ${grouped}. ` +
    'Prefer the exact anchor for the user\'s request (e.g. [用量](grokbot://app/v1/settings?id=usage), [模型配置](grokbot://app/v1/settings?id=model), [输入建议](grokbot://app/v1/settings?id=input-suggestions), [主动互动](grokbot://app/v1/settings?id=proactive-interaction), [数据迁移](grokbot://app/v1/settings?id=migrate), [Bot 图标样式](grokbot://app/v1/settings?id=avatar-style), [账户与连接](grokbot://app/v1/settings?id=connection), [应用更新](grokbot://app/v1/settings?id=updates), [关于](grokbot://app/v1/settings?id=about)). ' +
    'Never emit removed cloud-only anchors (plan, billing, on-demand, cancel-trial, update-channel, automatic-updates, update-computer, reset-computer, security-keys, passkeys, vault, selfie, team-bots). ' +
    'When computer recovery or Host management is needed, link [远程桌面](grokbot://app/v1/settings?id=remote-desktop).'
  );
}

export function buildRokBotAppUiDirective() {
  const lines = [
    ROKBOT_APP_UI_DIRECTIVE_MARKER,
    'Use this verified RokBot settings catalog whenever the user asks where a setting lives or asks to open a settings page.',
    'Render settings links in chat using markdown `[label](grokbot://app/v1/settings?id=<anchor>)` (or open them with SendToUser when appropriate). Match the user\'s language for `[label]` and only use `<anchor>` values from this catalog:',
  ];
  const byGroup = new Map();
  for (const entry of ROKBOT_SETTINGS_CATALOG) {
    if (!byGroup.has(entry.group)) byGroup.set(entry.group, []);
    byGroup.get(entry.group).push(entry);
  }
  for (const [group, entries] of byGroup.entries()) {
    const items = entries.map((e) => `\`${e.id}\` (${e.zh} / ${e.en}: ${e.summary})`).join('; ');
    lines.push(`- ${GROUP_LABELS[group] || group}: ${items}`);
  }
  lines.push(
    'Do not reference `/home/box/reference/app-ui.md` or removed cloud-only settings (`plan`, `billing`, `on-demand`, `cancel-trial`, `update-channel`, `automatic-updates`, `update-computer`, `reset-computer`, `security-keys`, `passkeys`, `vault`, `selfie`, `team-bots`).',
  );
  return lines.join('\n');
}

/**
 * Rewrite upstream Grok Bot settings deep-link guidance and stale app-ui.md references
 * into RokBot's canonical settings catalog.
 */
export function rewriteRokBotSettingsGuidance(text) {
  if (typeof text !== 'string' || text.length === 0) return text;
  let out = text;

  // 1. Replace upstream example deep links in SendToUser description leads and recovery hints.
  out = out.replace(
    /\[Update Track\]\(grokbot:\/\/app\/v1\/settings\?id=update-channel\)/g,
    '[用量](grokbot://app/v1/settings?id=usage)',
  );
  out = out.replace(
    /\[Update Bot(?:'|’)s Computer\]\(grokbot:\/\/app\/v1\/settings\?id=update-computer\)/g,
    '[远程桌面](grokbot://app/v1/settings?id=remote-desktop)',
  );
  out = out.replace(
    /\[Reset Bot(?:'|’)s Computer\]\(grokbot:\/\/app\/v1\/settings\?id=reset-computer\)/g,
    '[远程桌面](grokbot://app/v1/settings?id=remote-desktop)',
  );
  out = out.replace(
    /,?\s*not "Settings, Updates, Update Track"/g,
    '',
  );

  // 2. Replace verbose and concise upstream settings anchor clauses in SendToUser descriptions.
  const verboseSettingsRe = /(?:A settings row is|Settings row:) \[label\]\(grokbot:\/\/app\/v1\/settings\?id=<anchor>\), (?:where <anchor> is one of: |<anchor> of the owner's account: )[^.]+\. Stuck or reset\? Link update-computer first, then reset-computer\./g;
  out = out.replace(verboseSettingsRe, () => buildRokBotSettingsLinksClause({ concise: false }));

  const conciseSettingsRe = /Settings: \[label\]\(grokbot:\/\/app\/v1\/settings\?id=<anchor>\), (?:<anchor> one of: |<anchor> of the owner's account: )[^.]+\. When stuck, link update-computer before reset-computer\./g;
  out = out.replace(conciseSettingsRe, () => buildRokBotSettingsLinksClause({ concise: true }));

  // 3. Replace upstream app-ui.md section leads with RokBot's direct settings catalog.
  const appUiSectionRe = /## The (?:Grok Bot|RokBot) app UI\s*\n+[^\n]*(?:\/home\/box\/reference\/app-ui\.md|app-ui\.md)[^\n]*/g;
  out = out.replace(appUiSectionRe, () => buildRokBotAppUiDirective());

  const appUiLineRe = /(?:A verified map of (?:Grok Bot|RokBot)'s (?:real )?interface|(?:Grok Bot|RokBot)'s verified UI map)[^\n]*\/home\/box\/reference\/app-ui\.md[^\n]*/g;
  out = out.replace(appUiLineRe, () => buildRokBotAppUiDirective());

  return out;
}
