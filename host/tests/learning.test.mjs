// Regular learning: schedule by Bot age, no model call without news, failures that repeat the same
// question, who learns, what reaches the memory, and the admin API.
import assert from 'node:assert/strict';
import { mkdtemp, readFile, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import test from 'node:test';
import { rememberLearned } from '../runtime/learning-memory.mjs';
import { botLearns, defaultLearningSettings, learningBatches, learningInterval, LearningService, parseFacts, parseUpdates, validateLearningSettings } from '../server/learning.mjs';

const MINUTE = 60_000, DAY = 24 * 60 * MINUTE, T0 = Date.UTC(2026, 11, 15);
const answer = (items, cursor = '') => ({ content: [{ type: 'text', text: JSON.stringify({ items, cursor }) }] });

async function setup(t, { reply = () => answer([]), distill = async () => ['用户喜欢表格'], agents, tools = ['learning_updates'] } = {}) {
  const dataDir = await mkdtemp(join(tmpdir(), 'rokbot-learning-'));
  t.after(() => rm(dataDir, { recursive: true, force: true }));
  const clock = { now: T0 }, discovered = { count: 0 }, calls = [], models = [], remembered = [];
  const rows = agents ?? [{ id: 'bot-1', name: '招聘', title: 'HR', description: '招人', createdAt: T0 }];
  const make = () => new LearningService({
    dataDir, now: () => clock.now, ownsAgent: id => id !== 'bot-other',
    connectors: {
      store: { data: { connectors: [{ id: 'kb', name: '知识库', enabled: true, tools: tools.map(name => ({ name })), disabledTools: [] }] } },
      mcp: { tools: async () => { discovered.count++; }, call: async (id, name, args) => { calls.push({ id, name, args }); return reply(calls.length); } },
    },
    hostCall: async (method, args) => {
      if (method === 'listAgents') return rows;
      remembered.push(args);
      return { ok: true, added: args.items };
    },
    distill: async (agent, items, known) => { models.push({ agent, items, known }); return distill(agent, items); },
  }).load();
  return { service: await make(), make, clock, calls, models, remembered, discovered, dataDir };
}
const on = (extra = {}) => ({ ...defaultLearningSettings(), enabled: true, connectorId: 'kb', ...extra });

test('default intervals follow the age of the Bot', () => {
  const { tiers } = defaultLearningSettings();
  assert.deepEqual([0, 2.99, 3, 6.99, 7, 400].map(days => learningInterval(tiers, days * DAY)), [30, 30, 120, 120, 360, 360]);
});

test('settings are checked and keep the time learning was switched on', () => {
  const first = validateLearningSettings(on(), undefined, T0);
  assert.equal(first.enabledAt, new Date(T0).toISOString());
  assert.equal(validateLearningSettings({ ...first, scope: 'all' }, first, T0 + DAY).enabledAt, first.enabledAt);
  assert.throws(() => validateLearningSettings(on({ connectorId: '' })), /知识库/);
  assert.throws(() => validateLearningSettings(on({ tiers: [{ untilDays: 7, everyMinutes: 30 }, { untilDays: 3, everyMinutes: 60 }, { untilDays: null, everyMinutes: 60 }] })), /依次增大/);
  assert.throws(() => validateLearningSettings(on({ tiers: [{ untilDays: null, everyMinutes: 1 }] })), /5–10080/);
  assert.throws(() => validateLearningSettings(on({ tiers: [] })), /阶段/);
});

test('only new Bots learn unless all do or the Bot has its own switch', () => {
  const settings = validateLearningSettings(on({ bots: { old: { enabled: true }, off: { enabled: false } } }), undefined, T0);
  const agent = (id, createdAt, more = {}) => ({ id, createdAt, ...more });
  assert.equal(botLearns(settings, agent('new', T0 + 1)), true);
  assert.equal(botLearns(settings, agent('before', T0 - 1)), false);
  assert.equal(botLearns(settings, agent('old', T0 - DAY)), true);
  assert.equal(botLearns(settings, agent('off', T0 + 1)), false);
  assert.equal(botLearns(settings, agent('room', T0 + 1, { isGroup: true })), false);
  assert.equal(botLearns({ ...settings, scope: 'all' }, agent('before', T0 - DAY)), true);
  assert.equal(botLearns({ ...settings, enabled: false }, agent('old', T0)), false);
});

test('visits without news run on schedule and never reach a model', async t => {
  const { service, clock, calls, models, remembered } = await setup(t);
  await service.save(on());
  await service.scan();
  assert.equal(calls.length, 1);
  assert.deepEqual(calls[0].args, { since: '', cursor: '', agent_id: 'bot-1', agent_name: '招聘', role: 'HR\n招人', limit: 40, conversation_agents: ['bot-1'] });
  clock.now += 29 * MINUTE; await service.scan();
  assert.equal(calls.length, 1);
  clock.now += MINUTE; await service.scan();
  assert.equal(calls.length, 2);
  assert.equal(calls[1].args.since, new Date(T0).toISOString());
  clock.now = T0 + 10 * DAY; await service.scan(); await service.scan();
  assert.equal(calls.length, 3, 'missed slots are made up once');
  clock.now += 5 * 60 * MINUTE; await service.scan();
  assert.equal(calls.length, 3);
  assert.equal(models.length + remembered.length, 0);
  assert.deepEqual((await service.overview()).history, []);
});

test('news becomes memories and the position survives a restart', async t => {
  const { service, make, clock, calls, remembered } = await setup(t, { reply: () => answer([{ id: 'a', text: '汇报用表格' }], 'c1') });
  await service.save(on());
  await service.scan();
  assert.deepEqual(remembered, [{ action: 'rokbot.learning.remember', agentId: 'bot-1', items: ['用户喜欢表格'] }]);
  const again = await make();
  clock.now += MINUTE; await again.scan();
  assert.equal(calls.length, 1, 'a restart does not repeat the visit');
  clock.now += 30 * MINUTE; await again.scan();
  assert.equal(calls[1].args.cursor, 'c1');
  const view = await again.overview();
  assert.equal(view.bots[0].learned, 2);
  assert.deepEqual(view.history[0].learned, ['用户喜欢表格']);
});

test('a failed visit keeps its position and waits for the next slot', async t => {
  let broken = true;
  const { service, clock, calls, remembered } = await setup(t, {
    reply: () => answer([{ id: 'a', text: '内容' }], 'c1'), distill: async () => { if (broken) throw new Error('模型超时'); return ['事实']; } });
  await service.save(on());
  await service.scan(); await service.scan();
  assert.equal(calls.length, 1);
  assert.equal((await service.overview()).history[0].error, '模型超时');
  broken = false; clock.now += 30 * MINUTE; await service.scan();
  assert.deepEqual([calls[1].args.since, calls[1].args.cursor], ['', '']);
  assert.equal(remembered.length, 1);
});

test('nothing is requested without the tool, and other users\' Bots are left out', async t => {
  const missing = await setup(t, { tools: ['search_knowledge'] });
  await missing.service.save(on());
  await missing.service.scan(); await missing.service.scan();
  assert.equal(missing.discovered.count, 1, 'the tool list is read again at most hourly');
  missing.clock.now += 60 * MINUTE; await missing.service.scan();
  assert.equal(missing.discovered.count, 2);
  assert.equal(missing.calls.length, 0);
  assert.equal((await missing.service.overview()).problem, 'no-tool');
  const shared = await setup(t, { agents: [{ id: 'bot-other', name: 'x', createdAt: T0 }, { id: 'bot-2', name: 'y', title: 'HR', createdAt: T0 }] });
  await shared.service.save(on({ scope: 'all' }));
  await shared.service.scan();
  assert.deepEqual(shared.calls.map(call => call.args.agent_id), ['bot-2']);
  await assert.rejects(shared.service.save(on({ connectorId: 'gone' })), /不存在/);
});

test('answers of the knowledge base and the model are read strictly', () => {
  assert.deepEqual(parseUpdates(answer([{ id: 1, text: ' x ' }, { id: 1, text: 'twice' }, { text: '' }])).items.map(item => item.text), ['x']);
  assert.equal(parseUpdates({ structuredContent: { items: [], cursor: 'c' } }).cursor, 'c');
  assert.throws(() => parseUpdates({ content: [{ type: 'text', text: '没有更新' }] }), /格式/);
  assert.throws(() => parseUpdates({ isError: true, content: [{ type: 'text', text: '坏了' }] }), /坏了/);
  assert.deepEqual(parseFacts('```json\n["a", "a", 3, " b "]\n```'), ['a', 'b']);
  assert.deepEqual(parseFacts('[]'), []);
  assert.equal(parseFacts('没有'), null);
  const items = Array.from({ length: 40 }, (_, i) => ({ id: String(i), text: 'x'.repeat(4000) }));
  assert.deepEqual(learningBatches(items).map(batch => batch.length), [10, 10, 10, 10]);
  assert.deepEqual(learningBatches(items).flat(), items, 'nothing is skipped');
});

test('learned facts are added once to the memory of an existing Bot', () => {
  const stored = [{ content: '用户喜欢表格。' }];
  const host = { transcript: { listAgentsSync: () => [{ id: 'bot-1' }, { id: 'room', isGroup: true }] },
    requireHostExtensions: () => ({ api: () => ({ options: { agentsRootDir: '/agents' },
      createAgentStore: dir => ({ dir, listMemories: () => stored, addMemory: (content, at, kind, from) => stored.push({ content, at, kind, from, dir }) }) }) }) };
  assert.deepEqual(rememberLearned(host, { agentId: 'bot-1', items: ['用户喜欢表格', '周一开会', '周一开会。', 5] }, T0).added, ['周一开会']);
  assert.deepEqual(stored[1], { content: '周一开会', at: T0, kind: 'log', from: 'agent', dir: '/agents/bot-1' });
  assert.throws(() => rememberLearned(host, { agentId: 'room', items: [] }), /not found/);
  assert.throws(() => rememberLearned(host, { agentId: '../x', items: [] }), /Invalid/);
});

test('state files hold no knowledge base content beyond what was learned', async t => {
  const { service, dataDir } = await setup(t, { reply: () => answer([{ id: 'a', text: '原文不落盘' }]) });
  await service.save(on());
  await service.scan();
  assert.doesNotMatch(await readFile(join(dataDir, 'learning-state.json'), 'utf8'), /原文不落盘/);
});

test('a Bot without a title or description waits until it has one', async t => {
  const agents = [{ id: 'bot-1', name: '新 Bot', title: '', description: '', createdAt: T0 }];
  const { service, calls } = await setup(t, { agents, reply: () => answer([{ id: '1', text: '新制度' }]) });
  await service.save(on({ scope: 'all' }));
  await service.scan();
  assert.equal(calls.length, 0);
  const [bot] = (await service.overview()).bots;
  assert.deepEqual([bot.learns, bot.hasRole, bot.nextAt], [true, false, null]);
  agents[0].title = '财务分析师';
  await service.scan();
  assert.equal(calls.length, 1);
});

test('only conversations of the owner are asked for, and known facts go along', async t => {
  const agents = [{ id: 'bot-1', name: '招聘', title: 'HR', createdAt: T0 }, { id: 'room', name: '群', isGroup: true, createdAt: T0 }, { id: 'bot-other', name: '别人的', title: 'x', createdAt: T0 }];
  const { service, calls, models, clock } = await setup(t, { agents, reply: count => answer([{ id: String(count), text: `内容 ${count}` }]) });
  await service.save(on({ scope: 'all' }));
  await service.scan();
  assert.deepEqual(calls[0].args.conversation_agents, ['bot-1', 'room']);
  assert.deepEqual(models[0].known, []);
  clock.now += 31 * MINUTE;
  await service.scan();
  assert.deepEqual(models[1].known, ['用户喜欢表格']);
});

test('opening the page finds the tool of a knowledge base that was just added or updated', async t => {
  const { service } = await setup(t, { tools: [] });
  const [row] = service.connectors.store.data.connectors;
  service.connectors.mcp.tools = async () => { row.tools = [{ name: 'learning_updates' }]; };
  await service.save(on());
  assert.equal((await service.overview()).problem, '');
});
