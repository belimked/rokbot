// Features the Host offers to the desktop clients, such as the pixel Bot office.
//
// The client asks the user once, keeps the answer here (per account, so it follows the user to
// another computer) and then loads the feature's drawing code from this Host. That code runs in a
// sandboxed frame: an opaque origin without network, storage or the client's own interfaces. It
// receives what the client posts to it and nothing else. A client only knows the features it has a
// place for; it ignores the others, and it falls back to its packaged copy of a feature when the
// Host cannot serve one.
//
//   GET  /local/features             offered features with this account's answer
//   PUT  /local/features/<id>        { enabled, consent }
//   GET  /local/features/<id>/frame  the sandboxed page (only for an account that turned it on)
//   GET  /local/features/office-closet/frame     the page that dresses a Bot of the rendered office
//   GET  /local/features/office/parts/<name>     what that page puts people together from
//   GET  /local/features/office/looks            { looks: { agentId: version } }
//   GET|PUT|DELETE /local/features/office/looks/<agentId>  what one Bot wears (office-looks.mjs)
//   GET  /admin/api/client-features  settings, accounts and answers; PUT saves the settings
//
// The same list carries the interface switches (`interface`): which entries the clients show, the
// job examples a new apprentice offers, whom to ask when something is down, and wording. One set
// for the whole Host. A client that cannot read it uses its packaged defaults, so nothing here is
// needed for a client to start. It only hides entries; it is not an access rule.
//   PUT  /admin/api/client-features/interface  saves the switches
//
// The office has a rendered style whose artwork is not part of this repository. An administrator puts
// it at <data>/office-pack.json (tools/office-pack.mjs builds it); it travels inside the sandboxed
// page, because that page has no network. Without the file only the drawn styles are offered.
import { randomBytes } from 'node:crypto';
import { readFile, stat } from 'node:fs/promises';
import { join } from 'node:path';
import { promisify } from 'node:util';
import { gzip } from 'node:zlib';
import { LOOK_LIMIT, OfficeLooks } from './office-looks.mjs';
import { check, hash, HttpError, jsonBody, sendJson } from './security.mjs';
import { JsonStore } from './storage.mjs';

// `consent` goes up when a feature needs more of the user's data than people agreed to before:
// everyone who turned it on is asked again, and keeps the packaged version until they answer.
export const CLIENT_FEATURES = [{
  id: 'office',
  consent: 1,
  title: { zh: '办公室', en: 'Office' },
  description: {
    zh: '用像素办公室查看每个学徒在做什么、谁在等你处理，还可以给它们换装。',
    en: 'See what every apprentice is doing and who is waiting for you in a pixel office, and change their outfits.',
  },
  uses: {
    zh: '会用到学徒的名称、岗位、忙闲状态、最近活动时间和所在群聊，不包含聊天内容。',
    en: 'Uses each apprentice’s name, role, status, last activity and groups. It never includes your messages.',
  },
}];

const FILES = new URL('./client-features/', import.meta.url);
const USER_LIMIT = 500;
export const OFFICE_PACK = 'office-pack.json';
// The desktop clients take a page of at most 4 MiB (mac/clients/desktop/feature-bridge.mjs); the rest is for the code.
const PACK_LIMIT = 3.85 * 1024 * 1024;
const compress = promisify(gzip);

/** A pack this version can draw, or null. The page carries it as JSON, so it must not end its element. */
export function readOfficePack(text) {
  if (typeof text !== 'string' || Buffer.byteLength(text) > PACK_LIMIT) return null;
  let pack;
  try { pack = JSON.parse(text); } catch { return null; }
  const picture = value => typeof value === 'string' && /^[A-Za-z0-9+/]+={0,2}$/.test(value);
  const nav = pack?.nav, looks = Object.entries(pack?.looks ?? {});
  const good = pack?.version === 1 && /^[a-z][a-z0-9-]{0,30}$/.test(pack.id) && Array.isArray(pack.title) && picture(pack.background) && picture(pack.depth)
    && Array.isArray(nav?.grid) && nav.grid.length === nav.rows && nav.seats?.length === 18 && looks.length > 2 && ['boss', 'assist'].every(id => pack.looks[id])
    && looks.every(([id, look]) => picture(look?.sit?.image) && picture(look.sit.depth) && (id === 'boss' || picture(look.walk?.image)));
  return good ? text.replace(/</g, '\\u003c') : null;
}

/** What a client shows when the Host says nothing; the clients package the same values. */
export const INTERFACE_DEFAULTS = Object.freeze({
  version: 1,
  // apps: the "Connect apps" entry and its panel; manageApps: the page that lists what is installed;
  // groups: the group button of the list; experts: "Ask an expert" in the "+" menu; cost: the
  // "spent this month" line above the account button; fullSettings: every user sees the whole
  // settings page, not only administrators (docs/client-ux-v2.md section 14); fullProfile: every user
  // sees the whole profile page of a member, not only administrators (section 15).
  show: Object.freeze({ apps: false, manageApps: false, groups: false, experts: true, cost: true, fullSettings: false, fullProfile: false }),
  jobs: Object.freeze(['平面设计师', '文员', '跟单', '出图']),
  contact: '',
  text: Object.freeze({}),
});
// The switches a save must carry; the ones added later keep their stored value when left out.
const REQUIRED_SHOW = ['apps', 'manageApps', 'groups', 'experts'];
const JOB_LIMIT = 6, JOB_LENGTH = 12, CONTACT_LENGTH = 60, TEXT_LIMIT = 60, TEXT_LENGTH = 120;
const TEXT_KEY = /^[a-z][A-Za-z0-9.]{0,40}$/;
const line = (value, limit) => typeof value === 'string' ? value.replace(/\s+/g, ' ').trim().slice(0, limit) : '';

/** The stored switches; anything missing or of the wrong type falls back to the default. */
export function interfaceSettings(raw) {
  const show = {};
  for (const [key, fallback] of Object.entries(INTERFACE_DEFAULTS.show)) show[key] = typeof raw?.show?.[key] === 'boolean' ? raw.show[key] : fallback;
  const jobs = [...new Set((Array.isArray(raw?.jobs) ? raw.jobs : []).map(job => line(job, JOB_LENGTH)).filter(Boolean))].slice(0, JOB_LIMIT);
  const text = {};
  for (const [key, value] of Object.entries(raw?.text && typeof raw.text === 'object' && !Array.isArray(raw.text) ? raw.text : {}).slice(0, TEXT_LIMIT)) {
    if (TEXT_KEY.test(key) && line(value, TEXT_LENGTH)) text[key] = line(value, TEXT_LENGTH);
  }
  return { version: INTERFACE_DEFAULTS.version, show, jobs: jobs.length ? jobs : [...INTERFACE_DEFAULTS.jobs], contact: line(raw?.contact, CONTACT_LENGTH), text };
}

export function featureFrameCsp(nonce) {
  return ['sandbox allow-scripts', "default-src 'none'", `script-src 'nonce-${nonce}'`, "style-src 'unsafe-inline'", 'img-src data: blob:',
    "connect-src 'none'", "form-action 'none'", "base-uri 'none'", "frame-src 'none'", "worker-src 'none'", "object-src 'none'", "webrtc 'block'", "frame-ancestors 'self'"].join('; ');
}

// The code is inlined into a <script>; `</script` and `<!--` in it must not end that element.
const inline = code => code.replace(/<\/(script)/gi, '<\\/$1').replace(/<!--/g, '<\\!--');

/** Settings of one feature: whether it is offered, to whom, and the text shown to users. */
function featureSettings(raw, users = null) {
  const audience = raw?.audience === 'users' ? 'users' : 'all';
  const ids = Array.isArray(raw?.users) ? [...new Set(raw.users.filter(id => typeof id === 'string' && id))].slice(0, USER_LIMIT) : [];
  const text = (value, limit) => typeof value === 'string' ? value.trim().slice(0, limit) : '';
  return { published: raw?.published !== false, audience, users: users ? ids.filter(id => users.has(id)) : ids,
    title: text(raw?.title, 40), description: text(raw?.description, 300) };
}

export class ClientFeatures {
  constructor({ dataDir, users, features = CLIENT_FEATURES, read = path => readFile(new URL(path, FILES), 'utf8'), desktop = () => true, fixedBots = () => [], canAccess = () => false }) {
    this.features = features;
    this.users = users;
    this.read = read;
    this.desktop = desktop;
    // The account's system assistant(s): the clients leave out their delete entries.
    this.fixedBots = fixedBots;
    this.store = new JsonStore(join(dataDir, 'client-features.json'), { version: 1, settings: {}, answers: {} });
    this.looks = new OfficeLooks({ dataDir, canAccess });
    this.packFile = join(dataDir, OFFICE_PACK);
    this.code = new Map();
  }

  async load() { await this.store.load(); return this; }

  #feature(id) {
    const feature = this.features.find(item => item.id === id);
    if (!feature) throw new HttpError(404, '没有这个功能');
    return feature;
  }
  #settings(id) { return featureSettings(this.store.value.settings?.[id]); }
  #offered(feature, userId) {
    const settings = this.#settings(feature.id);
    return settings.published && (settings.audience === 'all' || settings.users.includes(userId));
  }
  #answer(feature, userId) { return this.store.value.answers?.[userId]?.[feature.id] ?? null; }

  /** The drawing code and its version. The code only changes with the Host; the artwork when its file does. */
  async #source(feature) {
    const file = feature.id === 'office' ? await stat(this.packFile).catch(() => null) : null, stamp = file?.isFile() ? `${file.size}-${file.mtimeMs}` : '';
    const known = this.code.get(feature.id);
    if (known?.stamp === stamp) return known.pending;
    const pending = (async () => {
      const pack = stamp && file.size <= PACK_LIMIT ? readOfficePack(await readFile(this.packFile, 'utf8')) : null;
      if (stamp && !pack) console.warn(`[rokbot] ${OFFICE_PACK} is not usable; the office shows its drawn styles`);
      const parts = await Promise.all(['scene.js', ...(pack ? ['world.js'] : []), 'frame.js'].map(name => this.read(`${feature.id}/${name}`)));
      return { code: parts.join('\n'), pack, version: hash([...parts, ...(pack ? [pack] : [])].join('\n')).slice(0, 16) };
    })();
    pending.catch(() => { if (this.code.get(feature.id)?.pending === pending) this.code.delete(feature.id); });
    this.code.set(feature.id, { stamp, pending });
    return pending;
  }

  async listFor(userId) {
    const list = [];
    for (const feature of this.features) {
      if (!this.#offered(feature, userId)) continue;
      const settings = this.#settings(feature.id), answer = this.#answer(feature, userId);
      const { version = null, pack = null } = await this.#source(feature).catch(() => ({}));
      const closet = pack ? await this.looks.closet() : null;
      list.push({ id: feature.id, consent: feature.consent, version, ...(closet ? { closet: closet.version } : {}),
        title: settings.title ? { zh: settings.title, en: settings.title } : feature.title,
        description: settings.description ? { zh: settings.description, en: settings.description } : feature.description,
        uses: feature.uses,
        // null: not asked yet. An agreement to an older `consent` counts as not asked.
        enabled: answer === null || (answer.enabled && answer.consent < feature.consent) ? null : answer.enabled,
        renew: Boolean(answer?.enabled && answer.consent < feature.consent) });
    }
    // `desktop: false`: the Host's desktop is off, so the clients hide the Bot's computer entry.
    const fixed = [...(this.fixedBots(userId) ?? [])].filter(id => typeof id === 'string');
    return { features: list, interface: { ...this.interface(), ...(this.desktop() === false ? { desktop: false } : {}),
      ...(fixed.length ? { systemAssistants: fixed } : {}) } };
  }

  interface() { return interfaceSettings(this.store.value.interface); }

  /** The administrator's form: every switch must be a yes or no, lists and texts within their limits. */
  async saveInterface(input) {
    check(input && typeof input === 'object' && !Array.isArray(input), 400, '设置无效');
    check(input.show && typeof input.show === 'object' && REQUIRED_SHOW.every(key => typeof input.show[key] === 'boolean')
      && Object.keys(INTERFACE_DEFAULTS.show).every(key => input.show[key] === undefined || typeof input.show[key] === 'boolean'), 400, '请为每个入口选择显示或隐藏');
    check(input.jobs === undefined || Array.isArray(input.jobs) && input.jobs.length <= 50 && input.jobs.every(job => typeof job === 'string'), 400, '岗位示例无效');
    check(input.jobs === undefined || input.jobs.filter(job => job.trim()).length <= JOB_LIMIT, 400, `岗位示例最多 ${JOB_LIMIT} 个`);
    check(input.jobs === undefined || input.jobs.every(job => job.trim().length <= JOB_LENGTH), 400, `每个岗位示例最多 ${JOB_LENGTH} 个字`);
    check(input.contact === undefined || typeof input.contact === 'string' && input.contact.trim().length <= CONTACT_LENGTH, 400, `联系方式最多 ${CONTACT_LENGTH} 个字`);
    check(input.text === undefined || input.text && typeof input.text === 'object' && !Array.isArray(input.text)
      && Object.entries(input.text).every(([key, value]) => TEXT_KEY.test(key) && typeof value === 'string' && value.length <= TEXT_LENGTH)
      && Object.keys(input.text).length <= TEXT_LIMIT, 400, '界面文字无效');
    // The form does not send the wording; saving it keeps what the file has.
    const settings = interfaceSettings({ ...input, show: { ...this.interface().show, ...input.show }, text: input.text ?? this.store.value.interface?.text });
    await this.store.mutate(state => { state.interface = settings; });
    return this.overview();
  }

  async choose(userId, id, input) {
    const feature = this.#feature(id);
    check(this.#offered(feature, userId), 404, '没有这个功能');
    check(typeof input?.enabled === 'boolean', 400, '请选择开启或关闭');
    // The user agreed to what their client showed; a newer request is asked separately.
    const consent = input.enabled ? input.consent : feature.consent;
    check(Number.isInteger(consent) && consent >= 1 && consent <= feature.consent, 400, '功能说明已更新，请刷新后再选择');
    await this.store.mutate(state => {
      state.answers ??= {};
      state.answers[userId] = { ...state.answers[userId], [feature.id]: { enabled: input.enabled, consent, at: new Date().toISOString() } };
    });
    return this.listFor(userId);
  }

  /** The feature, for an account that turned it on. */
  #opened(userId, id) {
    const feature = this.#feature(id), answer = this.#answer(feature, userId);
    check(this.#offered(feature, userId) && answer?.enabled && answer.consent >= feature.consent, 404, '没有开启这个功能');
    return feature;
  }

  async #closetFrame(userId) {
    this.#opened(userId, 'office');
    const closet = await this.looks.closet(), nonce = randomBytes(16).toString('base64');
    check(closet, 404, '这台主机没有形象素材');
    const [body, code] = await Promise.all(['closet.html', 'closet.js'].map(name => this.read(`office/${name}`)));
    const data = JSON.stringify({ catalog: closet.catalog, colors: closet.colors, thumbs: closet.thumbs }).replace(/</g, '\\u003c');
    return { version: closet.version, csp: featureFrameCsp(nonce), html: `<!doctype html>
<html lang="zh-CN"><head><meta charset="utf-8"><title>closet</title></head><body>${body}
<script type="application/json" id="closet-data">${data}</script>
<script type="module" nonce="${nonce}">${inline(`${closet.avatar}\n{ // its own names, whatever the designer's file declares\n${code}\n}`)}</script></body></html>` };
  }

  async frame(userId, id) {
    if (id === 'office-closet') return this.#closetFrame(userId);
    const feature = this.#opened(userId, id);
    const { code, version, pack } = await this.#source(feature), nonce = randomBytes(16).toString('base64');
    // Which Bots are the account's assistants decides who gets the assistant's desk. A data block, not a script.
    const assistants = [...(this.fixedBots(userId) ?? [])].filter(item => typeof item === 'string');
    const artwork = pack ? `<script type="application/json" id="office-pack">{"boss":"你","assistants":${JSON.stringify(assistants).replace(/</g, '\\u003c')},"pack":${pack}}</script>\n` : '';
    return { version, csp: featureFrameCsp(nonce), html: `<!doctype html>
<html><head><meta charset="utf-8"><title>${feature.id}</title>
<style>html,body{margin:0;height:100%;overflow:hidden;background:transparent}canvas{display:block;width:100%;height:100%}</style></head><body><canvas id="scene"></canvas>
${artwork}<script type="module" nonce="${nonce}">${inline(code)}</script></body></html>` };
  }

  overview() {
    const accounts = this.users();
    return { users: accounts, interface: this.interface(), interfaceDefaults: interfaceSettings(null), features: this.features.map(feature => {
      const answers = accounts.map(user => this.#answer(feature, user.id)).filter(Boolean);
      return { id: feature.id, title: feature.title, description: feature.description, uses: feature.uses, settings: this.#settings(feature.id),
        on: answers.filter(item => item.enabled).length, off: answers.filter(item => !item.enabled).length };
    }) };
  }

  async save(id, input) {
    const feature = this.#feature(id);
    check(input && typeof input === 'object' && typeof input.published === 'boolean', 400, '设置无效');
    const settings = featureSettings(input, new Set(this.users().map(user => user.id)));
    check(settings.audience === 'all' || settings.users.length, 400, '请至少选择一个用户');
    await this.store.mutate(state => { state.settings = { ...state.settings, [feature.id]: settings }; });
    return this.overview();
  }

  /** What the Bots of the rendered office wear. */
  async #looksRoute({ request, response, userId, part, looks, agentId }) {
    this.#opened(userId, 'office');
    const { method } = request;
    if (part && method === 'GET') {
      const bytes = await this.looks.part(part);
      response.writeHead(200, { 'content-type': 'application/octet-stream', 'content-length': bytes.length, 'cache-control': 'private, max-age=3600', 'x-content-type-options': 'nosniff', 'cross-origin-resource-policy': 'same-origin' });
      response.end(bytes);
      return true;
    }
    if (looks && !agentId && method === 'GET') return sendJson(response, 200, { looks: await this.looks.list(userId) });
    if (agentId && method === 'GET') return sendJson(response, 200, await this.looks.get(userId, agentId));
    if (agentId && method === 'PUT') return sendJson(response, 200, await this.looks.save(userId, agentId, await jsonBody(request, LOOK_LIMIT)));
    if (agentId && method === 'DELETE') { await this.looks.remove(userId, agentId); return sendJson(response, 200, {}); }
    throw new HttpError(405, 'Method not allowed');
  }

  /** Device routes; false when the path is not one of them. */
  async handleDevice({ request, response, path, userId }) {
    const office = /^\/local\/features\/office\/(?:parts\/([a-z0-9_]{1,60})|(looks)(?:\/([A-Za-z0-9_-]{1,100}))?)$/.exec(path);
    if (office) return this.#looksRoute({ request, response, userId, part: office[1], looks: office[2], agentId: office[3] });
    const match = /^\/local\/features(?:\/([a-z][a-z0-9-]{0,40})(\/frame)?)?$/.exec(path);
    if (!match) return false;
    const [, id, frame] = match;
    if (!id && request.method === 'GET') return sendJson(response, 200, await this.listFor(userId));
    if (id && !frame && request.method === 'PUT') return sendJson(response, 200, await this.choose(userId, id, await jsonBody(request, 4096)));
    if (id && frame && request.method === 'GET') {
      const page = await this.frame(userId, id);
      // With artwork the page is several megabytes of base64, which gzip brings back to its real size.
      const small = page.html.length > 1024 * 1024 && /\bgzip\b/.test(String(request.headers?.['accept-encoding'] ?? '')) ? await compress(page.html, { level: 6 }) : null;
      response.writeHead(200, { ...(small ? { 'content-encoding': 'gzip', 'content-length': small.length } : {}), 'content-type': 'text/html; charset=utf-8', 'content-security-policy': page.csp, 'cache-control': 'no-store',
        'referrer-policy': 'no-referrer', 'x-content-type-options': 'nosniff', 'cross-origin-resource-policy': 'same-origin', 'x-rokbot-feature-version': page.version });
      response.end(small ?? page.html);
      return true;
    }
    throw new HttpError(405, 'Method not allowed');
  }

  async handleAdmin({ request, response, path }) {
    const match = /^\/admin\/api\/client-features(?:\/([a-z][a-z0-9-]{0,40}))?$/.exec(path);
    if (!match) return false;
    if (!match[1] && request.method === 'GET') return sendJson(response, 200, this.overview());
    if (match[1] === 'interface' && request.method === 'PUT') return sendJson(response, 200, await this.saveInterface(await jsonBody(request, 64 * 1024)));
    if (match[1] && request.method === 'PUT') return sendJson(response, 200, await this.save(match[1], await jsonBody(request, 64 * 1024)));
    throw new HttpError(405, 'Method not allowed');
  }
}
