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
//   GET  /admin/api/client-features  settings, accounts and answers; PUT saves the settings
import { randomBytes } from 'node:crypto';
import { readFile } from 'node:fs/promises';
import { join } from 'node:path';
import { check, hash, HttpError, jsonBody, sendJson } from './security.mjs';
import { JsonStore } from './storage.mjs';

// `consent` goes up when a feature needs more of the user's data than people agreed to before:
// everyone who turned it on is asked again, and keeps the packaged version until they answer.
export const CLIENT_FEATURES = [{
  id: 'office',
  consent: 1,
  title: { zh: '机器人办公室', en: 'Bot office' },
  description: {
    zh: '用像素办公室查看每个机器人在做什么、谁在等你处理，还可以给它们换装。',
    en: 'See what every Bot is doing and who is waiting for you in a pixel office, and change their outfits.',
  },
  uses: {
    zh: '会用到机器人的名称、岗位、忙闲状态、最近活动时间和所在群聊，不包含聊天内容。',
    en: 'Uses each Bot’s name, role, status, last activity and groups. It never includes your messages.',
  },
}];

const FILES = new URL('./client-features/', import.meta.url);
const USER_LIMIT = 500;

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
  constructor({ dataDir, users, features = CLIENT_FEATURES, read = path => readFile(new URL(path, FILES), 'utf8') }) {
    this.features = features;
    this.users = users;
    this.read = read;
    this.store = new JsonStore(join(dataDir, 'client-features.json'), { version: 1, settings: {}, answers: {} });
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

  /** The drawing code and its version; read once, the files only change with the Host. */
  #source(feature) {
    if (!this.code.has(feature.id)) {
      const pending = Promise.all(['scene.js', 'frame.js'].map(name => this.read(`${feature.id}/${name}`)))
        .then(parts => ({ code: parts.join('\n'), version: hash(parts.join('\n')).slice(0, 16) }));
      pending.catch(() => this.code.delete(feature.id));
      this.code.set(feature.id, pending);
    }
    return this.code.get(feature.id);
  }

  async listFor(userId) {
    const list = [];
    for (const feature of this.features) {
      if (!this.#offered(feature, userId)) continue;
      const settings = this.#settings(feature.id), answer = this.#answer(feature, userId);
      const version = await this.#source(feature).then(source => source.version, () => null);
      list.push({ id: feature.id, consent: feature.consent, version,
        title: settings.title ? { zh: settings.title, en: settings.title } : feature.title,
        description: settings.description ? { zh: settings.description, en: settings.description } : feature.description,
        uses: feature.uses,
        // null: not asked yet. An agreement to an older `consent` counts as not asked.
        enabled: answer === null || (answer.enabled && answer.consent < feature.consent) ? null : answer.enabled,
        renew: Boolean(answer?.enabled && answer.consent < feature.consent) });
    }
    return { features: list };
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

  async frame(userId, id) {
    const feature = this.#feature(id), answer = this.#answer(feature, userId);
    check(this.#offered(feature, userId) && answer?.enabled && answer.consent >= feature.consent, 404, '没有开启这个功能');
    const { code, version } = await this.#source(feature), nonce = randomBytes(16).toString('base64');
    return { version, csp: featureFrameCsp(nonce), html: `<!doctype html>
<html><head><meta charset="utf-8"><title>${feature.id}</title>
<style>html,body{margin:0;height:100%;overflow:hidden;background:transparent}canvas{display:block;width:100%;height:100%}</style></head><body><canvas id="scene"></canvas>
<script type="module" nonce="${nonce}">${inline(code)}</script></body></html>` };
  }

  overview() {
    const accounts = this.users();
    return { users: accounts, features: this.features.map(feature => {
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

  /** Device routes; false when the path is not one of them. */
  async handleDevice({ request, response, path, userId }) {
    const match = /^\/local\/features(?:\/([a-z][a-z0-9-]{0,40})(\/frame)?)?$/.exec(path);
    if (!match) return false;
    const [, id, frame] = match;
    if (!id && request.method === 'GET') return sendJson(response, 200, await this.listFor(userId));
    if (id && !frame && request.method === 'PUT') return sendJson(response, 200, await this.choose(userId, id, await jsonBody(request, 4096)));
    if (id && frame && request.method === 'GET') {
      const page = await this.frame(userId, id);
      response.writeHead(200, { 'content-type': 'text/html; charset=utf-8', 'content-security-policy': page.csp, 'cache-control': 'no-store',
        'referrer-policy': 'no-referrer', 'x-content-type-options': 'nosniff', 'cross-origin-resource-policy': 'same-origin', 'x-rokbot-feature-version': page.version });
      response.end(page.html);
      return true;
    }
    throw new HttpError(405, 'Method not allowed');
  }

  async handleAdmin({ request, response, path }) {
    const match = /^\/admin\/api\/client-features(?:\/([a-z][a-z0-9-]{0,40}))?$/.exec(path);
    if (!match) return false;
    if (!match[1] && request.method === 'GET') return sendJson(response, 200, this.overview());
    if (match[1] && request.method === 'PUT') return sendJson(response, 200, await this.save(match[1], await jsonBody(request, 64 * 1024)));
    throw new HttpError(405, 'Method not allowed');
  }
}
