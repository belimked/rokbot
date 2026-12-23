// --- The closet: choosing how a person of the rendered office looks --------------------------------
// Follows the designer's avatar.js (build, conflict; from the Host's office-closet folder) in one
// module, in a sandboxed frame like the office itself. The client keeps the title, the close button
// and the saving on its own page; parts come through it because this frame has no network.
//   frame -> client  ready | part { name } | save { value: { look, walk, sit, face } } | close | error { message }
//   client -> frame  open { look, seed } | part { name, bytes } | saved { ok }
const say = message => window.parent.postMessage({ rokbotCloset: 1, ...message }, '*');
const { catalog: CATALOG, colors: COLORS, thumbs: THUMBS } = JSON.parse(document.getElementById('closet-data').textContent);
const $ = id => document.getElementById(id);
const BACKS = ['#F6E3BD', '#DDE5F2', '#E3EBDD', '#F8E6C4', '#F9E0CE', '#DFE9F1', '#F8E1DA', '#DCEDEC'], PLAIN = '#EFE6D4';
const TABS = [['发型', 'hair', 'hairColor', 'hair'], ['服装', 'outfit', 'outfitColor', 'cloth'], ['帽子', 'hat', 'hatColor', 'hat'], ['眼睛', 'eyes', 'eyeColor', 'eye'],
  ['眼镜', 'glasses'], ['耳机', 'phone'], ['手持物', 'prop'], ['肤色', null, 'skin', 'skin']];
addEventListener('error', event => say({ type: 'error', message: String(event.message).slice(0, 300) }));

// ---- parts: the files are kept, their pixels only for the last ones in use (up to 15 MB each)
const files = new Map(), waiting = new Map(), decoded = new Map(), KEEP = 24;
function fetchPart(name) {
  if (!files.has(name)) {
    const pending = new Promise((resolve, reject) => { waiting.set(name, { resolve, reject }); say({ type: 'part', name }); });
    pending.catch(() => files.delete(name));
    files.set(name, pending);
  }
  return files.get(name);
}
async function pixelsOf(bytes) {
  const image = await createImageBitmap(new Blob([bytes], { type: 'image/webp' }), { premultiplyAlpha: 'none', colorSpaceConversion: 'none' });
  const context = new OffscreenCanvas(image.width, image.height).getContext('2d', { willReadFrequently: true });
  context.drawImage(image, 0, 0);
  return context.getImageData(0, 0, image.width, image.height).data;
}
async function load(file) {
  const [, name, kind] = /^(.+?)(_m|_d)?$/.exec(file);
  let entry = decoded.get(name);
  decoded.delete(name);
  if (!entry) {
    entry = fetchPart(name).then(bytes => {
      const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength), sizes = [0, 4, 8].map(at => view.getUint32(at, true));
      let at = 12;
      return Promise.all(sizes.map(size => pixelsOf(bytes.slice(at, at += size))));
    });
    entry.catch(() => decoded.delete(name));
  }
  decoded.set(name, entry);
  for (const old of [...decoded.keys()].slice(0, Math.max(0, decoded.size - KEEP))) decoded.delete(old);
  return (await entry)[kind === '_m' ? 1 : kind === '_d' ? 2 : 0];
}

// ---- the person
const sameLook = (one, other) => Object.keys(one).length === Object.keys(other).length && Object.entries(one).every(([key, value]) => (value || null) === (other[key] || null));
const presetOf = look => CATALOG.presets.findIndex(item => sameLook(item.look, look));
let look = structuredClone(CATALOG.presets[0].look), preset = 0, tab = 0, turn = 0, made = null, saving = false;
const note = (text, bad = false) => { $('note').textContent = text; $('note').dataset.bad = bad ? '1' : ''; };
async function draw() {
  const mine = ++turn, wanted = structuredClone(look);
  made = null; $('ok').disabled = true;
  try {
    const large = await build(wanted, 'hd', COLORS, load);
    if (mine !== turn) return;
    $('large').getContext('2d').putImageData(new ImageData(large.color, 700, 856), 0, 0);
    // The buttons stay usable between the three pictures.
    await new Promise(resolve => setTimeout(resolve));
    const parts = {};
    for (const kind of ['walk', 'sit']) {
      const result = await build(wanted, kind, COLORS, load);
      if (mine !== turn) return;
      const canvas = new OffscreenCanvas(result.width, result.height);
      canvas.getContext('2d').putImageData(new ImageData(result.color, result.width, result.height), 0, 0);
      parts[kind] = { canvas, ...result };
    }
    made = { look: wanted, ...parts }; $('ok').disabled = saving;
  } catch { if (mine === turn) note('有图片没取到，请再选一次。', true); }
}
const quiet = matchMedia('(prefers-reduced-motion: reduce)');
function play(time) {
  requestAnimationFrame(play);
  if (!made) return;
  const t = quiet.matches ? 0 : time;
  for (const [id, { canvas }, col, row] of [['walk', made.walk, Math.floor(t / 60) % 8, 1], ['type', made.sit, Math.floor(t / 143) % 4, 0], ['sleep', made.sit, Math.floor(t / 625) % 4, 2]]) {
    const context = $(id).getContext('2d');
    context.clearRect(0, 0, 200, 200); context.drawImage(canvas, col * 200 + 30, row * 200 + 5, 140, 140, 0, 0, 200, 200);
  }
}

// ---- what is saved: the same cropped sheets as in the office pack
const CELL = 200, SIT_NEAR = 88.7, STEP = 0.01;
const encode = async (canvas, type, quality) => {
  const bytes = new Uint8Array(await (await canvas.convertToBlob({ type, quality })).arrayBuffer());
  let text = '';
  for (let i = 0; i < bytes.length; i += 32768) text += String.fromCharCode(...bytes.subarray(i, i + 32768));
  return btoa(text);
};
async function sheetFor({ canvas, color, depth, width }, cols, rows, deep) {
  let x0 = CELL, y0 = CELL, x1 = -1, y1 = -1;
  for (let y = 0; y < rows * CELL; y++) for (let x = 0; x < width; x++) if (color[(y * width + x) * 4 + 3] >= 8) { const u = x % CELL, v = y % CELL; x0 = Math.min(x0, u); x1 = Math.max(x1, u); y0 = Math.min(y0, v); y1 = Math.max(y1, v); }
  x0 = Math.max(0, x0 - 1); y0 = Math.max(0, y0 - 1);
  const w = Math.min(CELL, x1 + 2) - x0, h = Math.min(CELL, y1 + 2) - y0, out = new OffscreenCanvas(cols * w, rows * h), context = out.getContext('2d');
  for (let r = 0; r < rows; r++) for (let c = 0; c < cols; c++) context.drawImage(canvas, c * CELL + x0, r * CELL + y0, w, h, c * w, r * h, w, h);
  const result = { crop: [x0, y0, w, h], cols, rows, image: await encode(out, 'image/webp', 0.88) };
  if (!deep) return result;
  const far = new ImageData(cols * w, rows * h);
  for (let y = 0; y < rows * h; y++) for (let x = 0; x < cols * w; x++) {
    const from = depth[(Math.floor(y / h) * CELL + y0 + y % h) * width + Math.floor(x / w) * CELL + x0 + x % w], to = (y * cols * w + x) * 4;
    far.data[to] = far.data[to + 1] = far.data[to + 2] = from < 1000 ? Math.max(0, Math.min(254, Math.round((from - SIT_NEAR) / STEP))) : 255; far.data[to + 3] = 255;
  }
  context.clearRect(0, 0, out.width, out.height); context.putImageData(far, 0, 0);
  return { ...result, depth: await encode(out, 'image/png') };
}
async function save() {
  if (!made || saving) return;
  saving = true; $('ok').disabled = true; note('正在保存…');
  try {
    const { walk, sit, look: chosen } = made, face = new OffscreenCanvas(192, 192), context = face.getContext('2d');
    context.fillStyle = preset < 0 ? PLAIN : BACKS[preset % BACKS.length]; context.fillRect(0, 0, 192, 192);
    context.imageSmoothingQuality = 'high'; context.drawImage($('large'), 60, 20, 580, 580, 0, 0, 192, 192);
    say({ type: 'save', value: { look: chosen, walk: await sheetFor(walk, 8, 4, false), sit: await sheetFor(sit, 4, 4, true), face: await encode(face, 'image/webp', 0.9) } });
  } catch { saving = false; $('ok').disabled = false; note('没能保存，请重试。', true); }
}

// ---- the page
const button = (className, label, pressed, choose) => { const el = document.createElement('button'); el.type = 'button'; el.className = className; el.setAttribute('aria-pressed', String(pressed)); el.append(...label); el.onclick = choose; return el; };
const thumb = key => { const image = new Image(); image.alt = ''; image.src = `data:image/webp;base64,${THUMBS[key]}`; return image; };
const none = text => { const span = document.createElement('span'); span.className = 'none'; span.textContent = text; return span; };
function change(patch) {
  const next = { ...look, ...patch }, reason = conflict(next);
  if (reason) { note(`${reason}。先换掉其中一个再选。`, true); return; }
  look = next; preset = presetOf(next); note(''); show(); void draw();
}
function show() {
  const focused = document.activeElement?.dataset?.key;
  $('left').style.background = preset < 0 ? PLAIN : BACKS[preset % BACKS.length];
  $('sets').replaceChildren(...CATALOG.presets.map((item, i) => { const el = button('option', [thumb(`set_${i}`), item.name], i === preset, () => { preset = i; look = structuredClone(item.look); note(''); show(); void draw(); }); el.style.background = BACKS[i % BACKS.length]; el.title = item.desc; el.dataset.key = `set${i}`; return el; }));
  $('tabs').replaceChildren(...TABS.map(([name], i) => { const el = button('tab', [name], i === tab, () => { tab = i; note(''); show(); }); el.dataset.key = `tab${i}`; return el; }));
  const [, key, colorKey, group] = TABS[tab], options = [];
  const option = (value, label) => { const el = button('option', label, (look[key] || null) === (value || null), () => change({ [key]: value })); if (conflict({ ...look, [key]: value })) el.classList.add('off'); el.dataset.key = `${key}-${value}`; options.push(el); };
  if (key === 'phone') { option(false, [none('不戴')]); option(true, [thumb('phone'), '耳机']); }
  else if (key) {
    if (['hat', 'glasses', 'prop'].includes(key)) option(null, [none(key === 'prop' ? '不拿' : '不戴')]);
    for (const [value, name] of Object.entries(CATALOG[key])) option(value, [thumb(`${key}_${value}`), name]);
  }
  $('options').replaceChildren(...options); $('options').hidden = !key;
  const colors = colorKey && (key !== 'hat' || look.hat) ? CATALOG.colors[group] : [];
  $('colors').replaceChildren(...(colors.length ? ['颜色'] : []), ...colors.map(([name, value]) => { const el = button('dot', [], look[colorKey] === value, () => change({ [colorKey]: value })); el.style.background = value; el.title = name; el.setAttribute('aria-label', name); el.dataset.key = `color${value}`; return el; }));
  if (focused) document.querySelector(`[data-key="${CSS.escape(focused)}"]`)?.focus();
}
const any = list => list[Math.floor(Math.random() * list.length)], keys = value => Object.keys(value), color = group => any(CATALOG.colors[group])[1];
function random() {
  let next;
  do {
    next = { hair: any(keys(CATALOG.hair)), hairColor: color('hair'), outfit: any(keys(CATALOG.outfit)), outfitColor: color('cloth'), hat: Math.random() < 0.4 ? any(keys(CATALOG.hat)) : null, hatColor: color('hat'), eyes: any(keys(CATALOG.eyes)), eyeColor: color('eye'),
      glasses: Math.random() < 0.35 ? any(keys(CATALOG.glasses)) : null, phone: Math.random() < 0.12, prop: Math.random() < 0.5 ? any(keys(CATALOG.prop)) : null, skin: color('skin') };
  } while (conflict(next));
  return next;
}
$('random').onclick = () => change(random());
$('ok').onclick = () => void save();
addEventListener('keydown', event => { if (event.key === 'Escape') { event.preventDefault(); say({ type: 'close' }); } });
let opened = false;
addEventListener('message', event => {
  if (event.source !== window.parent || event.data?.rokbotCloset !== 1) return;
  const { type, name, bytes, look: saved, seed, ok } = event.data;
  if (type === 'open' && !opened) {
    opened = true;
    if (saved) { look = { ...look, ...saved }; preset = presetOf(look); }
    else { preset = (Number(seed) || 0) % CATALOG.presets.length; look = structuredClone(CATALOG.presets[preset].look); }
    show(); void draw(); requestAnimationFrame(play);
  }
  if (type === 'part' && waiting.has(name)) { const { resolve, reject } = waiting.get(name); waiting.delete(name); if (bytes instanceof Uint8Array && bytes.length > 12) resolve(bytes); else reject(new Error(name)); }
  if (type === 'saved' && !ok) { saving = false; $('ok').disabled = !made; note('没能保存，请重试。', true); }
});
say({ type: 'ready' });
