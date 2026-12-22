import { join } from 'node:path';
import { readTrackedTasksFile, mutateTrackedTaskFile } from './local-state-tools.mjs';

const ACTIVITY_RING_LIMIT = 24;
const SUMMARY_CACHE_MS = 1500;
export const STALE_IN_PROGRESS_MS = 6 * 60 * 60 * 1000;
export const STALE_OPEN_MS = 24 * 60 * 60 * 1000;

function taskStampMs(task) {
  return Number(task?.updatedAtMs || task?.createdAtMs || 0);
}

/**
 * Selects only current active tasks for display and summaries:
 * - excludes historical `done` and `canceled` items
 * - excludes open items untouched for > 24h
 * - excludes idle `in_progress` items stopped moving for > 6h when no worker/turn is active
 * - sorts newest-updated first
 */
export function selectCurrentTasks(tasks = [], {
  nowMs = Date.now(),
  isRunning = false,
  workers = [],
} = {}) {
  const list = Array.isArray(tasks) ? tasks : [];
  const hasRunningWorker = Array.isArray(workers) && workers.some((w) => w && w.status === 'running');
  const activeRun = Boolean(isRunning || hasRunningWorker);
  const current = [];
  for (let i = 0; i < list.length; i += 1) {
    const t = list[i];
    if (!t || t.status === 'done' || t.status === 'canceled') continue;
    const stamp = taskStampMs(t);
    if (stamp > 0 && nowMs > 0) {
      const age = nowMs - stamp;
      if (age > STALE_OPEN_MS) continue;
      if (t.status === 'in_progress' && !activeRun && age > STALE_IN_PROGRESS_MS) continue;
    }
    current.push({ t, i, stamp });
  }
  current.sort((a, b) => {
    if (b.stamp !== a.stamp) return b.stamp - a.stamp;
    return b.i - a.i;
  });
  return current.map((entry) => entry.t);
}

// Too long, cut off or declined: the person rewords or splits the work, the Bot is not out of order.
const USER_FIXABLE_FAILURES = new Set(['context', 'length', 'filtered']);
// A Bot nobody has tried again is not shown as out of order for ever.
const FAILURE_SHOWN_MS = 24 * 60 * 60_000;

function clip(text, max = 140) {
  const value = String(text ?? '').replace(/\s+/g, ' ').trim();
  return value.length > max ? `${value.slice(0, max - 1)}…` : value;
}

// What the runner reports for a tool it has no words for: "[pending] mcpToolCall". It tells people nothing.
const BARE_TOOL_STEP_RE = /^(?:\[[\w-]+\]\s*)?\w*ToolCall$/;
const isBareToolStep = (line) => BARE_TOOL_STEP_RE.test(String(line ?? '').trim());

const STOP_PROMPT_RE = /(?:别跑了|都别跑了|停止(?:任务|运行|执行)?|取消(?:全部|当前)?任务|不用跑了|停掉(?:任务|进程)?|我自己(?:去)?解决|stop\s+(?:it|now|all|running|tasks?)|cancel\s+(?:all|current\s+)?tasks?)/i;
const STOP_PREFIX_RE = /^(?:别跑|都别跑|停止|取消|不用跑|停掉|stop\b|cancel\b)/i;

export function isStopTaskPrompt(text) {
  if (typeof text !== 'string') return false;
  const cleaned = text.replace(/\s+/g, ' ').trim();
  if (!cleaned) return false;
  if (cleaned.length > 120 && !STOP_PREFIX_RE.test(cleaned)) return false;
  return STOP_PROMPT_RE.test(cleaned);
}

function defaultAgentDirResolver(library, tm, agentId) {
  const fromStore = tm?.sessions?.store?.getAgentDir?.(agentId)
    ?? tm?.sessionStore?.getAgentDir?.(agentId);
  if (typeof fromStore === 'string' && fromStore) return fromStore;
  const root = library?.getSandAgentsRootDir?.();
  return root ? join(root, agentId) : '';
}

/**
 * Computes a compact, single-line summary for session lists and collapsed progress strips.
 */
export function computeActiveProgress({
  tasks = [],
  workers = [],
  activity = [],
  pendingAction = null,
  queued = null,
  isRunning = false,
  updatedAtMs = 0,
  nowMs = Date.now(),
} = {}) {
  const list = Array.isArray(tasks) ? tasks : [];
  const workerList = Array.isArray(workers) ? workers : [];
  const openTasks = selectCurrentTasks(list, { nowMs, isRunning, workers: workerList });
  const inProgressTasks = openTasks.filter((t) => t.status === 'in_progress');
  const blockedTasks = openTasks.filter((t) => t.status === 'for_review');
  const activeWorkers = workerList.filter((w) => w.status === 'running' && w.kind !== 'turn');
  const runningTurns = workerList.filter((w) => w.status === 'running' && w.kind === 'turn');
  const stalledWorkers = activeWorkers.filter((w) => w.stalled);
  const activelyExecuting = Boolean(isRunning || runningTurns.length > 0 || activeWorkers.length > 0);

  const done = 0;
  const total = openTasks.length;
  const inProgress = inProgressTasks.length;
  const blocked = blockedTasks.length + (pendingAction ? 1 : 0);
  const runningWorkers = activeWorkers.length;

  const hasAnything = openTasks.length > 0 || runningWorkers > 0 || runningTurns.length > 0 || isRunning || Boolean(pendingAction) || Boolean(queued);
  if (!hasAnything) return null;

  let phase = 'idle';
  if (pendingAction || blockedTasks.length > 0 || stalledWorkers.length > 0) phase = 'blocked';
  else if (queued && !activelyExecuting) phase = 'queued';
  else if (activelyExecuting) phase = 'working';
  else if (openTasks.length > 0) phase = 'waiting';

  const currentTask = inProgressTasks[0] ?? blockedTasks[0] ?? openTasks[0] ?? null;
  const primaryWorker = activeWorkers[0] ?? runningTurns[0] ?? null;
  const liveLabel = (isBareToolStep(primaryWorker?.lastActivity) ? '' : primaryWorker?.lastActivity) || primaryWorker?.title || activity?.at?.(-1)?.label || '';

  let summary = '';
  if (pendingAction?.kind === 'approval') summary = '等待操作审批';
  else if (pendingAction?.kind === 'question') summary = '等待你的确认';
  else if (stalledWorkers.length > 0) summary = `后台任务停滞 · ${clip(stalledWorkers[0].title, 40)}`;
  else if (phase === 'queued') summary = queued.position > 1 ? `排队中，前面还有 ${queued.position - 1} 个` : '排队中，下一个就是';
  else if (blockedTasks.length > 0) summary = `待确认 · ${clip(blockedTasks[0].title, 48)}`;
  else if (currentTask && liveLabel && liveLabel !== currentTask.title) {
    summary = `${clip(currentTask.title, 36)} (${clip(liveLabel, 28)})`;
  } else if (currentTask) {
    summary = clip(currentTask.title, 56);
  } else if (liveLabel) {
    summary = clip(liveLabel, 60);
  } else if (runningWorkers > 0) {
    summary = `正在执行 ${runningWorkers} 个后台任务`;
  } else if (isRunning) {
    summary = '正在处理中…';
  }

  return {
    summary,
    // The name of the piece of work alone, for "working on: …" in the clients' list.
    task: currentTask ? clip(currentTask.title, 40) : '',
    phase,
    done,
    total,
    inProgress,
    blocked,
    open: openTasks.length,
    runningWorkers,
    stalledWorkers: stalledWorkers.length,
    updatedAtMs: updatedAtMs || Date.now(),
  };
}

/**
 * Aggregates Layer 1/2 (tracked-tasks.json), Layer 3 (BackgroundRecovery live workers),
 * and recent execution activity per Bot, and emits real-time `task-progress` SSE events.
 */
export function createTaskProgressHub({
  tm,
  library,
  resolveAgentDir = (agentId) => defaultAgentDirResolver(library, tm, agentId),
  runWake = null,
  rosterRefresh = null,
  now = () => Date.now(),
} = {}) {
  const activityByAgent = new Map();
  const summaryCache = new Map();
  const sseListeners = new Set();
  const pendingEmitTimers = new Map();
  // Bots whose last turn failed for a reason the person cannot fix (see noteFailure).
  const failures = new Map();
  let disposed = false;

  const unsubscribeRecovery = tm?.rokbotBackgroundRecovery?.subscribe?.((agentId) => {
    invalidateAndEmit(agentId);
  });

  function emitEvent(frame) {
    for (const listener of [...sseListeners]) {
      try { listener(frame); } catch {}
    }
  }

  function subscribe(listener) {
    if (typeof listener !== 'function') return () => {};
    sseListeners.add(listener);
    return () => sseListeners.delete(listener);
  }

  function noteActivity(agentId, event = {}) {
    if (disposed || !agentId || typeof agentId !== 'string') return;
    const label = clip(event.label || event.detail || event.kind || '', 160);
    if (!label) return;
    const list = activityByAgent.get(agentId) ?? [];
    const entry = {
      id: `${now()}-${Math.random().toString(36).slice(2, 7)}`,
      atMs: Number.isFinite(event.atMs) ? event.atMs : now(),
      kind: String(event.kind || 'activity'),
      label,
      ...(event.detail ? { detail: clip(event.detail, 260) } : {}),
      ...(event.status ? { status: String(event.status) } : {}),
    };
    const next = [...list, entry].slice(-ACTIVITY_RING_LIMIT);
    activityByAgent.set(agentId, next);
    summaryCache.delete(agentId);
    scheduleEmit(agentId);
  }

  /**
   * The Bot could not answer and it is not something the person can put right by rewording
   * (turn-failure-notice.mjs reasons). The clients show it as out of order until a turn succeeds.
   */
  function noteFailure(agentId, { reason = 'unknown' } = {}) {
    if (disposed || !agentId || typeof agentId !== 'string' || USER_FIXABLE_FAILURES.has(reason)) return;
    failures.set(agentId, { reason: String(reason).slice(0, 40), atMs: now() });
    scheduleEmit(agentId);
  }

  function clearFailure(agentId) {
    if (failures.delete(agentId)) scheduleEmit(agentId);
  }

  function failureOf(agentId) {
    const failure = failures.get(agentId);
    if (!failure) return null;
    if (now() - failure.atMs < FAILURE_SHOWN_MS) return { ...failure };
    failures.delete(agentId);
    return null;
  }

  function readAgentSummaryRecord(agentId) {
    const list = tm?.roster?.listAgentsSync?.() ?? [];
    return list.find((a) => a?.id === agentId) ?? null;
  }

  function getSnapshot(agentId) {
    if (!agentId || typeof agentId !== 'string') return null;
    const agentDir = resolveAgentDir(agentId);
    const tracked = readTrackedTasksFile(agentDir);
    const workers = (tm?.rokbotBackgroundRecovery?.getLiveWork?.(agentId) ?? [])
      .map((w) => (isBareToolStep(w?.lastActivity) ? { ...w, lastActivity: '' } : w));
    const runner = tm?.runnerRegistry?.peekRunner?.(agentId);
    let runnerActivity = [];
    try {
      const snap = runner?.getActivitySnapshot?.();
      if (Array.isArray(snap)) runnerActivity = snap.map((line) => clip(line, 160)).filter((line) => !isBareToolStep(line)).slice(-8);
    } catch {}
    const activity = activityByAgent.get(agentId) ?? [];
    const seenTail = new Set(activity.slice(-8).map((entry) => entry.label));
    const extraRunner = runnerActivity
      .filter((line) => line && !seenTail.has(line))
      .map((line, i) => ({
        id: `runner-${i}`,
        atMs: now(),
        kind: 'tool',
        label: line,
      }));
    const mergedActivity = extraRunner.length > 0
      ? [...activity, ...extraRunner].slice(-ACTIVITY_RING_LIMIT)
      : activity;
    const currentNowMs = now();
    const rosterEntry = readAgentSummaryRecord(agentId);
    const isRunning = rosterEntry?.isRunning === true || workers.some((w) => w.status === 'running');
    const currentTasks = selectCurrentTasks(tracked.tasks, { nowMs: currentNowMs, isRunning, workers });
    const latestTaskAt = currentTasks.reduce((max, t) => Math.max(max, taskStampMs(t)), 0);
    const latestWorkerAt = workers.reduce((max, w) => Math.max(max, Number(w.lastProgressAtMs || w.startedAtMs) || 0), 0);
    const latestActivityAt = mergedActivity.reduce((max, a) => Math.max(max, Number(a.atMs) || 0), 0);
    const updatedAtMs = Math.max(latestTaskAt, latestWorkerAt, latestActivityAt, 0) || currentNowMs;
    const queued = tm?.rokbotRunLimit?.queued?.(agentId) ?? null;
    const activeProgress = computeActiveProgress({
      queued,
      tasks: tracked.tasks,
      workers,
      activity: mergedActivity,
      pendingAction: rosterEntry?.pendingAction ?? null,
      isRunning,
      updatedAtMs,
      nowMs: currentNowMs,
    });
    summaryCache.set(agentId, { at: currentNowMs, value: activeProgress });
    return {
      agentId,
      name: rosterEntry?.name || rosterEntry?.title || '',
      isRunning,
      queued,
      tasks: currentTasks,
      // Finished within a day, newest first: how far the Bot has come with its list.
      recentDone: tracked.tasks.filter((t) => t?.status === 'done' && currentNowMs - taskStampMs(t) < STALE_OPEN_MS)
        .sort((a, b) => taskStampMs(b) - taskStampMs(a)).slice(0, 20),
      archivedCount: Math.max(0, tracked.tasks.length - currentTasks.length),
      tags: tracked.tags,
      workers,
      activity: mergedActivity,
      activeProgress,
      failure: failureOf(agentId),
      updatedAtMs,
    };
  }

  function getSummary(agentId) {
    if (!agentId || typeof agentId !== 'string') return null;
    const hit = summaryCache.get(agentId);
    if (hit && now() - hit.at < SUMMARY_CACHE_MS) return hit.value;
    const snap = getSnapshot(agentId);
    return snap?.activeProgress ?? null;
  }

  function getOverview(agentIds = null) {
    const roster = tm?.roster?.listAgentsSync?.() ?? [];
    const allowed = Array.isArray(agentIds) ? new Set(agentIds) : null;
    const items = [];
    const seen = new Set();

    for (const agent of roster) {
      if (!agent?.id || (allowed && !allowed.has(agent.id))) continue;
      seen.add(agent.id);
      const snap = getSnapshot(agent.id);
      const tasks = snap?.tasks ?? [];
      const blockedTasks = tasks.filter((t) => t.status === 'for_review');
      const workers = snap?.workers ?? [];
      const doneTaskCount = snap?.activeProgress?.done ?? 0;
      const totalTaskCount = snap?.activeProgress?.total ?? tasks.length;
      items.push({
        agentId: agent.id,
        name: agent.name || agent.title || agent.id,
        title: agent.title || '',
        isRunning: snap?.isRunning === true,
        isGroup: agent.isGroup === true,
        activeProgress: snap?.activeProgress ?? null,
        failure: snap?.failure ?? null,
        openTaskCount: tasks.length,
        blockedTaskCount: blockedTasks.length,
        runningWorkerCount: workers.filter((w) => w.status === 'running' && w.kind !== 'turn').length,
        totalTaskCount,
        doneTaskCount,
        updatedAtMs: snap?.updatedAtMs ?? now(),
      });
    }

    if (allowed) {
      for (const id of allowed) {
        if (seen.has(id)) continue;
        const snap = getSnapshot(id);
        if (!snap) continue;
        const tasks = snap.tasks ?? [];
        if (tasks.length === 0 && snap.workers.length === 0) continue;
        items.push({
          agentId: id,
          name: id,
          title: '',
          isRunning: snap.isRunning,
          isGroup: false,
          activeProgress: snap.activeProgress,
          failure: snap.failure ?? null,
          openTaskCount: tasks.length,
          blockedTaskCount: tasks.filter((t) => t.status === 'for_review').length,
          runningWorkerCount: snap.workers.filter((w) => w.status === 'running' && w.kind !== 'turn').length,
          totalTaskCount: snap.activeProgress?.total ?? tasks.length,
          doneTaskCount: snap.activeProgress?.done ?? 0,
          updatedAtMs: snap.updatedAtMs,
        });
      }
    }
    return items;
  }

  function scheduleEmit(agentId) {
    if (disposed || !agentId || pendingEmitTimers.has(agentId)) return;
    const timer = setTimeout(() => {
      pendingEmitTimers.delete(agentId);
      if (disposed) return;
      const snapshot = getSnapshot(agentId);
      if (!snapshot) return;
      emitEvent({
        channel: 'task-progress',
        payload: {
          agentId,
          snapshot,
          activeProgress: snapshot.activeProgress,
          updatedAtMs: snapshot.updatedAtMs,
        },
      });
      try { rosterRefresh?.(agentId); } catch {}
    }, 60);
    timer.unref?.();
    pendingEmitTimers.set(agentId, timer);
  }

  function invalidateAndEmit(agentId) {
    if (!agentId) return;
    summaryCache.delete(agentId);
    scheduleEmit(agentId);
  }

  function notifyTasksChanged(agentId) {
    noteActivity(agentId, { kind: 'tasks', label: '任务清单已更新' });
    invalidateAndEmit(agentId);
  }

  function mutateTask(agentId, payload) {
    const agentDir = resolveAgentDir(agentId);
    const result = mutateTrackedTaskFile(agentDir, payload);
    if (result.changed) {
      const label = payload?.op === 'create'
        ? `新增任务: ${result.task?.title ?? ''}`
        : payload?.op === 'clear_closed'
          ? '清理已结束任务'
          : payload?.op === 'clear_open'
            ? '清空当前任务'
            : `更新任务 ${result.task?.key ?? ''}: ${result.task?.status ?? ''}`;
      noteActivity(agentId, { kind: 'tasks', label });
      invalidateAndEmit(agentId);
    }
    return {
      ok: true,
      changed: result.changed,
      task: result.task,
      snapshot: getSnapshot(agentId),
    };
  }

  function reconcileStoppedTurn(agentId, { turnStartMs = 0, aborted = false } = {}) {
    if (disposed || !agentId) return { changed: false };
    const agentDir = resolveAgentDir(agentId);
    if (!agentDir) return { changed: false };
    const workers = tm?.rokbotBackgroundRecovery?.getLiveWork?.(agentId) ?? [];
    if (workers.some((w) => w && w.status === 'running' && w.kind !== 'turn')) {
      return { changed: false };
    }
    const tracked = readTrackedTasksFile(agentDir);
    const open = (tracked.tasks ?? []).filter((t) => t && t.status !== 'done' && t.status !== 'canceled');
    if (open.length === 0) return { changed: false };
    const updatedDuringTurn = turnStartMs > 0 && open.some((t) => taskStampMs(t) >= turnStartMs);
    if (!aborted && updatedDuringTurn) return { changed: false };
    mutateTask(agentId, { op: 'clear_open' });
    return { changed: true };
  }

  async function nudge(agentId, { kind = 'status', workId = '', message = '' } = {}) {
    if (kind === 'cancel_worker') {
      const aborted = tm?.rokbotBackgroundRecovery?.abortWorker?.(agentId, workId) ?? { ok: false, reason: 'unavailable' };
      if (aborted.ok) {
        noteActivity(agentId, { kind: 'worker', label: `中止后台任务 ${workId}` });
        invalidateAndEmit(agentId);
      }
      return { ...aborted, snapshot: getSnapshot(agentId) };
    }
    if (typeof runWake !== 'function') {
      return { ok: false, reason: 'wake-unavailable' };
    }
    const snap = getSnapshot(agentId);
    const openSummary = (snap?.tasks ?? [])
      .filter((t) => t.status !== 'done' && t.status !== 'canceled')
      .map((t) => `- ${t.key} [${t.status}]: ${t.title}${t.notes ? ` (${t.notes})` : ''}`)
      .join('\n');
    const workerSummary = (snap?.workers ?? [])
      .map((w) => `- ${w.kind}:${w.workId} [${w.status}] ${w.title}${w.lastActivity ? ` — ${w.lastActivity}` : ''}`)
      .join('\n');
    const customNote = clip(message, 400);
    const prompt = kind === 'resume'
      ? [
          '[User requested task resume / progress check]',
          openSummary ? `Current open tracked tasks:\n${openSummary}` : 'No open tracked tasks recorded.',
          workerSummary ? `Live background workers:\n${workerSummary}` : '',
          customNote ? `User note: ${customNote}` : '',
          'Please check current progress, unblock or continue any pending tracked tasks, update their status with UpdateTrackedTasks, and send the user a concise update via SendToUser (or RequestUserForm if you need a decision).',
        ].filter(Boolean).join('\n\n')
      : [
          '[User requested a quick progress report]',
          openSummary ? `Current open tracked tasks:\n${openSummary}` : 'No open tracked tasks recorded.',
          workerSummary ? `Live background workers:\n${workerSummary}` : '',
          customNote ? `User question: ${customNote}` : '',
          'Send the user a concise, honest status update via SendToUser summarizing what is done, what is running right now, and whether you need any decision from them.',
        ].filter(Boolean).join('\n\n');

    noteActivity(agentId, { kind: 'nudge', label: kind === 'resume' ? '用户请求推进任务' : '用户催看进度' });
    const outcome = await runWake(agentId, prompt, { source: 'task-progress-nudge' });
    invalidateAndEmit(agentId);
    return { ok: true, outcome, snapshot: getSnapshot(agentId) };
  }

  function dispose() {
    if (disposed) return;
    disposed = true;
    try { unsubscribeRecovery?.(); } catch {}
    for (const timer of pendingEmitTimers.values()) clearTimeout(timer);
    pendingEmitTimers.clear();
    sseListeners.clear();
    failures.clear();
  }

  return {
    subscribe,
    noteActivity,
    noteFailure,
    clearFailure,
    notifyTasksChanged,
    invalidateAndEmit,
    reconcileStoppedTurn,
    getSnapshot,
    getSummary,
    getOverview,
    mutateTask,
    nudge,
    dispose,
  };
}
