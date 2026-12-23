// The Bot office, appended to the original 1.7.0 app module (macOS and Windows clients): a button
// after "+" in the list header opens a pixel office over the conversation area. Rooms follow what
// the client already knows about every Bot: working Bots sit at a desk, Bots waiting for the user
// stand at the user's desk, idle Bots are in the library, the gym or on the roof. Selecting a Bot
// shows a message field that uses the official send call; the answer appears over the Bot's head.
// The conversation, open cards and the Bot's tasks open in a drawer at the right.
// The roster, the open cards and today's usage are read as the list and Settings read them.
// The drawing code comes from the Host when the user turned the feature on (client-features.js) and
// runs in a sandboxed frame under this page (rokOfficeRemote); a Host without it, or a frame that
// does not answer, leaves the packaged chunk (office-engine.js) to draw. Outfits and the Bots
// already seen are kept in this client's localStorage.
const ROK_OFFICE_STORAGE_KEY = 'rokbot.office.v1';
// Long enough to walk from the lift to any seat, and to see that a task is done.
const ROK_OFFICE_ARRIVAL_MS = 15000, ROK_OFFICE_CHEER_MS = 8000;
// A Bot that has not started on a message by then is no longer shown as answering.
const ROK_OFFICE_START_MS = 8000;
// How long a Bot's word on where it went stays, with and without an answer in it.
const ROK_OFFICE_BYE_MS = 12000, ROK_OFFICE_BYE_ANSWER_MS = 30000;
// Entries of the conversation in the drawer; the full chat has the rest.
const ROK_OFFICE_TALK_LENGTH = 30;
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

// How the drawer, the cards in it and the words over the heads look (`data-skin` of .rok-of): 'rpg'
// is the window of an old handheld game, 'classic' the plain look the office had first. 'sticker'
// is kept when saved by a later client but drawn as 'classic' until it exists here.
const ROK_OFFICE_SKINS = [['rpg', '游戏窗口', 'Game window'], ['classic', '简洁', 'Simple']];
const ROK_OFFICE_SKIN_DRAWN = { rpg: 'rpg', classic: 'classic', sticker: 'classic' };
/** The skin drawn for a saved choice; nothing saved (or something unknown) is the game window. */
const rokOfficeSkin = saved => (Object.hasOwn(ROK_OFFICE_SKIN_DRAWN, saved ?? '') ? ROK_OFFICE_SKIN_DRAWN[saved] : 'rpg');
// Where the dialog of a picked Bot stands (`data-side` of .rok-of); the scene keeps the other side.
const ROK_OFFICE_SIDES = [['left', '左侧', 'Left'], ['right', '右侧', 'Right']];
// px: around the dialog, its least width, and what the scene needs beside it and for one Bot.
const ROK_OFFICE_DIALOG_GAP = 14, ROK_OFFICE_DIALOG_MIN = 300, ROK_OFFICE_SCENE_BESIDE = 352, ROK_OFFICE_SCENE_STRIP = 168;
/** The side of the dialog: the right one, as it always was, until the left is picked. */
const rokOfficeSide = saved => (saved === 'left' ? 'left' : 'right');

/**
 * How wide the dialog of `wide` px is in an office of `width` px, and how much of the scene it takes
 * on its side (`inset`, 0 when there is no dialog). With room for both, the message field stands
 * `beside` it too. In a narrower office the scene still gives way, and the dialog as well, until
 * the picked Bot has a strip to stand in; only where not even that fits does the dialog cover the scene.
 */
function rokOfficeDock(width, wide) {
  if (!(width > 0)) return { width: wide, inset: 0, beside: false };
  if (width >= wide + ROK_OFFICE_SCENE_BESIDE) return { width: wide, inset: wide + ROK_OFFICE_DIALOG_GAP, beside: true };
  const room = width - ROK_OFFICE_DIALOG_GAP * 2, fit = Math.min(wide, room - ROK_OFFICE_SCENE_STRIP);
  if (fit >= ROK_OFFICE_DIALOG_MIN) return { width: fit, inset: fit + ROK_OFFICE_DIALOG_GAP, beside: false };
  return { width: Math.max(0, Math.min(wide, room)), inset: 0, beside: false };
}

/** The centre of what a Bot at `x` says, `half` wide to each side: in the window, and clear of the dialog when the Bot is. */
function rokOfficeSayAt(x, half, width, from, to) {
  const clear = x >= from && x <= to && to - from >= half * 2, low = clear ? from : 0, high = clear ? to : width;
  return Math.round(Math.min(Math.max(x, low + half), high - half));
}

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

/** Its work waits for a free place on the Host (host/runtime/run-limit.mjs). */
const rokOfficeQueued = agent => agent?.activeProgress?.phase === 'queued' && rokOfficeStatus(agent) === 'idle';

/** What the Bot is at, in its own task list's words; '' when the Host says nothing specific. */
function rokOfficeDoing(agent) {
  const progress = agent?.activeProgress, text = String(progress?.summary ?? '').replace(/\s+/g, ' ').trim();
  if (rokOfficeQueued(agent)) return text || rokOfficeText('排队中', 'In line');
  return progress?.phase === 'blocked' || /^正在处理中/.test(text) ? '' : text;
}

/** Bots that left the room on view: [{ id, to }], at most four at a time. */
function rokOfficeMoves(before, after, room) {
  if (!before || !after) return [];
  return [...after].filter(([id, place]) => before.has(id) && before.get(id).room !== place.room && before.get(id).room === room).slice(0, 4).map(([id, place]) => ({ id, to: place.room }));
}

/**
 * The end of a conversation for the drawer. A card the user has to answer comes with what led to
 * it: everything since the user's last message before the card, within a dozen entries.
 */
function rokOfficeRecent(entries, asked, limit = ROK_OFFICE_TALK_LENGTH) {
  const isUser = entry => entry.kind === 'user-attachment' || (entry.kind === 'message' && entry.role === 'user');
  const shown = entries.filter(entry => entry.kind !== 'tool-call'), at = shown.findIndex(entry => entry.id === asked);
  let start = Math.max(0, shown.length - limit);
  if (at >= 0 && at - 12 < start) {
    let from = at;
    while (from > 0 && at - from < 12 && !isUser(shown[from])) from -= 1;
    start = Math.min(start, from);
  }
  const last = shown.findLastIndex(isUser);
  // An older question the user has written past can no longer be answered.
  return { start, rows: shown.slice(start).map((entry, index) => ({ entry, isStale: entry.id !== asked && entry.message?.type === 'widget' && start + index < last })) };
}

/** Who wrote a plain message of the conversation ('user' | 'bot'); null for cards and the rest. */
function rokOfficeFrom(entry) {
  if (entry?.kind !== 'message' || (entry.message?.type ?? 'text') !== 'text') return null;
  return entry.role === 'user' ? 'user' : 'bot';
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
/** What shows over a Bot's head after the user wrote to it: its answer, '' while it is at it, or null. */
function rokOfficeReply(agent, talk, now = Date.now()) {
  if (!talk) return null;
  if (agent.lastMessageId && agent.lastMessageId !== talk.last) {
    return String(agent.lastMessagePreview ?? '').replace(/\s+/g, ' ').trim() || rokOfficeText('发来一条消息', 'Sent you a message');
  }
  return rokOfficeStatus(agent) === 'busy' || rokOfficeQueued(agent) || now - talk.at < ROK_OFFICE_START_MS ? '' : null;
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

/** { total, requests } of a usage report, or null. */
function rokOfficeUsage(report) {
  if (!report || report.ok === false || !report.totals) return null;
  return { total: report.totals.total ?? 0, requests: report.totals.requests ?? 0 };
}

// --- What a member can do (docs/client-ux-v2.md section 15) ----------------------------------------
// The same rules as the profile page (mac/clients/desktop/apprentice-ux.cjs dutiesOf and
// learningState, unit-tested to agree); copied because the office runs in the app, not the preload.
const ROK_OFFICE_DUTY_MARKER = /^\s*(?:[-*•·・●○▪◦]|\d{1,2}\s*[.、)）]|[（(]\d{1,2}[)）]|[①-⑳]|[一二三四五六七八九十]{1,2}\s*[、.])\s*/;
const ROK_OFFICE_DUTY_HEADING = /^(?:主要职责|工作职责|岗位职责|职责|我会做的事|duties|responsibilities)\s*[：:]\s*/i;

/** "What I can do": the duties (the member's description, one per line) as at most eight plain lines. */
function rokOfficeDuties(description) {
  const source = String(description ?? '').replace(/\r/g, '').trim();
  if (!source) return [];
  let lines = source.split('\n').map(item => item.replace(ROK_OFFICE_DUTY_MARKER, '').trim()).filter(Boolean);
  lines = lines.filter((item, index) => !(index < lines.length - 1 && item.length <= 20 && /[：:]$/.test(item)));
  if (lines.length === 1) lines = lines[0].replace(ROK_OFFICE_DUTY_HEADING, '').split(/(?<=[。；;！!？?])\s*/);
  const out = [];
  for (const raw of lines) {
    let item = raw.replace(ROK_OFFICE_DUTY_HEADING, '').replace(ROK_OFFICE_DUTY_MARKER, '').replace(/[。；;，,、！!\s]+$/, '').trim();
    if (!item) continue;
    if ([...item].length > 80) item = `${[...item].slice(0, 79).join('')}…`;
    if (!out.includes(item)) out.push(item);
    if (out.length === 8) break;
  }
  return out;
}

/** Learning: no position and no duties written down yet, and taken on less than a day ago. */
function rokOfficeLearning(agent, now = Date.now()) {
  if (!agent || agent.isGroup === true || String(agent.title ?? '').trim() !== '' || String(agent.description ?? '').trim() !== '') return false;
  const created = typeof agent.createdAt === 'string' && !/^\d+$/.test(agent.createdAt) ? Date.parse(agent.createdAt) : Number(agent.createdAt);
  return created > 0 && now - created < 24 * 60 * 60_000;
}

// --- The scene from the Host ----------------------------------------------------------------------
// Messages with the sandboxed frame (host/server/client-features/office/frame.js). What comes back
// is checked and cut to size here: the frame decides where Bots stand and which rooms there are,
// while names, buttons and everything clickable stay on this page.

const ROK_OFFICE_ID = /^[a-z][a-z0-9-]{0,30}$/;
const ROK_OFFICE_POSE = /^[a-z]{1,16}$/;
const rokOfficeNumber = (value, limit = 10000) => Number.isFinite(value) && Math.abs(value) <= limit ? value : null;

/** [id, zh, en] rows of the rooms or styles on offer. */
function rokOfficeChoices(value) {
  const seen = new Set();
  return (Array.isArray(value) ? value : []).slice(0, 12).filter(row => Array.isArray(row) && typeof row[0] === 'string' && ROK_OFFICE_ID.test(row[0]) && !seen.has(row[0]) && seen.add(row[0]))
    .map(([id, zh, en]) => [id, rokOfficeCut(String(zh ?? id), 12), rokOfficeCut(String(en ?? zh ?? id), 24)]);
}

/** The rooms a style has: { style: [room] } for those that do not have all of them, such as an office that is one floor. */
function rokOfficeOnly(value, rooms, styles) {
  const only = {};
  for (const [style] of styles) {
    const ids = value && typeof value === 'object' && Object.hasOwn(value, style) && Array.isArray(value[style]) ? rooms.filter(room => value[style].includes(room[0])).map(room => room[0]) : [];
    if (ids.length) only[style] = ids;
  }
  return only;
}

function rokOfficeSpot(value) {
  const x = rokOfficeNumber(value?.x, 200), y = rokOfficeNumber(value?.y, 200);
  if (x === null || y === null) return null;
  const spot = { x, y };
  for (const key of ['z', 'dir']) if (rokOfficeNumber(value[key], 200) !== null) spot[key] = value[key];
  for (const key of ['once', 'sport']) if (value[key]) spot[key] = 1;
  if (typeof value.pose === 'string' && ROK_OFFICE_POSE.test(value.pose)) spot.pose = value.pose;
  if (Array.isArray(value.path) && value.path.length && value.path.length <= 40 && value.path.every(point => Array.isArray(point) && point.length === 2 && point.every(part => rokOfficeNumber(part, 200) !== null))) spot.path = value.path.map(point => [...point]);
  return spot;
}

/** The frame's answer to 'places', limited to the Bots and rooms that exist; everyone else is hidden. */
function rokOfficeSeats(message, ids, rooms) {
  const places = new Map(), tags = new Map(), known = new Set(ids);
  for (const row of Array.isArray(message.places) ? message.places.slice(0, 2000) : []) {
    const [id, room, spot] = Array.isArray(row) ? row : [], checked = rokOfficeSpot(spot);
    if (known.has(id) && checked && rooms.some(item => item[0] === room)) places.set(id, { room, spot: checked });
  }
  for (const id of ids) if (typeof message.tags?.[id] === 'string' && message.tags[id].trim()) tags.set(id, rokOfficeCut(message.tags[id].trim(), 16));
  return { places, tags, hidden: ids.filter(id => !places.has(id)), hide: ['waits', 'usage'].filter(part => Array.isArray(message.hide) && message.hide.includes(part)) };
}

function rokOfficePositions(value) {
  const positions = {};
  for (const [id, at] of Object.entries(value && typeof value === 'object' ? value : {}).slice(0, 500)) {
    if (['x', 'top', 'foot'].every(key => rokOfficeNumber(at?.[key], 100000) !== null)) positions[id] = { x: at.x, top: at.top, foot: at.foot };
  }
  return positions;
}

/**
 * Talks to the frame: ready once it lists its rooms, then one answer per `seat`. `onFail` is called
 * once when the frame reports an error, stays silent, or never draws while the window is visible.
 */
function rokOfficeRemote(frame, { onReady, onSeats, onFrame, onFail, onFace = () => {}, wait = 8000, target = globalThis }) {
  const timers = new Map();
  let over = false, rooms = [], asked = null, seq = 0, drew = false;
  const stop = () => { over = true; for (const timer of timers.values()) clearTimeout(timer); timers.clear(); target.removeEventListener('message', receive); frame.removeEventListener('load', loaded); };
  const fail = reason => { if (over) return; stop(); console.warn('[rokbot] office scene:', reason); onFail(); };
  const settle = name => { clearTimeout(timers.get(name)); timers.delete(name); };
  const expect = (name, time = wait) => {
    if (timers.has(name)) return;
    // A hidden window draws nothing; the wait starts over instead of giving up.
    const check = () => { if (target.document?.hidden) timers.set(name, setTimeout(check, wait)); else fail(`no ${name}`); };
    timers.set(name, setTimeout(check, time));
  };
  const post = message => { if (!over) frame.contentWindow?.postMessage({ rokbotScene: 1, ...message }, '*'); };
  function receive(event) {
    const message = event.data;
    if (over || event.source !== frame.contentWindow || message?.rokbotScene !== 1) return;
    if (message.type === 'error') { fail(String(message.message ?? 'error').slice(0, 300)); return; }
    if (message.type === 'ready' && !rooms.length) {
      rooms = rokOfficeChoices(message.rooms);
      if (!rooms.length) { fail('no rooms'); return; }
      const styles = rokOfficeChoices(message.styles);
      settle('ready'); onReady({ rooms, styles, gathers: message.gathers === true, only: rokOfficeOnly(message.only, rooms, styles),
        // Styles whose people are dressed in the closet (office-closet.js), not with the hats and clothes of this page.
        dressed: styles.map(item => item[0]).filter(id => Array.isArray(message.dressed) && message.dressed.includes(id)) });
    }
    if (message.type === 'places' && asked && message.seq === asked.seq) {
      const { key, ids, style } = asked;
      asked = null; settle('places'); onSeats({ key, style, ...rokOfficeSeats(message, ids, rooms) });
    }
    if (message.type === 'face') { const face = rokOfficeFaceOf(message); if (face) onFace(String(message.id), face); }
    if (message.type === 'frame') { drew = true; settle('frame'); onFrame(rokOfficePositions(message.positions)); }
  }
  // The scene speaks before its page has finished loading; an empty or failed page never will.
  function loaded() { if (!rooms.length) { settle('ready'); expect('ready', 1000); } }
  target.addEventListener('message', receive);
  frame.addEventListener('load', loaded);
  expect('ready');
  return { stop,
    seat(key, request) { asked = { key, seq: seq += 1, style: request.style ?? null, ids: request.bots.map(bot => bot.id) }; settle('places'); expect('places'); post({ type: 'places', seq, ...request }); },
    worn(worn) { post({ type: 'worn', worn }); },
    draw(options) { if (!drew) expect('frame'); post({ type: 'draw', options }); } };
}

/** The pixels of a portrait, or null when they are not what they say. */
function rokOfficeFaceOf({ width, height, data }) {
  const fits = [width, height].every(size => Number.isInteger(size) && size >= 16 && size <= 512);
  return fits && Object.prototype.toString.call(data) === '[object Uint8ClampedArray]' && data.length === width * height * 4 ? { width, height, data } : null;
}

/** A Bot's portrait: the picture of the rendered office where there is one, else drawn by the engine. */
function rokOfficePaintFace(canvas, face, engine, look) {
  if (!canvas) return;
  if (!face) { canvas.removeAttribute('data-photo'); if (engine) engine.PixelOffice.portrait(canvas, look); return; }
  canvas.setAttribute('data-photo', '');
  canvas.width = face.width; canvas.height = face.height;
  canvas.getContext('2d').putImageData(new ImageData(new Uint8ClampedArray(face.data), face.width, face.height), 0, 0);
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
  return { outfits, seen: Array.isArray(value?.seen) ? value.seen.filter(id => typeof id === 'string') : null,
    style: typeof value?.style === 'string' && ROK_OFFICE_ID.test(value.style) ? value.style : null,
    skin: typeof value?.skin === 'string' && Object.hasOwn(ROK_OFFICE_SKIN_DRAWN, value.skin) ? value.skin : null,
    side: ROK_OFFICE_SIDES.some(item => item[0] === value?.side) ? value.side : null };
}

/** One office per window: whether it is open, the room and Bot shown, the roster and saved choices. */
function rokCreateOfficeStore(storage) {
  const listeners = new Set(), saved = rokOfficeParse(storage?.getItem?.(ROK_OFFICE_STORAGE_KEY));
  let state = { open: false, room: 'office', focus: null, night: null, folded: true, style: saved.style, skin: saved.skin, side: saved.side, agents: [], outfits: saved.outfits, arriving: [], finished: [], creating: false, talks: {}, drawer: false, gathered: false, closet: null, dressed: 0 };
  let seen = saved.seen, select = null, working = new Set(), opened = false;
  const set = patch => { state = { ...state, ...patch }; for (const listener of [...listeners]) listener(); };
  const save = () => { try { storage?.setItem?.(ROK_OFFICE_STORAGE_KEY, JSON.stringify({ outfits: state.outfits, seen, ...(state.style ? { style: state.style } : {}), ...(state.skin ? { skin: state.skin } : {}), ...(state.side ? { side: state.side } : {}) })); } catch {} };
  // Bots added since the office was last open walk in through the lift; the first visit has none.
  const greet = () => {
    const ids = state.agents.filter(agent => agent.isGroup !== true).map(agent => agent.id);
    if (!ids.length) return;
    const fresh = seen === null ? [] : ids.filter(id => !seen.includes(id));
    if (seen !== null && !fresh.length) return;
    seen = [...new Set([...(seen ?? []), ...ids])];
    save();
    // After a long absence only the newest walk in; a crowd would queue at the lift.
    const newest = state.agents.filter(agent => fresh.includes(agent.id)).sort((a, b) => (b.createdAt ?? 0) - (a.createdAt ?? 0)).slice(0, 4);
    if (newest.length) passing('arriving', newest.map(agent => agent.id), ROK_OFFICE_ARRIVAL_MS);
  };
  // 'arriving' and 'finished' last a moment; then the Bot is like everyone else.
  const passing = (key, ids, time) => {
    set({ [key]: [...new Set([...state[key], ...ids])] });
    setTimeout(() => { if (ids.some(id => state[key].includes(id))) set({ [key]: state[key].filter(id => !ids.includes(id)) }); }, time);
  };
  const notice = () => {
    const now = new Set(state.agents.filter(agent => agent.isGroup !== true && rokOfficeStatus(agent) === 'busy').map(agent => agent.id));
    const done = state.agents.filter(agent => working.has(agent.id) && rokOfficeStatus(agent) === 'idle' && !state.arriving.includes(agent.id)).map(agent => agent.id);
    working = now;
    if (state.open && done.length) passing('finished', done, ROK_OFFICE_CHEER_MS);
  };
  const store = {
    getSnapshot: () => state,
    subscribe(listener) { listeners.add(listener); return () => listeners.delete(listener); },
    feed(agents, selectAgent) {
      select = selectAgent;
      const focus = agents.some(agent => agent.id === state.focus) ? state.focus : null;
      if (agents !== state.agents || focus !== state.focus) set({ agents, focus });
      if (state.open) greet();
      notice();
    },
    open() { if (!state.open) { set({ open: true, room: 'office', focus: null, folded: true, arriving: [], finished: [], creating: false }); greet(); } },
    close() { if (state.open) set({ open: false, focus: null, arriving: [], finished: [], creating: false, talks: {}, drawer: false, closet: null }); },
    toggle() { if (state.open) store.close(); else store.open(); },
    show(room) { set({ room, focus: null }); },
    // Picking the next Bot puts away what others answered; going back stays in the room on view.
    focus(id, room = state.room) {
      if (!id) { set({ focus: null, room, drawer: false }); return; }
      const open = Object.entries(state.talks).filter(([key, talk]) => key === id || !rokOfficeReply(state.agents.find(agent => agent.id === key) ?? {}, talk));
      set({ focus: id, folded: true, talks: Object.fromEntries(open) });
    },
    // At the right: 'talk' (the conversation with its open card), 'tasks', 'look' (outfit and more)
    // or false. It stays open from one Bot to the next.
    setDrawer(drawer) { set({ drawer }); },
    visit(id, drawer) { store.focus(id); set({ drawer }); },
    // Everyone without work comes to the office, until the user lets them go again.
    gather(gathered) { set({ gathered, ...(gathered ? { room: 'office', focus: null, drawer: false } : {}) }); },
    setNight(night) { set({ night }); },
    // The office starts with the list folded; unfolded, it folds again once a Bot is picked.
    fold(folded) { set({ folded }); },
    setStyle(style) { set({ style }); save(); },
    setSkin(skin) { if (Object.hasOwn(ROK_OFFICE_SKIN_DRAWN, skin)) { set({ skin }); save(); } },
    setSide(side) { if (ROK_OFFICE_SIDES.some(item => item[0] === side)) { set({ side }); save(); } },
    // The dialog of office-create.js. Opened from the list, cancelling goes back to the chat.
    create() { opened = !state.open; store.open(); set({ creating: true, focus: null }); },
    cancelCreate() { if (opened) store.close(); else set({ creating: false }); },
    created(id, outfit) { store.dress(id, outfit); set({ creating: false, room: 'office', focus: null }); },
    dress(id, outfit) { set({ outfits: { ...state.outfits, [id]: { ...state.outfits[id], ...outfit } } }); save(); },
    // The closet of the rendered office for one Bot, or null; `dressed` counts what was saved.
    wardrobe(id) { set({ closet: id }); },
    dressed() { set({ closet: null, dressed: state.dressed + 1 }); },
    openChat(id) { store.close(); select?.(id); },
    // Text typed for a Bot stays while the user looks elsewhere in the office.
    drafts: new Map(),
    // After a message the Bot's next one shows over its head; `last` is the one it had sent before.
    sent(id) {
      const talk = { last: state.agents.find(agent => agent.id === id)?.lastMessageId ?? null, at: Date.now() };
      set({ talks: { ...state.talks, [id]: talk } });
      setTimeout(() => { if (state.talks[id] === talk) set({}); }, ROK_OFFICE_START_MS + 50);
    },
    hush(id) { const { [id]: _, ...talks } = state.talks; set({ talks }); },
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
  style: 'M12 3a9 9 0 1 0 0 18c1.4 0 2-.9 2-1.8 0-1.3-1-1.6-1-2.7 0-.9.7-1.5 1.7-1.5H17a4 4 0 0 0 4-4c0-4.5-4-8-9-8zM7.5 12h.01M10 8h.01M14.5 8h.01',
  list: 'M5 4h14a2 2 0 0 1 2 2v12a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2V6a2 2 0 0 1 2-2zM9 4v16', plus: 'M12 5v14M5 12h14',
  close: 'M6 6l12 12M18 6L6 18', back: 'M15 6l-6 6 6 6', next: 'M9 6l6 6-6 6', send: 'M12 19V5M6 11l6-6 6 6',
  more: 'M5 12h.01M12 12h.01M19 12h.01', gather: 'M3 11l9-7 9 7M6 9.5V20h12V9.5M10 20v-6h4v6', leave: 'M14 4h5v16h-5M4 12h10M10 8l4 4-4 4',
};

const ROK_OFFICE_ICON_CLASS = 'sand-kit-icon sand-3nfvp2 sand-6s0dn4 sand-l56j7k sand-2lah0s sand-1heor9g sand-w4jnvo sand-1qx5ct2';

// The header button, after "+" (the group button of group-create.cjs sits between them).
function RokOfficeButton() {
  const state = RokUseOffice();
  RokUseFeatures();
  if (!rokOfficeAvailable() || !rokFeatureStore().shows('office')) return null;
  const label = state.open ? rokOfficeText('回到聊天', 'Back to chat') : rokOfficeText('办公室', 'Office');
  return Q.jsx(Ym, { content: label, children: Q.jsx(Wf, { 'aria-label': rokOfficeText('办公室', 'Office'), 'aria-pressed': state.open, isSelected: state.open,
    className: 'rokbot-office-toggle', onClick: () => rokOfficeStore().toggle(), style: B5.newButton,
    glyph: Q.jsx('span', { 'aria-hidden': true, className: ROK_OFFICE_ICON_CLASS, 'data-size': 'lg', children: rokOfficeIcon(ROK_OFFICE_ICONS.bot, { size: 16, width: 2 }) }) }) });
}

// The game window skin (data-skin="rpg"): every rule is under .rok-of[data-skin="rpg"], so the classic
// look above stays as it was. Windows are drawn with shadows only: an outer line, a light rim and an
// inner line, no drop shadow, no round corners. One small stepped triangle in gold marks what is
// chosen. Day takes the green walls of the scene, night its sky and lamps; both follow data-night.
// The official cards keep their structure: their colors come from the app's variables, set here, and
// where those are fixed (corners, frames) a few !important rules square them; a renamed class just
// leaves the card as it is drawn elsewhere.
const ROK_OFFICE_RPG_CSS = `
.rok-of[data-skin="rpg"]{--rp-paper:#e9f1e1;--rp-paper2:#d3e4d2;--rp-ink:#18322f;--rp-mut:#48655f;--rp-line:#18322f;--rp-rim:#f9fcef;--rp-inner:#62a394;--rp-pri:#18322f;--rp-on:#f6faea;--rp-prim:#62a394;--rp-pcur:#f2c75c;--rp-tcur:#f2c75c;--rp-cur:#d98a1f;--rp-ok:#2c8a57;--rp-warn:#b9650f;--rp-me:#cfe3f0;--rp-amber:#ffd98a;--rp-amberink:#4a2c00;--rp-amberrim:#fff1c2;--rp-press:rgba(0,0,0,.28);
--rp-edge:0 -2px 0 0 var(--rp-line),0 2px 0 0 var(--rp-line),-2px 0 0 0 var(--rp-line),2px 0 0 0 var(--rp-line);--rp-win:inset 0 0 0 2px var(--rp-rim),inset 0 0 0 4px var(--rp-inner),var(--rp-edge);--rp-btn:inset 0 0 0 2px var(--rp-rim),var(--rp-edge);
--rp-tri-r:polygon(0 0,33.4% 0,33.4% 20%,66.7% 20%,66.7% 40%,100% 40%,100% 60%,66.7% 60%,66.7% 80%,33.4% 80%,33.4% 100%,0 100%);--rp-tri-d:polygon(0 0,100% 0,100% 33.4%,80% 33.4%,80% 66.7%,60% 66.7%,60% 100%,40% 100%,40% 66.7%,20% 66.7%,20% 33.4%,0 33.4%)}
.rok-of[data-skin="rpg"][data-night="true"]{--rp-paper:#1b2748;--rp-paper2:#263560;--rp-ink:#f1f4de;--rp-mut:#aab6d4;--rp-line:#0a0f20;--rp-rim:#f1f4de;--rp-inner:#5b6ca6;--rp-pri:#f2c75c;--rp-on:#1b2748;--rp-prim:#fff1c2;--rp-pcur:#1b2748;--rp-tcur:#a8740f;--rp-cur:#f2c75c;--rp-ok:#59d68c;--rp-warn:#ffb357;--rp-me:#31406b;--rp-amber:#b8862c;--rp-amberink:#1c1200;--rp-amberrim:#d6ae5c;--rp-press:rgba(0,0,0,.45)}
.rok-of[data-skin="rpg"] .rok-of__drawer{padding:4px;border:0;border-radius:0;background:var(--rp-paper);color:var(--rp-ink);box-shadow:var(--rp-win)}
.rok-of[data-skin="rpg"] .rok-of__title button,.rok-of[data-skin="rpg"] .rok-of__tabs button,.rok-of[data-skin="rpg"] .rok-of__drawer .rok-of__chips button{position:relative}
.rok-of[data-skin="rpg"] .rok-of__title{gap:10px;padding:10px 10px 10px 12px}
.rok-of[data-skin="rpg"] .rok-of__pf{flex:none;display:flex;justify-content:center;width:48px;height:48px;overflow:hidden;background:var(--rp-paper2);box-shadow:0 0 0 2px var(--rp-line)}
.rok-of[data-skin="rpg"] .rok-of__pf canvas{flex:none;width:44px;height:52px;image-rendering:pixelated}
.rok-of[data-skin="rpg"] .rok-of__pf canvas[data-photo]{width:48px;height:48px;image-rendering:auto}
.rok-of[data-skin="rpg"] .rok-of__title h2{font-size:16px;line-height:22px;font-weight:700}
.rok-of[data-skin="rpg"] .rok-of__title small{display:flex;align-items:center;gap:6px;font-size:12px;line-height:18px;color:var(--rp-mut)}
.rok-of[data-skin="rpg"] .rok-of__dot{flex:none;width:8px;height:8px;background:var(--rp-ok)}
.rok-of[data-skin="rpg"] .rok-of__dot[data-kind="wait"]{background:var(--rp-warn)}
.rok-of[data-skin="rpg"] .rok-of__dot[data-kind="idle"]{background:var(--rp-mut)}
.rok-of[data-skin="rpg"] .rok-of__title button,.rok-of[data-skin="rpg"] .rok-of__face button{height:30px;min-width:30px;margin:2px;padding:0 10px;border-radius:0;background:var(--rp-paper);color:var(--rp-ink);font-size:12px;font-weight:700;box-shadow:var(--rp-btn)}
.rok-of[data-skin="rpg"] .rok-of__title button:not(.rok-of__full){padding:0}
.rok-of[data-skin="rpg"] .rok-of__title button::after,.rok-of[data-skin="rpg"] .rok-of__face button::after{content:"";position:absolute;inset:-7px -4px}
.rok-of[data-skin="rpg"] .rok-of__face button{width:30px;padding:0}
.rok-of[data-skin="rpg"] .rok-of__tabs{gap:0;margin:0;padding:0;border-radius:0;background:var(--rp-paper2);border-top:2px solid var(--rp-inner);border-bottom:2px solid var(--rp-inner)}
.rok-of[data-skin="rpg"] .rok-of__tabs button{display:flex;align-items:center;justify-content:center;gap:7px;height:34px;border-radius:0;color:var(--rp-mut)}
.rok-of[data-skin="rpg"] .rok-of__tabs button::after{content:"";position:absolute;inset:-5px 0}
.rok-of[data-skin="rpg"] .rok-of__tabs button[aria-selected="true"]{background:var(--rp-ink);color:var(--rp-paper);font-weight:700;box-shadow:none}
.rok-of[data-skin="rpg"] .rok-of__tabs button[aria-selected="true"]::before{content:"";flex:none;width:6px;height:10px;background:var(--rp-tcur);clip-path:var(--rp-tri-r)}
.rok-of[data-skin="rpg"] .rok-of__card{padding:16px 14px 14px;color:var(--rp-ink);--sand-transcript-bubble-agent-fill:var(--rp-paper);--sand-transcript-bubble-user-fill:var(--rp-me);--sand-transcript-bubble-user-text:var(--rp-ink);--sand-transcript-prose-bubble-radius:0px;--sand-text-primary:var(--rp-ink);--sand-text-secondary:var(--rp-mut);--sand-specular-secondary:transparent;--sand-specular-tertiary:transparent;--sand-specular-quaternary:transparent;--sand-shadow-card:transparent;--sand-shadow-secondary:transparent}
.rok-of[data-skin="rpg"] .rok-of__card p.rok-of__hint{color:var(--rp-mut)}
.rok-of[data-skin="rpg"] .rok-of__row{padding:6px 2px}
.rok-of[data-skin="rpg"] .rok-of__row[data-from]{position:relative;padding-top:16px}
.rok-of[data-skin="rpg"] .rok-of__np{position:absolute;left:10px;top:5px;z-index:1;max-width:60%;height:18px;padding:0 7px;overflow:hidden;background:var(--rp-ink);color:var(--rp-paper);font-size:11px;line-height:18px;font-weight:700;white-space:nowrap;text-overflow:ellipsis;pointer-events:none}
.rok-of[data-skin="rpg"] .rok-of__row[data-from="user"] .rok-of__np{left:auto;right:10px}
.rok-of[data-skin="rpg"] .rok-of__row .sand-message[data-role]{border-radius:0!important;background-image:none!important;box-shadow:var(--rp-edge)!important}
.rok-of[data-skin="rpg"] .rok-of__row[data-from] .sand-message[data-role]{padding-top:12px!important}
.rok-of[data-skin="rpg"] .rok-of__row[data-asked]{margin-top:8px;padding:10px 2px 4px;border-top:2px solid var(--rp-cur)}
.rok-of[data-skin="rpg"] .rok-of__row[data-asked]>strong{color:var(--rp-warn)}
.rok-of[data-skin="rpg"] .rok-of__card .sand-message-card{padding:6px;border-radius:0!important;background:var(--rp-paper)!important;box-shadow:var(--rp-win)!important}
.rok-of[data-skin="rpg"] .rok-of__card .sand-message-card>*{border-radius:0!important;background-color:transparent!important;background-image:none!important;box-shadow:none!important}
.rok-of[data-skin="rpg"] .rok-of__card .sand-message-card button:not([aria-label]){border-radius:0!important;box-shadow:var(--rp-edge)!important}
.rok-of[data-skin="rpg"] .rok-of__tasks{gap:16px;padding:16px 14px 14px;color:var(--rp-ink)}
.rok-of[data-skin="rpg"] .rok-of__tasks h3{font-weight:700}
.rok-of[data-skin="rpg"] .rok-of__tasks ul{gap:2px;margin:0 -6px}
.rok-of[data-skin="rpg"] .rok-of__tasks li{position:relative;padding:3px 6px 3px 26px;color:var(--rp-mut)}
.rok-of[data-skin="rpg"] .rok-of__tasks li[data-state="done"]{color:var(--rp-ink)}
.rok-of[data-skin="rpg"] .rok-of__tasks li[data-state="in_progress"],.rok-of[data-skin="rpg"] .rok-of__tasks li[data-state="for_review"]{color:var(--rp-ink);font-weight:700;background:var(--rp-paper2)}
.rok-of[data-skin="rpg"] .rok-of__tasks li p,.rok-of[data-skin="rpg"] .rok-of__tasks li small{font-weight:400;color:var(--rp-mut)}
.rok-of[data-skin="rpg"] .rok-of__tasks [data-warn]{color:var(--rp-warn)}
.rok-of[data-skin="rpg"] .rok-of__mk{position:absolute;left:6px;top:7px;display:grid;place-items:center;width:12px;height:12px}
.rok-of[data-skin="rpg"] .rok-of__mk::before{content:"";width:4px;height:4px;background:var(--rp-mut)}
.rok-of[data-skin="rpg"] [data-state="done"]>.rok-of__mk::before{width:12px;height:12px;background:var(--rp-ok);-webkit-mask:url("data:image/svg+xml,%3Csvg xmlns='http://www.w3.org/2000/svg' viewBox='0 0 6 6' shape-rendering='crispEdges'%3E%3Cpath d='M5 1h1v2H5zM4 2h1v2H4zM3 3h1v2H3zM2 4h1v2H2zM1 3h1v2H1zM0 2h1v2H0z'/%3E%3C/svg%3E") center/contain no-repeat;mask:url("data:image/svg+xml,%3Csvg xmlns='http://www.w3.org/2000/svg' viewBox='0 0 6 6' shape-rendering='crispEdges'%3E%3Cpath d='M5 1h1v2H5zM4 2h1v2H4zM3 3h1v2H3zM2 4h1v2H2zM1 3h1v2H1zM0 2h1v2H0z'/%3E%3C/svg%3E") center/contain no-repeat}
.rok-of[data-skin="rpg"] [data-state="in_progress"]>.rok-of__mk::before,.rok-of[data-skin="rpg"] [data-state="for_review"]>.rok-of__mk::before{width:6px;height:10px;background:var(--rp-cur);clip-path:var(--rp-tri-r);animation:rok-of-rp-cur 1s steps(2) infinite}
.rok-of[data-skin="rpg"] [data-state="for_review"]>.rok-of__mk::before{background:var(--rp-warn);animation:none}
@keyframes rok-of-rp-cur{50%{transform:translateX(2px)}}
.rok-of[data-skin="rpg"] .rok-of__steps{display:none}
.rok-of[data-skin="rpg"] .rok-of__exp{display:flex;align-items:center;gap:10px;font-size:12px;color:var(--rp-mut)}
.rok-of[data-skin="rpg"] .rok-of__exp b{flex:1;height:12px;margin:2px;background:var(--rp-paper2);box-shadow:0 0 0 2px var(--rp-line)}
.rok-of[data-skin="rpg"] .rok-of__exp i{display:block;height:100%;background:var(--rp-ok);box-shadow:inset 0 2px 0 0 rgba(255,255,255,.35),inset 0 -4px 0 0 rgba(0,0,0,.18)}
.rok-of[data-skin="rpg"] .rok-of__drawer .rok-of__bar{gap:8px;padding:10px 8px 8px;border-top:2px solid var(--rp-inner)}
.rok-of[data-skin="rpg"] .rok-of__send{align-items:center;gap:10px;min-height:0;padding:0;border:0;border-radius:0;background:none;box-shadow:none;color:var(--rp-ink)}
.rok-of[data-skin="rpg"]>.rok-of__bar .rok-of__send{padding:10px;background:var(--rp-paper);box-shadow:var(--rp-win)}
.rok-of[data-skin="rpg"] .rok-of__send textarea{min-height:40px;margin:2px;padding:10px 12px;border-radius:0;background:var(--rp-paper2);color:var(--rp-ink);box-shadow:var(--rp-edge)}
.rok-of[data-skin="rpg"] .rok-of__send textarea::placeholder{color:var(--rp-mut)}
.rok-of[data-skin="rpg"] .rok-of__send textarea:focus-visible{box-shadow:var(--rp-edge),inset 0 0 0 2px var(--rp-inner)}
.rok-of[data-skin="rpg"] .rok-of__send button,.rok-of[data-skin="rpg"] .rok-of__acts button,.rok-of[data-skin="rpg"] .rok-of__stop{position:relative;display:inline-flex;align-items:center;justify-content:center;gap:8px;width:auto;min-width:40px;height:40px;margin:2px;padding:0 10px;border:0;border-radius:0;background:var(--rp-paper);color:var(--rp-ink);font-size:13px;font-weight:700;box-shadow:var(--rp-btn)}
.rok-of[data-skin="rpg"] .rok-of__stop{min-width:88px;padding:0 16px}
.rok-of[data-skin="rpg"] .rok-of__send button::after,.rok-of[data-skin="rpg"] .rok-of__acts button::after,.rok-of[data-skin="rpg"] .rok-of__stop::after{content:"";position:absolute;inset:-4px}
.rok-of[data-skin="rpg"] .rok-of__send .rok-of__go,.rok-of[data-skin="rpg"] .rok-of__send .rok-of__go:hover{min-width:76px;padding:0 14px;background:var(--rp-pri);color:var(--rp-on);box-shadow:inset 0 0 0 2px var(--rp-prim),var(--rp-edge)}
.rok-of[data-skin="rpg"] .rok-of__go::before{content:"";flex:none;width:6px;height:10px;background:var(--rp-pcur);clip-path:var(--rp-tri-r)}
.rok-of[data-skin="rpg"] .rok-of__go svg{display:none}
.rok-of[data-skin="rpg"] .rok-of__send button:hover:not(:disabled),.rok-of[data-skin="rpg"] .rok-of__acts button:hover:not(:disabled),.rok-of[data-skin="rpg"] .rok-of__stop:hover:not(:disabled){background:var(--rp-paper2)}
.rok-of[data-skin="rpg"] .rok-of__send .rok-of__go:hover:not(:disabled){background:var(--rp-pri)}
.rok-of[data-skin="rpg"] .rok-of__drawer button:active:not(:disabled),.rok-of[data-skin="rpg"] .rok-of__bar button:active:not(:disabled){transform:translateY(2px);box-shadow:inset 0 4px 0 0 var(--rp-press),var(--rp-edge)}
.rok-of[data-skin="rpg"] .rok-of__tabs button:active:not(:disabled){transform:none;box-shadow:none}
.rok-of[data-skin="rpg"] .rok-of__need{gap:12px;padding:6px 6px 6px 16px;border-radius:0;background:var(--rp-amber);color:var(--rp-amberink);font-weight:700;box-shadow:inset 0 0 0 2px var(--rp-amberrim),var(--rp-edge)}
.rok-of[data-skin="rpg"] .rok-of__need button{position:relative;height:38px;margin:2px;padding:0 16px;border-radius:0;background:var(--rp-amberink);color:var(--rp-amber);box-shadow:var(--rp-edge)}
.rok-of[data-skin="rpg"] .rok-of__need button::after{content:"";position:absolute;inset:-4px}
.rok-of[data-skin="rpg"] .rok-of__doing,.rok-of[data-skin="rpg"] .rok-of__note{border:0;border-radius:0;background:var(--rp-paper);color:var(--rp-ink);box-shadow:var(--rp-btn)}
.rok-of[data-skin="rpg"] .rok-of__doing small,.rok-of[data-skin="rpg"] .rok-of__note{color:var(--rp-mut)}
.rok-of[data-skin="rpg"] .rok-of__note[data-error]{color:var(--rp-warn)}
.rok-of[data-skin="rpg"] .rok-of__body{padding:16px 14px}
.rok-of[data-skin="rpg"] .rok-of__body h2{font-weight:700}
.rok-of[data-skin="rpg"] .rok-of__body h3{font-weight:700}
.rok-of[data-skin="rpg"] .rok-of__body p{color:var(--rp-mut)}
.rok-of[data-skin="rpg"] .rok-of__face{box-shadow:inset 0 -2px 0 0 var(--rp-inner)}
.rok-of[data-skin="rpg"] .rok-of__face canvas[data-photo]{margin-bottom:2px}
.rok-of[data-skin="rpg"] .rok-of__tag{border-radius:0;background:var(--rp-ink);color:var(--rp-paper);font-weight:700}
.rok-of[data-skin="rpg"] .rok-of__drawer .rok-of__chips{gap:10px;padding:2px}
.rok-of[data-skin="rpg"] .rok-of__drawer .rok-of__chips button{height:34px;border-radius:0;background:var(--rp-paper2);color:var(--rp-ink);box-shadow:var(--rp-edge)}
.rok-of[data-skin="rpg"] .rok-of__wear{gap:10px;padding:2px}
.rok-of[data-skin="rpg"] .rok-of__wear button{border-radius:0;background:var(--rp-paper2);color:var(--rp-ink);box-shadow:var(--rp-edge)}
.rok-of[data-skin="rpg"] .rok-of__wear button:first-child{background:var(--rp-ink);color:var(--rp-paper);font-weight:700}
.rok-of[data-skin="rpg"] .rok-of__drawer .rok-of__chips button::after{content:"";position:absolute;inset:-5px -4px}
.rok-of[data-skin="rpg"] .rok-of__drawer .rok-of__chips button[aria-pressed="true"]{background:var(--rp-ink);color:var(--rp-paper);font-weight:700}
.rok-of[data-skin="rpg"] .rok-of__acts{gap:12px;padding:10px 8px 8px;border-top:2px solid var(--rp-inner)}
.rok-of[data-skin="rpg"] .rok-of__acts button{flex:1}
.rok-of[data-skin="rpg"] .rok-of__waits{padding:14px 8px 8px;border:0;border-radius:0;background:var(--rp-paper);color:var(--rp-ink);box-shadow:var(--rp-win)}
.rok-of[data-skin="rpg"] .rok-of__waits h2{font-weight:700}
.rok-of[data-skin="rpg"] .rok-of__waits button{border-radius:0}
.rok-of[data-skin="rpg"] .rok-of__waits button:hover{background:var(--rp-paper2)}
.rok-of[data-skin="rpg"] .rok-of__waits small{color:var(--rp-mut)}
.rok-of[data-skin="rpg"] .rok-of__waits i{border-radius:0;background:var(--rp-warn)}
.rok-of[data-skin="rpg"] .rok-of__waits i[data-kind="busy"]{background:var(--rp-ok)}
.rok-of[data-skin="rpg"] .rok-of__waits i[data-kind="queued"]{background:var(--rp-mut)}
.rok-of[data-skin="rpg"] .rok-of__pill{height:24px;padding:0 8px;border-radius:0;background:var(--rp-paper);color:var(--rp-ink);box-shadow:var(--rp-btn)}
.rok-of[data-skin="rpg"] .rok-of__bot[data-status="busy"] .rok-of__pill{background:var(--rp-pri);color:var(--rp-on);box-shadow:inset 0 0 0 2px var(--rp-prim),var(--rp-edge)}
.rok-of[data-skin="rpg"] .rok-of__bot[data-queued] .rok-of__pill{background:var(--rp-paper2);color:var(--rp-mut)}
.rok-of[data-skin="rpg"] .rok-of__bot[data-status="wait"] .rok-of__pill,.rok-of[data-skin="rpg"] .rok-of__say[data-wait]>span{background:var(--rp-amber);color:var(--rp-amberink);font-weight:700;box-shadow:inset 0 0 0 2px var(--rp-amberrim),var(--rp-edge)}
.rok-of[data-skin="rpg"] .rok-of__bot[data-status="wait"] .rok-of__pill::before,.rok-of[data-skin="rpg"] .rok-of__say[data-wait]>span::before{content:"!";flex:none;width:14px;height:14px;background:var(--rp-amberink);color:var(--rp-amber);font-size:11px;line-height:14px;font-weight:700;text-align:center}
.rok-of[data-skin="rpg"] .rok-of__say>span{padding:6px 10px;border-radius:0;background:var(--rp-paper);color:var(--rp-ink);font-size:12.5px;line-height:18px;box-shadow:var(--rp-btn)}
.rok-of[data-skin="rpg"] .rok-of__say[data-wait]>span::before{float:left;margin:2px 6px 0 0}
.rok-of[data-skin="rpg"] .rok-of__say[data-wait] b{font-weight:700}
.rok-of[data-skin="rpg"] .rok-of__say>span::after{bottom:-8px;width:10px;height:6px;margin-left:-5px;background:var(--rp-line);transform:none;clip-path:var(--rp-tri-d)}
.rok-of[data-skin="rpg"] .rok-of__say b+em{border-top:2px solid var(--rp-paper2)}
.rok-of[data-skin="rpg"] .rok-of__say u,.rok-of[data-skin="rpg"][data-night="true"] .rok-of__say u{color:inherit;text-decoration:underline 2px var(--rp-cur);text-underline-offset:3px}
.rok-of[data-skin="rpg"] .rok-of__say i{border-radius:0;background:currentColor;animation:rok-of-rp-dot 1.2s steps(1) infinite}
@keyframes rok-of-rp-dot{0%{opacity:.25}33%{opacity:1}66%{opacity:.25}}
@media (prefers-reduced-motion:reduce){.rok-of[data-skin="rpg"] .rok-of__say i,.rok-of[data-skin="rpg"] .rok-of__mk::before{animation:none!important}}
`;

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
.rok-of__frame{border:0;pointer-events:none;background:transparent;color-scheme:normal}
.rok-of__layer{position:absolute;inset:0;overflow:hidden;z-index:0}
.rok-of__bot{position:absolute;left:0;top:0;padding:0;border:0;background:none;visibility:hidden}
.rok-of__pill{display:flex;align-items:center;gap:6px;height:26px;padding:0 10px;border-radius:13px;background:var(--of-pill);font-size:12px;white-space:nowrap;box-shadow:0 1px 2px rgba(30,20,50,.2)}
.rok-of__pill b{font-weight:600}
.rok-of__bot[data-status="busy"] .rok-of__pill{background:#1668d8;color:#fff}
.rok-of__bot[data-status="wait"] .rok-of__pill{background:#ffab2e;color:#2a1600}
.rok-of__bot[data-queued] .rok-of__pill{background:#5b5670;color:#fff}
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
.rok-of__gather{display:flex;align-items:center;gap:8px;height:38px;margin:8px 0 0 -12px;padding:0 14px 0 11px;align-self:flex-start;border:1px solid var(--of-line);border-radius:19px;background:var(--of-card);font-size:13px}
.rok-of__side{position:absolute;right:20px;bottom:20px;width:280px;max-width:calc(100% - 40px);display:flex;flex-direction:column;gap:10px}
.rok-of__waits{padding:12px 6px 6px;border-radius:18px;background:var(--of-card);border:1px solid var(--of-line)}
.rok-of__waits h2{margin:0 10px 4px;font-size:14px;font-weight:600}
.rok-of__waits div{max-height:176px;overflow:auto}
.rok-of__waits button{display:flex;align-items:center;gap:10px;width:100%;padding:8px 10px;border:0;border-radius:12px;background:none;text-align:left}
.rok-of__waits button:hover{background:var(--of-field)}
.rok-of__waits i{flex:none;width:8px;height:8px;border-radius:50%;background:#f08a00}
.rok-of__waits i[data-kind="busy"]{background:#1668d8}
.rok-of__waits i[data-kind="queued"]{background:#8a84a3}
.rok-of__waits span{flex:1;min-width:0;display:flex;flex-direction:column}
.rok-of__waits small{font-size:12px;color:var(--of-mut);overflow:hidden;text-overflow:ellipsis;white-space:nowrap}
.rok-of__back{display:flex;align-items:center;gap:4px;height:40px;padding:0 16px 0 10px;border:1px solid var(--of-line);border-radius:20px;background:var(--of-card)}
.rok-of__bar{position:absolute;left:50%;bottom:22px;width:560px;max-width:calc(100% - 32px);transform:translateX(-50%);display:flex;flex-direction:column;gap:8px}
.rok-of__send{display:flex;align-items:flex-end;gap:6px;min-height:52px;padding:7px 7px 7px 20px;border:1px solid var(--of-line);border-radius:26px;background:var(--of-card);box-shadow:0 4px 18px rgba(30,20,50,.14)}
.rok-of__send textarea{flex:1;min-width:0;height:36px;max-height:116px;padding:8px 0;border:0;background:none;color:inherit;font:inherit;line-height:20px;resize:none;-webkit-user-select:text;user-select:text}
.rok-of .rok-of__send textarea:focus-visible{outline:none}
.rok-of__send:focus-within{border-color:#1668d8}
.rok-of__send textarea::placeholder{color:var(--of-mut);opacity:1}
.rok-of__send button{flex:none;display:grid;place-items:center;width:36px;height:36px;padding:0;border:0;border-radius:50%;background:none}
.rok-of__send button:hover{background:var(--of-field)}
.rok-of__send .rok-of__go,.rok-of__send .rok-of__go:hover{background:var(--of-btn);color:var(--of-on)}
.rok-of__need{display:flex;align-items:center;justify-content:space-between;gap:12px;padding:6px 6px 6px 20px;border-radius:24px;background:#ffab2e;color:#2a1600}
.rok-of__need button{height:36px;padding:0 18px;border:0;border-radius:18px;background:#2a1600;color:#fff;font-weight:600}
.rok-of__doing{display:flex;align-items:center;gap:8px;min-height:40px;padding:0 10px 0 18px;border:1px solid var(--of-line);border-radius:20px;background:var(--of-card);text-align:left;font-size:13px}
.rok-of__doing span{flex:1;min-width:0;overflow:hidden;text-overflow:ellipsis;white-space:nowrap}
.rok-of__doing small{flex:none;font-size:12px;color:var(--of-mut)}
.rok-of__note{align-self:center;padding:5px 14px;border-radius:14px;background:var(--of-card);font-size:13px;color:var(--of-mut)}
.rok-of__note[data-error]{color:var(--of-warn)}
.rok-of--drawer .rok-of__bar{left:calc(50% - var(--of-inset) / 2);max-width:calc(100% - var(--of-inset) - 32px)}
.rok-of--drawer[data-side="left"] .rok-of__bar{left:calc(50% + var(--of-inset) / 2)}
.rok-of--tight>.rok-of__bar{display:none}
.rok-of__drawer{position:absolute;right:14px;top:14px;bottom:14px;width:var(--of-drawer);max-width:calc(100% - 28px);display:flex;flex-direction:column;border-radius:20px;border:1px solid var(--of-line);background:var(--of-card);overflow:hidden;animation:rok-of-drawer .22s ease-out}
.rok-of--windows .rok-of__drawer{top:60px}
.rok-of[data-side="left"] .rok-of__drawer{right:auto;left:14px;animation-name:rok-of-drawer-left}
.rok-of--mac.rok-of--wide[data-side="left"] .rok-of__drawer{top:48px}
.rok-of--drawer.rok-of--mac[data-side="left"] .rok-of__lead,.rok-of--drawer.rok-of--bar[data-side="left"] .rok-of__lead{left:calc(var(--of-inset) + 16px)}
.rok-of__face{position:relative;flex:none;height:168px;display:flex;align-items:flex-end;justify-content:center}
.rok-of__face canvas{width:176px;height:208px;margin-bottom:-18px;image-rendering:pixelated}
.rok-of__face button{position:absolute;right:10px;top:10px;display:grid;place-items:center;width:40px;height:40px;padding:0;border:0;border-radius:50%;background:rgba(255,255,255,.92);color:#1b1b1f}
.rok-of__face canvas[data-photo],.rok-of__new aside canvas[data-photo]{width:168px;height:168px;margin:0;image-rendering:auto}
.rok-of__wear{display:flex;flex-wrap:wrap;gap:8px}
.rok-of__wear button{height:38px;padding:0 16px;border:0;border-radius:19px;background:var(--of-field)}
.rok-of__wear button:first-child{background:var(--of-btn);color:var(--of-on);font-weight:600}
.rok-of__body{flex:1;min-height:0;overflow:auto;display:flex;flex-direction:column;gap:20px;padding:18px 20px}
.rok-of__body h2{margin:0;font-size:19px;line-height:26px;font-weight:600;overflow-wrap:anywhere}
.rok-of__body h3{margin:0 0 8px;font-size:13px;font-weight:600}
.rok-of__body p{margin:0;font-size:13px;line-height:20px;color:var(--of-mut);overflow-wrap:anywhere}
.rok-of__acts{flex:none;display:flex;gap:8px;padding:12px 14px 14px;border-top:1px solid var(--of-line)}
.rok-of__acts button{flex:1;height:42px;border:0;border-radius:21px;background:var(--of-field)}
.rok-of__title{flex:none;display:flex;align-items:center;gap:12px;padding:16px 12px 12px 20px}
.rok-of__title h2{flex:1;min-width:0;margin:0;font-size:17px;line-height:24px;font-weight:600;overflow-wrap:anywhere}
.rok-of__title small{display:block;font-size:13px;font-weight:400;color:var(--of-mut)}
.rok-of__title button{flex:none;display:grid;place-items:center;height:40px;min-width:40px;padding:0;border:0;border-radius:20px;background:var(--of-field)}
.rok-of__title .rok-of__full{padding:0 14px;font-size:13px}
.rok-of__tabs{flex:none;display:flex;gap:4px;margin:0 16px 10px;padding:3px;border-radius:18px;background:var(--of-field)}
.rok-of__tabs button{flex:1;height:30px;border:0;border-radius:15px;background:none;font-size:13px}
.rok-of__tabs button[aria-selected="true"]{background:var(--of-card);font-weight:600;box-shadow:0 1px 2px rgba(30,20,50,.16)}
.rok-of__card{flex:1;min-height:0;overflow:hidden auto;padding:4px 16px 18px;-webkit-user-select:text;user-select:text}
.rok-of__card .sand-message-card{max-width:100%!important;width:100%}
.rok-of__card p.rok-of__hint{margin:10px 4px;font-size:13px;line-height:20px;color:var(--of-mut)}
.rok-of__row{padding:5px 0}
.rok-of__row[data-asked]{margin-top:8px;padding:10px 0 4px;border-top:2px solid #ffab2e}
.rok-of__row[data-asked]>strong{display:block;margin:0 4px 6px;font-size:13px;color:var(--of-warn)}
.rok-of__drawer .rok-of__bar{position:static;transform:none;flex:none;width:auto;max-width:none;padding:10px 12px 12px;border-top:1px solid var(--of-line)}
.rok-of__drawer .rok-of__send{box-shadow:none}
.rok-of__tasks{flex:1;min-height:0;overflow:auto;display:flex;flex-direction:column;gap:18px;padding:6px 20px 18px;-webkit-user-select:text;user-select:text}
.rok-of__tasks h3{margin:0 0 8px;font-size:13px;font-weight:600}
.rok-of__tasks ul{list-style:none;margin:0;padding:0;display:flex;flex-direction:column;gap:12px}
.rok-of__tasks li{font-size:14px;line-height:20px;overflow-wrap:anywhere}
.rok-of__tasks p,.rok-of__tasks small{display:block;margin:2px 0 0;font-size:12px;line-height:18px;color:var(--of-mut);overflow-wrap:anywhere}
.rok-of__tasks [data-warn]{color:var(--of-warn)}
.rok-of__steps{display:flex;gap:4px;margin:7px 0 4px}
.rok-of__steps i{flex:1;height:5px;border-radius:3px;background:var(--of-line)}
.rok-of__steps i[data-on]{background:#1668d8}
.rok-of__steps[data-state="for_review"] i[data-on]{background:#f08a00}
.rok-of__steps[data-state="done"] i[data-on]{background:#1f9d5b}
.rok-of__stop{align-self:flex-start;height:36px;padding:0 16px;border:0;border-radius:18px;background:var(--of-field);font-size:13px}
@keyframes rok-of-drawer{from{transform:translateX(24px);opacity:0}}
@keyframes rok-of-drawer-left{from{transform:translateX(-24px);opacity:0}}
.rok-of__chips{display:flex;flex-wrap:wrap;gap:7px}
.rok-of__chips button{height:34px;padding:0 13px;border:0;border-radius:17px;background:var(--of-field);font-size:13px}
.rok-of__chips button[aria-pressed="true"]{background:var(--of-btn);color:var(--of-on)}
.rok-of__say{position:absolute;left:0;top:0;width:max-content;max-width:min(280px,calc(100% - var(--of-inset,0px) - 16px));padding:0 0 38px;border:0;background:none;text-align:left;visibility:hidden;pointer-events:none}
.rok-of__say>span{pointer-events:auto;position:relative;display:block;padding:9px 13px;border-radius:14px;background:var(--of-card);font-size:13px;line-height:20px;box-shadow:0 2px 10px rgba(30,20,50,.22)}
.rok-of__say>span::after{content:"";position:absolute;left:calc(50% + var(--say-shift,0px));bottom:-5px;width:12px;height:12px;margin-left:-6px;background:inherit;transform:rotate(45deg)}
.rok-of__say b{position:relative;display:-webkit-box;-webkit-box-orient:vertical;-webkit-line-clamp:3;overflow:hidden;font-weight:400;overflow-wrap:anywhere}
.rok-of__say em{position:relative;display:block;font-style:normal}
.rok-of__say b+em{margin-top:4px;padding-top:4px;border-top:1px solid var(--of-line)}
.rok-of__say u{color:#1668d8;text-decoration:none;font-weight:600}
.rok-of[data-night="true"] .rok-of__say u{color:#7db4ff}
.rok-of__say i{display:inline-block;width:6px;height:6px;margin:0 2px;border-radius:50%;background:var(--of-mut);animation:rok-of-dot 1.2s infinite}
.rok-of__say i:nth-child(2){animation-delay:.2s}
.rok-of__say i:nth-child(3){animation-delay:.4s}
@keyframes rok-of-dot{0%,60%,100%{opacity:.3}30%{opacity:1}}
@media (prefers-reduced-motion:reduce){.rok-of__say i,.rok-of__drawer{animation:none}}
.rok-of__empty{position:absolute;inset:0;display:grid;place-items:center;color:var(--of-mut)}
.rok-of--small .rok-of__usage{display:none}
/* Today's figures are for administrators: apprentice-ux.cjs marks <html data-rokbot-ux-admin="1"> for them; unknown hides them. */
html:not([data-rokbot-ux-admin="1"]) .rok-of__usage{display:none}
.rok-of__tag{display:inline-block;margin-left:8px;padding:1px 8px;border-radius:10px;background:var(--of-field);color:var(--of-mut);font-size:12px;line-height:18px;font-weight:500;vertical-align:3px}
.rok-of__duties{margin:0;padding-left:18px;display:flex;flex-direction:column;gap:4px;font-size:13px;line-height:20px;overflow-wrap:anywhere;-webkit-user-select:text;user-select:text}
.rok-of--small .rok-of__side{width:230px}
@media (max-height:700px),(max-width:900px){.rok-of__side{width:220px;gap:8px}.rok-of__waits{padding:8px 4px 4px}.rok-of__waits div{max-height:100px}}
${ROK_OFFICE_RPG_CSS}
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
  const state = RokUseOffice(), shown = rokFeatureStore().shows('office');
  RokUseFeatures();
  Z.useEffect(() => { if (!shown) rokOfficeStore().close(); }, [shown]);
  if (!state.open || !shown || !rokOfficeAvailable()) return null;
  rokOfficeInstallCss();
  return rokCanvasPortal(rokOfficeEl(RokOffice, { state }));
}

const rokOfficeEngine = () => (globalThis.__rokOfficeEngine ??= import('./rok-office-engine.js').catch(error => { globalThis.__rokOfficeEngine = null; throw error; }));

function RokOffice({ state }) {
  const store = rokOfficeStore(), area = RokUseOfficeArea(state.folded), theme = RokUseOfficeTheme(), usage = RokUseOfficeUsage();
  const [engine, setEngine] = Z.useState(null), [failed, setFailed] = Z.useState(false);
  // What the frame offers and where it seats everyone; null while the packaged scene draws.
  const [remote, setRemote] = Z.useState(() => (rokFeatureStore().remote('office') ? {} : null)), [seats, setSeats] = Z.useState(null);
  const [frameUrl] = Z.useState(() => (remote ? globalThis.window.localBot.featureFrameUrl({ id: 'office', version: rokFeatureStore().getSnapshot().features.find(item => item.id === 'office').version }) : null));
  const [faces, setFaces] = Z.useState({});
  const canvas = Z.useRef(null), frame = Z.useRef(null), positions = Z.useRef({}), layer = Z.useRef(null), running = Z.useRef(null), root = Z.useRef(null);
  const night = state.night ?? theme === 'dark';
  const windows = /Windows/.test(globalThis.navigator?.userAgent ?? '');
  const bots = Z.useMemo(() => state.agents.filter(agent => agent.isGroup !== true && !Lf(agent)), [state.agents]);

  Z.useEffect(() => {
    let alive = true;
    rokOfficeEngine().then(module => { if (alive) setEngine(module); }, () => { if (alive) setFailed(true); });
    if (!store.getSnapshot().creating) root.current?.focus();
    return () => { alive = false; };
  }, []);
  // The folded list keeps its place under the office, so leaving brings it back as it was.
  Z.useLayoutEffect(() => {
    const html = globalThis.document.documentElement;
    html.setAttribute('data-rok-office', state.folded ? 'wide' : '');
    return () => html.removeAttribute('data-rok-office');
  }, [state.folded]);

  // The styles are those of whoever draws: the frame of the Host, or else the packaged scene.
  const offered = remote ? remote.styles : engine?.OFFICE_SCENE?.styles, styles = Z.useMemo(() => (remote ? offered ?? [] : rokOfficeChoices(offered)), [offered]);
  const style = (styles.find(item => item[0] === state.style) ?? styles[0])?.[0] ?? null;
  const rooms = Z.useMemo(() => { const all = remote?.rooms ?? ROK_OFFICE_ROOMS, only = remote?.only?.[style]; return only ? all.filter(item => only.includes(item[0])) : all; }, [remote, style]);
  // In a style that is dressed on the Host, Bots have portraits and a closet.
  const dressed = remote?.dressed?.includes(style) === true, closet = dressed && rokOfficeClosetVersion() !== null;
  const worn = RokUseOfficeWorn(closet, looks => running.current?.worn?.(looks), state.dressed);
  // A Host with an older scene has no seats for everyone in the office.
  const gathers = remote ? remote.gathers === true : true;
  // Seats go by creation, so the order of the list never moves anyone.
  const people = Z.useMemo(() => {
    const ordered = [...bots].sort((a, b) => (a.createdAt ?? 0) - (b.createdAt ?? 0) || (a.id < b.id ? -1 : 1));
    const looks = new Map(ordered.map(agent => [agent.id, { ...rokOfficeLook(agent, state.outfits[agent.id], { shape: bv(agent), color: xv(agent) }), theme: style }]));
    return { looks, seating: ordered.map(agent => ({ id: agent.id, status: rokOfficeStatus(agent), home: state.gathered && gathers ? 'office' : looks.get(agent.id).home, arriving: state.arriving.includes(agent.id), done: state.finished.includes(agent.id), lastAt: rokListLastMessageAt(agent) || null })) };
  }, [bots, state.outfits, state.arriving, state.finished, state.gathered, gathers, style]);
  // Exactly what the dialog of client-features.js names: never a message.
  const request = Z.useMemo(() => {
    if (!remote?.rooms) return null;
    const agents = new Map(bots.map(agent => [agent.id, agent]));
    return { style, bots: people.seating.map(bot => {
      const agent = agents.get(bot.id);
      return { ...bot, name: rokOfficeCut(String(N_(agent) ?? ''), 60), title: rokOfficeCut(String(agent.title ?? ''), 120), needs: bot.status === 'wait' ? agent.pendingAction?.kind ?? 'other' : null,
        since: agent.pendingAction?.since ?? null };
    }), groups: state.agents.filter(agent => agent.isGroup === true).map(agent => ({ id: agent.id, name: rokOfficeCut(String(N_(agent) ?? ''), 60), members: (agent.memberIds ?? []).filter(id => agents.has(id)) })) };
  }, [remote, style, people, bots, state.agents]);
  const requestKey = request && JSON.stringify(request);
  Z.useEffect(() => { if (requestKey) running.current?.seat(requestKey, JSON.parse(requestKey)); }, [requestKey]);
  const layout = Z.useMemo(() => {
    if (remote) return seats && { looks: people.looks, ...seats };
    if (!engine) return null;
    return { looks: people.looks, tags: new Map(), hide: [], ...engine.officePlaces(people.seating) };
  }, [engine, people, remote, seats]);

  const focused = bots.find(agent => agent.id === state.focus) ?? null;
  const room = (focused && layout?.places.get(focused.id)?.room) || (rooms.find(item => item[0] === state.room) ?? rooms.at(-1))[0];
  const drawn = Z.useMemo(() => {
    if (!layout) return [];
    return bots.filter(agent => layout.places.get(agent.id)?.room === room).map(agent => {
      const look = layout.looks.get(agent.id), { spot } = layout.places.get(agent.id);
      const wear = spot.sport ? { hat: 'band', cloth: ['#4fae9f', '#ff6b57', '#5b7fd6'][rokOfficeHash(agent.id) % 3], kind: 'tank', leg: '#e8b98c' } : look.wear;
      return { ...look, ...spot, wear, sk: [agent.id, look.color, look.shape, wear.hat, wear.kind, wear.cloth].join('|') };
    });
  }, [layout, bots, room]);

  // A Bot that leaves the room on view says where it goes, at the place it left.
  const [left, setLeft] = Z.useState([]), stood = Z.useRef(null);
  Z.useEffect(() => {
    const before = stood.current, places = layout?.places ?? null;
    stood.current = places && { places, room, style: layout.style };
    // Another style has other rooms; nobody went anywhere.
    if (before && before.style !== layout?.style) return;
    // With a Bot picked the view follows it, so `before.room` is where the user was looking.
    const gone = rokOfficeMoves(before?.places, places, before?.room).filter(({ id }) => positions.current[id] || id === state.focus)
      .map(move => ({ ...move, key: `${move.id}-${Date.now()}`, at: positions.current[move.id] ?? null }));
    if (!gone.length) return;
    setLeft(list => [...list.filter(item => !gone.some(({ id }) => id === item.id)), ...gone.map(item => ({ ...item, from: before.room }))]);
    for (const item of gone) {
      const said = rokOfficeReply(state.agents.find(agent => agent.id === item.id) ?? {}, state.talks[item.id]);
      setTimeout(() => setLeft(list => list.filter(other => other.key !== item.key)), said ? ROK_OFFICE_BYE_ANSWER_MS : ROK_OFFICE_BYE_MS);
    }
  }, [layout, room]);

  const compact = area.width < 760, drawer = focused !== null && state.drawer, side = rokOfficeSide(state.side);
  const dock = rokOfficeDock(drawer ? area.width : 0, state.drawer === 'look' ? 348 : 420);
  // What the dialog takes of the scene, on its side: [left, right].
  const taken = Z.useRef([0, 0]);
  taken.current = side === 'left' ? [dock.inset, 0] : [0, dock.inset];
  const place = Z.useCallback(next => {
    positions.current = next;
    const width = layer.current?.clientWidth ?? 0, [from, to] = [taken.current[0], width - taken.current[1]];
    for (const element of layer.current?.querySelectorAll('[data-bot]') ?? []) {
      const at = next[element.getAttribute('data-bot')];
      element.style.visibility = at ? 'visible' : 'hidden';
      if (at) element.style.zIndex = String(Math.max(0, Math.round(at.foot)) + (element.hasAttribute('data-say') ? 20000 : 0)); // the Bot in front gets the click
      if (!at) continue;
      // What a Bot says stays inside the window; its tail keeps pointing at the Bot.
      const half = element.hasAttribute('data-say') ? element.offsetWidth / 2 + 8 : 0;
      const x = half ? rokOfficeSayAt(at.x, half, width, from, to) : Math.round(at.x);
      if (half) element.style.setProperty('--say-shift', `${Math.max(16 - half, Math.min(half - 32, Math.round(at.x) - x))}px`);
      element.style.transform = `translate(${x}px,${Math.round(at.top - 6)}px) translate(-50%,-100%)`;
    }
  }, []);
  const options = { scene: room, bots: drawn, night, focus: focused?.id ?? null, pad: focused ? [windows ? 52 : 0, taken.current[1], 70, taken.current[0]] : [windows ? 56 : 44, 0, 12, 0],
    door: room === 'office' && drawn.some(bot => bot.once) };
  Z.useEffect(() => {
    if (remote || !engine || !canvas.current) return undefined;
    const scene = engine.PixelOffice.mount(canvas.current, { ...options, style, onFrame: place });
    running.current = { draw: next => scene.set({ ...next, onFrame: place }), stop: () => scene.stop() };
    return () => { running.current?.stop(); running.current = null; };
  }, [engine, remote === null]);
  Z.useEffect(() => {
    if (!frameUrl || !frame.current) return undefined;
    running.current = rokOfficeRemote(frame.current, { onReady: setRemote, onSeats: setSeats, onFrame: place, onFace: (id, face) => setFaces(previous => ({ ...previous, [id]: face })), onFail: () => { setRemote(null); setSeats(null); } });
    // The address is set after the listener, so its first message is never missed.
    frame.current.src = frameUrl;
    return () => { running.current?.stop(); running.current = null; };
  }, [frameUrl]);
  const drawing = layout && JSON.stringify({ ...options, style });
  Z.useEffect(() => { if (drawing) running.current?.draw(JSON.parse(drawing)); }, [drawing, engine, remote === null]);
  // Names drawn since the last frame take their place at once; a still scene sends no further ones.
  Z.useLayoutEffect(() => { place(positions.current); });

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
      const current = store.getSnapshot();
      if (current.drawer) store.setDrawer(false); else if (current.focus) store.focus(null, room); else store.close();
    };
    globalThis.document.addEventListener('click', onClick, true);
    globalThis.addEventListener('keydown', onKey);
    return () => { globalThis.document.removeEventListener('click', onClick, true); globalThis.removeEventListener('keydown', onKey); };
  }, [layout, room]);

  const status = new Map(bots.map(agent => [agent.id, rokOfficeStatus(agent)]));
  const count = kind => [...status.values()].filter(value => value === kind).length;
  const busy = count('busy'), waiting = bots.filter(agent => status.get(agent.id) === 'wait');
  const queued = bots.filter(rokOfficeQueued), working = [...bots.filter(agent => status.get(agent.id) === 'busy'), ...queued], idle = count('idle') - queued.length;
  const summary = !bots.length ? rokOfficeText('还没有学徒', 'No apprentices yet')
    : [busy ? rokOfficeText(`${busy} 个在忙`, `${busy} working`) : null, waiting.length ? rokOfficeText(`${waiting.length} 个等你`, `${waiting.length} waiting for you`) : null,
      queued.length ? rokOfficeText(`${queued.length} 个排队`, `${queued.length} in line`) : null, idle ? rokOfficeText(`${idle} 个空闲`, `${idle} idle`) : null].filter(Boolean).join(rokOfficeText('，', ', '));
  const foldLabel = state.folded ? rokOfficeText('展开列表', 'Show the list') : rokOfficeText('收起列表', 'Hide the list'), addLabel = rokOfficeText('招一个学徒', 'Take on an apprentice');
  const roomName = id => { const entry = rooms.find(item => item[0] === id); return entry ? rokOfficeText(entry[1], entry[2]) : ''; };
  const styleName = styles.length > 1 ? styles.find(item => item[0] === style) : null;
  const gone = item => {
    const name = roomName(item.to), kind = status.get(item.id);
    return item.to !== 'office' ? rokOfficeText(`我去${name}了`, `I'm off to the ${name.toLowerCase()}`)
      : kind === 'wait' ? rokOfficeText(`我到${name}等你`, `I'll wait for you in the ${name.toLowerCase()}`) : rokOfficeText(`我回${name}了`, `I'm back to the ${name.toLowerCase()}`);
  };
  // Where a Bot stood may be at the edge; its words stay inside the window.
  const anchor = at => element => {
    if (!element) return;
    const half = element.offsetWidth / 2 + 8, x = Math.round(Math.min(Math.max(at.x, half), layer.current.clientWidth - half));
    element.style.setProperty('--say-shift', `${Math.max(16 - half, Math.min(half - 32, Math.round(at.x) - x))}px`);
    element.style.transform = `translate(${x}px,${Math.round(at.top - 6)}px) translate(-50%,-100%)`;
    element.style.visibility = 'visible';
    element.style.zIndex = '100000'; // its place may be taken by now
  };
  const inRoom = id => (layout ? [...layout.places.values()].filter(item => item.room === id).length : 0);

  return rokOfficeEl('section', { ref: root, tabIndex: -1, className: `rok-of${windows ? ` rok-of--windows${night === (theme === 'dark') ? '' : ' rok-of--bar'}` : ' rok-of--mac'}${state.folded ? ' rok-of--wide' : ''}${compact ? ' rok-of--small' : ''}${dock.inset ? ` rok-of--drawer${dock.beside ? '' : ' rok-of--tight'}` : ''}`, 'data-night': night, 'data-skin': rokOfficeSkin(state.skin), 'data-side': side,
    'aria-label': rokOfficeText('办公室', 'Office'), style: { left: area.left, outline: 'none', '--of-drawer': `${dock.width}px`, '--of-inset': `${dock.inset}px` } },
    remote ? rokOfficeEl('iframe', { key: 'frame', ref: frame, className: 'rok-of__canvas rok-of__frame', sandbox: 'allow-scripts', referrerPolicy: 'no-referrer', tabIndex: -1, title: roomName(room), 'aria-hidden': true })
      : rokOfficeEl('canvas', { key: 'canvas', ref: canvas, className: 'rok-of__canvas', role: 'img', 'aria-label': roomName(room) }),
    rokOfficeEl('div', { className: 'rok-of__drag' }),
    failed && !remote ? rokOfficeEl('div', { className: 'rok-of__empty', role: 'alert' }, rokOfficeText('办公室没能打开，请关闭后重试。', 'The office could not be opened. Close it and try again.')) : null,
    // Outside of everything else, a click goes back to the whole room.
    rokOfficeEl('div', { ref: layer, className: 'rok-of__layer', onClick: event => { if (focused && event.target === event.currentTarget) store.focus(null, room); } }, drawn.map(bot => {
      const agent = bots.find(item => item.id === bot.id), kind = status.get(bot.id), name = N_(agent);
      const task = layout.tags.get(bot.id) ?? (state.arriving.includes(bot.id) ? rokOfficeText('新加入', 'New here') : state.finished.includes(bot.id) ? rokOfficeText('完成了', 'Done') : kind === 'wait' ? rokOfficeNeed(agent) : rokOfficeQueued(agent) ? rokOfficeText('排队中', 'In line') : kind === 'busy' ? rokOfficeCut(rokOfficeDoing(agent), 12) || rokOfficeText('工作中', 'Working') : '');
      const more = kind === 'busy' && agent.activeProgress?.open > 1 ? rokOfficeText(`共 ${agent.activeProgress.open} 个任务`, `${agent.activeProgress.open} tasks`) : '';
      return rokOfficeEl('button', { key: bot.id, type: 'button', className: 'rok-of__bot', 'data-bot': bot.id, 'data-status': kind, 'data-queued': rokOfficeQueued(agent) ? '' : undefined, 'aria-label': [name, task || rokOfficeText('空闲', 'Idle'), more].filter(Boolean).join(rokOfficeText('，', ', ')),
        onClick: () => store.focus(bot.id) },
        rokOfficeEl('span', { className: 'rok-of__pill' }, rokOfficeEl('b', null, rokOfficeCut(name, 14)), task ? rokOfficeEl('span', null, task) : null),
        rokOfficeEl('span', { className: 'rok-of__hit', 'aria-hidden': true }));
    }), drawn.map(bot => {
      const agent = bots.find(item => item.id === bot.id), reply = drawer && state.drawer !== 'look' && bot.id === focused.id ? null : rokOfficeReply(agent, state.talks[bot.id]);
      const came = left.find(item => item.id === bot.id && item.to === room && bot.id === state.focus);
      if (reply === null && came) return rokOfficeEl('div', { key: `say-${bot.id}`, className: 'rok-of__say', 'data-bot': bot.id, 'data-say': '', role: 'status' }, rokOfficeEl('span', null, rokOfficeEl('em', null, rokOfficeText(`我到${roomName(room)}了`, `I'm in the ${roomName(room).toLowerCase()} now`))));
      return reply === null ? null : rokOfficeEl('button', { key: `say-${bot.id}`, type: 'button', className: 'rok-of__say', 'data-bot': bot.id, 'data-say': '', 'data-wait': status.get(bot.id) === 'wait' ? '' : undefined, onClick: () => store.visit(bot.id, 'talk'),
        'aria-label': reply ? rokOfficeText(`${N_(agent)}说：${reply}。在${side === 'left' ? '左' : '右'}侧打开对话`, `${N_(agent)} says: ${reply}. Open chat`) : rokOfficeText(`${N_(agent)}正在回复，在${side === 'left' ? '左' : '右'}侧打开对话`, `${N_(agent)} is answering. Open chat`) },
        rokOfficeEl('span', null, reply ? rokOfficeEl('b', null, reply) : ['a', 'b', 'c'].map(key => rokOfficeEl('i', { key }))));
    }), focused ? null : left.filter(item => item.from === room && item.at && layout?.places.get(item.id)?.room === item.to).map(item => {
      const agent = bots.find(other => other.id === item.id), reply = agent && rokOfficeReply(agent, state.talks[item.id]);
      return agent ? rokOfficeEl('button', { key: `bye-${item.key}`, ref: anchor(item.at), type: 'button', className: 'rok-of__say', 'data-bye': item.id, 'data-say': '', 'data-wait': status.get(item.id) === 'wait' ? '' : undefined, onClick: () => store.focus(item.id) },
        rokOfficeEl('span', null, reply ? rokOfficeEl('b', null, reply) : null, rokOfficeEl('em', { role: 'status' }, `${N_(agent)}${rokOfficeText('：', ': ')}${gone(item)} `, rokOfficeEl('u', null, rokOfficeText('去看看', 'Follow'))))) : null;
    })),
    rokOfficeEl('div', { className: 'rok-of__lead' },
      rokOfficeEl('button', { type: 'button', className: 'rok-of__round', 'aria-expanded': !state.folded, onClick: () => store.fold(!state.folded), title: foldLabel, 'aria-label': foldLabel }, rokOfficeIcon(ROK_OFFICE_ICONS.list)),
      focused ? rokOfficeEl('button', { type: 'button', className: 'rok-of__back', onClick: () => store.focus(null, room) }, rokOfficeIcon(ROK_OFFICE_ICONS.back), rokOfficeText('看全景', 'Whole room'))
        : rokOfficeEl('h1', null, roomName(room))),
    focused ? null : rokOfficeEl('div', { className: 'rok-of__head' },
      rokOfficeEl('p', null, summary),
      rooms.length < 2 ? null : rokOfficeEl('nav', { className: 'rok-of__rooms', 'aria-label': rokOfficeText('场所', 'Rooms') }, rooms.map(([id]) =>
        rokOfficeEl('button', { key: id, type: 'button', 'aria-pressed': id === room, onClick: () => store.show(id) }, rokOfficeEl('span', null, roomName(id)), rokOfficeEl('span', null, inRoom(id))))),
      gathers && bots.length ? rokOfficeEl('button', { type: 'button', className: 'rok-of__gather', 'aria-pressed': state.gathered, onClick: () => store.gather(!state.gathered) }, rokOfficeIcon(state.gathered ? ROK_OFFICE_ICONS.leave : ROK_OFFICE_ICONS.gather, { size: 16 }),
        state.gathered ? rokOfficeText('让大家自由活动', 'Let everyone go') : rooms.length < 2 ? rokOfficeText('都回工位', 'Everyone to their desk') : rokOfficeText('全部叫回办公室', 'Call everyone in')) : null,
      layout?.hidden.length ? rokOfficeEl('p', null, rokOfficeText(`另有 ${layout.hidden.length} 个没有座位，可在左侧列表打开`, `${layout.hidden.length} more without a seat; open them from the list`)) : null),
    focused ? null : rokOfficeEl('div', { className: 'rok-of__tools' },
      rokOfficeEl('button', { type: 'button', className: 'rok-of__add', onClick: () => store.create(), title: addLabel, 'aria-label': addLabel }, rokOfficeIcon(ROK_OFFICE_ICONS.plus), rokOfficeEl('span', null, addLabel)),
      styleName ? rokOfficeEl('button', { type: 'button', className: 'rok-of__round', onClick: () => store.setStyle(styles[(styles.indexOf(styleName) + 1) % styles.length][0]),
        title: rokOfficeText(`风格：${styleName[1]}`, `Style: ${styleName[2]}`), 'aria-label': rokOfficeText(`换风格，现在是${styleName[1]}`, `Change style, now ${styleName[2]}`) }, rokOfficeIcon(ROK_OFFICE_ICONS.style)) : null,
      rokOfficeEl('button', { type: 'button', className: 'rok-of__round', onClick: () => store.setNight(!night), 'aria-label': night ? rokOfficeText('切换到白天', 'Switch to day') : rokOfficeText('切换到夜晚', 'Switch to night') },
        rokOfficeIcon(night ? ROK_OFFICE_ICONS.sun : ROK_OFFICE_ICONS.moon)),
      rokOfficeEl('button', { type: 'button', className: 'rok-of__round', onClick: () => store.close(), 'aria-label': rokOfficeText('回到聊天', 'Back to chat') }, rokOfficeIcon(ROK_OFFICE_ICONS.close))),
    !focused && usage && !layout?.hide.includes('usage') ? rokOfficeEl('div', { className: 'rok-of__usage' },
      rokOfficeEl('span', { className: 'rok-of__num' }, rokOfficeEl('b', null, rokOfficeCount(usage.total)), rokOfficeEl('span', null, rokOfficeText('今日 Token', 'Tokens today'))),
      rokOfficeEl('span', { className: 'rok-of__num' }, rokOfficeEl('b', null, usage.requests), rokOfficeEl('span', null, rokOfficeText('今日请求', 'Requests today')))) : null,
    !focused && (waiting.length || working.length) && !layout?.hide.includes('waits') ? rokOfficeEl('div', { className: 'rok-of__side' }, !waiting.length ? null : rokOfficeEl('section', { className: 'rok-of__waits', 'aria-label': rokOfficeText('等你处理', 'Waiting for you') },
      rokOfficeEl('h2', null, rokOfficeText('等你处理', 'Waiting for you')),
      rokOfficeEl('div', null, waiting.map(agent => rokOfficeEl('button', { key: agent.id, type: 'button', onClick: () => store.visit(agent.id, 'talk') },
        rokOfficeEl('i', null), rokOfficeEl('span', null, N_(agent), rokOfficeEl('small', null, [rokOfficeNeed(agent), rokOfficeAgo(agent.pendingAction?.since)].filter(Boolean).join(rokOfficeText('，', ', ')))),
        rokOfficeIcon(ROK_OFFICE_ICONS.next, { size: 16 }))))),
      !working.length ? null : rokOfficeEl('section', { className: 'rok-of__waits', 'aria-label': rokOfficeText('正在做', 'In progress') },
        rokOfficeEl('h2', null, rokOfficeText('正在做', 'In progress')),
        rokOfficeEl('div', null, working.map(agent => rokOfficeEl('button', { key: agent.id, type: 'button', onClick: () => store.visit(agent.id, 'tasks') },
          rokOfficeEl('i', { 'data-kind': rokOfficeQueued(agent) ? 'queued' : 'busy' }), rokOfficeEl('span', null, N_(agent), rokOfficeEl('small', { title: rokOfficeDoing(agent) },
            [agent.activeProgress?.open > 1 ? rokOfficeText(`${agent.activeProgress.open} 个任务`, `${agent.activeProgress.open} tasks`) : null, rokOfficeDoing(agent) || rokOfficeText('工作中', 'Working')].filter(Boolean).join(rokOfficeText('，', ', ')))),
          rokOfficeIcon(ROK_OFFICE_ICONS.next, { size: 16 })))))) : null,
    focused && layout && (!drawer || state.drawer === 'look') ? rokOfficeEl(RokOfficeBar, { key: focused.id, agent: focused, status: status.get(focused.id), drawer: drawer ? state.drawer : false }) : null,
    drawer && state.drawer !== 'look' ? rokOfficeEl(RokOfficeTalk, { key: `talk-${focused.id}`, agent: focused, status: status.get(focused.id), tab: state.drawer, look: layout?.looks.get(focused.id) ?? null, face: dressed ? faces[focused.id] ?? null : null, engine })
      : drawer && layout && engine ? rokOfficeEl(RokOfficeDrawer, { key: `drawer-${focused.id}`, agent: focused, look: layout.looks.get(focused.id), engine, status: status.get(focused.id), roomName: layout.places.has(focused.id) ? roomName(room) : '', styles, style, face: dressed ? faces[focused.id] ?? null : null, dressed, closet, worn: Object.hasOwn(worn, focused.id) }) : null,
    closet && state.closet && bots.some(agent => agent.id === state.closet) ? rokOfficeEl(RokOfficeCloset, { key: `closet-${state.closet}`, agent: bots.find(agent => agent.id === state.closet), worn: Object.hasOwn(worn, state.closet) }) : null,
    state.creating ? rokOfficeEl(RokOfficeCreate, { key: 'create', agents: state.agents, engine, theme: style, dressed, closet }) : null);
}

/** The message field under a picked Bot; its answer shows over its head (rokOfficeReply). */
function RokOfficeBar({ agent, status, drawer }) {
  const store = rokOfficeStore(), { sendPrompt } = yx(), name = N_(agent), field = Z.useRef(null), more = Z.useRef(null), shown = Z.useRef(drawer);
  const [text, setText] = Z.useState(() => store.drafts.get(agent.id) ?? ''), [failed, setFailed] = Z.useState(false), [pending, setPending] = Z.useState(false);
  const write = value => { setText(value); if (value) store.drafts.set(agent.id, value); else store.drafts.delete(agent.id); };
  Z.useEffect(() => { field.current?.focus(); }, []);
  // Closing the drawer takes its focused button away; the button that opened it gets the focus.
  Z.useEffect(() => { if (shown.current && !drawer) more.current?.focus(); shown.current = drawer; }, [drawer]);
  Z.useLayoutEffect(() => {
    const element = field.current;
    element.style.height = '36px';
    element.style.height = `${Math.min(116, Math.max(36, element.scrollHeight))}px`;
  }, [text]);
  const send = async () => {
    const prompt = text.trim();
    if (!prompt || pending) return;
    setPending(true); setFailed(false);
    // Noted before sending: a quick answer may arrive before the call returns.
    store.sent(agent.id);
    try { await sendPrompt({ agentId: agent.id, prompt }); write(''); }
    catch (error) { console.warn('[rokbot] office:', error); store.hush(agent.id); setFailed(true); }
    finally { setPending(false); field.current?.focus(); }
  };
  const details = rokOfficeText('换装和更多', 'Outfit and more'), rpg = rokOfficeSkin(store.getSnapshot().skin) === 'rpg';
  return rokOfficeEl('div', { className: 'rok-of__bar', role: 'group', 'aria-label': name },
    failed ? rokOfficeEl('span', { className: 'rok-of__note', role: 'alert', 'data-error': '' }, rokOfficeText('没有发出去，请重试。', 'Not sent. Try again.')) : null,
    status === 'wait' && (!drawer || drawer === 'look') ? rokOfficeEl('div', { className: 'rok-of__need' }, rokOfficeEl('span', null, rokOfficeNeed(agent)),
      rokOfficeEl('button', { type: 'button', 'aria-expanded': false, onClick: () => store.setDrawer('talk') }, rokOfficeText('去处理', 'Respond'))) : null,
    (!drawer || drawer === 'look') && (status === 'busy' || rokOfficeQueued(agent) || agent.activeProgress?.open > 0) ? rokOfficeEl('button', { type: 'button', className: 'rok-of__doing', onClick: () => store.setDrawer('tasks') },
      rokOfficeEl('span', null, rokOfficeQueued(agent) ? rokOfficeDoing(agent) : rokOfficeText('正在做：', 'Working on: ') + (rokOfficeDoing(agent) || rokOfficeText('你交代的事', 'what you asked for'))),
      agent.activeProgress?.open > 0 ? rokOfficeEl('small', null, rokOfficeText(`${agent.activeProgress.open} 个任务`, `${agent.activeProgress.open} tasks`)) : null, rokOfficeIcon(ROK_OFFICE_ICONS.next, { size: 16 })) : null,
    rokOfficeEl('div', { className: 'rok-of__send' },
      rokOfficeEl('textarea', { ref: field, rows: 1, value: text, 'aria-label': rokOfficeText(`发消息给${name}`, `Message ${name}`), placeholder: rokOfficeText(`发消息给${rokOfficeCut(name, 16)}`, `Message ${rokOfficeCut(name, 16)}`), onChange: event => write(event.target.value),
        onKeyDown: event => { if (event.key === 'Enter' && !event.shiftKey && !event.nativeEvent.isComposing) { event.preventDefault(); void send(); } } }),
      rokOfficeEl('button', { ref: more, type: 'button', className: 'rok-of__more', 'aria-expanded': drawer === 'look', title: details, 'aria-label': details, onClick: () => store.setDrawer(drawer === 'look' ? false : 'look') }, rokOfficeIcon(ROK_OFFICE_ICONS.more, { width: 3 })),
      rokOfficeEl('button', { type: 'button', className: 'rok-of__go', 'aria-label': rokOfficeText('发送', 'Send'), disabled: !text.trim() || pending, onClick: () => void send() }, rokOfficeIcon(ROK_OFFICE_ICONS.send, { width: 2 }),
        rpg ? rokOfficeEl('span', { className: 'rok-of__label', 'aria-hidden': true }, rokOfficeText('发送', 'Send')) : null)));
}

/**
 * The conversation without leaving the office, drawn with the official components: a card (question,
 * approval, form, permission) keeps its own buttons and checks and stands below what led to it.
 * The second tab lists the Bot's tasks.
 */
function RokOfficeTalk({ agent, status, tab, look = null, engine = null, face: photo = null }) {
  const store = rokOfficeStore(), client = wf(), name = N_(agent), waiting = status === 'wait', waited = Z.useRef(waiting), open = agent.activeProgress?.open ?? 0;
  const rpg = rokOfficeSkin(store.getSnapshot().skin) === 'rpg', face = Z.useRef(null);
  // The game window shows the Bot of the scene in a frame next to its name.
  Z.useEffect(() => { if (rpg && face.current && look && (engine || photo)) rokOfficePaintFace(face.current, photo, engine, { ...look, sk: `face|${look.id}|${look.color}|${look.shape}|${look.wear.hat}|${look.wear.kind}` }); });
  // Answered: what the Bot says next also shows over its head, as after a message from the field.
  Z.useEffect(() => { if (waited.current && !waiting) store.sent(agent.id); waited.current = waiting; }, [waiting]);
  // As in the chat, what is on view counts as read.
  Z.useEffect(() => { if (tab === 'talk') try { Promise.resolve(client.roster.markAgentRead?.(agent.id)).catch(() => {}); } catch {} }, [client, agent.id, agent.lastMessageId, tab]);
  const tabs = [['talk', rokOfficeText('对话', 'Chat')], ['tasks', open ? rokOfficeText(`任务 ${open}`, `Tasks ${open}`) : rokOfficeText('任务', 'Tasks')]];
  const state = waiting ? [rokOfficeNeed(agent), rokOfficeAgo(agent.pendingAction?.since)].filter(Boolean).join(rokOfficeText('，', ', '))
    : rokOfficeQueued(agent) ? rokOfficeDoing(agent) : status === 'busy' ? rokOfficeText('工作中', 'Working') : rokOfficeText('空闲', 'Idle');
  return rokOfficeEl('section', { className: 'rok-of__drawer', 'aria-label': name },
    rokOfficeEl('div', { className: 'rok-of__title' },
      rpg ? rokOfficeEl('span', { className: 'rok-of__pf', 'aria-hidden': true }, rokOfficeEl('canvas', { ref: face, width: 44, height: 52 })) : null,
      rokOfficeEl('h2', null, name, rokOfficeEl('small', { role: 'status' }, rpg ? rokOfficeEl('i', { className: 'rok-of__dot', 'data-kind': waiting ? 'wait' : status === 'busy' || rokOfficeQueued(agent) ? 'busy' : 'idle', 'aria-hidden': true }) : null, state)),
      rokOfficeEl('button', { type: 'button', className: 'rok-of__full', onClick: () => store.openChat(agent.id) }, rokOfficeText('完整对话', 'Full chat')),
      rokOfficeEl('button', { type: 'button', 'aria-label': rokOfficeText('收起', 'Close'), onClick: () => store.setDrawer(false) }, rokOfficeIcon(ROK_OFFICE_ICONS.close))),
    rokOfficeEl('div', { className: 'rok-of__tabs', role: 'tablist' }, tabs.map(([id, label]) => rokOfficeEl('button', { key: id, type: 'button', role: 'tab', 'aria-selected': id === tab, onClick: () => store.setDrawer(id) }, label))),
    tab === 'tasks' ? rokOfficeEl(RokOfficeTasks, { agent, status }) : rokOfficeEl(RokOfficeMessages, { agent }),
    rokOfficeEl(RokOfficeBar, { agent, status, drawer: tab }));
}

function RokOfficeMessages({ agent }) {
  const store = rokOfficeStore(), client = wf(), name = N_(agent), asked = agent.pendingAction?.entryId ?? null, box = Z.useRef(null), inner = Z.useRef(null), stick = Z.useRef(true);
  const snapshots = Z.useMemo(() => client.transcript.snapshotsFor(agent.id, { sessionId: '' }), [client, agent.id]);
  const talk = Z.useSyncExternalStore(snapshots.subscribe, snapshots.get, snapshots.get), entries = talk.entries;
  Z.useEffect(() => {
    const release = client.transcript.retain(agent.id, { sessionId: '' });
    client.transcript.load(agent.id, { sessionId: '', background: true });
    return release;
  }, [client, agent.id]);
  // The end stays on view while messages arrive and cards grow, until the user scrolls up.
  Z.useEffect(() => {
    const follow = () => { if (stick.current && box.current) box.current.scrollTop = box.current.scrollHeight; };
    const observer = new ResizeObserver(follow);
    observer.observe(inner.current); observer.observe(box.current);
    return () => observer.disconnect();
  }, []);
  const chat = () => store.openChat(agent.id), none = () => {};
  const interactions = Z.useMemo(() => ({ agentId: agent.id, agentName: name, isReadOnly: false, canReply: false, onReply: none, scrollToEntry: chat, revealEntry: chat,
    openAutomations: chat, openPane: chat, openAgentExchange: chat, selectAgent: id => store.openChat(id ?? agent.id), agentActions: { openProfile: chat, copyConversationId: none } }), [agent.id, name]);
  const lookup = Z.useMemo(() => ({ resolveEntry: id => entries.find(item => item.id === id), isEntryInScope: id => entries.some(item => item.id === id) }), [entries]);
  const recent = Z.useMemo(() => rokOfficeRecent(entries, asked), [entries, asked]), loaded = talk.loadState === 'ready' || talk.failure != null;
  const missing = asked !== null && loaded && !recent.rows.some(row => row.entry.id === asked), hint = text => rokOfficeEl('p', { className: 'rok-of__hint' }, text);
  // The game window puts a name plate on every message, as in a dialogue of a game.
  const plates = rokOfficeSkin(store.getSnapshot().skin) === 'rpg';
  return rokOfficeEl('div', { ref: box, className: 'rok-of__card', tabIndex: 0, role: 'log', 'aria-label': rokOfficeText(`和${name}的对话`, `Chat with ${name}`), onScroll: event => { const at = event.currentTarget; stick.current = at.scrollHeight - at.scrollTop - at.clientHeight < 48; } },
    rokOfficeEl('div', { ref: inner },
      recent.start > 0 ? hint(rokOfficeText('更早的内容在完整对话里。', 'Earlier messages are in the full chat.')) : null,
      !recent.rows.length ? hint(loaded ? rokOfficeText('还没有消息。', 'No messages yet.') : rokOfficeText('正在读取…', 'Loading…')) : null,
      rokOfficeEl(e1, { cards: Kyn }, rokOfficeEl(Pb, { interactions, lookup }, rokOfficeEl(ex, { entries }, rokOfficeEl(L1, { agentId: agent.id, entries, findEnabled: false },
        recent.rows.map(({ entry, isStale }) => {
          const from = plates && entry.id !== asked ? rokOfficeFrom(entry) : null;
          return rokOfficeEl('div', { key: entry.id, className: 'rok-of__row', 'data-asked': entry.id === asked ? '' : undefined, 'data-from': from ?? undefined },
            from ? rokOfficeEl('span', { className: 'rok-of__np', 'aria-hidden': true }, from === 'user' ? rokOfficeText('你', 'You') : rokOfficeCut(String(name ?? ''), 16)) : null,
            entry.id === asked ? rokOfficeEl('strong', null, rokOfficeNeed(agent)) : null,
            rokOfficeEl(rokOfficeGuard(), { fallback: hint(rokOfficeText('这一项要在完整对话里查看。', 'This one has to be opened in the full chat.')) },
              rokOfficeEl(Z.Suspense, { fallback: null }, rokOfficeEl(s1, { entry, adjacency: r1, isStale, isKeyboardTarget: false }))));
        }))))),
      missing ? hint(rokOfficeText('等你处理的那一项要在完整对话里打开。', 'What needs your attention has to be opened in the full chat.')) : null));
}

const ROK_OFFICE_STEPS = { queued: [1, '排队中', 'Queued'], in_progress: [2, '进行中', 'In progress'], for_review: [3, '待确认', 'Needs review'], done: [4, '已完成', 'Done'] };

function rokOfficeSpan(ms) {
  const minutes = Math.floor(Math.max(0, Number(ms) || 0) / 60000);
  if (minutes < 1) return rokOfficeText('不到 1 分钟', 'under 1 min');
  return minutes < 60 ? rokOfficeText(`${minutes} 分钟`, `${minutes} min`) : rokOfficeText(`${Math.floor(minutes / 60)} 小时 ${minutes % 60} 分`, `${Math.floor(minutes / 60)} h ${minutes % 60} min`);
}

/** The task snapshot of a Bot from the Host, kept current; undefined while loading, null without one. */
function RokUseOfficeTasks(agentId) {
  const [snapshot, setSnapshot] = Z.useState(undefined);
  Z.useEffect(() => {
    const api = globalThis.window?.localBot;
    if (typeof api?.tasksGet !== 'function') { setSnapshot(null); return undefined; }
    let alive = true;
    const load = () => Promise.resolve(api.tasksGet(agentId)).then(result => { if (alive) setSnapshot(result?.snapshot ?? null); }, () => { if (alive) setSnapshot(previous => previous ?? null); });
    void load();
    const off = api.onTaskProgress?.(payload => { if (alive && payload?.agentId === agentId && payload.snapshot) setSnapshot(payload.snapshot); });
    // Elapsed times move on even when nothing is reported.
    const timer = setInterval(() => { if (!globalThis.document.hidden) void load(); }, 15000);
    return () => { alive = false; clearInterval(timer); if (typeof off === 'function') off(); };
  }, [agentId]);
  return snapshot;
}

/** What the Bot has on its list and how far each item is: the steps it reports, not a percentage. */
function RokOfficeTasks({ agent, status }) {
  const snapshot = RokUseOfficeTasks(agent.id), { stop, note, pending } = RokUseOfficeStop(agent), list = value => (Array.isArray(value) ? value : []);
  const tasks = list(snapshot?.tasks), done = list(snapshot?.recentDone), workers = list(snapshot?.workers).filter(worker => worker?.status === 'running' && worker.kind !== 'turn');
  const active = status === 'busy' || rokOfficeQueued(agent), rpg = rokOfficeSkin(rokOfficeStore().getSnapshot().skin) === 'rpg';
  // The game window ticks items off a list; a mark before each item tells done, at work and waiting.
  const mark = rpg ? rokOfficeEl('i', { className: 'rok-of__mk', 'aria-hidden': true }) : null;
  const row = task => {
    const [step, zh, en] = ROK_OFFICE_STEPS[task.status] ?? ROK_OFFICE_STEPS.queued;
    return rokOfficeEl('li', { key: task.key ?? task.title, 'data-state': task.status }, mark, task.title,
      rokOfficeEl('div', { className: 'rok-of__steps', 'data-state': task.status, 'aria-hidden': true }, [1, 2, 3, 4].map(index => rokOfficeEl('i', { key: index, 'data-on': index <= step ? '' : undefined }))),
      rokOfficeEl('small', null, [rokOfficeText(zh, en), rokOfficeAgo(task.updatedAtMs) && rokOfficeText(`${rokOfficeAgo(task.updatedAtMs)}更新`, `updated ${rokOfficeAgo(task.updatedAtMs)}`)].filter(Boolean).join(rokOfficeText('，', ', '))),
      task.notes ? rokOfficeEl('p', null, rokOfficeCut(String(task.notes), 160)) : null);
  };
  const part = (title, content) => rokOfficeEl('section', { key: title }, rokOfficeEl('h3', null, title), content);
  return rokOfficeEl('div', { className: 'rok-of__tasks', role: 'tabpanel', tabIndex: 0 },
    snapshot === undefined ? rokOfficeEl('p', null, rokOfficeText('正在读取…', 'Loading…'))
      : !tasks.length && !done.length && !workers.length ? rokOfficeEl('p', null, active ? rokOfficeText('正在处理，还没有列出任务。', 'At work; no tasks listed yet.') : rokOfficeText('现在没有任务。', 'No tasks right now.')) : null,
    rokOfficeQueued(agent) ? rokOfficeEl('p', { 'data-warn': '' }, rokOfficeDoing(agent)) : null,
    // How far the list of today is, only where the Host told both what is open and what is done.
    rpg && snapshot && (tasks.length || done.length) ? rokOfficeEl('div', { className: 'rok-of__exp' },
      rokOfficeEl('b', { 'aria-hidden': true }, rokOfficeEl('i', { style: { width: `${Math.round(done.length / (tasks.length + done.length) * 100)}%` } })),
      rokOfficeEl('span', null, rokOfficeText(`做完 ${done.length} 步，共 ${tasks.length + done.length} 步`, `${done.length} of ${tasks.length + done.length} steps done`))) : null,
    tasks.length ? part(rokOfficeText(`任务：${tasks.length} 个未完成${done.length ? `，今天完成 ${done.length} 个` : ''}`, `Tasks: ${tasks.length} open${done.length ? `, ${done.length} done today` : ''}`), rokOfficeEl('ul', null, tasks.map(row))) : null,
    workers.length ? part(rokOfficeText('后台进行', 'In the background'), rokOfficeEl('ul', null, workers.map(worker => rokOfficeEl('li', { key: worker.workId ?? worker.title, 'data-state': 'in_progress' }, mark, worker.title,
      worker.lastActivity ? rokOfficeEl('p', null, rokOfficeCut(String(worker.lastActivity), 160)) : null,
      rokOfficeEl('small', worker.stalled ? { 'data-warn': '' } : null, worker.stalled ? rokOfficeText(`已经 ${rokOfficeSpan(Date.now() - worker.lastProgressAtMs)}没有进展`, `No progress for ${rokOfficeSpan(Date.now() - worker.lastProgressAtMs)}`) : rokOfficeText(`已进行 ${rokOfficeSpan(worker.elapsedMs)}`, `Running for ${rokOfficeSpan(worker.elapsedMs)}`)))))) : null,
    done.length ? part(rokOfficeText('今天完成', 'Done today'), rokOfficeEl('ul', null, done.map(row))) : null,
    active ? rokOfficeEl('button', { type: 'button', className: 'rok-of__stop', disabled: pending, onClick: () => void stop() }, rokOfficeText('停止任务', 'Stop')) : null,
    note ? rokOfficeEl('p', { role: note.error ? 'alert' : 'status', ...(note.error ? { 'data-warn': '' } : {}) }, note.text) : null);
}

// As the official "stop everything" does: every running conversation of this Bot.
function RokUseOfficeStop(agent) {
  const client = wf(), [note, setNote] = Z.useState(null), [pending, setPending] = Z.useState(false);
  const stop = async () => {
    const sessions = agent.runningSessionIds ?? [];
    setPending(true); setNote(null);
    try {
      await Promise.all((sessions.length ? sessions : [undefined]).map(sessionId => client.roster.interruptAgentRun({ agentId: agent.id, ...(sessionId === undefined ? {} : { sessionId }) })));
      setNote({ text: rokOfficeText('已要求停止', 'Asked to stop') });
    } catch (error) {
      console.warn('[rokbot] office:', error);
      setNote({ text: rokOfficeText('没能停止，请在对话里重试。', 'Could not stop it. Try again in the chat.'), error: true });
    } finally { setPending(false); }
  };
  return { stop, note, pending };
}

/** A card that cannot be drawn here must not take the office down; the full chat still has it. */
let rokOfficeGuardClass = null;
function rokOfficeGuard() {
  return rokOfficeGuardClass ??= class RokOfficeGuard extends Z.Component {
    constructor(props) { super(props); this.state = { failed: false }; }
    static getDerivedStateFromError() { return { failed: true }; }
    componentDidCatch(error) { console.warn('[rokbot] office card:', error); }
    render() { return this.state.failed ? this.props.fallback : this.props.children; }
  };
}

/** Opened by "…" of the message field: the Bot up close, its outfit, its chat and stopping it. */
function RokOfficeDrawer({ agent, look, engine, status, roomName, styles, style, face: photo = null, dressed = false, closet = false, worn = false }) {
  const store = rokOfficeStore(), name = N_(agent), face = Z.useRef(null), close = Z.useRef(null);
  const { stop, note, pending } = RokUseOfficeStop(agent);
  Z.useEffect(() => { close.current?.focus(); }, []);
  const [undoing, setUndoing] = Z.useState(false), [failed, setFailed] = Z.useState(false);
  const undress = async () => {
    setUndoing(true); setFailed(false);
    try { await globalThis.window.localBot.officeUndress(agent.id); store.dressed(); }
    catch (error) { console.warn('[rokbot] office look:', error); setFailed(true); }
    finally { setUndoing(false); }
  };
  Z.useEffect(() => { rokOfficePaintFace(face.current, photo, engine, { ...look, sk: `face|${look.id}|${look.color}|${look.shape}|${look.wear.hat}|${look.wear.kind}` }); });
  const chips = (label, list, current, choose) => rokOfficeEl('div', { role: 'group', 'aria-label': label }, rokOfficeEl('h3', null, label),
    rokOfficeEl('div', { className: 'rok-of__chips' }, list.map(([id, zh, en]) => rokOfficeEl('button', { key: id || 'none', type: 'button', 'aria-pressed': id === current, onClick: () => choose(id) }, rokOfficeText(zh, en)))));
  const duties = rokOfficeDuties(agent.description);
  return rokOfficeEl('section', { className: 'rok-of__drawer', 'aria-label': name },
    rokOfficeEl('div', { className: 'rok-of__face', style: { background: photo ? `rgb(${photo.data.slice(0, 3).join(' ')})` : `${look.color}33` } },
      rokOfficeEl('canvas', { ref: face, width: 44, height: 52, 'aria-hidden': true }),
      rokOfficeEl('button', { ref: close, type: 'button', 'aria-label': rokOfficeText('收起', 'Close details'), onClick: () => store.setDrawer(false) }, rokOfficeIcon(ROK_OFFICE_ICONS.close))),
    rokOfficeEl('div', { className: 'rok-of__body' },
      rokOfficeEl('div', null, rokOfficeEl('h2', null, name, rokOfficeLearning(agent) ? rokOfficeEl('span', { className: 'rok-of__tag' }, rokOfficeText('学习中', 'Learning')) : null),
        rokOfficeEl('p', null, [agent.title, roomName ? rokOfficeText(`现在在${roomName}`, `In the ${roomName.toLowerCase()}`) : ''].filter(Boolean).join(rokOfficeText('，', ', ')))),
      // Read only, as on the profile page: what it can do is changed by telling it.
      rokOfficeEl('div', null, rokOfficeEl('h3', null, rokOfficeText('我会做的事', 'What I can do')),
        duties.length ? rokOfficeEl('ul', { className: 'rok-of__duties' }, duties.map((item, index) => rokOfficeEl('li', { key: index }, item)))
          : rokOfficeEl('p', null, rokOfficeText('还在学，学完会列在这里', 'Still learning. It will be listed here once learned'))),
      dressed ? null : chips(rokOfficeText('帽子', 'Hat'), ROK_OFFICE_HATS, look.wear.hat, hat => store.dress(agent.id, { hat })),
      dressed ? null : chips(rokOfficeText('衣服', 'Clothes'), ROK_OFFICE_CLOTHES, look.wear.kind, cloth => store.dress(agent.id, { cloth })),
      closet ? rokOfficeEl('div', null, rokOfficeEl('h3', null, rokOfficeText('形象', 'Looks')), rokOfficeEl('div', { className: 'rok-of__wear' },
        rokOfficeEl('button', { type: 'button', onClick: () => store.wardrobe(agent.id) }, rokOfficeText('换个样子', 'Change looks')),
        worn ? rokOfficeEl('button', { type: 'button', disabled: undoing, onClick: () => void undress() }, rokOfficeText('用回自动搭配', 'Back to automatic')) : null),
        failed ? rokOfficeEl('p', { role: 'alert' }, rokOfficeText('没能改回去，请重试。', 'Could not change it. Try again.')) : null) : null,
      // For the whole office, not this Bot: who everyone is drawn as, and how the dialog, its cards
      // and the words over the heads look and where the dialog stands.
      styles.length > 1 ? chips(rokOfficeText('人物主题', 'Character theme'), styles, style, id => store.setStyle(id)) : null,
      chips(rokOfficeText('对话框样式', 'Dialog style'), ROK_OFFICE_SKINS, rokOfficeSkin(store.getSnapshot().skin), skin => store.setSkin(skin)),
      chips(rokOfficeText('对话框位置', 'Dialog side'), ROK_OFFICE_SIDES, rokOfficeSide(store.getSnapshot().side), side => store.setSide(side)),
      rokOfficeEl('p', null, dressed ? rokOfficeText('形象大家看到的都一样，其他设置只保存在这台电脑上。', 'Everyone sees the same looks. The other settings are kept on this computer only.')
        : rokOfficeText('只保存在这台电脑上。在健身房里会换成运动服。', 'Kept on this computer only. In the gym everyone wears sportswear.')),
      note ? rokOfficeEl('span', { className: 'rok-of__note', role: note.error ? 'alert' : 'status', 'data-error': note.error ? '' : undefined }, note.text) : null),
    rokOfficeEl('div', { className: 'rok-of__acts' },
      rokOfficeEl('button', { type: 'button', onClick: () => store.setDrawer('talk') }, rokOfficeText('看对话', 'Show chat')),
      status === 'busy' || rokOfficeQueued(agent) ? rokOfficeEl('button', { type: 'button', disabled: pending, onClick: () => void stop() }, rokOfficeText('停止任务', 'Stop')) : null));
}
