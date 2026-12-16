// How many Bots may work at the same time on this Host; further work waits in line. Set in Host
// Admin > Tasks & interaction (host/server/run-limit.mjs writes run-limit.json).
//
// The official scheduler runs one task per Bot at a time; this adds the limit across Bots, around
// each of those tasks. Not counted: a group room itself (its members are, and the room waits for
// them), a voice call (a person is on the line), and a Bot that stopped to wait for the user, whose
// place goes to the next one. Helpers a Bot starts inside its own turn belong to that turn.
import { readFileSync } from 'node:fs';
import { join } from 'node:path';

export const DEFAULT_RUN_LIMIT = 5;
export const MAX_RUN_LIMIT = 100;
const FREE_SOURCES = new Set(['group', 'voice-call']);
const RANK = { user: 0, agent: 1, background: 2 };
const RECHECK_MS = 2000;

/** { enabled, limit } from anything stored; the default applies until an administrator chooses. */
export function normalizeRunLimit(raw) {
  const limit = Number(raw?.limit);
  return { enabled: raw?.enabled !== false, limit: Number.isInteger(limit) && limit >= 1 && limit <= MAX_RUN_LIMIT ? limit : DEFAULT_RUN_LIMIT };
}

export function createRunLimiter({ read = () => null, agentOf = () => null, pendingOf = () => null, isGone = () => false, onChange = () => {}, onWaiting = () => {}, log = () => {}, now = Date.now, recheckMs = RECHECK_MS } = {}) {
  let settings = normalizeRunLimit(read()), waiting = [], timer, disposed = false, seq = 0;
  const running = new Map(); // holder -> { agentId, since }

  const isFree = (agentId, source) => FREE_SOURCES.has(source) || agentOf(agentId)?.isGroup === true;
  // A card from before this run is an old one: the Bot is working, not waiting on it.
  const paused = item => Number(pendingOf(item.agentId)?.since) >= item.since;
  const active = () => [...running.values()].filter(item => !paused(item)).length;
  const still = ids => { for (const id of new Set(ids)) { try { onWaiting(id); } catch {} } };
  const ordered = () => [...waiting].sort((a, b) => a.rank - b.rank || a.seq - b.seq);
  const tell = ids => { for (const id of new Set(ids)) { try { onChange(id); } catch {} } };

  function pump() {
    const before = waiting.map(item => item.agentId);
    still(before);
    for (const item of ordered()) if (isGone(item.agentId)) drop(item);
    for (const item of ordered()) {
      if (settings.enabled && active() >= settings.limit) break;
      waiting = waiting.filter(other => other !== item);
      item.start();
    }
    if (before.length !== waiting.length) tell(before);
    // A Bot that begins to wait for the user sends no signal here.
    if (waiting.length && !timer && !disposed) { timer = setInterval(pump, recheckMs); timer.unref?.(); }
    if (!waiting.length && timer) { clearInterval(timer); timer = undefined; }
  }
  function drop(item) { waiting = waiting.filter(other => other !== item); item.cancel(); }

  async function run(agentId, task, options = {}) {
    if (disposed || isFree(agentId, options.source)) return await task();
    const holder = Symbol(agentId);
    if (!settings.enabled || (!waiting.length && active() < settings.limit)) running.set(holder, { agentId, since: now() });
    else {
      const started = await new Promise(resolve => {
        waiting.push({ agentId, rank: RANK[options.lane] ?? 2, seq: seq += 1, since: now(), source: options.source,
          start: () => { running.set(holder, { agentId, since: now() }); resolve(true); }, cancel: () => resolve(false) });
        log(`[run-limit] ${agentId} waits (${options.source ?? options.lane ?? 'work'}); ${active()} of ${settings.limit} running, ${waiting.length} in line`);
        tell(waiting.map(item => item.agentId));
        pump();
      });
      if (!started) return await options.onCancelled?.();
    }
    try { return await task(); }
    finally { running.delete(holder); pump(); }
  }

  return {
    run,
    /** The user wrote to a Bot whose background work is still in line: that work must not hold them up. */
    hurry(agentId) { for (const item of waiting) if (item.agentId === agentId) item.rank = 0; pump(); },
    /** Stop: what has not begun never will. True when something was in line. */
    cancel(agentId) {
      const own = waiting.filter(item => item.agentId === agentId);
      for (const item of own) drop(item);
      if (own.length) { tell([agentId, ...waiting.map(item => item.agentId)]); pump(); }
      return own.length > 0;
    },
    /** Place in line, 1 being next, or null. */
    queued(agentId) {
      const line = ordered(), index = line.findIndex(item => item.agentId === agentId);
      return index < 0 ? null : { position: index + 1, total: line.length, limit: settings.limit, sinceMs: line[index].since };
    },
    status: () => ({ ...settings, running: active(), paused: running.size - active(),
      queue: ordered().map(item => ({ agentId: item.agentId, name: agentOf(item.agentId)?.name ?? item.agentId, sinceMs: item.since })) }),
    reload() { settings = normalizeRunLimit(read()); pump(); },
    dispose() { disposed = true; clearInterval(timer); timer = undefined; for (const item of [...waiting]) drop(item); },
  };
}

/** Put the limiter around every run of this transcript manager. */
export function installRunLimit(tm, { dataDir, log } = {}) {
  const lifecycle = tm?.runLifecycle;
  if (!lifecycle || typeof lifecycle.enqueueExclusiveRun !== 'function' || tm.rokbotRunLimit) return tm?.rokbotRunLimit ?? null;
  const agentOf = id => (tm.roster?.listAgentsSync?.() ?? tm.listAgentsSync?.() ?? []).find(agent => agent?.id === id) ?? null;
  const limiter = createRunLimiter({
    read: () => { try { return JSON.parse(readFileSync(join(dataDir, 'run-limit.json'), 'utf8')); } catch { return null; } },
    agentOf,
    // Set by host.mjs: open cards are read from the transcript, the plain roster has none.
    pendingOf: id => { const agent = agentOf(id); return agent && (tm.rokbotPendingOf?.(agent) ?? null); },
    isGone: id => tm.disposed === true || tm.sessions?.isAgentGone?.(id) === true,
    onChange: id => tm.rokbotTaskProgress?.invalidateAndEmit?.(id),
    // The official scheduler takes a run that holds back the user's next message for over two
    // minutes as stuck and starts that message beside it. Time in line is not run time.
    onWaiting: id => {
      const scheduler = lifecycle.runScheduler, run = scheduler?.queues?.get?.(id)?.active, at = scheduler?.clock?.monotonicNow?.();
      if (run && at !== undefined) run.startedAt = at;
    },
    log,
  });
  const enqueue = lifecycle.enqueueExclusiveRun.bind(lifecycle);
  lifecycle.enqueueExclusiveRun = (agentId, task, options = {}) => {
    if (options.lane === 'user') limiter.hurry(agentId);
    return enqueue(agentId, () => limiter.run(agentId, task, options), options);
  };
  if (typeof tm.interruptAgentRun === 'function') {
    const interrupt = tm.interruptAgentRun.bind(tm);
    tm.interruptAgentRun = target => {
      const id = typeof target === 'string' ? target : target?.id ?? target?.agentId, queued = Boolean(id) && limiter.cancel(id), result = interrupt(target);
      if (!queued) return result;
      const mark = value => (value && typeof value === 'object' ? { ...value, hadActiveRun: true } : true);
      return typeof result?.then === 'function' ? result.then(mark) : mark(result);
    };
  }
  tm.rokbotRunLimit = limiter;
  return limiter;
}
