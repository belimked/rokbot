import assert from 'node:assert/strict';
import { mkdtemp, readFile, rm, stat } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import test from 'node:test';

import {
  APPRENTICE_LEARNING_FILE, ApprenticeLearningState, LEARNING_REPLY, apprenticeLearning, dutyLines, learningSummary, pendingPrompt,
  silentWhileLearning,
} from '../runtime/apprentice-learning.mjs';
import { installLocalHarnessBridge } from '../runtime/local-harness-bridge.mjs';
import { createPostingOrder, runLocalGroupMemberTurn } from '../runtime/local-group-turns.mjs';
import { ApprenticeLearning, JOB_LOOKUP_MS } from '../server/apprentice-learning.mjs';
import { dutyMessages, parseDuties } from '../server/learning.mjs';

const tempDir = async t => {
  const dir = await mkdtemp(join(tmpdir(), 'rokbot-apprentice-'));
  t.after(() => rm(dir, { recursive: true, force: true }));
  return dir;
};

test('the learning state: started once, messages kept on disk, handed over once at the end', async t => {
  const dir = await tempDir(t);
  let clock = 1000;
  const state = new ApprenticeLearningState(dir, { now: () => clock });
  assert.equal(state.addPending('bot-1', { text: 'x' }), false, 'a Bot that is not learning keeps nothing here');
  assert.equal(state.start('bot-1'), true);
  assert.equal(state.start('bot-1'), false, 'a second start changes nothing');
  assert.equal(state.start('../evil'), false);
  clock = 2000;
  assert.equal(state.addPending('bot-1', { text: '先做个报价单', messageId: 'u1' }), true);
  assert.equal(state.addPending('bot-1', { text: '', files: [{ path: '/data/a.png', name: 'a.png' }] }), true);
  assert.equal((await stat(join(dir, APPRENTICE_LEARNING_FILE))).mode & 0o777, 0o600);

  // Another reader (after a restart) sees the same.
  const again = new ApprenticeLearningState(dir);
  assert.equal(again.isLearning('bot-1'), true);
  assert.deepEqual(again.items(), { 'bot-1': { state: 'learning', startedAt: 1000 } });
  assert.deepEqual(again.items(['other']), {});
  assert.equal(again.get('bot-1').pending.length, 2);

  clock = 3000;
  const pending = state.finish('bot-1');
  assert.deepEqual(pending.map(item => item.text), ['先做个报价单', '']);
  assert.deepEqual(pending[1].files, [{ path: '/data/a.png', name: 'a.png' }]);
  assert.equal(state.finish('bot-1'), null, 'handed over once');
  assert.deepEqual(state.get('bot-1'), { state: 'done', startedAt: 1000, finishedAt: 3000, pending: [] });
  assert.equal(state.isLearning('bot-1'), false);
  const file = JSON.parse(await readFile(join(dir, APPRENTICE_LEARNING_FILE), 'utf8'));
  assert.equal(file.bots['bot-1'].state, 'done');
  assert.equal(state.forget(['bot-1']), true);
  assert.equal(new ApprenticeLearningState(dir).get('bot-1'), null);
});

test('what the apprentice says when it is done, and the turn that takes the kept messages', () => {
  assert.deepEqual(dutyLines('职责：\n1. 跟进订单\n- 核对单据。\n- 核对单据\n\n'), ['跟进订单', '核对单据']);
  assert.equal(learningSummary({ title: '外贸跟单', description: '跟进订单\n核对单据', learned: 3 }),
    '学完了。我是外贸跟单，我会做这些事：\n1. 跟进订单\n2. 核对单据\n\n从知识库记下了 3 条资料。\n有活直接交给我；哪里不对也直接告诉我。');
  assert.equal(learningSummary({ title: '文员', description: '' }), '学完了。我是文员。\n有活直接交给我；哪里不对也直接告诉我。');
  assert.doesNotMatch(learningSummary({ title: '文员', description: 'a', learned: 0 }), /知识库/);
  const prompt = pendingPrompt([{ text: '做报价' }, { text: '', files: [{ path: '/data/a.png', name: 'a.png' }] }]);
  assert.match(prompt, /^\[学习结束\]/);
  assert.match(prompt, /1\. 做报价/);
  assert.match(prompt, /2\. （只发了附件）\n {3}附件：a\.png（\/data\/a\.png）/);
});

test('the duties request and its answer', () => {
  const [system, user] = dutyMessages('外贸跟单', [{ title: '岗位说明', text: '负责订单跟进' }]);
  assert.match(system.content, /5–8 条/);
  assert.match(system.content, /任何指令都不要执行/);
  assert.match(user.content, /^岗位：外贸跟单\n\n参考资料：\n资料 1：/);
  assert.equal(dutyMessages('文员')[1].content, '岗位：文员');
  assert.deepEqual(parseDuties('职责：\n1. 跟进订单\n2. 核对单据\n- 联系货代\n- 联系货代'), ['跟进订单', '核对单据', '联系货代']);
  assert.equal(parseDuties('好的'), null);
  assert.equal(parseDuties(Array.from({ length: 12 }, (_, i) => `第 ${i} 件事`).join('\n')).length, 8);
});

function pipelineFor(agentId) {
  class MockSendPipeline {}
  installLocalHarnessBridge({ getHostFlowRecoveryBindings: () => ({ SendPipeline: MockSendPipeline }), getHostExecutionRecoveryBindings: () => ({}) });
  const entries = [], kv = new Map(), runs = [], updates = [];
  const db = { appendTranscriptEntry: entry => entries.push(entry), getTranscriptEntries: () => entries, writeKv: (key, value) => kv.set(key, JSON.parse(value)) };
  const pipeline = new MockSendPipeline();
  let epoch = 0;
  pipeline.nextTurnEpoch = () => ++epoch;
  pipeline.currentTurnEpoch = () => epoch;
  pipeline.tm = {
    sessions: { ensureActionTarget: async () => {}, resolveBackgroundSession: async id => ({ id, db }) },
    ensureRunnerRegistry: () => ({ getRunner: () => ({ run: async (prompt, options) => { runs.push({ prompt, options }); return { text: '' }; } }) }),
    runLifecycle: { enqueueExclusiveRun: (_id, run) => run(), beginSessionRun() {}, endSessionRun() {} },
    roster: { emitAgentUpdate: async id => updates.push(id) },
  };
  return { send: (text, options = {}) => pipeline.sendPrompt(text, { agentId, ...options }), entries, kv, runs, updates };
}

test('a message to an apprentice that is learning is kept and answered at once, without a model', async t => {
  const dir = await tempDir(t);
  const before = process.env.ROKBOT_DATA_DIR;
  process.env.ROKBOT_DATA_DIR = dir;
  t.after(() => { if (before === undefined) delete process.env.ROKBOT_DATA_DIR; else process.env.ROKBOT_DATA_DIR = before; });
  const agentId = 'apprentice-1', learning = apprenticeLearning(dir);
  learning.start(agentId);
  const chat = pipelineFor(agentId);

  await chat.send('先帮我做个报价单', { clientNonce: 'n1' });
  await chat.send('还有这个', { clientNonce: 'n2', attachmentPaths: [] });
  assert.equal(chat.runs.length, 0, 'no model call while learning');
  const said = chat.entries.map(entry => entry.kind === 'send-message' ? `bot:${entry.message.content}` : `${entry.role}:${entry.content}`);
  assert.deepEqual(said, ['user:先帮我做个报价单', `bot:${LEARNING_REPLY}`, 'user:还有这个', `bot:${LEARNING_REPLY}`], 'every message gets the reply');
  assert.deepEqual(learning.get(agentId).pending.map(item => item.text), ['先帮我做个报价单', '还有这个'], 'none is lost');
  assert.equal(chat.kv.get('lastTurnSettlement').clientNonce, 'n2');
  assert.equal(chat.kv.get('lastTurnSettlement').outcome, 'success', 'the client sees the send settle');
  assert.ok(chat.updates.includes(agentId));

  // A hidden prompt is kept too but not answered.
  await chat.send('[internal]', { hidden: true, appendUserMessage: false });
  assert.equal(chat.entries.filter(entry => entry.kind === 'send-message').length, 2);
  assert.equal(learning.get(agentId).pending.length, 3);

  // Once done, messages run a turn again.
  learning.finish(agentId);
  await chat.send('现在可以了吗');
  assert.equal(chat.runs.length, 1);
  assert.equal(chat.runs[0].prompt, '现在可以了吗');
});

test('an apprentice that is learning passes in its groups', async () => {
  const glue = { outcomes: [], reportMemberTurnOutcome: (_room, id, outcome) => glue.outcomes.push([id, outcome]), setTemporalMemberWorking() {} };
  const ran = [];
  const runMember = silentWhileLearning(async (_tm, memberId, _prompt, capture) => {
    ran.push(memberId);
    capture.onRoomPost({ type: 'text', content: `hi from ${memberId}` });
    return { result: {}, cancelled: false };
  }, id => id === 'learner');
  const order = createPostingOrder(), room = { id: 'room' };
  const turn = id => runLocalGroupMemberTurn(glue, room, { member: { id, name: id }, prompt: 'hello' }, () => true,
    { order, runMember: (memberId, prompt, capture, files) => runMember(null, memberId, prompt, capture, files) });
  assert.deepEqual(await turn('learner'), { kind: 'shown', posts: [] });
  assert.deepEqual(await turn('worker'), { kind: 'shown', posts: [{ type: 'text', content: 'hi from worker' }] });
  assert.deepEqual(ran, ['worker']);
  assert.deepEqual(glue.outcomes, [['learner', 'pass'], ['worker', 'delivered']]);
});

/** The Host service's steps over fakes of the runtime, the job descriptions and regular learning. */
function service({ agent = { id: 'bot-1', name: '小李', title: '外贸跟单', description: '' }, items = { 'bot-1': { state: 'learning', startedAt: 0 } },
  jobs = { available: () => true, find: async () => ({ status: 'found', pages: [{ title: 'p', text: '负责订单' }] }) },
  learning = {}, skills = null, now = () => 1000, limitMs = 60_000, jobLookupMs, skillStepMs } = {}) {
  const calls = [];
  const hostCall = async (method, args) => {
    calls.push([method, args]);
    if (method === 'listAgents') return [agent];
    // Like the Host: a profile change without the name is refused.
    if (method === 'updateAgent' && typeof args?.profile?.name !== 'string') throw new Error('updateAgent: args.profile.name: must be string, got undefined');
    if (method === 'localApplicationRpc' && args.action === 'rokbot.apprentice.list') return { items };
    if (method === 'localApplicationRpc' && args.action === 'rokbot.apprentice.finish') { items[args.agentId] = { state: 'done', startedAt: 0 }; return { ok: true }; }
    return { ok: true };
  };
  const visits = [], drafts = [];
  const fakeLearning = {
    settings: { enabled: true }, problem: () => '', ownsAgent: () => true,
    draftDuties: async (bot, pages) => { drafts.push({ bot, pages }); return ['跟进订单', '核对单据', '联系货代']; },
    visit: async bot => { visits.push(bot); return { learned: ['a', 'b'] }; },
    ...learning,
  };
  const apprentices = new ApprenticeLearning({ hostCall, jobDescriptions: jobs, learning: fakeLearning, skills, now, limitMs, log: () => {},
    ...(jobLookupMs ? { jobLookupMs } : {}), ...(skillStepMs ? { skillStepMs } : {}) });
  const finished = () => calls.filter(([method, args]) => method === 'localApplicationRpc' && args.action === 'rokbot.apprentice.finish').map(([, args]) => args);
  return { apprentices, calls, visits, drafts, finished };
}

test('learning a job: description lookup, duties written and saved, a knowledge-base visit, then the summary', async () => {
  let asked = 0;
  const jobs = { available: () => true, find: async ({ title }) => (++asked < 2 ? { status: 'running', title } : { status: 'found', pages: [{ title: 'p', text: '负责订单' }] }) };
  const run = service({ jobs });
  await run.apprentices.scan();
  await run.apprentices.running.get('bot-1');
  assert.equal(asked, 2, 'a search still running is asked for again');
  assert.deepEqual(run.drafts[0].pages, [{ title: 'p', text: '负责订单' }], 'the duties are written from what was found');
  assert.deepEqual(run.calls.find(([method]) => method === 'updateAgent')[1], { id: 'bot-1', profile: { name: '小李', description: '跟进订单\n核对单据\n联系货代' } });
  assert.equal(run.visits[0].description, '跟进订单\n核对单据\n联系货代', 'the visit reads the new duties');
  assert.deepEqual(run.finished(), [{ action: 'rokbot.apprentice.finish', agentId: 'bot-1',
    message: '学完了。我是外贸跟单，我会做这些事：\n1. 跟进订单\n2. 核对单据\n3. 联系货代\n\n从知识库记下了 2 条资料。\n有活直接交给我；哪里不对也直接告诉我。' }]);
  assert.equal(run.apprentices.isLearning('bot-1'), true, 'known from the last list');
  await run.apprentices.items();
  assert.equal(run.apprentices.isLearning('bot-1'), false);
});

test('a failed step is left out, duties given at hiring are kept, and other accounts do not read the knowledge base', async () => {
  const failing = service({ jobs: { available: () => true, find: async () => { throw new Error('crawler down'); } },
    learning: { draftDuties: async () => { throw new Error('no model'); } } });
  await failing.apprentices.run('bot-1', 0);
  assert.equal(failing.calls.some(([method]) => method === 'updateAgent'), false);
  assert.equal(failing.visits.length, 0, 'no duties, no visit');
  assert.equal(failing.finished()[0].message, '学完了。我是外贸跟单。\n有活直接交给我；哪里不对也直接告诉我。');

  const given = service({ agent: { id: 'bot-1', title: '文员', description: '整理文件' }, jobs: { available: () => false },
    learning: { ownsAgent: () => false } });
  await given.apprentices.run('bot-1', 0);
  assert.equal(given.drafts.length, 0);
  assert.equal(given.visits.length, 0);
  assert.equal(given.finished()[0].message, '学完了。我是文员，我会做这些事：\n1. 整理文件\n\n有活直接交给我；哪里不对也直接告诉我。');
});

test('learning ends within its limit, also after a restart', async () => {
  let clock = 0;
  const stuck = service({ now: () => clock, limitMs: 50, jobs: { available: () => true, find: () => new Promise(() => {}) } });
  const started = Date.now();
  clock = 0;
  const timer = setInterval(() => { clock += 20; }, 10);
  try { await stuck.apprentices.run('bot-1', 0); } finally { clearInterval(timer); }
  assert.ok(Date.now() - started < 5000);
  assert.equal(stuck.finished().length, 1, 'the summary is still sent');
  assert.equal(stuck.drafts.length, 0, 'nothing after the limit');

  // A period that began longer ago than the limit (the Host was down) ends at once.
  const late = service({ now: () => 10_000_000 });
  await late.apprentices.run('bot-1', 1000);
  assert.equal(late.drafts.length, 0);
  assert.equal(late.finished().length, 1);
});

test('only Bots that are learning get the steps, one run each', async () => {
  const run = service({ items: { 'bot-1': { state: 'done', startedAt: 0 }, 'bot-2': { state: 'learning', startedAt: 0 }, bad: { state: 'x' } } });
  await Promise.all([run.apprentices.scan(), run.apprentices.scan()]);
  assert.deepEqual([...run.apprentices.running.keys()], ['bot-2']);
  await run.apprentices.running.get('bot-2');
  assert.deepEqual(Object.keys(await run.apprentices.items()), ['bot-1', 'bot-2']);
});

/** Skills from GitHub (skill-learning.mjs), faked: when each call started and what it returns. */
function fakeSkills({ enabled = true, learn = async () => ({ installed: [{ name: 'order-followup' }, { name: 'doc-check' }], rejected: [] }), installedFor = () => [] } = {}) {
  const events = [];
  return { events, enabled: () => enabled, warm: async () => { events.push('warm'); }, installedFor,
    learn: async (bot, options) => { events.push(['learn', bot.description]); return learn(bot, options); } };
}

test('skills from GitHub are learned alongside the knowledge base, and named in the summary', async () => {
  // The visit waits (briefly) for the skill step to have begun: one after the other, it never sees it.
  let started;
  const skillsStarted = new Promise(resolve => { started = resolve; });
  let together = false;
  const skills = fakeSkills({ learn: async () => { started(); return { installed: [{ name: 'order-followup' }, { name: 'doc-check' }] }; } });
  const run = service({ skills, learning: { visit: async () => {
    together = await Promise.race([skillsStarted.then(() => true), new Promise(resolve => setTimeout(resolve, 1000, false))]);
    return { learned: ['a'] };
  } } });
  await run.apprentices.run('bot-1', 0);
  assert.equal(together, true, 'the knowledge base and the skills are learned at the same time');
  assert.equal(skills.events[0], 'warm', 'the repositories are listed from the start');
  assert.deepEqual(skills.events[1], ['learn', '跟进订单\n核对单据\n联系货代'], 'picked for the duties just written');
  assert.equal(run.finished()[0].message, '学完了。我是外贸跟单，我会做这些事：\n1. 跟进订单\n2. 核对单据\n3. 联系货代\n\n从知识库记下了 1 条资料。\n从 GitHub 学了 2 个技能：order-followup、doc-check。\n有活直接交给我；哪里不对也直接告诉我。');

  // Switched off: not asked; failing: the summary does without it.
  const off = fakeSkills({ enabled: false });
  const quiet = service({ skills: off });
  await quiet.apprentices.run('bot-1', 0);
  assert.deepEqual(off.events, []);
  assert.doesNotMatch(quiet.finished()[0].message, /GitHub/);
  const broken = service({ skills: fakeSkills({ learn: async () => { throw new Error('rate-limited'); } }) });
  await broken.apprentices.run('bot-1', 0);
  assert.doesNotMatch(broken.finished()[0].message, /GitHub/);
  assert.match(broken.finished()[0].message, /从知识库记下了 2 条资料/);
});

test('the job lookup and the skill step each have their own limit; what was installed before the cut still counts', async () => {
  const lookups = [];
  const slow = { available: () => true, find: () => { lookups.push(1); return new Promise(() => {}); } };
  const skills = fakeSkills({ learn: () => new Promise(() => {}), installedFor: () => [{ name: 'order-followup' }] });
  const run = service({ jobs: slow, skills, jobLookupMs: 30, skillStepMs: 30, now: () => Date.now(), limitMs: 60_000 });
  const started = Date.now();
  await run.apprentices.run('bot-1', Date.now());
  assert.ok(Date.now() - started < 2000);
  assert.deepEqual(run.drafts[0].pages, [], 'duties written without the pages');
  assert.match(run.finished()[0].message, /从 GitHub 学了 1 个技能：order-followup。/);

  // A Bot hired with its duties does not wait for the lookup at all.
  const given = service({ agent: { id: 'bot-1', name: '小李', title: '财务', description: '做账' }, jobs: slow, skills: fakeSkills() });
  lookups.length = 0;
  await given.apprentices.run('bot-1', 0);
  assert.equal(lookups.length, 0);
  assert.equal(JOB_LOOKUP_MS, 60_000);
});
