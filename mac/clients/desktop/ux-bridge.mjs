// What the "apprentice" interface (apprentice-ux.cjs) asks of the Host, on the side that holds the
// credential: the main process of the desktop apps and bridge.js of the Web client. One entry,
// `handle({ action, ... })`, so the renderer has a single channel (rokbot-local:ux).
//
// A Host that does not know a route yet (404) answers as if the thing were absent: built-in
// switches, no experts, nothing said about room. The interface must not break on an older Host.

import { createAddDeviceBridge } from './add-device-bridge.mjs';

/** The names an apprentice is created with; the Host's first turn knows them (local-onboarding.mjs). */
export const APPRENTICE_NAMES = ['新学徒', 'New apprentice'];

// The same limits as the office's add dialog (office-create.js).
export const HIRE_LIMITS = Object.freeze({ name: 60, title: 120, duties: 2000 });
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;
const EXPERT_ID = /^[0-9a-f]{16}$/;
// The avatar looks of the official client, in its order (office-create.js uses the same lists).
const SHAPES = ['blob', 'squircle', 'hex', 'star', 'cloud', 'teardrop'];
const COLORS = ['blue', 'cyan', 'green', 'lemon', 'yellow', 'orange', 'red', 'magenta', 'violet'];

const ZONE = /^[A-Za-z][A-Za-z0-9_+\-]*(\/[A-Za-z0-9_+\-]+){0,2}$/;
const amount = value => Number.isFinite(value) && value >= 0 ? Math.round(value * 1e6) / 1e6 : null;
const firstOfMonth = date => `${date.slice(0, 8)}01`;
const dayBefore = date => new Date(Date.parse(`${date}T00:00:00Z`) - 86_400_000).toISOString().slice(0, 10);

/**
 * The money-only answer the interface shows (GET /local/usage/cost of the Host), with nothing else
 * passed on: amounts, the currency, whether there are prices, and member names with their amount.
 */
export function costView(reply) {
  const priced = reply?.priced === true;
  const period = value => ({ cost: priced ? amount(value?.cost) : null });
  return {
    priced,
    currency: typeof reply?.currency === 'string' && /^[A-Z]{3}$/.test(reply.currency) ? reply.currency : null,
    partial: reply?.partial === true,
    today: period(reply?.today), last7: period(reply?.last7), last30: period(reply?.last30),
    month: period(reply?.month), lastMonth: period(reply?.lastMonth),
    members: priced && Array.isArray(reply?.members) ? reply.members.slice(0, 20)
      .filter(item => typeof item?.id === 'string' && amount(item?.cost) !== null)
      .map(item => ({ id: item.id, name: typeof item.name === 'string' ? item.name.slice(0, 120) : '', cost: amount(item.cost) })) : [],
  };
}

const listOf = reply => Array.isArray(reply) ? reply : (Array.isArray(reply?.agents) ? reply.agents : []);
const createdAt = agent => Number(agent?.createdAt) || Date.parse(agent?.createdAt) || 0;

function hash(text) {
  let value = 2166136261;
  for (const char of String(text)) value = Math.imul(value ^ char.codePointAt(0), 16777619) >>> 0;
  return value;
}

/** A look the list has least of, so a new apprentice is told apart from the others at a glance. */
export function newLook(agents, seed) {
  const singles = listOf(agents).filter(agent => agent?.isGroup !== true);
  const least = (list, field) => {
    const count = id => singles.filter(agent => agent?.[field] === id).length;
    const low = Math.min(...list.map(count)), free = list.filter(id => count(id) === low);
    return free[hash(`${seed}:${field}`) % free.length];
  };
  return { avatarShape: least(SHAPES, 'avatarShape'), avatarColor: least(COLORS, 'avatarColor') };
}

/** What the interface needs of a member of the list; nothing of its chat or settings. */
export function listedAgent(agent) {
  return {
    id: String(agent?.id ?? ''),
    name: String(agent?.name ?? ''),
    title: String(agent?.title ?? ''),
    isGroup: agent?.isGroup === true,
    isRunning: agent?.isRunning === true,
    hasDuties: typeof agent?.description === 'string' && agent.description.trim() !== '',
    createdAt: createdAt(agent),
  };
}

/**
 * What createAgent gets from the hire form: the position is required; without a name the apprentice
 * is called by its position. A request without a position (an older interface) keeps the placeholder
 * name, and the Host then welcomes it and asks for the position (local-onboarding.mjs).
 */
export function hireProfile(payload) {
  const clean = (value, max) => String(value ?? '').replace(/\r/g, '').trim().slice(0, max);
  const title = clean(payload?.title, HIRE_LIMITS.title).replace(/\s+/g, ' ');
  if (!title) {
    const name = String(payload?.name ?? '');
    if (!APPRENTICE_NAMES.includes(name)) throw new Error('Invalid name');
    return { name, description: '' };
  }
  const name = clean(payload?.name, HIRE_LIMITS.name).replace(/\s+/g, ' ') || title.slice(0, HIRE_LIMITS.name);
  return { name, title, description: clean(payload?.duties, HIRE_LIMITS.duties) };
}

/** { agentId: { state, startedAt } } of GET /local/apprentice-learning, kept to what the interface reads. */
export function learningItems(reply) {
  const items = {};
  for (const [id, item] of Object.entries(reply?.items && typeof reply.items === 'object' ? reply.items : {}).slice(0, 500)) {
    if (/^[A-Za-z0-9_-]{1,128}$/.test(id) && ['learning', 'done'].includes(item?.state)) items[id] = { state: item.state, startedAt: Number(item.startedAt) || 0 };
  }
  return items;
}

/** The help center's feedback window address the Host signed, or null for anything that is not one. */
export function feedbackUrl(value) {
  if (typeof value !== 'string' || value.length > 4096) return null;
  try {
    const url = new URL(value);
    return (url.protocol === 'https:' || url.protocol === 'http:') && !url.username && !url.password ? url.href : null;
  } catch { return null; }
}

/**
 * `version`: the version of this app, shown next to "Sign out". `localExec`: the handlers of
 * local-exec.mjs on the desktop (null on the Web, which has no software of this computer to use).
 * `openFeedback(address)`: opens the help center's feedback window. It is called at once, while
 * the click still counts (the Web opens its window then), with a promise of the address, which is
 * null when the Host has no help center. `clientAddress()`: the server address this client connected
 * with, shown by 「添加新设备」 (add-device-bridge.mjs); the Web passes none.
 */
export function createUxBridge({ request, command, openAgent = () => {}, version = () => '', localExec = () => null, openFeedback = null,
  clientAddress = () => null, timeout = ms => AbortSignal.timeout(ms) }) {
  const hiring = new Map();
  const addDevice = createAddDeviceBridge({ request, timeout, clientAddress });
  const absent = async (work, fallback) => {
    try { return await work(); } catch (error) { if (error?.httpStatus === 404) return fallback; throw error; }
  };

  async function hire(payload) {
    const requestId = String(payload?.requestId ?? '');
    if (!UUID.test(requestId)) throw new Error('Invalid request');
    const profile = hireProfile(payload);
    // A second click while the first is on its way gets the same apprentice.
    if (!hiring.has(requestId)) {
      const work = (async () => {
        const agents = await command('listAgents', {}, timeout(15000)).catch(() => []);
        const reply = await command('createAgent', { clientNonce: requestId, ...profile, ...newLook(agents, requestId),
          isKickstartRequested: true }, timeout(30000));
        const agentId = reply?.agent?.id;
        if (typeof agentId !== 'string' || !agentId) throw new Error('No apprentice was created');
        return { agentId };
      })();
      hiring.set(requestId, work);
      work.catch(() => {}).finally(() => setTimeout(() => hiring.delete(requestId), 60_000).unref?.());
    }
    const result = await hiring.get(requestId);
    openAgent(result.agentId);
    return result;
  }

  // A Host before GET /local/usage/cost: the same amounts from the usage report it has had longer.
  async function costFromReport(zone) {
    const report = query => request(`/local/usage/report?timeZone=${encodeURIComponent(zone)}&limit=1&${query}`, null, timeout(20000), 'GET');
    const today = await report('range=today');
    const date = typeof today?.today === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(today.today) ? today.today : null;
    if (!date) throw new Error('No usage');
    const month = firstOfMonth(date), lastEnd = dayBefore(month);
    const [last7, last30, thisMonth, lastMonth] = await Promise.all([report('range=7d'), report('range=30d'),
      report(`range=custom&from=${month}&to=${date}`), report(`range=custom&from=${firstOfMonth(lastEnd)}&to=${lastEnd}`)]);
    const partial = [today, last7, last30, thisMonth, lastMonth].some(item => Number(item?.totals?.costRecorded) < Number(item?.totals?.requests));
    return { priced: today?.priced === true, currency: today?.currency ?? null, partial,
      today: today?.totals, last7: last7?.totals, last30: last30?.totals, month: thisMonth?.totals, lastMonth: lastMonth?.totals,
      members: (Array.isArray(thisMonth?.dimensions?.agent) ? thisMonth.dimensions.agent : [])
        .filter(row => row?.key && row.key !== '(none)' && row.cost > 0).sort((a, b) => b.cost - a.cost)
        .map(row => ({ id: row.key, name: row.label && row.label !== row.key ? row.label : '', cost: row.cost })) };
  }

  async function cost(payload) {
    const zone = typeof payload?.timeZone === 'string' && ZONE.test(payload.timeZone) ? payload.timeZone : 'UTC';
    const reply = await absent(() => request(`/local/usage/cost?timeZone=${encodeURIComponent(zone)}`, null, timeout(20000), 'GET'), undefined);
    return costView(reply === undefined ? await costFromReport(zone) : reply);
  }

  async function useExpert(payload) {
    const id = String(payload?.id ?? ''), requestId = String(payload?.requestId ?? '');
    if (!EXPERT_ID.test(id) || !UUID.test(requestId)) throw new Error('Invalid request');
    const reply = await request(`/local/experts/${id}/use`, { requestId }, timeout(120_000), 'POST');
    if (typeof reply?.agentId !== 'string' || !reply.agentId) throw new Error('No expert was added');
    openAgent(reply.agentId);
    return { agentId: reply.agentId, name: String(reply.name ?? '') };
  }

  function feedback() {
    if (typeof openFeedback !== 'function') return Promise.reject(new Error('Unsupported request'));
    const address = absent(async () => {
      const url = feedbackUrl((await request('/local/help/ticket', null, timeout(15000), 'GET'))?.url);
      if (!url) throw new Error('No feedback address');
      return url;
    }, null);
    return Promise.resolve(openFeedback(address)).then(async () => ({ available: (await address) !== null }));
  }

  async function answer(payload) {
    switch (payload?.action) {
      case 'interface':
        return absent(async () => (await request('/local/features', null, timeout(15000), 'GET'))?.interface ?? null, null);
      case 'state': {
        const [agents, overview] = await Promise.all([
          command('listAgents', {}, timeout(15000)),
          absent(() => request('/local/tasks/overview', null, timeout(15000), 'GET'), null).catch(() => null),
        ]);
        return { agents: listOf(agents).map(listedAgent).filter(agent => agent.id),
          items: Array.isArray(overview?.items) ? overview.items : [] };
      }
      case 'room': {
        const reply = await absent(() => request('/local/run-limit', null, timeout(15000), 'GET'), null);
        return { room: ['free', 'queue'].includes(reply?.room) ? reply.room : 'unknown' };
      }
      case 'experts': {
        const reply = await absent(() => request('/local/experts', null, timeout(15000), 'GET'), null);
        return { items: Array.isArray(reply?.items) ? reply.items : [] };
      }
      case 'use-expert': return useExpert(payload);
      case 'hire': return hire(payload);
      // Which Bots are learning their job; available: false on a Host before the learning period.
      case 'learning': {
        const reply = await absent(() => request('/local/apprentice-learning', null, timeout(15000), 'GET'), null);
        return { available: reply !== null, items: learningItems(reply) };
      }
      // Who is signed in, for which settings page to show; display only, the Host checks every request.
      case 'account': {
        const status = await request('/local/status', null, timeout(15000), 'GET');
        return { admin: status?.role === 'admin' || status?.isAdmin === true };
      }
      case 'about': return { version: String(version() ?? '').slice(0, 40) };
      case 'cost': return cost(payload);
      // Replies from support not yet read; available: false when the Host has no help center.
      case 'feedback-unread': {
        const reply = await absent(() => request('/local/help/unread', null, timeout(15000), 'GET'), null);
        const unread = Number(reply?.unread);
        return { available: reply !== null && typeof openFeedback === 'function', unread: Number.isInteger(unread) && unread > 0 ? Math.min(unread, 9999) : 0 };
      }
      // "Allow using the software installed on this computer": the local-exec permission, on unless 'never'.
      case 'local-get': {
        const handlers = localExec();
        if (typeof handlers?.getLocalToolPermission !== 'function') return { supported: false };
        return { supported: true, allowed: (await handlers.getLocalToolPermission()) !== 'never' };
      }
      case 'local-set': {
        const handlers = localExec();
        if (typeof handlers?.setLocalToolPermission !== 'function' || typeof payload?.allowed !== 'boolean') throw new Error('Invalid choice');
        const current = await handlers.getLocalToolPermission();
        // On: ask each time unless it was already "always"; off: never.
        const next = !payload.allowed ? 'never' : current === 'always' ? 'always' : 'ask';
        const saved = next === current ? current : await handlers.setLocalToolPermission({ permission: next });
        return { supported: true, allowed: saved !== 'never' };
      }
      default: throw new Error('Unsupported request');
    }
  }

  return {
    handle(payload) {
      // Not async before this point: "feedback" must reach openFeedback within the click.
      if (payload?.action === 'feedback') return feedback();
      if (addDevice.handles(payload?.action)) return addDevice.handle(payload);
      return answer(payload);
    },
  };
}
