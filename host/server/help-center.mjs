// The help center: a separate service that answers "how do I use RokBot" from its knowledge base
// and takes feedback from people. The Host talks to it with one shared secret; nothing of it is
// needed for a Host to work, and a Host without the settings below has neither the system
// assistant nor the feedback entry.
//
//   ROKBOT_HELP_API_URL     the center's address for the Host (internal)
//   ROKBOT_HELP_PUBLIC_URL  the center's address people's browsers open (https)
//   ROKBOT_HELP_HOST_ID     this Host's name at the center
//   ROKBOT_HELP_SECRET      the shared secret (32 bytes, base64url)
//
// The interface below is agreed with the help center and must not change:
//   POST {API}/api/kb/search     Bearer SECRET, {query, limit 1-8, userId} -> {items:[{title,text,source,score}]}
//   GET  {API}/api/host/unread?user=<userId>   Bearer SECRET -> {unread}
//   ticket = payload.sig, payload = base64url(JSON {v:1,h,u,n,r,iat,exp=iat+600}),
//            sig = base64url(HMAC-SHA256(key = SECRET as UTF-8, data = payload))
//   window = {PUBLIC}/w/?t=<ticket>
import { createHmac } from 'node:crypto';
import { HttpError } from './security.mjs';

export const HELP_TICKET_TTL_SECONDS = 600;
export const HELP_SEARCH_TIMEOUT_MS = 15_000;
const UNREAD_TIMEOUT_MS = 8_000;
const MAX_RESPONSE_BYTES = 512 * 1024;
const MAX_TEXT = 4000;

const clean = value => (typeof value === 'string' ? value.trim() : '');

/** The four settings; `enabled` needs the internal address, the Host id and the secret. */
export function helpCenterConfig(env = process.env) {
  const apiUrl = clean(env.ROKBOT_HELP_API_URL), publicUrl = clean(env.ROKBOT_HELP_PUBLIC_URL);
  const hostId = clean(env.ROKBOT_HELP_HOST_ID), secret = clean(env.ROKBOT_HELP_SECRET);
  return { apiUrl, publicUrl, hostId, secret, enabled: Boolean(apiUrl && hostId && secret) };
}

/** HMAC-SHA256 of the payload string, keyed with the secret's UTF-8 bytes, as base64url. */
export function helpTicketSignature(secret, payload) {
  return createHmac('sha256', Buffer.from(String(secret), 'utf8')).update(String(payload), 'utf8').digest('base64url');
}

/** A ticket for one person; the field order is fixed (v, h, u, n, r, iat, exp). */
export function signHelpTicket(secret, { hostId, userId, name = '', role = 'member', iat = Math.floor(Date.now() / 1000) }) {
  const claims = { v: 1, h: hostId, u: userId, n: name, r: role === 'admin' ? 'admin' : 'member', iat, exp: iat + HELP_TICKET_TTL_SECONDS };
  const payload = Buffer.from(JSON.stringify(claims), 'utf8').toString('base64url');
  return `${payload}.${helpTicketSignature(secret, payload)}`;
}

/** The feedback window for this person, or null when the center or its public address is not set. */
export function helpWindowUrl(config, user, now = Date.now()) {
  if (!config?.enabled || !config.publicUrl) return null;
  const ticket = signHelpTicket(config.secret, {
    hostId: config.hostId,
    userId: user.userId,
    name: String(user.name ?? '').slice(0, 64),
    role: user.role,
    iat: Math.floor(now / 1000),
  });
  const url = new URL('w/', config.publicUrl.endsWith('/') ? config.publicUrl : `${config.publicUrl}/`);
  url.searchParams.set('t', ticket);
  return url.href;
}

async function boundedJson(response) {
  const reader = response.body?.getReader?.();
  if (!reader) return JSON.parse(await response.text());
  const chunks = []; let size = 0;
  for (;;) {
    const { done, value } = await reader.read();
    if (done) break;
    size += value.length;
    if (size > MAX_RESPONSE_BYTES) { await reader.cancel().catch(() => {}); throw new Error('response too large'); }
    chunks.push(value);
  }
  return JSON.parse(Buffer.concat(chunks).toString('utf8'));
}

function centerUrl(config, path) {
  return new URL(path.replace(/^\//, ''), config.apiUrl.endsWith('/') ? config.apiUrl : `${config.apiUrl}/`);
}

/**
 * Search the knowledge base for one person. Throws HttpError 502 when the center cannot answer
 * (unreachable, timeout, a bad secret, a malformed reply); the caller words that for people.
 */
export async function searchHelpCenter(config, { query, limit = 5, userId }, { fetchImpl = fetch, signal } = {}) {
  if (!config?.enabled) throw new HttpError(404, '帮助中心未配置');
  const text = clean(query).slice(0, 500);
  if (!text) throw new HttpError(400, '请写下要查的问题');
  const count = Number.isInteger(limit) ? Math.min(8, Math.max(1, limit)) : 5;
  let response;
  try {
    response = await fetchImpl(centerUrl(config, '/api/kb/search'), {
      method: 'POST', redirect: 'error',
      headers: { authorization: `Bearer ${config.secret}`, 'content-type': 'application/json' },
      body: JSON.stringify({ query: text, limit: count, ...(userId ? { userId: String(userId).slice(0, 128) } : {}) }),
      signal: AbortSignal.any([AbortSignal.timeout(HELP_SEARCH_TIMEOUT_MS), ...(signal ? [signal] : [])]),
    });
  } catch (error) {
    throw new HttpError(502, `帮助中心连不上：${error?.name === 'TimeoutError' ? '超时' : '网络错误'}`);
  }
  if (response.status === 401) { await response.body?.cancel?.(); throw new HttpError(502, '帮助中心拒绝了本机的密钥'); }
  if (!response.ok) { await response.body?.cancel?.(); throw new HttpError(502, `帮助中心出错（${response.status}）`); }
  let body;
  try { body = await boundedJson(response); } catch { throw new HttpError(502, '帮助中心的回答无法读取'); }
  if (!body || !Array.isArray(body.items)) throw new HttpError(502, '帮助中心的回答无法读取');
  return body.items.slice(0, count).filter(item => item && typeof item === 'object').map(item => ({
    title: clean(item.title).slice(0, 300),
    text: clean(item.text).slice(0, MAX_TEXT),
    source: clean(item.source).slice(0, 500),
    ...(typeof item.score === 'number' && Number.isFinite(item.score) ? { score: item.score } : {}),
  })).filter(item => item.title || item.text);
}

/** Unread replies to this person's feedback; 0 when the center cannot answer. */
export async function helpCenterUnread(config, userId, { fetchImpl = fetch } = {}) {
  if (!config?.enabled) throw new HttpError(404, '帮助中心未配置');
  try {
    const url = centerUrl(config, '/api/host/unread');
    url.searchParams.set('user', String(userId).slice(0, 128));
    const response = await fetchImpl(url, { method: 'GET', redirect: 'error',
      headers: { authorization: `Bearer ${config.secret}` }, signal: AbortSignal.timeout(UNREAD_TIMEOUT_MS) });
    if (!response.ok) { await response.body?.cancel?.(); return 0; }
    const body = await boundedJson(response);
    const unread = Number(body?.unread);
    return Number.isInteger(unread) && unread > 0 ? Math.min(unread, 9999) : 0;
  } catch {
    return 0;
  }
}
