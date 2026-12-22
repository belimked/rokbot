import assert from 'node:assert/strict';
import { mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import test from 'node:test';
import {
  createTaskProgressHub,
  computeActiveProgress,
  selectCurrentTasks,
  isStopTaskPrompt,
  STALE_IN_PROGRESS_MS,
  STALE_OPEN_MS,
} from '../runtime/task-progress.mjs';
import { createLocalTrackedTasksPort, publishAutomationsForSession } from '../runtime/local-state-tools.mjs';
import { createListArrangement } from '../runtime/list-arrangement.mjs';
import { scopeEventFrame } from '../server/event-frame-filter.mjs';

test('computeActiveProgress summarizes open tasks, blocked cards, and live workers', () => {
  assert.equal(computeActiveProgress({ tasks: [], workers: [], isRunning: false }), null);

  const working = computeActiveProgress({
    tasks: [
      { key: 'T-1', title: 'Collect specs', status: 'done' },
      { key: 'T-2', title: 'Compare prices', status: 'in_progress' },
      { key: 'T-3', title: 'Summarize report', status: 'queued' },
    ],
    workers: [{ kind: 'subagent', workId: 'w-1', status: 'running', title: 'Fetch hotel rates', lastActivity: 'Reading booking page' }],
    isRunning: true,
    updatedAtMs: 1000,
  });
  assert.equal(working.phase, 'working');
  assert.equal(working.done, 0);
  assert.equal(working.total, 2);
  assert.equal(working.runningWorkers, 1);
  assert.equal(working.summary, 'Compare prices (Reading booking page)');

  const idleWithInProgress = computeActiveProgress({
    tasks: [
      { key: 'T-1', title: 'Done step', status: 'done' },
      { key: 'T-2', title: 'Open step', status: 'in_progress' },
    ],
    workers: [],
    isRunning: false,
  });
  assert.equal(idleWithInProgress.phase, 'waiting');
  assert.equal(idleWithInProgress.total, 1);
  assert.equal(idleWithInProgress.summary, 'Open step');

  const blocked = computeActiveProgress({
    tasks: [{ key: 'T-1', title: 'Confirm hotel choice', status: 'for_review' }],
    workers: [],
    isRunning: false,
  });
  assert.equal(blocked.phase, 'blocked');
  assert.match(blocked.summary, /待确认 · Confirm hotel choice/);
});

test('createTaskProgressHub aggregates tracked tasks + live workers, mutates, and emits SSE events', async (t) => {
  const dir = await mkdtemp(join(tmpdir(), 'rokbot-task-progress-'));
  t.after(() => rm(dir, { recursive: true, force: true }));

  const events = [];
  const rosterRefreshes = [];
  const subListeners = new Set();
  const fakeTm = {
    roster: {
      listAgentsSync: () => [{ id: 'bot-1', name: 'Muse Ops', isRunning: false }],
      emitAgentUpdate: (id) => rosterRefreshes.push(id),
    },
    rokbotBackgroundRecovery: {
      subscribe: (fn) => { subListeners.add(fn); return () => subListeners.delete(fn); },
      getLiveWork: (id) => id === 'bot-1'
        ? [{ agentId: 'bot-1', kind: 'subagent', workId: 'sub-9', title: 'Scrape prices', status: 'running', elapsedMs: 12000, toolCallCount: 4, lastActivity: 'Searching', stalled: false }]
        : [],
      abortWorker: (_id, workId) => ({ ok: true, abortedLive: true, workId }),
    },
  };

  const hub = createTaskProgressHub({
    tm: fakeTm,
    resolveAgentDir: () => dir,
    rosterRefresh: (id) => fakeTm.roster.emitAgentUpdate(id),
    runWake: async () => 'delivered',
  });
  t.after(() => hub.dispose());
  hub.subscribe((frame) => events.push(frame));

  const port = createLocalTrackedTasksPort({
    library: {},
    agentDir: dir,
    onChange: () => hub.notifyTasksChanged('bot-1'),
  });
  const createTool = port.tools.find((tool) => tool.name === 'CreateTrackedTasks');
  await createTool.execute({}, null, (async function* () {
    yield JSON.stringify({ tasks: [{ title: 'Step A', status: 'in_progress' }, { title: 'Step B', status: 'queued' }] });
  })());

  const snap = hub.getSnapshot('bot-1');
  assert.equal(snap.tasks.length, 2);
  assert.equal(snap.workers.length, 1);
  assert.equal(snap.activeProgress.total, 2);
  assert.equal(snap.activeProgress.done, 0);

  const mutated = hub.mutateTask('bot-1', { op: 'update', key: 'T-1', status: 'done' });
  assert.equal(mutated.ok, true);
  assert.equal(mutated.snapshot.activeProgress.done, 0);
  assert.equal(mutated.snapshot.activeProgress.total, 1);

  const nudgeRes = await hub.nudge('bot-1', { kind: 'status' });
  assert.equal(nudgeRes.ok, true);
  assert.equal(nudgeRes.outcome, 'delivered');

  const abortRes = await hub.nudge('bot-1', { kind: 'cancel_worker', workId: 'sub-9' });
  assert.equal(abortRes.ok, true);
  assert.equal(abortRes.abortedLive, true);

  await new Promise((r) => setTimeout(r, 90));
  assert.ok(events.some((e) => e.channel === 'task-progress' && e.payload?.agentId === 'bot-1'));
  assert.ok(rosterRefreshes.includes('bot-1'));
});

test('list-arrangement attaches activeProgress and event-frame-filter isolates task-progress SSE per tenant', async () => {
  const arrangement = createListArrangement({
    readTail: async () => [],
    readTaskSummary: (id) => (id === 'bot-a' ? { summary: '1/2 · Step 2', phase: 'working', done: 1, total: 2 } : null),
  });
  const decorated = await arrangement.decorateAll([{ id: 'bot-a' }, { id: 'bot-b' }]);
  assert.equal(decorated[0].activeProgress.summary, '1/2 · Step 2');
  assert.equal(decorated[1].activeProgress ?? null, null);

  const canAccess = (id) => id === 'bot-a';
  const allowedFrame = scopeEventFrame({ channel: 'task-progress', payload: { agentId: 'bot-a', activeProgress: { done: 1 } } }, { canAccess, isPrimary: false });
  const deniedFrame = scopeEventFrame({ channel: 'task-progress', payload: { agentId: 'bot-b', activeProgress: { done: 1 } } }, { canAccess, isPrimary: false });
  assert.ok(allowedFrame);
  assert.equal(deniedFrame, null);
});

test('selectCurrentTasks and computeActiveProgress exclude done, canceled, and stale tasks, and pick newest first', async (t) => {
  const now = 1_800_000_000_000;
  const tasks = [
    { key: 'T-1', title: 'Old Done', status: 'done', updatedAtMs: now - STALE_OPEN_MS - 1000 },
    { key: 'T-2', title: 'Recent Done', status: 'done', updatedAtMs: now - 60_000 },
    { key: 'T-3', title: 'Canceled', status: 'canceled', updatedAtMs: now - 30_000 },
    { key: 'T-4', title: 'Stale Idle InProgress', status: 'in_progress', updatedAtMs: now - STALE_IN_PROGRESS_MS - 1000 },
    { key: 'T-5', title: 'Stale Old Review', status: 'for_review', updatedAtMs: now - STALE_OPEN_MS - 1000 },
    { key: 'T-6', title: 'Active Earlier', status: 'in_progress', updatedAtMs: now - 120_000 },
    { key: 'T-7', title: 'Active Latest', status: 'in_progress', updatedAtMs: now - 10_000 },
  ];
  const current = selectCurrentTasks(tasks, { nowMs: now, isRunning: false, workers: [] });
  assert.deepEqual(current.map((x) => x.key), ['T-7', 'T-6']);

  // While a live run is active, recently paused in_progress (>6h but <=24h) still remains visible
  const whileRunning = selectCurrentTasks(tasks, { nowMs: now, isRunning: true, workers: [] });
  assert.deepEqual(whileRunning.map((x) => x.key), ['T-7', 'T-6', 'T-4']);

  const ap = computeActiveProgress({ tasks, workers: [], isRunning: false, nowMs: now });
  assert.equal(ap.done, 0);
  assert.equal(ap.total, 2);
  assert.equal(ap.phase, 'waiting');
  assert.equal(ap.summary, 'Active Latest');

  // Snapshot returns only current open tasks (never historical done/stale)
  const dir = await mkdtemp(join(tmpdir(), 'rokbot-tp-cur-'));
  t.after(() => rm(dir, { recursive: true, force: true }));
  let tick = now;
  const hub = createTaskProgressHub({ tm: {}, resolveAgentDir: () => dir, now: () => tick });
  t.after(() => hub.dispose());
  const port = createLocalTrackedTasksPort({ library: {}, agentDir: dir, onChange: () => hub.notifyTasksChanged('b1') });
  const createTool = port.tools.find((x) => x.name === 'CreateTrackedTasks');
  await createTool.execute({}, null, (async function* () {
    yield JSON.stringify({ tasks: [{ title: 'Done Step', status: 'done' }, { title: 'Live Step', status: 'in_progress' }] });
  })());
  tick = Date.now() + 1000;
  const snap = hub.getSnapshot('b1');
  assert.deepEqual(snap.tasks.map((x) => x.title), ['Live Step']);
  assert.equal(snap.archivedCount, 1);
});

test('publishAutomationsForSession broadcasts even when session is not Host activeSession', () => {
  const published = [];
  const emitted = [];
  const fakeTm = {
    sessions: { activeSession: { id: 'other-bot' } },
    automationRuntime: {
      publishAutomations: (agentId, automations) => published.push({ agentId, automations }),
      emitAutomations: (s) => emitted.push(s.id),
    },
  };
  const session = { id: 'bg-bot', automations: { list: () => [{ id: 'r1', isEnabled: true }] } };
  publishAutomationsForSession(fakeTm, session);
  assert.equal(emitted.length, 0);
  assert.deepEqual(published, [{ agentId: 'bg-bot', automations: [{ id: 'r1', isEnabled: true }] }]);
});

test('getSnapshot merges runner.getActivitySnapshot() lines even when noteActivity has prior entries', async (t) => {
  const dir = await mkdtemp(join(tmpdir(), 'rokbot-tp-act-'));
  t.after(() => rm(dir, { recursive: true, force: true }));
  const hub = createTaskProgressHub({
    tm: {
      roster: { listAgentsSync: () => [{ id: 'b1', name: 'Bot 1', isRunning: true }] },
      runnerRegistry: {
        peekRunner: (id) => (id === 'b1' ? { getActivitySnapshot: () => ['Reading server.mjs', 'Running grep'] } : null),
      },
    },
    resolveAgentDir: () => dir,
  });
  t.after(() => hub.dispose());
  hub.noteActivity('b1', { kind: 'message', label: '收到用户消息' });
  const snap = hub.getSnapshot('b1');
  assert.deepEqual(
    snap.activity.map((x) => x.label),
    ['收到用户消息', 'Reading server.mjs', 'Running grep'],
  );
});

test('tool steps the runner has no words for stay out of the activity, the workers and the summary', async (t) => {
  const dir = await mkdtemp(join(tmpdir(), 'rokbot-tp-bare-'));
  t.after(() => rm(dir, { recursive: true, force: true }));
  const bare = ['[done] mcpToolCall', '[pending] getMcpToolsToolCall', '[pending] sendMessageToolCall'];
  let lines = bare, workers = [];
  const hub = createTaskProgressHub({
    tm: {
      roster: { listAgentsSync: () => [{ id: 'b1', name: 'Bot 1', isRunning: true }] },
      runnerRegistry: { peekRunner: () => ({ getActivitySnapshot: () => lines }) },
      rokbotBackgroundRecovery: { getLiveWork: () => workers },
    },
    resolveAgentDir: () => dir,
  });
  t.after(() => hub.dispose());
  let snap = hub.getSnapshot('b1');
  assert.deepEqual(snap.activity, []);
  assert.equal(snap.activeProgress.summary, '正在处理中…');

  lines = ['[running] Shell: npm test', ...bare];
  snap = hub.getSnapshot('b1');
  assert.deepEqual(snap.activity.map((x) => x.label), ['[running] Shell: npm test']);

  workers = [{ kind: 'subagent', workId: 'w-1', status: 'running', title: 'Fetch hotel rates', lastActivity: '[pending] mcpToolCall' }];
  snap = hub.getSnapshot('b1');
  assert.equal(snap.workers[0].lastActivity, '');
  assert.equal(snap.activeProgress.summary, 'Fetch hotel rates');
  assert.equal(computeActiveProgress({ workers }).summary, 'Fetch hotel rates');
});

test('isStopTaskPrompt, clear_open, and reconcileStoppedTurn clear abandoned tasks after stop/abort without dropping new tasks', async (t) => {
  assert.equal(isStopTaskPrompt('别跑了，我自己去解决'), true);
  assert.equal(isStopTaskPrompt('停止任务'), true);
  assert.equal(isStopTaskPrompt('stop all tasks now'), true);
  assert.equal(isStopTaskPrompt('帮我查一下今天的天气怎么样'), false);

  const dir = await mkdtemp(join(tmpdir(), 'rokbot-tp-stop-'));
  t.after(() => rm(dir, { recursive: true, force: true }));
  let tick = Date.now();
  let runningWorker = false;
  const hub = createTaskProgressHub({
    tm: {
      roster: { listAgentsSync: () => [{ id: 'b1', name: 'Bot 1', isRunning: false }] },
      rokbotBackgroundRecovery: {
        getLiveWork: () => (runningWorker ? [{ agentId: 'b1', kind: 'subagent', workId: 'w1', status: 'running' }] : []),
      },
    },
    resolveAgentDir: () => dir,
    now: () => tick,
  });
  t.after(() => hub.dispose());

  hub.mutateTask('b1', { op: 'create', title: '步骤1', status: 'in_progress' });
  hub.mutateTask('b1', { op: 'create', title: '步骤2', status: 'queued' });
  assert.equal(hub.getSnapshot('b1').tasks.length, 2);

  // Still has a live non-turn worker -> do NOT clear yet
  runningWorker = true;
  assert.equal(hub.reconcileStoppedTurn('b1', { turnStartMs: Date.now() + 10_000, aborted: false }).changed, false);
  runningWorker = false;

  // Task created before stop turn -> reconciled & canceled automatically
  const stopRes = hub.reconcileStoppedTurn('b1', { turnStartMs: Date.now() + 10_000, aborted: false });
  assert.equal(stopRes.changed, true);
  assert.equal(hub.getSnapshot('b1').tasks.length, 0);

  // New task created during this turn -> preserved on non-aborted turn
  const t3 = hub.mutateTask('b1', { op: 'create', title: '新任务', status: 'in_progress' });
  const freshStamp = t3.task.updatedAtMs;
  assert.equal(hub.reconcileStoppedTurn('b1', { turnStartMs: freshStamp - 5000, aborted: false }).changed, false);
  assert.equal(hub.getSnapshot('b1').tasks.length, 1);

  // clear_open cancels all open tasks explicitly
  const cleared = hub.mutateTask('b1', { op: 'clear_open' });
  assert.equal(cleared.changed, true);
  assert.equal(cleared.snapshot.tasks.length, 0);
});

test('a failed turn shows the Bot as out of order until a turn succeeds, and names the current task', async (t) => {
  const dir = await mkdtemp(join(tmpdir(), 'rokbot-task-progress-'));
  t.after(() => rm(dir, { recursive: true, force: true }));
  let tick = 1_000;
  const hub = createTaskProgressHub({
    tm: { roster: { listAgentsSync: () => [{ id: 'b1', name: '老张' }, { id: 'b2', name: '小李' }] } },
    resolveAgentDir: () => dir,
    now: () => tick,
  });
  t.after(() => hub.dispose());
  const failureOf = id => hub.getOverview().find(item => item.agentId === id).failure;

  assert.equal(failureOf('b1'), null);
  hub.noteFailure('b1', { reason: 'quota' });
  assert.deepEqual(failureOf('b1'), { reason: 'quota', atMs: 1_000 });
  assert.equal(failureOf('b2'), null);
  assert.deepEqual(hub.getSnapshot('b1').failure, { reason: 'quota', atMs: 1_000 });

  // Rewording or splitting the work is for the person to do; the Bot is not out of order.
  for (const reason of ['context', 'length', 'filtered']) hub.noteFailure('b2', { reason });
  assert.equal(failureOf('b2'), null);

  hub.clearFailure('b1');
  assert.equal(failureOf('b1'), null);

  hub.noteFailure('b1', { reason: 'auth' });
  tick += 24 * 60 * 60_000;
  assert.equal(failureOf('b1'), null, 'not for ever when nobody tries again');

  assert.equal(computeActiveProgress({ tasks: [{ key: 'T-1', title: '做一张新品海报', status: 'in_progress' }], isRunning: true }).task, '做一张新品海报');
  assert.equal(computeActiveProgress({ isRunning: true }).task, '');
});
