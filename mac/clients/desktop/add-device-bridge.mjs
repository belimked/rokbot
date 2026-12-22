// 「添加新设备」 in the account menu (add-device.cjs) asks the Host through here: the desktop main
// process and the Web client's bridge.js both use it through ux-bridge.mjs. The Host decides
// everything (host/server/device-self-pairing.mjs); this only keeps the answers to what the
// dialog shows. An older Host (404) or the administrator's switch off (403) means: no entry.

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/;
const KEY = /^[A-HJ-NP-Z2-9]{6}$/;
export const ADD_DEVICE_ACTIONS = Object.freeze(['add-device-available', 'add-device-create', 'add-device-status']);

/**
 * An http(s) address without credentials, path kept, no trailing slash, or a Tailcat link as the
 * connect page takes it (tailcat://connect/tc…?port=N); null for anything else.
 */
export function shownAddress(value) {
  if (typeof value !== 'string' || !value.trim() || value.length > 17000) return null;
  const input = value.trim();
  if (/^tailcat:\/\/connect\/tc[A-Za-z0-9_-]{30,16384}\?port=[1-9][0-9]{0,4}$/.test(input)) return input;
  if (input.length > 2048) return null;
  try {
    const url = new URL(input);
    if ((url.protocol !== 'https:' && url.protocol !== 'http:') || url.username || url.password) return null;
    url.hash = ''; url.search = '';
    return url.href.replace(/\/+$/, '');
  } catch { return null; }
}

/**
 * `clientAddress()`: the address this client connected with (the desktop's own server address),
 * preferred to the one the Host reports because it is known to work; null on the Web.
 */
export function createAddDeviceBridge({ request, timeout = ms => AbortSignal.timeout(ms), clientAddress = () => null }) {
  const addresses = reply => {
    let own = null;
    try { own = shownAddress(clientAddress?.()); } catch {}
    return { serverUrl: own ?? shownAddress(reply?.serverUrl), webUrl: shownAddress(reply?.webUrl) };
  };
  const off = error => error?.httpStatus === 404 || error?.httpStatus === 403;

  async function available() {
    try {
      const reply = await request('/local/pairing-codes', null, timeout(15000), 'GET');
      return reply?.available === true ? { available: true, ...addresses(reply) } : { available: false };
    } catch (error) {
      if (off(error)) return { available: false };
      throw error;
    }
  }

  async function create() {
    let reply;
    try { reply = await request('/local/pairing-codes', {}, timeout(15000), 'POST'); }
    catch (error) {
      if (off(error)) return { available: false };
      // The Host's own words for too many tries (they say how long to wait).
      if (error?.httpStatus === 429) return { available: true, failed: 'too-many', message: String(error.message ?? '').slice(0, 200) };
      return { available: true, failed: 'other' };
    }
    const ttl = Number(reply?.ttlSeconds);
    if (!UUID.test(String(reply?.id ?? '')) || !KEY.test(String(reply?.pairingKey ?? '')) || !Number.isFinite(ttl) || ttl <= 0)
      return { available: true, failed: 'other' };
    return { available: true, id: reply.id, pairingKey: reply.pairingKey, ttlSeconds: Math.min(Math.round(ttl), 3600), ...addresses(reply) };
  }

  async function status(payload) {
    const id = String(payload?.id ?? '');
    if (!UUID.test(id)) throw new Error('Invalid request');
    try {
      const reply = await request(`/local/pairing-codes/${id}`, null, timeout(15000), 'GET');
      return { status: ['pending', 'used', 'expired'].includes(reply?.status) ? reply.status : 'expired' };
    } catch (error) {
      // Gone (the Host restarted, or the switch went off): it cannot be used any more.
      if (off(error)) return { status: 'expired' };
      throw error;
    }
  }

  return {
    handles: action => ADD_DEVICE_ACTIONS.includes(action),
    handle(payload) {
      switch (payload?.action) {
        case 'add-device-available': return available();
        case 'add-device-create': return create();
        case 'add-device-status': return status(payload);
        default: return Promise.reject(new Error('Unsupported request'));
      }
    },
  };
}
