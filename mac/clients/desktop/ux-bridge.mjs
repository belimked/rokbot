// What the "apprentice" interface (apprentice-ux.cjs) asks of the Host, on the side that holds the
// credential: the main process of the desktop apps and bridge.js of the Web client. One entry,
// `handle({ action, ... })`, so the renderer has a single channel (rokbot-local:ux).
//
// A Host that does not know a route yet (404) answers as if the thing were absent: built-in
// switches, no experts, nothing said about room. The interface must not break on an older Host.

/** The names an apprentice is created with; the Host's first turn knows them (local-onboarding.mjs). */
export const APPRENTICE_NAMES = ['新学徒', 'New apprentice'];

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;
const EXPERT_ID = /^[0-9a-f]{16}$/;
// The avatar looks of the official client, in its order (office-create.js uses the same lists).
const SHAPES = ['blob', 'squircle', 'hex', 'star', 'cloud', 'teardrop'];
const COLORS = ['blue', 'cyan', 'green', 'lemon', 'yellow', 'orange', 'red', 'magenta', 'violet'];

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

export function createUxBridge({ request, command, openAgent = () => {}, notifications = () => null, timeout = ms => AbortSignal.timeout(ms) }) {
  const hiring = new Map();
  const absent = async (work, fallback) => {
    try { return await work(); } catch (error) { if (error?.httpStatus === 404) return fallback; throw error; }
  };

  async function hire(payload) {
    const requestId = String(payload?.requestId ?? ''), name = String(payload?.name ?? '');
    if (!UUID.test(requestId)) throw new Error('Invalid request');
    if (!APPRENTICE_NAMES.includes(name)) throw new Error('Invalid name');
    // A second click while the first is on its way gets the same apprentice.
    if (!hiring.has(requestId)) {
      const work = (async () => {
        const agents = await command('listAgents', {}, timeout(15000)).catch(() => []);
        const reply = await command('createAgent', { clientNonce: requestId, name, description: '', ...newLook(agents, requestId),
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

  async function useExpert(payload) {
    const id = String(payload?.id ?? ''), requestId = String(payload?.requestId ?? '');
    if (!EXPERT_ID.test(id) || !UUID.test(requestId)) throw new Error('Invalid request');
    const reply = await request(`/local/experts/${id}/use`, { requestId }, timeout(120_000), 'POST');
    if (typeof reply?.agentId !== 'string' || !reply.agentId) throw new Error('No expert was added');
    openAgent(reply.agentId);
    return { agentId: reply.agentId, name: String(reply.name ?? '') };
  }

  return {
    async handle(payload) {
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
        case 'notify-get': {
          const current = notifications()?.getPreferences?.();
          return current ? { supported: true, desktop: current.desktop !== false } : { supported: false };
        }
        case 'notify-set': {
          const target = notifications();
          if (!target?.setPreferences || typeof payload?.desktop !== 'boolean') throw new Error('Invalid notification choice');
          const saved = await target.setPreferences({ ...target.getPreferences(), desktop: payload.desktop });
          return { supported: true, desktop: saved.desktop !== false };
        }
        default: throw new Error('Unsupported request');
      }
    },
  };
}
