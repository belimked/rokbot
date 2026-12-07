// Appended to 1.7.0 eagerApp (Windows, macOS, Linux, and Web).
// Maps RokBot's remapped & custom settings anchors to:
// 1. Clean chat deep-link pill previews in `jZ` (`rokSettingsLinkPreview`)
// 2. Accurate tab/section/scroll navigation in `_S` (`rokPrepareSettingsOpen`)
const ROK_GROUP_LABELS = {
  general: ['通用与外观', 'General & appearance'],
  notifications: ['通知', 'Notifications'],
  models: ['模型与用量', 'Models & usage'],
  computer: ['电脑与连接', 'Computers'],
  data: ['数据与迁移', 'Data & migration'],
  about: ['关于', 'About'],
};

const ROK_SETTINGS_META = {
  // Models & usage (mounted inside General pane in 1.7.0, isolated by settings-nav.cjs virtual sections)
  model: {
    canonical: 'model', tab: 'general', group: 'models', section: 'model', anchor: 'model',
    title: ['模型配置', 'Models'],
    desc: ['管理模型服务商、默认对话模型、备用路由及各 Bot 独立模型配置。', 'Configure model providers, chat models, fallback routes, and per-Bot overrides.'],
  },
  usage: {
    canonical: 'usage', tab: 'general', group: 'models', section: 'usage', anchor: 'usage',
    title: ['用量', 'Usage'],
    desc: ['查看今日、近 7 天与近 30 天 Token 用量、请求数与模型分布。', 'View today, 7-day, and 30-day token usage, request counts, and model breakdown.'],
  },
  'usage-and-billing': { aliasOf: 'usage' },
  'usage-breakdown': { aliasOf: 'usage' },
  'grok-bot-usage': { aliasOf: 'usage' },
  'personal-usage': { aliasOf: 'usage' },
  plan: { aliasOf: 'usage' },
  'manage-plan': { aliasOf: 'usage' },
  'my-plan': { aliasOf: 'usage' },
  'usage-limits': { aliasOf: 'usage' },
  'additional-usage': { aliasOf: 'usage' },
  'usage-resets': { aliasOf: 'usage' },
  'on-demand': { aliasOf: 'usage' },
  billing: { aliasOf: 'usage' },
  'cancel-trial': { aliasOf: 'usage' },
  'unified-plan': { aliasOf: 'usage' },

  // Custom General & appearance sections
  'avatar-style': {
    canonical: 'avatar-style', tab: 'general', group: 'general', section: 'general', anchor: 'avatar-style',
    title: ['Bot 图标样式', 'Bot icon style'],
    desc: ['切换 RokBot 动态主题图标或官方默认图标样式。', 'Choose between RokBot dynamic icon styles or the official orb.'],
  },
  'list-arrangement': {
    canonical: 'list-arrangement', tab: 'general', group: 'general', section: 'general', anchor: 'list-arrangement',
    title: ['会话列表', 'Chat list'],
    desc: ['按最近消息状态自动分组，或使用默认 Bot 列表排序。', 'Group chats by recent message status or use the default bot list order.'],
  },
  voice: {
    canonical: 'voice', tab: 'general', group: 'general', section: 'general', anchor: 'voice',
    title: ['语音', 'Voice'],
    desc: ['开启或关闭实时语音通话功能。', 'Enable or disable realtime voice calls.'],
  },
  connection: {
    canonical: 'connection', tab: 'general', group: 'general', section: 'general', anchor: 'account', action: 'connection',
    title: ['账户与连接', 'Account & connection'],
    desc: ['查看 Host 连接地址、配对凭据、切换本地账号或修改密码。', 'Manage Host connection URL, pairing credentials, local accounts, and password.'],
  },
  'input-suggestions': {
    canonical: 'input-suggestions', tab: 'general', group: 'general', section: 'input-suggestions', anchor: 'input-suggestions',
    title: ['输入建议', 'Input suggestions'],
    desc: ['配置 AI 联想回复、行内补全、常用短语与语音输入习惯。', 'Configure AI reply suggestions, inline completion, quick phrases, and voice habits.'],
  },

  // Notifications & proactive
  'proactive-interaction': {
    canonical: 'proactive-interaction', tab: 'general', group: 'notifications', section: 'proactive-interaction', anchor: 'proactive-interaction',
    title: ['主动互动', 'Proactive interactions'],
    desc: ['设置任务进度主动汇报、人设主动触达频率及各 Bot 开关。', 'Configure proactive progress updates, persona check-in cadence, and per-Bot toggles.'],
  },

  // Computers & connected apps
  'remote-desktop': {
    canonical: 'remote-desktop', tab: 'computer', group: 'computer', section: 'computer', anchor: 'remote-desktop',
    title: ['远程桌面', 'Remote desktop'],
    desc: ['打开 Host 管理界面，管理 Bot 运行环境与沙盒容器。', 'Open Host management to manage the Bot runtime environment.'],
  },
  'update-computer': { aliasOf: 'remote-desktop' },
  'reset-computer': { aliasOf: 'remote-desktop' },
  'bot-computer': { aliasOf: 'remote-desktop' },

  // Data & migration
  migrate: {
    canonical: 'migrate', tab: 'general', group: 'data', section: 'data', anchor: 'migrate',
    title: ['数据迁移', 'Data migration'],
    desc: ['从 Grok Bot 或备份包导入/导出 Bot、记忆、笔记与设置。', 'Import or export Bots, memories, notes, and settings.'],
  },

  // About & updates
  updates: {
    canonical: 'updates', tab: 'updates', group: 'about', section: 'updates', anchor: 'rokbot-updates',
    title: ['应用更新', 'Updates'],
    desc: ['查看当前 RokBot 版本、检查新版本或重启安装更新。', 'Check current RokBot version, look for updates, or restart to install.'],
  },
  'update-status': {
    canonical: 'update-status', tab: 'updates', group: 'about', section: 'updates', anchor: 'update-status',
    title: ['版本更新', 'Software updates'],
    desc: ['查看更新检查进度与下载状态。', 'View software update check progress and download status.'],
  },
  'rokbot-updates': { aliasOf: 'updates' },
  'grok-bot-updates': { aliasOf: 'updates' },
  'update-channel': { aliasOf: 'updates' },
  'automatic-updates': { aliasOf: 'updates' },
  about: {
    canonical: 'about', tab: 'updates', group: 'about', section: 'about', anchor: 'rokbot-about',
    title: ['关于', 'About'],
    desc: ['查看 RokBot 版本信息、构建详情与项目主页。', 'View RokBot version, build details, and project links.'],
  },
  'rokbot-about': { aliasOf: 'about' },

  // Removed upstream anchors redirected safely to General so pills never crash or point to dead tabs
  'security-keys': {
    canonical: 'account', tab: 'general', group: 'general', section: 'general', anchor: 'account',
    title: ['账户', 'Account'],
    desc: ['查看当前本地账户与连接设置。', 'Manage your local account and connection settings.'],
  },
  passkeys: { aliasOf: 'connection' },
  vault: { aliasOf: 'general' },
  selfie: { aliasOf: 'avatar-style' },
  'team-bots': { aliasOf: 'general' },
};

function rokResolveSettingMeta(rawId) {
  const key = String(rawId || '').trim().toLowerCase();
  if (!key) return null;
  const entry = ROK_SETTINGS_META[key];
  if (!entry) return null;
  if (entry.aliasOf) return ROK_SETTINGS_META[entry.aliasOf] || null;
  return entry;
}

function rokSettingsLabelDescriptor(rawId) {
  const meta = rokResolveSettingMeta(rawId);
  const label = meta
    ? grokText(meta.title[0], meta.title[1])
    : String(rawId || 'Settings');
  return { id: `rokbot.setting.${meta?.canonical || String(rawId || 'general')}`, message: label };
}

function rokSettingsLinkPreview(rawId, _botLabel, translate) {
  const meta = rokResolveSettingMeta(rawId);
  if (!meta) return null;
  const groupPair = ROK_GROUP_LABELS[meta.group] || ROK_GROUP_LABELS.general;
  const sectionName = grokText(groupPair[0], groupPair[1]);
  return {
    kind: 'setting',
    status: 'ready',
    title: grokText(meta.title[0], meta.title[1]),
    byline: translate({ id: 'X4z0C9', values: { section: sectionName } }),
    description: meta.desc ? grokText(meta.desc[0], meta.desc[1]) : '',
    icon: { kind: 'glyph', name: 'gear' },
    actionLabel: translate({ id: '6ER1KZ' }),
  };
}

function rokClassifyOfficialTarget(rawId, gates) {
  const key = String(rawId || '').trim().toLowerCase();
  if (!key) return null;
  if (key === 'notifications' || key === 'notification-sound' || key === 'notification-sound-enabled') {
    return { tab: 'general', group: 'notifications', section: 'notifications', anchor: key, title: grokText('通知', 'Notifications') };
  }
  if (key === 'permissions') {
    return gates?.isPermissionsPanelOn
      ? { tab: 'permissions', group: 'data', section: 'permissions', anchor: 'permissions', title: grokText('权限', 'Permissions') }
      : { tab: 'general', group: 'data', section: 'data', anchor: 'permissions', title: grokText('权限', 'Permissions') };
  }
  if (key === 'auto-review' || key === 'auto-review-rules' || key === 'always-ask-rules' || key === 'allow-without-asking-rules' || key === 'data-sharing' || key === 'import-memory') {
    return { tab: 'general', group: 'data', section: 'data', anchor: key, title: grokText('数据与迁移', 'Data & migration') };
  }
  if (key === 'connected-apps') {
    return gates?.isConnectedAppsOn
      ? { tab: 'connected-apps', group: 'computer', section: 'connected-apps', anchor: 'connected-apps', title: grokText('已连接应用', 'Connected apps') }
      : { tab: 'general', group: 'general', section: 'general', anchor: 'connected-apps', title: grokText('已连接应用', 'Connected apps') };
  }
  if (key === 'computer' || key === 'computers' || key === 'local-execution' || key === 'your-computer' || key === 'manage-devices' || key === 'computer-use' || key === 'egress') {
    return { tab: 'computer', group: 'computer', section: 'computer', anchor: key, title: grokText('电脑', 'Computer') };
  }
  if (key === 'updates' || key === 'update-status') {
    return { tab: 'updates', group: 'about', section: 'updates', anchor: key, title: grokText('应用更新', 'Updates') };
  }
  return { tab: 'general', group: 'general', section: 'general', anchor: key, title: grokText('通用与外观', 'General & appearance') };
}

function rokPrepareSettingsOpen(rawId, gates) {
  const meta = rokResolveSettingMeta(rawId);
  const resolved = meta
    ? {
        tab: meta.tab,
        group: meta.group,
        section: meta.section,
        anchor: meta.anchor,
        action: meta.action || null,
        title: grokText(meta.title[0], meta.title[1]),
      }
    : rokClassifyOfficialTarget(rawId, gates);
  if (!resolved) return null;

  const win = globalThis.window;
  const target = {
    group: resolved.group,
    section: resolved.section,
    anchor: resolved.anchor,
    ...(resolved.action ? { action: resolved.action } : {}),
    title: resolved.title,
    at: Date.now(),
  };
  if (win) {
    win.__rokbotPendingSettingsTarget = target;
    if (resolved.action === 'connection') {
      win.__grokLocalConnectionRequested = true;
    }
    try {
      const ev = typeof win.CustomEvent === 'function'
        ? new win.CustomEvent('rokbot-local:open-settings-target', { detail: target })
        : new Event('rokbot-local:open-settings-target');
      win.dispatchEvent?.(ev);
    } catch {}
  }
  return { tab: resolved.tab, anchor: resolved.anchor };
}

if (typeof globalThis.window?.addEventListener === 'function' && !globalThis.window.__rokConnectBridgeInstalled) {
  globalThis.window.__rokConnectBridgeInstalled = true;
  globalThis.window.addEventListener('rokbot-local:connect-request', () => {
    globalThis.window.__grokLocalConnectionRequested = true;
    globalThis.window.dispatchEvent?.(new Event('grokbot-local:connect-request'));
  });
}
