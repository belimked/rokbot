import assert from 'node:assert/strict';
import { mkdtemp, readFile, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { Readable } from 'node:stream';
import test from 'node:test';
import { createRunLimiter, installRunLimit, normalizeRunLimit, DEFAULT_RUN_LIMIT } from '../runtime/run-limit.mjs';
import { computeActiveProgress } from '../runtime/task-progress.mjs';
import { createRunLimitApi, roomOf } from '../server/run-limit.mjs';

const tick = () => new Promise(resolve => setTimeout(resolve, 5));
/** A task that ends when told to, and notes when it began. */
function work(began, id) { let end, fail; const done = new Promise((resolve, reject) => { end = resolve; fail = reject; }); return { task: () => { began.push(id); return done; }, end, fail }; }

test('without a choice the default applies; damaged settings fall back to it', () => {
  assert.deepEqual(normalizeRunLimit(null), { enabled: true, limit: DEFAULT_RUN_LIMIT });
  assert.deepEqual(normalizeRunLimit({ enabled: false, limit: 2 }), { enabled: false, limit: 2 });
  for (const limit of [0, -1, 1.5, 'x', 1e9]) assert.equal(normalizeRunLimit({ limit }).limit, DEFAULT_RUN_LIMIT);
});

test('work over the limit waits; users go before background work, a failure frees its place too', async () => {
  const began = [], changed = [], limiter = createRunLimiter({ read: () => ({ limit: 1 }), onChange: id => changed.push(id) });
  const jobs = Object.fromEntries(['a', 'b', 'c', 'd'].map(id => [id, work(began, id)]));
  const runs = [limiter.run('a', jobs.a.task, { lane: 'user' }), limiter.run('b', jobs.b.task, { lane: 'background' }), limiter.run('c', jobs.c.task, { lane: 'user' }), limiter.run('d', jobs.d.task, { lane: 'user' })];
  await tick();
  assert.deepEqual(began, ['a']);
  assert.deepEqual([limiter.queued('a'), limiter.queued('c').position, limiter.queued('d').position, limiter.queued('b').position], [null, 1, 2, 3]);
  assert.ok(changed.includes('c'));
  limiter.hurry('b'); // the user wrote to b: its place goes by when it came
  assert.equal(limiter.queued('b').position, 1);
  jobs.a.fail(new Error('broken'));
  await assert.rejects(runs[0], /broken/);
  await tick();
  assert.deepEqual(began, ['a', 'b']);
  for (const id of ['b', 'c', 'd']) { jobs[id].end(id); await tick(); }
  assert.deepEqual(await Promise.all(runs.slice(1)), ['b', 'c', 'd']);
  assert.deepEqual([limiter.status().running, limiter.status().queue], [0, []]);
});

test('groups, calls and a Bot waiting for the user take no place; an old card does', async () => {
  const began = [], pending = {}, limiter = createRunLimiter({ read: () => ({ limit: 1 }), agentOf: id => ({ id, isGroup: id === 'room' }), pendingOf: id => pending[id] ?? null, recheckMs: 10 });
  const jobs = Object.fromEntries(['room', 'call', 'a', 'b'].map(id => [id, work(began, id)]));
  pending.a = { since: 1 }; // asked long ago, never answered
  const runs = [limiter.run('room', jobs.room.task, { lane: 'user' }), limiter.run('call', jobs.call.task, { lane: 'user', source: 'voice-call' }), limiter.run('a', jobs.a.task, { lane: 'user' }), limiter.run('b', jobs.b.task, { lane: 'user' })];
  await tick();
  assert.deepEqual(began, ['room', 'call', 'a']);
  pending.a = { since: Date.now() + 1 };
  await new Promise(resolve => setTimeout(resolve, 40));
  assert.deepEqual(began, ['room', 'call', 'a', 'b']);
  for (const job of Object.values(jobs)) job.end();
  await Promise.all(runs);
});

test('a raised, lifted or lowered limit applies at once and stops nothing', async () => {
  let setting = { limit: 1 };
  const began = [], limiter = createRunLimiter({ read: () => setting }), jobs = ['a', 'b', 'c'].map(id => work(began, id));
  const runs = jobs.map((job, index) => limiter.run('abc'[index], job.task, {}));
  await tick();
  setting = { limit: 2 }; limiter.reload(); await tick();
  assert.deepEqual(began, ['a', 'b']);
  setting = { limit: 1 }; limiter.reload(); assert.equal(limiter.status().running, 2);
  setting = { enabled: false }; limiter.reload(); await tick();
  assert.deepEqual(began, ['a', 'b', 'c']);
  for (const job of jobs) job.end();
  await Promise.all(runs);
});

test('stopping, deleting and shutting down end the wait without running the task', async () => {
  const began = [], cancelled = [], gone = new Set(), limiter = createRunLimiter({ read: () => ({ limit: 1 }), isGone: id => gone.has(id) });
  const first = work(began, 'a'), run = id => limiter.run(id, () => began.push(id), { onCancelled: () => cancelled.push(id) });
  const held = limiter.run('a', first.task, {}), rest = [run('b'), run('c'), run('d')];
  await tick();
  assert.equal(limiter.cancel('b'), true);
  assert.equal(limiter.cancel('a'), false);
  gone.add('c'); limiter.reload();
  limiter.dispose();
  await Promise.all(rest); first.end(); await held;
  assert.deepEqual([began, cancelled], [['a'], ['b', 'c', 'd']]);
});

test('installed once around the scheduler: Stop reaches the line, waiting is not run time', async () => {
  const dataDir = await mkdtemp(join(tmpdir(), 'run-limit-'));
  try {
    await writeFile(join(dataDir, 'run-limit.json'), '{"limit":1}');
    const began = [], active = { startedAt: 1 };
    const tm = { roster: { listAgentsSync: () => [{ id: 'a' }, { id: 'b' }] }, interruptAgentRun: () => ({ hadActiveRun: false }),
      runLifecycle: { runScheduler: { queues: new Map([['b', { active }]]), clock: { monotonicNow: () => 500 } }, enqueueExclusiveRun: (_id, task) => Promise.resolve().then(task) } };
    const limiter = installRunLimit(tm, { dataDir });
    assert.equal(installRunLimit(tm, { dataDir }), limiter);
    const first = work(began, 'a'), held = tm.runLifecycle.enqueueExclusiveRun('a', first.task, { lane: 'user' });
    await tick();
    let cancelled = false;
    const waits = tm.runLifecycle.enqueueExclusiveRun('b', () => began.push('b'), { lane: 'user', onCancelled: () => { cancelled = true; } });
    await tick();
    assert.equal(active.startedAt, 500);
    assert.deepEqual(tm.interruptAgentRun({ id: 'b' }), { hadActiveRun: true });
    await waits; first.end(); await held;
    assert.deepEqual([began, cancelled, tm.interruptAgentRun({ id: 'b' }).hadActiveRun], [['a'], true, false]);
    limiter.dispose();
  } finally { await rm(dataDir, { recursive: true, force: true }); }
});

test('clients are told that a Bot is in line', () => {
  assert.deepEqual([computeActiveProgress({ queued: { position: 3 } })].map(item => [item.phase, item.summary]), [['queued', '排队中，前面还有 2 个']]);
  assert.equal(computeActiveProgress({ queued: { position: 1 } }).summary, '排队中，下一个就是');
  assert.equal(computeActiveProgress({ queued: { position: 1 }, pendingAction: { kind: 'question' } }).phase, 'blocked');
});

test('administrators read and change the limit; the running Host is told', async () => {
  const dataDir = await mkdtemp(join(tmpdir(), 'run-limit-')), calls = [];
  try {
    const handle = createRunLimitApi({ dataDir, hostCall: async (_method, { action }) => { calls.push(action); if (action.endsWith('status')) return { running: 2, queue: [{ agentId: 'a', name: 'A' }] }; } });
    const request = async (method, body) => {
      const input = Object.assign(Readable.from(body ? [Buffer.from(JSON.stringify(body))] : []), { method, headers: { 'content-type': 'application/json' } });
      let status, text = ''; const response = { writeHead(code) { status = code; return this; }, setHeader() {}, end(value) { text = String(value ?? ''); } };
      await handle({ request: input, response, path: '/admin/api/run-limit', prefix: '/admin/api' });
      return { status, body: JSON.parse(text) };
    };
    const before = await request('GET');
    assert.deepEqual([before.body.enabled, before.body.limit, before.body.running, before.body.queue.length], [true, DEFAULT_RUN_LIMIT, 2, 1]);
    const after = await request('PUT', { enabled: true, limit: 3 });
    assert.equal(after.body.limit, 3);
    assert.ok(calls.includes('rokbot.run-limit.reload'));
    assert.equal(JSON.parse(await readFile(join(dataDir, 'run-limit.json'), 'utf8')).limit, 3);
    for (const limit of [0, 101, 1.5, 'x']) await assert.rejects(request('PUT', { limit }), /1–100/);
  } finally { await rm(dataDir, { recursive: true, force: true }); }
});

test('users are told whether there is room, never how many', async () => {
  assert.equal(roomOf({ enabled: false, limit: 1 }, { running: 9, queue: [{}] }), 'free');
  assert.equal(roomOf({ enabled: true, limit: 4 }, { running: 3, queue: [] }), 'free');
  assert.equal(roomOf({ enabled: true, limit: 4 }, { running: 4, queue: [] }), 'queue');
  assert.equal(roomOf({ enabled: true, limit: 4 }, { running: 1, queue: [{ agentId: 'a' }] }), 'queue');
  assert.equal(roomOf({ enabled: true, limit: 4 }, null), 'unknown');
  assert.equal(roomOf({ enabled: true, limit: 4 }, { running: null }), 'unknown');
  const dataDir = await mkdtemp(join(tmpdir(), 'run-limit-'));
  try {
    await writeFile(join(dataDir, 'run-limit.json'), '{"version":1,"enabled":true,"limit":2}');
    const full = createRunLimitApi({ dataDir, hostCall: async () => ({ running: 2, queue: [] }) });
    assert.deepEqual(await full.room(), { room: 'queue' });
    const down = createRunLimitApi({ dataDir, hostCall: async () => { throw new Error('down'); } });
    assert.deepEqual(await down.room(), { room: 'unknown' });
  } finally { await rm(dataDir, { recursive: true, force: true }); }
});
