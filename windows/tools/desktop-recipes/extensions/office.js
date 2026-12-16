// The Bot office, appended to the original 1.7.0 app module (macOS and Windows clients): a button
// after "+" in the list header opens a pixel office over the conversation area. Rooms follow what
// the client already knows about every Bot: working Bots sit at a desk, Bots waiting for the user
// stand at the user's desk, idle Bots are in the library, the gym or on the roof. Selecting a Bot
// shows its state with the official send and stop calls. Nothing here needs a Host change: the
// roster, the open cards and today's usage are read as the list and Settings read them.
// The drawing code is a separate chunk (office-engine.js) loaded on first use. Outfits and the
// Bots already seen are kept in this client's localStorage.
const ROK_OFFICE_STORAGE_KEY = 'rokbot.office.v1';
const ROK_OFFICE_ROOMS = [['roof', '屋顶花园', 'Roof garden'], ['library', '图书馆', 'Library'], ['gym', '健身房', 'Gym'], ['office', '办公室', 'Office']];
const ROK_OFFICE_HATS = [['', '不戴', 'None'], ['cap', '鸭舌帽', 'Cap'], ['hard', '安全帽', 'Hard hat'], ['post', '邮差帽', 'Post cap'],
  ['beret', '贝雷帽', 'Beret'], ['headset', '耳机', 'Headset'], ['visor', '遮阳帽', 'Visor'], ['loupe', '放大镜', 'Loupe'], ['pencil', '铅笔', 'Pencil']];
const ROK_OFFICE_CLOTHES = [['suit', '西装', 'Suit', '#3a3550'], ['vest', '反光背心', 'Safety vest', '#f0762b'], ['overall', '背带裤', 'Overalls', '#3a4f8f'],
  ['coat', '白大褂', 'Lab coat', '#f6f5f0'], ['stripe', '条纹衫', 'Striped top', '#fbfaf4'], ['strap', '邮差包', 'Satchel', '#4a5a9c'], ['tweed', '粗花呢', 'Tweed', '#8d6a4a']];
// First match wins: words in the name, title and description -> outfit and the room of an idle Bot.
const ROK_OFFICE_JOBS = [
  { match: /机械|工程师|结构|施工|制造|engineer|mechanic/i, hat: 'hard', cloth: 'vest', home: 'roof' },
  { match: /图纸|设计|绘图|画|\bcad\b|design|draw/i, hat: 'pencil', cloth: 'overall', prop: 'roll', home: 'library' },
  { match: /知识|资料|文档|研究|分析|数据|法务|knowledge|research|docs?\b|data|legal/i, hat: '', glasses: 1, cloth: 'tweed', prop: 'book', home: 'library' },
  { match: /营销|销售|市场|推广|运营|marketing|sales|growth/i, hat: '', cloth: 'suit', color: '#b5476a', prop: 'horn', home: 'gym' },
  { match: /邮件|邮箱|收发|快递|物流|mail|shipping/i, hat: 'post', cloth: 'strap', prop: 'mail', home: 'gym' },
  { match: /解析|审核|校对|质检|检测|测试|review|audit|\bqa\b|test/i, hat: 'loupe', cloth: 'coat', home: 'library' },
  { match: /网页|网站|前端|开发|代码|编程|web|code|develop/i, hat: 'beret', cloth: 'stripe', home: 'roof' },
  { match: /助理|助手|秘书|日程|客服|assistant|support|secretary/i, hat: 'headset', cloth: 'suit', prop: 'board', home: 'roof' },
];
const ROK_OFFICE_COLORS = { blue: '#2482ff', red: '#f43b47', green: '#1fbf6b', violet: '#8b5cf6', purple: '#8b5cf6', orange: '#ff8a1f', yellow: '#f5a51f', lemon: '#f2cd1e',
  magenta: '#ff3d9a', pink: '#ff3d9a', cyan: '#14b8c6', teal: '#14b8a6', brown: '#a8683c', gray: '#7c8799', black: '#4a5164' };
const ROK_OFFICE_HEADS = { blob: 'round', capsule: 'square', cylinder: 'square', tablet: 'square', square: 'square', squircle: 'square', arch: 'square',
  hex: 'hex', gem: 'hex', crystal: 'hex', sparkle: 'hex', star: 'penta', wedge: 'penta', shield: 'penta', house: 'penta', dome: 'penta',
  cloud: 'cloud', clover: 'cloud', flower: 'cloud', heart: 'cloud', pumpkin: 'cloud', turkey: 'cloud', teardrop: 'drop', leaf: 'drop' };

const rokOfficeText = (zh, en) => (typeof grokText === 'function' ? grokText(zh, en) : zh);

function rokOfficeHash(value) {
  let hash = 2166136261;
  for (const char of String(value)) hash = Math.imul(hash ^ char.codePointAt(0), 16777619);
  return hash >>> 0;
}

/** Only the desktop clients show the office; the Web client runs the same renderer. */
function rokOfficeAvailable() {
  return /\bElectron\//.test(globalThis.navigator?.userAgent ?? '') || globalThis.__rokOfficeForTests === true;
}

/** 'wait' | 'busy' | 'idle', by the same signals as the list (list-arrangement.js). */
function rokOfficeStatus(agent) {
  const group = rokListGroupOf(agent);
  return group === 'pending' ? 'wait' : group === 'running' ? 'busy' : 'idle';
}

function rokOfficeNeed(agent) {
  const kind = agent?.pendingAction?.kind;
  if (kind === 'approval') return rokOfficeText('等你批准', 'Needs your approval');
  if (kind === 'question') return rokOfficeText('等你回答', 'Has a question for you');
  return rokOfficeText('等你处理', 'Needs your attention');
}

function rokOfficeJob(agent) {
  // The name says most about a Bot; its description often mentions other trades.
  for (const source of [agent?.name, agent?.title, agent?.description]) {
    const job = typeof source === 'string' ? ROK_OFFICE_JOBS.find(item => item.match.test(source)) : null;
    if (job) return job;
  }
  const hash = rokOfficeHash(agent?.id), hats = ['cap', 'visor', 'beret', '', 'headset'], clothes = ['stripe', 'overall', 'tweed', 'strap', 'suit'];
  return { hat: hats[hash % 5], cloth: clothes[(hash >>> 4) % 5], home: ['library', 'gym', 'roof'][(hash >>> 8) % 3] };
}

/** How the engine draws this Bot: head from its avatar, outfit from its job or the user's choice. */
function rokOfficeLook(agent, outfit, resolved = {}) {
  const job = rokOfficeJob(agent), hat = outfit?.hat ?? job.hat, cloth = outfit?.cloth ?? job.cloth;
  const entry = ROK_OFFICE_CLOTHES.find(item => item[0] === cloth) ?? ROK_OFFICE_CLOTHES[0];
  const color = ROK_OFFICE_COLORS[resolved.color ?? agent.avatarColor] ?? Object.values(ROK_OFFICE_COLORS)[rokOfficeHash(agent.id) % 10];
  const shape = ROK_OFFICE_HEADS[resolved.shape ?? agent.avatarShape] ?? 'round';
  const wear = { hat, kind: entry[0], cloth: outfit?.cloth ? entry[3] : job.color ?? entry[3], prop: job.prop, ...(job.glasses && !hat ? { glasses: 1 } : {}) };
  return { id: agent.id, color, shape, wear, home: job.home };
}

/** Text of the last message for one line of UI; the roster already carries it. */
function rokOfficeLastText(agent) {
  const entry = agent?.lastEntry;
  if (entry?.kind === 'attachment') return rokOfficeText('[附件]', '[Attachment]');
  if (entry?.kind !== 'text' || typeof entry.text !== 'string') return '';
  return entry.text.replace(/```[\s\S]*?(```|$)/g, ' ').replace(/!?\[([^\]]*)\]\([^)]*\)/g, '$1').replace(/[*_`#>|]+/g, '').replace(/\s+/g, ' ').trim();
}

function rokOfficeCut(text, length) {
  const chars = [...text];
  return chars.length > length ? `${chars.slice(0, length).join('')}…` : text;
}

function rokOfficeAgo(at, now = Date.now()) {
  if (!(at > 0)) return '';
  const minutes = Math.floor(Math.max(0, now - at) / 60000);
  if (minutes < 1) return rokOfficeText('刚刚', 'just now');
  if (minutes < 60) return rokOfficeText(`${minutes} 分钟前`, `${minutes} min ago`);
  const hours = Math.floor(minutes / 60);
  if (hours < 24) return rokOfficeText(`${hours} 小时前`, `${hours} h ago`);
  const days = Math.floor(hours / 24);
  return rokOfficeText(`${days} 天前`, `${days} d ago`);
}

function rokOfficeCount(value) {
  const number = Number(value) || 0;
  if (number >= 1e6) return `${(number / 1e6).toFixed(1)}M`;
  if (number >= 1e4) return `${Math.round(number / 1e3)}K`;
  return number >= 1e3 ? `${(number / 1e3).toFixed(1)}K` : String(number);
}

/** { total, requests, byAgent: Map(id -> { total, requests }) or null } of a usage report, or null. */
function rokOfficeUsage(report) {
  if (!report || report.ok === false || !report.totals) return null;
  const rows = report.dimensions?.agent;
  return { total: report.totals.total ?? 0, requests: report.totals.requests ?? 0,
    byAgent: Array.isArray(rows) ? new Map(rows.map(row => [row.key, { total: row.total ?? 0, requests: row.requests ?? 0 }])) : null };
}

function rokOfficeParse(raw) {
  let value = null;
  try { value = JSON.parse(raw ?? 'null'); } catch {}
  const outfits = {};
  for (const [id, outfit] of Object.entries(value?.outfits && typeof value.outfits === 'object' ? value.outfits : {})) {
    const kept = {};
    if (ROK_OFFICE_HATS.some(item => item[0] === outfit?.hat)) kept.hat = outfit.hat;
    if (ROK_OFFICE_CLOTHES.some(item => item[0] === outfit?.cloth)) kept.cloth = outfit.cloth;
    if (Object.keys(kept).length) outfits[id] = kept;
  }
  return { outfits, seen: Array.isArray(value?.seen) ? value.seen.filter(id => typeof id === 'string') : null, folded: value?.folded === true };
}

/** One office per window: whether it is open, the room and Bot shown, the roster and saved choices. */
function rokCreateOfficeStore(storage) {
  const listeners = new Set(), saved = rokOfficeParse(storage?.getItem?.(ROK_OFFICE_STORAGE_KEY));
  let state = { open: false, room: 'office', focus: null, night: null, folded: saved.folded, agents: [], outfits: saved.outfits, arriving: [] };
  let seen = saved.seen, select = null, create = null;
  const set = patch => { state = { ...state, ...patch }; for (const listener of [...listeners]) listener(); };
  const save = () => { try { storage?.setItem?.(ROK_OFFICE_STORAGE_KEY, JSON.stringify({ outfits: state.outfits, seen, folded: state.folded })); } catch {} };
  // Bots added since the office was last open walk in through the lift; the first visit has none.
  const greet = () => {
    const ids = state.agents.filter(agent => agent.isGroup !== true).map(agent => agent.id);
    if (!ids.length) return;
    const fresh = seen === null ? [] : ids.filter(id => !seen.includes(id));
    if (seen !== null && !fresh.length) return;
    seen = [...new Set([...(seen ?? []), ...ids])];
    save();
    if (fresh.length) set({ arriving: [...state.arriving, ...fresh] });
  };
  const store = {
    getSnapshot: () => state,
    subscribe(listener) { listeners.add(listener); return () => listeners.delete(listener); },
    feed(agents, selectAgent) {
      select = selectAgent;
      const focus = agents.some(agent => agent.id === state.focus) ? state.focus : null;
      if (agents !== state.agents || focus !== state.focus) set({ agents, focus });
      if (state.open) greet();
    },
    open() { if (!state.open) { set({ open: true, room: 'office', focus: null, arriving: [] }); greet(); } },
    close() { if (state.open) set({ open: false, focus: null, arriving: [] }); },
    toggle() { if (state.open) store.close(); else store.open(); },
    show(room) { set({ room, focus: null }); },
    focus(id) { set({ focus: id }); },
    setNight(night) { set({ night }); },
    // Folding the list only concerns the open office; the choice is kept for the next visit.
    fold(folded) { set({ folded }); save(); },
    onCreate(createBot) { create = createBot; },
    create() { create?.('sidebar'); },
    dress(id, outfit) { set({ outfits: { ...state.outfits, [id]: { ...state.outfits[id], ...outfit } } }); save(); },
    openChat(id) { store.close(); select?.(id); },
  };
  return store;
}

function rokOfficeStore() {
  if (!globalThis.__rokOffice) {
    let storage = null;
    try { storage = globalThis.localStorage ?? null; } catch {}
    globalThis.__rokOffice = rokCreateOfficeStore(storage);
  }
  return globalThis.__rokOffice;
}

// --- React glue ----------------------------------------------------------------------------------

function RokUseOffice() {
  const store = rokOfficeStore();
  return Z.useSyncExternalStore(store.subscribe, store.getSnapshot, store.getSnapshot);
}

// Called by the roster hook of the app shell with the agents in list order.
function RokUseOfficeFeed(agents, selectAgent) {
  Z.useEffect(() => { rokOfficeStore().feed(Array.isArray(agents) ? agents : [], selectAgent); }, [agents, selectAgent]);
}

// The new chat composer opens in the conversation area, under the office.
function RokUseOfficeYield(isNewChatOpen) {
  Z.useEffect(() => { if (isNewChatOpen) rokOfficeStore().close(); }, [isNewChatOpen]);
}

const rokOfficeEl = (...args) => Z.createElement(...args);

function rokOfficeIcon(path, { size = 18, width = 1.8 } = {}) {
  return rokOfficeEl('svg', { width: size, height: size, viewBox: '0 0 24 24', fill: 'none', stroke: 'currentColor', strokeWidth: width, strokeLinecap: 'round', strokeLinejoin: 'round', 'aria-hidden': true },
    rokOfficeEl('path', { d: path }));
}
const ROK_OFFICE_ICONS = {
  bot: 'M12 3v3M6 6h12a2 2 0 0 1 2 2v7a2 2 0 0 1-2 2H6a2 2 0 0 1-2-2V8a2 2 0 0 1 2-2zM9 10v3M15 10v3M8 21h8',
  moon: 'M20 14.5A8.5 8.5 0 0 1 9.5 4 8.5 8.5 0 1 0 20 14.5z',
  sun: 'M12 8a4 4 0 1 0 0 8 4 4 0 0 0 0-8zM12 2.5v2M12 19.5v2M2.5 12h2M19.5 12h2M5.3 5.3l1.4 1.4M17.3 17.3l1.4 1.4M5.3 18.7l1.4-1.4M17.3 6.7l1.4-1.4',
  list: 'M5 4h14a2 2 0 0 1 2 2v12a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2V6a2 2 0 0 1 2-2zM9 4v16', plus: 'M12 5v14M5 12h14',
  close: 'M6 6l12 12M18 6L6 18', back: 'M15 6l-6 6 6 6', next: 'M9 6l6 6-6 6', send: 'M12 19V5M6 11l6-6 6 6',
};

const ROK_OFFICE_ICON_CLASS = 'sand-kit-icon sand-3nfvp2 sand-6s0dn4 sand-l56j7k sand-2lah0s sand-1heor9g sand-w4jnvo sand-1qx5ct2';

// The header button, after "+" (the group button of group-create.cjs sits between them). The
// office adds Bots with the same call as "+".
function RokOfficeButton({ onCreateBot }) {
  const state = RokUseOffice();
  Z.useEffect(() => { rokOfficeStore().onCreate(onCreateBot); }, [onCreateBot]);
  if (!rokOfficeAvailable()) return null;
  const label = state.open ? rokOfficeText('回到聊天', 'Back to chat') : rokOfficeText('机器人办公室', 'Bot office');
  return Q.jsx(Ym, { content: label, children: Q.jsx(Wf, { 'aria-label': rokOfficeText('机器人办公室', 'Bot office'), 'aria-pressed': state.open, isSelected: state.open,
    className: 'rokbot-office-toggle', onClick: () => rokOfficeStore().toggle(), style: B5.newButton,
    glyph: Q.jsx('span', { 'aria-hidden': true, className: ROK_OFFICE_ICON_CLASS, 'data-size': 'lg', children: rokOfficeIcon(ROK_OFFICE_ICONS.bot, { size: 16, width: 2 }) }) }) });
}

// The window buttons of the Windows client are an opaque 51 px block in the theme's background
// (mac/clients/desktop/platform.mjs), so the office uses the same backgrounds and stays below it;
// with the light theme and the night room (or the reverse) a bar in the theme's color carries it.
const ROK_OFFICE_CSS = `
.rok-of{--of-bg:#fcfcfc;--of-card:#fff;--of-line:#e2e2e6;--of-ink:#1b1b1f;--of-mut:#5f5f68;--of-btn:#1b1b1f;--of-on:#fff;--of-field:#f0f0f2;--of-warn:#a34a00;--of-pill:rgba(255,255,255,.96);color-scheme:light;position:fixed;top:0;right:0;bottom:0;z-index:20;overflow:hidden;background:var(--of-bg);color:var(--of-ink);font-family:inherit;font-size:14px;line-height:1.4;-webkit-user-select:none;user-select:none}
.rok-of[data-night="true"]{--of-bg:#121212;--of-card:#20232c;--of-line:#31343f;--of-ink:#f2f2f5;--of-mut:#a6a8b4;--of-btn:#f2f2f5;--of-on:#1b1b1f;--of-field:#2c303b;--of-warn:#ffb357;--of-pill:rgba(32,35,44,.95);color-scheme:dark}
.rok-of *{box-sizing:border-box}
.rok-of button{font:inherit;color:inherit;cursor:pointer;-webkit-app-region:no-drag}
.rok-of button:disabled{opacity:.5;cursor:default}
.rok-of button:focus-visible,.rok-of textarea:focus-visible{outline:2px solid #1668d8;outline-offset:2px}
.rok-of__drag{position:absolute;left:0;top:0;right:0;height:44px;-webkit-app-region:drag}
.rok-of__canvas{position:absolute;left:0;top:0;width:100%;height:100%}
.rok-of__layer{position:absolute;inset:0;overflow:hidden;z-index:0}
.rok-of__bot{position:absolute;left:0;top:0;padding:0;border:0;background:none;visibility:hidden}
.rok-of__pill{display:flex;align-items:center;gap:6px;height:26px;padding:0 10px;border-radius:13px;background:var(--of-pill);font-size:12px;white-space:nowrap;box-shadow:0 1px 2px rgba(30,20,50,.2)}
.rok-of__pill b{font-weight:600}
.rok-of__bot[data-status="busy"] .rok-of__pill{background:#1668d8;color:#fff}
.rok-of__bot[data-status="wait"] .rok-of__pill{background:#ffab2e;color:#2a1600}
.rok-of__hit{position:absolute;left:50%;top:26px;width:60px;height:80px;margin-left:-30px}
.rok-of__lead{position:absolute;left:16px;top:14px;display:flex;align-items:center;gap:12px}
.rok-of__lead h1{margin:0;font-size:22px;line-height:30px;font-weight:600}
.rok-of--mac.rok-of--wide .rok-of__lead{left:88px}
.rok-of__head{position:absolute;left:24px;top:62px;display:flex;flex-direction:column;gap:4px}
.rok-of__head p{margin:0;font-size:13px;color:var(--of-mut)}
.rok-of__rooms{display:flex;flex-direction:column;gap:2px;width:168px;margin:8px 0 0 -12px}
.rok-of__rooms button{display:flex;align-items:center;justify-content:space-between;height:34px;padding:0 12px;border:0;border-radius:17px;background:transparent;text-align:left}
.rok-of__rooms button:hover{background:var(--of-field)}
.rok-of__rooms button[aria-pressed="true"]{background:var(--of-btn);color:var(--of-on)}
.rok-of__rooms span:last-child{font-size:13px;font-variant-numeric:tabular-nums}
.rok-of__tools{position:absolute;right:20px;top:14px;display:flex;gap:8px}
.rok-of--windows .rok-of__tools{top:60px}
.rok-of--windows .rok-of__drag{height:52px}
.rok-of--bar .rok-of__drag{background:#fcfcfc}
.rok-of--bar[data-night="false"] .rok-of__drag{background:#121212}
.rok-of--bar .rok-of__lead{top:60px}
.rok-of--bar .rok-of__head{top:108px}
.rok-of__round{display:grid;place-items:center;width:40px;height:40px;padding:0;border-radius:50%;border:1px solid var(--of-line);background:var(--of-card)}
.rok-of .rok-of__add{display:flex;align-items:center;gap:6px;height:40px;padding:0 16px 0 12px;border:0;border-radius:20px;background:var(--of-btn);color:var(--of-on);font-weight:600}
.rok-of--small .rok-of__add{width:40px;padding:0;justify-content:center}
.rok-of--small .rok-of__add span{display:none}
.rok-of__usage{position:absolute;left:24px;bottom:22px;display:flex;gap:26px}
.rok-of__num{display:flex;flex-direction:column;gap:1px}
.rok-of__num b{font-size:18px;line-height:24px;font-weight:600}
.rok-of__num span{font-size:12px;color:var(--of-mut)}
.rok-of__waits{position:absolute;right:20px;bottom:20px;width:280px;max-width:calc(100% - 40px);padding:12px 6px 6px;border-radius:18px;background:var(--of-card);border:1px solid var(--of-line)}
.rok-of__waits h2{margin:0 10px 4px;font-size:14px;font-weight:600}
.rok-of__waits div{max-height:176px;overflow:auto}
.rok-of__waits button{display:flex;align-items:center;gap:10px;width:100%;padding:8px 10px;border:0;border-radius:12px;background:none;text-align:left}
.rok-of__waits button:hover{background:var(--of-field)}
.rok-of__waits i{flex:none;width:8px;height:8px;border-radius:50%;background:#f08a00}
.rok-of__waits span{flex:1;min-width:0;display:flex;flex-direction:column}
.rok-of__waits small{font-size:12px;color:var(--of-mut)}
.rok-of__back{display:flex;align-items:center;gap:4px;height:40px;padding:0 16px 0 10px;border:1px solid var(--of-line);border-radius:20px;background:var(--of-card)}
.rok-of__panel{position:absolute;right:14px;top:14px;bottom:14px;width:348px;max-width:calc(100% - 28px);display:flex;flex-direction:column;border-radius:20px;border:1px solid var(--of-line);background:var(--of-card);overflow:hidden}
.rok-of--windows .rok-of__panel{top:60px}
.rok-of__face{position:relative;flex:none;height:168px;display:flex;align-items:flex-end;justify-content:center}
.rok-of__face canvas{width:176px;height:208px;margin-bottom:-18px;image-rendering:pixelated}
.rok-of__face button{position:absolute;top:10px;border:0;background:rgba(255,255,255,.92);color:#1b1b1f}
.rok-of__close{right:10px;display:grid;place-items:center;width:40px;height:40px;padding:0;border-radius:50%}
.rok-of__dress{left:10px;height:40px;padding:0 15px;border-radius:20px;font-size:13px}
.rok-of__body{flex:1;min-height:0;overflow:auto;display:flex;flex-direction:column;gap:20px;padding:18px 20px}
.rok-of__body h2{margin:0;font-size:19px;line-height:26px;font-weight:600;overflow-wrap:anywhere}
.rok-of__body h3{margin:0 0 8px;font-size:13px;font-weight:600}
.rok-of__body p{margin:0;font-size:13px;line-height:20px;overflow-wrap:anywhere}
.rok-of__mut{color:var(--of-mut)}
.rok-of__clamp{display:-webkit-box;-webkit-box-orient:vertical;-webkit-line-clamp:5;overflow:hidden}
.rok-of__state{display:flex;align-items:baseline;justify-content:space-between;gap:12px}
.rok-of__state b{font-size:15px;font-weight:600}
.rok-of__state span{font-size:12px;color:var(--of-mut);white-space:nowrap}
.rok-of__chips{display:flex;flex-wrap:wrap;gap:7px}
.rok-of__chips button{height:34px;padding:0 13px;border:0;border-radius:17px;background:var(--of-field);font-size:13px}
.rok-of__chips button[aria-pressed="true"]{background:var(--of-btn);color:var(--of-on)}
.rok-of__foot{flex:none;display:flex;flex-direction:column;gap:9px;padding:0 14px 14px}
.rok-of__send{display:flex;align-items:flex-end;gap:8px;min-height:46px;padding:4px 5px 4px 16px;border:1px solid var(--of-line);border-radius:23px}
.rok-of__send textarea{flex:1;min-width:0;height:36px;max-height:108px;padding:8px 0;border:0;background:none;color:inherit;font:inherit;line-height:20px;resize:none;outline-offset:6px;-webkit-user-select:text;user-select:text}
.rok-of__send textarea::placeholder{color:var(--of-mut)}
.rok-of__send button{flex:none;display:grid;place-items:center;width:36px;height:36px;padding:0;border:0;border-radius:50%;background:var(--of-btn);color:var(--of-on)}
.rok-of__acts{display:flex;gap:8px}
.rok-of__acts button{flex:1;height:42px;border:0;border-radius:21px;background:var(--of-field)}
.rok-of__acts button[data-kind="wait"]{background:#f08a00;color:#231200;font-weight:600}
.rok-of__note{font-size:12px;color:var(--of-mut);padding:0 6px}
.rok-of__note[data-error]{color:var(--of-warn)}
.rok-of__empty{position:absolute;inset:0;display:grid;place-items:center;color:var(--of-mut)}
.rok-of--small .rok-of__usage{display:none}
.rok-of--small .rok-of__waits{width:230px}
html[data-rok-office] [data-needs-model-banner]{display:none!important}
html[data-rok-office="wide"] .sand-agents-sidebar,html[data-rok-office] .sand-chat,html[data-rok-office] #sand-conversation-details{visibility:hidden}
`;

function rokOfficeInstallCss() {
  const doc = globalThis.document;
  if (!doc || doc.getElementById('rok-office-css')) return;
  const style = doc.createElement('style');
  style.id = 'rok-office-css';
  style.textContent = ROK_OFFICE_CSS;
  (doc.head ?? doc.documentElement).appendChild(style);
}

/** The conversation area: everything right of the list, following its width; all of it when folded. */
function RokUseOfficeArea(folded) {
  const read = () => {
    const list = globalThis.document?.querySelector('.sand-agents-sidebar')?.getBoundingClientRect();
    const left = !folded && list && list.width > 0 ? Math.max(0, Math.round(list.right)) : 0;
    return { left, width: globalThis.innerWidth - left };
  };
  const [area, setArea] = Z.useState(read);
  Z.useEffect(() => {
    const update = () => setArea(previous => { const next = read(); return next.left === previous.left && next.width === previous.width ? previous : next; });
    const list = globalThis.document.querySelector('.sand-agents-sidebar');
    const observer = new ResizeObserver(update);
    if (list) observer.observe(list);
    observer.observe(globalThis.document.documentElement);
    globalThis.addEventListener('resize', update);
    update();
    return () => { observer.disconnect(); globalThis.removeEventListener('resize', update); };
  }, [folded]);
  return area;
}

function RokUseOfficeTheme() {
  const [theme, setTheme] = Z.useState(rokCanvasTheme);
  Z.useEffect(() => {
    const update = () => setTheme(rokCanvasTheme()), observer = new MutationObserver(update);
    observer.observe(globalThis.document.documentElement, { attributes: true, attributeFilter: ['data-theme', 'class'] });
    return () => observer.disconnect();
  }, []);
  return theme;
}

function RokUseOfficeUsage() {
  const [usage, setUsage] = Z.useState(null);
  Z.useEffect(() => {
    const api = globalThis.window?.localBot;
    if (typeof api?.getUsage !== 'function') return undefined;
    let alive = true;
    const load = () => api.getUsage({ timeZone: Intl.DateTimeFormat().resolvedOptions().timeZone, report: { range: 'today', limit: 1 } })
      .then(report => { if (alive) setUsage(rokOfficeUsage(report)); }, () => {});
    void load();
    const timer = setInterval(() => { if (!globalThis.document.hidden) void load(); }, 60000);
    return () => { alive = false; clearInterval(timer); };
  }, []);
  return usage;
}

function RokOfficeHost() {
  const state = RokUseOffice();
  if (!state.open || !rokOfficeAvailable()) return null;
  rokOfficeInstallCss();
  return rokCanvasPortal(rokOfficeEl(RokOffice, { state }));
}

const rokOfficeEngine = () => (globalThis.__rokOfficeEngine ??= import('./rok-office-engine.js').catch(error => { globalThis.__rokOfficeEngine = null; throw error; }));

function RokOffice({ state }) {
  const store = rokOfficeStore(), area = RokUseOfficeArea(state.folded), theme = RokUseOfficeTheme(), usage = RokUseOfficeUsage();
  const [engine, setEngine] = Z.useState(null), [failed, setFailed] = Z.useState(false);
  const canvas = Z.useRef(null), layer = Z.useRef(null), running = Z.useRef(null), root = Z.useRef(null);
  const night = state.night ?? theme === 'dark';
  const windows = /Windows/.test(globalThis.navigator?.userAgent ?? '');
  const bots = Z.useMemo(() => state.agents.filter(agent => agent.isGroup !== true && !Lf(agent)), [state.agents]);

  Z.useEffect(() => {
    let alive = true;
    rokOfficeEngine().then(module => { if (alive) setEngine(module); }, () => { if (alive) setFailed(true); });
    root.current?.focus();
    return () => { alive = false; };
  }, []);
  // The folded list keeps its place under the office, so leaving brings it back as it was.
  Z.useLayoutEffect(() => {
    const html = globalThis.document.documentElement;
    html.setAttribute('data-rok-office', state.folded ? 'wide' : '');
    return () => html.removeAttribute('data-rok-office');
  }, [state.folded]);

  // Seats go by creation, so the order of the list never moves anyone.
  const layout = Z.useMemo(() => {
    if (!engine) return null;
    const ordered = [...bots].sort((a, b) => (a.createdAt ?? 0) - (b.createdAt ?? 0) || (a.id < b.id ? -1 : 1));
    const looks = new Map(ordered.map(agent => [agent.id, rokOfficeLook(agent, state.outfits[agent.id], { shape: bv(agent), color: xv(agent) })]));
    const { places, hidden } = engine.officePlaces(ordered.map(agent => ({ id: agent.id, status: rokOfficeStatus(agent), home: looks.get(agent.id).home, arriving: state.arriving.includes(agent.id) })));
    return { looks, places, hidden };
  }, [engine, bots, state.outfits, state.arriving]);

  const focused = bots.find(agent => agent.id === state.focus) ?? null;
  const room = (focused && layout?.places.get(focused.id)?.room) || state.room;
  const drawn = Z.useMemo(() => {
    if (!layout) return [];
    return bots.filter(agent => layout.places.get(agent.id)?.room === room).map(agent => {
      const look = layout.looks.get(agent.id), { spot } = layout.places.get(agent.id);
      const wear = spot.sport ? { hat: 'band', cloth: ['#4fae9f', '#ff6b57', '#5b7fd6'][rokOfficeHash(agent.id) % 3], kind: 'tank', leg: '#e8b98c' } : look.wear;
      return { ...look, ...spot, wear, sk: [agent.id, look.color, look.shape, wear.hat, wear.kind, wear.cloth].join('|') };
    });
  }, [layout, bots, room]);

  const compact = area.width < 760, panelWidth = focused && area.width >= 600 ? 362 : 0;
  const place = Z.useCallback(positions => {
    for (const element of layer.current?.querySelectorAll('[data-bot]') ?? []) {
      const at = positions[element.getAttribute('data-bot')];
      element.style.visibility = at ? 'visible' : 'hidden';
      if (at) element.style.zIndex = String(Math.max(0, Math.round(at.foot))); // the Bot in front gets the click
      if (at) element.style.transform = `translate(${Math.round(at.x)}px,${Math.round(at.top - 6)}px) translate(-50%,-100%)`;
    }
  }, []);
  const options = { scene: room, bots: drawn, night, focus: focused?.id ?? null, pad: focused ? [windows ? 52 : 0, panelWidth, 0, 0] : [windows ? 56 : 44, 0, 12, 0],
    door: room === 'office' && drawn.some(bot => bot.once), onFrame: place };
  Z.useEffect(() => {
    if (!engine || !canvas.current) return undefined;
    running.current = engine.PixelOffice.mount(canvas.current, options);
    return () => { running.current?.stop(); running.current = null; };
  }, [engine]);
  Z.useEffect(() => { running.current?.set(options); });

  // While the office is open the list picks a Bot in it; a second click on that Bot, and any
  // group, opens the chat as usual.
  Z.useEffect(() => {
    const onClick = event => {
      if (event.button !== 0 || event.metaKey || event.ctrlKey || event.shiftKey || event.altKey) return;
      const id = event.target?.closest?.('.sand-agents-sidebar button[data-agent-id]')?.dataset.agentId;
      if (!id) return;
      const current = store.getSnapshot();
      if (id === current.focus || !layout?.places.has(id)) { store.close(); return; }
      event.preventDefault(); event.stopPropagation();
      store.focus(id);
    };
    const onKey = event => {
      if (event.key !== 'Escape' || event.defaultPrevented || event.isComposing || globalThis.document.querySelector('[role="dialog"],[role="menu"],[role="alertdialog"]')) return;
      event.preventDefault();
      if (store.getSnapshot().focus) store.focus(null); else store.close();
    };
    globalThis.document.addEventListener('click', onClick, true);
    globalThis.addEventListener('keydown', onKey);
    return () => { globalThis.document.removeEventListener('click', onClick, true); globalThis.removeEventListener('keydown', onKey); };
  }, [layout]);

  const status = new Map(bots.map(agent => [agent.id, rokOfficeStatus(agent)]));
  const count = kind => [...status.values()].filter(value => value === kind).length;
  const busy = count('busy'), waiting = bots.filter(agent => status.get(agent.id) === 'wait');
  const summary = !bots.length ? rokOfficeText('还没有机器人', 'No Bots yet')
    : [busy ? rokOfficeText(`${busy} 个在忙`, `${busy} working`) : null, waiting.length ? rokOfficeText(`${waiting.length} 个等你`, `${waiting.length} waiting for you`) : null,
      count('idle') ? rokOfficeText(`${count('idle')} 个空闲`, `${count('idle')} idle`) : null].filter(Boolean).join(rokOfficeText('，', ', '));
  const foldLabel = state.folded ? rokOfficeText('展开列表', 'Show the list') : rokOfficeText('收起列表', 'Hide the list'), addLabel = rokOfficeText('添加机器人', 'Add Bot');
  const roomName = id => { const entry = ROK_OFFICE_ROOMS.find(item => item[0] === id); return rokOfficeText(entry[1], entry[2]); };
  const inRoom = id => (layout ? [...layout.places.values()].filter(item => item.room === id).length : 0);

  return rokOfficeEl('section', { ref: root, tabIndex: -1, className: `rok-of${windows ? ` rok-of--windows${night === (theme === 'dark') ? '' : ' rok-of--bar'}` : ' rok-of--mac'}${state.folded ? ' rok-of--wide' : ''}${compact ? ' rok-of--small' : ''}`, 'data-night': night,
    'aria-label': rokOfficeText('机器人办公室', 'Bot office'), style: { left: area.left, outline: 'none' } },
    rokOfficeEl('canvas', { ref: canvas, className: 'rok-of__canvas', role: 'img', 'aria-label': roomName(room) }),
    rokOfficeEl('div', { className: 'rok-of__drag' }),
    failed ? rokOfficeEl('div', { className: 'rok-of__empty', role: 'alert' }, rokOfficeText('办公室没能打开，请关闭后重试。', 'The office could not be opened. Close it and try again.')) : null,
    rokOfficeEl('div', { ref: layer, className: 'rok-of__layer' }, drawn.map(bot => {
      const agent = bots.find(item => item.id === bot.id), kind = status.get(bot.id), name = N_(agent);
      const task = kind === 'wait' ? rokOfficeNeed(agent) : kind === 'busy' ? rokOfficeText('工作中', 'Working') : '';
      return rokOfficeEl('button', { key: bot.id, type: 'button', className: 'rok-of__bot', 'data-bot': bot.id, 'data-status': kind, 'aria-label': [name, task || rokOfficeText('空闲', 'Idle')].join(rokOfficeText('，', ', ')),
        onClick: () => store.focus(bot.id) },
        rokOfficeEl('span', { className: 'rok-of__pill' }, rokOfficeEl('b', null, rokOfficeCut(name, 14)), task ? rokOfficeEl('span', null, task) : null),
        rokOfficeEl('span', { className: 'rok-of__hit', 'aria-hidden': true }));
    })),
    rokOfficeEl('div', { className: 'rok-of__lead' },
      rokOfficeEl('button', { type: 'button', className: 'rok-of__round', 'aria-expanded': !state.folded, onClick: () => store.fold(!state.folded), title: foldLabel, 'aria-label': foldLabel }, rokOfficeIcon(ROK_OFFICE_ICONS.list)),
      focused ? rokOfficeEl('button', { type: 'button', className: 'rok-of__back', onClick: () => store.focus(null) }, rokOfficeIcon(ROK_OFFICE_ICONS.back), rokOfficeText('看全景', 'Whole room'))
        : rokOfficeEl('h1', null, roomName(room))),
    focused ? null : rokOfficeEl('div', { className: 'rok-of__head' },
      rokOfficeEl('p', null, summary),
      rokOfficeEl('nav', { className: 'rok-of__rooms', 'aria-label': rokOfficeText('场所', 'Rooms') }, ROK_OFFICE_ROOMS.map(([id]) =>
        rokOfficeEl('button', { key: id, type: 'button', 'aria-pressed': id === room, onClick: () => store.show(id) }, rokOfficeEl('span', null, roomName(id)), rokOfficeEl('span', null, inRoom(id))))),
      layout?.hidden.length ? rokOfficeEl('p', null, rokOfficeText(`另有 ${layout.hidden.length} 个没有座位，可在左侧列表打开`, `${layout.hidden.length} more without a seat; open them from the list`)) : null),
    focused ? null : rokOfficeEl('div', { className: 'rok-of__tools' },
      rokOfficeEl('button', { type: 'button', className: 'rok-of__add', onClick: () => store.create(), title: addLabel, 'aria-label': addLabel }, rokOfficeIcon(ROK_OFFICE_ICONS.plus), rokOfficeEl('span', null, addLabel)),
      rokOfficeEl('button', { type: 'button', className: 'rok-of__round', onClick: () => store.setNight(!night), 'aria-label': night ? rokOfficeText('切换到白天', 'Switch to day') : rokOfficeText('切换到夜晚', 'Switch to night') },
        rokOfficeIcon(night ? ROK_OFFICE_ICONS.sun : ROK_OFFICE_ICONS.moon)),
      rokOfficeEl('button', { type: 'button', className: 'rok-of__round', onClick: () => store.close(), 'aria-label': rokOfficeText('回到聊天', 'Back to chat') }, rokOfficeIcon(ROK_OFFICE_ICONS.close))),
    !focused && usage ? rokOfficeEl('div', { className: 'rok-of__usage' },
      rokOfficeEl('span', { className: 'rok-of__num' }, rokOfficeEl('b', null, rokOfficeCount(usage.total)), rokOfficeEl('span', null, rokOfficeText('今日 Token', 'Tokens today'))),
      rokOfficeEl('span', { className: 'rok-of__num' }, rokOfficeEl('b', null, usage.requests), rokOfficeEl('span', null, rokOfficeText('今日请求', 'Requests today')))) : null,
    !focused && waiting.length ? rokOfficeEl('section', { className: 'rok-of__waits', 'aria-label': rokOfficeText('等你处理', 'Waiting for you') },
      rokOfficeEl('h2', null, rokOfficeText('等你处理', 'Waiting for you')),
      rokOfficeEl('div', null, waiting.map(agent => rokOfficeEl('button', { key: agent.id, type: 'button', onClick: () => store.focus(agent.id) },
        rokOfficeEl('i', null), rokOfficeEl('span', null, N_(agent), rokOfficeEl('small', null, [rokOfficeNeed(agent), rokOfficeAgo(agent.pendingAction?.since)].filter(Boolean).join(rokOfficeText('，', ', ')))),
        rokOfficeIcon(ROK_OFFICE_ICONS.next, { size: 16 }))))) : null,
    focused && layout ? rokOfficeEl(RokOfficePanel, { key: focused.id, agent: focused, look: layout.looks.get(focused.id), engine, status: status.get(focused.id), roomName: layout.places.has(focused.id) ? roomName(room) : '',
      usage: usage?.byAgent ? usage.byAgent.get(focused.id) ?? { total: 0, requests: 0 } : null }) : null);
}

function RokOfficePanel({ agent, look, engine, status, roomName, usage }) {
  const store = rokOfficeStore(), client = wf(), { sendPrompt } = yx();
  const face = Z.useRef(null), field = Z.useRef(null);
  const [text, setText] = Z.useState(''), [dressing, setDressing] = Z.useState(false), [note, setNote] = Z.useState(null), [pending, setPending] = Z.useState(null);
  const name = N_(agent), last = rokOfficeLastText(agent), at = rokListLastMessageAt(agent);
  Z.useEffect(() => { if (face.current) engine.PixelOffice.portrait(face.current, { ...look, sk: `face|${look.id}|${look.color}|${look.shape}|${look.wear.hat}|${look.wear.kind}` }); });
  const run = async (kind, action, done, failed) => {
    setPending(kind); setNote(null);
    try { await action(); setNote({ text: done }); return true; }
    catch (error) { console.warn('[rokbot] office:', error); setNote({ text: failed, error: true }); return false; }
    finally { setPending(null); }
  };
  const send = async () => {
    const prompt = text.trim();
    if (!prompt || pending) return;
    if (await run('send', () => sendPrompt({ agentId: agent.id, prompt }), rokOfficeText('已发送', 'Sent'), rokOfficeText('没有发出去，请重试。', 'Not sent. Try again.'))) { setText(''); field.current?.focus(); }
  };
  // As the official "stop everything" does: every running conversation of this Bot.
  const stop = () => run('stop', async () => {
    const sessions = agent.runningSessionIds ?? [];
    await Promise.all((sessions.length ? sessions : [undefined]).map(sessionId => client.roster.interruptAgentRun({ agentId: agent.id, ...(sessionId === undefined ? {} : { sessionId }) })));
  }, rokOfficeText('已要求停止', 'Asked to stop'), rokOfficeText('没能停止，请在对话里重试。', 'Could not stop it. Try again in the chat.'));
  const chips = (label, list, current, choose) => rokOfficeEl('div', { role: 'group', 'aria-label': label }, rokOfficeEl('h3', null, label),
    rokOfficeEl('div', { className: 'rok-of__chips' }, list.map(([id, zh, en]) => rokOfficeEl('button', { key: id || 'none', type: 'button', 'aria-pressed': id === current, onClick: () => choose(id) }, rokOfficeText(zh, en)))));
  const number = (value, label) => rokOfficeEl('span', { className: 'rok-of__num' }, rokOfficeEl('b', null, value), rokOfficeEl('span', null, label));
  return rokOfficeEl('section', { className: 'rok-of__panel', 'aria-label': name },
    rokOfficeEl('div', { className: 'rok-of__face', style: { background: `${look.color}33` } },
      rokOfficeEl('canvas', { ref: face, width: 44, height: 52, 'aria-hidden': true }),
      rokOfficeEl('button', { type: 'button', className: 'rok-of__dress', 'aria-pressed': dressing, onClick: () => setDressing(value => !value) }, dressing ? rokOfficeText('换好了', 'Done') : rokOfficeText('换装', 'Change outfit')),
      rokOfficeEl('button', { type: 'button', className: 'rok-of__close', 'aria-label': rokOfficeText('关闭详情', 'Close details'), onClick: () => store.focus(null) }, rokOfficeIcon(ROK_OFFICE_ICONS.close))),
    rokOfficeEl('div', { className: 'rok-of__body' },
      rokOfficeEl('div', null, rokOfficeEl('h2', null, name),
        rokOfficeEl('p', { className: 'rok-of__mut' }, [agent.title, roomName ? rokOfficeText(`现在在${roomName}`, `In the ${roomName.toLowerCase()}`) : ''].filter(Boolean).join(rokOfficeText('，', ', ')))),
      ...(dressing ? [
        chips(rokOfficeText('帽子', 'Hat'), ROK_OFFICE_HATS, look.wear.hat, hat => store.dress(agent.id, { hat })),
        chips(rokOfficeText('衣服', 'Clothes'), ROK_OFFICE_CLOTHES, look.wear.kind, cloth => store.dress(agent.id, { cloth })),
        rokOfficeEl('p', { key: 'hint', className: 'rok-of__mut' }, rokOfficeText('只保存在这台电脑上。在健身房里会换成运动服。', 'Kept on this computer only. In the gym everyone wears sportswear.')),
      ] : [
        rokOfficeEl('div', { key: 'state', className: 'rok-of__state' },
          rokOfficeEl('b', null, status === 'wait' ? rokOfficeNeed(agent) : status === 'busy' ? rokOfficeText('工作中', 'Working') : rokOfficeText('空闲', 'Idle')),
          rokOfficeEl('span', null, rokOfficeAgo(status === 'wait' ? agent.pendingAction?.since ?? at : at))),
        last ? rokOfficeEl('div', { key: 'last' }, rokOfficeEl('h3', null, rokOfficeText('最近一条消息', 'Last message')), rokOfficeEl('p', { className: 'rok-of__clamp' }, last)) : null,
        usage ? rokOfficeEl('div', { key: 'usage', style: { display: 'flex', gap: 26 } }, number(rokOfficeCount(usage.total), rokOfficeText('今日 Token', 'Tokens today')), number(usage.requests, rokOfficeText('今日请求', 'Requests today'))) : null,
      ])),
    rokOfficeEl('div', { className: 'rok-of__foot' },
      note ? rokOfficeEl('span', { className: 'rok-of__note', role: note.error ? 'alert' : 'status', 'data-error': note.error ? '' : undefined }, note.text) : null,
      rokOfficeEl('div', { className: 'rok-of__send' },
        rokOfficeEl('textarea', { ref: field, rows: 1, value: text, 'aria-label': rokOfficeText(`给${name}发消息`, `Message ${name}`), placeholder: rokOfficeText('发消息', 'Message'), onChange: event => setText(event.target.value),
          onKeyDown: event => { if (event.key === 'Enter' && !event.shiftKey && !event.nativeEvent.isComposing) { event.preventDefault(); void send(); } } }),
        rokOfficeEl('button', { type: 'button', 'aria-label': rokOfficeText('发送', 'Send'), disabled: !text.trim() || pending !== null, onClick: () => void send() }, rokOfficeIcon(ROK_OFFICE_ICONS.send, { width: 2 }))),
      rokOfficeEl('div', { className: 'rok-of__acts' },
        rokOfficeEl('button', { type: 'button', 'data-kind': status, onClick: () => store.openChat(agent.id) }, status === 'wait' ? rokOfficeText('去处理', 'Open and respond') : rokOfficeText('打开对话', 'Open chat')),
        status === 'busy' ? rokOfficeEl('button', { type: 'button', disabled: pending !== null, onClick: () => void stop() }, rokOfficeText('停止任务', 'Stop')) : null)));
}
