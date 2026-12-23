#!/usr/bin/env node
// Builds the artwork of the rendered office (server/client-features/office/world.js) from the
// designer's delivery folder: office-pack.json, and office-closet/ for choosing how people look
// (closet.js). None of it is part of this repository; both are copied to a Host's data folder. A Host
// without them offers the drawn styles only.
//
//   node host/tools/office-pack.mjs <delivery folder> <output folder>
//
// Needs ffmpeg with libwebp. The desktop clients take at most 4 MiB for the whole page of a feature
// (feature-bridge.mjs), so everything is cropped, recompressed and checked against PACK_LIMIT.
import { execFileSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import { copyFile, mkdir, mkdtemp, readFile, readdir, rm, writeFile } from 'node:fs/promises';
import { dirname, join, resolve } from 'node:path';
import { pathToFileURL } from 'node:url';

export const PACK_LIMIT = 3.85 * 1024 * 1024;
const CELL = 200, ROWS = 4;
// Depths are kept in centimetres. Background: metres - 60 in two bytes. Sitting: metres - 88.7 in one.
const NEAR = 60, SIT_NEAR = 88.7, STEP = 0.01;
const NAMED = { ads: '大力_线上营销', video: '视频制作', social: '花姐_社媒营销', mail: '小吕_邮件营销', content: '晶晶_内容营销',
  brand: '周洋_品牌管理', sales: '阿菜_销售', research: '小米_市场研究', assist: '特别助理', boss: '老板' };
const FACE = 192, FACE_BACKS = ['#F6E3BD', '#DDE5F2', '#E3EBDD', '#F8E6C4', '#F9E0CE', '#DFE9F1', '#F8E1DA', '#DCEDEC'];
const PRESETS = { 清爽: 'fresh', 利落: 'neat', 文艺: 'artsy', 工程: 'builder', 户外: 'outdoor', 学院: 'scholar', 街头: 'street', 运动: 'sporty' };

const ffmpeg = (args, input) => execFileSync('ffmpeg', ['-v', 'error', ...args], { input, maxBuffer: 1 << 30 });
const pixels = file => new Uint8ClampedArray(ffmpeg(['-i', file, '-f', 'rawvideo', '-pix_fmt', 'rgba', '-']));
/** Metres of a depth EXR (planes G, B, R, A; the distance is in R). */
function depths(file, size) {
  const raw = ffmpeg(['-i', file, '-f', 'rawvideo', '-pix_fmt', 'gbrapf32le', '-']);
  return new Float32Array(raw.buffer.slice(raw.byteOffset, raw.byteOffset + raw.length)).subarray(size * 2, size * 3);
}
const webp = (rgba, width, height, quality) => ffmpeg(['-f', 'rawvideo', '-pix_fmt', 'rgba', '-s', `${width}x${height}`, '-i', '-', '-c:v', 'libwebp', '-pix_fmt', 'bgra',
  '-compression_level', '6', ...(quality ? ['-quality', String(quality)] : ['-lossless', '1', '-quality', '100']), '-f', 'webp', '-'], Buffer.from(rgba.buffer, rgba.byteOffset, rgba.byteLength)).toString('base64');

/** The part of a cell any frame of the sheet uses, with a pixel of air. */
function cropOf(sheet, cols, rows) {
  let x0 = CELL, y0 = CELL, x1 = -1, y1 = -1;
  const width = cols * CELL;
  for (let y = 0; y < rows * CELL; y++) for (let x = 0; x < width; x++) {
    if (sheet[(y * width + x) * 4 + 3] < 8) continue;
    const u = x % CELL, v = y % CELL;
    x0 = Math.min(x0, u); x1 = Math.max(x1, u); y0 = Math.min(y0, v); y1 = Math.max(y1, v);
  }
  if (x1 < 0) throw new Error('empty sheet');
  x0 = Math.max(0, x0 - 1); y0 = Math.max(0, y0 - 1);
  return [x0, y0, Math.min(CELL, x1 + 2) - x0, Math.min(CELL, y1 + 2) - y0];
}

/** Every cell cut to `crop`; `pick(from, to)` copies one pixel by index. */
function cut(cols, rows, [cx, cy, w, h], pick) {
  for (let r = 0; r < rows; r++) for (let c = 0; c < cols; c++) for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) {
    pick((r * CELL + cy + y) * cols * CELL + c * CELL + cx + x, (r * h + y) * cols * w + c * w + x);
  }
}

function sheet(rgba, cols, rows, quality) {
  const crop = cropOf(rgba, cols, rows), [, , w, h] = crop, out = new Uint8ClampedArray(cols * w * rows * h * 4);
  // What is fully transparent gets no color, so it costs nothing.
  cut(cols, rows, crop, (from, to) => { if (rgba[from * 4 + 3]) for (let k = 0; k < 4; k++) out[to * 4 + k] = rgba[from * 4 + k]; });
  return { crop, cols, rows, image: webp(out, cols * w, rows * h, quality) };
}

/** Distances of a sitting sheet, cut like its picture; 255 where nobody is. */
function sitting(metres, cols, { crop }, rows) {
  const [, , w, h] = crop, out = new Uint8ClampedArray(cols * w * rows * h * 4).fill(255);
  cut(cols, rows, crop, (from, to) => {
    const value = metres[from];
    if (value < 1000) out[to * 4] = out[to * 4 + 1] = out[to * 4 + 2] = Math.max(0, Math.min(254, Math.round((value - SIT_NEAR) / STEP)));
  });
  return webp(out, cols * w, rows * h);
}

/** Head and shoulders for the dialog, from the designer's portrait or a standing figure on a plain ground. */
const portrait = file => ffmpeg(['-i', file, '-vf', `scale=${FACE}:${FACE}:flags=lanczos`, '-frames:v', '1', '-c:v', 'libwebp', '-quality', '82', '-f', 'webp', '-']).toString('base64');
function portraitOf(large, back) {
  const [r, g, b] = [1, 3, 5].map(i => parseInt(back.slice(i, i + 2), 16)), flat = new Uint8ClampedArray(large.length);
  for (let i = 0; i < flat.length; i += 4) { const a = large[i + 3] / 255; flat[i] = r + (large[i] - r) * a; flat[i + 1] = g + (large[i + 1] - g) * a; flat[i + 2] = b + (large[i + 2] - b) * a; flat[i + 3] = 255; }
  return ffmpeg(['-f', 'rawvideo', '-pix_fmt', 'rgba', '-s', '700x856', '-i', '-', '-vf', `crop=580:580:60:20,scale=${FACE}:${FACE}:flags=lanczos`, '-c:v', 'libwebp', '-quality', '82', '-f', 'webp', '-'], Buffer.from(flat.buffer)).toString('base64');
}

/** The closet: the designer's parts, lists and code as they are, and the small pictures of the trial page. */
export async function buildCloset(folder, target) {
  const root = join(folder, '2_同事形象衣橱'), from = join(root, '开发素材');
  const thumbs = JSON.parse(/\bTH=(\{[^}]*\})/.exec(await readFile(join(root, '打开试玩.html'), 'utf8'))[1]), catalog = JSON.parse(await readFile(join(from, 'catalog.json'), 'utf8'));
  const wanted = [...['hair', 'outfit', 'hat', 'eyes', 'glasses', 'prop'].flatMap(key => Object.keys(catalog[key]).map(id => `${key}_${id}`)), 'phone', ...catalog.presets.map((_, i) => `set_${i}`)];
  const missing = wanted.filter(key => !/^[A-Za-z0-9+/]+=*$/.test(thumbs[key] ?? ''));
  if (missing.length) throw new Error(`no small picture of ${missing.join(', ')}`);
  await rm(target, { recursive: true, force: true });
  await mkdir(join(target, 'parts'), { recursive: true });
  for (const name of ['catalog.json', 'colors.json', 'avatar.js']) await copyFile(join(from, name), join(target, name));
  const parts = await readdir(join(from, 'parts'));
  for (const name of parts) await copyFile(join(from, 'parts', name), join(target, 'parts', name));
  await writeFile(join(target, 'thumbs.json'), JSON.stringify(thumbs));
  return parts.length;
}

export async function buildPack(folder, { quality = 88, log = () => {} } = {}) {
  const office = join(folder, '1_办公室'), closet = join(folder, '2_同事形象衣橱', '开发素材'), layers = join(office, '分层素材');
  const nav = JSON.parse(await readFile(join(office, '可行走区域', '可行走区域.json'), 'utf8'));
  const width = 3108, height = 2080, distance = depths(join(layers, '背景_深度.exr'), width * height), depth = new Uint8ClampedArray(width * height * 4);
  for (let i = 0; i < width * height; i++) {
    const value = Math.max(0, Math.min(65535, Math.round((distance[i] - NEAR) / STEP)));
    depth[i * 4] = value >> 8; depth[i * 4 + 1] = value & 255; depth[i * 4 + 3] = 255;
  }
  const pack = { version: 1, id: 'yanlin', title: ['岩霖办公室', 'Yanlin office'], source: nav.version, size: [width, height], near: NEAR, sitNear: SIT_NEAR, step: STEP,
    background: webp(pixels(join(layers, '背景_无人.png')), width, height, 92), depth: webp(depth, width, height),
    nav: { cell: nav.cell, cols: nav.cols, rows: nav.rows, grid: nav.grid, zones: nav.zones, seats: nav.seats }, looks: {} };
  log(`background ${pack.background.length} depth ${pack.depth.length}`);

  for (const [id, name] of Object.entries(NAMED)) {
    const sitRows = id === 'boss' ? 1 : ROWS; // the boss only ever types, facing the room
    const sit = sheet(pixels(join(office, '人物动作图', `${name}_打字睡觉.png`)).subarray(0, 4 * CELL * sitRows * CELL * 4), 4, sitRows, quality), metres = new Float32Array(16 * CELL * CELL).fill(1e9);
    for (const [row, key] of ['type_S', 'type_N', 'sleep_S', 'sleep_N'].slice(0, sitRows).entries()) for (let col = 0; col < 4; col++) {
      const cell = depths(join(layers, '坐姿深度', `${id}_${key}_${col}.exr`), CELL * CELL);
      for (let y = 0; y < CELL; y++) metres.set(cell.subarray(y * CELL, (y + 1) * CELL), (row * CELL + y) * 4 * CELL + col * CELL);
    }
    pack.looks[id] = { ...(id === 'boss' ? {} : { face: portrait(join(office, '人物头像', `${name}_高清.png`)) }), sit: { ...sit, depth: sitting(metres, 4, sit, sitRows) }, ...(id === 'boss' ? {} : { walk: sheet(pixels(join(office, '人物动作图', `${name}_走路.png`)), 8, ROWS, quality) }) };
    log(`${id} ${JSON.stringify(pack.looks[id]).length}`);
  }

  // The designer's own code puts the parts of the closet together; .js there is an ES module.
  const work = await mkdtemp(join(process.env.TMPDIR ?? dirname(resolve(folder)), 'office-pack-'));
  try {
    await copyFile(join(closet, 'avatar.js'), join(work, 'avatar.mjs'));
    const { build } = await import(pathToFileURL(join(work, 'avatar.mjs')));
    const colors = JSON.parse(await readFile(join(closet, 'colors.json'), 'utf8')), catalog = JSON.parse(await readFile(join(closet, 'catalog.json'), 'utf8'));
    const load = async name => pixels(join(closet, 'parts', `${name}.webp`));
    for (const [index, { name, look }] of catalog.presets.entries()) {
      const id = PRESETS[name];
      if (!id) throw new Error(`unknown preset ${name}`);
      const walk = await build(look, 'walk', colors, load), sit = await build(look, 'sit', colors, load), seated = sheet(sit.color, 4, ROWS, quality);
      const large = await build(look, 'hd', colors, load);
      pack.looks[id] = { face: portraitOf(large.color, FACE_BACKS[index % FACE_BACKS.length]), sit: { ...seated, depth: sitting(sit.depth, 4, seated, ROWS) }, walk: sheet(walk.color, 8, ROWS, quality) };
      log(`${id} ${JSON.stringify(pack.looks[id]).length}`);
    }
  } finally { await rm(work, { recursive: true, force: true }); }
  return pack;
}

if (process.argv[1] && import.meta.url === pathToFileURL(resolve(process.argv[1])).href) {
  const [folder, output] = process.argv.slice(2);
  if (!folder || !output) { console.error('usage: node host/tools/office-pack.mjs <delivery folder> <output folder>'); process.exit(2); }
  if (!(await readdir(folder)).includes('1_办公室')) { console.error(`${folder}: no 1_办公室 in it`); process.exit(2); }
  const text = JSON.stringify(await buildPack(folder, { log: line => console.log(line) }));
  if (Buffer.byteLength(text) > PACK_LIMIT) { console.error(`the pack is ${text.length} bytes, more than ${PACK_LIMIT}`); process.exit(1); }
  await mkdir(output, { recursive: true });
  await writeFile(join(output, 'office-pack.json'), text);
  console.log(`office-pack.json: ${Buffer.byteLength(text)} bytes, sha256 ${createHash('sha256').update(text).digest('hex')}`);
  console.log(`office-closet: ${await buildCloset(folder, join(output, 'office-closet'))} parts`);
}
