// The pixel office of the desktop clients (extensions/office.js), loaded when it is first opened.
// Original artwork drawn in code: an isometric 640x470 world per room, scaled to the pane.
//   mount(canvas, { scene, bots, night, focus, door, pad, onFrame }) -> { set, reset, stop }
//   portrait(canvas, bot)   one Bot, 44x52 px
//   officePlaces(bots)      which room and seat every Bot has
//   OFFICE_SCENE            the rooms and styles on offer
// A style is a whole look: `style` of mount() for a room, `theme` of the Bot for a portrait.
// 'classic' are the robots; 'silk' are the thread knights in rooms of moss green and rust red.
// The Host serves the same file to clients that load the scene from it (host/server/client-features
// /office/scene.js, kept identical by host/tests/client-features.test.mjs).
// Original isometric pixel office. Everything is drawn in code on a low-resolution canvas and scaled up.
// What floats around a Bot (officePlaces sets it, PixelOffice draws it): 'sweat' | 'alert' | 'sleep' | 'done'.
const OFFICE_MOODS = new Map();
export const PixelOffice = (function () {
  const WW = 640, WH = 470, OY = 118, WALL = 66;
  let OX = 296, W = 20, D = 17;
  let C = null, box_ = null, GRADE = null; // current context, bbox recorder, the style's recoloring of a room
  const hex = h => [parseInt(h.slice(1, 3), 16), parseInt(h.slice(3, 5), 16), parseInt(h.slice(5, 7), 16)];
  const toHex = a => '#' + a.map(v => Math.max(0, Math.min(255, Math.round(v))).toString(16).padStart(2, '0')).join('');
  const memo = {};
  // Hue-shifted shading: shadows drift to violet, lights to warm cream.
  function tone(c, f) {
    const k = c + f; if (memo[k]) return memo[k];
    const a = hex(c), t = f < 0 ? [38, 24, 66] : [255, 244, 214], m = Math.abs(f);
    return memo[k] = toHex(a.map((v, i) => v + (t[i] - v) * m));
  }
  const rnd = (() => { let s = 7; return () => (s = (s * 16807) % 2147483647) / 2147483647; })();
  const P = (x, y, z = 0) => [OX + (x - y) * 16, OY + (x + y) * 8 - z];
  function px(x, y, w, h, c) {
    x = Math.round(x); y = Math.round(y);
    if (box_) { box_[0] = Math.min(box_[0], x); box_[1] = Math.min(box_[1], y); box_[2] = Math.max(box_[2], x + w); box_[3] = Math.max(box_[3], y + h); }
    C.fillStyle = GRADE ? GRADE(c) : c; C.fillRect(x, y, w, h);
  }
  function poly(pts, c) {
    let y0 = Infinity, y1 = -Infinity; for (const p of pts) { y0 = Math.min(y0, p[1]); y1 = Math.max(y1, p[1]); }
    for (let y = Math.round(y0); y < Math.round(y1); y++) {
      const ym = y + 0.5, xs = [];
      for (let i = 0; i < pts.length; i++) { const a = pts[i], b = pts[(i + 1) % pts.length]; if ((a[1] <= ym) !== (b[1] <= ym)) xs.push(a[0] + (ym - a[1]) * (b[0] - a[0]) / (b[1] - a[1])); }
      xs.sort((a, b) => a - b);
      for (let i = 0; i + 1 < xs.length; i += 2) { const l = Math.round(xs[i]), r = Math.round(xs[i + 1]); if (r > l) px(l, y, r - l, 1, c); }
    }
  }
  function line(a, b, c) { const n = Math.max(Math.abs(b[0] - a[0]), Math.abs(b[1] - a[1])) | 0; for (let i = 0; i <= n; i++) px(Math.floor(a[0] + (b[0] - a[0]) * i / (n || 1)), Math.floor(a[1] + (b[1] - a[1]) * i / (n || 1)), 1, 1, c); }
  const floorQ = (x, y, w, d, c, z = 0) => poly([P(x, y, z), P(x + w, y, z), P(x + w, y + d, z), P(x, y + d, z)], c);
  const faceS = (x, y, z, w, h, c) => poly([P(x, y, z + h), P(x + w, y, z + h), P(x + w, y, z), P(x, y, z)], c); // faces +y
  const faceE = (x, y, z, d, h, c) => poly([P(x, y, z + h), P(x, y + d, z + h), P(x, y + d, z), P(x, y, z)], c); // faces +x
  function box(x, y, z, w, d, h, c, o = {}) {
    faceS(x, y + d, z, w, h, o.s || tone(c, -0.16)); faceE(x + w, y, z, d, h, o.e || tone(c, -0.34));
    floorQ(x, y, w, d, o.t || tone(c, 0.12), z + h);
    if (o.edge !== 0) { const a = P(x, y + d, z + h), b = P(x + w, y + d, z + h), e = P(x + w, y, z + h), hi = tone(o.t || c, 0.42); line(a, [b[0] - 1, b[1] - 1], hi); line(b, [e[0] - 1, e[1]], tone(o.t || c, 0.25)); }
  }
  function shade(x, y, w, d, a = 0.2) { C.save(); floorQ(x, y, w, d, 'rgba(52,28,60,' + a + ')'); C.restore(); }
  function disc(cx, cy, rx, ry, c) { for (let y = -ry; y <= ry; y++) { const r = Math.round(rx * Math.sqrt(Math.max(0, 1 - (y / (ry + 0.3)) ** 2))); px(cx - r, cy + y, r * 2, 1, c); } }

  /* ---------- robots ---------- */
  const SH = {
    round: (u, v) => Math.abs(u) ** 2.4 + Math.abs(v) ** 2.4 <= 1,
    square: (u, v) => Math.abs(u) ** 5 + Math.abs(v) ** 5 <= 1,
    hex: (u, v) => Math.abs(v) <= 1 && Math.abs(u) + Math.abs(v) * 0.42 <= 1.12 && Math.abs(u) <= 1,
    penta: (u, v) => (v < -0.1 ? Math.abs(u) <= 0.42 + (v + 1) * 0.72 : Math.abs(u) ** 4 + Math.abs(v) ** 4 <= 1),
    drop: (u, v) => (u < 0 && v < 0 ? Math.abs(u + 0.06) ** 5 + Math.abs(v) ** 5 <= 1 : Math.abs(u) ** 2.3 + Math.abs(v) ** 2.3 <= 1),
    cloud: (u, v) => u * u + v * v <= 0.55 || [0, 1, 2, 3, 4, 5].some(i => (u - 0.56 * Math.cos(i * 1.047 + 0.5)) ** 2 + (v - 0.56 * Math.sin(i * 1.047 + 0.5)) ** 2 <= 0.235)
  };

  /* ---------- thread knights: the 'silk' style ---------- */
  // Original characters in the spirit of hand-drawn insect adventures such as Hollow Knight: Silksong:
  // a pale horned mask, a cloak in the Bot's color, a long needle on a thread. Every pixel is placed
  // by the code below; nothing is taken, traced or converted from that game or any other artwork.
  const INK = '#221b2c', BONE = '#f3eddd', BONE_D = '#cbc0aa', BONE_H = '#fffdf3', STEEL = '#eef2f4', STEEL_D = '#737c90', GOLD = '#d9b25a';
  // Horns of each head shape: [dx, dy, w, h] from the top centre of the mask; `both` are mirrored.
  const HORNS = {
    round: { both: [[-10, -1, 3, 4], [-11, -3, 2, 3], [-9, -5, 2, 2]] },
    square: { both: [[-10, -3, 3, 6], [-9, -6, 2, 4]] },
    hex: { one: [[-1, -6, 2, 7], [-2, -3, 4, 4]], both: [[-10, 0, 2, 3]] },
    penta: { one: [[-1, -5, 2, 6]], both: [[-7, -3, 2, 5], [-8, -4, 1, 2]] },
    drop: { one: [[6, -2, 3, 4], [8, -5, 2, 4], [9, -7, 2, 3], [-9, -2, 2, 4]] },
    cloud: { both: [[-6, -3, 1, 4], [-7, -5, 1, 3], [-9, -6, 2, 1], [-10, -5, 1, 2]] },
  };
  // Rooms of the style: warm colors gather at rust red, the others at moss green, all a little dimmer.
  const graded = {};
  function silkGrade(c) {
    if (c[0] !== '#') return c;
    if (graded[c]) return graded[c];
    const a = c.length === 4 ? [1, 2, 3].map(i => parseInt(c[i] + c[i], 16)) : hex(c), mx = Math.max(...a), mn = Math.min(...a), d = mx - mn, l = (mx + mn) / 510;
    const s = d ? d / 255 / (1 - Math.abs(2 * l - 1) + 1e-6) : 0, h = 60 * (!d ? 0 : mx === a[0] ? ((a[1] - a[2]) / d + 6) % 6 : mx === a[1] ? (a[2] - a[0]) / d + 2 : (a[0] - a[1]) / d + 4);
    // pale walls and whites turn to lichen and old parchment, whatever their tint was
    const pale = d < 44, warm = !pale && (h < 75 || h > 300), to = pale ? 78 : warm ? 12 : h < 200 ? 104 : 152, H = (h + ((to - h + 540) % 360 - 180) * (pale ? 0.9 : 0.74) + 360) % 360;
    const S = Math.min(1, s * (pale ? 0.5 : warm ? 0.8 : h < 200 ? 0.72 : 0.4)), L = l * (pale ? 0.74 + 0.16 * l : 0.8 + 0.13 * l), q = (1 - Math.abs(2 * L - 1)) * S, m = L - q / 2;
    const part = n => { const k = (n + H / 30) % 12; return (m + q / 2 - q / 2 * Math.max(-1, Math.min(k - 3, 9 - k, 1))) * 255; };
    return graded[c] = toHex([part(0), part(8), part(4)].map((v, i) => v + ([206, 208, 172][i] - v) * (pale ? 0.3 : 0.06)));
  }
  // Silk strung along the walls, a web in the far corner, moss where the walls meet the floor.
  function silkShell(scene, night) {
    let s = scene.length * 131 + 17; const r = () => (s = (s * 16807) % 2147483647) / 2147483647;
    const top = scene === 'roof' ? 21 : WALL - 2, white = night ? '#cfd2e6' : '#f6f2e6', dim = night ? '#8f93b4' : '#d6cfbd';
    const span = (at, a, b, sag) => { let p = null; for (let i = 0; i <= 16; i++) { const u = i / 16, q = at(a + (b - a) * u, top - sag * 4 * u * (1 - u)); if (p) line(p, q, white); p = q; } };
    const drop = (q, n) => { px(q[0], q[1], 1, n, dim); px(q[0] - 1, q[1] + n, 3, 3, white); px(q[0], q[1] + n + 3, 1, 1, dim); };
    const hang = (at, from, to) => { for (let p = from; p < to - 0.4;) { const w = Math.min(1.6 + r() * 1.8, to - p), sag = scene === 'roof' ? 3 : 4 + r() * 5; span(at, p, p + w, sag); if (r() > 0.45) drop(at(p + w, top), 3 + Math.round(r() * (scene === 'roof' ? 4 : 9))); p += w; } };
    hang((y, z) => P(0, y, z), 0.3, D - 0.2); hang((x, z) => P(x, 0, z), 0.3, W - 0.2);
    // the web bridges the corner
    const k = scene === 'roof' ? 1.2 : 2.6, apex = P(0, 0, top + 1);
    [0.4, 0.7, 1].forEach(u => line(P(0, k * u, top - 3 - 9 * u), P(k * u, 0, top - 3 - 9 * u), dim));
    [[0, k], [k, 0], [0, k * 0.5], [k * 0.5, 0]].forEach(([x, y]) => line(apex, P(x, y, top - 12), white));
    line(apex, [apex[0], apex[1] + 15], white);
    const moss = ['#3f6a3c', '#5d8a48', '#86ad5c'];
    for (let i = 0; i < W + D; i++) { const along = r() * (i % 2 ? W : D), q = i % 2 ? P(along, 0.18) : P(0.18, along), n = 2 + Math.round(r() * 3); if (scene === 'roof' && r() > 0.4) continue; disc(q[0], q[1] - 1, n + 1, 2, moss[0]); disc(q[0], q[1] - 2, n, 1, moss[1]); px(q[0] - 1, q[1] - 3, 2, 1, moss[2]); }
  }
  /** One thread knight; what it wears on the head and holds is drawn after it, as for a robot. */
  function knight(b, pose, dir, f, by, hy) {
    const X = 22, o = b.wear || {}, c = tone(b.color, -0.1), cd = tone(c, -0.3), co = tone(c, -0.72), ch = tone(c, 0.26), tr = o.cloth || '#e9e4da', trd = tone(tr, -0.28), tro = tone(tr, -0.68);
    const lift = pose === 'lift', read = pose === 'read', yoga = pose === 'yoga', walk = pose === 'walk', sit = pose === 'type' || pose === 'sit' || read || yoga;
    const armed = dir !== 0 && !lift && !yoga, wave = pose === 'wave', up = wave ? f % 2 : 0;
    const hand = (x, y) => { px(x - 1, y - 1, 4, 4, INK); px(x, y, 2, 2, BONE); };
    const needle = (x, y, n, lean) => { for (let i = 0; i < n; i++) { const q = x + Math.round(i * lean); px(q + 1, y - i, 1, 1, STEEL_D); px(q, y - i, 1, 1, i > n - 4 ? BONE_H : STEEL); } px(x - 1, y + 1, 3, 3, GOLD); px(x, y + 2, 1, 1, INK); };
    // at a seat the needle leans on the back, behind the cloak
    if (armed && sit) needle(X + 9, by + 7, 21, 0.2);
    if (!sit) { const l = walk ? [0, -2, 0, 0][f % 4] : 0, r = walk ? [0, 0, 0, -2][f % 4] : 0;
      px(X - 4, 41, 2, 5 + l, INK); px(X + 2, 41, 2, 5 + r, INK); px(X - 5, 46 + l, 4, 2, INK); px(X + 2, 46 + r, 4, 2, INK); px(X - 4, 46 + l, 2, 1, '#5d5472'); px(X + 3, 46 + r, 2, 1, '#5d5472'); }
    // cloak: flares from the neck to a ragged hem
    const rows = 9, wide = [5, 6, 7, 7, 8, 8, 9, 9, 9];
    px(X - 5, by - 1, 10, 1, co);
    for (let i = 0; i < rows; i++) { const w = wide[i], y = by + i; px(X - w - 1, y, w * 2 + 2, 1, co); px(X - w, y, w * 2, 1, c); px(X + w - 3, y, 3, 1, cd); if (i) px(X - w, y, 2, 1, ch); }
    { const w = wide[rows - 1], y = by + rows, sway = walk ? f % 2 : 0; px(X - w - 1, y, w * 2 + 2, 1, co); for (let i = -w + sway; i < w - 1; i += 4) { px(X + i, y, 3, 1, i > w - 6 ? cd : c); px(X + i - 1, y + 1, 1, 1, co); px(X + i, y + 1, 2, 1, i > w - 6 ? cd : c); px(X + i, y + 2, 2, 1, co); px(X + i + 2, y + 1, 1, 1, co); } }
    if (dir !== 0) {
      const n = X + dir;
      px(n, by + 3, 1, rows - 3, cd);
      if (o.kind === 'vest') px(X - 8, by + 5, 16, 2, '#ffe27a');
      if (o.kind === 'overall') { px(n - 3, by + 3, 6, 4, '#f4efe4'); px(n - 2, by + 5, 4, 1, trd); }
      if (o.kind === 'suit') { px(n - 1, by + 2, 3, 3, '#ffffff'); px(n, by + 3, 1, 4, '#e0483e'); }
      if (o.kind === 'coat') { px(X - 7, by + 2, 14, 2, tr); px(X + 4, by + 2, 3, 2, trd); px(n + 2, by + 5, 2, 2, '#5f8fd6'); }
      if (o.kind === 'tank') px(X - 8, by + 5, 16, 1, '#ffffff');
      if (o.kind === 'strap') for (let i = 0; i < 8; i++) px(X - 5 + i, by + 2 + i, 2, 1, '#8a5a34');
      if (o.kind === 'tweed') { px(n, by + 4, 1, 1, GOLD); px(n, by + 6, 1, 1, GOLD); }
    }
    if (o.kind === 'stripe') { px(X - 7, by + 3, 14, 1, '#31406b'); px(X - 8, by + 6, 16, 1, '#31406b'); }
    // collar in the color of the clothes, with a clasp
    px(X - 6, by, 12, 3, tro); px(X - 5, by, 10, 2, tr); px(X + 2, by, 3, 2, trd); if (dir !== 0) px(X + dir - 1, by + 1, 2, 2, GOLD);
    if (b.shape === 'cloud') { for (let i = -6; i < 6; i += 2) px(X + i, by + 2, 1, 1, BONE_H); }
    // from behind the needle is carried across the back
    if (dir === 0) for (let i = 0; i < 15; i++) { px(X - 7 + i, by + 9 - i, 2, 1, STEEL_D); px(X - 7 + i, by + 8 - i, 1, 1, STEEL); }
    // arms and hands
    if (lift || yoga) { const top = lift ? (f % 8 > 3 ? 0 : 5) : 3; [-1, 1].forEach(q => { const ax = X + q * 13 - 1; px(X + (q < 0 ? -12 : 8), by + 2, 5, 2, INK); px(ax, 9 + top, 2, by - 6 - top, INK); hand(ax, 6 + top); });
      if (lift) { px(2, 5 + top, 40, 3, '#3a4160'); px(2, 5 + top, 40, 1, '#aeb7d0'); [[1, 5], [38, 5]].forEach(([x, w]) => { px(x, top, w, 13, '#2a2438'); px(x + 1, 1 + top, w - 2, 11, '#e0584a'); px(x + 1, 1 + top, 1, 11, '#ff9a80'); }); } }
    else if (read) { hand(X - 10, by + 6); hand(X + 8, by + 6); }
    else if (pose === 'type') { hand(X - 10, by + 6 + (f % 2)); hand(X + 8, by + 7 - (f % 2)); }
    else if (wave) { hand(X - 11, by + 5); px(X + 9, by - 5, 2, 9, INK); needle(X + 10 + up, by - 9, 15, 0.14); hand(X + 9 + up, by - 8); }
    else { const sl = walk && f % 4 === 1 ? -1 : 0, sr = walk && f % 4 === 3 ? -1 : 0; hand(X - 11, by + 5 + sl);
      if (dir !== 0) { needle(X + 10, by + 4 + sr, 20, 0.22); const t = f % 8 > 3 ? 1 : 0; [[11, 7], [12, 8], [12, 9], [12, 10], [11 + t, 11], [11 + t, 12], [12 + t, 13]].forEach(([dx, dy]) => px(X + dx, by + dy + sr, 1, 1, BONE_H)); }
      hand(X + 9, by + 5 + sr); }
    // horns, then the mask over their roots
    const horns = HORNS[b.shape] || HORNS.round, all = [...(horns.one || []), ...(horns.both || []).flatMap(q => [q, [-q[0] - q[2], q[1], q[2], q[3]]])];
    all.forEach(([dx, dy, w, h]) => px(X + dx - 1, hy + dy - 1, w + 2, h + 2, INK)); all.forEach(([dx, dy, w, h]) => { px(X + dx, hy + dy, w, h, BONE); if (w > 1) px(X + dx + w - 1, hy + dy, 1, h, BONE_D); });
    const hw = 11, hh = 9, cyy = hy + hh, S = SH[b.shape] || SH.round, IN = (i, j) => S((i + 0.5) / hw, (j + 0.5) / hh);
    for (let j = -hh; j < hh; j++) for (let i = -hw; i < hw; i++) if (IN(i, j)) {
      const edge = !IN(i - 1, j) || !IN(i + 1, j) || !IN(i, j - 1) || !IN(i, j + 1) || i === -hw || i === hw - 1 || j === -hh || j === hh - 1;
      const u = i / hw, v = j / hh, l = -u * 0.5 - v;
      px(X + i, cyy + j, 1, 1, edge ? INK : l > 0.78 ? BONE_H : l < -0.5 || u > 0.7 ? BONE_D : BONE);
    }
    if (dir !== 0) {
      const ex = X + dir * 3, blink = f === 9 && !walk;
      // hollow eyes, slanted
      [[-5, 0], [2, 2]].forEach(([q, out]) => { if (blink) { px(ex + q, cyy + 1, 3, 1, INK); return; } px(ex + q, cyy - 3, 3, 6, INK); px(ex + q + out, cyy - 3, 1, 1, BONE); px(ex + q + 2 - out, cyy + 2, 1, 1, BONE); });
      if (o.glasses) { [-6, 1].forEach(q => { px(ex + q, cyy - 4, 5, 1, GOLD); px(ex + q, cyy + 3, 5, 1, GOLD); px(ex + q, cyy - 3, 1, 6, GOLD); px(ex + q + 4, cyy - 3, 1, 6, GOLD); }); px(ex - 1, cyy - 1, 2, 1, GOLD); }
    }
  }

  const cache = {};
  // 44x52 sprite, feet centred at (22,48). dir: 1 faces right-down, -1 faces left-down, 0 = from behind
  function botSprite(b, pose, dir, f, style) {
    const silk = (b.theme || style) === 'silk';
    const k = [b.sk || b.id, pose, dir, f, silk ? 'silk' : ''].join(); if (cache[k]) return cache[k];
    const cv = document.createElement('canvas'); cv.width = 44; cv.height = 52; const keep = C, kb = box_, kg = GRADE; C = cv.getContext('2d'); box_ = null; GRADE = null;
    const c = b.color, dk = tone(c, -0.62), sh = tone(c, -0.26), hi = tone(c, 0.3), o = b.wear || {}, cl = o.cloth || '#e9e4da', cd = tone(cl, -0.3), co = tone(cl, -0.66);
    const lift = pose === 'lift', read = pose === 'read', yoga = pose === 'yoga';
    const bob = pose === 'walk' ? (f % 2 ? 1 : 0) : (f % 8 > 3 ? 1 : 0), sit = pose === 'type' || pose === 'sit' || read || yoga;
    const X = 22, by = 33 + (pose === 'walk' ? -bob : 0), hy = 15 + bob - (pose === 'walk' ? bob * 2 : 0);
    const cx = X;
    if (silk) knight(b, pose, dir, f, by, hy);
    else { // the robot, down to its eyes
    // feet
    if (!sit) { const l = pose === 'walk' ? [0, -2, 0, 0][f % 4] : 0, r = pose === 'walk' ? [0, 0, 0, -2][f % 4] : 0;
      px(X - 5, 42, 4, 4 + l, tone(o.leg || '#3a4160', -0.1)); px(X + 1, 42, 4, 4 + r, tone(o.leg || '#3a4160', -0.25));
      px(X - 6, 45 + l, 5, 3, '#2a2438'); px(X + 1, 45 + r, 5, 3, '#2a2438'); px(X - 5, 45 + l, 3, 1, '#57506e'); px(X + 2, 45 + r, 3, 1, '#57506e'); }
    // body
    px(X - 7, by + 1, 14, 9, co); px(X - 6, by, 12, 11, co); px(X - 6, by + 1, 12, 9, cl); px(X + 3, by + 1, 3, 9, cd); px(X - 6, by + 1, 2, 7, tone(cl, 0.3));
    if (dir !== 0) {
      const n = X + dir;
      if (o.kind === 'vest') { px(n - 1, by + 1, 2, 9, '#fff6df'); px(X - 6, by + 5, 12, 2, '#ffe27a'); }
      if (o.kind === 'overall') { px(X - 6, by + 1, 12, 3, '#f4efe4'); px(X - 4, by + 1, 2, 3, cl); px(X + 2, by + 1, 2, 3, cl); px(n - 2, by + 5, 4, 3, tone(cl, 0.28)); }
      if (o.kind === 'suit') { px(n - 2, by + 1, 4, 5, '#ffffff'); px(n - 1, by + 1, 2, 1, '#e0483e'); px(n, by + 2, 1, 4, '#e0483e'); }
      if (o.kind === 'coat') { px(n, by + 1, 1, 9, cd); px(n + 2, by + 4, 2, 2, '#5f8fd6'); }
      if (o.kind === 'tank') { px(X - 6, by + 7, 12, 3, '#3a4160'); px(X - 6, by + 6, 12, 1, '#ffffff'); }
      if (o.kind === 'stripe') { px(X - 6, by + 2, 12, 1, '#31406b'); px(X - 6, by + 5, 12, 1, '#31406b'); px(X - 6, by + 8, 12, 1, '#31406b'); }
      if (o.kind === 'strap') { for (let i = 0; i < 9; i++) px(X - 5 + i, by + 1 + i, 2, 1, '#8a5a34'); }
      if (o.kind === 'tweed') { px(n - 2, by + 1, 4, 2, '#f4efe4'); px(n, by + 4, 1, 1, '#f2c75c'); px(n, by + 7, 1, 1, '#f2c75c'); }
    } else if (o.kind === 'stripe') { px(X - 6, by + 2, 12, 1, '#31406b'); px(X - 6, by + 5, 12, 1, '#31406b'); px(X - 6, by + 8, 12, 1, '#31406b'); }
    // arms
    const arm = (x, y, h) => { px(x - 1, y, 4, h + 1, co); px(x, y, 2, h, cl); px(x - 1, y + h, 4, 3, dk); px(x, y + h, 2, 2, c); };
    if (lift || yoga) { const up = lift ? (f % 8 > 3 ? 0 : 5) : 3; [-1, 1].forEach(q => { const ax = X + q * 13 - 2; px(X + (q < 0 ? -13 : 7), by + 1, 6, 4, co); px(X + (q < 0 ? -12 : 7), by + 2, 5, 2, cl); px(ax, 8 + up, 4, by - 4 - up, co); px(ax + 1, 9 + up, 2, by - 6 - up, cl); px(ax - 1, 5 + up, 6, 5, dk); px(ax, 6 + up, 4, 3, c); });
      if (lift) { px(2, 5 + up, 40, 3, '#3a4160'); px(2, 5 + up, 40, 1, '#aeb7d0'); [[1, 5], [38, 5]].forEach(([x, w]) => { px(x, up, w, 13, '#2a2438'); px(x + 1, 1 + up, w - 2, 11, '#e0584a'); px(x + 1, 1 + up, 1, 11, '#ff9a80'); }); } }
    else if (read) { arm(X - 9, by + 2, 4); arm(X + 7, by + 2, 4); }
    else if (pose === 'type') { arm(X - 9, by + 2 + (f % 2), 4); arm(X + 7, by + 3 - (f % 2), 4); }
    else if (pose === 'wave') { arm(X - 9, by + 2, 5); const up = f % 2; px(X + 7, by + 1, 6, 4, co); px(X + 7, by + 2, 5, 2, cl); px(X + 11 + up, by - 8, 4, 12, co); px(X + 12 + up, by - 7, 2, 10, cl); px(X + 10 + up * 2, by - 12, 6, 5, dk); px(X + 11 + up * 2, by - 11, 4, 3, c); }
    else { arm(X - 9, by + 2 + (pose === 'walk' && f % 4 === 1 ? -1 : 0), 5); arm(X + 7, by + 2 + (pose === 'walk' && f % 4 === 3 ? -1 : 0), 5); }
    // head
    const hw = 11, hh = 9, cyy = hy + hh, S = SH[b.shape] || SH.round, IN = (i, j) => S((i + 0.5) / hw, (j + 0.5) / hh);
    for (let j = -hh; j < hh; j++) for (let i = -hw; i < hw; i++) if (IN(i, j)) {
      const edge = !IN(i - 1, j) || !IN(i + 1, j) || !IN(i, j - 1) || !IN(i, j + 1) || i === -hw || i === hw - 1 || j === -hh || j === hh - 1;
      const u = i / hw, v = j / hh, l = -u * 0.5 - v;
      px(cx + i, cyy + j, 1, 1, edge ? dk : l > 0.72 ? hi : l < -0.55 || u > 0.72 ? sh : c);
    }
    if (dir !== 0) {
      const ex = cx + dir * 3, blink = f === 9 && pose !== 'walk';
      [-5, 2].forEach(q => { if (blink) px(ex + q, cyy + 1, 3, 1, '#fff'); else { px(ex + q, cyy - 3, 3, 6, '#ffffff'); px(ex + q, cyy + 2, 3, 1, '#dfe4f2'); } });
      if (o.glasses) { [-6, 1].forEach(q => { px(ex + q, cyy - 4, 5, 1, '#2a2438'); px(ex + q, cyy + 3, 5, 1, '#2a2438'); px(ex + q, cyy - 3, 1, 6, '#2a2438'); px(ex + q + 4, cyy - 3, 1, 6, '#2a2438'); }); px(ex - 1, cyy - 1, 2, 1, '#2a2438'); }
    }
    }
    if (read) { const bx = X + dir * 2; px(bx - 9, by + 3, 18, 9, '#4b1f22'); px(bx - 8, by + 2, 8, 9, '#fffaf0'); px(bx + 1, by + 2, 7, 9, '#f1e6d2'); px(bx, by + 3, 1, 8, '#b59f86'); [4, 6, 8].forEach(q => { px(bx - 7, by + q, 5, 1, '#a59ab0'); px(bx + 2, by + q, f % 10 > 6 ? 3 : 5, 1, '#a59ab0'); }); }
    // headwear
    const t = hy;
    if (o.hat === 'hard') { px(cx - 8, t - 3, 16, 6, '#9a6410'); px(cx - 7, t - 4, 14, 6, '#f6c431'); px(cx - 5, t - 5, 10, 1, '#9a6410'); px(cx - 1, t - 5, 3, 6, '#ffe58a'); px(cx + 4, t - 3, 3, 5, '#dd9f1c'); px(cx - 11, t + 2, 22, 2, '#9a6410'); px(cx - 10, t + 1, 20, 2, '#f6c431'); px(cx - 10, t + 1, 9, 1, '#ffe58a'); }
    if (o.hat === 'post') { px(cx - 8, t - 3, 16, 6, '#1d2444'); px(cx - 7, t - 2, 14, 4, '#34427e'); px(cx - 7, t - 2, 6, 1, '#5a6ab0'); px(cx - 8, t + 1, 16, 1, '#f2c75c'); px(cx + (dir || 1) * 2 - 1, t - 2, 3, 3, '#f2c75c'); if (dir) px(cx + (dir > 0 ? -2 : -10), t + 2, 12, 2, '#1d2444'); }
    if (o.hat === 'beret') { px(cx - 9, t - 1, 17, 4, '#4d1330'); px(cx - 8, t - 3, 15, 5, '#4d1330'); px(cx - 8, t - 2, 14, 4, '#a82a58'); px(cx - 7, t - 2, 7, 1, '#d9608b'); px(cx - 2, t - 5, 2, 3, '#4d1330'); }
    if (o.hat === 'headset') { px(cx - 9, t - 1, 18, 2, '#2a2438'); px(cx - 12, t + 5, 4, 7, '#2a2438'); px(cx + 8, t + 5, 4, 7, '#2a2438'); px(cx - 11, t + 6, 2, 4, '#6d6790'); px(cx - 11, t + 1, 2, 4, '#2a2438'); px(cx + 9, t + 1, 2, 4, '#2a2438'); if (dir) { px(cx - 11, t + 12, 5, 1, '#2a2438'); px(cx - 7, t + 13, 3, 2, '#e0483e'); } }
    if (o.hat === 'loupe') { px(cx - 10, t + 3, 20, 2, '#4a3a2c'); px(cx + (dir || 1) * 4 - 3, t - 1, 7, 6, '#4a3a2c'); px(cx + (dir || 1) * 4 - 2, t, 5, 4, '#a8e4f4'); px(cx + (dir || 1) * 4 - 2, t, 2, 2, '#ffffff'); }
    if (o.hat === 'band') { px(cx - 11, t + 3, 22, 4, dk); px(cx - 10, t + 4, 20, 2, '#ffffff'); px(cx - 10, t + 5, 20, 1, '#ff6b57'); }
    if (o.hat === 'pencil') { px(cx - 13, t + 4, 3, 2, '#2a2438'); for (let i = 0; i < 9; i++) px(cx + 5 + i, t + 4 - i, 2, 2, i > 6 ? '#e98a8a' : '#f6c431'); }
    if (o.hat === 'visor') { px(cx - 10, t + 2, 20, 3, '#154a38'); px(cx - 9, t + 2, 18, 1, '#44b98a'); if (dir) px(cx + (dir > 0 ? -2 : -12), t + 4, 14, 2, '#1f6b51'); }
    if (o.hat === 'cap') { px(cx - 8, t - 2, 16, 5, '#24304f'); px(cx - 6, t - 4, 12, 3, '#24304f'); px(cx - 7, t - 2, 14, 4, '#4a68a8'); px(cx - 5, t - 3, 10, 2, '#4a68a8'); px(cx - 5, t - 3, 5, 1, '#8fabe0'); if (dir) px(cx + (dir > 0 ? 0 : -12), t + 2, 12, 2, '#24304f'); }
    // held props
    if (dir !== 0 && !['type', 'lift', 'read', 'yoga'].includes(pose)) {
      const hx = X - 11;
      if (o.prop === 'mail') { px(hx - 4, by + 7, 10, 7, '#6f5140'); px(hx - 3, by + 8, 8, 5, '#fffaf0'); px(hx - 2, by + 8, 1, 1, '#b99'); px(hx, by + 10, 2, 1, '#c88'); px(hx + 3, by + 8, 1, 1, '#b99'); }
      if (o.prop === 'book') { px(hx - 3, by + 5, 8, 9, '#4b1f22'); px(hx - 2, by + 6, 6, 7, '#b5473d'); px(hx - 1, by + 8, 4, 1, '#f2c75c'); }
      if (o.prop === 'roll') { px(hx - 4, by + 6, 11, 5, '#27406e'); px(hx - 3, by + 7, 9, 3, '#e8f1ff'); px(hx - 3, by + 9, 9, 1, '#a9c6f0'); }
      if (o.prop === 'board') { px(hx - 3, by + 4, 8, 10, '#5b3c22'); px(hx - 2, by + 6, 6, 7, '#fffaf0'); px(hx - 1, by + 8, 4, 1, '#8d88a8'); px(hx - 1, by + 10, 3, 1, '#8d88a8'); px(hx, by + 4, 2, 1, '#cfd3e2'); }
      if (o.prop === 'mug') { px(hx - 2, by + 7, 6, 6, '#5b3c52'); px(hx - 1, by + 8, 4, 4, '#ffffff'); px(hx - 1, by + 8, 4, 1, '#7a4a2c'); }
      if (o.prop === 'horn') { px(hx - 6, by + 4, 4, 9, '#7a2b1d'); px(hx - 5, by + 5, 3, 7, '#ff8a5c'); px(hx - 2, by + 6, 5, 5, '#7a2b1d'); px(hx - 2, by + 7, 5, 3, '#fff1dc'); }
    }
    C = keep; box_ = kb; GRADE = kg; return cache[k] = cv;
  }

  /* ---------- furniture: {x,y = sort anchor, draw} ---------- */
  let items = [];
  const add = (k, draw, anim) => items.push({ k, draw, anim });
  function plant(x, y, s = 1, pot = '#d98b62') {
    add(x + y + 0.3, () => { const [a, b] = P(x, y); shade(x - 0.5, y - 0.3, 1.1, 0.9, 0.18); disc(a, b - 1, 5, 2, tone(pot, -0.5)); px(a - 5, b - 8, 10, 7, pot); px(a + 1, b - 8, 4, 7, tone(pot, -0.22)); px(a - 6, b - 10, 12, 3, tone(pot, 0.18)); px(a - 6, b - 8, 12, 1, tone(pot, -0.3));
      const g = ['#2f6b4c', '#43895c', '#62a86c', '#93c97f'], L = s > 1 ? [[0, -34, 5, 9], [-8, -27, 6, 7], [8, -26, 6, 7], [-12, -18, 6, 5], [12, -17, 6, 5], [-4, -20, 6, 7], [5, -18, 6, 6]] : [[0, -20, 4, 6], [-6, -16, 4, 5], [6, -15, 4, 5], [0, -12, 5, 4]];
      L.forEach(([dx, dy, rx, ry], i) => { disc(a + dx, b + dy, rx, ry, g[0]); disc(a + dx, b + dy - 1, rx - 1, ry - 1, g[1 + (i % 2)]); disc(a + dx - 1, b + dy - 2, Math.max(1, rx - 3), Math.max(1, ry - 3), g[3]); }); });
  }
  function desk(x, y, on) {
    // chair behind, desk, monitor facing the robot
    add(x + y - 0.75, () => { shade(x + 0.75, y - 1.15, 1.2, 1, 0.16); box(x + 0.85, y - 1.1, 3, 0.9, 0.85, 4, '#4b5878'); box(x + 0.85, y - 1.2, 7, 0.9, 0.18, 13, '#5c6b90'); });
    add(x + y + 1.4, () => {
      shade(x - 0.1, y + 0.3, 2.9, 1.3, 0.2);
      box(x + 0.08, y + 0.1, 0, 0.14, 1, 13, '#e9e2d4'); box(x + 2.38, y + 0.1, 0, 0.14, 1, 13, '#e9e2d4'); box(x + 1.7, y + 0.2, 2, 0.6, 0.8, 11, '#f1ebdf'); { const q = P(x + 2, y + 1, 9); px(q[0] - 2, q[1] - 1, 3, 1, '#a08f7c'); }
      box(x, y, 13, 2.6, 1.2, 2, '#e0b580');
      const g = on ? '#8fe3ff' : '#6b7390';
      box(x + 1.72, y + 0.42, 15, 0.5, 0.3, 1, '#aab1c6'); box(x + 1.45, y + 0.5, 17, 1.02, 0.12, 11, '#d9deea', { s: '#c3cadb', e: '#8d95ad' }); { const q = P(x + 1.96, y + 0.62, 23); px(q[0] - 1, q[1], 2, 2, g); }
      box(x + 0.62, y + 0.55, 15, 0.75, 0.3, 1, '#f5f2ea');
      { const q = P(x + 0.25, y + 0.55, 15); px(q[0] - 2, q[1] - 4, 4, 5, '#fff'); px(q[0] + 1, q[1] - 4, 1, 5, '#cfc8da'); px(q[0] - 2, q[1] - 4, 4, 1, '#8a5a3c'); }
    });
  }
  function buildOffice() {
    const xs = [2.3, 6.0, 9.7], ys = [3.3, 6.6, 9.9];
    ys.forEach((y, r) => xs.forEach((x, c) => desk(x, y, (r === 1 && c !== 1))));
    // wall side: cabinets
    add(1.2, () => { box(0.15, 0.2, 0, 1.0, 0.9, 30, '#8fae95'); [8, 18].forEach(z => { const a = P(0.2, 1.1, z), b = P(1.1, 1.1, z); line(a, b, '#5f7f6a'); }); });
    // server racks
    [12.0, 13.1].forEach((x, i) => add(x + 1.2, () => { shade(x - 0.1, 0.8, 1.2, 0.7, 0.2); box(x, 0.15, 0, 0.95, 1.0, 44, '#39415c'); for (let z = 5; z < 41; z += 5) { const a = P(x + 0.1, 1.15, z), b = P(x + 0.85, 1.15, z); line(a, b, '#232941'); } }));
    // meeting room: table + stools + plant
    add(20.4, () => { const [a, b] = P(17.35, 3.15); disc(a, b + 2, 30, 14, 'rgba(40,30,70,.22)'); px(a - 4, b - 11, 8, 11, '#8c7a6a'); disc(a, b, 12, 5, '#6f6057'); disc(a, b - 11, 29, 13, '#7d5537'); disc(a, b - 13, 29, 13, '#e8c08c'); disc(a - 2, b - 14, 25, 10, '#f0cd9d'); px(a - 12, b - 18, 11, 6, '#fffdf6'); px(a - 10, b - 16, 7, 1, '#8fa7d8'); px(a - 10, b - 14, 5, 1, '#8fa7d8'); px(a + 8, b - 16, 4, 5, '#fff'); px(a + 8, b - 16, 4, 1, '#8a5a3c'); });
    [[15.4, 3.5], [16.4, 1.35], [19.2, 2.4]].forEach(([x, y]) => add(x + y - 0.2, () => { const [a, b] = P(x, y); disc(a, b, 8, 4, 'rgba(40,30,70,.2)'); px(a - 1, b - 7, 3, 7, '#5a6384'); disc(a, b - 7, 8, 4, '#33507c'); disc(a, b - 9, 8, 4, '#5f86c4'); disc(a - 1, b - 10, 5, 2, '#86a8dc'); }));
    // coffee bar along the left wall
    add(13.2, () => { shade(1.2, 12.1, 0.4, 4.6, 0.2); box(0.15, 11.9, 0, 1.15, 4.7, 17, '#6d9384'); for (let y = 13.0; y < 16.5; y += 1.17) line(P(1.3, y, 15), P(1.3, y, 1), '#3f6258'); box(0.1, 11.8, 17, 1.35, 4.9, 2, '#f3ead9');
      box(0.35, 12.5, 19, 0.7, 1.0, 14, '#e0584a'); box(0.95, 12.7, 19, 0.3, 0.6, 2, '#4a4458'); { const q = P(1.06, 13.0, 28); px(q[0] - 3, q[1], 6, 3, '#4a2030'); px(q[0] - 2, q[1] + 1, 2, 1, '#ffe27a'); }
      [14.2, 14.6, 15.0].forEach(y => { const q = P(0.8, y, 19); px(q[0] - 2, q[1] - 4, 4, 4, '#fff'); px(q[0] + 1, q[1] - 4, 1, 4, '#cfc8da'); });
      { const q = P(0.75, 16.0, 19); disc(q[0], q[1] - 1, 6, 2, '#c98f4d'); disc(q[0] - 2, q[1] - 4, 2, 2, '#e8604c'); disc(q[0] + 2, q[1] - 4, 2, 2, '#f2b33d'); disc(q[0], q[1] - 6, 2, 2, '#8dbb5c'); } });
    // sofa + table
    add(16.1, () => { shade(3.3, 12.5, 4.1, 1.9, 0.18); box(3.2, 12.1, 2, 4.0, 1.4, 6, '#cf6f4e'); box(3.2, 11.8, 2, 4.0, 0.5, 17, '#d97b58'); box(3.2, 12.1, 2, 0.45, 1.4, 11, '#d97b58'); box(6.75, 12.1, 2, 0.45, 1.4, 11, '#d97b58'); line(P(5.2, 13.5, 8), P(5.2, 12.3, 8), '#a14b35'); line(P(5.2, 13.5, 8), P(5.2, 13.5, 2), '#8c3f2f'); box(3.85, 12.35, 8, 0.7, 0.25, 8, '#f2c75c'); });
    add(20.6, () => { const [a, b] = P(5.1, 15.4); disc(a, b + 1, 16, 7, 'rgba(60,30,60,.2)'); [[-9, 0], [9, 0], [0, 3]].forEach(q => px(a + q[0], b - 7 + q[1], 2, 7, '#6b4630')); disc(a, b - 7, 16, 7, '#8a5c3b'); disc(a, b - 9, 16, 7, '#d9a46c'); disc(a - 2, b - 10, 12, 4, '#e8bb88'); px(a - 7, b - 13, 9, 4, '#4f7fbe'); px(a - 7, b - 13, 9, 1, '#9cc0ee'); px(a + 6, b - 14, 4, 5, '#fff'); px(a + 6, b - 14, 4, 1, '#8a5a3c'); });
    // plotter printing a blueprint
    add(23.9, () => { shade(9.3, 13.4, 3.2, 1.5, 0.2); box(9.35, 13.5, 0, 0.2, 0.9, 12, '#5a6384'); box(11.95, 13.5, 0, 0.2, 0.9, 12, '#5a6384'); poly([P(9.75, 14.45, 13), P(11.75, 14.45, 13), P(11.75, 15.0, 1), P(9.75, 15.0, 1)], '#3f78c9'); line(P(10.05, 14.6, 10), P(11.4, 14.6, 10), '#d7e8ff'); line(P(10.05, 14.75, 7), P(10.9, 14.75, 7), '#d7e8ff'); line(P(11.4, 14.6, 10), P(11.4, 14.85, 4), '#d7e8ff'); box(9.2, 13.3, 12, 3.1, 1.15, 9, '#eceff6'); box(9.2, 13.3, 21, 3.1, 0.6, 3, '#3c455f'); { const q = P(11.95, 14.45, 18); px(q[0] - 3, q[1] - 1, 4, 2, '#59d68c'); } });
    // your desk
    add(33.4, () => { shade(15.6, 15.0, 4.0, 1.6, 0.22); box(15.7, 14.75, 0, 3.6, 1.3, 15, '#7b4a34'); for (let x = 16.6; x < 19; x += 0.9) line(P(x, 16.05, 13), P(x, 16.05, 1), '#4c2a24'); box(15.55, 14.6, 15, 3.9, 1.6, 2, '#a5673f'); box(16.9, 15.0, 17, 1.2, 0.75, 1, '#f7f3ea'); box(18.5, 14.9, 17, 0.3, 0.3, 1, '#f2c75c'); { const q = P(16.1, 15.4, 17); px(q[0] - 1, q[1] - 9, 2, 9, '#c79a3d'); px(q[0] - 5, q[1] - 14, 10, 5, '#2f7a5c'); px(q[0] - 5, q[1] - 14, 10, 1, '#63b48f'); px(q[0] - 4, q[1] - 9, 8, 1, '#ffeaa0'); disc(q[0], q[1], 4, 1, '#8f6a24'); } });
    // low planter divider
    add(21.2, () => { shade(13.2, 7.7, 5.6, 0.8, 0.18); box(13.2, 7.3, 0, 5.4, 0.8, 10, '#f1ebdf'); for (let i = 0; i < 11; i++) { const q = P(13.5 + i * 0.49, 7.7, 10); disc(q[0], q[1] - 3 - (i % 3), 5, 4 + (i % 2), '#2f6b4c'); disc(q[0] - 1, q[1] - 5 - (i % 3), 4, 3, i % 2 ? '#4d9361' : '#62a86c'); px(q[0] - 2, q[1] - 7 - (i % 3), 2, 1, '#a5d68d'); } });
    plant(1.0, 10.7, 2); plant(13.6, 10.2, 2, '#e8e0d2'); plant(19.4, 9.0, 1); plant(6.5, 16.6, 1, '#5f86a8'); plant(19.5, 5.6, 1, '#e8e0d2'); plant(1.9, 16.5, 1, '#f2c75c'); plant(13.2, 16.2, 1);
    // glass partitions of the meeting room
    const glass = (a, b, along) => add(along === 'x' ? a + b + 0.6 : a + b + 0.5, () => { const g = 'rgba(190,226,240,.26)'; if (along === 'x') { faceS(a, b, 2, 1.35, 40, g); line(P(a, b, 42), P(a + 1.35, b, 42), '#f7fbff'); line(P(a, b, 2), P(a + 1.35, b, 2), '#8ea0bf'); line(P(a, b, 42), P(a, b, 2), '#c9d6e8'); const q = P(a + 0.4, b, 34); for (let i = 0; i < 9; i++) px(q[0] + 8 - i, q[1] + 4 + i * 2, 2, 2, 'rgba(255,255,255,.35)'); } else { faceE(a, b, 2, 1.5, 40, g); line(P(a, b, 42), P(a, b + 1.5, 42), '#f7fbff'); line(P(a, b, 2), P(a, b + 1.5, 2), '#8ea0bf'); line(P(a, b + 1.5, 42), P(a, b + 1.5, 2), '#c9d6e8'); } });
    for (let y = 0; y < 4.4; y += 1.5) glass(14.5, y, 'y');
    for (let x = 14.5; x < 18.5; x += 1.35) glass(x, 6.2, 'x');
  }

  /* ---------- room shell ---------- */
  const wallL = (y0, y1, z0, z1, c) => poly([P(0, y0, z1), P(0, y1, z1), P(0, y1, z0), P(0, y0, z0)], c);
  const wallR = (x0, x1, z0, z1, c) => poly([P(x0, 0, z1), P(x1, 0, z1), P(x1, 0, z0), P(x0, 0, z0)], c);
  function skyline(wall, a, b, z0, z1, night) {
    const n = 6, dz = (z1 - z0) / n, sky = night ? ['#0f1836', '#142046', '#1b2a58', '#25366a', '#31427a', '#3f4d86'] : ['#7fc0ea', '#92cbee', '#a7d7f2', '#bde2f4', '#d5ecf2', '#ecf3ea'];
    for (let i = 0; i < n; i++) wall(a, b, z1 - dz * (i + 1), z1 - dz * i, sky[i]);
    let s = Math.round(a * 7) + 3; const r = () => (s = (s * 73 + 41) % 101) / 101;
    for (let p = a; p < b - 0.1;) { const w = Math.min(0.35 + r() * 0.4, b - p), h = 5 + r() * 17; wall(p, p + w, z0, z0 + h, night ? '#1a2348' : r() > 0.5 ? '#9dbccb' : '#b3cdd6'); if (night) for (let z = 3; z < h - 2; z += 4) if (r() > 0.4) wall(p + 0.1, p + 0.2, z0 + z, z0 + z + 2, '#ffd98a'); p += w; }
    if (!night) { wall(a + 0.4, a + 1.3, z1 - 12, z1 - 9, '#f6fbfb'); wall(a + 0.7, a + 1.1, z1 - 9, z1 - 7, '#f6fbfb'); }
  }
  function shellOffice(night) {
    // slab
    poly([P(0, D, 0), P(W, D, 0), P(W, D, -12), P(0, D, -12)], '#a97c55'); poly([P(W, 0, 0), P(W, D, 0), P(W, D, -12), P(W, 0, -12)], '#7f5a48');
    poly([P(0, D, -9), P(W, D, -9), P(W, D, -12), P(0, D, -12)], '#8a6247'); poly([P(W, 0, -9), P(W, D, -9), P(W, D, -12), P(W, 0, -12)], '#65453c');
    // planks run along x
    const base = ['#d8ad7b', '#d3a674', '#ddb484', '#cfa06e', '#d9b080'];
    for (let y = 0; y < D; y += 0.5) { let x = -(rnd() * 3); while (x < W) { const w = 2.4 + rnd() * 2.4, a = Math.max(0, x), e = Math.min(W, x + w); if (e > a) { const c = base[(rnd() * 5) | 0]; floorQ(a, y, e - a, 0.5, c); if (e < W) line(P(e, y), P(e, y + 0.5), tone(c, -0.2)); } x += w; } line(P(0, y), P(W, y), '#c39565'); }
    // rugs / zones
    const rug = (x, y, w, d, c, c2) => { floorQ(x, y, w, d, tone(c, -0.22)); floorQ(x + 0.12, y + 0.12, w - 0.24, d - 0.24, c); floorQ(x + 0.4, y + 0.4, w - 0.8, d - 0.8, c2); floorQ(x + 0.55, y + 0.55, w - 1.1, d - 1.1, c); };
    floorQ(14.5, 0, 5.5, 6.2, '#8ea7c9'); for (let i = 0; i < 12; i++) for (let j = 0; j < 13; j++) if ((i + j) % 2) floorQ(14.5 + i * 0.4583, j * 0.4769, 0.4583, 0.4769, '#98b0d0');
    floorQ(11.6, 0, 2.9, 2.2, '#7c86a3'); for (let i = 0; i < 5; i++) line(P(11.6 + i * 0.72, 0), P(11.6 + i * 0.72, 2.2), '#6a7390'); line(P(11.6, 1.1), P(14.5, 1.1), '#6a7390');
    rug(2.5, 11.4, 5.4, 5.2, '#7fa392', '#e9dfc9'); rug(13.6, 10.9, 5.9, 5.7, '#e9a94a', '#fbe3ae');
    // sunlight from the left windows
    if (!night) [[1.0, 4.4], [5.2, 8.6], [9.2, 11.4]].forEach(([a, b]) => { const s = 'rgba(255,232,168,.34)', m = (b - a) / 2; [[a, a + m - 0.12], [a + m + 0.12, b]].forEach(([p, q]) => poly([P(1.2, p + 0.6), P(1.2, q + 0.6), P(6.2, q + 2.4), P(6.2, p + 2.4)], s)); });
    // walls
    wallL(0, D, 0, WALL, '#efe4d0'); wallR(0, W, 0, WALL, '#f8efde');
    wallL(0, D, 0, 18, '#7f9f8b'); wallR(0, W, 0, 18, '#93b29c'); for (let y = 0.6; y < D; y += 0.6) line(P(0, y, 17), P(0, y, 3), '#708f7d'); for (let x = 0.6; x < W; x += 0.6) line(P(x, 0, 17), P(x, 0, 3), '#83a38e');
    wallL(0, D, 18, 20, '#fff8ea'); wallR(0, W, 18, 20, '#fffaf0'); wallL(0, D, 0, 3, '#5f7d6d'); wallR(0, W, 0, 3, '#6f8f7b');
    floorQ(0, 0, 1.1, D, 'rgba(70,40,70,.10)'); floorQ(0, 0, W, 0.5, 'rgba(70,40,70,.14)');
    // wall caps
    poly([P(-0.35, -0.35, WALL), P(0, 0, WALL), P(0, D, WALL), P(-0.35, D, WALL)], '#fffaf0'); poly([P(-0.35, -0.35, WALL), P(W, -0.35, WALL), P(W, 0, WALL), P(0, 0, WALL)], '#ffffff');
    poly([P(-0.35, D, WALL), P(0, D, WALL), P(0, D, -12), P(-0.35, D, -12)], '#d9cbb6'); poly([P(W, -0.35, WALL), P(W, 0, WALL), P(W, 0, -12), P(W, -0.35, -12)], '#c4b3a4');
    // windows
    [[1.0, 4.4], [5.2, 8.6], [9.4, 11.4]].forEach(([a, b]) => { wallL(a - 0.12, b + 0.12, 24, 59, '#b9a98f'); skyline(wallL, a, b, 26, 57, night); const m = (a + b) / 2; wallL(m - 0.06, m + 0.06, 26, 57, '#fff8ea'); wallL(a, b, 40, 41.5, '#fff8ea'); wallL(a - 0.2, b + 0.2, 22, 25, '#fffdf5'); });
    [[15.2, 17.2], [17.6, 19.6]].forEach(([a, b]) => { wallR(a - 0.12, b + 0.12, 24, 59, '#cbbca2'); skyline(wallR, a, b, 26, 57, night); wallR(a, b, 40, 41.5, '#fffaf0'); wallR(a - 0.2, b + 0.2, 22, 25, '#ffffff'); });
    // blueprint board
    wallR(1.6, 4.9, 26, 56, '#8a5c3b'); wallR(1.72, 4.78, 28, 54, '#356bb3'); for (let x = 2.1; x < 4.7; x += 0.4) line(P(x, 0, 53), P(x, 0, 29), '#4179c4'); for (let z = 32; z < 54; z += 5) line(P(1.75, 0, z), P(4.75, 0, z), '#4179c4');
    const bp = '#e6f1ff'; [[2.2, 34, 2.2, 49], [2.2, 49, 2.9, 49], [2.9, 49, 2.9, 44], [2.9, 44, 3.6, 44], [3.6, 44, 3.6, 49], [3.6, 49, 4.3, 49], [4.3, 49, 4.3, 34], [4.3, 34, 3.6, 34], [3.6, 34, 3.6, 39], [3.6, 39, 2.9, 39], [2.9, 39, 2.9, 34], [2.9, 34, 2.2, 34]].forEach(l => line(P(l[0], 0, l[1]), P(l[2], 0, l[3]), bp));
    // status screen
    wallR(5.7, 8.3, 30, 54, '#2a3048'); wallR(5.82, 8.18, 32, 52, '#1b2138'); [6, 9, 7, 12, 10, 15, 13].forEach((h, i) => wallR(6.0 + i * 0.3, 6.2 + i * 0.3, 34, 34 + h, i === 5 ? '#ffc65c' : '#5cc8e8'));
    // door (lift)
    wallR(9.2, 11.2, 0, 48, '#b8a78f'); wallR(9.35, 11.05, 0, 46, '#c9d0dd'); wallR(10.17, 10.23, 0, 46, '#7f88a0'); wallR(9.4, 9.55, 3, 44, '#e6ebf3'); wallR(10.3, 10.45, 3, 44, '#e6ebf3'); wallR(9.9, 10.5, 50, 54, '#2a3048'); wallR(10.1, 10.3, 51, 53, '#ffc65c'); wallR(11.35, 11.5, 20, 25, '#8c94a8');
    // clock
    { const q = P(13.2, 0, 56); disc(q[0], q[1], 6, 6, '#4b3c4a'); disc(q[0], q[1], 5, 5, '#fffdf5'); px(q[0], q[1] - 3, 1, 4, '#4b3c4a'); px(q[0], q[1], 3, 1, '#e0483e'); }
    // shelf over the coffee bar
    wallL(12.4, 16.2, 40, 42, '#b98a5c'); [12.8, 13.4, 14.4, 15.1, 15.7].forEach((y, i) => wallL(y, y + 0.35, 42, 47 + (i % 3) * 2, ['#e0584a', '#f2c75c', '#5f86c4', '#fff', '#62a86c'][i]));
  }

  /* ---------- shared shell parts for the smaller rooms ---------- */
  function slab(a, b) { poly([P(0, D, 0), P(W, D, 0), P(W, D, -12), P(0, D, -12)], a); poly([P(W, 0, 0), P(W, D, 0), P(W, D, -12), P(W, 0, -12)], b); poly([P(0, D, -9), P(W, D, -9), P(W, D, -12), P(0, D, -12)], tone(a, -0.2)); poly([P(W, 0, -9), P(W, D, -9), P(W, D, -12), P(W, 0, -12)], tone(b, -0.2)); }
  function planks(base, gap, step = 0.5) { for (let y = 0; y < D; y += step) { let x = -(rnd() * 3); while (x < W) { const w = 2 + rnd() * 2.2, a = Math.max(0, x), e = Math.min(W, x + w); if (e > a) { const c = base[(rnd() * base.length) | 0]; floorQ(a, y, e - a, step, c); if (e < W) line(P(e, y), P(e, y + step), tone(c, -0.2)); } x += w; } line(P(0, y), P(W, y), gap); } }
  function walls(l, rr, capL, capR) { wallL(0, D, 0, WALL, l); wallR(0, W, 0, WALL, rr); poly([P(-0.35, -0.35, WALL), P(0, 0, WALL), P(0, D, WALL), P(-0.35, D, WALL)], capL); poly([P(-0.35, -0.35, WALL), P(W, -0.35, WALL), P(W, 0, WALL), P(0, 0, WALL)], capR); poly([P(-0.35, D, WALL), P(0, D, WALL), P(0, D, -12), P(-0.35, D, -12)], tone(l, -0.18)); poly([P(W, -0.35, WALL), P(W, 0, WALL), P(W, 0, -12), P(W, -0.35, -12)], tone(rr, -0.3)); }
  const rug = (x, y, w, d, c, c2) => { floorQ(x, y, w, d, tone(c, -0.24)); floorQ(x + 0.12, y + 0.12, w - 0.24, d - 0.24, c); floorQ(x + 0.35, y + 0.35, w - 0.7, d - 0.7, c2); floorQ(x + 0.48, y + 0.48, w - 0.96, d - 0.96, c); };
  const BOOKS = ['#c8503f', '#e2a93b', '#3f78b9', '#f1e4c8', '#4f8f68', '#8a5aa8', '#d9784f', '#2f5f78', '#b94b6b'];

  /* ---------- library ---------- */
  function shelfR(x0, x1, seed) { // tall bookcase on the right-hand wall, books facing the room
    add(x0 + 1.0, () => { let s = seed; const r = () => (s = (s * 16807) % 2147483647) / 2147483647; shade(x0, 0.7, x1 - x0, 0.55, 0.22); box(x0, 0.05, 0, x1 - x0, 0.7, 58, '#8a5638'); const y = 0.75;
      for (let k = 0; k < 4; k++) { const z = 4 + k * 13.5; faceS(x0 + 0.1, y, z, x1 - x0 - 0.2, 11, '#4a2a26'); for (let x = x0 + 0.16; x < x1 - 0.25;) { const w = 0.13 + r() * 0.1, h = 6 + Math.round(r() * 4); if (r() > 0.1) { const c = BOOKS[(r() * 9) | 0]; faceS(x, y, z, w, h, c); faceS(x, y, z + h - 2, w, 1, tone(c, 0.4)); } x += w + 0.01; } line(P(x0 + 0.1, y, z), P(x1 - 0.1, y, z), '#c08a5c'); } });
  }
  function shelfL(y0, y1, seed) {
    add(y0 + 1.0, () => { let s = seed; const r = () => (s = (s * 16807) % 2147483647) / 2147483647; shade(0.7, y0, 0.55, y1 - y0, 0.22); box(0.05, y0, 0, 0.7, y1 - y0, 58, '#8a5638'); const x = 0.75;
      for (let k = 0; k < 4; k++) { const z = 4 + k * 13.5; faceE(x, y0 + 0.1, z, y1 - y0 - 0.2, 11, '#3c2226'); for (let y = y0 + 0.16; y < y1 - 0.25;) { const w = 0.13 + r() * 0.1, h = 6 + Math.round(r() * 4); if (r() > 0.1) { const c = tone(BOOKS[(r() * 9) | 0], -0.14); faceE(x, y, z, w, h, c); faceE(x, y, z + h - 2, w, 1, tone(c, 0.35)); } y += w + 0.01; } line(P(x, y0 + 0.1, z), P(x, y1 - 0.1, z), '#a8744c'); } });
  }
  const pile = (a, b, n, s = 0) => { for (let i = 0; i < n; i++) { const c = BOOKS[(i * 4 + s) % 9], o = (i * 7 + s) % 3 - 1; px(a - 5 + o, b - 3 - i * 3, 10, 3, tone(c, -0.35)); px(a - 5 + o, b - 3 - i * 3, 10, 2, c); px(a + 3 + o, b - 3 - i * 3, 2, 2, '#fff6e2'); } };
  function buildLibrary() {
    shelfR(1.0, 4.2, 11); shelfR(4.3, 7.5, 57); shelfR(9.7, 12.8, 91); shelfL(1.0, 3.6, 23); shelfL(7.5, 10.6, 77);
    // ladder leaning on the shelves
    add(6.9, () => { const a = P(5.2, 1.6), b = P(5.2, 0.8, 56), e = P(5.75, 1.6), g = P(5.75, 0.8, 56); [[a, b], [e, g]].forEach(([p, q]) => { line(p, q, '#f0c98e'); line([p[0] + 1, p[1]], [q[0] + 1, q[1]], '#a06c3e'); }); for (let i = 1; i < 10; i++) { const u = i / 10; line([a[0] + (b[0] - a[0]) * u, a[1] + (b[1] - a[1]) * u], [e[0] + (g[0] - e[0]) * u, e[1] + (g[1] - e[1]) * u], '#dba968'); } });
    // reading table with green lamps
    [[4.6, 3.5], [7.0, 3.5]].forEach(([x, y]) => add(x + y - 0.3, () => { box(x, y - 0.4, 4, 0.9, 0.8, 4, '#7c3d35'); box(x, y - 0.5, 8, 0.9, 0.16, 14, '#96493d'); }));
    add(13.0, () => { shade(3.6, 4.6, 5.9, 2.0, 0.24); [[3.8, 4.4], [8.9, 4.4], [3.8, 5.7], [8.9, 5.7]].forEach(([x, y]) => box(x, y, 0, 0.25, 0.25, 13, '#6f4030')); box(3.6, 4.2, 13, 5.8, 1.9, 3, '#a9683f'); floorQ(3.9, 4.45, 5.2, 1.4, '#3f7a62', 16); line(P(3.9, 5.85, 16), P(9.1, 5.85, 16), '#79b596');
      [[5.9, 5.2], [8.5, 5.2]].forEach(([x, y]) => { const q = P(x, y, 16); disc(q[0], q[1], 4, 1, '#8f6a24'); px(q[0] - 1, q[1] - 9, 2, 9, '#e2b548'); px(q[0] - 6, q[1] - 14, 12, 5, '#256b4c'); px(q[0] - 5, q[1] - 15, 10, 2, '#4fae7f'); px(q[0] - 6, q[1] - 10, 12, 1, '#fff0a8'); });
      { const q = P(4.4, 5.3, 16); pile(q[0], q[1], 4); } { const q = P(7.3, 5.4, 16); px(q[0] - 8, q[1] - 3, 16, 5, '#fff8ea'); px(q[0], q[1] - 3, 1, 5, '#c9b69a'); px(q[0] - 6, q[1] - 2, 4, 1, '#a59ab0'); px(q[0] + 2, q[1] - 1, 4, 1, '#a59ab0'); } });
    // armchairs, side table, floor lamp
    const arm = (x, y, c) => { add(x + y - 0.2, () => { shade(x - 0.1, y + 0.4, 2.1, 1.6, 0.2); box(x, y, 2, 1.8, 0.4, 21, c); box(x, y + 0.3, 2, 1.8, 1.2, 7, tone(c, 0.08)); box(x, y + 0.3, 2, 0.35, 1.2, 13, c); }); add(x + y + 1.9, () => box(x + 1.45, y + 0.3, 2, 0.35, 1.2, 13, c)); };
    arm(2.7, 7.8, '#c8743f'); arm(6.5, 7.8, '#3f7f8a');
    add(14.6, () => { const [a, b] = P(5.5, 8.9); disc(a, b, 9, 4, 'rgba(40,20,50,.22)'); px(a - 1, b - 10, 3, 10, '#6f4030'); disc(a, b - 10, 9, 4, '#6f4030'); disc(a, b - 12, 9, 4, '#b97848'); pile(a - 2, b - 11, 2, 3); px(a + 4, b - 16, 4, 5, '#fff'); px(a + 4, b - 16, 4, 1, '#8a5a3c'); });
    add(10.9, () => { const [a, b] = P(2.1, 8.5); disc(a, b, 5, 2, '#5c4420'); px(a - 1, b - 46, 2, 46, '#c79a3d'); px(a - 8, b - 56, 16, 10, '#e8c58c'); px(a - 6, b - 58, 12, 3, '#f6dcae'); px(a + 4, b - 56, 4, 10, '#cfa66c'); px(a - 8, b - 46, 16, 1, '#fff3c4'); });
    // globe and loose piles
    add(18.9, () => { const [a, b] = P(11.2, 7.3); disc(a, b, 9, 4, 'rgba(40,20,50,.22)'); px(a - 6, b - 8, 2, 8, '#6f4030'); px(a + 4, b - 8, 2, 8, '#6f4030'); px(a - 1, b - 5, 2, 8, '#8a5638'); disc(a, b - 18, 11, 11, '#7a4c2c'); disc(a, b - 18, 10, 10, '#4b9fc6'); disc(a - 3, b - 21, 5, 4, '#7cc07a'); disc(a + 4, b - 14, 3, 4, '#7cc07a'); disc(a - 4, b - 25, 3, 1, '#bfe6f4'); disc(a, b - 10, 12, 3, '#b97848'); disc(a, b - 11, 10, 2, '#4b9fc6'); });
    add(14.2, () => { const q = P(10.9, 3.4); shade(10.6, 3.2, 0.8, 0.6, 0.2); pile(q[0], q[1], 6, 2); }); add(14.8, () => { const q = P(11.5, 3.5); pile(q[0], q[1], 3, 5); });
    plant(12.2, 9.9, 2, '#e8e0d2'); plant(1.4, 10.2, 1); plant(8.5, 1.0, 2, '#c8743f');
  }
  function shellLibrary(night) {
    slab('#7d4f39', '#5d3a34'); planks(['#a8734c', '#a06b45', '#b07b52', '#9a6641'], '#8a5a3a');
    rug(2.2, 7.1, 7.0, 3.5, '#a8443f', '#f0cf94'); floorQ(0, 0, 1.2, D, 'rgba(50,20,60,.14)'); floorQ(0, 0, W, 0.9, 'rgba(50,20,60,.16)');
    if (!night) poly([P(1.2, 4.4), P(1.2, 6.8), P(6.6, 9.0), P(6.6, 6.6)], 'rgba(255,226,150,.30)');
    walls('#3d6b5c', '#4a7d6b', '#efe0c4', '#f8ecd4'); wallL(0, D, 0, 16, '#704430'); wallR(0, W, 0, 16, '#80503a'); wallL(0, D, 16, 18, '#b97f55'); wallR(0, W, 16, 18, '#c98f63');
    wallL(0, D, 60, 63, '#d9b27c'); wallR(0, W, 60, 63, '#e8c590');
    wallL(3.95, 7.15, 20, 58, '#d9b27c'); skyline(wallL, 4.15, 6.95, 22, 56, night); [5.05, 6.0].forEach(m => wallL(m, m + 0.09, 22, 56, '#f2ddb4')); wallL(4.15, 6.95, 43, 44.5, '#f2ddb4');
    wallR(7.75, 9.45, 32, 54, '#c79a3d'); wallR(7.9, 9.3, 34, 52, '#f3e6c8'); wallR(8.1, 8.6, 37, 46, '#7fae8e'); wallR(8.55, 9.1, 37, 43, '#d9a05c'); wallR(8.7, 8.95, 46, 49, '#f0c04a');
  }

  /* ---------- gym ---------- */
  function treadmill(x, y) {
    add(x + y + 0.2, () => { shade(x - 0.1, y + 0.2, 1.5, 2.9, 0.2); box(x, y, 0, 1.3, 2.7, 4, '#4a5270'); floorQ(x + 0.17, y + 0.12, 0.96, 2.2, '#23283c', 4); line(P(x + 0.17, y + 0.12, 4), P(x + 0.17, y + 2.3, 4), '#ff7a5f'); line(P(x + 1.13, y + 0.12, 4), P(x + 1.13, y + 2.3, 4), '#ff7a5f'); });
    add(x + y + 3.3, () => { box(x + 0.02, y + 2.5, 4, 0.14, 0.16, 22, '#aeb7d0'); box(x + 1.14, y + 2.5, 4, 0.14, 0.16, 22, '#aeb7d0'); box(x, y + 2.35, 24, 1.3, 0.35, 5, '#e6eaf4'); const q = P(x + 0.65, y + 2.5, 30); px(q[0] - 4, q[1] - 1, 7, 2, '#59d6b0'); });
  }
  function buildGym() {
    treadmill(1.7, 1.5); treadmill(3.7, 1.5); treadmill(5.7, 1.5);
    // dumbbell rack by the mirror
    add(10.2, () => { shade(8.0, 1.2, 4.2, 0.6, 0.2); box(8.0, 0.35, 0, 0.16, 0.9, 22, '#4a5270'); box(12.0, 0.35, 0, 0.16, 0.9, 22, '#4a5270'); [8, 19].forEach(z => { box(8.0, 0.45, z, 4.1, 0.75, 2, '#6b7596'); for (let i = 0; i < 6; i++) { const q = P(8.45 + i * 0.62, 0.95, z + 2), c = ['#ff7a5f', '#f2b33d', '#4fae9f'][(i + z) % 3]; px(q[0] - 6, q[1] - 6, 4, 7, tone(c, -0.45)); px(q[0] - 5, q[1] - 5, 3, 5, c); px(q[0] - 2, q[1] - 3, 4, 2, '#c5cce0'); px(q[0] + 2, q[1] - 4, 4, 7, tone(c, -0.45)); px(q[0] + 2, q[1] - 3, 3, 5, c); } }); });
    // squat rack behind the lifting platform
    add(13.3, () => { [8.6, 11.2].forEach(x => { box(x, 4.1, 0, 0.22, 0.22, 56, '#39415c'); box(x - 0.1, 3.7, 0, 0.42, 1.2, 3, '#39415c'); }); box(8.6, 4.1, 53, 2.8, 0.22, 4, '#ff7a5f'); });
    // bench
    add(19.8, () => { shade(10.6, 8.2, 1.2, 2.2, 0.2); box(10.95, 8.3, 0, 0.5, 0.25, 8, '#4a5270'); box(10.95, 9.8, 0, 0.5, 0.25, 8, '#4a5270'); box(10.7, 8.0, 8, 1.0, 2.2, 4, '#e0584a'); });
    // mats, ball, kettlebells
    add(12.0, () => { const c = [['#8b6fd6', 1.4], ['#3fae9a', 3.6]]; c.forEach(([k, x]) => { floorQ(x, 7.0, 1.4, 3.1, tone(k, -0.35)); floorQ(x + 0.05, 7.0, 1.3, 3.0, k, 1); line(P(x + 0.05, 10.0, 1), P(x + 1.35, 10.0, 1), tone(k, 0.4)); line(P(x + 0.2, 7.3, 1), P(x + 1.2, 7.3, 1), tone(k, 0.3)); }); });
    add(16.6, () => { const [a, b] = P(7.0, 9.4); disc(a, b, 12, 5, 'rgba(40,25,70,.24)'); disc(a, b - 12, 13, 13, '#a83f5f'); disc(a, b - 12, 12, 12, '#f0718f'); disc(a - 2, b - 15, 8, 7, '#ff95a8'); disc(a - 4, b - 18, 3, 2, '#ffd3d8'); });
    [[8.3, 7.4, '#ff7a5f'], [8.9, 7.9, '#f2b33d'], [8.2, 8.3, '#4fae9f']].forEach(([x, y, c]) => add(x + y, () => { const [a, b] = P(x, y); disc(a, b, 6, 3, 'rgba(40,25,70,.24)'); px(a - 3, b - 12, 7, 5, '#2a2438'); px(a - 1, b - 10, 3, 3, '#6f7894'); disc(a, b - 4, 5, 5, '#2a2438'); disc(a, b - 4, 4, 4, '#454c68'); px(a - 2, b - 6, 5, 3, c); }));
    // punch bag on a stand
    add(5.9, () => { shade(0.5, 4.7, 1.6, 1.0, 0.2); box(0.5, 4.9, 0, 1.3, 0.8, 3, '#39415c'); box(0.6, 5.2, 3, 0.2, 0.2, 60, '#4a5270'); box(0.6, 5.2, 61, 1.1, 0.2, 3, '#4a5270'); const [a, b] = P(1.55, 5.3, 0); px(a, b - 60, 1, 8, '#c5cce0'); px(a - 6, b - 53, 13, 36, '#7c2430'); px(a - 5, b - 53, 11, 35, '#d94f4a'); px(a - 5, b - 53, 3, 35, '#f27a68'); px(a + 3, b - 53, 3, 35, '#b03a40'); px(a - 5, b - 40, 11, 4, '#fff1dc'); });
    // water cooler, towels
    add(13.2, () => { shade(12.0, 2.7, 0.8, 0.8, 0.2); box(12.0, 2.4, 0, 0.8, 0.8, 26, '#f1f4fa'); const [a, b] = P(12.4, 2.8, 26); disc(a, b - 1, 7, 3, '#4a98c8'); px(a - 7, b - 14, 14, 13, '#7cc6ea'); px(a - 6, b - 14, 3, 13, '#c4ecfa'); px(a + 4, b - 14, 3, 13, '#57a6d2'); disc(a, b - 14, 7, 3, '#a8dff4'); });
    plant(0.9, 1.0, 1, '#e8e0d2'); plant(0.9, 10.2, 1, '#f2b33d'); plant(12.4, 10.4, 1, '#4fae9f');
  }
  function shellGym(night) {
    slab('#8a8fa6', '#62677f'); floorQ(0, 0, W, D, '#b9c0d2'); for (let x = 0; x < W; x++) for (let y = 0; y < D; y++) { if ((x + y) % 2) floorQ(x, y, 1, 1, '#b1b9cd'); for (let i = 0; i < 5; i++) { const q = P(x + rnd(), y + rnd()); px(q[0], q[1], 1, 1, rnd() > 0.5 ? '#d3d8e5' : '#969fb8'); } }
    floorQ(7.9, 4.0, 4.3, 3.0, '#6f5540'); for (let i = 0; i < 6; i++) floorQ(8.0, 4.1 + i * 0.47, 4.1, 0.44, ['#d8a873', '#cf9d68'][i % 2]); floorQ(8.0, 4.1, 0.9, 2.8, '#39415c'); floorQ(11.2, 4.1, 0.9, 2.8, '#39415c');
    if (!night) [[1.2, 3.4], [4.0, 6.2]].forEach(([a, b]) => poly([P(1.0, a + 0.5), P(1.0, b + 0.5), P(5.4, b + 2.3), P(5.4, a + 2.3)], 'rgba(255,238,190,.32)'));
    floorQ(0, 0, 1.1, D, 'rgba(50,40,90,.10)'); floorQ(0, 0, W, 0.5, 'rgba(50,40,90,.14)');
    walls('#e6e9f1', '#f3f5fa', '#ffffff', '#ffffff'); wallL(0, D, 0, 14, '#4d5878'); wallR(0, W, 0, 14, '#5c6890'); wallL(0, D, 14, 17, '#ff7a5f'); wallR(0, W, 14, 17, '#ff8c70');
    [[1.0, 3.4], [3.9, 6.3], [6.8, 9.2]].forEach(([a, b]) => { wallL(a - 0.12, b + 0.12, 24, 59, '#8f98b4'); skyline(wallL, a, b, 26, 57, night); wallL((a + b) / 2 - 0.05, (a + b) / 2 + 0.05, 26, 57, '#ffffff'); });
    // mirror + pennant stripes + timer
    wallR(7.8, 12.4, 22, 58, '#8f98b4'); wallR(7.95, 12.25, 24, 56, '#bcd8e8'); [[8.5, 0.5], [9.3, 0.25], [11.2, 0.4]].forEach(([x, w]) => poly([P(x + 0.9, 0, 56), P(x + 0.9 + w, 0, 56), P(x + w, 0, 24), P(x, 0, 24)], '#d9edf6'));
    wallR(1.2, 3.6, 34, 48, '#2a3048'); [[1.45, 5], [1.8, 8], [2.15, 4], [2.5, 9], [2.85, 6], [3.2, 8]].forEach(([x, h]) => wallR(x, x + 0.2, 36, 36 + h, '#59d6b0'));
    [['#ff7a5f', 4.4], ['#f2b33d', 5.2], ['#4fae9f', 6.0]].forEach(([c, x]) => poly([P(x, 0, 54), P(x + 0.65, 0, 54), P(x + 0.65, 0, 34), P(x + 0.32, 0, 39), P(x, 0, 34)], c));
  }

  /* ---------- rooftop garden ---------- */
  const STR = [[[0.5, 10.5, 54], [6.4, 5.6, 58]], [[6.4, 5.6, 58], [12.5, 0.6, 54]], [[2.8, 2.6, 50], [6.4, 5.6, 58]]];
  const bulbs = () => STR.flatMap(([a, b]) => Array.from({ length: 8 }, (_, i) => { const u = (i + 0.5) / 8, q = P(a[0] + (b[0] - a[0]) * u, a[1] + (b[1] - a[1]) * u, a[2] + (b[2] - a[2]) * u - 14 * 4 * u * (1 - u) * 0.8); return [Math.round(q[0]), Math.round(q[1])]; }));
  function buildRoof() {
    // stair house
    add(3.4, () => { shade(0.3, 2.5, 2.9, 0.7, 0.24); box(0.3, 0.3, 0, 2.4, 2.2, 46, '#e9d8c0'); box(0.15, 0.15, 46, 2.7, 2.5, 4, '#c8694a'); faceS(0.85, 2.5, 0, 1.2, 34, '#7a4636'); faceS(0.97, 2.5, 0, 0.96, 31, '#3f7f8a'); faceS(1.1, 2.5, 17, 0.7, 10, '#ffdf9a'); const q = P(1.45, 2.5, 39); px(q[0] - 2, q[1] - 1, 4, 3, '#ffd98a'); });
    // vegetable beds
    [[0.5, 3.8, 2.9], [0.5, 7.2, 2.9]].forEach(([x, y, d], k) => add(x + y + 1.4, () => { shade(x, y, 1.6, d + 0.1, 0.2); box(x, y, 0, 1.3, d, 11, '#b97848'); floorQ(x + 0.12, y + 0.12, 1.06, d - 0.24, '#5b3a30', 11); for (let i = 0; i < 5; i++) for (let j = 0; j < 2; j++) { const q = P(x + 0.4 + j * 0.5, y + 0.4 + i * 0.52, 11); disc(q[0], q[1] - 2, 4, 3, '#2f6b4c'); disc(q[0] - 1, q[1] - 4, 3, 2, '#62a86c'); if (k) { px(q[0] + 1, q[1] - 4, 3, 3, '#e8503f'); px(q[0] + 1, q[1] - 4, 1, 1, '#ff9a80'); } else { px(q[0] - 1, q[1] - 7, 3, 2, '#ffd25c'); px(q[0], q[1] - 8, 1, 1, '#fff1b0'); } } }));
    // picnic table
    add(9.3, () => { shade(4.9, 3.8, 3.4, 0.9, 0.18); box(4.9, 3.6, 5, 3.4, 0.6, 2, '#c98a52'); box(5.1, 3.7, 0, 0.2, 0.4, 5, '#8a5638'); box(7.9, 3.7, 0, 0.2, 0.4, 5, '#8a5638'); });
    add(12.4, () => { shade(4.7, 4.8, 3.9, 1.6, 0.22); box(5.1, 4.8, 0, 0.25, 0.9, 13, '#8a5638'); box(7.9, 4.8, 0, 0.25, 0.9, 13, '#8a5638'); box(4.7, 4.5, 13, 3.8, 1.5, 2, '#dba365'); [0.5, 1.0].forEach(q => line(P(4.7, 4.5 + q, 15), P(8.5, 4.5 + q, 15), '#b97f48')); floorQ(5.9, 4.5, 1.2, 1.5, '#e0584a', 15); floorQ(6.2, 4.5, 0.25, 1.5, '#fff1dc', 15); floorQ(6.7, 4.5, 0.2, 1.5, '#fff1dc', 15);
      { const q = P(6.5, 5.2, 15); disc(q[0], q[1] - 1, 7, 3, '#fffaf0'); disc(q[0] - 2, q[1] - 4, 3, 2, '#f2b33d'); disc(q[0] + 3, q[1] - 4, 2, 2, '#e8503f'); disc(q[0], q[1] - 6, 2, 2, '#8dbb5c'); } [[5.3, 5.0], [7.7, 5.0], [7.5, 5.6]].forEach(([x, y]) => { const q = P(x, y, 15); px(q[0] - 2, q[1] - 6, 5, 6, '#ffb545'); px(q[0] - 2, q[1] - 7, 5, 2, '#fff8ea'); px(q[0] + 3, q[1] - 5, 1, 3, '#d98f2c'); }); });
    add(13.7, () => { shade(4.9, 6.8, 3.4, 0.9, 0.18); box(5.1, 6.7, 0, 0.2, 0.4, 5, '#8a5638'); box(7.9, 6.7, 0, 0.2, 0.4, 5, '#8a5638'); box(4.9, 6.6, 5, 3.4, 0.6, 2, '#c98a52'); });
    // barbecue
    add(12.0, () => { shade(10.0, 1.6, 2.2, 1.1, 0.22); [[10.1, 1.3], [11.6, 1.3], [10.1, 2.1], [11.6, 2.1]].forEach(([x, y]) => box(x, y, 0, 0.14, 0.14, 13, '#39415c')); box(10.0, 1.2, 12, 1.8, 1.1, 8, '#3c4460'); floorQ(10.12, 1.32, 1.56, 0.86, '#ff8a4a', 20); for (let i = 0; i < 6; i++) line(P(10.2 + i * 0.27, 1.32, 21), P(10.2 + i * 0.27, 2.18, 21), '#23283c'); [[10.5, 1.6], [11.0, 1.9], [11.3, 1.5]].forEach(([x, y]) => { const q = P(x, y, 22); px(q[0] - 3, q[1] - 2, 7, 3, '#8c3f2f'); px(q[0] - 2, q[1] - 2, 4, 1, '#d9784f'); }); box(11.85, 1.3, 14, 0.6, 0.9, 1, '#c98a52'); });
    // sun lounger + parasol
    add(13.0, () => { shade(3.0, 8.1, 1.7, 2.4, 0.2); box(3.05, 8.0, 0, 1.2, 2.3, 5, '#f3ead9'); floorQ(3.1, 8.05, 1.1, 2.2, '#4fae9f', 5); line(P(3.5, 8.05, 5), P(3.5, 10.2, 5), '#d9f2ea'); line(P(3.85, 8.05, 5), P(3.85, 10.2, 5), '#d9f2ea'); box(3.05, 7.9, 5, 1.2, 0.35, 9, '#4fae9f'); });
    // telescope
    add(20.9, () => { const [a, b] = P(11.5, 9.0); disc(a, b, 9, 4, 'rgba(40,25,60,.24)'); line([a, b - 16], [a - 7, b + 1], '#6f4030'); line([a, b - 16], [a + 7, b + 1], '#6f4030'); line([a, b - 16], [a, b + 3], '#8a5638'); for (let i = 0; i < 20; i++) { const x = a + 8 - i, y = b - 13 - Math.round(i * 0.6); px(x, y, 2, i > 13 ? 7 : 5, '#2a3048'); px(x, y + 1, 2, i > 13 ? 4 : 2, i === 13 ? '#ffc65c' : '#5f7fc4'); } });
    plant(9.2, 0.9, 1, '#c8694a'); plant(3.9, 1.0, 2, '#5f86a8'); plant(12.4, 5.5, 1, '#e8e0d2'); plant(9.4, 10.2, 1, '#f2c75c'); plant(6.0, 0.9, 1);
    // light poles and strings on top of everything
    [[0.5, 10.5, 54], [12.5, 0.6, 54]].forEach(([x, y, z]) => add(x + y + 0.2, () => { const [a, b] = P(x, y); disc(a, b, 4, 2, '#39415c'); px(a - 1, b - z, 2, z, '#5c5470'); px(a - 1, b - z, 1, z, '#8f86a8'); }));
    add(12.1, () => { const [a, b] = P(6.4, 5.6); px(a - 1, b - 58, 2, 44, '#5c5470'); px(a - 1, b - 58, 1, 44, '#8f86a8'); });
    add(99, () => STR.forEach(([a, b]) => { let p = null; for (let i = 0; i <= 24; i++) { const u = i / 24, q = P(a[0] + (b[0] - a[0]) * u, a[1] + (b[1] - a[1]) * u, a[2] + (b[2] - a[2]) * u - 14 * 4 * u * (1 - u) * 0.8); if (p) line(p, q, '#54496a'); p = q; } }));
  }
  function shellRoof(night) {
    const bd = night ? ['#222b55', '#2a3466', '#1d2549'] : ['#b9cdd6', '#c9d8dc', '#a9c2ce'];
    const tower = (x, y, w, d, h, c) => { box(x, y, -12, w, d, h + 12, c, { edge: 0 }); for (let z = 6; z < h - 4; z += 7) { for (let q = 0.3; q < w - 0.2; q += 0.55) if ((q * 37 + z * 13 + x * 7) % 5 > 1.4) faceS(x + q, y + d, z, 0.25, 4, night ? '#ffd98a' : '#e8f1f2'); for (let q = 0.3; q < d - 0.2; q += 0.55) if ((q * 31 + z * 11 + y * 5) % 5 > 1.8) faceE(x + w, y + q, z, 0.25, 4, night ? '#d9a860' : '#d3e2e6'); } };
    [[-3.2, -3.0, 2.4, 2.4, 26, 0], [0.2, -3.2, 2.0, 2.2, 44, 1], [3.0, -2.8, 2.4, 1.8, 62, 2], [6.2, -2.9, 1.8, 2.0, 40, 0], [8.8, -2.6, 2.4, 1.6, 56, 1], [-3.0, 0.2, 2.0, 2.2, 36, 1], [-2.8, 3.2, 1.8, 2.6, 20, 2], [-2.9, 6.6, 2.0, 2.2, 34, 0]].forEach(b => tower(b[0], b[1], b[2], b[3], b[4], bd[b[5]]));
    slab('#c9b8a4', '#9c8a82'); poly([P(0, D, -2), P(W, D, -2), P(W, D, -4), P(0, D, -4)], '#e0584a'); poly([P(W, 0, -2), P(W, D, -2), P(W, D, -4), P(W, 0, -4)], '#b0433f');
    planks(['#d9b48c', '#d2ab82', '#dfbc95', '#cca47a'], '#b8906a'); floorQ(8.6, 6.0, 4.4, 5.0, '#6fa863'); for (let i = 0; i < 260; i++) { const q = P(8.7 + rnd() * 4.2, 6.1 + rnd() * 4.8); px(q[0], q[1], 1, 2, rnd() > 0.5 ? '#8cc47a' : '#5a9152'); } line(P(8.6, 6.0), P(13, 6.0), '#f3ead9'); line(P(8.6, 6.0), P(8.6, 11), '#f3ead9');
    // glass railing at the back
    const g = night ? 'rgba(120,150,220,.28)' : 'rgba(225,244,250,.5)'; wallL(0, D, 2, 20, g); wallR(0, W, 2, 20, g); wallL(0, D, 20, 22, '#f7f2ea'); wallR(0, W, 20, 22, '#ffffff'); for (let y = 0; y <= D; y += 1.375) wallL(y - 0.05, y + 0.05, 0, 21, '#b8aeb4'); for (let x = 0; x <= W; x += 1.3) wallR(x - 0.05, x + 0.05, 0, 21, '#cfc6ca'); wallL(0, D, 0, 3, '#cdbfae'); wallR(0, W, 0, 3, '#ded1c0');
  }
  function cat(x, y, tick) { const [a, b] = P(x, y), up = Math.floor(tick / 6) % 5 === 0; disc(a, b, 9, 3, 'rgba(40,25,60,.26)'); const c = '#f0a04b', d = '#7a3f22'; disc(a, b - 4, 9, 5, d); disc(a, b - 4, 8, 4, c); px(a - 2, b - 8, 2, 4, '#c9712f'); px(a + 2, b - 8, 2, 4, '#c9712f'); disc(a - 7, b - 6, 5, 5, d); disc(a - 7, b - 6, 4, 4, c); px(a - 11, b - 13, 3, 4, d); px(a - 5, b - 13, 3, 4, d); px(a - 10, b - 12, 1, 2, '#ffc9a0'); px(a - 4, b - 12, 1, 2, '#ffc9a0'); px(a - 10, b - 6, 2, 1, d); px(a - 6, b - 6, 2, 1, d); px(a - 8, b - 4, 1, 1, '#e8607a'); px(a + 7, b - (up ? 8 : 4), 4, 3, d); px(a + 8, b - (up ? 8 : 4), 4, 2, c); }

  const SCENES = {
    office: { w: 20, d: 17, zoom: 2, build: buildOffice, shell: shellOffice, fx(tick) {       for (let i = 0; i < 14; i++) { const x = i < 7 ? 12.0 : 13.1, q = P(x + 0.22 + ((i * 7 + (tick >> 2)) % 3) * 0.2, 1.15, 8 + (i % 7) * 5); px(q[0], q[1], 2, 1, ['#59d68c', '#5cc8e8', '#ffc65c'][(i + (tick >> 3)) % 3]); }
      { const q = P(0.7, 13.0, 36); for (let i = 0; i < 3; i++) { const u = (tick / 2 + i * 4) % 12; px(q[0] + Math.round(Math.sin(u + i) * 1.5), q[1] - u, 2, 1, 'rgba(255,255,255,' + (0.6 - u / 22) + ')'); } }
 }, lights(glow) { glow(17.4, 3.2, 16, 125, '#ffdba6', 1); glow(5, 14, 10, 135, '#ffc88c', 1); glow(16.6, 13.2, 10, 150, '#ffcf90', 1.15); glow(0.8, 14, 30, 70, '#ffbf7c', .8);          } },
    library: { w: 13, d: 11, zoom: 3, build: buildLibrary, shell: shellLibrary, fx(tick, night) { if (!night) for (let i = 0; i < 12; i++) { const u = (tick / 3 + i * 17) % 60, q = P(1.6 + (i * 0.43) % 4, 5.2 + (i * 0.7) % 3, 46 - u * 0.6); px(q[0], q[1], 1, 1, 'rgba(255,244,200,.75)'); } },
      lights(glow) { glow(5.9, 5.2, 26, 95, '#ffd08a', 1.05); glow(8.5, 5.2, 26, 95, '#ffd08a', 1.05); glow(2.4, 8.8, 34, 120, '#ffc27a', 1.1); glow(7.6, 9.2, 10, 90, '#ffcf90', .6); } },
    gym: { w: 13, d: 11, zoom: 3, build: buildGym, shell: shellGym, fx(tick) { [1.7, 3.7, 5.7].forEach((x, i) => { if (i !== 1) return; for (let k = 0; k < 4; k++) { const v = ((k * 0.55 + tick * 0.16) % 2.2); line(P(x + 0.25, 1.62 + 2.1 - v * 0.95, 4), P(x + 0.5, 1.62 + 2.1 - v * 0.95, 4), '#4a5270'); } }); },
      lights(glow) { glow(4.4, 3.4, 30, 130, '#dfe6ff', .95); glow(10, 5.6, 30, 130, '#ffe2bc', 1.05); glow(3.4, 8.6, 20, 110, '#ffd9b4', .8); glow(2.4, 0.2, 41, 46, '#7fe0c4', .8); } },
    roof: { w: 13, d: 11, zoom: 3, build: buildRoof, shell: shellRoof, fx(tick, night) { cat(12.0, 7.1, tick); bulbs().forEach(([x, y], i) => { const on = night && (i * 7 + (tick >> 3)) % 11 !== 0; px(x - 1, y, 3, 1, '#54496a'); px(x - 1, y + 1, 3, 3, on ? '#fff0b8' : night ? '#f2b860' : '#ffe9a8'); px(x, y + 4, 1, 1, on ? '#ffd27a' : '#e8c070'); }); for (let i = 0; i < 4; i++) { const u = (tick / 2 + i * 6) % 24, q = P(10.9, 1.7, 26 + u); px(q[0] + Math.round(Math.sin(u / 3 + i) * 3), q[1], 2, 2, 'rgba(255,255,255,' + (0.5 - u / 50) + ')'); } },
      lights(glow) { STR.forEach(([a, b]) => { for (let i = 0; i < 8; i++) { const u = (i + 0.5) / 8; glow(a[0] + (b[0] - a[0]) * u, a[1] + (b[1] - a[1]) * u, a[2] + (b[2] - a[2]) * u - 45 * u * (1 - u) - 3, 15, '#ffe0a0', 1.3); } }); glow(6.5, 5.2, 20, 170, '#ffcf8c', 1.2); glow(10.9, 1.9, 18, 90, '#ff9d5c', 1); glow(1.5, 2.8, 20, 80, '#ffd08a', 1); glow(10.6, 8.6, 10, 130, '#ffd9a0', .75); glow(2.6, 8.4, 10, 110, '#ffcf8c', .7); } }
  };

  /* ---------- scene ---------- */
  const SPOT = {
    desk: (r, c) => ({ x: [2.3, 6.0, 9.7][c] + 1.28, y: [3.3, 6.6, 9.9][r] - 0.55, z: 5, pose: 'type', dir: -1 }),
  };
  function mount(canvas, opts) {
    const st = Object.assign({ scene: 'office', style: null, night: false, focus: null, pad: [0, 0, 0, 0], bots: [], onFrame: null, still: false }, opts);
    const mk = (w, h) => { const c = document.createElement('canvas'); c.width = w; c.height = h; return c; };
    let S = null; const bg = {};
    // A room is drawn once per style: its walls and floor as one picture, each piece of furniture as another.
    const grade = () => (st.style === 'silk' ? silkGrade : null);
    const getBg = n => { const k = st.scene + n + (grade() ? st.style : ''); if (!bg[k]) { bg[k] = mk(WW, WH); C = bg[k].getContext('2d'); GRADE = grade(); S.shell(n === 'n'); GRADE = null; if (grade()) silkShell(st.scene, n === 'n'); } return bg[k]; };
    function enter(id) { S = SCENES[id]; W = S.w; D = S.d; OX = Math.round((WW - (W + D) * 16) / 2) + D * 16; }
    function things() { const k = grade() ? 'items-' + st.style : 'items'; if (!S[k]) { items = []; S.build(); S[k] = items; GRADE = grade(); prep(items); GRADE = null; } return S[k]; }
    function prep(items) {
    items.forEach(it => { if (it.img) return; C = mk(1, 1).getContext('2d'); box_ = [1e9, 1e9, -1e9, -1e9]; it.draw(); const b = box_; box_ = null; it.ox = b[0]; it.oy = b[1]; it.img = mk(b[2] - b[0] + 1, b[3] - b[1] + 1); C = it.img.getContext('2d'); C.translate(-b[0], -b[1]); it.draw(); });
    }
    const world = mk(WW, WH), wc = world.getContext('2d'), lit = mk(WW, WH), lc = lit.getContext('2d'), out = mk(WW, WH), oc = out.getContext('2d'), big = mk(1, 1);
    const cam = { x: WW / 2, y: WH / 2, z: 2, init: false };
    let live = {}, shown = null; const walks = {}; // walks: who came in through the lift
    function actor(b, t) {
      if (b.once && b.path && !walks[b.id]) walks[b.id] = { path: b.path, x: b.path[0][0], y: b.path[0][1], i: 1, wait: 8 + 16 * Object.values(walks).filter(w => !w.done).length, hello: 30, dir: -1 };
      const walk = walks[b.id];
      if (walk && !walk.done) {
        // A change of status on the way does not interrupt the entrance.
        if (st.still || st.focus === b.id) walk.done = true;
        else if (walk.wait > 0) { walk.wait -= 1; return { x: walk.x, y: walk.y, z: 0, dir: -1, pose: 'idle' }; }
        else if (walk.i < walk.path.length) {
          const g = walk.path[walk.i], dx = g[0] - walk.x, dy = g[1] - walk.y, d = Math.hypot(dx, dy), v = 0.15;
          if (d < v) { walk.x = g[0]; walk.y = g[1]; walk.i += 1; } else { walk.x += dx / d * v; walk.y += dy / d * v; walk.dir = dx + dy < -0.05 * d ? 0 : dx > dy ? 1 : -1; }
          return { x: walk.x, y: walk.y, z: 0, dir: walk.dir, pose: 'walk' };
        } else if (walk.hello > 0) { walk.hello -= 1; return { x: walk.x, y: walk.y, z: 0, dir: -1, pose: 'wave', mood: 'done' }; }
        else walk.done = true;
      }
      if (b.once) return { x: b.x, y: b.y, z: b.z || 0, dir: b.dir ?? -1, pose: b.pose || 'idle' };
      const at = `${b.x},${b.y}`; if (live[b.id] && live[b.id].at !== at) delete live[b.id];
      const a = live[b.id] || (live[b.id] = { at, x: b.x, y: b.y, i: 0, wait: 8 + Math.random() * 12, dir: b.dir || -1 });
      if (!b.path || st.still || st.focus === b.id) { if (!b.path) { a.x = b.x; a.y = b.y; } return { x: a.x, y: a.y, z: b.z || 0, dir: b.path ? a.dir : (b.dir ?? -1), pose: b.path ? 'idle' : b.pose || 'idle' }; }
      if (a.wait > 0) { a.wait -= 1; return { x: a.x, y: a.y, z: 0, dir: a.dir, pose: 'idle' }; }
      const g = b.path[a.i], dx = g[0] - a.x, dy = g[1] - a.y, d = Math.hypot(dx, dy), v = 0.12;
      if (d < v) { a.x = g[0]; a.y = g[1]; a.i = (a.i + 1) % b.path.length; a.wait = 18 + Math.random() * 36; }
      else { a.x += dx / d * v; a.y += dy / d * v; const sx = dx - dy, sy = dx + dy; a.dir = sy < -0.05 * d ? 0 : sx > 0 ? 1 : -1; }
      return { x: a.x, y: a.y, z: 0, dir: a.dir, pose: 'walk' };
    }
    function render(t) {
      if (shown !== st.scene) { live = {}; shown = st.scene; cam.init = false; enter(shown); } else { W = S.w; D = S.d; OX = Math.round((WW - (W + D) * 16) / 2) + D * 16; }
      const tick = Math.floor(t / 125); wc.clearRect(0, 0, WW, WH); wc.drawImage(getBg(st.night ? 'n' : 'd'), 0, 0);
      const list = things().map(i => ({ k: i.k, i })), pos = {};
      st.bots.forEach((b, n) => { const a = actor(b, t); list.push({ k: a.x + a.y + (a.pose === 'type' ? -0.1 : 0.15), b, a, n }); });
      list.sort((p, q) => p.k - q.k);
      if (st.door && st.bots.some(b => walks[b.id] && !walks[b.id].done && walks[b.id].i < 3)) { C = wc; GRADE = grade(); wallR(9.5, 10.9, 0, 45, '#3a3550'); wallR(9.6, 10.8, 2, 43, '#f7d9a0'); wallR(9.6, 10.8, 2, 12, '#d9a46c'); GRADE = null; }
      for (const e of list) {
        if (e.i) { wc.drawImage(e.i.img, e.i.ox, e.i.oy); continue; }
        const { b, a, n } = e, [sx, sy] = P(a.x, a.y, a.z), f = a.pose === 'walk' ? tick % 4 : a.pose === 'type' ? (tick + n * 3) % 10 : a.pose === 'lift' ? tick % 10 % 8 : a.pose === 'wave' ? (Math.floor(tick / 2) + n) % 8 : (Math.floor(tick / 2) + n * 3) % 10;
        C = wc; if (!a.z) disc(Math.round(sx), Math.round(sy), 9, 4, 'rgba(45,25,60,.28)');
        if (st.focus === b.id && !a.z) { const r = 13 + (Math.floor(tick / 4) % 2); for (let q = 0; q < 40; q++) { const g = q / 40 * 6.283; px(sx + Math.cos(g) * r - 1, sy + (a.z || 0) + Math.sin(g) * r / 2, 2, 1, '#ffffff'); } }
        wc.drawImage(botSprite(b, a.pose, a.dir, f, st.style), Math.round(sx) - 22, Math.round(sy) - 47);
        // the name goes above the hat, or the horns
        pos[b.id] = [sx, sy - (a.pose === 'lift' ? 48 : a.pose === 'yoga' ? 46 : (b.wear && b.wear.hat) || st.style === 'silk' ? 38 : 33), sy, a.pose];
      }
      C = wc; st.bots.forEach((b, n) => { const at = pos[b.id], a = list.find(e => e.b === b).a, kind = a.mood ?? (a.pose === 'walk' ? null : OFFICE_MOODS.get(b.id)); if (kind) mood(kind, Math.round(at[0]), Math.round(at[1]), tick, n); });
      C = wc; GRADE = grade(); if (S.fx) S.fx(tick, st.night); GRADE = null;
      // silk dust in the air
      if (grade()) for (let i = 0; i < 9; i++) { const u = (tick / 4 + i * 23) % 70, q = P((i * 2.3) % W, (i * 3.1) % D, 60 - u * 0.7); px(q[0] + Math.round(Math.sin(u / 6 + i) * 3), q[1], 1, 1, 'rgba(255,252,238,' + (0.75 - u / 110) + ')'); }
      let src = world;
      if (st.night) {
        lc.globalCompositeOperation = 'source-over'; lc.fillStyle = '#4b4f8c'; lc.fillRect(0, 0, WW, WH); lc.globalCompositeOperation = 'lighter';
        const glow = (x, y, z, r, c, k = 1) => { const [a, b] = P(x, y, z), h = hex(c).join(); lc.save(); lc.translate(a, b); lc.scale(1, 0.62); const gr = lc.createRadialGradient(0, 0, 0, 0, 0, r); [[0, .62], [.25, .5], [.5, .27], [.75, .09], [1, 0]].forEach(q => gr.addColorStop(q[0], 'rgba(' + h + ',' + q[1] * k + ')')); lc.fillStyle = gr; lc.beginPath(); lc.arc(0, 0, r, 0, 7); lc.fill(); lc.restore(); };
        S.lights(glow); st.bots.forEach(b => { if (b.pose === 'type') glow(b.x, b.y + 0.3, 18, 82, '#a8d4ff', 1.05); });
        oc.globalCompositeOperation = 'source-over'; oc.clearRect(0, 0, WW, WH); oc.drawImage(world, 0, 0); oc.globalCompositeOperation = 'multiply'; oc.drawImage(lit, 0, 0); oc.globalCompositeOperation = 'destination-in'; oc.drawImage(world, 0, 0); src = out;
      }
      const r = { w: canvas.clientWidth || canvas.width, h: canvas.clientHeight || canvas.height }, dpr = Math.min(2, window.devicePixelRatio || 1);
      if (canvas.width !== Math.round(r.w * dpr)) canvas.width = Math.round(r.w * dpr); if (canvas.height !== Math.round(r.h * dpr)) canvas.height = Math.round(r.h * dpr);
      const [pt, pr, pb, pl] = st.pad, vw = r.w - pl - pr, vh = r.h - pt - pb, fp = st.focus && pos[st.focus];
      const fit = Math.max(0.5, Math.min(4, vw / ((W + D) * 16 + 28), vh / ((W + D) * 8 + WALL + 44)));
      const tz = fp ? Math.max(2, Math.min(4, fit * 1.5)) : fit, tx = fp ? fp[0] : OX + (W - D) * 8, ty = fp ? fp[2] - 12 : OY + (W + D) * 4 - 26;
      if (!cam.init || st.still) { cam.x = tx; cam.y = ty; cam.z = tz; cam.pl = pl; cam.vw = vw; cam.init = true; } else { const e = 0.24; cam.x += (tx - cam.x) * e; cam.y += (ty - cam.y) * e; cam.z += (tz - cam.z) * e; cam.vw += (vw - cam.vw) * e; cam.pl += (pl - cam.pl) * e; if (Math.abs(tz - cam.z) < 0.01) cam.z = tz; }
      const g = canvas.getContext('2d'), ox = Math.round(cam.pl + cam.vw / 2 - cam.x * cam.z), oy = Math.round(pt + vh / 2 - cam.y * cam.z);
      g.setTransform(dpr, 0, 0, dpr, 0, 0); g.clearRect(0, 0, r.w, r.h); const k = cam.z * dpr, n = Math.ceil(k - 0.001);
      if (Math.abs(n - k) < 0.001) { g.imageSmoothingEnabled = false; g.drawImage(src, ox, oy, WW * cam.z, WH * cam.z); }
      else {
        if (big.width !== WW * n) { big.width = WW * n; big.height = WH * n; }
        const b = big.getContext('2d'); b.clearRect(0, 0, big.width, big.height); b.imageSmoothingEnabled = false; b.drawImage(src, 0, 0, big.width, big.height);
        g.imageSmoothingEnabled = true; g.imageSmoothingQuality = 'high'; g.drawImage(big, ox, oy, WW * cam.z, WH * cam.z);
      }
      if (st.onFrame) { const o = {}; for (const k in pos) o[k] = { x: ox + pos[k][0] * cam.z, top: oy + pos[k][1] * cam.z, foot: oy + pos[k][2] * cam.z, pose: pos[k][3] }; st.onFrame(o, cam.z); }
    }
    let raf = 0, last = -99; const reduce = window.matchMedia && matchMedia('(prefers-reduced-motion: reduce)').matches; if (reduce) st.still = true;
    let drawn = ''; // a still scene is drawn again only after a change
    const loop = t => { if (t - last > 60) { last = t; const size = st.still ? `${canvas.clientWidth},${canvas.clientHeight},${window.devicePixelRatio}` : ''; if (!st.still || size !== drawn) { render(t); drawn = size; } } raf = requestAnimationFrame(loop); }; render(0); raf = requestAnimationFrame(loop);
    return { set(o) { Object.assign(st, o); if (reduce) st.still = true; drawn = ''; }, reset(id) { delete live[id]; }, stop() { cancelAnimationFrame(raf); } };
  }
  /** Beside the head, so the name above it stays readable. */
  function mood(kind, x, y, tick, n) {
    if (kind === 'sweat' && ((tick >> 4) + n) % 3 === 0) [[-17, 12, 0], [15, 8, 3], [-15, 4, 5]].forEach(([dx, dy, o]) => { const u = (tick + o) % 7; px(x + dx, y + dy + u, 3, 4, '#2f7fd0'); px(x + dx, y + dy + u + 1, 2, 2, '#a8e2ff'); px(x + dx + 1, y + dy + u - 1, 1, 1, '#2f7fd0'); });
    if (kind === 'alert') { const u = (tick >> 2) % 2; px(x - 26, y + 1 - u, 9, 13, '#7a1f1a'); px(x - 25, y + 2 - u, 7, 11, '#ff4f4f'); px(x - 23, y + 3 - u, 3, 6, '#fff'); px(x - 23, y + 10 - u, 3, 2, '#fff'); }
    if (kind === 'sleep') [[14, 12, 4], [19, 5, 5], [25, -3, 6]].forEach(([dx, dy, size], i) => { if ((tick >> 2) % 4 < i) return; px(x + dx, y + dy, size, 1, '#5b7fd6'); px(x + dx, y + dy + size, size, 1, '#5b7fd6'); for (let q = 0; q < size; q++) px(x + dx + size - 1 - q, y + dy + q, 1, 1, '#5b7fd6'); });
    if (kind === 'done') [['#ff5c6c', -27, 2, 10], ['#ffd25c', 27, -2, 11], ['#59d0ff', 31, 20, 8], ['#59d68c', -31, 20, 8], ['#c98aff', 0, -16, 9]].forEach(([c, dx, dy, r], i) => { const k = ((tick + i * 3) % 9) / 9, w = k > 0.75 ? 1 : 2; for (let q = 0; q < 10; q++) { const a = q / 10 * 6.283 + i; [1, 0.55].forEach(m => px(x + dx + Math.cos(a) * r * k * m, y + dy + Math.sin(a) * r * k * m, w, w, c)); } });
  }
  function portrait(canvas, b, scale) { const s = botSprite(b, 'idle', -1, 0, b.theme), g = canvas.getContext('2d'); canvas.width = 44; canvas.height = 52; g.clearRect(0, 0, 44, 52); g.drawImage(s, 0, 0); }
  return { mount, portrait, SPOT };
})();

// --- Who is where --------------------------------------------------------------------------------
// A Bot's status decides the room: working Bots sit at a desk, Bots waiting for the user stand at
// the user's desk, idle Bots are in their own room. Seats are handed out in a fixed order, so a
// status change of one Bot never moves the others.
const OFFICE_DESKS = [[1, 0], [1, 2], [0, 1], [2, 1], [1, 1], [0, 0], [2, 2], [0, 2], [2, 0]];
const OFFICE_WAITING = [[14.7, 13.2, 1], [18.6, 11.9, -1], [16.7, 12.2, -1], [15.2, 11.5, 1], [17.6, 10.9, -1], [13.2, 14.6, 1]]
  .map(([x, y, dir]) => ({ x, y, dir, pose: 'wave' }));
const OFFICE_LOUNGE = [
  { x: 2.2, y: 14.6, dir: 1, path: [[2.2, 14.6], [2.7, 16.2], [2.2, 13.2]] },
  { x: 8.2, y: 15.0, dir: -1, path: [[8.2, 15.0], [8.3, 11.9], [8.2, 15.0], [7.3, 14.0]] },
  { x: 4.0, y: 14.3, dir: 1 }, { x: 9.1, y: 12.4, dir: -1 }, { x: 11.6, y: 12.2, dir: -1 }, { x: 11.4, y: 15.4, dir: 1 },
];
const OFFICE_ROOMS = {
  library: [
    { x: 7.45, y: 3.6, z: 9, pose: 'read', dir: -1 }, { x: 3.6, y: 8.7, z: 10, pose: 'read', dir: 1 },
    { x: 7.4, y: 8.7, z: 10, pose: 'read', dir: -1 }, { x: 5.05, y: 3.6, z: 9, pose: 'read', dir: 1 },
    { x: 10.7, y: 5.6, dir: -1, path: [[10.7, 5.6], [10.4, 9.0]] }, { x: 2.1, y: 5.6, dir: 1 }, { x: 8.9, y: 2.5, dir: -1 }, { x: 9.6, y: 8.2, dir: -1 },
  ],
  gym: [
    { x: 10.05, y: 5.6, pose: 'lift', dir: -1, sport: 1 }, { x: 4.35, y: 2.9, z: 4, pose: 'walk', dir: -1, sport: 1 },
    { x: 2.1, y: 8.4, pose: 'yoga', dir: 1, sport: 1 }, { x: 6.35, y: 2.9, z: 4, pose: 'walk', dir: -1, sport: 1 },
    { x: 4.3, y: 8.4, pose: 'yoga', dir: -1, sport: 1 }, { x: 2.35, y: 2.9, z: 4, pose: 'walk', dir: -1, sport: 1 },
    { x: 11.2, y: 9.1, z: 12, pose: 'sit', dir: -1, sport: 1 }, { x: 2.9, y: 5.6, dir: -1, sport: 1 }, { x: 11.2, y: 3.6, dir: 1, sport: 1 },
  ],
  roof: [
    { x: 8.6, y: 7.6, dir: -1, path: [[8.6, 7.6], [9.6, 5.4], [8.6, 7.6], [6.6, 8.9]] }, { x: 5.6, y: 3.95, z: 7, pose: 'sit', dir: -1 },
    { x: 9.7, y: 2.5, dir: 1 }, { x: 7.5, y: 3.95, z: 7, pose: 'sit', dir: 1 }, { x: 10.9, y: 9.6, dir: 1 },
    { x: 5.4, y: 6.95, z: 7, pose: 'sit', dir: 0 }, { x: 7.6, y: 6.95, z: 7, pose: 'sit', dir: 0 }, { x: 2.7, y: 7.0, dir: -1 }, { x: 10.2, y: 5.4, dir: -1 },
  ],
};
// Where a Bot that just came in and has nothing to do yet takes a look around.
const OFFICE_NEWCOMERS = [[4.0, 14.3, 1], [9.1, 12.4, -1], [11.6, 12.2, -1], [11.4, 15.4, 1]].map(([x, y, dir]) => ({ x, y, dir }));
export const OFFICE_SCENE = {
  rooms: [['roof', '屋顶花园', 'Roof garden'], ['library', '图书馆', 'Library'], ['gym', '健身房', 'Gym'], ['office', '办公室', 'Office']],
  styles: [['classic', '经典', 'Classic'], ['silk', '丝线骑士', 'Thread knights']],
  gathers: true, // knows home: 'office', the Bots the user called in
};
export const OFFICE_LIFT = { x: 11.2, y: 1.05 };

/** From the lift down the aisle to a seat: to the gangway behind a desk, or into the lounge. */
function officeEntrance(spot) {
  const path = [[OFFICE_LIFT.x, OFFICE_LIFT.y], [9.15, 1.5]];
  if (spot.pose === 'type') path.push([9.15, spot.y - 1.1], [spot.x, spot.y - 1.1]);
  else if (spot.x < 8) path.push([9.15, 11.6], [7.9, 11.7], [7.9, 14.2], [spot.x, spot.y]);
  else path.push([9.15, 11.6], [spot.x, spot.y]);
  const { path: _, ...seat } = spot;
  return { ...seat, once: 1, path };
}

// A Bot without a message for this long dozes off.
const OFFICE_DOZE_MS = 2 * 60 * 60 * 1000;

/**
 * bots: [{ id, status: 'busy' | 'wait' | 'idle', home: 'library' | 'gym' | 'roof' | 'office', arriving, done,
 * lastAt }] in a stable order; `done` is a Bot that finished its task a moment ago. Returns { places: Map(id -> { room, spot }), hidden: [id] }; `hidden` found no seat.
 */
export function officePlaces(bots) {
  OFFICE_MOODS.clear();
  const places = new Map(), hidden = [], rooms = Object.keys(OFFICE_ROOMS), taken = { library: 0, gym: 0, roof: 0 }, homes = new Map();
  const put = (bot, room, spot) => {
    if (!spot) { hidden.push(bot.id); return; }
    places.set(bot.id, { room, spot: bot.arriving && room === 'office' ? officeEntrance(spot) : spot });
    const dozes = bot.status === 'idle' && ['read', 'sit'].includes(spot.pose) && bot.lastAt > 0 && Date.now() - bot.lastAt > OFFICE_DOZE_MS;
    const mood = bot.status === 'busy' ? 'sweat' : bot.status === 'wait' ? 'alert' : bot.done ? 'done' : dozes ? 'sleep' : null;
    if (mood) OFFICE_MOODS.set(bot.id, mood);
  };
  let lounge = 0;
  const called = bots.filter(bot => bot.home === 'office' && bot.status === 'idle' && !bot.done && !bot.arriving);
  const findHome = bot => {
    const wish = rooms.includes(bot.home) ? bot.home : rooms[0];
    const free = room => OFFICE_ROOMS[room].length - taken[room];
    const room = free(wish) > 0 ? wish : rooms.reduce((best, item) => (free(item) > free(best) ? item : best));
    if (free(room) > 0) homes.set(bot.id, [room, OFFICE_ROOMS[room][taken[room]++]]);
    else homes.set(bot.id, ['office', OFFICE_LOUNGE[lounge++]]);
  };
  for (const bot of bots) if (!called.includes(bot)) findHome(bot);
  const desks = OFFICE_DESKS.map(([row, column]) => PixelOffice.SPOT.desk(row, column)), used = new Set();
  const atDesk = (bot, desk) => (bot.status === 'busy' ? desk : { ...desk, pose: 'sit' });
  // A Bot keeps the desk of its position in the list when nobody else works there.
  const busy = bots.filter(bot => bot.status === 'busy' || (bot.done && bot.status === 'idle')), later = [];
  for (const bot of busy) {
    const own = bots.indexOf(bot) % desks.length;
    if (used.has(own)) later.push(bot); else { used.add(own); put(bot, 'office', atDesk(bot, desks[own])); }
  }
  for (const bot of later) {
    const index = desks.findIndex((_, item) => !used.has(item));
    if (index >= 0) { used.add(index); put(bot, 'office', atDesk(bot, desks[index])); } else put(bot, 'office', OFFICE_LOUNGE[lounge++]);
  }
  // Called in by the user: at a free desk, its own if possible, then in the lounge. The rest stay where they are.
  const seatless = [];
  for (const bot of called) { const own = bots.indexOf(bot) % desks.length; if (used.has(own)) seatless.push(bot); else { used.add(own); put(bot, 'office', atDesk(bot, desks[own])); } }
  for (const bot of seatless) {
    const index = desks.findIndex((_, item) => !used.has(item));
    if (index >= 0) { used.add(index); put(bot, 'office', atDesk(bot, desks[index])); }
    else if (lounge < OFFICE_LOUNGE.length) put(bot, 'office', OFFICE_LOUNGE[lounge++]);
    else findHome(bot);
  }
  let waiting = 0, newcomers = 0;
  for (const bot of bots) {
    if (busy.includes(bot) || places.has(bot.id)) continue;
    if (bot.status === 'wait') put(bot, 'office', OFFICE_WAITING[waiting++] ?? OFFICE_LOUNGE[lounge++]);
    else if (bot.arriving && newcomers < OFFICE_NEWCOMERS.length) put(bot, 'office', OFFICE_NEWCOMERS[newcomers++]);
    else put(bot, ...homes.get(bot.id));
  }
  // In a crowd the seats kept for working Bots go to those without one.
  const seated = new Set([...places.values()].map(place => place.spot));
  const spare = [...rooms.flatMap(room => OFFICE_ROOMS[room].map(spot => [room, spot])), ...OFFICE_LOUNGE.map(spot => ['office', spot])].filter(([, spot]) => !seated.has(spot));
  for (const id of hidden.splice(0)) {
    const seat = spare.shift();
    if (seat) places.set(id, { room: seat[0], spot: seat[1] }); else hidden.push(id);
  }
  return { places, hidden };
}
