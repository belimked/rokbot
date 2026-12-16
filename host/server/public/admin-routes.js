// The admin console's page registry and router. Pure data and functions (no DOM, no i18n), so
// host/tests can import it directly. Labels and descriptions are Chinese source strings; the shell
// translates them with t() when it renders (English lives in locales-en.js).
//
// How a page is put together:
//   modules  one entry per page module: id -> [file, exported factory, options?]. app.js creates
//            every module at start-up (they share the 5 s status poll), except those registered with
//            { lazy: true }: those are imported and created on the first visit to a page using them.
//   pages    the left navigation, in order. A page has a group, a title, a one-line description, an icon
//            (icons.js) and one or more tabs (at most 2); every tab has its own URL: #/<page>/<tab>.
//   blocks   what a tab shows: module panels, in order. `only` keeps just the panel parts that match
//            (or contain a match for) one of the selectors; `except` hides matching parts. The page
//            header of a module (its action buttons) shows unless `actions: false`, or `only` is
//            given without `actions: true`. Dialogs are never hidden.
//
// Adding a page (for example a migration upload page):
//   1. write public/<name>.js exporting a factory that fills [data-panel=<id>] and returns { load }
//   2. register it here: modules[<id>] = ['<name>.js', 'createX', { lazy: true }] (drop the options
//      if it needs the status poll from start-up), then add a tab to a page, or a page to `pages`:
//        { id: 'migrate', label: '迁移', blocks: [{ view: 'migrate' }] }
//   3. add English strings for the new labels to locales-en.js.
// Old `?view=` links and `#anchors` keep working through `legacyViews` and `legacyAnchors`.

export const modules = {
  overview: ['overview.js', 'createOverview'],
  general: ['general.js', 'createGeneral'],
  model: ['model.js', 'createModelPage'],
  speech: ['speech.js', 'createSpeechPage'],
  media: ['media.js', 'createMediaEditor'],
  'web-services': ['media-web.js', 'createWebServicesEditor'],
  harness: ['harness.js', 'createHarnessEditor'],
  skills: ['skills.js', 'createSkillsEditor'],
  apps: ['apps.js', 'createApps'],
  prompts: ['prompts.js', 'createPromptEditor'],
  devices: ['devices.js', 'createDevices'],
  'web-client': ['web-client.js', 'createWebClientPage'],
  updates: ['updates.js', 'createUpdatesPage'],
  'client-features': ['client-features.js', 'createClientFeaturesPage', { lazy: true }],
  network: ['network.js', 'createNetworkEditor'],
  execution: ['execution.js', 'createExecutionEditor'],
  federation: ['federation.js', 'createFederationEditor'],
  webhooks: ['webhooks.js', 'createWebhookEditor'],
  sharing: ['sharing.js', 'createSharingEditor'],
  usage: ['usage.js', 'createUsagePage'],
  tasks: ['tasks.js', 'createTasksPage', { lazy: true }],
  learning: ['learning.js', 'createLearningPage', { lazy: true }],
  system: ['system.js', 'createSystemPage'],
  diagnostics: ['diagnostics.js', 'createDiagnosticsPage', { lazy: true }],
  backup: ['backup.js', 'createBackupPage', { lazy: true }],
  vault: ['vault.js', 'createVaultPage', { lazy: true }],
  migrate: ['migrate.js', 'createMigratePage', { lazy: true }],
  users: ['users.js', 'createUsersPage'],
};

// The model form keeps one save bar for all of its sections; both model tabs show it.
const modelSave = ['#legacy-routing-notice', '#model-error', '#model-form > .actions'];

export const pages = [
  { id: 'overview', group: '日常', label: '概览', icon: 'overview', layout: 'overview',
    description: '运行状态、今日用量和需要处理的事项。',
    tabs: [{ id: 'home', label: '概览', blocks: [{ view: 'overview' }] }] },

  { id: 'usage', group: '日常', label: '用量统计', icon: 'chart', layout: 'wide',
    description: '按时间、模型、服务商和 Bot 查看 Token、请求次数与花费，可导出 CSV。',
    tabs: [{ id: 'report', label: '用量统计', blocks: [{ view: 'usage' }] }] },

  { id: 'tasks', group: '日常', label: '任务与互动', icon: 'tasks', layout: 'wide',
    description: '查看各 Bot 的实时任务进度与后台子任务，并按 Bot 人设配置主动互动策略。',
    tabs: [
      { id: 'board', label: '任务进度', blocks: [{ view: 'tasks', only: ['#tasks-board-section', '#run-limit-section'] }] },
      { id: 'proactive', label: '主动互动', blocks: [{ view: 'tasks', only: ['#proactive-defaults-section', '#proactive-bots-section', '#proactive-history-section'] }] },
    ] },

  { id: 'learning', group: '日常', label: '定期学习', icon: 'book', layout: 'wide',
    description: '让 Bot 定期从知识库了解与自己岗位有关的新内容，并设置多久学习一次。',
    tabs: [{ id: 'main', label: '定期学习', blocks: [{ view: 'learning' }] }] },

  { id: 'bots', group: 'Bot', label: 'Bot 与数据', icon: 'toggles',
    description: '开关 Bot 的内置能力，以及打包发布或导入分享的 Bot 与技能。',
    tabs: [
      { id: 'harness', label: '内置能力', summary: 'harness', blocks: [{ view: 'harness' }] },
      { id: 'sharing', label: '分享', summary: 'sharing', blocks: [{ view: 'sharing' }] },
    ] },

  { id: 'skills', group: 'Bot', label: '技能', icon: 'book',
    description: '管理可复用的技能说明与工作流，供 Bot 按需调用。',
    tabs: [{ id: 'list', label: '技能', summary: 'skills', blocks: [{ view: 'skills' }] }] },

  { id: 'apps', group: 'Bot', label: '应用', icon: 'plug',
    description: '管理开源 MCP 预置、已授权的第三方应用与自定义连接器。',
    tabs: [{ id: 'list', label: '应用', summary: 'apps', blocks: [{ view: 'apps' }] }] },

  { id: 'prompts', group: 'Bot', label: '提示词', icon: 'text', layout: 'wide',
    description: '查看、编辑和对比 Bot 使用的系统提示词与工具说明。',
    tabs: [{ id: 'editor', label: '提示词', blocks: [{ view: 'prompts' }] }] },

  { id: 'webhooks', group: 'Bot', label: 'Webhook', icon: 'bolt',
    description: '配置外部事件触发的自动化 Webhook 与签名凭证。',
    tabs: [{ id: 'list', label: 'Webhook', summary: 'webhooks', blocks: [{ view: 'webhooks', except: ['section:has(#hook-events)'] }] }] },

  { id: 'devices', group: '电脑与设备', label: '设备与配对', icon: 'devices',
    description: '生成配对码，查看和管理已配对的桌面端与移动端设备。',
    tabs: [{ id: 'list', label: '设备与配对', summary: 'devices',
      blocks: [{ view: 'devices', actions: true, only: ['#pairing-panel', 'section:has(#device-list)'] }] }] },

  { id: 'notifications', group: '电脑与设备', label: '通知与推送', icon: 'bell',
    description: '设置通知频率、发送测试通知，并配置 Apple 与 Android 推送通道。',
    tabs: [{ id: 'main', label: '通知与推送',
      blocks: [{ view: 'devices', only: ['section:has(#notification-frequency)', 'section:has(#device-test-agent)', '#push-form'] }] }] },

  { id: 'client-features', group: '电脑与设备', label: '功能推送', icon: 'toggles',
    description: '选择推送给桌面端用户的功能，以及推送给谁。',
    tabs: [{ id: 'main', label: '功能推送', blocks: [{ view: 'client-features' }] }] },

  { id: 'network', group: '电脑与设备', label: '远程访问', icon: 'link',
    description: '配置 Host 对外访问地址与 Tailcat 远程连接。',
    tabs: [{ id: 'main', label: '远程访问', summary: 'network', blocks: [{ view: 'network' }] }] },

  { id: 'execution', group: '电脑与设备', label: '执行环境', icon: 'monitor',
    description: '连接和配置 Bot 运行命令与浏览器任务的执行电脑或 Instabox。',
    tabs: [{ id: 'main', label: '执行环境', summary: 'execution', blocks: [{ view: 'execution' }] }] },

  { id: 'federation', group: '电脑与设备', label: 'Host 协作', icon: 'swap',
    description: '配置本机协作身份，并与其它 RokBot Host 建立配对协作。',
    tabs: [{ id: 'main', label: 'Host 协作', summary: 'federation', blocks: [{ view: 'federation' }] }] },

  { id: 'models', group: '模型与对外', label: '模型', icon: 'model',
    description: '接入模型服务，配置模型档案、默认路由、备用模型和场景模型。',
    tabs: [
      { id: 'providers', label: '服务与档案', summary: 'model',
        blocks: [{ view: 'model', only: ['section:has(#model-providers)', 'section:has(#sync-model-contexts)', ...modelSave] }] },
      { id: 'routing', label: '路由与备用', summary: 'routes',
        blocks: [{ view: 'model', only: ['section:has(#model-default-route)', '#model-scenario-section', 'section:has(#model-bot-routes)',
          '#model-adaptive-section', ...modelSave] }] },
    ] },
  { id: 'speech', group: '模型与对外', label: '语音', icon: 'voice',
    description: '配置语音识别、实时语音通话、候选音色与试听。',
    tabs: [{ id: 'main', label: '语音', summary: 'speech', blocks: [{ view: 'speech' }] }] },

  { id: 'media', group: '模型与对外', label: '图片与视频', icon: 'image',
    description: '配置图片与视频生成的供应商、模型清单与默认模型。',
    tabs: [{ id: 'main', label: '图片与视频', summary: 'media', blocks: [{ view: 'media' }] }] },

  { id: 'web-tools', group: '模型与对外', label: '联网工具', icon: 'globe',
    description: '配置搜索与网页抓取服务、模型路由规则并在线测试。',
    tabs: [{ id: 'main', label: '联网工具', summary: 'web-services', blocks: [{ view: 'web-services' }] }] },

  { id: 'web-client', group: '模型与对外', label: '网页版', icon: 'window',
    description: '管理网页版客户端的访问入口与前端界面包。',
    tabs: [{ id: 'main', label: '网页版', summary: 'web-client', blocks: [{ view: 'web-client' }] }] },

  { id: 'updates', group: '模型与对外', label: '客户端更新', icon: 'package',
    description: '发布桌面端、安卓和 iOS 客户端更新包、iOS OTA 与清单签名公钥。',
    tabs: [
      { id: 'releases', label: '版本发布', blocks: [{ view: 'updates', except: ['section:has(#updates-key-spki)'] }] },
      { id: 'signing', label: '签名公钥', blocks: [{ view: 'updates', only: ['section:has(#updates-key-spki)'] }] },
    ] },

  { id: 'users', group: '系统', label: '用户', icon: 'users',
    description: '管理多租户用户、邀请链接、用户配对码与执行容器分配模式。',
    tabs: [{ id: 'list', label: '用户', blocks: [{ view: 'users' }] }] },

  { id: 'account', group: '系统', label: '安全与账号', icon: 'shield',
    description: '个人资料、登录状态，以及客户端修改模型配置的权限。',
    tabs: [{ id: 'admin', label: '安全与账号', blocks: [
      { view: 'general', only: ['#profile-form', 'section:has(#logout)'] },
      { view: 'model', only: ['#model-device-policy'] },
    ] }] },

  { id: 'system', group: '系统', label: '系统设置', icon: 'settings',
    description: '查看 Host 运行信息，并切换控制台界面主题外观。',
    tabs: [
      { id: 'settings', label: '系统设置', blocks: [{ view: 'system' }, { view: 'general', only: ['section:has([data-theme-picker])'] }] },
      { id: 'vault', label: '凭证保险箱', blocks: [{ view: 'vault' }] },
    ] },

  { id: 'diagnostics', group: '系统', label: '运行诊断', icon: 'pulse',
    description: '检查 Host 健康状态、进程资源与本地工具状态，并导出脱敏报告。',
    tabs: [{ id: 'checks', label: '运行诊断', blocks: [{ view: 'diagnostics' }] }] },

  { id: 'backup', group: '系统', label: '备份与迁移', icon: 'archive',
    description: '导出和恢复脱敏配置快照，或从 Grok Bot 迁移历史数据。',
    tabs: [
      { id: 'restore', label: '备份与恢复', blocks: [{ view: 'backup' }] },
      { id: 'migrate', label: '从 Grok Bot 迁移', blocks: [{ view: 'migrate' }] },
    ] },

  { id: 'logs', group: '系统', label: '日志', icon: 'log',
    description: '查看模型路由记录、最近通知与 Webhook 运行记录。',
    tabs: [{ id: 'all', label: '日志', blocks: [
      { view: 'model', only: ['section:has(#routing-log)'] },
      { view: 'devices', only: ['section:has(#notification-list)'] },
      { view: 'webhooks', only: ['section:has(#hook-events)'] },
    ] }] },

];

// Former ?view=<id> values (and their old aliases) -> the page/tab that holds that content now.
export const legacyViews = {
  overview: 'overview/home', general: 'account/admin', profile: 'account/admin',
  model: 'models/providers', speech: 'speech/main', media: 'media/main', 'web-services': 'web-tools/main',
  harness: 'bots/harness', skills: 'skills/list', apps: 'apps/list', plugins: 'apps/list', connectors: 'apps/list',
  prompts: 'prompts/editor', webhooks: 'webhooks/list', sharing: 'bots/sharing', migrate: 'backup/migrate',
  devices: 'devices/list', notifications: 'notifications/main', network: 'network/main', execution: 'execution/main',
  federation: 'federation/main', 'web-client': 'web-client/main', updates: 'updates/releases',
};

// Former in-page anchors (#id) -> [route, element to scroll to once the page shows].
export const legacyAnchors = {
  usage: ['usage/report'], 'usage-view': ['usage/report'], 'usage-title': ['usage/report'],
  attention: ['overview/home', 'attention'], 'overview-groups': ['overview/home', 'overview-groups'], hero: ['overview/home'],
  'model-form': ['models/providers'], 'model-providers': ['models/providers'],
  'model-default-route': ['models/routing', 'model-default-route'], 'model-scenario-section': ['models/routing', 'model-scenario-section'],
  'model-scenario-routes': ['models/routing', 'model-scenario-section'], 'model-bot-routes': ['models/routing', 'model-bot-routes'],
  'model-adaptive-section': ['models/routing', 'model-adaptive-section'], 'model-device-policy': ['account/admin', 'model-device-policy'],
  'routing-log': ['logs/all', 'routing-log'], 'profile-form': ['account/admin', 'profile-form'],
  'pairing-panel': ['devices/list'], 'device-list': ['devices/list', 'device-list'], 'push-form': ['notifications/main', 'push-form'],
  'notification-list': ['logs/all', 'notification-list'], 'hook-events': ['logs/all', 'hook-events'],
  'updates-ios-section': ['updates/releases', 'updates-ios-section'], 'updates-releases': ['updates/releases', 'updates-releases'],
  'updates-key-spki': ['updates/signing'],
  'migrate-root': ['backup/migrate'],
};

const byId = new Map(pages.map(page => [page.id, page]));

export function findPage(id) { return byId.get(id) ?? null; }

/** Normalizes 'page' or 'page/tab' to { page, tab } with existing ids, or null. */
export function lookup(path) {
  const [pageId, tabId] = String(path ?? '').replace(/^\/+|\/+$/g, '').split('/');
  const page = byId.get(pageId);
  if (!page) return null;
  const tab = page.tabs.find(item => item.id === tabId) ?? (tabId ? null : page.tabs[0]);
  return tab ? { page, tab } : null;
}

export const routeHash = (page, tab) => {
  const entry = typeof page === 'string' ? lookup(tab ? `${page}/${tab}` : page) : { page, tab: tab ?? page.tabs[0] };
  if (!entry) return '#/overview';
  return entry.page.tabs.length > 1 || entry.tab !== entry.page.tabs[0] ? `#/${entry.page.id}/${entry.tab.id}` : `#/${entry.page.id}`;
};

/**
 * Resolves the address bar to a route. `hash` is location.hash, `search` is location.search.
 * Returns { page, tab, hash, scrollTo, redirected }: `hash` is the canonical #/page/tab to show,
 * `redirected` is true when the URL used an old form (?view=, #anchor, alias or unknown page).
 */
export function resolve(hash = '', search = '') {
  const raw = decodeURIComponent(String(hash).replace(/^#/, ''));
  const view = new URLSearchParams(search).get('view');
  let path = null, scrollTo = null, redirected = false;
  if (raw.startsWith('/')) {
    const [pagePart, tabPart] = raw.slice(1).split('/');
    if (lookup(raw)) path = raw.slice(1);
    else if (legacyViews[pagePart]) { path = legacyViews[pagePart]; redirected = true; }
    else if (lookup(pagePart)) { path = pagePart; redirected = true; }
    else redirected = Boolean(raw.slice(1) || tabPart);
  } else if (raw) {
    redirected = true;
    if (legacyAnchors[raw]) [path, scrollTo = null] = legacyAnchors[raw];
    else if (legacyViews[raw]) path = legacyViews[raw];
    else if (lookup(raw)) path = raw;
  }
  // An explicit ?view= wins over an empty or unknown hash (that is how links were shared before).
  if (view && (!path || !raw.startsWith('/'))) {
    const fromView = legacyViews[view] ?? (lookup(view) ? view : null);
    if (fromView && !legacyAnchors[raw]) path = fromView;
    redirected = true;
  }
  const entry = lookup(path) ?? lookup('overview');
  return { page: entry.page, tab: entry.tab, hash: routeHash(entry.page, entry.tab), scrollTo, redirected };
}

/** The module ids a tab shows, in order. */
export const viewsOf = tab => [...new Set(tab.blocks.map(block => block.view))];

/** Every module a route may need, used by tests and by the lazy loader. */
export const allViews = () => [...new Set(pages.flatMap(page => page.tabs.flatMap(viewsOf)))];
