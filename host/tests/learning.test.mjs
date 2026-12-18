// Regular learning: schedule by Bot age, no model call without news, failures that repeat the same
// question, who learns, what reaches the memory, and the admin API.
import assert from 'node:assert/strict';
import { mkdtemp, readFile, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import test from 'node:test';
import { rememberLearned } from '../runtime/learning-memory.mjs';
import { botLearns, defaultLearningConnector, defaultLearningSettings, learningBatches, learningInterval, learningMessages, LearningService, parseFacts, parseUpdates, validateLearningSettings } from '../server/learning.mjs';

const MINUTE = 60_000, DAY = 24 * 60 * MINUTE, T0 = Date.UTC(2026, 11, 15);
const answer = (items, cursor = '') => ({ content: [{ type: 'text', text: JSON.stringify({ items, cursor }) }] });

async function setup(t, { reply = () => answer([]), distill = async () => ['用户喜欢表格'], agents, tools = ['learning_updates'], onAsk = () => ({ ok: true }) } = {}) {
  const dataDir = await mkdtemp(join(tmpdir(), 'rokbot-learning-'));
  t.after(() => rm(dataDir, { recursive: true, force: true }));
  const clock = { now: T0 }, discovered = { count: 0 }, calls = [], models = [], remembered = [], asks = [];
  const rows = agents ?? [{ id: 'bot-1', name: '招聘', title: 'HR', description: '招人', createdAt: T0 }];
  const make = () => new LearningService({
    dataDir, now: () => clock.now, ownsAgent: id => id !== 'bot-other',
    connectors: {
      store: { data: { connectors: [{ id: 'kb', name: '知识库', enabled: true, tools: tools.map(name => ({ name })), disabledTools: [] }] } },
      mcp: { tools: async () => { discovered.count++; }, call: async (id, name, args) => { calls.push({ id, name, args }); return reply(calls.length); } },
    },
    hostCall: async (method, args) => {
      if (method === 'listAgents') return rows;
      if (args.action === 'rokbot.learning.ask-duties') { asks.push(args); return onAsk(args); }
      remembered.push(args);
      return { ok: true, added: args.items };
    },
    distill: async (agent, items, known) => { models.push({ agent, items, known }); return distill(agent, items); },
  }).load();
  return { service: await make(), make, clock, calls, models, remembered, asks, discovered, dataDir };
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
  const shared = await setup(t, { agents: [{ id: 'bot-other', name: 'x', createdAt: T0 }, { id: 'bot-2', name: 'y', title: 'HR', description: '做事', createdAt: T0 }] });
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
  const pick = (duty, fact, use = '分拣时') => ({ duty, use, fact }), duties = ['分拣', '装车'];
  assert.deepEqual(parseFacts(`\`\`\`json\n${JSON.stringify([pick(1, 'a'), pick(2, 'a'), 3, pick(2, ' b ')])}\n\`\`\``, duties), ['a', 'b']);
  assert.deepEqual(parseFacts(JSON.stringify(['只有事实', pick(0, '无'), pick(3, '没有这条职责'), pick('1', '不是编号'), pick(1, '说不出用处', ' ')]), duties), [], 'a fact has to serve a duty');
  assert.deepEqual(parseFacts(`资料 1：无\n资料 [2]：1\n结果：${JSON.stringify([pick(1, 'a')])}`, duties), ['a'], 'the matching lines before the result are not read');
  assert.deepEqual(parseFacts('[]', duties), []);
  assert.equal(parseFacts('没有', duties), null);
  const items = Array.from({ length: 40 }, (_, i) => ({ id: String(i), text: 'x'.repeat(4000) }));
  assert.deepEqual(learningBatches(items).map(batch => batch.length), [5, 5, 5, 5, 5, 5, 5, 5]);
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

test('a Bot waits until its duties are written, a title is not enough', async t => {
  const agents = [{ id: 'bot-1', name: '新 Bot', title: '财务分析师', description: '', createdAt: T0 }];
  const { service, calls } = await setup(t, { agents, reply: () => answer([{ id: '1', text: '新制度' }]) });
  await service.save(on({ scope: 'all' }));
  await service.scan();
  assert.equal(calls.length, 0);
  const [bot] = (await service.overview()).bots;
  assert.deepEqual([bot.learns, bot.hasRole, bot.nextAt], [true, false, null]);
  agents[0].description = '编制月度报表';
  await service.scan();
  assert.equal(calls.length, 1);
});

test('only conversations of the owner are asked for, and known facts go along', async t => {
  const agents = [{ id: 'bot-1', name: '招聘', title: 'HR', description: '招人', createdAt: T0 }, { id: 'room', name: '群', isGroup: true, createdAt: T0 }, { id: 'bot-other', name: '别人的', title: 'x', createdAt: T0 }];
  const { service, calls, models, clock } = await setup(t, { agents, reply: count => answer([{ id: String(count), text: `内容 ${count}` }]) });
  await service.save(on({ scope: 'all' }));
  await service.scan();
  assert.deepEqual(calls[0].args.conversation_agents, ['bot-1', 'room']);
  assert.deepEqual(models[0].known, []);
  clock.now += 31 * MINUTE;
  await service.scan();
  assert.deepEqual(models[1].known, ['用户喜欢表格']);
});

test('new duties look at the whole knowledge base again', async t => {
  const agents = [{ id: 'bot-1', name: '小王', title: '分拣员', description: '分拣', createdAt: T0 }];
  const { service, calls, models, clock } = await setup(t, { agents, reply: count => answer([{ id: String(count), text: '内容' }], `c${count}`) });
  await service.save(on());
  await service.scan(); clock.now += 31 * MINUTE; await service.scan();
  assert.equal(calls[1].args.cursor, 'c1');
  agents[0].description = '分拣\n装车';
  clock.now += 31 * MINUTE; await service.scan();
  assert.deepEqual([calls[2].args.cursor, calls[2].args.since], ['', '']);
  assert.deepEqual(models[2].known, ['用户喜欢表格', '用户喜欢表格'], 'what it knows goes along');
  clock.now += 31 * MINUTE; await service.scan();
  assert.equal(calls[3].args.cursor, 'c3');
});

test('a request numbers the duties and leaves the name out', () => {
  const [system, user] = learningMessages({ name: '市场部小王', title: '快递分拣员', description: '分拣快件\n\n 核对件数 ' }, [{ title: 't', source: 's', text: '内容' }], ['旧']);
  assert.match(user.content, /岗位：快递分拣员\n职责：\n1\. 分拣快件\n2\. 核对件数\n/);
  assert.doesNotMatch(user.content + system.content, /市场部/);
});

test('opening the page finds the tool of a knowledge base that was just added or updated', async t => {
  const { service } = await setup(t, { tools: [] });
  const [row] = service.connectors.store.data.connectors;
  service.connectors.mcp.tools = async () => { row.tools = [{ name: 'learning_updates' }]; };
  await service.save(on());
  assert.equal((await service.overview()).problem, '');
});

test('a Bot without duties asks its user twice at most, one Bot per scan', async t => {
  const agents = ['bot-1', 'bot-2', 'bot-3'].map(id => ({ id, name: id, title: '销售', description: '', createdAt: T0 }));
  agents[2].description = '开发海外客户，回复询盘，跟进报价、样品和订单进度。';
  const { service, make, clock, asks } = await setup(t, { agents });
  await service.save(on());
  await service.scan(); await service.scan(); await service.scan();
  assert.deepEqual(asks.map(ask => [ask.agentId, ask.manual]), [['bot-1', false], ['bot-2', false]]);
  const again = await make();
  clock.now += 3 * DAY; await again.scan(); await again.scan(); await again.scan();
  assert.equal(asks.length, 4, 'a restart keeps the count');
  clock.now += 30 * DAY; await again.scan(); await again.scan();
  assert.equal(asks.length, 4);
  const { bots } = await again.overview();
  assert.deepEqual(bots.map(bot => [bot.needsDuties, bot.askedAt !== null]), [[true, true], [true, true], [false, false]]);
});

test('a Bot that cannot ask now is tried again later', async t => {
  let ok = false;
  const { service, asks } = await setup(t, { agents: [{ id: 'bot-1', name: 'x', description: '', createdAt: T0 }], onAsk: () => ({ ok, reason: 'recent' }) });
  await service.save(on());
  await service.scan(); ok = true; await service.scan(); await service.scan();
  assert.equal(asks.length, 2);
});

test('until settings are saved, learning is on with the knowledge base for Bots added from then on', async t => {
  const { service, make, clock, calls } = await setup(t, { agents: [
    { id: 'old', name: '旧', title: 'HR', description: '招人', createdAt: T0 - DAY },
    { id: 'new', name: '新', title: 'HR', description: '招人', createdAt: T0 + MINUTE }] });
  const { settings } = await service.overview();
  assert.equal(settings.enabled, true);
  assert.equal(settings.connectorId, 'kb');
  assert.equal(settings.scope, 'new');
  clock.now = T0 + 2 * MINUTE;
  await service.scan();
  assert.deepEqual(calls.map(call => call.args.agent_id), ['new']);
  // "Off" is kept once saved, also after a restart.
  await service.save({ ...settings, enabled: false });
  const again = await make();
  await again.overview();
  assert.equal(again.settings.enabled, false);
});

test('the default knowledge base is the one with the update tool, then one named so', () => {
  const rows = [{ id: 'a', name: '爬虫', enabled: true, tools: [] }, { id: 'b', name: '知识库', enabled: true, tools: [] }, { id: 'c', name: '资料', enabled: true, tools: [{ name: 'learning_updates' }] }];
  assert.equal(defaultLearningConnector(rows).id, 'c');
  assert.equal(defaultLearningConnector(rows.slice(0, 2)).id, 'b');
  assert.equal(defaultLearningConnector([{ ...rows[1], enabled: false }]), undefined);
});
