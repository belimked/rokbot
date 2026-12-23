// --- The rendered office: style 'yanlin' ----------------------------------------------------------
// One floor for everyone instead of a drawn room per view: a picture of the building, its distances
// pixel by pixel, and people who walk between fifteen places. The artwork comes from the Host's
// office pack (tools/office-pack.mjs) and is not part of this repository; without a pack this file is
// not served and the drawn styles of scene.js are all there is.
//
//   OfficeWorld.plan(nav, bots, { fixed, now })   who goes where; pure, tested in node
//   OfficeWorld.looks(bots, ids, fixed)           which person stands for which Bot
//   OfficeWorld.mount(canvas, pack, options)      -> { set, stop }
//
// Coordinates: metres on the floor, x to the lower right (0-46), y to the upper right (0-34).
// Pixels are those of the 3108x2080 picture, twice the size it is meant to be seen at.
export const OfficeWorld = (() => {
  const PX = 52.678, UP = PX * Math.cos(35.26 * Math.PI / 180), SIN = 0.57729, FLAT = 0.57738, CELL = 200, FOOT = 132.26;
  /** Floor point -> pixel of the picture. */
  const toPixel = (x, y) => [1554 + (x - 23 + y - 17) * 37.2489, 1040 + (x - 23 - (y - 17)) * 21.5034 + 43.014];
  /** Metres from the camera to a point `z` above the floor. */
  const distance = (x, y, z = 0) => 90 - ((x - 23) * FLAT - (y - 17) * FLAT + (z - 1) * SIN);
  const hash = text => { let h = 2166136261; for (const c of String(text)) h = Math.imul(h ^ c.codePointAt(0), 16777619); return h >>> 0; };

  // ---- Paths: four directions, because people are drawn in four ------------------------------------
  const STEPS = [['E', 1, 0], ['S', 0, -1], ['W', -1, 0], ['N', 0, 1]];
  const open = (nav, c, r) => (c < 0 || r < 0 || c >= nav.cols || r >= nav.rows ? 0 : Number(nav.grid[r][c]));
  const cellOf = (nav, x, y) => [Math.floor(x / nav.cell), Math.floor(y / nav.cell)];
  const centre = (nav, [c, r]) => [(c + 0.5) * nav.cell, (r + 0.5) * nav.cell];
  /** The closest cell one can stand on. */
  function nearest(nav, x, y) {
    const [c, r] = cellOf(nav, x, y);
    for (let d = 0; d < 30; d++) {
      let best = null, least = Infinity;
      for (let i = -d; i <= d; i++) for (let j = -d; j <= d; j++) {
        if (Math.max(Math.abs(i), Math.abs(j)) !== d || !open(nav, c + i, r + j)) continue;
        const [u, v] = centre(nav, [c + i, r + j]), far = Math.hypot(u - x, v - y);
        if (far < least) { least = far; best = [c + i, r + j]; }
      }
      if (best) return best;
    }
    return null;
  }
  /** Corners of the way from cell to cell as [{ x, y, dir }]; null when there is none. Turns and walking along walls cost extra. */
  function route(nav, from, to) {
    const { cols, rows } = nav;
    if (!from || !to || !open(nav, ...from) || !open(nav, ...to)) return null;
    const size = cols * rows * 4, cost = new Float64Array(size).fill(Infinity), back = new Int32Array(size).fill(-1), done = new Uint8Array(size), heap = [];
    const push = (f, s) => { let i = heap.push([f, s]) - 1; while (i) { const p = (i - 1) >> 1; if (heap[p][0] <= heap[i][0]) break; [heap[p], heap[i]] = [heap[i], heap[p]]; i = p; } };
    const pop = () => {
      const top = heap[0], last = heap.pop();
      if (heap.length) { heap[0] = last; for (let i = 0; ;) { let m = i; for (const k of [2 * i + 1, 2 * i + 2]) if (k < heap.length && heap[k][0] < heap[m][0]) m = k; if (m === i) break; [heap[m], heap[i]] = [heap[i], heap[m]]; i = m; } }
      return top[1];
    };
    const left = (c, r) => Math.abs(c - to[0]) + Math.abs(r - to[1]), start = from[1] * cols + from[0];
    for (let d = 0; d < 4; d++) { cost[start * 4 + d] = 0; push(left(...from), start * 4 + d); }
    let end = -1;
    while (heap.length) {
      const s = pop();
      if (done[s]) continue;
      done[s] = 1;
      const cell = s >> 2, c = cell % cols, r = (cell - c) / cols;
      if (c === to[0] && r === to[1]) { end = s; break; }
      for (let k = 0; k < 4; k++) {
        const nc = c + STEPS[k][1], nr = r + STEPS[k][2], kind = open(nav, nc, nr);
        if (!kind) continue;
        const next = (nr * cols + nc) * 4 + k, value = cost[s] + (kind === 2 ? 2.5 : 1) + (k === (s & 3) || cell === start ? 0 : 6);
        if (value < cost[next]) { cost[next] = value; back[next] = s; push(value + left(nc, nr), next); }
      }
    }
    if (end < 0) return null;
    const states = [];
    for (let s = end; s >= 0; s = back[s]) states.push(s);
    const path = [];
    for (const [i, s] of states.reverse().entries()) {
      const cell = s >> 2, c = cell % cols, [x, y] = centre(nav, [c, (cell - c) / cols]), dir = STEPS[s & 3][0], last = path.at(-1);
      if (!i) path.push({ x, y, dir: null }); else if (last.dir === dir) { last.x = x; last.y = y; } else path.push({ x, y, dir });
    }
    path[0].dir = path[1]?.dir ?? 'S';
    return path;
  }

  // ---- Who goes where ------------------------------------------------------------------------------
  // There is one room, the whole floor: everybody is in view and nobody is ever "elsewhere".
  const ROOM = 'office';
  // Where people without work spend their time. [x0, x1, y0, y1]
  const PARTS = { library: [1, 12.8, 11, 18.6], lounge: [1.2, 8.6, 0.6, 8.6], games: [12.4, 23, 1.2, 8.4], gym: [24, 33.6, 2.6, 7.8], garden: [35.2, 44.6, 2.4, 9], atrium: [13.6, 34, 10.6, 20.2] };
  // The client knows a room for every idle Bot, from the drawn styles; here it is the part it starts from.
  const HOMES = { library: ['library', 'lounge'], gym: ['games', 'gym'], roof: ['garden', 'atrium'] };
  // Seats of the pack: 0-15 desks, 16 the assistant's, 17 the boss's. Those facing the viewer first, one island after the other.
  const DESKS = [0, 8, 4, 12, 2, 10, 6, 14, 3, 11, 7, 15, 1, 9, 5, 13], ASSISTANT = 16, BOSS = 17;
  // In front of the boss's desk: Bots waiting for the user.
  const WAITING = [[4.3, 28.3], [2.7, 28.3], [5.9, 28.3], [1.3, 28.3], [7.3, 28.3], [2.1, 26.7], [3.3, 26.5]];
  const DOOR = [44.5, 15.3]; // the mat of the entrance
  // A Bot without a message for this long dozes off at its desk; the others stay up and about.
  const DOZE_MS = 2 * 60 * 60 * 1000, DOZERS = 4;

  const spotsOf = new WeakMap();
  /** Places to stand in a part of the floor, over a step apart, in an order that spreads people out. */
  function spots(nav, part) {
    if (!spotsOf.has(nav)) spotsOf.set(nav, {});
    const known = spotsOf.get(nav);
    if (known[part]) return known[part];
    const [x0, x1, y0, y1] = PARTS[part], cells = [];
    for (let r = Math.ceil(y0 / nav.cell); r * nav.cell < y1; r++) for (let c = Math.ceil(x0 / nav.cell); c * nav.cell < x1; c++) {
      let free = true;
      for (let i = -1; i <= 1 && free; i++) for (let j = -1; j <= 1 && free; j++) free = open(nav, c + i, r + j) === 1;
      if (free) cells.push([c, r]);
    }
    cells.sort((a, b) => hash(`${a}`) - hash(`${b}`));
    const list = [];
    for (const cell of cells) {
      const [x, y] = centre(nav, cell);
      if (list.every(other => Math.hypot(other[0] - x, other[1] - y) > 1.5)) list.push([x, y]);
    }
    return (known[part] = list);
  }

  /**
   * bots: as for officePlaces() of scene.js, in a stable order; `fixed` are the system assistants.
   * -> Map(id -> { kind: 'seat', seat, act } | { kind: 'stand', x, y, face } | { kind: 'roam', part, x, y }), each with `mood` and `arriving`.
   */
  function plan(nav, bots, { fixed = [], now = Date.now() } = {}) {
    const goals = new Map(), taken = new Set(), here = {};
    const assistant = bots.find(bot => fixed.includes(bot.id)), staff = bots.filter(bot => bot !== assistant);
    const give = (bot, goal, mood = null) => goals.set(bot.id, { ...goal, mood, arriving: bot.arriving === true });
    const seat = (bot, index, act, mood) => { taken.add(index); give(bot, { kind: 'seat', seat: index, act }, mood); };
    const roam = (bot, part) => {
      const list = spots(nav, part), n = (here[part] = (here[part] ?? -1) + 1), [x, y] = list[n % list.length];
      give(bot, { kind: 'roam', part, x, y });
    };
    // A desk of one's own by the place in the list, else the next free one.
    const own = bot => DESKS[staff.indexOf(bot) % DESKS.length];
    const desks = (list, act, mood) => {
      const later = list.filter(bot => { if (taken.has(own(bot))) return true; seat(bot, own(bot), act(bot), mood(bot)); return false; });
      return later.filter(bot => { const free = DESKS.find(index => !taken.has(index)); if (free === undefined) return true; seat(bot, free, act(bot), mood(bot)); return false; });
    };
    const waits = bot => bot.status === 'wait', done = bot => bot.done && bot.status === 'idle', working = bot => bot.status === 'busy' || done(bot);
    if (assistant && !waits(assistant)) seat(assistant, ASSISTANT, assistant.status === 'busy' ? 'type' : 'still', done(assistant) ? 'done' : null);
    for (const bot of desks(staff.filter(working), bot => (bot.status === 'busy' ? 'type' : 'still'), bot => (done(bot) ? 'done' : null))) roam(bot, 'atrium');
    let line = 0;
    for (const bot of bots.filter(waits)) {
      const place = WAITING[line++];
      if (place) { const [x, y] = centre(nav, nearest(nav, ...place)); give(bot, { kind: 'stand', x, y, face: 'S' }, 'alert'); }
      else { roam(bot, 'atrium'); goals.get(bot.id).mood = 'alert'; }
    }
    const rest = staff.filter(bot => !goals.has(bot.id)), called = rest.filter(bot => bot.home === 'office');
    for (const bot of desks(called, () => 'still', () => null)) roam(bot, 'atrium');
    const tired = rest.filter(bot => !called.includes(bot) && !bot.arriving && bot.lastAt > 0 && now - bot.lastAt > DOZE_MS).sort((a, b) => a.lastAt - b.lastAt).slice(0, DOZERS);
    desks(staff.filter(bot => tired.includes(bot)), () => 'sleep', () => 'sleep');
    for (const bot of rest) if (!goals.has(bot.id)) { const parts = Object.hasOwn(HOMES, bot.home) ? HOMES[bot.home] : Object.keys(PARTS); roam(bot, parts[hash(bot.id) % parts.length]); }
    return goals;
  }

  /** The answer the client expects to 'places' (officePlaces of scene.js). */
  function places(nav, goals) {
    return new Map([...goals].map(([id, goal]) => {
      const { x, y } = goal.kind === 'seat' ? nav.seats[goal.seat] : goal;
      return [id, { room: ROOM, spot: { x: Math.round(x * 100) / 100, y: Math.round(y * 100) / 100, dir: 1, pose: goal.act === 'type' ? 'type' : 'idle', ...(goal.arriving ? { once: 1 } : {}) } }];
    }));
  }

  // ---- Who looks like whom -------------------------------------------------------------------------
  // First match wins, the name before the position: what people do decides how they look.
  const JOBS = [
    ['mail', /邮件|邮箱|mail/i], ['video', /视频|剪辑|拍摄|video/i], ['social', /社媒|社交|小红书|抖音|公众号|social/i], ['content', /内容|文案|写作|编辑|翻译|content|copywrit/i],
    ['brand', /品牌|brand/i], ['sales', /销售|业务|外贸|客户|sales/i], ['ads', /营销|推广|广告|投放|市场部|运营|marketing|growth/i], ['research', /研究|调研|分析|情报|research|analy/i],
    ['builder', /机械|工程|结构|施工|制造|图纸|出图|\bcad\b|engineer|mechanic/i], ['artsy', /设计|绘图|画|美工|design|draw/i], ['scholar', /知识|资料|文档|法务|数据|培训|knowledge|\bdocs?\b|data|legal/i],
    ['neat', /财务|会计|行政|人事|文员|跟单|经理|finance|account/i], ['street', /网页|网站|前端|开发|代码|编程|程序|web|code|develop/i], ['outdoor', /物流|采购|快递|仓库|旅行|logistic|purchas/i],
    ['fresh', /助理|助手|秘书|日程|客服|assistant|support|secretary/i],
  ];
  /** Map(id -> look); nobody looks like somebody else while there are people left. */
  function looks(bots, ids, fixed = []) {
    const given = new Map(), used = new Set(), staff = ids.filter(id => id !== 'boss' && id !== 'assist');
    for (const bot of bots) {
      if (fixed.includes(bot.id) && ids.includes('assist')) { given.set(bot.id, 'assist'); continue; }
      const wish = [bot.name, bot.title].map(text => (typeof text === 'string' ? JOBS.find(([id, words]) => words.test(text) && ids.includes(id))?.[0] : null)).find(Boolean) ?? null;
      const free = staff.filter(id => !used.has(id)), from = hash(bot.id);
      const look = wish && !used.has(wish) ? wish : free.length ? free[from % free.length] : wish ?? staff[from % staff.length];
      used.add(look); given.set(bot.id, look);
    }
    return given;
  }

  // ---- Drawing -------------------------------------------------------------------------------------
  const STROLL = 1.68, HURRY = 3.2; // metres a second
  const WALK_ROWS = ['E', 'S', 'W', 'N'], FULL = [30, 40, 3078, 1990];
  // Outline of the building in the picture; lamps light nothing beyond it.
  const OUTLINE = [[1330, 66], [3068, 1068], [3068, 1222], [1778, 1972], [42, 972], [42, 806]];
  // Warm light at night: [x, y, radius, strength] in pixels of the picture.
  const LAMPS = [[1114, 890, 330, 0.95], [1450, 1610, 300, 0.7], [1640, 1700, 330, 0.75], [1790, 1760, 280, 0.55], [1370, 360, 380, 0.75], [2110, 1400, 380, 0.7], [2380, 1010, 520, 0.6], [880, 740, 440, 0.6], [420, 900, 420, 0.65], [1240, 1290, 380, 0.45], [1620, 1040, 360, 0.4]];

  const bytes = text => { const raw = atob(text), out = new Uint8Array(raw.length); for (let i = 0; i < raw.length; i++) out[i] = raw.charCodeAt(i); return out; };
  const picture = text => createImageBitmap(new Blob([bytes(text)]), { premultiplyAlpha: 'none', colorSpaceConversion: 'none' });
  const sheetOf = (width, height) => { const canvas = document.createElement('canvas'); canvas.width = width; canvas.height = height; return canvas; };
  async function read(text) {
    const image = await picture(text), { width, height } = image, context = sheetOf(width, height).getContext('2d', { willReadFrequently: true });
    context.drawImage(image, 0, 0); image.close();
    return context.getImageData(0, 0, width, height);
  }
  const pixels = async text => (await read(text)).data;

  function mount(canvas, pack, options) {
    const { nav } = pack, [W, H] = pack.size;
    const st = { night: false, focus: null, pad: [0, 0, 0, 0], bots: [], people: [], worn: new Map(), still: false, onFrame: null, onFail: null, ...options };
    const reduce = window.matchMedia?.('(prefers-reduced-motion: reduce)').matches === true;
    let ground = null, depth = null, edge = '#ebebea', stopped = false, raf = 0, last = 0, clock = 0, dirty = true;
    const cast = new Map(), actors = new Map(); // look -> its sheets; id -> where it is

    // ---- loading
    const failed = error => { if (!stopped) { stopped = true; cancelAnimationFrame(raf); st.onFail?.(error); } };
    void (async () => {
      const [image, far] = await Promise.all([picture(pack.background), pixels(pack.depth)]);
      const map = new Uint16Array(W * H);
      for (let i = 0; i < map.length; i++) map[i] = far[i * 4] << 8 | far[i * 4 + 1];
      const corner = sheetOf(1, 1).getContext('2d');
      corner.drawImage(image, 2, 2, 8, 8, 0, 0, 1, 1);
      const [r, g, b] = corner.getImageData(0, 0, 1, 1).data;
      edge = `rgb(${r},${g},${b})`; depth = map; ground = image; dirty = true;
    })().catch(failed);
    function load(key, source, onError) {
      const entry = { key, ready: false };
      cast.set(key, entry);
      void (async () => {
        const open = async part => {
          if (!part) return part;
          const [, , w, h] = part.crop, data = await pixels(part.image), far = part.depth ? await pixels(part.depth) : null, size = part.cols * w * part.rows * h * 4;
          if (data.length !== size || (far && far.length !== size)) throw new Error('a sheet of the wrong size');
          return { crop: part.crop, cols: part.cols, data, far };
        };
        entry.sit = await open(source.sit); entry.walk = await open(source.walk); entry.ready = true; dirty = true;
      })().catch(onError);
      return entry;
    }
    /** What somebody chose for this Bot; until that is there, and if it cannot be read, the look it was given. */
    function sheets(person) {
      const own = st.worn.get(person.id), key = own && `${person.id}~${own.version}`, mine = own && (cast.get(key) ?? load(key, own, error => console.warn('office look:', error)));
      return mine?.ready ? mine : cast.get(person.look) ?? load(person.look, pack.looks[person.look], failed);
    }

    // ---- people
    const roster = () => [{ id: '\u0000boss', name: st.bossName ?? '', look: 'boss', goal: { kind: 'seat', seat: BOSS, act: 'boss', mood: null } }, ...st.people];
    const goalKey = goal => (goal.kind === 'seat' ? `seat${goal.seat}` : goal.kind === 'stand' ? `stand${goal.x},${goal.y}` : `roam${goal.part}`);
    const settle = (actor, goal) => {
      actor.route = null;
      if (goal.kind === 'seat') { const seat = nav.seats[goal.seat]; Object.assign(actor, { mode: 'seat', x: seat.x, y: seat.y, dir: seat.face, fade: st.still ? 1 : 0 }); return; }
      Object.assign(actor, { mode: 'stand', dir: goal.kind === 'stand' ? goal.face : hash(`${actor.x}${actor.y}`) % 2 ? 'E' : 'S', rest: 5 + Math.random() * 14 });
    };
    const send = (actor, x, y, speed) => {
      const start = actor.mode === 'seat' ? nav.seats[actor.seat].enter : nearest(nav, actor.x, actor.y), way = route(nav, start, nearest(nav, x, y));
      if (!way) return false;
      if (actor.mode === 'seat') actor.fade = 0;
      Object.assign(actor, { mode: 'walk', route: way, leg: 1, x: way[0].x, y: way[0].y, dir: way[0].dir, speed });
      return true;
    };
    function start(person) {
      const { goal } = person, actor = { key: goalKey(goal), mode: 'stand', x: goal.x, y: goal.y, dir: 'S', fade: 1, rest: 2 + Math.random() * 10, step: hash(person.id) % 97, canvas: null, drawn: '' };
      if (goal.arriving && !st.still) { [actor.x, actor.y] = centre(nav, nearest(nav, ...DOOR)); aim(actor, goal, STROLL * 1.3); }
      else { settle(actor, goal); actor.fade = 1; if (goal.kind === 'roam') actor.rest = 1 + Math.random() * 12; }
      if (goal.kind === 'seat') actor.seat = goal.seat;
      return actor;
    }
    function aim(actor, goal, speed = HURRY) {
      const seat = goal.kind === 'seat' ? nav.seats[goal.seat] : null, [x, y] = seat ? centre(nav, seat.enter) : [goal.x, goal.y];
      if (st.still || !send(actor, x, y, speed)) { if (!seat) { actor.x = goal.x; actor.y = goal.y; } settle(actor, goal); }
      if (seat) actor.seat = goal.seat;
    }
    /** Another place where nobody stands or is heading: mostly nearby, now and then in another part of the floor. */
    function wander(actor, goal) {
      const away = Object.keys(PARTS).filter(part => part !== goal.part), part = Math.random() < 0.3 ? away[Math.floor(Math.random() * away.length)] : goal.part;
      const busy = [...actors.values()].filter(other => other !== actor).map(other => (other.route ? other.route.at(-1) : other));
      const list = spots(nav, part).filter(([x, y]) => Math.hypot(x - actor.x, y - actor.y) > 1.5 && busy.every(other => Math.hypot(other.x - x, other.y - y) > 1.1));
      const pick = list[Math.floor(Math.random() * list.length)];
      if (!pick || !send(actor, ...pick, STROLL)) actor.rest = 6;
    }
    function move(person, actor, dt) {
      const { goal } = person;
      if (actor.key !== goalKey(goal)) { actor.key = goalKey(goal); aim(actor, goal); }
      actor.fade = Math.min(1, actor.fade + dt / 0.2);
      if (actor.mode === 'walk') {
        // Whoever strolls about stops when the user turns to them.
        if (st.focus === person.id && goal.kind === 'roam' && actor.speed === STROLL) { settle(actor, goal); actor.dir = 'S'; return; }
        let way = actor.speed * dt;
        while (way > 0 && actor.route) {
          const next = actor.route[actor.leg];
          if (!next) { settle(actor, goal); break; }
          const dx = next.x - actor.x, dy = next.y - actor.y, left = Math.abs(dx) + Math.abs(dy);
          actor.dir = next.dir;
          if (left <= way) { actor.x = next.x; actor.y = next.y; actor.leg += 1; way -= left; } else { actor.x += Math.sign(dx) * Math.min(way, Math.abs(dx)); actor.y += Math.sign(dy) * Math.min(way, Math.abs(dy)); way = 0; }
        }
        actor.step += dt * 17 * (actor.speed / STROLL) ** 0.6;
      } else if (actor.mode === 'stand' && goal.kind === 'roam' && !st.still && st.focus !== person.id && (actor.rest -= dt) <= 0) wander(actor, goal);
    }

    // ---- one person, with whatever stands in front of them cut away
    const seen = new Uint8Array(CELL * CELL), wide = new Float32Array(CELL * CELL), soft = new Float32Array(CELL * CELL);
    /** Visible parts grow by a pixel and get a soft rim, so the edge of a desk does not flicker. */
    function smooth(w, h) {
      for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) {
        let v = 0;
        for (let j = Math.max(0, y - 1); j <= Math.min(h - 1, y + 1) && !v; j++) for (let i = Math.max(0, x - 1); i <= Math.min(w - 1, x + 1); i++) if (seen[j * w + i]) { v = 1; break; }
        wide[y * w + x] = v;
      }
      for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) { const i = y * w + x; soft[i] = wide[i] * 0.667 + (wide[x ? i - 1 : i] + wide[x < w - 1 ? i + 1 : i]) * 0.1665; }
      for (let x = 0; x < w; x++) for (let y = 0; y < h; y++) { const i = y * w + x; wide[i] = soft[i] * 0.667 + (soft[y ? i - w : i] + soft[y < h - 1 ? i + w : i]) * 0.1665; }
    }
    // Soft shadow under whoever stands on the floor, in the cell's own pixels.
    const SHADOW = [56, 104, 96, 58], shadow = (() => {
      const [x0, y0, w, h] = SHADOW, c = sheetOf(w, h).getContext('2d');
      c.filter = 'blur(5px)'; c.fillStyle = 'rgba(40,44,60,.41)'; c.beginPath(); c.ellipse(104 - x0, 133 - y0, 36, 16, 0, 0, 7); c.fill();
      return c.getImageData(0, 0, w, h).data;
    })();
    const zero = pack.near * 100;
    /** A picture of the person for the pixel (X, Y) of its cell: { image, x, y } or null when nothing of it shows. */
    function stamp(who, actor, sheet, row, col, X, Y, z) {
      const [cx, cy, w, h] = sheet.crop, standing = actor.mode !== 'seat';
      const x0 = standing ? Math.min(cx, SHADOW[0]) : cx, y0 = standing ? Math.min(cy, SHADOW[1]) : cy, x1 = standing ? Math.max(cx + w, SHADOW[0] + SHADOW[2]) : cx + w, y1 = standing ? Math.max(cy + h, SHADOW[1] + SHADOW[3]) : cy + h, bw = x1 - x0, bh = y1 - y0;
      actor.canvas ??= sheetOf(1, 1);
      if (actor.canvas.width !== bw || actor.canvas.height !== bh) { actor.canvas.width = bw; actor.canvas.height = bh; actor.drawn = ''; }
      const key = `${who}${standing}${row}${col}|${X},${Y}`;
      if (actor.drawn === key) return { image: actor.canvas, x: X + x0, y: Y + y0 };
      const context = actor.canvas.getContext('2d'), image = context.createImageData(bw, bh), out = image.data;
      const at = (x, y) => (X + x < 0 || Y + y < 0 || X + x >= W || Y + y >= H ? 65535 : depth[(Y + y) * W + X + x]);
      if (standing) {
        const [sx, sy, sw, sh] = SHADOW;
        for (let y = 0; y < sh; y++) {
          const floor = (z + (FOOT - sy - y) / PX / SIN * (UP / PX)) * 100 - zero;
          for (let x = 0; x < sw; x++) {
            const from = (y * sw + x) * 4;
            if (!shadow[from + 3] || Math.abs(floor - at(sx + x, sy + y)) > 25) continue;
            const to = ((sy - y0 + y) * bw + sx - x0 + x) * 4;
            for (let k = 0; k < 4; k++) out[to + k] = shadow[from + k];
          }
        }
      }
      const stride = sheet.cols * w, base = standing ? 0 : (z - 90 + pack.sitNear - pack.near - 0.05) * 100;
      let hidden = 0;
      for (let y = 0; y < h; y++) {
        // Standing: a flat figure on the spot, farther down is closer to the floor. Sitting: the real distances, for hands on desks.
        const limit = standing ? (z - Math.max(0, (FOOT - cy - y) / UP) * SIN - 0.35) * 100 - zero : 0;
        for (let x = 0; x < w; x++) {
          const from = ((row * h + y) * stride + col * w + x) * 4;
          const shows = (standing ? limit : base + sheet.far[from]) < at(cx + x, cy + y);
          seen[y * w + x] = shows ? 1 : 0;
          if (!shows && sheet.data[from + 3] > 8) hidden += 1;
        }
      }
      if (hidden) smooth(w, h);
      for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) {
        const from = ((row * h + y) * stride + col * w + x) * 4, alpha = sheet.data[from + 3] / 255 * (hidden ? wide[y * w + x] : 1);
        if (!alpha) continue;
        const to = ((cy - y0 + y) * bw + cx - x0 + x) * 4, under = out[to + 3] / 255 * (1 - alpha), sum = alpha + under;
        for (let k = 0; k < 3; k++) out[to + k] = (sheet.data[from + k] * alpha + out[to + k] * under) / sum;
        out[to + 3] = sum * 255;
      }
      context.putImageData(image, 0, 0); actor.drawn = key;
      return { image: actor.canvas, x: X + x0, y: Y + y0 };
    }

    // ---- the view
    const cam = { x: W / 2, y: H / 2, z: 0.3, ready: false }, still = { canvas: null, key: '' };
    function look(width, height, dt) {
      const [top, right, bottom, left] = st.pad, vw = Math.max(80, width - left - right), vh = Math.max(80, height - top - bottom);
      const [x0, y0, x1, y1] = FULL, whole = Math.min(1, vw / (x1 - x0), vh / (y1 - y0)), actor = st.focus && actors.get(st.focus);
      let x, y, z;
      if (actor) { [x, y] = toPixel(actor.x, actor.y); y -= 45; z = Math.max(0.5, Math.min(0.9, whole * 2.4)); }
      else { x = (x0 + x1) / 2; y = (y0 + y1) / 2; z = whole; }
      const cx = left + vw / 2, cy = top + vh / 2;
      if (!cam.ready || st.still) Object.assign(cam, { x, y, z, cx, cy, ready: true });
      else {
        const e = 1 - Math.exp(-dt / 0.2);
        for (const [key, to] of [['x', x], ['y', y], ['z', z], ['cx', cx], ['cy', cy]]) cam[key] += (to - cam[key]) * e;
        if (Math.abs(z - cam.z) < 0.0005) cam.z = z;
        for (const [key, to] of [['x', x], ['y', y], ['cx', cx], ['cy', cy]]) if (Math.abs(to - cam[key]) < 0.3) cam[key] = to;
      }
      const moving = Math.abs(z - cam.z) + Math.abs(x - cam.x) + Math.abs(y - cam.y) > 0.01;
      return { s: cam.z, ox: cam.cx - cam.x * cam.z, oy: cam.cy - cam.y * cam.z, moving };
    }
    const FONT = '"PingFang SC","Microsoft YaHei",system-ui,sans-serif';
    function tag(g, text, x, y, style) {
      g.font = `600 12px ${FONT}`; g.textAlign = 'center'; g.textBaseline = 'middle';
      const w = g.measureText(text).width + 14, h = 20;
      g.fillStyle = style.back; g.beginPath(); g.roundRect(x - w / 2, y - h, w, h, 10); g.fill();
      g.fillStyle = style.ink; g.fillText(text, x, y - h / 2 + 0.5);
    }
    function mood(g, kind, x, y, size, t) {
      if (kind === 'sleep') {
        for (let i = 0; i < 3; i++) {
          const u = (t * 0.45 + i / 3) % 1;
          if (u > 0.92) continue;
          g.font = `800 ${Math.round((9 + 9 * u) * size)}px ${FONT}`; g.textAlign = 'center'; g.textBaseline = 'middle'; g.globalAlpha = Math.min(1, (0.92 - u) * 4);
          g.fillStyle = st.night ? '#a9c4ff' : '#4a72c8'; g.fillText(u < 0.4 ? 'z' : 'Z', x + (18 + 18 * u) * size, y + (14 - 30 * u) * size);
        }
        g.globalAlpha = 1;
        return;
      }
      const cx = x + 22 * size, cy = y + 10 * size - (kind === 'alert' ? Math.abs(Math.sin(t * 3)) * 3 : 0), r = 8.5 * size;
      g.fillStyle = kind === 'alert' ? '#f08a00' : '#1f9d5b'; g.strokeStyle = '#fff'; g.lineWidth = 2;
      g.beginPath(); g.arc(cx, cy, r, 0, 7); g.fill(); g.stroke();
      g.lineCap = 'round'; g.lineJoin = 'round'; g.lineWidth = 2.2 * size; g.beginPath();
      if (kind === 'alert') { g.moveTo(cx, cy - r * 0.5); g.lineTo(cx, cy + r * 0.1); g.moveTo(cx, cy + r * 0.5); g.lineTo(cx, cy + r * 0.51); }
      else { g.moveTo(cx - r * 0.42, cy + r * 0.05); g.lineTo(cx - r * 0.1, cy + r * 0.36); g.lineTo(cx + r * 0.45, cy - r * 0.32); }
      g.stroke();
    }

    /**
     * Names of people at neighbouring desks would cover each other: whoever sits farther back gets
     * theirs a line higher. The widths are those of the client's labels, near enough.
     */
    function spread(list, positions, dt) {
      const placed = [];
      let changing = false;
      for (const { person, actor } of [...list].sort((a, b) => positions[b.person.id].top - positions[a.person.id].top)) {
        const at = positions[person.id], wide = text => [...text].reduce((sum, c) => sum + (c.charCodeAt(0) > 255 ? 12.5 : 7), 0);
        const half = (wide(person.name) + (person.goal.act === 'type' ? 86 : person.goal.mood && person.goal.mood !== 'sleep' ? 62 : 0) + 24) / 2;
        let lift = 0;
        // People on their way do not push others' names around.
        if (actor.mode !== 'walk') {
          for (let turn = 0; turn < 4; turn++) {
            const hit = placed.find(other => Math.abs(other.x - at.x) < other.half + half && Math.abs(other.top - (at.top - lift)) < 28);
            if (!hit) break;
            lift = at.top - hit.top + 28;
          }
          if (lift > 84) lift = 0;
          placed.push({ x: at.x, top: at.top - lift, half });
        }
        actor.lift = actor.lift === undefined || st.still ? lift : actor.lift + (lift - actor.lift) * (1 - Math.exp(-dt / 0.15));
        if (Math.abs(actor.lift - lift) < 0.5) actor.lift = lift; else changing = true;
        at.top -= actor.lift;
      }
      return changing;
    }

    function render(dt) {
      const width = canvas.clientWidth || canvas.width, height = canvas.clientHeight || canvas.height, dpr = Math.min(2, window.devicePixelRatio || 1), cw = Math.round(width * dpr), ch = Math.round(height * dpr);
      if (canvas.width !== cw) canvas.width = cw;
      if (canvas.height !== ch) canvas.height = ch;
      const people = roster(), ids = new Set(people.map(person => person.id));
      for (const id of actors.keys()) if (!ids.has(id)) actors.delete(id);
      for (const person of people) {
        if (!actors.has(person.id)) actors.set(person.id, start(person));
        move(person, actors.get(person.id), dt);
      }
      const g = canvas.getContext('2d'), { s, ox, oy, moving } = look(width, height, dt), positions = {};
      if (!ground) { g.setTransform(1, 0, 0, 1, 0, 0); g.clearRect(0, 0, cw, ch); st.onFrame?.({}); return true; }
      const paint = context => {
        context.setTransform(dpr, 0, 0, dpr, 0, 0); context.fillStyle = edge; context.fillRect(0, 0, width, height);
        context.imageSmoothingEnabled = true; context.imageSmoothingQuality = moving ? 'medium' : 'high'; context.drawImage(ground, ox, oy, W * s, H * s);
        // The building stands on a plain ground that is not quite one color: its rim fades into the rest of the window.
        const rim = 38 * s, clear = edge.replace('rgb(', 'rgba(').replace(')', ',0)');
        for (const [x, y, w, h, x0, y0, x1, y1] of [[ox - 1, oy - 1, rim, H * s + 2, ox, 0, ox + rim, 0], [ox + W * s - rim, oy - 1, rim + 1, H * s + 2, ox + W * s, 0, ox + W * s - rim, 0],
          [ox - 1, oy - 1, W * s + 2, rim, 0, oy, 0, oy + rim], [ox - 1, oy + H * s - rim, W * s + 2, rim + 1, 0, oy + H * s, 0, oy + H * s - rim]]) {
          const fade = context.createLinearGradient(x0, y0, x1, y1);
          fade.addColorStop(0, edge); fade.addColorStop(1, clear); context.fillStyle = fade; context.fillRect(x, y, w, h);
        }
      };
      if (moving) paint(g);
      else {
        // The picture of the floor is large; once the view rests, a copy of what is seen will do.
        const key = [cw, ch, ox, oy, s].join();
        still.canvas ??= sheetOf(1, 1);
        if (still.key !== key) { if (still.canvas.width !== cw || still.canvas.height !== ch) { still.canvas.width = cw; still.canvas.height = ch; } paint(still.canvas.getContext('2d')); still.key = key; }
        g.setTransform(1, 0, 0, 1, 0, 0); g.drawImage(still.canvas, 0, 0); g.setTransform(dpr, 0, 0, dpr, 0, 0);
      }
      g.imageSmoothingEnabled = true; g.imageSmoothingQuality = 'high';
      let lively = moving;
      const list = people.map(person => ({ person, actor: actors.get(person.id) })).map(entry => ({ ...entry, z: distance(entry.actor.x, entry.actor.y) })).sort((a, b) => b.z - a.z);
      for (const { person, actor } of list) {
        const sheet = sheets(person), seated = actor.mode === 'seat', part = sheet.ready && (seated ? sheet.sit : sheet.walk ?? sheet.sit);
        const [px, py] = toPixel(actor.x, actor.y), X = Math.round(px - CELL / 2), Y = Math.round(py - FOOT);
        positions[person.id] = { x: ox + px * s, top: oy + (Y + (part ? part.crop[1] : 30)) * s, foot: oy + py * s, pose: seated ? person.goal.act : actor.mode };
        if (!part) continue;
        const act = !seated ? null : person.goal.kind === 'seat' ? person.goal.act : 'still', t = clock + actor.step;
        const types = act === 'type' || (act === 'boss' && t % 9 < 5), away = nav.seats[actor.seat]?.face === 'N' ? 1 : 0;
        const row = seated ? (act === 'sleep' ? 2 + away : away) : WALK_ROWS.indexOf(actor.dir), col = st.still ? 0 : seated ? (types ? Math.floor(t * 7) % 4 : act === 'sleep' ? Math.floor(t * 1.6) % 4 : 0) : actor.mode === 'walk' ? Math.floor(actor.step) % 8 : 0;
        if (actor.mode === 'walk' || actor.fade < 1) lively = true;
        const figure = stamp(sheet.key, actor, part, row, col, X, Y, distance(actor.x, actor.y, seated ? 0.75 : 0));
        g.globalAlpha = actor.fade; g.drawImage(figure.image, ox + figure.x * s, oy + figure.y * s, figure.image.width * s, figure.image.height * s); g.globalAlpha = 1;
      }
      if (st.night) {
        // Darkness with lights in it, laid over the day: what a lamp reaches keeps its own colors.
        const lw = Math.ceil(width / 3), lh = Math.ceil(height / 3), light = (still.light ??= sheetOf(1, 1)), l = light.getContext('2d');
        const desks = list.filter(({ person, actor }) => actor.mode === 'seat' && person.goal.act !== 'sleep').map(({ actor }) => actor);
        // Lamps and screens stay as they are until somebody sits down, gets up or the view moves.
        const lit = [lw, lh, ox, oy, s, ...desks.map(actor => `${actor.x},${actor.y}`)].join();
        if (still.lit !== lit) {
          still.lit = lit;
          if (light.width !== lw || light.height !== lh) { light.width = lw; light.height = lh; }
          l.setTransform(1, 0, 0, 1, 0, 0); l.globalCompositeOperation = 'source-over'; l.fillStyle = '#3c4470'; l.fillRect(0, 0, lw, lh);
          l.setTransform(lw / width, 0, 0, lh / height, 0, 0); l.globalCompositeOperation = 'lighter';
          l.save(); l.beginPath(); for (const [x, y] of OUTLINE) l.lineTo(ox + x * s, oy + y * s); l.clip();
          const glow = (x, y, radius, color, strength) => {
            const cx = ox + x * s, cy = oy + y * s, r = radius * s;
            if (cx + r < 0 || cy + r < 0 || cx - r > width || cy - r > height) return;
            const beam = l.createRadialGradient(cx, cy, 0, cx, cy, r);
            for (const [at, part] of [[0, 0.8], [0.3, 0.55], [0.65, 0.18], [1, 0]]) beam.addColorStop(at, `rgba(${color},${part * strength})`);
            l.fillStyle = beam; l.fillRect(cx - r, cy - r, r * 2, r * 2);
          };
          for (const [x, y, radius, strength] of LAMPS) glow(x, y, radius, '255,206,140', strength);
          for (const actor of desks) { const [x, y] = toPixel(actor.x, actor.y - (nav.seats[actor.seat].face === 'N' ? -0.9 : 0.9)); glow(x, y - 50, 190, '190,215,255', 0.95); }
          l.restore();
        }
        g.globalCompositeOperation = 'multiply'; g.imageSmoothingQuality = 'low'; g.drawImage(light, 0, 0, width, height); g.globalCompositeOperation = 'source-over';
      }
      const size = Math.max(0.8, Math.min(1.5, s / 0.45)), heads = Object.fromEntries(Object.entries(positions).map(([id, at]) => [id, at.top]));
      if (spread(list, positions, dt)) lively = true;
      const named = new Set(st.bots.map(bot => bot.id)), style = st.night ? { back: 'rgba(33,36,58,.86)', ink: '#eef0fb' } : { back: 'rgba(255,255,255,.88)', ink: '#22222a' };
      for (const { person } of list) {
        const at = positions[person.id];
        if (person.goal.mood && actors.get(person.id).mode !== 'walk') mood(g, person.goal.mood, at.x, heads[person.id], size, clock + hash(person.id) % 7);
        // The client puts the names over the Bots. The boss is named here, and so is everyone while an older client shows one of the other rooms.
        if (!named.has(person.id) && person.name) tag(g, person.name, at.x, at.top - 5, style);
      }
      delete positions['\u0000boss'];
      st.onFrame?.(positions);
      return lively;
    }
    let pace = 33;
    const loop = now => {
      if (stopped) return;
      raf = requestAnimationFrame(loop);
      if (now - last < pace) return;
      // Coming back to a hidden window goes on where it stopped.
      const dt = Math.min(0.1, (now - last) / 1000);
      last = now; clock += dt;
      if (st.still && !dirty && canvas.width === Math.round(canvas.clientWidth * Math.min(2, window.devicePixelRatio || 1))) return;
      dirty = false;
      try { pace = render(dt) ? 30 : 60; } catch (error) { failed(error); }
    };
    if (reduce) st.still = true;
    raf = requestAnimationFrame(loop);
    return { set(next) {
      Object.assign(st, next); if (reduce) st.still = true; dirty = true;
      // Pictures of a look nobody wears any more.
      for (const key of cast.keys()) { const at = key.lastIndexOf('~'); if (at > 0 && st.worn.get(key.slice(0, at))?.version !== key.slice(at + 1)) cast.delete(key); }
    }, stop() { stopped = true; cancelAnimationFrame(raf); ground?.close?.(); } };
  }

  return { plan, places, looks, mount, read, route, nearest, cellOf, spots, toPixel, ROOM, PARTS };
})();
