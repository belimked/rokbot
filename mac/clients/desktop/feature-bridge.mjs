// Features the Host offers to this client (host/server/client-features.mjs), main-process side:
// - list / choose go to the Host's /local/features API;
// - part / looks / look / dress / undress serve the closet of the office (what a Bot wears there);
// - `sand-canvas://feature/<id>` (a scheme the renderer's CSP already admits in frames) is answered
//   with the Host's /local/features/<id>/frame, fetched with this device's credential.
// The drawing code in that frame comes from the Host, so this client sets the frame's policy itself
// rather than trusting the one it was sent: scripts run in an opaque origin without network,
// storage or this client's interfaces, and the credential never reaches the renderer.
import { CANVAS_SCHEME } from './canvas-bridge.mjs';

export const FEATURE_FRAME_HOST = 'feature';
const ID = /^[a-z][a-z0-9-]{0,40}$/;
const FRAME_LIMIT = 4 * 1024 * 1024;
const AGENT = /^[A-Za-z0-9_-]{1,100}$/, PART = /^[a-z][a-z0-9_]{0,59}$/, PART_LIMIT = 1024 * 1024, LOOK_LIMIT = 1536 * 1024;

/** The feature id of a frame URL, or null for any other sand-canvas:// address. */
export function parseFeatureFrameUrl(value) {
  let url;
  try { url = new URL(value); } catch { return null; }
  if (url.protocol !== `${CANVAS_SCHEME}:` || url.hostname !== FEATURE_FRAME_HOST) return null;
  const id = /^\/([^/]+)$/.exec(url.pathname)?.[1];
  return id && ID.test(id) ? id : null;
}

/** This client's policy for a feature frame; only the nonce of the page's own script is the Host's. */
export function featureCsp(hostCsp) {
  const nonce = /'nonce-([A-Za-z0-9+/_-]{16,}={0,2})'/.exec(String(hostCsp ?? ''))?.[1];
  return nonce ? ['sandbox allow-scripts', "default-src 'none'", `script-src 'nonce-${nonce}'`, "style-src 'unsafe-inline'", 'img-src data: blob:',
    "connect-src 'none'", "form-action 'none'", "base-uri 'none'", "frame-src 'none'", "worker-src 'none'", "object-src 'none'", "webrtc 'block'"].join('; ') : null;
}

const refused = status => new Response(null, { status, headers: { 'content-security-policy': "sandbox; default-src 'none'", 'cache-control': 'no-store' } });

export function createFeatureBridge({ getConfig, request, fetchImpl = (...args) => fetch(...args) }) {
  return {
    async frame(url) {
      const id = parseFeatureFrameUrl(url), config = getConfig();
      if (!id || !config?.server || !config?.token) return refused(404);
      try {
        const response = await fetchImpl(`${config.server}/local/features/${id}/frame`, {
          headers: { Authorization: `Bearer ${config.token}` }, redirect: 'error', signal: AbortSignal.timeout(15000),
        });
        const csp = featureCsp(response.headers.get('content-security-policy'));
        if (!response.ok || !csp || Number(response.headers.get('content-length')) > FRAME_LIMIT) { void response.body?.cancel().catch(() => {}); return refused(404); }
        const body = await response.arrayBuffer();
        if (body.byteLength > FRAME_LIMIT) return refused(404);
        return new Response(body, { status: 200, headers: { 'content-type': 'text/html; charset=utf-8', 'content-security-policy': csp,
          'cache-control': 'no-store', 'referrer-policy': 'no-referrer', 'x-content-type-options': 'nosniff' } });
      } catch { return refused(502); }
    },
    /** `{ features }`, or `{ unsupported: true }` from a Host that predates this. */
    async handle({ action, id, enabled, consent, name, agentId, value } = {}) {
      if (action === 'list') {
        try { return await request('/local/features', null, AbortSignal.timeout(15000), 'GET'); }
        catch (error) { if (error?.httpStatus === 404) return { unsupported: true }; throw error; }
      }
      if (action === 'choose') {
        if (!ID.test(String(id)) || typeof enabled !== 'boolean') throw new Error('Invalid feature choice');
        return await request(`/local/features/${id}`, { enabled, consent }, AbortSignal.timeout(15000), 'PUT');
      }
      if (action === 'part') {
        const config = getConfig();
        if (!PART.test(String(name)) || !config?.server || !config?.token) throw new Error('Invalid part');
        const response = await fetchImpl(`${config.server}/local/features/office/parts/${name}`, { headers: { Authorization: `Bearer ${config.token}` }, redirect: 'error', signal: AbortSignal.timeout(30000) });
        if (!response.ok || Number(response.headers.get('content-length')) > PART_LIMIT) { void response.body?.cancel().catch(() => {}); throw new Error(`Part ${response.status}`); }
        const bytes = new Uint8Array(await response.arrayBuffer());
        if (bytes.length > PART_LIMIT) throw new Error('Part too large');
        return bytes;
      }
      if (action === 'looks') return await request('/local/features/office/looks', null, AbortSignal.timeout(15000), 'GET');
      if (['look', 'dress', 'undress'].includes(action)) {
        if (!AGENT.test(String(agentId))) throw new Error('Invalid Bot');
        const path = `/local/features/office/looks/${agentId}`;
        if (action === 'look') return await request(path, null, AbortSignal.timeout(20000), 'GET');
        if (action === 'undress') return await request(path, null, AbortSignal.timeout(15000), 'DELETE');
        if (!value || typeof value !== 'object' || JSON.stringify(value).length > LOOK_LIMIT) throw new Error('Invalid look');
        return await request(path, value, AbortSignal.timeout(60000), 'PUT');
      }
      throw new Error('Unknown feature action');
    },
  };
}
