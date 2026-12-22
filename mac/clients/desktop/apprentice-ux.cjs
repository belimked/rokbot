// The "apprentice" interface of the list and the chat, for the desktop apps (macOS, Windows, Linux)
// and the Web client. People are not asked to configure anything: they take on an apprentice and
// tell it the work (docs/client-ux-v2.md).
//
// One implementation, two loaders, as group-create.cjs:
//   - desktop: required from preload (apprentice-ux-loader.cjs), asking the Host through the main
//     process (rokbot-local:ux, ux-bridge.mjs);
//   - Web: packaged as client/desktop/apprentice-ux.js, imported by bridge.js
//     (globalThis.RokBotApprenticeUx), asking through the same ux-bridge.mjs over the gateway.
//
// It works on the official renderer from outside, by its class names. Whatever it does not find it
// leaves as it is, so a renderer that changed shows the official interface, not a broken one.
// The functions before "DOM" have no DOM dependency and are exported for unit tests.
(function (root, factory) {
  const api = factory();
  if (typeof module === 'object' && module && module.exports) module.exports = api;
  if (root && typeof root === 'object') root.RokBotApprenticeUx = api;
})(typeof globalThis !== 'undefined' ? globalThis : this, function () {
  'use strict';

  // ---- the interface switches the Host sends (host/server/client-features.mjs) ------------------

  const INTERFACE_DEFAULTS = Object.freeze({
    version: 1,
    show: Object.freeze({ apps: false, manageApps: false, groups: false, experts: true, cost: true, fullSettings: false, fullProfile: false }),
    jobs: Object.freeze(['平面设计师', '文员', '跟单', '出图']),
    contact: '',
    text: Object.freeze({}),
  });
  const CACHE_KEY = 'rokbot.interface.v1';
  const JOB_LIMIT = 6, JOB_LENGTH = 12, CONTACT_LENGTH = 60, TEXT_LIMIT = 60, TEXT_LENGTH = 120;
  const TEXT_KEY = /^[a-z][A-Za-z0-9.]{0,40}$/;

  const line = (value, limit) => typeof value === 'string' ? value.replace(/\s+/g, ' ').trim().slice(0, limit) : '';

  /** Whatever arrives, a complete table comes out: a missing or broken part takes its built-in value. */
  function normalizeInterface(raw) {
    const value = raw && typeof raw === 'object' && !Array.isArray(raw) ? raw : {};
    const show = {};
    for (const [key, fallback] of Object.entries(INTERFACE_DEFAULTS.show)) show[key] = typeof value.show?.[key] === 'boolean' ? value.show[key] : fallback;
    const jobs = [...new Set((Array.isArray(value.jobs) ? value.jobs : []).map(job => line(job, JOB_LENGTH)).filter(Boolean))].slice(0, JOB_LIMIT);
    const text = {};
    const entries = value.text && typeof value.text === 'object' && !Array.isArray(value.text) ? Object.entries(value.text) : [];
    for (const [key, item] of entries.slice(0, TEXT_LIMIT)) if (TEXT_KEY.test(key) && line(item, TEXT_LENGTH)) text[key] = line(item, TEXT_LENGTH);
    return { version: 1, show, jobs: jobs.length ? jobs : [...INTERFACE_DEFAULTS.jobs], contact: line(value.contact, CONTACT_LENGTH), text,
      // The Host's desktop is off: bot-profile.cjs hides the computer entry (display only).
      ...(value.desktop === false ? { desktop: false } : {}),
      // This account's system assistant: its menus leave out "Delete" (the Host refuses it anyway).
      ...(Array.isArray(value.systemAssistants) && value.systemAssistants.some(id => typeof id === 'string' && /^[A-Za-z0-9_-]{1,128}$/.test(id))
        ? { systemAssistants: value.systemAssistants.filter(id => typeof id === 'string' && /^[A-Za-z0-9_-]{1,128}$/.test(id)).slice(0, 8) } : {}) };
  }

  // ---- wording ----------------------------------------------------------------------------------

  // Words people who only want work done should not have to learn. No text of this interface may
  // contain them (unit-tested over the Chinese table).
  const BANNED_WORDS = ['Bot', 'Agent', 'MCP', 'Skill', '技能', 'Token', '并发', '镜像', '画像', '连接器', '插件', 'Host', '模板', '试用期', '转正', '额度'];

  const TEXT = {
    zh: {
      'plus.label': '添加',
      'hire.title': '招一个学徒',
      'hire.subtitle': '自己招一个，从头教它做你的活',
      'hire.name': '新学徒',
      'hire.busy': '正在招…',
      'hire.failed': '没招成，请稍后再试；一直不行请联系管理员',
      'hire.job': '岗位',
      'hire.jobHint': '例如：外贸跟单',
      'hire.jobMissing': '先写上岗位',
      'hire.nameLabel': '名字（可不填）',
      'hire.nameHint': '不填就用岗位名',
      'hire.duties': '职责（可不填）',
      'hire.dutiesHint': '一行一条；不填它会自己学',
      'hire.submit': '招进来',
      'hire.cancel': '取消',
      'expert.title': '请一个专家',
      'expert.subtitle': '请一个已经会干活的来帮忙',
      'experts.loading': '正在找…',
      'experts.empty': '还没有可以请的专家，请联系管理员',
      'experts.use': '用它',
      'experts.using': '正在请…',
      'experts.failed': '没请成，请稍后再试',
      'experts.close': '关闭',
      'empty.title': '先招一个学徒',
      'empty.body': '它学会你交代的活，就能开始干。比如：做一张新品海报。',
      'empty.action': '招一个学徒',
      'empty.expert': '已经有会干活的？请一个专家',
      'list.label': '名单',
      'list.empty': '还没有学徒',
      'learning.badge': '学习中',
      'learning.ask': '告诉它做什么岗位。点一个，或者自己写：',
      'learning.card': '正在学习这份工作，学完会告诉你。建议等学完再派活。',
      'learning.stalled': '还没定下来要做什么，直接告诉它就行。',
      'status.working': '在干活',
      'status.idle': '空闲',
      'status.down': '暂时用不了',
      'preview.working': '正在做：{task}',
      'preview.down': '暂时用不了',
      'down.card': '{name}暂时用不了，请联系管理员：{contact}',
      'down.cardNoContact': '{name}暂时用不了，请联系管理员。',
      'room.free': '还有空位',
      'room.queue': '要排队',
      'decide.deny': '先不要',
      'decide.title': '这一步要你同意',
      'decide.titleComputer': '这件活要用你电脑上的软件',
      'decide.ask': '允许它这样做吗？',
      'about.version': '版本 {version}',
      'settings.title': '设置',
      'feedback.title': '我要反馈/吐槽',
      'feedback.unread': '有新回复',
      'feedback.failed': '暂时打不开，请稍后再试',
      'local.title': '允许操作本机已安装的软件',
      'local.hint': '关着的时候学徒不会打开你电脑上的任何软件',
      'local.failed': '没有保存上，请稍后再试',
      'cost.title': '费用明细',
      'cost.month': '本月',
      'cost.today': '今天',
      'cost.last7': '近 7 天',
      'cost.last30': '近 30 天',
      'cost.lastMonth': '上个月',
      'cost.byMember': '本月按学徒',
      'cost.other': '其他',
      'cost.note': '按管理员定的价格算，仅供参考。',
      'cost.unpriced': '管理员还没有定价格，暂时算不出花了多少。',
      'cost.failed': '暂时看不到费用，请稍后再试。',
      'cost.partial': '有一部分没有定价，没算在里面。',
      'cost.loading': '正在算…',
      'cost.back': '设置',
      'cost.line': '本月已花 {amount}',
      'contact.title': '联系管理员',
      'contact.body': '管理员：{contact}',
      'contact.none': '管理员还没有留联系方式，请直接找你们的管理员。',
      'contact.copy': '复制',
      'contact.copied': '已复制',
      'signout': '退出登录',
      'close': '关闭',
    },
    en: {
      'plus.label': 'Add',
      'hire.title': 'Take on an apprentice',
      'hire.subtitle': 'Start with a new one and teach it your work',
      'hire.name': 'New apprentice',
      'hire.busy': 'Taking one on…',
      'hire.failed': 'That did not work. Try again later, or ask your administrator.',
      'hire.job': 'Position',
      'hire.jobHint': 'For example, order coordinator',
      'hire.jobMissing': 'Enter a position first',
      'hire.nameLabel': 'Name (optional)',
      'hire.nameHint': 'Leave empty to use the position',
      'hire.duties': 'Duties (optional)',
      'hire.dutiesHint': 'One per line. Leave empty and it learns them',
      'hire.submit': 'Take on',
      'hire.cancel': 'Cancel',
      'expert.title': 'Bring in an expert',
      'expert.subtitle': 'Get one that already knows the work',
      'experts.loading': 'Looking…',
      'experts.empty': 'There are no experts to bring in yet. Ask your administrator.',
      'experts.use': 'Use it',
      'experts.using': 'Bringing it in…',
      'experts.failed': 'That did not work. Try again later.',
      'experts.close': 'Close',
      'empty.title': 'Take on an apprentice first',
      'empty.body': 'Once it has learned the work you give it, it can start. For example: make a poster for a new product.',
      'empty.action': 'Take on an apprentice',
      'empty.expert': 'Have one that already knows the work? Bring in an expert',
      'list.label': 'List',
      'list.empty': 'No apprentices yet',
      'learning.badge': 'Learning',
      'learning.ask': 'Tell it what position it is for. Pick one, or write your own:',
      'learning.card': 'It is learning this job and will tell you when it is done. Best to wait until then before giving it work.',
      'learning.stalled': 'Its work is not settled yet. Just tell it what to do.',
      'status.working': 'Working',
      'status.idle': 'Free',
      'status.down': 'Out of order',
      'preview.working': 'Working on: {task}',
      'preview.down': 'Out of order for now',
      'down.card': '{name} is out of order for now. Ask your administrator: {contact}',
      'down.cardNoContact': '{name} is out of order for now. Ask your administrator.',
      'room.free': 'Room available',
      'room.queue': 'There is a queue',
      'decide.deny': 'Not now',
      'decide.title': 'This step needs your OK',
      'decide.titleComputer': 'This work uses software on your computer',
      'decide.ask': 'Allow it to do this?',
      'about.version': 'Version {version}',
      'settings.title': 'Settings',
      'feedback.title': 'Feedback',
      'feedback.unread': 'new reply',
      'feedback.failed': 'That cannot be opened right now. Try again later.',
      'local.title': 'Allow using the software installed on this computer',
      'local.hint': 'While it is off, apprentices open no software on your computer',
      'local.failed': 'That was not saved. Try again later.',
      'cost.title': 'Spending',
      'cost.month': 'This month',
      'cost.today': 'Today',
      'cost.last7': 'Last 7 days',
      'cost.last30': 'Last 30 days',
      'cost.lastMonth': 'Last month',
      'cost.byMember': 'This month by apprentice',
      'cost.other': 'Others',
      'cost.note': 'Worked out with the prices your administrator set; for reference only.',
      'cost.unpriced': 'Your administrator has not set prices yet, so the spending cannot be worked out.',
      'cost.failed': 'The spending cannot be shown right now. Try again later.',
      'cost.partial': 'Part of it has no price and is not included.',
      'cost.loading': 'Working it out…',
      'cost.back': 'Settings',
      'cost.line': 'Spent this month {amount}',
      'contact.title': 'Contact your administrator',
      'contact.body': 'Administrator: {contact}',
      'contact.none': 'Your administrator has not left contact details. Please ask them directly.',
      'contact.copy': 'Copy',
      'contact.copied': 'Copied',
      'signout': 'Sign out',
      'close': 'Close',
    },
  };

  function isZh(lang) {
    const value = String(lang ?? '').toLowerCase();
    return value === '' || value.startsWith('zh');
  }

  /** The text of a key: what the Host sent for it, else the built-in one of the language. */
  function textOf(iface, zh, key, vars) {
    const template = iface?.text?.[key] ?? TEXT[zh ? 'zh' : 'en'][key] ?? TEXT.zh[key] ?? '';
    return template.replace(/\{([a-z]+)\}/g, (_match, name) => String(vars?.[name] ?? ''));
  }

  // ---- what the list says about a member ----------------------------------------------------------

  // After this long without its work settled, the wait is no longer shown as progress...
  const LEARNING_WAIT_MS = 10 * 60_000;
  // ...and after this long it is not called learning any more (somebody who never answered).
  const LEARNING_SHOWN_MS = 24 * 60 * 60_000;
  // How often the Host is asked while one is learning.
  const LEARNING_POLL_MS = 15_000;

  // What the Host says about learning (GET /local/apprentice-learning, docs/client-ux-v2.md section
  // 17): agentId -> { state, startedAt }, or null for a Host before the learning period.
  let hostLearning = null;
  function setHostLearning(items) {
    hostLearning = items && typeof items === 'object' ? new Map(Object.entries(items)) : null;
  }

  /**
   * '' | 'learning' | 'stalled' | 'untitled'. With the Host's word, an apprentice taken on with a
   * position is learning until the Host says it is done; one without a position does not learn
   * ('untitled' while it is new: the card asks for the position). Before that Host, an apprentice is
   * learning from the moment it is taken on until its work is written down.
   */
  function learningState(agent, now, host = hostLearning) {
    if (!agent || agent.isGroup === true) return '';
    if (host) {
      if (host.get(agent.id)?.state === 'learning') return 'learning';
      if (agent.hasDuties === true || String(agent.title ?? '').trim() !== '') return '';
      const created = Number(agent.createdAt) || 0;
      return created > 0 && Number(now) - created < LEARNING_SHOWN_MS ? 'untitled' : '';
    }
    // A position or duties written down (created with them, or confirmed since): not an apprentice.
    if (agent.hasDuties === true || String(agent.title ?? '').trim() !== '') return '';
    const age = Number(now) - (Number(agent.createdAt) || 0);
    if (!(Number(agent.createdAt) > 0) || age >= LEARNING_SHOWN_MS) return '';
    return age >= LEARNING_WAIT_MS ? 'stalled' : 'learning';
  }

  /** 'working' | 'down' | 'idle', from the task overview of the Host and the row of the official list. */
  function rowState(agent, item, looksWorking = false) {
    if (item?.isRunning === true || item?.activeProgress?.phase === 'working' || agent?.isRunning === true || looksWorking) return 'working';
    return item?.failure ? 'down' : 'idle';
  }

  /** The one line under the name, or '' to leave what the official list shows. */
  function previewOf(state, item, text) {
    if (state === 'down') return text('preview.down');
    const task = state === 'working' ? line(item?.activeProgress?.task, 40) : '';
    return task ? text('preview.working', { task }) : '';
  }

  // ---- a member as people see it: its name, what it can do (docs/client-ux-v2.md section 15) -----

  // The end of a name that is a title, not a name: "PA", "HR", "运营助理", "Skill Expert".
  const TITLE_TAIL = /(专家|助理|助手|顾问|工程师|经理|主管|总监|设计师|专员|秘书|Expert|Assistant|Manager|Engineer|Specialist|Lead)$/i;
  const titleLike = tail => tail.length > 0 && tail.length <= 16 && (/^[A-Z]{1,5}$/.test(tail) || TITLE_TAIL.test(tail));

  /**
   * The name without a title after it: "老张-PA" and "老张（运营助理）" are "老张". Only an end set
   * off by a dash, bar, dot or brackets, and only one that reads as a title; never an empty name.
   * group-create.cjs carries the same function (unit-tested to agree).
   */
  function plainName(name) {
    const original = String(name ?? '').replace(/\s+/g, ' ').trim();
    let value = original;
    for (let round = 0; round < 2; round++) {
      const bracket = value.match(/^(.+?)\s*[（(]([^（）()]+)[）)]$/);
      if (bracket && titleLike(bracket[2].trim())) { value = bracket[1].trim(); continue; }
      const dash = value.match(/^(.+?)\s*[-–—|｜·・]\s*([^-–—|｜·・]+)$/);
      if (dash && titleLike(dash[2].trim())) { value = dash[1].trim(); continue; }
      break;
    }
    return value || original;
  }

  const DUTY_LIMIT = 8, DUTY_LENGTH = 80;
  const DUTY_MARKER = /^\s*(?:[-*•·・●○▪◦]|\d{1,2}\s*[.、)）]|[（(]\d{1,2}[)）]|[①-⑳]|[一二三四五六七八九十]{1,2}\s*[、.])\s*/;
  const DUTY_HEADING = /^(?:主要职责|工作职责|岗位职责|职责|我会做的事|duties|responsibilities)\s*[：:]\s*/i;

  /**
   * "What I can do": the duties the Host keeps as the member's description (written in the office's
   * add dialog, or by UpdateProfile once the person confirmed them; one per line), as at most eight
   * plain lines. One long line is cut at the ends of its sentences. office.js carries the same
   * function (rokOfficeDuties, unit-tested to agree).
   */
  function dutiesOf(description) {
    const source = String(description ?? '').replace(/\r/g, '').trim();
    if (!source) return [];
    let lines = source.split('\n').map(item => item.replace(DUTY_MARKER, '').trim()).filter(Boolean);
    lines = lines.filter((item, index) => !(index < lines.length - 1 && item.length <= 20 && /[：:]$/.test(item)));
    if (lines.length === 1) lines = lines[0].replace(DUTY_HEADING, '').split(/(?<=[。；;！!？?])\s*/);
    const out = [];
    for (const raw of lines) {
      let item = raw.replace(DUTY_HEADING, '').replace(DUTY_MARKER, '').replace(/[。；;，,、！!\s]+$/, '').trim();
      if (!item) continue;
      if ([...item].length > DUTY_LENGTH) item = `${[...item].slice(0, DUTY_LENGTH - 1).join('')}…`;
      if (!out.includes(item)) out.push(item);
      if (out.length === DUTY_LIMIT) break;
    }
    return out;
  }

  /** The whole profile page for administrators, or for everyone when the Host says so; else the plain one. */
  function fullProfile(iface, account) {
    return account?.admin === true || iface?.show?.fullProfile === true;
  }

  /** "+" always opens the two-item menu while "Ask an expert" is switched on; with no expert set up, its dialog says so. */
  function plusChoice(iface, experts) {
    return iface?.show?.experts === true ? 'menu' : 'hire';
  }

  // The official approval card: its heading, and the question of the two kinds that say nothing the
  // person can follow ("do this") or that are about this computer. The other questions name what is
  // asked (save a file, use a connected app, ...) and stay.
  const OFFICIAL_APPROVAL_TITLES = new Set(['自动审核', 'Auto-review']);
  const APPROVAL_QUESTIONS = [
    [/^允许 .+ 在你的电脑上运行命令吗？$/, 'computer'], [/^Allow .+ to run a command on your computer\?$/, 'computer'],
    [/^允许 .+ 执行此操作吗？$/, 'any'], [/^Allow .+ to do this\?$/, 'any'],
  ];

  /** What an approval card says instead of its heading and question; null keys stay official. */
  function approvalWords(title, question, text) {
    const kind = APPROVAL_QUESTIONS.find(([pattern]) => pattern.test(String(question ?? '').trim()))?.[1] ?? '';
    return {
      title: OFFICIAL_APPROVAL_TITLES.has(String(title ?? '').trim()) ? text(kind === 'computer' ? 'decide.titleComputer' : 'decide.title') : null,
      question: kind ? text('decide.ask') : null,
    };
  }

  // ---- account menu, settings and spending (docs/client-ux-v2.md section 14) -------------------

  const ACCOUNT_CACHE_KEY = 'rokbot.account.v1';
  // The official account menu, told by its icons (the same in every language): Settings and Sign
  // out stay; Support and "Account & connection" (windows/tools/desktop-recipes/spec.mjs) go.
  const MENU_ICONS = Object.freeze({ settings: 'gear', signOut: 'arrow-bracket-from-left', hidden: Object.freeze(['book', 'person-add']), remove: 'trash' });
  // How often the account menu asks whether support replied (docs/client-ux-v2.md).
  const FEEDBACK_POLL_MS = 2 * 60_000;
  const SIGN_OUT_LABELS = new Set(['退出登录', 'Sign out', 'Sign Out', 'Log out', 'Log Out']);

  /** The few-rows settings page unless this account is an administrator or the Host opened the full one to all. */
  function simpleSettings(iface, account) {
    return !(account?.admin === true || iface?.show?.fullSettings === true);
  }

  /** A version worth showing ("1.7.0", "1.8.0-beta.1"); '' for anything else (the Web says "web"). */
  function displayVersion(value) {
    const text = String(value ?? '').trim();
    return /^\d+(\.\d+){1,3}([-+][0-9A-Za-z.-]{1,20})?$/.test(text) ? text : '';
  }

  /** An amount: "¥1,234.50" without a currency or in CNY, else the currency's own form. */
  function formatMoney(value, currency, lang) {
    if (!Number.isFinite(value)) return '';
    const digits = { minimumFractionDigits: 2, maximumFractionDigits: 2 };
    if (!currency || currency === 'CNY') return `¥${new Intl.NumberFormat('en-US', digits).format(value)}`;
    try { return new Intl.NumberFormat(lang || 'zh-CN', { style: 'currency', currency, ...digits }).format(value); }
    catch { return new Intl.NumberFormat('en-US', digits).format(value); }
  }

  /** Members by amount; those without a name (removed since) together as one last row. */
  function memberRows(members) {
    const named = [], other = { name: '', cost: 0 };
    let others = 0;
    for (const member of Array.isArray(members) ? members : []) {
      if (!Number.isFinite(member?.cost)) continue;
      if (member.name) named.push({ name: String(member.name), cost: member.cost });
      else { other.cost += member.cost; others += 1; }
    }
    return others ? [...named, other] : named;
  }

  /** The line above the account button, or '' when it is switched off or there is no amount to show. */
  function costLine(iface, cost, text, lang) {
    if (iface?.show?.cost !== true || !cost || cost.priced !== true || !Number.isFinite(cost.month?.cost)) return '';
    return text('cost.line', { amount: formatMoney(cost.month.cost, cost.currency, lang) });
  }

  function uuid(cryptoImpl = globalThis.crypto) {
    if (typeof cryptoImpl?.randomUUID === 'function') return cryptoImpl.randomUUID();
    const bytes = new Uint8Array(16);
    if (typeof cryptoImpl?.getRandomValues === 'function') cryptoImpl.getRandomValues(bytes);
    else for (let index = 0; index < 16; index++) bytes[index] = Math.floor(Math.random() * 256);
    bytes[6] = (bytes[6] & 0x0f) | 0x40; bytes[8] = (bytes[8] & 0x3f) | 0x80;
    const hex = [...bytes].map(byte => byte.toString(16).padStart(2, '0')).join('');
    return `${hex.slice(0, 8)}-${hex.slice(8, 12)}-${hex.slice(12, 16)}-${hex.slice(16, 20)}-${hex.slice(20)}`;
  }

  // ---- DOM ----------------------------------------------------------------------------------------

  const STYLE_ATTR = 'data-rokbot-ux-style';
  // The official "+" of the list: by its label until this module has marked it, by the mark after.
  const PLUS_SELECTOR = 'button[data-rokbot-ux-plus], button[aria-label="New Bot"], button[aria-label="新建 Bot"], button[aria-label="新建Bot"]';
  const OFFICIAL_PLUS_LABELS = new Set(['New Bot', '新建 Bot', '新建Bot']);
  const OFFICIAL_DENY_LABELS = new Set(['拒绝', 'Deny', 'Reject', 'Decline']);
  // The office's own "add" (windows/tools/desktop-recipes/extensions/office.js): it takes one on too.
  const OFFICE_ADD_SELECTOR = '.rok-of button.rok-of__add';
  const AVATAR_COLORS = { blue: '#2482ff', cyan: '#12b5cb', green: '#1fbf6b', lemon: '#c9a400', yellow: '#d98e00', orange: '#f0780f',
    red: '#f43b47', magenta: '#e6399b', violet: '#8b5cf6', purple: '#8b5cf6', brown: '#9a6b4f', gray: '#7a7a80', black: '#2b2b2e' };

  const svg = (body, size = 18) => `<svg width="${size}" height="${size}" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">${body}</svg>`;
  const ICON_APPRENTICE = svg('<circle cx="10" cy="8" r="3.6"/><path d="M3.5 20a6.5 6.5 0 0 1 13 0"/><path d="M19 8v6M16 11h6"/>');
  const ICON_EXPERT = svg('<circle cx="12" cy="8" r="3.6"/><path d="M5.5 20a6.5 6.5 0 0 1 13 0"/><path d="M17.5 3.2l.7 1.5 1.6.2-1.2 1.1.3 1.6-1.4-.8-1.4.8.3-1.6-1.2-1.1 1.6-.2z" fill="currentColor" stroke="none"/>');
  const ICON_CLOSE = svg('<path d="M6 6l12 12M18 6L6 18"/>', 16);
  // The three states differ in shape, not only in colour.
  const DOT = {
    working: '<svg viewBox="0 0 12 12" aria-hidden="true"><path d="M4.6 3.4v5.2L8.8 6z" fill="#fff"/></svg>',
    down: '<svg viewBox="0 0 12 12" aria-hidden="true"><path d="M6 2.6v4.2" stroke="#fff" stroke-width="1.7" stroke-linecap="round"/><circle cx="6" cy="9.1" r="1" fill="#fff"/></svg>',
    idle: '',
  };

  const CSS = `
/* ---- entries the Host switched off (only not shown; this is no permission check) ---- */
html[data-rokbot-ux-apps="0"] .sand-agents-sidebar [data-sidebar-marketplace] { display: none !important; }
html[data-rokbot-ux-manage-apps="0"] .sand-plugins__installed-preview { display: none !important; }
html[data-rokbot-ux-groups="0"] .sand-agents-sidebar button[data-rokbot-group-create] { display: none !important; }
/* The office's figures of today's use are for administrators (office.js, docs/client-ux-v2.md section 15). */
html:not([data-rokbot-ux-admin="1"]) .rok-of .rok-of__usage { display: none !important; }

/* ---- a text of the official interface shown with other words (the node itself is React's) ---- */
[data-rokbot-ux-label] { font-size: 0 !important; }
[data-rokbot-ux-label]::after { content: attr(data-rokbot-ux-label); font-size: var(--rokbot-ux-label-size, 13px); }
.sand-agents-empty[data-rokbot-ux-label]::after { --rokbot-ux-label-size: 12px; }
[data-component="tooltip-popup"] [data-rokbot-ux-label]::after, [data-component="tooltip-popup"][data-rokbot-ux-label]::after { --rokbot-ux-label-size: 12px; }

/* ---- "+" menu ---- */
/* Shown as a popover where there is one, above notices of the official interface in the top layer. */
.rokbot-ux-menu[popover], .rokbot-ux-veil[popover], .rokbot-ux-toast[popover] { inset: auto; margin: 0; overflow: visible; }
.rokbot-ux-veil[popover] { inset: 0; width: auto; height: auto; border: 0; }
.rokbot-ux-toast[popover] { left: 50%; bottom: 96px; border: 0; }
.rokbot-ux-menu {
  position: fixed; z-index: 2147483040; box-sizing: border-box; width: 296px; padding: 6px;
  border: 1px solid var(--sand-border-secondary-translucent, rgba(28, 28, 28, .12)); border-radius: 14px;
  background: var(--sand-bg-elevated, #fff); color: var(--sand-text-primary, #1c1c1c);
  box-shadow: 0 12px 32px rgba(0, 0, 0, .14), 0 2px 6px rgba(0, 0, 0, .06);
  font-family: inherit; -webkit-app-region: no-drag;
}
.rokbot-ux-menu__item {
  display: flex; align-items: center; gap: 12px; width: 100%; min-height: 56px; box-sizing: border-box; padding: 8px 10px;
  border: 0; border-radius: 10px; background: none; color: inherit; font: inherit; text-align: start; cursor: pointer;
}
.rokbot-ux-menu__item:hover, .rokbot-ux-menu__item:focus-visible { background: var(--sand-bg-hover, rgba(28, 28, 28, .06)); }
.rokbot-ux-menu__item:focus-visible, .rokbot-ux-button:focus-visible, .rokbot-ux-chip:focus-visible, .rokbot-ux-link:focus-visible, .rokbot-ux-icon-button:focus-visible {
  outline: 2px solid var(--sand-border-focus-primary, #1e86fc); outline-offset: 2px;
}
.rokbot-ux-menu__item:focus-visible { outline-offset: -2px; }
.rokbot-ux-menu__item[disabled] { opacity: .55; cursor: default; }
.rokbot-ux-menu__icon {
  flex: none; display: grid; place-items: center; width: 36px; height: 36px; border-radius: 10px;
  background: var(--sand-bg-secondary, rgba(28, 28, 28, .06)); color: var(--sand-text-primary, #1c1c1c);
}
.rokbot-ux-menu__text { display: flex; flex-direction: column; min-width: 0; }
.rokbot-ux-menu__title { font-size: 14px; line-height: 20px; font-weight: 600; }
.rokbot-ux-menu__subtitle { font-size: 12px; line-height: 17px; color: var(--sand-text-secondary, rgba(28, 28, 28, .68)); }

/* The office drawer's "learning" tag, from the Host's word (syncOfficeTag). */
.rok-of h2[data-rokbot-ux-learning] > .rok-of__tag { display: none; }
.rok-of h2[data-rokbot-ux-learning]:not([data-rokbot-ux-learning="off"])::after {
  content: attr(data-rokbot-ux-learning); display: inline-block; margin-left: 8px; padding: 1px 8px; border-radius: 10px;
  background: var(--of-field, rgba(28, 28, 28, .06)); color: var(--of-mut, rgba(28, 28, 28, .6)); font-size: 12px; line-height: 18px; font-weight: 500; vertical-align: 3px;
}

/* The hire form opens where the "+" menu does and looks like it. */
.rokbot-ux-hire { width: 320px; padding: 14px 16px 12px; }
.rokbot-ux-hire__title { margin: 0 0 10px; font-size: 15px; line-height: 22px; font-weight: 600; }
.rokbot-ux-hire__field { display: flex; flex-direction: column; gap: 4px; margin: 0 0 10px; color: var(--sand-text-secondary, rgba(28, 28, 28, .68)); font-size: 12px; line-height: 17px; }
.rokbot-ux-hire__field input, .rokbot-ux-hire__field textarea {
  box-sizing: border-box; width: 100%; padding: 7px 10px; border: 1px solid var(--sand-border-secondary-translucent, rgba(28, 28, 28, .2)); border-radius: 10px;
  background: transparent; color: var(--sand-text-primary, #1c1c1c); font: inherit; font-size: 14px; line-height: 20px; resize: vertical;
}
.rokbot-ux-hire__field input:focus-visible, .rokbot-ux-hire__field textarea:focus-visible { outline: 2px solid var(--sand-border-focus-primary, #1e86fc); outline-offset: -1px; }
.rokbot-ux-hire__field input[aria-invalid="true"] { border-color: var(--sand-border-danger, #e72e3b); }
.rokbot-ux-hire__jobs { display: flex; flex-wrap: wrap; gap: 6px; margin: -4px 0 10px; }
.rokbot-ux-hire__jobs .rokbot-ux-chip { height: 26px; font-size: 12px; }
.rokbot-ux-hire__error { margin: -4px 0 8px; color: var(--sand-text-danger, #c4202c); font-size: 12px; line-height: 17px; }
.rokbot-ux-hire__actions { display: flex; justify-content: flex-end; gap: 8px; }
.rokbot-ux-hire__actions .rokbot-ux-button { min-width: 72px; height: 36px; padding: 0 14px; }

/* ---- buttons of this interface: one filled, the others outlined; 40px high in a 44px target ---- */
.rokbot-ux-button {
  display: inline-flex; align-items: center; justify-content: center; box-sizing: border-box; min-width: 88px; height: 40px; margin: 2px 0; padding: 0 18px;
  border: 1px solid var(--sand-border-secondary-translucent, rgba(28, 28, 28, .2)); border-radius: 10px; background: transparent;
  color: var(--sand-text-primary, #1c1c1c); font: inherit; font-size: 14px; font-weight: 500; cursor: pointer; white-space: nowrap;
}
.rokbot-ux-button:hover { background: var(--sand-bg-hover, rgba(28, 28, 28, .06)); }
.rokbot-ux-button[data-kind="primary"] { border-color: transparent; background: var(--sand-bg-primary, #1c1c1c); color: var(--sand-text-inverted, #fcfcfc); }
.rokbot-ux-button[data-kind="primary"]:hover { opacity: .88; }
.rokbot-ux-button[disabled] { opacity: .55; cursor: default; }
.rokbot-ux-link { border: 0; padding: 6px 4px; background: none; color: var(--sand-text-secondary, rgba(28, 28, 28, .68)); font: inherit; font-size: 13px; text-decoration: underline; text-underline-offset: 3px; cursor: pointer; }
.rokbot-ux-link:hover { color: var(--sand-text-primary, #1c1c1c); }
.rokbot-ux-icon-button { display: grid; place-items: center; width: 32px; height: 32px; border: 0; border-radius: 8px; background: none; color: var(--sand-text-secondary, rgba(28, 28, 28, .68)); cursor: pointer; }
.rokbot-ux-icon-button:hover { background: var(--sand-bg-hover, rgba(28, 28, 28, .06)); }

/* ---- nobody in the list yet: one card instead of the input ---- */
html[data-rokbot-ux-empty="1"] main.sand-chat > .sand-chat-input-dock,
html[data-rokbot-ux-empty="1"] main.sand-chat > .sand-chat-stage { visibility: hidden; }
.rokbot-ux-empty { position: absolute; inset: 0; z-index: 2; display: grid; place-items: center; padding: 24px; box-sizing: border-box; -webkit-app-region: no-drag; }
.rokbot-ux-empty__card {
  display: flex; flex-direction: column; align-items: center; gap: 10px; width: min(440px, 100%); box-sizing: border-box; padding: 36px 32px 28px;
  border: 1px solid var(--sand-border-secondary-translucent, rgba(28, 28, 28, .12)); border-radius: 20px;
  background: var(--sand-bg-elevated, #fff); color: var(--sand-text-primary, #1c1c1c); text-align: center;
}
.rokbot-ux-empty__mark { display: grid; place-items: center; width: 52px; height: 52px; margin-bottom: 4px; border-radius: 16px; background: var(--sand-bg-secondary, rgba(28, 28, 28, .06)); }
.rokbot-ux-empty__title { margin: 0; font-size: 20px; line-height: 28px; font-weight: 600; }
.rokbot-ux-empty__body { margin: 0 0 10px; font-size: 14px; line-height: 22px; color: var(--sand-text-secondary, rgba(28, 28, 28, .68)); }
.rokbot-ux-empty .rokbot-ux-button { height: 44px; min-width: 200px; margin: 0; font-size: 15px; }
.rokbot-ux-empty__error { margin: 0; font-size: 13px; color: var(--sand-text-danger-primary, #cd2834); }

/* ---- the list: state at the lower right of the avatar, "learning" after the name, one line under it ---- */
.rokbot-ux-dot {
  position: absolute; right: -3px; bottom: -3px; z-index: 1; box-sizing: border-box; width: 16px; height: 16px; border-radius: 50%;
  border: 2px solid var(--rokbot-chrome, var(--sand-bg-sidebar, #f4f4f4)); pointer-events: auto;
}
.rokbot-ux-dot svg { display: block; width: 100%; height: 100%; }
.rokbot-ux-dot[data-state="working"] { background: var(--sand-bg-success-primary, #10ab61); }
.rokbot-ux-dot[data-state="down"] { background: var(--sand-bg-danger-primary, #e72e3b); }
.rokbot-ux-dot[data-state="idle"] { background: var(--rokbot-chrome, var(--sand-bg-sidebar, #f4f4f4)); box-shadow: inset 0 0 0 2px var(--sand-text-tertiary, rgba(28, 28, 28, .56)); }
.sand-agent-item[aria-current="page"] .rokbot-ux-dot, .sand-agent-item:hover .rokbot-ux-dot { border-color: var(--sand-bg-elevated, #fff); }
.rokbot-ux-badge {
  flex: none; align-self: center; padding: 0 6px; border-radius: 6px; background: var(--sand-bg-secondary, rgba(28, 28, 28, .06));
  color: var(--sand-text-secondary, rgba(28, 28, 28, .68)); font-size: 11px; line-height: 18px; font-weight: 500; white-space: nowrap;
}
.rokbot-ux-preview {
  display: block; overflow: hidden; color: var(--sand-text-secondary, rgba(28, 28, 28, .68)); font-size: 12px; line-height: 17px;
  text-overflow: ellipsis; white-space: nowrap; text-align: start;
}
.rokbot-ux-preview[data-state="down"] { color: var(--sand-text-danger-primary, #cd2834); }
.sand-agent-item[data-rokbot-ux-preview] .sand-agent-item__preview-row { display: none !important; }

/* ---- top of the chat: whether there is room, plain text at the right (not a control) ---- */
.rokbot-ux-room { margin-inline-end: 10px; color: var(--sand-text-secondary, rgba(28, 28, 28, .68)); font-size: 13px; line-height: 28px; white-space: nowrap; user-select: none; }
.sand-chat-header__controls:has(> .rokbot-ux-room) { display: flex; align-items: center; }

/* ---- out of order: pinned under the top of the chat ---- */
.rokbot-ux-down {
  position: absolute; top: 64px; left: 50%; z-index: 3; transform: translateX(-50%); display: flex; align-items: center; gap: 8px;
  box-sizing: border-box; max-width: min(640px, calc(100% - 48px)); padding: 9px 14px; border-radius: 12px;
  border: 1px solid var(--sand-border-danger-translucent, rgba(231, 46, 59, .3)); background: var(--sand-bg-elevated, #fff);
  color: var(--sand-text-primary, #1c1c1c); font-size: 13px; line-height: 19px; box-shadow: 0 4px 14px rgba(0, 0, 0, .06); -webkit-app-region: no-drag;
}
.rokbot-ux-down .rokbot-ux-dot { position: static; flex: none; border: 0; }

/* ---- learning: above the input, which stays usable ---- */
.rokbot-ux-learning {
  position: relative; overflow: hidden; display: flex; flex-direction: column; gap: 8px; box-sizing: border-box; margin: 0 0 8px; padding: 12px 14px;
  border: 1px solid var(--sand-border-secondary-translucent, rgba(28, 28, 28, .12)); border-radius: 14px;
  background: var(--sand-bg-elevated, #fff); color: var(--sand-text-primary, #1c1c1c); font-size: 13px; line-height: 19px;
}
.rokbot-ux-learning__text { margin: 0; }
.rokbot-ux-learning__bar { position: absolute; left: 0; right: 0; top: 0; height: 3px; background: var(--sand-bg-secondary, rgba(28, 28, 28, .06)); }
.rokbot-ux-learning__bar::after { content: ""; position: absolute; top: 0; bottom: 0; left: 0; width: 32%; border-radius: 3px; background: var(--sand-bg-accent-primary, #1680f3); animation: rokbot-ux-slide 1.6s ease-in-out infinite; }
@keyframes rokbot-ux-slide { 0% { transform: translateX(-100%); } 100% { transform: translateX(315%); } }
@media (prefers-reduced-motion: reduce) { .rokbot-ux-learning__bar::after { animation: none; width: 100%; opacity: .45; } }
.rokbot-ux-learning__jobs { display: flex; flex-wrap: wrap; gap: 6px; }
/* Example answers are suggestions, not decisions: small capsules. */
.rokbot-ux-chip {
  height: 28px; padding: 0 12px; border: 1px solid var(--sand-border-secondary-translucent, rgba(28, 28, 28, .16)); border-radius: 999px;
  background: var(--sand-bg-secondary, rgba(28, 28, 28, .04)); color: var(--sand-text-primary, #1c1c1c); font: inherit; font-size: 13px; cursor: pointer;
}
.rokbot-ux-chip:hover { background: var(--sand-bg-hover, rgba(28, 28, 28, .08)); }

/* ---- experts ---- */
.rokbot-ux-veil { position: fixed; inset: 0; z-index: 2147483045; display: grid; place-items: center; padding: 16px; box-sizing: border-box; background: rgba(0, 0, 0, .42); -webkit-app-region: no-drag; }
.rokbot-ux-dialog {
  display: flex; flex-direction: column; width: min(520px, 100%); max-height: min(640px, 100%); box-sizing: border-box; border-radius: 18px;
  background: var(--sand-bg-elevated, #fff); color: var(--sand-text-primary, #1c1c1c); box-shadow: 0 20px 48px rgba(0, 0, 0, .18); font-size: 14px;
}
.rokbot-ux-dialog__head { display: flex; align-items: center; justify-content: space-between; padding: 16px 14px 8px 22px; }
.rokbot-ux-dialog__title { margin: 0; font-size: 17px; line-height: 24px; font-weight: 600; }
.rokbot-ux-dialog__body { overflow: auto; padding: 4px 14px 16px; }
.rokbot-ux-dialog__note { margin: 20px 8px 24px; color: var(--sand-text-secondary, rgba(28, 28, 28, .68)); text-align: center; }
.rokbot-ux-expert { display: flex; align-items: center; gap: 12px; padding: 10px 8px; border-radius: 12px; }
.rokbot-ux-expert + .rokbot-ux-expert { border-top: 1px solid var(--sand-border-tertiary-translucent, rgba(28, 28, 28, .08)); border-radius: 0; }
.rokbot-ux-expert__avatar { flex: none; display: grid; place-items: center; width: 40px; height: 40px; border-radius: 50%; color: #fff; font-size: 16px; font-weight: 600; }
.rokbot-ux-expert__text { flex: 1; min-width: 0; display: flex; flex-direction: column; }
.rokbot-ux-expert__name { font-size: 14px; line-height: 20px; font-weight: 600; overflow-wrap: anywhere; }
.rokbot-ux-expert__summary { font-size: 13px; line-height: 19px; color: var(--sand-text-secondary, rgba(28, 28, 28, .68)); overflow-wrap: anywhere; }
.rokbot-ux-expert__error { font-size: 12px; line-height: 18px; color: var(--sand-text-danger-primary, #cd2834); }

/* ---- a short notice, e.g. taking one on did not work ---- */
.rokbot-ux-toast {
  position: fixed; left: 50%; bottom: 96px; z-index: 2147483046; transform: translateX(-50%); max-width: min(480px, calc(100% - 32px)); padding: 10px 16px;
  border-radius: 12px; background: var(--sand-bg-primary, #1c1c1c); color: var(--sand-text-inverted, #fcfcfc); font-size: 13px; line-height: 19px;
}

/* ---- decisions in the chat ----
   1.7.0: a question with options is .sand-widget-wrap > section > … > form > div > button (one per
   option, a key cap and the label); an approval is .sand-auto-review-approval-wrap with
   .sand-kit-button[data-size="md"] ("deny" tertiary, "allow" primary). A choice between two is a
   decision: one filled button and one outlined, side by side. Three or more stay a list, each a
   full button. Suggested replies above the input (.rokbot-suggestions) keep their small capsules.
   The filled (main) button is on the right of the outlined one everywhere, as in the approval card
   and every dialog of the client (Cancel, then the action): the first option of a choice between
   two, the main one, is shown last and the pair sits at the right edge like the approval buttons
   (row-reverse; Tab still reaches the main one first).
   The official atomic classes carry ID-level specificity (:not(#\#)), hence !important here. */
.sand-widget-wrap form[data-rokbot-ux-options] > div { gap: 8px !important; }
.sand-widget-wrap form[data-rokbot-ux-options="2"] > div { flex-direction: row-reverse !important; justify-content: flex-start !important; flex-wrap: wrap !important; }
.sand-widget-wrap form[data-rokbot-ux-options] > div > button {
  box-sizing: border-box !important; min-width: 88px !important; height: 40px !important; margin: 2px 0 !important; padding: 0 16px !important;
  border: 1px solid var(--sand-border-secondary-translucent, rgba(28, 28, 28, .2)) !important; border-radius: 10px !important;
  align-items: center !important;
}
.sand-widget-wrap form[data-rokbot-ux-options="2"] > div > button { width: auto !important; justify-content: center !important; }
.sand-widget-wrap form[data-rokbot-ux-options="2"] > div > button .sand-kit-key-cap { display: none !important; }
.sand-widget-wrap form[data-rokbot-ux-options="2"] > div > button:first-child:not([disabled]) { border-color: transparent !important; background: var(--sand-bg-primary, #1c1c1c) !important; color: var(--sand-text-inverted, #fcfcfc) !important; }
.sand-widget-wrap form[data-rokbot-ux-options="2"] > div > button:first-child:not([disabled]) * { color: inherit !important; font-weight: 500; }
.sand-widget-wrap form[data-rokbot-ux-options="2"] > div > button:first-child:not([disabled]):hover { opacity: .88; }
.sand-widget-wrap form[data-rokbot-ux-options] > div > button:focus-visible,
.sand-auto-review-approval-wrap .sand-kit-button[data-size="md"]:focus-visible { outline: 2px solid var(--sand-border-focus-primary, #1e86fc) !important; outline-offset: 2px !important; }
.sand-auto-review-approval-wrap .sand-kit-button[data-size="md"] { box-sizing: border-box !important; min-width: 88px !important; height: 40px !important; margin: 2px 0 2px 8px !important; padding: 0 18px !important; border-radius: 10px !important; --rokbot-ux-label-size: 14px; }
.sand-auto-review-approval-wrap .sand-kit-button[data-size="md"][data-variant="tertiary"] { border: 1px solid var(--sand-border-secondary-translucent, rgba(28, 28, 28, .2)) !important; color: var(--sand-text-primary, #1c1c1c) !important; }
.sand-auto-review-approval-wrap .sand-kit-button[data-size="md"][data-variant="tertiary"] * { color: inherit !important; }
.sand-auto-review-approval-wrap [data-rokbot-ux-replaced] { display: none !important; }
.rok-of .rok-of__add [data-rokbot-ux-label] { --rokbot-ux-label-size: 14px; }

/* ---- what to type: dark enough to read (4.5:1 on the input) ---- */
.sand-prompt-field p.is-editor-empty::before, .sand-prompt-field p.is-empty::before { color: var(--sand-text-secondary, rgba(28, 28, 28, .68)) !important; }

/* ---- the switch in Settings ---- */
.rokbot-ux-switch { position: relative; flex: none; width: 32px; height: 20px; padding: 0; border: 0; border-radius: 999px; background: var(--sand-text-tertiary, rgba(28, 28, 28, .4)); cursor: pointer; }
.rokbot-ux-switch::after { content: ""; position: absolute; top: 2px; left: 2px; width: 16px; height: 16px; border-radius: 50%; background: #fff; transition: transform .15s ease; }
.rokbot-ux-switch[aria-checked="true"] { background: var(--sand-bg-accent-primary, #1680f3); }
.rokbot-ux-switch[aria-checked="true"]::after { transform: translateX(12px); }
.rokbot-ux-switch:focus-visible { outline: 2px solid var(--sand-border-focus-primary, #1e86fc); outline-offset: 2px; }
@media (prefers-reduced-motion: reduce) { .rokbot-ux-switch::after { transition: none; } }
.rokbot-ux-switch[disabled] { opacity: .55; cursor: default; }

/* ---- account menu: Settings, a divider, Sign out with the version in small type ---- */
[data-rokbot-ux-account-menu] [data-rokbot-ux-hidden] { display: none !important; }
[data-rokbot-ux-fixed-menu] [data-rokbot-ux-hidden] { display: none !important; }
/* "Feedback" above Settings, and a red dot on it and on the account button while a reply is unread */
[data-rokbot-ux-feedback] { cursor: pointer; }
[data-rokbot-ux-feedback]:hover, [data-rokbot-ux-feedback]:focus-visible { background: var(--sand-bg-hover, rgba(28, 28, 28, .06)); outline: none; }
.rokbot-ux-feedback__mark { display: inline-flex; align-items: center; justify-content: center; }
.rokbot-ux-feedback__dot { display: none; flex: none; width: 8px; height: 8px; margin-inline-start: 8px; border-radius: 50%; background: var(--sand-bg-danger-primary, #e72e3b); }
[data-rokbot-ux-unread] .rokbot-ux-feedback__dot { display: inline-block; }
[data-rokbot-ux-unread-dot] { position: relative; }
[data-rokbot-ux-unread-dot]::after { content: ''; position: absolute; top: 1px; inset-inline-start: 1px; width: 8px; height: 8px; border-radius: 50%; background: var(--sand-bg-danger-primary, #e72e3b); box-shadow: 0 0 0 2px var(--rokbot-chrome, var(--sand-bg-sidebar, #f4f4f4)); pointer-events: none; }
.rokbot-ux-menu-version { flex: none; margin-inline-start: 16px; color: var(--sand-text-tertiary, rgba(28, 28, 28, .56)); font-size: 12px; line-height: 16px; font-variant-numeric: tabular-nums; }

/* ---- "spent this month", one line of text above the account button ---- */
.rokbot-ux-cost-line {
  display: flex; align-items: center; gap: 2px; align-self: flex-start; max-width: calc(100% + 8px); box-sizing: border-box; height: 32px; margin: 0 0 2px -8px; padding: 0 6px 0 8px;
  border: 0; border-radius: 8px; background: none; color: var(--sand-text-secondary, rgba(28, 28, 28, .68)); font: inherit; font-size: 13px; line-height: 18px;
  white-space: nowrap; cursor: pointer; -webkit-app-region: no-drag;
}
.rokbot-ux-cost-line > span { overflow: hidden; text-overflow: ellipsis; font-variant-numeric: tabular-nums; }
.rokbot-ux-cost-line svg { flex: none; }
.rokbot-ux-cost-line:hover { background: var(--sand-bg-hover, rgba(28, 28, 28, .06)); color: var(--sand-text-primary, #1c1c1c); }
.rokbot-ux-cost-line:focus-visible, .rokbot-ux-setting--action:focus-visible, .rokbot-ux-cost__back:focus-visible { outline: 2px solid var(--sand-border-focus-primary, #1e86fc); outline-offset: -2px; }

/* ---- the few-rows settings page: only "General", only Features and the rows added here ---- */
html[data-rokbot-ux-settings="simple"] .sand-settings-dialog { width: min(600px, calc(100vw - 32px)) !important; }
html[data-rokbot-ux-settings="simple"] .sand-settings-layout > nav { display: none !important; }
html[data-rokbot-ux-settings="simple"] .sand-settings-general > :not(.rokbot-ux-settings-card):not([data-rokbot-ux-keep]) { display: none !important; }
html[data-rokbot-ux-settings="simple"] .sand-settings-panel button:has(> span > [data-icon-name="link"]) { display: none !important; }
html[data-rokbot-ux-settings="simple"] .sand-settings-pane-header [data-rokbot-ux-replaced] { display: none !important; }
.rokbot-ux-settings-card { display: flex; flex-direction: column; gap: 8px; }
.rokbot-ux-settings-card [hidden] { display: none !important; }
.rokbot-ux-settings-card__rows { display: flex; flex-direction: column; padding: 8px 0; border-radius: var(--cursor-radius-xl, 14px); background: var(--sand-bg-elevated, #fff); outline: .5px solid var(--sand-border-tertiary-translucent, rgba(28, 28, 28, .08)); outline-offset: -.5px; }
.rokbot-ux-setting { display: flex; align-items: center; justify-content: space-between; gap: 8px 20px; box-sizing: border-box; min-height: 44px; padding: 10px 14px; }
.rokbot-ux-setting__copy { display: flex; flex-direction: column; gap: 2px; min-width: 0; }
.rokbot-ux-setting__label { color: var(--sand-text-primary, #1c1c1c); font-size: 13px; line-height: 18px; }
.rokbot-ux-setting__hint { color: var(--sand-text-secondary, rgba(28, 28, 28, .68)); font-size: 13px; line-height: 18px; }
.rokbot-ux-setting__hint[data-error] { color: var(--sand-text-danger-primary, #cd2834); }
.rokbot-ux-setting__end { display: flex; align-items: center; gap: 4px; flex: none; color: var(--sand-text-secondary, rgba(28, 28, 28, .68)); font-size: 13px; line-height: 18px; font-variant-numeric: tabular-nums; }
.rokbot-ux-setting__end[data-small] { font-size: 12px; color: var(--sand-text-tertiary, rgba(28, 28, 28, .56)); }
.rokbot-ux-setting--action { width: auto; margin: 0 6px; padding-inline: 8px; border: 0; border-radius: 8px; background: none; color: inherit; font: inherit; text-align: start; cursor: pointer; }
.rokbot-ux-setting--action:hover { background: var(--sand-bg-hover, rgba(28, 28, 28, .04)); }
.rokbot-ux-setting--action:focus:not(:focus-visible) { outline: none; }
.rokbot-ux-setting--action[aria-expanded="true"] svg { transform: rotate(90deg); }
.rokbot-ux-setting__detail { display: flex; align-items: center; justify-content: space-between; gap: 12px; padding: 0 14px 10px; color: var(--sand-text-secondary, rgba(28, 28, 28, .68)); font-size: 13px; line-height: 19px; overflow-wrap: anywhere; }
.rokbot-ux-setting__detail .rokbot-ux-button { min-width: 64px; height: 32px; margin: 0; padding: 0 12px; font-size: 13px; }

/* ---- spending: a page over the settings dialog, "‹ Settings" goes back ---- */
.sand-settings-layout:has(> .rokbot-ux-cost) { position: relative; }
.rokbot-ux-cost {
  position: absolute; inset: 0; z-index: 4; overflow: auto; box-sizing: border-box; padding: 10px 46px 32px; border-radius: inherit;
  background: var(--sand-bg-chrome, #fcfcfc); color: var(--sand-text-primary, #1c1c1c); font-size: 13px; line-height: 19px;
}
.rokbot-ux-cost__top { display: flex; align-items: center; justify-content: space-between; margin: 0 -36px 0 -14px; }
.rokbot-ux-cost__back { display: inline-flex; align-items: center; gap: 2px; height: 32px; padding: 0 10px 0 4px; border: 0; border-radius: 8px; background: none; color: var(--sand-text-secondary, rgba(28, 28, 28, .68)); font: inherit; font-size: 13px; cursor: pointer; }
.rokbot-ux-cost__back:hover { background: var(--sand-bg-hover, rgba(28, 28, 28, .06)); color: var(--sand-text-primary, #1c1c1c); }
.rokbot-ux-cost__title { margin: 22px 0 0; font-size: 17px; line-height: 24px; font-weight: 600; }
.rokbot-ux-cost__hero { display: flex; flex-direction: column; gap: 2px; margin-top: 20px; }
.rokbot-ux-cost__label { color: var(--sand-text-secondary, rgba(28, 28, 28, .68)); font-size: 13px; line-height: 18px; }
.rokbot-ux-cost__big { font-size: 32px; line-height: 40px; font-weight: 600; letter-spacing: -.5px; font-variant-numeric: tabular-nums; }
.rokbot-ux-cost__periods { display: grid; grid-template-columns: repeat(4, minmax(0, 1fr)); margin-top: 20px; padding: 12px 0; border-radius: var(--cursor-radius-xl, 14px); background: var(--sand-bg-elevated, #fff); outline: .5px solid var(--sand-border-tertiary-translucent, rgba(28, 28, 28, .08)); outline-offset: -.5px; }
.rokbot-ux-cost__period { display: flex; flex-direction: column; gap: 2px; padding: 0 14px; }
.rokbot-ux-cost__period + .rokbot-ux-cost__period { border-inline-start: 1px solid var(--sand-border-tertiary-translucent, rgba(28, 28, 28, .08)); }
.rokbot-ux-cost__value { font-size: 15px; line-height: 22px; font-weight: 500; font-variant-numeric: tabular-nums; }
.rokbot-ux-cost__heading { margin: 28px 0 8px; padding-inline-start: 14px; color: var(--sand-text-secondary, rgba(28, 28, 28, .68)); font-size: 12px; line-height: 16px; font-weight: 400; }
.rokbot-ux-cost__list { margin: 0; padding: 8px 0; border-radius: var(--cursor-radius-xl, 14px); background: var(--sand-bg-elevated, #fff); outline: .5px solid var(--sand-border-tertiary-translucent, rgba(28, 28, 28, .08)); outline-offset: -.5px; list-style: none; }
.rokbot-ux-cost__member { display: flex; justify-content: space-between; gap: 16px; padding: 8px 14px; }
.rokbot-ux-cost__member > span:first-child { overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
.rokbot-ux-cost__member > span:last-child { flex: none; font-variant-numeric: tabular-nums; }
.rokbot-ux-cost__note { margin: 16px 0 0; color: var(--sand-text-secondary, rgba(28, 28, 28, .68)); font-size: 12px; line-height: 18px; }
.rokbot-ux-cost__empty { margin: 32px 0 0; color: var(--sand-text-secondary, rgba(28, 28, 28, .68)); font-size: 14px; line-height: 22px; }
`;

  function ensureStyle(doc) {
    if (doc.querySelector?.(`style[${STYLE_ATTR}]`)) return;
    const style = doc.createElement('style');
    style.setAttribute(STYLE_ATTR, '1');
    style.textContent = CSS;
    (doc.head || doc.documentElement)?.appendChild?.(style);
  }

  // 「添加新设备」 in the account menu (add-device.cjs): required on the desktop, loaded before this on the Web.
  function addDeviceModule() {
    try { if (typeof require === 'function') return require('./add-device.cjs'); } catch {}
    return globalThis.RokBotAddDevice ?? null;
  }

  function installApprenticeUx({
    document: doc = globalThis.document,
    window: win = globalThis.window,
    locale = '',
    call,
    getViewingAgentId = () => '',
    onProgress = null,
    composer = null,
    storage = null,
    now = () => Date.now(),
    openSettings = null,
  } = {}) {
    if (!doc || typeof doc.querySelector !== 'function' || typeof call !== 'function') return { destroy() {}, refresh() {} };
    ensureStyle(doc);

    const store = storage ?? (() => { try { return win?.localStorage ?? null; } catch { return null; } })();
    const cached = (() => { try { return JSON.parse(store?.getItem?.(CACHE_KEY) ?? 'null'); } catch { return null; } })();
    let iface = normalizeInterface(cached);
    let agents = null;              // null until the Host has answered once
    let items = new Map();          // agentId -> its entry of the task overview
    let experts = null;             // null until asked once
    let room = 'unknown';
    let account = (() => { try { const saved = JSON.parse(store?.getItem?.(ACCOUNT_CACHE_KEY) ?? 'null'); return saved && typeof saved.admin === 'boolean' ? { admin: saved.admin } : null; } catch { return null; } })();
    let version = '';               // of this app, '' until known or where there is none to show
    let cost = null;                // the Host's amounts (ux-bridge.mjs costView), 'failed', or null before the first answer
    let local = null;               // { supported, allowed }: using the software of this computer
    let feedback = null;            // { available, unread }: the help center's feedback window, null until known
    let feedbackSeen = 0;           // unread replies when the window was last opened: those no longer show a dot
    let localBusy = false, localError = false, contactOpen = false, copied = false;
    let costPage = null, wantCost = 0, settingsLayout = null;
    const generalTries = new WeakMap();
    let destroyed = false, hiring = false, hireError = '';
    let menu = null, dialog = null, toastEl = null, passOffice = null, hireForm = null;
    let learningAt = 0, learningAbsent = false;
    const spoke = new Set();        // apprentices the person answered from here
    const timers = new Set();

    const zh = () => isZh(doc.documentElement?.lang || locale);
    const text = (key, vars) => textOf(iface, zh(), key, vars);
    const phone = () => doc.documentElement?.classList?.contains('rokbot-phone') === true;
    // Inside the element that carries the theme, so the official colours apply to what is added.
    const themed = () => doc.querySelector('#root [data-theme]') ?? doc.body ?? doc.documentElement;
    // In the top layer where the browser has popovers, so the official notices do not cover it.
    const layer = node => {
      themed().appendChild(node);
      if (typeof node.showPopover !== 'function') return node;
      node.setAttribute('popover', 'manual');
      try { node.showPopover(); } catch { node.removeAttribute('popover'); }
      return node;
    };
    const later = (fn, ms) => { const id = setTimeout(() => { timers.delete(id); if (!destroyed) fn(); }, ms); timers.add(id); return id; };
    const addDevice = (() => {
      try { return addDeviceModule()?.createAddDevice?.({ document: doc, window: win, call, zh, layer, now, onChange: () => scheduleSync() }) ?? null; } catch { return null; }
    })();

    const el = (tag, className, content) => {
      const node = doc.createElement(tag);
      if (className) node.className = className;
      if (content !== undefined) node.textContent = content;
      return node;
    };
    const setAttr = (node, name, value) => {
      if (!node) return;
      if (value === null || value === undefined) { if (node.hasAttribute(name)) node.removeAttribute(name); }
      else if (node.getAttribute(name) !== String(value)) node.setAttribute(name, String(value));
    };
    const setText = (node, value) => { if (node && node.textContent !== value) node.textContent = value; };
    const ownText = node => [...node.childNodes].filter(child => child.nodeType === 3).map(child => child.nodeValue).join('').trim();
    /** The element inside `rootEl` whose own text is one of `labels`. */
    const leafWith = (rootEl, labels) => {
      if (!rootEl) return null;
      for (const node of [rootEl, ...rootEl.querySelectorAll('*')]) if (labels.has(ownText(node))) return node;
      return null;
    };

    // ---- asking the Host ----

    function applyInterface(next) {
      iface = normalizeInterface(next);
      try { store?.setItem?.(CACHE_KEY, JSON.stringify(iface)); } catch {}
      scheduleSync();
    }
    const loading = new Map();
    /** One request of a kind at a time; a failure leaves what is known. */
    function load(kind, work) {
      if (destroyed || loading.has(kind)) return loading.get(kind) ?? Promise.resolve();
      const run = Promise.resolve().then(work).catch(() => {}).finally(() => { loading.delete(kind); scheduleSync(); });
      loading.set(kind, run);
      return run;
    }
    const loadInterface = () => load('interface', async () => { const reply = await call('interface'); if (reply) applyInterface(reply); });
    const loadState = () => load('state', async () => {
      const reply = await call('state');
      agents = Array.isArray(reply?.agents) ? reply.agents : [];
      items = new Map((Array.isArray(reply?.items) ? reply.items : []).map(item => [item.agentId, item]));
    });
    const loadRoom = () => load('room', async () => { room = (await call('room'))?.room ?? 'unknown'; });
    const loadExperts = () => load('experts', async () => {
      try { experts = (await call('experts'))?.items ?? []; } catch (error) { experts = experts ?? []; throw error; }
    });
    const loadAccount = () => load('account', async () => {
      const reply = await call('account');
      account = { admin: reply?.admin === true };
      try { store?.setItem?.(ACCOUNT_CACHE_KEY, JSON.stringify(account)); } catch {}
    });
    const loadAbout = () => load('about', async () => { version = displayVersion((await call('about'))?.version); });
    let costAt = 0;
    /** The amounts, at most once a minute; a failure keeps the last ones and only says so without any. */
    const loadCost = (soon = false) => {
      if (now() - costAt < (soon ? 10_000 : 60_000)) return loading.get('cost') ?? Promise.resolve();
      costAt = now();
      return load('cost', async () => {
        let timeZone = 'UTC';
        try { timeZone = Intl.DateTimeFormat().resolvedOptions().timeZone || 'UTC'; } catch {}
        try { cost = await call('cost', { timeZone }); } catch (error) { if (!cost || cost === 'failed') cost = 'failed'; throw error; }
      });
    };
    const loadLocal = () => load('local', async () => {
      try { local = await call('local-get'); } catch (error) { local = local ?? { supported: false }; throw error; }
    });

    const loadFeedback = () => load('feedback', async () => {
      const reply = await call('feedback-unread');
      const unread = Number(reply?.unread);
      feedback = { available: reply?.available === true, unread: Number.isInteger(unread) && unread > 0 ? unread : 0 };
      if (feedback.unread < feedbackSeen) feedbackSeen = feedback.unread;
    });
    const feedbackUnread = () => feedback?.available === true && feedback.unread > feedbackSeen;

    /** At most every 5 s (a progress event asks for the list often); a Host without it every 5 minutes. */
    const loadLearning = (force = false) => {
      if (!force && now() - learningAt < (learningAbsent ? 5 * 60_000 : 5000)) return loading.get('learning') ?? Promise.resolve();
      learningAt = now();
      return load('learning', async () => {
        const reply = await call('learning');
        const before = hostLearning;
        learningAbsent = reply?.available !== true;
        setHostLearning(learningAbsent ? null : reply.items);
        // One finished: its duties are written now, so the list is asked again.
        if (before && [...before].some(([id, item]) => item?.state === 'learning' && hostLearning?.get(id)?.state !== 'learning')) stateSoon();
      });
    };
    const anyLearning = () => Boolean(hostLearning) && [...hostLearning.values()].some(item => item?.state === 'learning');

    let stateTimer = null, roomAt = 0;
    function stateSoon() { if (stateTimer === null) stateTimer = later(() => { stateTimer = null; void loadState().then(() => loadLearning()); }, 350); }
    function roomSoon() { if (now() - roomAt >= 5000) { roomAt = now(); void loadRoom(); } }

    // ---- "+" ----

    function plusFrom(target) {
      if (phone()) return null;
      const button = target?.closest?.(PLUS_SELECTOR);
      return button && button.closest('.sand-agents-sidebar') ? button : target?.closest?.(OFFICE_ADD_SELECTOR) ?? null;
    }

    function closeMenu(focusPlus = false) {
      if (!menu) return;
      const { node, plus } = menu;
      menu = null;
      node.remove();
      setAttr(plus, 'aria-expanded', 'false');
      if (focusPlus && plus.isConnected) plus.focus?.();
    }

    function openMenu(plus) {
      closeMenu();
      const node = el('div', 'rokbot-ux-menu');
      node.setAttribute('role', 'menu');
      node.setAttribute('aria-label', text('plus.label'));
      const item = (icon, title, subtitle, run) => {
        const button = el('button', 'rokbot-ux-menu__item');
        button.type = 'button';
        button.setAttribute('role', 'menuitem');
        const mark = el('span', 'rokbot-ux-menu__icon');
        mark.innerHTML = icon;
        const words = el('span', 'rokbot-ux-menu__text');
        words.append(el('span', 'rokbot-ux-menu__title', title), el('span', 'rokbot-ux-menu__subtitle', subtitle));
        button.append(mark, words);
        button.addEventListener('click', () => { closeMenu(); run(); });
        return button;
      };
      node.append(
        item(ICON_APPRENTICE, text('hire.title'), text('hire.subtitle'), () => hireFrom(plus)),
        item(ICON_EXPERT, text('expert.title'), text('expert.subtitle'), () => openExperts(plus)),
      );
      node.addEventListener('keydown', event => {
        const all = [...node.querySelectorAll('[role="menuitem"]')], at = all.indexOf(doc.activeElement);
        const move = to => { event.preventDefault(); all[(to + all.length) % all.length]?.focus(); };
        if (event.key === 'ArrowDown') move(at + 1);
        else if (event.key === 'ArrowUp') move(at - 1);
        else if (event.key === 'Home') move(0);
        else if (event.key === 'End') move(all.length - 1);
        else if (event.key === 'Escape') { event.preventDefault(); event.stopPropagation(); closeMenu(true); }
        else if (event.key === 'Tab') closeMenu();
      });
      layer(node);
      const rect = plus.getBoundingClientRect(), width = node.offsetWidth || 296, height = node.offsetHeight || 124;
      const viewWidth = win?.innerWidth ?? 1280, viewHeight = win?.innerHeight ?? 800;
      node.style.left = `${Math.max(8, Math.min(rect.left, viewWidth - width - 8))}px`;
      node.style.top = `${rect.bottom + 6 + height > viewHeight ? Math.max(8, rect.top - height - 6) : rect.bottom + 6}px`;
      menu = { node, plus };
      setAttr(plus, 'aria-expanded', 'true');
      node.querySelector('[role="menuitem"]')?.focus();
      void loadExperts();
    }

    /** The office's "add": taking on an apprentice goes on in the office's own add dialog (office-create.js). */
    function isOfficeAdd(plus) { return Boolean(plus?.matches?.(OFFICE_ADD_SELECTOR)); }
    function hireFrom(plus) {
      if (isOfficeAdd(plus) && plus.isConnected) { passOffice = plus; plus.click(); passOffice = null; return; }
      openHireForm(plus);
    }

    // ---- the hire form: the position is required, the name and duties are not ----

    function closeHireForm(focusBack = false) {
      if (!hireForm) return;
      const { node, anchor } = hireForm;
      hireForm = null;
      node.remove();
      if (focusBack && anchor?.isConnected) anchor.focus?.();
    }

    function openHireForm(anchor) {
      closeMenu();
      closeHireForm();
      hireError = '';
      const form = el('form', 'rokbot-ux-menu rokbot-ux-hire');
      form.noValidate = true;
      form.setAttribute('role', 'dialog');
      form.setAttribute('aria-labelledby', 'rokbot-ux-hire-title');
      const heading = el('h2', 'rokbot-ux-hire__title', text('hire.title'));
      heading.id = 'rokbot-ux-hire-title';
      const field = (label, input, hint) => {
        const wrap = el('label', 'rokbot-ux-hire__field');
        input.placeholder = hint;
        input.autocomplete = 'off';
        wrap.append(el('span', '', label), input);
        return wrap;
      };
      const job = el('input'); job.name = 'title'; job.required = true; job.maxLength = 120;
      job.setAttribute('aria-required', 'true');
      const name = el('input'); name.name = 'name'; name.maxLength = 60;
      const duties = el('textarea'); duties.name = 'duties'; duties.rows = 3; duties.maxLength = 2000;
      const error = el('p', 'rokbot-ux-hire__error');
      error.id = 'rokbot-ux-hire-error'; error.setAttribute('role', 'alert'); error.hidden = true;
      job.setAttribute('aria-describedby', error.id);
      const jobs = el('div', 'rokbot-ux-hire__jobs');
      for (const title of iface.jobs.slice(0, 6)) {
        const chip = el('button', 'rokbot-ux-chip', title);
        chip.type = 'button';
        chip.addEventListener('click', () => { job.value = title; job.removeAttribute('aria-invalid'); error.hidden = true; job.focus(); });
        jobs.append(chip);
      }
      const cancel = el('button', 'rokbot-ux-button', text('hire.cancel'));
      cancel.type = 'button';
      cancel.addEventListener('click', () => closeHireForm(true));
      const submit = el('button', 'rokbot-ux-button', text('hire.submit'));
      submit.type = 'submit'; submit.dataset.kind = 'primary'; submit.dataset.part = 'submit';
      const actions = el('div', 'rokbot-ux-hire__actions');
      actions.append(cancel, submit);
      form.append(heading, field(text('hire.job'), job, text('hire.jobHint')), ...(jobs.childElementCount ? [jobs] : []),
        field(text('hire.nameLabel'), name, text('hire.nameHint')), field(text('hire.duties'), duties, text('hire.dutiesHint')), error, actions);
      const requestId = uuid(win?.crypto);
      const showError = message => { setText(error, message); error.hidden = !message; };
      form.addEventListener('submit', event => {
        event.preventDefault();
        if (hiring) return;
        const title = job.value.trim();
        if (!title) { job.setAttribute('aria-invalid', 'true'); showError(text('hire.jobMissing')); job.focus(); return; }
        job.removeAttribute('aria-invalid');
        showError('');
        submit.disabled = true; setText(submit, text('hire.busy'));
        void hire({ requestId, title, name: name.value.trim(), duties: duties.value.trim() }).then(ok => {
          if (ok) { closeHireForm(); return; }
          submit.disabled = false; setText(submit, text('hire.submit'));
          showError(hireError || text('hire.failed'));
        });
      });
      job.addEventListener('input', () => { if (job.value.trim()) { job.removeAttribute('aria-invalid'); showError(''); } });
      form.addEventListener('keydown', event => {
        if (event.key === 'Escape') { event.preventDefault(); event.stopPropagation(); closeHireForm(true); return; }
        // Enter in a line sends; in the duties it starts a new line, and Ctrl/Cmd+Enter sends.
        if (event.key === 'Enter' && event.target === duties && (event.ctrlKey || event.metaKey)) { event.preventDefault(); form.requestSubmit?.(); return; }
        if (event.key !== 'Tab') return;
        // Tab stays in the form, as in a dialog.
        const all = [...form.querySelectorAll('input, textarea, button')].filter(node => !node.disabled && !node.hidden);
        const at = all.indexOf(doc.activeElement), to = event.shiftKey ? (at <= 0 ? all.length - 1 : at - 1) : (at + 1) % all.length;
        event.preventDefault();
        all[to]?.focus();
      });
      layer(form);
      const rect = anchor?.getBoundingClientRect?.() ?? { left: 16, top: 16, bottom: 16 };
      const width = form.offsetWidth || 320, height = form.offsetHeight || 360;
      const viewWidth = win?.innerWidth ?? 1280, viewHeight = win?.innerHeight ?? 800;
      form.style.left = `${Math.max(8, Math.min(rect.left, viewWidth - width - 8))}px`;
      form.style.top = `${rect.bottom + 6 + height > viewHeight ? Math.max(8, rect.top - height - 6) : rect.bottom + 6}px`;
      hireForm = { node: form, anchor };
      job.focus();
    }

    function onPlus(plus) {
      if (menu) { closeMenu(true); return; }
      if (hireForm) { closeHireForm(true); return; }
      if (plusChoice(iface, experts) === 'menu') openMenu(plus);
      else hireFrom(plus);
    }

    function onClickCapture(event) {
      if (destroyed) return;
      if (menu && !menu.node.contains(event.target) && !plusFrom(event.target)) closeMenu();
      if (hireForm && !hiring && !hireForm.node.contains(event.target) && !plusFrom(event.target)) closeHireForm();
      const plus = plusFrom(event.target);
      if (!plus || plus === passOffice) return;
      // Before the official handler (and the office's own dialog): this "+", and the office's "add", open ours.
      event.preventDefault();
      event.stopPropagation();
      event.stopImmediatePropagation?.();
      onPlus(plus);
    }

    // ---- taking on an apprentice ----

    function toast(message) {
      toastEl?.remove();
      toastEl = el('div', 'rokbot-ux-toast', message);
      toastEl.setAttribute('role', 'alert');
      layer(toastEl);
      const mine = toastEl;
      later(() => { mine.remove(); if (toastEl === mine) toastEl = null; }, 6000);
    }

    /** From the hire form: { requestId, title, name, duties }. True once the apprentice exists. */
    async function hire(profile) {
      if (hiring || destroyed) return false;
      hiring = true; hireError = '';
      scheduleSync();
      try {
        await call('hire', profile?.title ? profile
          // Without a position (an older caller): the placeholder name the Host knows (local-onboarding.mjs).
          : { requestId: uuid(win?.crypto), name: TEXT[zh() ? 'zh' : 'en']['hire.name'] });
        void loadState();
        void loadLearning(true);
        return true;
      } catch {
        hireError = text('hire.failed');
        if (!hireForm && !doc.querySelector('.rokbot-ux-empty')) toast(hireError);
        return false;
      } finally {
        hiring = false;
        scheduleSync();
      }
    }

    // ---- experts ----

    function closeExperts() {
      if (!dialog) return;
      const { veil, back } = dialog;
      dialog = null;
      veil.remove();
      if (back?.isConnected) back.focus?.();
    }

    function renderExperts() {
      if (!dialog) return;
      const { body } = dialog;
      const signature = experts === null ? 'loading' : JSON.stringify([experts.map(item => [item.id, item.name, item.summary]), [...dialog.using], [...dialog.failed]]);
      if (body.dataset.signature === signature) return;
      const focused = doc.activeElement?.getAttribute?.('data-expert-id');
      body.dataset.signature = signature;
      body.replaceChildren();
      if (experts === null || experts.length === 0) {
        const note = el('p', 'rokbot-ux-dialog__note', text(experts === null ? 'experts.loading' : 'experts.empty'));
        note.setAttribute('role', 'status');
        body.append(note);
        return;
      }
      for (const expert of experts) {
        const row = el('div', 'rokbot-ux-expert');
        const avatar = el('span', 'rokbot-ux-expert__avatar', [...String(expert.name ?? '')][0] ?? '');
        avatar.style.background = AVATAR_COLORS[expert.avatarColor] ?? AVATAR_COLORS.blue;
        avatar.setAttribute('aria-hidden', 'true');
        const words = el('span', 'rokbot-ux-expert__text');
        words.append(el('span', 'rokbot-ux-expert__name', String(expert.name ?? '')), el('span', 'rokbot-ux-expert__summary', String(expert.summary ?? '')));
        if (dialog.failed.has(expert.id)) {
          const error = el('span', 'rokbot-ux-expert__error', text('experts.failed'));
          error.setAttribute('role', 'alert');
          words.append(error);
        }
        const using = dialog.using.has(expert.id);
        const use = el('button', 'rokbot-ux-button', text(using ? 'experts.using' : 'experts.use'));
        use.type = 'button';
        use.dataset.kind = 'primary';
        use.setAttribute('data-expert-id', expert.id);
        use.setAttribute('aria-label', `${text(using ? 'experts.using' : 'experts.use')} ${expert.name ?? ''}`.trim());
        use.disabled = dialog.using.size > 0;
        use.addEventListener('click', () => void useExpert(expert.id));
        row.append(avatar, words, use);
        body.append(row);
      }
      if (focused) body.querySelector(`[data-expert-id="${focused}"]`)?.focus?.();
    }

    async function useExpert(id) {
      const open = dialog;
      if (!open || open.using.size > 0) return;
      // The same request id on another try: the Host continues that one and does not add a second.
      if (!open.requests.has(id)) open.requests.set(id, uuid(win?.crypto));
      open.using.add(id); open.failed.delete(id);
      renderExperts();
      try {
        await call('use-expert', { id, requestId: open.requests.get(id) });
        if (dialog === open) closeExperts();
        void loadState();
      } catch {
        open.using.delete(id); open.failed.add(id);
        renderExperts();
      }
    }

    function openExperts(back) {
      closeExperts();
      const veil = el('div', 'rokbot-ux-veil');
      const box = el('div', 'rokbot-ux-dialog');
      box.setAttribute('role', 'dialog');
      box.setAttribute('aria-modal', 'true');
      box.setAttribute('aria-labelledby', 'rokbot-ux-experts-title');
      const head = el('div', 'rokbot-ux-dialog__head');
      const title = el('h2', 'rokbot-ux-dialog__title', text('expert.title'));
      title.id = 'rokbot-ux-experts-title';
      const close = el('button', 'rokbot-ux-icon-button');
      close.type = 'button';
      close.setAttribute('aria-label', text('experts.close'));
      close.innerHTML = ICON_CLOSE;
      close.addEventListener('click', closeExperts);
      head.append(title, close);
      const body = el('div', 'rokbot-ux-dialog__body');
      box.append(head, body);
      veil.append(box);
      veil.addEventListener('mousedown', event => { if (event.target === veil) closeExperts(); });
      veil.addEventListener('keydown', event => {
        if (event.key === 'Escape') { event.preventDefault(); event.stopPropagation(); closeExperts(); return; }
        if (event.key !== 'Tab') return;
        // Keyboard focus stays inside the dialog.
        const stops = [...box.querySelectorAll('button:not([disabled])')], first = stops[0], last = stops.at(-1);
        if (event.shiftKey && doc.activeElement === first) { event.preventDefault(); last?.focus(); }
        else if (!event.shiftKey && doc.activeElement === last) { event.preventDefault(); first?.focus(); }
      });
      layer(veil);
      dialog = { veil, body, back, using: new Set(), failed: new Set(), requests: new Map() };
      renderExperts();
      close.focus();
      void loadExperts().then(renderExperts);
    }

    // ---- what is drawn on the official interface ----

    function relabel(node, label) {
      if (!node) return;
      setAttr(node, 'data-rokbot-ux-label', label);
    }

    // Words shown, and read out, instead of an official text node: a twin after it with the same look,
    // the official one hidden (display: none takes it out of what screen readers read too).
    function replaceText(node, words) {
      if (!node) return;
      let twin = node.nextElementSibling?.hasAttribute('data-rokbot-ux-twin') ? node.nextElementSibling : null;
      if (!words) { twin?.remove(); setAttr(node, 'data-rokbot-ux-replaced', null); return; }
      if (!twin) {
        twin = doc.createElement(node.tagName === 'P' ? 'p' : 'span');
        twin.setAttribute('data-rokbot-ux-twin', '');
        node.after(twin);
      }
      if (twin.className !== node.className) twin.className = node.className;
      for (const name of ['data-level', 'data-weight']) setAttr(twin, name, node.getAttribute(name));
      setText(twin, words);
      setAttr(node, 'data-rokbot-ux-replaced', '');
    }

    function syncSwitches() {
      const rootEl = doc.documentElement;
      setAttr(rootEl, 'data-rokbot-ux-apps', iface.show.apps ? '1' : '0');
      setAttr(rootEl, 'data-rokbot-ux-manage-apps', iface.show.manageApps ? '1' : '0');
      setAttr(rootEl, 'data-rokbot-ux-groups', iface.show.groups ? '1' : '0');
      // Read by bot-profile.cjs (which page) and the office (whether its figures show); display only.
      setAttr(rootEl, 'data-rokbot-ux-admin', account?.admin === true ? '1' : '0');
      setAttr(rootEl, 'data-rokbot-ux-profile', fullProfile(iface, account) ? 'full' : 'simple');
      setAttr(rootEl, 'data-rokbot-ux-desktop', iface.desktop === false ? '0' : null);
    }

    function syncPlus() {
      if (phone()) return;
      for (const plus of doc.querySelectorAll(`.sand-agents-sidebar :is(${PLUS_SELECTOR})`)) {
        setAttr(plus, 'data-rokbot-ux-plus', '');
        setAttr(plus, 'aria-label', text('plus.label'));
        setAttr(plus, 'aria-haspopup', plusChoice(iface, experts) === 'menu' ? 'menu' : null);
        if (!plus.hasAttribute('aria-expanded') || !menu) setAttr(plus, 'aria-expanded', plusChoice(iface, experts) === 'menu' ? 'false' : null);
      }
      for (const tip of doc.querySelectorAll('[data-component="tooltip-popup"]')) relabel(leafWith(tip, OFFICIAL_PLUS_LABELS), text('plus.label'));
      for (const add of doc.querySelectorAll(OFFICE_ADD_SELECTOR)) {
        setAttr(add, 'aria-label', text('hire.title'));
        setAttr(add, 'title', text('hire.title'));
        setAttr(add, 'aria-haspopup', plusChoice(iface, experts) === 'menu' ? 'menu' : null);
        relabel(add.querySelector(':scope > span'), text('hire.title'));
      }
      const sidebar = doc.querySelector('.sand-agents-sidebar');
      if (sidebar?.getAttribute('aria-label') === 'Bot') setAttr(sidebar, 'aria-label', text('list.label'));
      const list = sidebar?.querySelector('.sand-agents-list[aria-label]');
      if (list && /Bot/.test(list.getAttribute('aria-label'))) setAttr(list, 'aria-label', text('list.label'));
      relabel(sidebar?.querySelector('.sand-agents-empty'), text('list.empty'));
    }

    function syncRows() {
      const byId = new Map((agents ?? []).map(agent => [agent.id, agent]));
      for (const row of doc.querySelectorAll('.sand-agents-sidebar .sand-agent-item[data-agent-id]')) {
        const agent = byId.get(row.getAttribute('data-agent-id'));
        const avatar = row.querySelector('.sand-agent-item__avatar'), title = row.querySelector('.sand-agent-item__title'), body = row.querySelector('.sand-agent-item__body');
        let dot = avatar?.querySelector(':scope > .rokbot-ux-dot'), badge = title?.querySelector(':scope > .rokbot-ux-badge'), preview = body?.querySelector(':scope > .rokbot-ux-preview');
        if (!agent || agent.isGroup || phone()) {
          dot?.remove(); badge?.remove(); preview?.remove();
          setAttr(row, 'data-rokbot-ux-preview', null); setAttr(row, 'aria-description', null);
          continue;
        }
        const item = items.get(agent.id);
        const state = rowState(agent, item, Boolean(row.querySelector('[data-grok-state="working"], .sand-agent-item__activity')));
        const learning = ['learning', 'stalled'].includes(learningState(agent, now()));
        if (avatar) {
          if (!dot) { dot = el('span', 'rokbot-ux-dot'); dot.setAttribute('role', 'img'); avatar.appendChild(dot); }
          if (dot.dataset.state !== state) { dot.dataset.state = state; dot.innerHTML = DOT[state]; }
          setAttr(dot, 'aria-label', text(`status.${state}`));
          setAttr(dot, 'title', text(`status.${state}`));
        }
        if (title) {
          if (learning && !badge) { badge = el('span', 'rokbot-ux-badge'); title.appendChild(badge); }
          if (!learning) badge?.remove(); else setText(badge, text('learning.badge'));
        }
        const words = previewOf(state, item, text);
        if (body) {
          if (words && !preview) { preview = el('span', 'rokbot-ux-preview'); body.appendChild(preview); }
          if (!words) preview?.remove(); else { setText(preview, words); setAttr(preview, 'data-state', state); }
        }
        setAttr(row, 'data-rokbot-ux-preview', words && body ? '1' : null);
        // The row is one button with its own label; this is what a screen reader adds to it.
        setAttr(row, 'aria-description', [learning ? text('learning.badge') : '', words || text(`status.${state}`)].filter(Boolean).join('，'));
      }
    }

    /**
     * The office drawer's 「学习中」 from the Host's word: office.js guesses it (no position, no
     * duties), so its own tag is hidden and the Host's shown, by attributes on the heading only (the
     * office's React tree keeps its own nodes). An older Host: the office's guess stays.
     */
    function syncOfficeTag() {
      for (const drawer of doc.querySelectorAll('.rok-of .rok-of__drawer[aria-label]')) {
        const heading = drawer.querySelector('h2');
        if (!heading) continue;
        const named = hostLearning ? (agents ?? []).filter(agent => !agent.isGroup && agent.name === drawer.getAttribute('aria-label')) : [];
        const known = named.length === 1;
        setAttr(heading, 'data-rokbot-ux-learning', known ? (learningState(named[0], now()) === 'learning' ? text('learning.badge') : 'off') : null);
      }
    }

    function currentAgent() {
      const id = doc.querySelector('.sand-agents-sidebar .sand-agent-item[aria-current="page"]')?.getAttribute('data-agent-id') || getViewingAgentId() || '';
      return (agents ?? []).find(agent => agent.id === id) ?? null;
    }

    function syncEmpty(main) {
      const empty = Array.isArray(agents) && agents.length === 0 && !phone()
        && !doc.querySelector('.sand-agents-sidebar .sand-agent-item[data-agent-id]');
      setAttr(doc.documentElement, 'data-rokbot-ux-empty', empty && main ? '1' : null);
      let card = doc.querySelector('.rokbot-ux-empty');
      if (!empty || !main) { card?.remove(); return; }
      if (card && card.parentElement !== main) { card.remove(); card = null; }
      if (!card) {
        card = el('div', 'rokbot-ux-empty');
        const box = el('div', 'rokbot-ux-empty__card');
        const mark = el('span', 'rokbot-ux-empty__mark');
        mark.innerHTML = ICON_APPRENTICE.replace('width="18" height="18"', 'width="26" height="26"');
        const action = el('button', 'rokbot-ux-button');
        action.type = 'button'; action.dataset.kind = 'primary'; action.dataset.part = 'action';
        action.addEventListener('click', () => openHireForm(action));
        const expert = el('button', 'rokbot-ux-link');
        expert.type = 'button'; expert.dataset.part = 'expert';
        expert.addEventListener('click', () => openExperts(expert));
        const error = el('p', 'rokbot-ux-empty__error');
        error.setAttribute('role', 'alert'); error.dataset.part = 'error';
        box.append(mark, el('h2', 'rokbot-ux-empty__title'), el('p', 'rokbot-ux-empty__body'), action, expert, error);
        card.append(box);
        main.appendChild(card);
        void loadExperts();
      }
      setText(card.querySelector('.rokbot-ux-empty__title'), text('empty.title'));
      setText(card.querySelector('.rokbot-ux-empty__body'), text('empty.body'));
      const action = card.querySelector('[data-part="action"]'), expert = card.querySelector('[data-part="expert"]'), error = card.querySelector('[data-part="error"]');
      setText(action, text(hiring ? 'hire.busy' : 'empty.action'));
      if (action.disabled !== hiring) action.disabled = hiring;
      setText(expert, text('empty.expert'));
      const offerExpert = iface.show.experts && Array.isArray(experts) && experts.length > 0;
      if (expert.hidden !== !offerExpert) expert.hidden = !offerExpert;
      setText(error, hireError);
      if (error.hidden !== !hireError) error.hidden = !hireError;
    }

    function syncHeader(main) {
      const controls = main?.querySelector('.sand-chat-header__controls');
      let words = main?.querySelector('.rokbot-ux-room');
      const label = room === 'free' ? text('room.free') : room === 'queue' ? text('room.queue') : '';
      if (!controls || !label || phone()) { words?.remove(); return; }
      if (!words || words.parentElement !== controls) {
        words?.remove();
        words = el('span', 'rokbot-ux-room');
        words.setAttribute('aria-live', 'polite');
        controls.insertBefore(words, controls.firstChild);
      }
      setText(words, label);
    }

    function syncDown(main, agent) {
      let card = main?.querySelector(':scope > .rokbot-ux-down');
      const down = agent && !agent.isGroup && !phone() && rowState(agent, items.get(agent.id)) === 'down';
      if (!main || !down) { card?.remove(); return; }
      if (!card) {
        card = el('div', 'rokbot-ux-down');
        card.setAttribute('role', 'alert');
        const dot = el('span', 'rokbot-ux-dot');
        dot.dataset.state = 'down'; dot.innerHTML = DOT.down; dot.setAttribute('aria-hidden', 'true');
        card.append(dot, el('span', 'rokbot-ux-down__text'));
        main.appendChild(card);
      }
      setText(card.querySelector('.rokbot-ux-down__text'), iface.contact
        ? text('down.card', { name: agent.name, contact: iface.contact }) : text('down.cardNoContact', { name: agent.name }));
    }

    function sendText(form, value) {
      const input = form?.querySelector('[contenteditable="true"], textarea');
      const assist = composer ?? globalThis.RokBotComposerAssist;
      if (!input || typeof assist?.sendSuggestionText !== 'function') return false;
      return assist.sendSuggestionText(form, input, value, doc);
    }

    function syncLearning(main, agent) {
      const form = main?.querySelector('.sand-prompt-form');
      let card = main?.querySelector('.rokbot-ux-learning');
      const state = agent && !phone() ? learningState(agent, now()) : '';
      const answered = Boolean(agent) && (spoke.has(agent.id) || Boolean(main?.querySelector('.sand-virtual-transcript [data-role="user"]')));
      // Without a position (the Host's word): ask for one; once answered, the conversation goes on.
      const untitled = state === 'untitled' ? (answered ? '' : now() - (Number(agent.createdAt) || 0) >= LEARNING_WAIT_MS ? 'stalled' : 'ask') : null;
      if (!form?.parentElement || !state || untitled === '') { card?.remove(); return; }
      const phase = untitled ?? (state === 'stalled' ? 'stalled' : state === 'learning' && hostLearning ? 'learning' : answered ? 'learning' : 'ask');
      if (!card || card.parentElement !== form.parentElement) {
        card?.remove();
        card = el('div', 'rokbot-ux-learning');
        card.setAttribute('role', 'status');
        const bar = el('div', 'rokbot-ux-learning__bar');
        bar.setAttribute('aria-hidden', 'true');
        card.append(bar, el('p', 'rokbot-ux-learning__text'), el('div', 'rokbot-ux-learning__jobs'));
        form.parentElement.insertBefore(card, form.parentElement.querySelector(':scope > .rokbot-suggestions') ?? form);
        // The reserved space under the conversation follows the input area: stay at the last message.
        const scroller = main.querySelector('.sand-virtual-transcript');
        if (scroller && scroller.scrollHeight - scroller.scrollTop - scroller.clientHeight < 160) later(() => { scroller.scrollTop = scroller.scrollHeight; }, 60);
      }
      setAttr(card, 'data-phase', phase);
      setAttr(card, 'data-agent', agent.id);
      const bar = card.querySelector('.rokbot-ux-learning__bar'), jobs = card.querySelector('.rokbot-ux-learning__jobs');
      if (bar.hidden !== (phase !== 'learning')) bar.hidden = phase !== 'learning';
      setText(card.querySelector('.rokbot-ux-learning__text'), text(phase === 'ask' ? 'learning.ask' : phase === 'learning' ? 'learning.card' : 'learning.stalled'));
      const wanted = phase === 'ask' ? iface.jobs : [];
      if (jobs.dataset.signature !== wanted.join('\n')) {
        jobs.dataset.signature = wanted.join('\n');
        jobs.replaceChildren(...wanted.map(job => {
          const chip = el('button', 'rokbot-ux-chip', job);
          chip.type = 'button';
          chip.addEventListener('click', () => {
            const id = card.getAttribute('data-agent');
            if (sendText(main.querySelector('.sand-prompt-form'), job)) { spoke.add(id); scheduleSync(); }
          });
          return chip;
        }));
      }
      if (jobs.hidden !== (wanted.length === 0)) jobs.hidden = wanted.length === 0;
    }

    function syncDecisions(main) {
      for (const form of main?.querySelectorAll('.sand-widget-wrap form') ?? []) {
        const count = form.querySelectorAll(':scope > div > button').length;
        setAttr(form, 'data-rokbot-ux-options', count === 2 ? '2' : count > 0 ? 'many' : null);
      }
      for (const button of main?.querySelectorAll('.sand-auto-review-approval-wrap .sand-kit-button[data-size="md"][data-variant="tertiary"]') ?? []) {
        const label = button.querySelector('span:not([data-rokbot-ux-twin])');
        if (label && OFFICIAL_DENY_LABELS.has(label.textContent.trim())) {
          replaceText(label, text('decide.deny'));
          setAttr(button, 'aria-label', text('decide.deny'));
        }
      }
      for (const card of main?.querySelectorAll('.sand-auto-review-approval-wrap') ?? []) {
        const heading = card.querySelector('section > div:first-child .sand-kit-text[data-level="sm"]:not([data-rokbot-ux-twin])');
        const question = card.querySelector('section p[id]');
        const words = approvalWords(heading?.textContent, question?.textContent, text);
        replaceText(heading, words.title);
        replaceText(question, words.question);
        if (!question) continue;
        if (!words.question) {
          // The card moved on (answered, expired): its own question again.
          if (card.hasAttribute('data-rokbot-ux-asked')) { card.removeAttribute('data-rokbot-ux-asked'); card.removeAttribute('aria-label'); card.setAttribute('aria-labelledby', question.id); }
          continue;
        }
        // Read out the question it shows, not the official one hidden under it.
        const official = question.textContent.trim(), section = card.querySelector('section[aria-label]');
        setAttr(card, 'data-rokbot-ux-asked', '');
        setAttr(card, 'aria-labelledby', null);
        setAttr(card, 'aria-label', words.question);
        const label = section?.getAttribute('aria-label') ?? '';
        if (label.startsWith(official)) setAttr(section, 'aria-label', words.question + label.slice(official.length));
      }
    }

    const ICON_CHEVRON = svg('<path d="M9.5 6l6 6-6 6"/>', 14);
    const ICON_BACK = svg('<path d="M14.5 6l-6 6 6 6"/>', 16);
    const iconOf = item => item.querySelector(':scope > [data-component="menu-item-left"] [data-icon-name], [data-icon-name]')?.getAttribute('data-icon-name') ?? '';

    // ---- the account menu: Settings, a divider, Sign out with the version ----

    function syncAccountMenu() {
      for (const popup of doc.querySelectorAll('[role="menu"]')) {
        const items = [...popup.querySelectorAll('[role="menuitem"]')];
        const signOut = items.find(item => iconOf(item) === MENU_ICONS.signOut);
        if (!signOut || !items.some(item => iconOf(item) === MENU_ICONS.settings)) continue;
        setAttr(popup, 'data-rokbot-ux-account-menu', '');
        for (const item of items) setAttr(item, 'data-rokbot-ux-hidden', MENU_ICONS.hidden.includes(iconOf(item)) ? '' : null);
        const settingsItem = items.find(item => iconOf(item) === MENU_ICONS.settings);
        syncFeedbackItem(popup, settingsItem);
        addDevice?.syncItem(popup, settingsItem);
        let tag = signOut.querySelector(':scope > .rokbot-ux-menu-version');
        if (!version) { tag?.remove(); continue; }
        if (!tag) { tag = el('span', 'rokbot-ux-menu-version'); tag.setAttribute('aria-hidden', 'true'); signOut.appendChild(tag); }
        setText(tag, version);
      }
    }

    // ---- "Feedback": the help center's window, above Settings in the account menu ----

    const ICON_FEEDBACK = svg('<path d="M20 12a8 8 0 0 1-11.6 7.1L4 20l1-4.2A8 8 0 1 1 20 12z"/><path d="M9 11h.01M12 11h.01M15 11h.01"/>', 16);
    /** A copy of the official Settings row with its own icon and words, so it looks like the rest of the menu. */
    function feedbackItem(settings) {
      const entry = settings.cloneNode(true);
      for (const node of [entry, ...entry.querySelectorAll('*')]) {
        for (const name of ['id', 'data-highlighted', 'aria-describedby', 'aria-labelledby', 'aria-keyshortcuts']) node.removeAttribute?.(name);
      }
      entry.setAttribute('data-rokbot-ux-feedback', '');
      entry.setAttribute('tabindex', '-1');
      const icon = entry.querySelector('[data-icon-name]');
      const mark = el('span', `rokbot-ux-feedback__mark ${icon?.getAttribute('class') ?? ''}`.trim());
      mark.setAttribute('data-icon-name', 'rokbot-feedback');
      mark.setAttribute('aria-hidden', 'true');
      mark.innerHTML = ICON_FEEDBACK;
      if (icon) icon.replaceWith(mark);
      // The first words are the label; anything after them (a shortcut) goes.
      const words = [...entry.querySelectorAll('*')].filter(node => !node.closest('[data-icon-name]') && ownText(node));
      const label = words.shift() ?? entry.appendChild(el('span'));
      for (const node of words) node.remove();
      label.classList.add('rokbot-ux-feedback__label');
      const dot = el('span', 'rokbot-ux-feedback__dot');
      dot.setAttribute('aria-hidden', 'true');
      label.after(dot);
      entry.addEventListener('click', event => { event.preventDefault(); event.stopPropagation(); openFeedback(entry); });
      entry.addEventListener('keydown', event => {
        if (event.key !== 'Enter' && event.key !== ' ') return;
        event.preventDefault(); event.stopPropagation(); openFeedback(entry);
      });
      return entry;
    }
    function syncFeedbackItem(popup, settings) {
      let entry = popup.querySelector('[data-rokbot-ux-feedback]');
      if (feedback?.available !== true || !settings?.parentNode) { entry?.remove(); return; }
      if (!entry) entry = feedbackItem(settings);
      if (entry.nextElementSibling !== settings) settings.parentNode.insertBefore(entry, settings);
      setText(entry.querySelector('.rokbot-ux-feedback__label'), text('feedback.title'));
      const unread = feedbackUnread();
      setAttr(entry, 'data-rokbot-ux-unread', unread ? '' : null);
      setAttr(entry, 'aria-label', unread ? `${text('feedback.title')} (${text('feedback.unread')})` : null);
    }
    function openFeedback(from) {
      // Asked first, while the click still counts: the Web opens its window right away.
      const opening = call('feedback');
      feedbackSeen = feedback?.unread ?? 0;
      const popup = from?.closest?.('[role="menu"]');
      popup?.dispatchEvent?.(new (win?.KeyboardEvent ?? KeyboardEvent)('keydown', { key: 'Escape', bubbles: true, cancelable: true }));
      scheduleSync();
      Promise.resolve(opening).then(reply => {
        if (reply?.available === false) { feedback = { available: false, unread: 0 }; scheduleSync(); }
      }, () => toast(text('feedback.failed')));
    }
    /** The red dot on the account button: a reply from support not yet read. */
    function syncFeedbackDot() {
      const button = doc.querySelector('.sand-agents-sidebar [data-sidebar-account] button, .sand-agents-sidebar .sand-agents-sidebar__account button');
      for (const node of doc.querySelectorAll('[data-rokbot-ux-unread-dot]')) if (node !== button) node.removeAttribute('data-rokbot-ux-unread-dot');
      setAttr(button, 'data-rokbot-ux-unread-dot', feedbackUnread() ? '' : null);
    }

    // ---- the system assistant cannot be deleted: its menus leave out "Delete" ----

    let menuAgent = '';             // the member whose row was last right-clicked or opened
    const fixedBot = id => Boolean(id) && (iface.systemAssistants ?? []).includes(id);
    function onPointerCapture(event) {
      const row = event.target?.closest?.('.sand-agents-sidebar .sand-agent-item[data-agent-id]');
      menuAgent = row ? row.getAttribute('data-agent-id') : '';
    }
    function syncFixedMenus() {
      for (const popup of doc.querySelectorAll('[role="menu"]')) {
        if (popup.hasAttribute('data-rokbot-ux-account-menu') || popup.classList?.contains('rokbot-ux-menu')) continue;
        const remove = [...popup.querySelectorAll('[role="menuitem"]')].filter(item => iconOf(item) === MENU_ICONS.remove);
        if (!remove.length) { setAttr(popup, 'data-rokbot-ux-fixed-menu', null); continue; }
        const fixed = fixedBot(menuAgent || getViewingAgentId() || '');
        setAttr(popup, 'data-rokbot-ux-fixed-menu', fixed ? '' : null);
        for (const item of remove) setAttr(item, 'data-rokbot-ux-hidden', fixed ? '' : null);
      }
    }

    /** Up, down, Home and End move between the items that are shown; the official menu would stop on hidden ones. */
    function onKeyCapture(event) {
      if (destroyed || !['ArrowDown', 'ArrowUp', 'Home', 'End'].includes(event.key)) return;
      const popup = event.target?.closest?.('[data-rokbot-ux-account-menu], [data-rokbot-ux-fixed-menu]');
      if (!popup) return;
      const shown = [...popup.querySelectorAll('[role="menuitem"]')].filter(item => !item.closest('[data-rokbot-ux-hidden]'));
      if (!shown.length) return;
      const at = shown.indexOf(event.target.closest('[role="menuitem"]')), last = shown.length - 1;
      const to = event.key === 'Home' ? 0 : event.key === 'End' ? last : event.key === 'ArrowDown' ? (at + 1) % shown.length : at <= 0 ? last : at - 1;
      event.preventDefault();
      event.stopPropagation();
      shown[to].focus();
    }

    // ---- the line "spent this month" above the account button ----

    function openCost() {
      if (doc.querySelector('.sand-settings-layout')) { openCostPage(); return; }
      if (typeof openSettings !== 'function') return;
      wantCost = now();
      try { openSettings(); } catch { wantCost = 0; }
    }

    function syncCostLine() {
      const footer = doc.querySelector('.sand-agents-sidebar .sand-agents-sidebar__footer');
      let line = doc.querySelector('.rokbot-ux-cost-line');
      const words = footer && !phone() && typeof openSettings === 'function' ? costLine(iface, cost, text, doc.documentElement?.lang || locale) : '';
      if (!words) { line?.remove(); return; }
      if (!line || footer.firstElementChild !== line) {
        line?.remove();
        line = el('button', 'rokbot-ux-cost-line');
        line.type = 'button';
        line.append(el('span'));
        line.insertAdjacentHTML('beforeend', ICON_CHEVRON);
        line.addEventListener('click', openCost);
        footer.insertBefore(line, footer.firstChild);
      }
      setText(line.firstElementChild, words);
      setAttr(line, 'title', `${text('cost.title')}`);
    }

    // ---- the few-rows settings page ----

    function settingRow(tag, labelText, labelId) {
      const row = el(tag, `rokbot-ux-setting${tag === 'button' ? ' rokbot-ux-setting--action' : ''}`);
      if (tag === 'button') row.type = 'button';
      const copy = el('span', 'rokbot-ux-setting__copy'), label = el('span', 'rokbot-ux-setting__label', labelText);
      if (labelId) label.id = labelId;
      copy.append(label);
      row.append(copy);
      return row;
    }

    function signOutButton() {
      return [...doc.querySelectorAll('.sand-settings-layout .sand-account-card button')].find(button => SIGN_OUT_LABELS.has(button.textContent.trim())) ?? null;
    }

    function buildCard(kind) {
      const card = el('section', 'rokbot-ux-settings-card');
      card.dataset.kind = kind;
      const rows = el('div', 'rokbot-ux-settings-card__rows');
      card.append(rows);
      if (kind === 'top') {
        const allow = settingRow('div', '', 'rokbot-ux-local-label');
        allow.dataset.part = 'local';
        const hint = el('span', 'rokbot-ux-setting__hint');
        hint.id = 'rokbot-ux-local-hint';
        allow.firstElementChild.append(hint);
        const toggle = el('button', 'rokbot-ux-switch');
        toggle.type = 'button';
        toggle.setAttribute('role', 'switch');
        toggle.setAttribute('aria-labelledby', 'rokbot-ux-local-label');
        toggle.setAttribute('aria-describedby', 'rokbot-ux-local-hint');
        toggle.addEventListener('click', () => void setLocal(!(local?.allowed === true)));
        allow.append(toggle);
        const spend = settingRow('button', '');
        spend.dataset.part = 'cost';
        spend.append(el('span', 'rokbot-ux-setting__end'));
        spend.lastElementChild.append(el('span'));
        spend.lastElementChild.insertAdjacentHTML('beforeend', ICON_CHEVRON);
        spend.addEventListener('click', () => openCostPage(spend));
        rows.append(allow, spend);
      } else {
        const contact = settingRow('button', '');
        contact.dataset.part = 'contact';
        contact.setAttribute('aria-controls', 'rokbot-ux-contact');
        contact.append(el('span', 'rokbot-ux-setting__end'));
        contact.lastElementChild.insertAdjacentHTML('beforeend', ICON_CHEVRON);
        contact.addEventListener('click', () => { contactOpen = !contactOpen; copied = false; scheduleSync(); });
        const detail = el('div', 'rokbot-ux-setting__detail');
        detail.id = 'rokbot-ux-contact';
        detail.append(el('span'));
        const copy = el('button', 'rokbot-ux-button');
        copy.type = 'button';
        copy.addEventListener('click', async () => {
          try { await win?.navigator?.clipboard?.writeText?.(iface.contact); copied = true; } catch {}
          scheduleSync();
        });
        detail.append(copy);
        const out = settingRow('button', '');
        out.dataset.part = 'signout';
        const tag = el('span', 'rokbot-ux-setting__end');
        tag.dataset.small = '';
        tag.setAttribute('aria-hidden', 'true');
        out.append(tag);
        out.addEventListener('click', () => signOutButton()?.click());
        rows.append(contact, detail, out);
      }
      return card;
    }

    async function setLocal(allowed) {
      if (localBusy || !local?.supported) return;
      localBusy = true; localError = false;
      scheduleSync();
      try { local = await call('local-set', { allowed }); } catch { localError = true; }
      localBusy = false;
      scheduleSync();
    }

    function fillCards(top, bottom) {
      const part = (card, name) => card.querySelector(`[data-part="${name}"]`);
      const allow = part(top, 'local');
      if (local === null) void loadLocal();
      const offered = local?.supported === true;
      if (allow.hidden !== !offered) allow.hidden = !offered;
      setText(allow.querySelector('#rokbot-ux-local-label'), text('local.title'));
      const hint = allow.querySelector('#rokbot-ux-local-hint');
      setText(hint, text(localError ? 'local.failed' : 'local.hint'));
      setAttr(hint, 'data-error', localError ? '' : null);
      setAttr(hint, 'role', localError ? 'alert' : null);
      const toggle = allow.querySelector('[role="switch"]');
      setAttr(toggle, 'aria-checked', local?.allowed === true ? 'true' : 'false');
      if (toggle.disabled !== localBusy) toggle.disabled = localBusy;

      const spend = part(top, 'cost');
      setText(spend.querySelector('.rokbot-ux-setting__label'), text('cost.title'));
      const amount = cost && cost !== 'failed' && cost.priced && Number.isFinite(cost.month?.cost)
        ? `${text('cost.month')} ${formatMoney(cost.month.cost, cost.currency, doc.documentElement?.lang || locale)}` : '';
      setText(spend.querySelector('.rokbot-ux-setting__end > span'), amount);

      const contact = part(bottom, 'contact'), detail = bottom.querySelector('#rokbot-ux-contact');
      setText(contact.querySelector('.rokbot-ux-setting__label'), text('contact.title'));
      setAttr(contact, 'aria-expanded', contactOpen ? 'true' : 'false');
      if (detail.hidden !== !contactOpen) detail.hidden = !contactOpen;
      setText(detail.firstElementChild, iface.contact ? text('contact.body', { contact: iface.contact }) : text('contact.none'));
      const copy = detail.querySelector('button');
      const canCopy = Boolean(iface.contact) && typeof win?.navigator?.clipboard?.writeText === 'function';
      if (copy.hidden !== !canCopy) copy.hidden = !canCopy;
      setText(copy, text(copied ? 'contact.copied' : 'contact.copy'));

      const out = part(bottom, 'signout');
      if (out.hidden !== !signOutButton()) out.hidden = !signOutButton();
      setText(out.querySelector('.rokbot-ux-setting__label'), text('signout'));
      setText(out.querySelector('.rokbot-ux-setting__end'), version ? text('about.version', { version }) : '');
    }

    function syncHeading(layout, simple) {
      const heading = layout?.querySelector('#sand-settings-panel-general-heading');
      if (!heading) return;
      let twin = heading.nextElementSibling?.hasAttribute('data-rokbot-ux-twin') ? heading.nextElementSibling : null;
      const panel = heading.closest('section[aria-labelledby]');
      if (!simple) {
        twin?.remove();
        setAttr(heading, 'data-rokbot-ux-replaced', null);
        if (panel?.getAttribute('aria-labelledby') === 'rokbot-ux-settings-heading') panel.setAttribute('aria-labelledby', heading.id);
        return;
      }
      if (!twin) {
        twin = doc.createElement('h2');
        twin.setAttribute('data-rokbot-ux-twin', '');
        twin.id = 'rokbot-ux-settings-heading';
        heading.after(twin);
      }
      if (twin.className !== heading.className) twin.className = heading.className;
      setText(twin, text('settings.title'));
      setAttr(heading, 'data-rokbot-ux-replaced', '');
      setAttr(panel, 'aria-labelledby', twin.id);
    }

    function syncSettings() {
      const layout = doc.querySelector('.sand-settings-layout');
      if (layout !== settingsLayout) {
        settingsLayout = layout;
        // Each time Settings opens: who this is, the amounts and the switch, fresh.
        if (layout) { void loadAccount(); void loadCost(true); void loadLocal(); }
        if (costPage && costPage.layout !== layout) closeCostPage(false);
      }
      const general = layout?.querySelector('.sand-settings-general');
      // No "General" page after three tries (the official page changed): the full page, as it is.
      const lost = Boolean(layout) && !general && (generalTries.get(layout)?.count ?? 0) >= 3;
      const simple = Boolean(layout) && !phone() && !lost && simpleSettings(iface, account);
      setAttr(doc.documentElement, 'data-rokbot-ux-settings', layout ? (simple ? 'simple' : 'full') : null);
      syncHeading(layout, simple);
      if (!simple || !general) {
        for (const node of doc.querySelectorAll('.rokbot-ux-settings-card')) node.remove();
        for (const node of doc.querySelectorAll('[data-rokbot-ux-keep]')) node.removeAttribute('data-rokbot-ux-keep');
      }
      if (simple && !general) {
        // Another page of Settings is open (a link went there): back to the one with the rows.
        const tries = generalTries.get(layout) ?? { count: 0, at: 0 };
        if (tries.count < 3 && now() - tries.at > 400) {
          generalTries.set(layout, { count: tries.count + 1, at: now() });
          (layout.querySelector('[data-rokbot-settings-row="general"]') ?? layout.querySelector('button[aria-controls="sand-settings-panel-general"]'))?.click();
        }
      }
      if (simple && general) {
        const features = general.querySelector('#sand-setting-features')?.closest('.sand-settings-general > *') ?? null;
        for (const child of general.children) setAttr(child, 'data-rokbot-ux-keep', child === features ? '' : null);
        let top = general.querySelector(':scope > .rokbot-ux-settings-card[data-kind="top"]');
        let bottom = general.querySelector(':scope > .rokbot-ux-settings-card[data-kind="bottom"]');
        top ??= buildCard('top');
        bottom ??= buildCard('bottom');
        if (general.firstElementChild !== top) general.insertBefore(top, general.firstChild);
        if (general.lastElementChild !== bottom) general.appendChild(bottom);
        fillCards(top, bottom);
      }
      if (layout && wantCost) { wantCost = 0; openCostPage(); }
      else if (wantCost && now() - wantCost > 5000) wantCost = 0;
      if (costPage) renderCostPage();
    }

    // ---- spending: a page over the settings dialog ----

    function closeCostPage(focusBack = true) {
      if (!costPage) return;
      const { page, back, inert } = costPage;
      costPage = null;
      page.remove();
      for (const node of inert) node.removeAttribute('inert');
      if (focusBack && back?.isConnected) back.focus?.();
    }

    function openCostPage(back = null) {
      const layout = doc.querySelector('.sand-settings-layout');
      if (!layout) return;
      closeCostPage(false);
      const page = el('div', 'rokbot-ux-cost');
      page.setAttribute('role', 'region');
      page.setAttribute('aria-labelledby', 'rokbot-ux-cost-title');
      const top = el('div', 'rokbot-ux-cost__top');
      const backButton = el('button', 'rokbot-ux-cost__back');
      backButton.type = 'button';
      backButton.innerHTML = ICON_BACK;
      backButton.append(el('span', '', text('cost.back')));
      backButton.addEventListener('click', () => closeCostPage(true));
      const close = el('button', 'rokbot-ux-icon-button');
      close.type = 'button';
      close.setAttribute('aria-label', text('close'));
      close.innerHTML = ICON_CLOSE;
      // The official close button is under this page; it closes the whole dialog.
      close.addEventListener('click', () => {
        const official = [...(layout.closest('[role="dialog"]') ?? layout).querySelectorAll('button:has([data-icon-name="close"])')].find(button => !page.contains(button));
        official?.click();
      });
      top.append(backButton, close);
      const title = el('h2', 'rokbot-ux-cost__title', text('cost.title'));
      title.id = 'rokbot-ux-cost-title';
      const body = el('div', 'rokbot-ux-cost__body');
      body.setAttribute('aria-live', 'polite');
      page.append(top, title, body);
      page.addEventListener('keydown', event => {
        if (event.key !== 'Escape') return;
        event.preventDefault(); event.stopPropagation();
        closeCostPage(true);
      });
      // What is under the page is out of reach of the keyboard and screen readers while it is open.
      const inert = [...layout.children].filter(child => !child.hasAttribute('inert'));
      for (const node of inert) node.setAttribute('inert', '');
      layout.appendChild(page);
      costPage = { page, body, back, layout, inert };
      renderCostPage();
      backButton.focus();
      void loadCost(true);
    }

    function renderCostPage() {
      const { body } = costPage;
      const lang = doc.documentElement?.lang || locale;
      const signature = JSON.stringify([zh(), cost]);
      if (body.dataset.signature === signature) return;
      body.dataset.signature = signature;
      body.replaceChildren();
      const note = (key, className = 'rokbot-ux-cost__empty') => body.append(el('p', className, text(key)));
      if (cost === null) { note('cost.loading'); return; }
      if (cost === 'failed') { note('cost.failed'); return; }
      if (!cost.priced) { note('cost.unpriced'); return; }
      const money = value => Number.isFinite(value) ? formatMoney(value, cost.currency, lang) : '—';
      const hero = el('div', 'rokbot-ux-cost__hero');
      hero.append(el('span', 'rokbot-ux-cost__label', text('cost.month')), el('span', 'rokbot-ux-cost__big', money(cost.month?.cost)));
      const periods = el('div', 'rokbot-ux-cost__periods');
      for (const key of ['today', 'last7', 'last30', 'lastMonth']) {
        const period = el('div', 'rokbot-ux-cost__period');
        period.append(el('span', 'rokbot-ux-cost__label', text(`cost.${key}`)), el('span', 'rokbot-ux-cost__value', money(cost[key]?.cost)));
        periods.append(period);
      }
      body.append(hero, periods);
      const rows = memberRows(cost.members);
      if (rows.length) {
        body.append(el('h3', 'rokbot-ux-cost__heading', text('cost.byMember')));
        const list = el('ul', 'rokbot-ux-cost__list');
        for (const member of rows) {
          const item = el('li', 'rokbot-ux-cost__member');
          item.append(el('span', '', member.name || text('cost.other')), el('span', '', money(member.cost)));
          list.append(item);
        }
        body.append(list);
      }
      if (cost.partial) note('cost.partial', 'rokbot-ux-cost__note');
      note('cost.note', 'rokbot-ux-cost__note');
    }

    let rowsSignature = '';
    function sync() {
      if (destroyed) return;
      syncSwitches();
      syncPlus();
      // A member came, went or was renamed (its work was settled): ask the Host what it is now.
      const signature = [...doc.querySelectorAll('.sand-agents-sidebar .sand-agent-item[data-agent-id]')]
        .map(row => `${row.getAttribute('data-agent-id')}:${row.querySelector('.sand-agent-item__name')?.textContent ?? ''}`).join('|');
      if (signature !== rowsSignature) { rowsSignature = signature; stateSoon(); }
      syncRows();
      const main = doc.querySelector('main.sand-chat');
      const agent = currentAgent();
      syncEmpty(main);
      syncHeader(main);
      syncDown(main, agent);
      syncLearning(main, agent);
      syncOfficeTag();
      syncDecisions(main);
      syncAccountMenu();
      syncFeedbackDot();
      syncFixedMenus();
      syncCostLine();
      syncSettings();
      if (dialog) renderExperts();
    }

    let syncTimer = null;
    function scheduleSync() {
      if (destroyed || syncTimer !== null) return;
      syncTimer = later(() => { syncTimer = null; try { sync(); } catch {} }, 40);
    }

    // ---- wiring ----

    const MO = win?.MutationObserver ?? globalThis.MutationObserver;
    const observer = typeof MO === 'function' ? new MO(scheduleSync) : null;
    observer?.observe(doc.documentElement, { childList: true, subtree: true, attributes: true, attributeFilter: ['aria-current', 'data-grok-state', 'class', 'lang'] });
    doc.addEventListener('click', onClickCapture, true);
    doc.addEventListener('keydown', onKeyCapture, true);
    doc.addEventListener('pointerdown', onPointerCapture, true);
    doc.addEventListener('contextmenu', onPointerCapture, true);
    const onVisible = () => { if (doc.visibilityState !== 'hidden') { void loadInterface(); void loadState(); void loadRoom(); void loadExperts(); void loadAccount(); void loadCost(); } };
    doc.addEventListener('visibilitychange', onVisible);
    const stopProgress = typeof onProgress === 'function' ? onProgress(() => { stateSoon(); roomSoon(); }) : null;
    const every = (fn, ms) => { const id = setInterval(() => { if (!destroyed && doc.visibilityState !== 'hidden') fn(); }, ms); id.unref?.(); return id; };
    const intervals = [every(() => { void loadState(); void loadRoom(); }, 30_000), every(() => { void loadInterface(); void loadExperts(); void loadCost(); void addDevice?.load(); }, 5 * 60_000),
      every(() => { void loadFeedback(); }, FEEDBACK_POLL_MS),
      // While one is learning, its end shows within 15 s.
      every(() => { if (anyLearning()) void loadLearning(true); }, LEARNING_POLL_MS)];

    void loadInterface(); void loadState(); void loadRoom(); void loadExperts(); void loadAccount(); void loadAbout(); void loadCost(); void loadFeedback(); void loadLearning(true); void addDevice?.load();
    try { sync(); } catch {}

    return {
      refresh: () => Promise.all([loadInterface(), loadState(), loadRoom(), loadExperts(), loadAccount(), loadAbout(), loadCost(true), loadFeedback(), loadLearning(true), addDevice?.load()]).then(() => { try { sync(); } catch {} }),
      hire,
      openHireForm: anchor => openHireForm(anchor ?? null),
      openExperts: () => openExperts(null),
      openCost,
      destroy() {
        destroyed = true;
        observer?.disconnect();
        doc.removeEventListener('click', onClickCapture, true);
        doc.removeEventListener('keydown', onKeyCapture, true);
        doc.removeEventListener('pointerdown', onPointerCapture, true);
        doc.removeEventListener('contextmenu', onPointerCapture, true);
        doc.removeEventListener('visibilitychange', onVisible);
        try { stopProgress?.(); } catch {}
        for (const id of intervals) clearInterval(id);
        for (const id of timers) clearTimeout(id);
        closeMenu(); closeHireForm(); closeExperts(); closeCostPage(false); toastEl?.remove(); addDevice?.destroy();
        syncHeading(doc.querySelector('.sand-settings-layout'), false);
        for (const node of doc.querySelectorAll('.rokbot-ux-dot, .rokbot-ux-badge, .rokbot-ux-preview, .rokbot-ux-room, .rokbot-ux-down, .rokbot-ux-learning, .rokbot-ux-empty, .rokbot-ux-cost-line, .rokbot-ux-settings-card, .rokbot-ux-menu-version, [data-rokbot-ux-feedback]')) node.remove();
        for (const name of ['data-rokbot-ux-hidden', 'data-rokbot-ux-keep', 'data-rokbot-ux-account-menu', 'data-rokbot-ux-fixed-menu', 'data-rokbot-ux-unread-dot', 'data-rokbot-ux-learning']) for (const node of doc.querySelectorAll(`[${name}]`)) node.removeAttribute(name);
        for (const name of ['data-rokbot-ux-settings', 'data-rokbot-ux-admin', 'data-rokbot-ux-profile', 'data-rokbot-ux-desktop']) doc.documentElement?.removeAttribute?.(name);
      },
    };
  }

  return {
    INTERFACE_DEFAULTS, BANNED_WORDS, TEXT, CACHE_KEY, LEARNING_WAIT_MS, LEARNING_SHOWN_MS, PLUS_SELECTOR, OFFICE_ADD_SELECTOR,
    ACCOUNT_CACHE_KEY, MENU_ICONS, FEEDBACK_POLL_MS, LEARNING_POLL_MS, setHostLearning,
    normalizeInterface, isZh, textOf, learningState, rowState, previewOf, plusChoice, approvalWords, uuid,
    simpleSettings, displayVersion, formatMoney, costLine, memberRows, plainName, dutiesOf, fullProfile,
    installApprenticeUx,
  };
});
