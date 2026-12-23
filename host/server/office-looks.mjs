// What the people of the rendered office wear: the closet (artwork an administrator puts on the Host,
// not part of this repository) and the look saved for every Bot.
//
//   <data>/office-closet/   catalog.json colors.json thumbs.json avatar.js parts/*.webp (tools/office-pack.mjs)
//   <data>/office-looks/    index.json and one file per Bot with its finished pictures
//
// The closet page (client-features/office/closet.js) runs in the same kind of sandboxed frame as the
// office. It puts a person together once, when the user is done; what is saved are pictures, so an
// office full of people opens without repeating that work.
import { readFile, rm, stat } from 'node:fs/promises';
import { join } from 'node:path';
import { check, hash, HttpError } from './security.mjs';
import { readJson, writePrivate } from './storage.mjs';

export const CLOSET_DIR = 'office-closet', LOOKS_DIR = 'office-looks';
export const LOOK_LIMIT = 1536 * 1024;
const PART = /^[a-z][a-z0-9]*(?:_[a-z0-9]+){1,5}$/, KINDS = ['', '_m', '_d'];
const CELL = 200;

/** Width and height a PNG or WebP says it has, or null for anything else. */
export function imageSize(bytes) {
  if (bytes.length > 24 && bytes.readUInt32BE(0) === 0x89504e47) return [bytes.readUInt32BE(16), bytes.readUInt32BE(20)];
  if (bytes.length < 30 || bytes.toString('latin1', 0, 4) !== 'RIFF' || bytes.toString('latin1', 8, 12) !== 'WEBP') return null;
  const kind = bytes.toString('latin1', 12, 16);
  if (kind === 'VP8X') return [bytes.readUIntLE(24, 3) + 1, bytes.readUIntLE(27, 3) + 1];
  if (kind === 'VP8 ') return [bytes.readUInt16LE(26) & 0x3fff, bytes.readUInt16LE(28) & 0x3fff];
  if (kind === 'VP8L') { const bits = bytes.readUInt32LE(21); return [(bits & 0x3fff) + 1, ((bits >>> 14) & 0x3fff) + 1]; }
  return null;
}

/** A picture of exactly this size: other people's clients decode it. */
function picture(value, width, height) {
  check(typeof value === 'string' && /^[A-Za-z0-9+/]+={0,2}$/.test(value), 400, '形象图片无效');
  const size = imageSize(Buffer.from(value.slice(0, 64), 'base64'));
  check(size && size[0] === width && size[1] === height, 400, '形象图片尺寸不对');
  return value;
}

function sheet(value, cols, rows, deep) {
  const crop = value?.crop;
  check(Array.isArray(crop) && crop.length === 4 && crop.every(Number.isInteger), 400, '形象图片无效');
  const [x, y, w, h] = crop;
  check(x >= 0 && y >= 0 && w > 0 && h > 0 && x + w <= CELL && y + h <= CELL && value.cols === cols && value.rows === rows, 400, '形象图片无效');
  return { crop, cols, rows, image: picture(value.image, cols * w, rows * h), ...(deep ? { depth: picture(value.depth, cols * w, rows * h) } : {}) };
}

/** The choices themselves, all of them from the catalog. */
export function checkLook(look, catalog) {
  check(look && typeof look === 'object' && !Array.isArray(look), 400, '形象无效');
  const one = (key, optional) => { const value = look[key] ?? null; check(value === null ? optional : typeof value === 'string' && Object.hasOwn(catalog[key], value), 400, '形象里有不存在的选项'); return value; };
  const color = (key, group) => { check(catalog.colors[group].some(([, value]) => value === look[key]), 400, '形象里有不存在的颜色'); return look[key]; };
  return { hair: one('hair'), hairColor: color('hairColor', 'hair'), outfit: one('outfit'), outfitColor: color('outfitColor', 'cloth'), hat: one('hat', true), hatColor: color('hatColor', 'hat'),
    eyes: one('eyes'), eyeColor: color('eyeColor', 'eye'), glasses: one('glasses', true), phone: look.phone === true, prop: one('prop', true), skin: color('skin', 'skin') };
}

export class OfficeLooks {
  constructor({ dataDir, canAccess = () => false }) {
    this.closetDir = join(dataDir, CLOSET_DIR);
    this.dir = join(dataDir, LOOKS_DIR);
    this.canAccess = canAccess;
    this.known = null;
    this.index = null;
    this.saving = Promise.resolve();
  }

  /** { version, avatar, catalog, colors, thumbs } or null while there is no usable closet on this Host. */
  async closet() {
    const files = ['catalog.json', 'colors.json', 'thumbs.json', 'avatar.js'].map(name => join(this.closetDir, name));
    const stats = await Promise.all(files.map(file => stat(file).catch(() => null)));
    if (stats.some(item => !item?.isFile())) return null;
    const stamp = stats.map(item => `${item.size}-${item.mtimeMs}`).join();
    if (this.known?.stamp !== stamp) {
      const pending = (async () => {
        const [catalog, colors, thumbs, avatar] = await Promise.all(files.map(file => readFile(file, 'utf8')));
        const parsed = JSON.parse(catalog);
        if (!['hair', 'outfit', 'hat', 'eyes', 'glasses', 'prop', 'colors'].every(key => parsed[key] && typeof parsed[key] === 'object') || !Array.isArray(parsed.presets)) throw new Error('catalog.json');
        return { version: hash([catalog, colors, thumbs, avatar].join('\n')).slice(0, 16), avatar, catalog: parsed, colors: JSON.parse(colors), thumbs: JSON.parse(thumbs) };
      })().catch(error => { console.warn(`[rokbot] ${CLOSET_DIR} is not usable:`, error.message); return null; });
      this.known = { stamp, pending };
    }
    return this.known.pending;
  }

  /** The three pictures of one part in one answer: their lengths (3 x uint32, little endian), then the files. */
  async part(name) {
    check(PART.test(name), 404, '没有这个部件');
    const files = await Promise.all(KINDS.map(kind => readFile(join(this.closetDir, 'parts', `${name}${kind}.webp`)))).catch(() => { throw new HttpError(404, '没有这个部件'); });
    const head = Buffer.alloc(12);
    files.forEach((file, i) => head.writeUInt32LE(file.length, i * 4));
    return Buffer.concat([head, ...files]);
  }

  #file(agentId) { return join(this.dir, `${hash(agentId).slice(0, 32)}.json`); }
  async #entries() { this.index ??= await readJson(join(this.dir, 'index.json'), {}); return this.index; }
  #allowed(userId, agentId) { check(this.canAccess(userId, agentId), 404, '没有这个学徒'); }

  /** { agentId: version } of the Bots this account can see and somebody has dressed. */
  async list(userId) {
    return Object.fromEntries(Object.entries(await this.#entries()).filter(([id]) => this.canAccess(userId, id)).map(([id, item]) => [id, item.version]));
  }

  async get(userId, agentId) {
    this.#allowed(userId, agentId);
    const entry = (await this.#entries())[agentId], saved = entry && await readJson(this.#file(agentId), null);
    check(saved, 404, '还没有选过形象');
    return saved;
  }

  /** One change at a time, so two people dressing Bots at once both keep their choice. */
  #change(run) { const next = this.saving.then(run); this.saving = next.catch(() => {}); return next; }

  save(userId, agentId, input) {
    this.#allowed(userId, agentId);
    return this.#change(async () => {
      const closet = await this.closet();
      check(closet, 404, '这台主机没有形象素材');
      const saved = { look: checkLook(input?.look, closet.catalog), walk: sheet(input?.walk, 8, 4, false), sit: sheet(input?.sit, 4, 4, true), face: picture(input?.face, 192, 192) };
      const version = hash(JSON.stringify(saved)).slice(0, 16), entries = { ...await this.#entries(), [agentId]: { version, at: new Date().toISOString() } };
      await writePrivate(this.#file(agentId), JSON.stringify({ version, ...saved }));
      await writePrivate(join(this.dir, 'index.json'), JSON.stringify(entries));
      this.index = entries;
      return { version };
    });
  }

  remove(userId, agentId) {
    this.#allowed(userId, agentId);
    return this.#change(async () => {
      const { [agentId]: gone, ...entries } = await this.#entries();
      if (!gone) return;
      await writePrivate(join(this.dir, 'index.json'), JSON.stringify(entries));
      this.index = entries;
      await rm(this.#file(agentId), { force: true });
    });
  }
}
