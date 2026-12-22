// 「添加新设备」: a signed-in device makes a pairing code for its own account (docs/client-ux-v2.md §18).
//
// The code is the one the admin page makes (auth.createPairing: 6 characters, 5 minutes, one use),
// always for the account of the device asking; a userId sent along is refused. A device has one
// code at a time: a new one ends the one before. The code ends early when that device is revoked
// or the account is disabled (auth.mjs), and the device it pairs records which device added it,
// shown on the admin page as 「由 <设备名> 添加」.
//
// The new device is always a pairing-key device of the account (pairedWith 'pairing-key'), the
// lowest kind there is: it gets neither the admin password's model rights (isAdminPairedDevice)
// nor anything the asking device did not have. Only devices of the kinds known here may ask; a kind
// added later is refused until it is listed.
//
// Device API (bearer token, or the Web client's cookie; host/server/web-routes.mjs WEB_DEVICE_PATHS):
//   GET  /local/pairing-codes          { available: true, serverUrl, webUrl } | 403 while the admin switched it off
//   POST /local/pairing-codes          201 { id, pairingKey, expiresAt, ttlSeconds, serverUrl, webUrl }
//   GET  /local/pairing-codes/<id>     { status: 'pending' | 'used' | 'expired', expiresAt }, own codes only
// Admin API: GET/PUT /admin/api/self-pairing { enabled } (PUT: administrators only).
// The code itself is never written to a log or kept here: only its id.
import { join } from 'node:path';
import { JsonStore } from './storage.mjs';
import { check, HttpError, sendJson } from './security.mjs';

export const SELF_PAIRING_LIMIT = Object.freeze({ count: 10, windowMs: 10 * 60_000 });
export const SELF_PAIRING_OFF = '管理员已关闭「自己添加设备」，请联系管理员';

// The device kinds that may add a device of their account, and how they were paired. Each of these
// is at least a pairing-key device of the same account, which is what the new device becomes.
const PLATFORMS = new Set(['desktop', 'ios', 'android', 'web']);
const PAIRED_WITH = new Set(['password', 'user-password', 'pairing-key', 'admin-web', 'user-web']);
const ID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/;
const ISSUED_PER_DEVICE = 20;

/** Whether this authenticated device may make a code for its account. Unknown kinds may not. */
export function canAddDevices(found) {
  if (!found || typeof found !== 'object' || found.revokedAt) return false;
  if (typeof found.id !== 'string' || !found.id || typeof found.userId !== 'string' || !found.userId) return false;
  if (!PLATFORMS.has(found.platform)) return false;
  // Devices paired before the Host kept how (no pairedWith) are pairing-key devices for every check.
  return found.pairedWith === null || found.pairedWith === undefined || PAIRED_WITH.has(found.pairedWith);
}

export class SelfPairingSettings {
  constructor(directory) {
    this.store = new JsonStore(join(directory, 'self-pairing.json'), { version: 1, enabled: true });
  }
  async load() { await this.store.load(); return this; }
  current() { return { enabled: this.store.value?.enabled !== false }; }
  async save(input) {
    check(input && typeof input === 'object' && !Array.isArray(input) && typeof input.enabled === 'boolean', 400, '开关的值无效');
    await this.store.mutate(state => { state.enabled = input.enabled; });
    return this.current();
  }
}

/** Fixed number of tries in a sliding window, per key. */
function windowLimit({ count, windowMs }, now) {
  const hits = new Map();
  return {
    /** Milliseconds until the next try is allowed, 0 when it is. */
    wait(key) {
      const at = now(), list = (hits.get(key) ?? []).filter(time => at - time < windowMs);
      if (list.length) hits.set(key, list); else hits.delete(key);
      return list.length < count ? 0 : list[0] + windowMs - at;
    },
    add(key) {
      const list = hits.get(key) ?? [];
      list.push(now());
      hits.set(key, list);
    },
  };
}

export async function createSelfPairing({ auth, dataDir, limit = SELF_PAIRING_LIMIT, now = () => Date.now() }) {
  const settings = await new SelfPairingSettings(dataDir).load();
  const tries = windowLimit(limit, now);
  // id -> { deviceId, expiresAt } of codes made here, so an ended one reads 'expired' to its own device only.
  const issued = new Map();

  function remember(id, deviceId, expiresAt) {
    issued.set(id, { deviceId, expiresAt });
    const mine = [...issued].filter(([, item]) => item.deviceId === deviceId);
    for (const [old] of mine.slice(0, Math.max(0, mine.length - ISSUED_PER_DEVICE))) issued.delete(old);
    if (issued.size > 4096) for (const [old, item] of issued) if (item.expiresAt + 3600_000 < now()) issued.delete(old);
  }

  function allowed(found) {
    check(settings.current().enabled, 403, SELF_PAIRING_OFF);
    check(canAddDevices(found), 403, '这台设备不能添加新设备');
  }

  function limited(found) {
    const wait = Math.max(tries.wait(`device:${found.id}`), tries.wait(`user:${found.userId}`));
    if (wait > 0) throw new HttpError(429, `生成配对码太频繁了，请 ${Math.max(1, Math.ceil(wait / 60_000))} 分钟后再试`);
    tries.add(`device:${found.id}`);
    tries.add(`user:${found.userId}`);
  }

  async function readBody(request) {
    if (String(request.headers['content-type'] ?? '').split(';')[0].trim() !== 'application/json') {
      for await (const chunk of request) void chunk;
      return {};
    }
    let size = 0;
    const chunks = [];
    for await (const chunk of request) {
      size += chunk.length;
      check(size <= 4096, 413, '请求内容过大');
      chunks.push(chunk);
    }
    const raw = Buffer.concat(chunks).toString('utf8').trim();
    if (!raw) return {};
    let value;
    try { value = JSON.parse(raw); } catch { throw new HttpError(400, '请求内容不是有效的 JSON'); }
    check(value && typeof value === 'object' && !Array.isArray(value), 400, '请求内容无效');
    return value;
  }

  function status(found, id) {
    const at = now();
    const pending = auth.store.value.pairing.find(item => item.id === id && item.createdByDevice === found.id);
    if (pending && pending.expiresAt > at) return { status: 'pending', expiresAt: new Date(pending.expiresAt).toISOString() };
    const used = auth.store.value.devices.find(item => item.addedBy?.pairingId === id && item.addedBy?.deviceId === found.id);
    const mine = issued.get(id);
    if (used) return { status: 'used', expiresAt: mine ? new Date(mine.expiresAt).toISOString() : null };
    check(pending || mine?.deviceId === found.id, 404, '配对码不存在');
    return { status: 'expired', expiresAt: new Date(pending?.expiresAt ?? mine.expiresAt).toISOString() };
  }

  return {
    settings,
    /** `addresses()`: { serverUrl, webUrl } the new device can use; webUrl null without the Web client. */
    async handleDevice({ request, response, path, found, limiter, addresses }) {
      const method = request.method;
      response.setHeader('cache-control', 'no-store');
      if (path === '/local/pairing-codes' && method === 'GET') {
        limiter?.check(`pairing-codes:${found.id}`, 60);
        allowed(found);
        return sendJson(response, 200, { available: true, ...addresses() });
      }
      if (path === '/local/pairing-codes' && method === 'POST') {
        const body = await readBody(request);
        allowed(found);
        // Only for the account of this device: whoever names another one is refused, not redirected.
        if (body.userId !== undefined && body.userId !== null) check(body.userId === found.userId, 403, '只能给自己的账号添加设备');
        limited(found);
        const made = await auth.createPairing({ userId: found.userId, createdBy: found.userId, createdByDevice: found.id });
        const expiresAt = Date.parse(made.expiresAt);
        remember(made.id, found.id, expiresAt);
        return sendJson(response, 201, { id: made.id, pairingKey: made.pairingKey, expiresAt: made.expiresAt,
          ttlSeconds: Math.max(0, Math.round((expiresAt - now()) / 1000)), ...addresses() });
      }
      const one = /^\/local\/pairing-codes\/([^/]+)$/.exec(path);
      if (one && method === 'GET') {
        limiter?.check(`pairing-code-status:${found.id}`, 90);
        check(ID.test(one[1]), 404, '配对码不存在');
        return sendJson(response, 200, status(found, one[1]));
      }
      return false;
    },
    async handleAdmin({ request, response, path, actor, requireAdmin, body }) {
      if (path !== '/admin/api/self-pairing') return false;
      if (request.method === 'GET') return sendJson(response, 200, settings.current());
      if (request.method === 'PUT') {
        requireAdmin(actor);
        const saved = await settings.save(await body());
        // Off: the codes devices made and nobody used yet end now as well.
        if (!saved.enabled) await auth.store.mutate(state => { state.pairing = state.pairing.filter(item => !item.createdByDevice); });
        return sendJson(response, 200, saved);
      }
      throw new HttpError(405, 'Method not allowed');
    },
  };
}
