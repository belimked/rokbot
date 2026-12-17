import assert from 'node:assert/strict';
import { mkdtemp, readFile, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import test from 'node:test';
import { Experts } from '../server/experts.mjs';
import { expertRecipe } from '../runtime/expert-recipe.mjs';

const DESIGNER = '11111111-1111-4111-8111-111111111111', CLERK = '22222222-2222-4222-8222-222222222222', ROOM = '33333333-3333-4333-8333-333333333333';
const REQUEST = 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa', OTHER = 'bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb';
const ALICE = { userId: 'alice', tenantId: 'default' }, BOB = { userId: 'bob', tenantId: 'default' };
const recipe = (overrides = {}) => ({ profile: { name: '老张', title: '平面设计师', description: '做海报和主图', avatarShape: 'cube', avatarColor: 'blue' },
  memory: [{ kind: 'log', content: '海报默认用 A3 竖版' }], skills: [{ name: '出主图', description: '出主图', content: '先问尺寸，再出三版。' }],
  routines: [{ name: '周一汇总', slug: 'routine-1', description: '周一汇总', content: '汇总上周的图', schedule: '0 9 * * 1' }], plugins: [], ...overrides });

async function service(t, { read = () => ({ recipe: recipe() }), fail = null, dataDir = null, allow } = {}) {
  dataDir ??= await mkdtemp(join(tmpdir(), 'experts-'));
  t.after(() => rm(dataDir, { recursive: true, force: true }));
  const calls = [], owners = new Map(), agents = [{ id: DESIGNER, name: '老张', title: '平面设计师', avatarShape: 'cube', avatarColor: 'blue' }, { id: CLERK, name: '小李', title: '文员' }, { id: ROOM, name: '群', isGroup: true }];
  const hostCall = async (method, args) => {
    calls.push([method, args]);
    if (method === 'listAgents') return agents;
    if (method === 'localApplicationRpc' && args.action === 'rokbot.experts.recipe') return read(args);
    if (method === 'importLocalSharedBot') {
      if (fail) throw fail;
      agents.push({ id: args.agentId, name: args.recipe.profile.name });
      return { agent: { id: args.agentId, name: args.recipe.profile.name }, imported: true };
    }
    if (method === 'deleteAgents') return {};
    throw new Error(`unexpected ${method}`);
  };
  const experts = await new Experts({ dataDir, hostCall, allow, assign: async (id, user) => { owners.set(id, user.userId); }, release: async id => { owners.delete(id); } }).load();
  return Object.assign(experts, { calls, owners, agents, dataDir, hostCall });
}
const offer = experts => experts.save({ items: [{ agentId: DESIGNER, name: '平面设计师', summary: '帮你做海报、主图和详情页', enabled: true }] });

test('the administrator chooses experts; users see a name and one line, never the Bot behind it', async t => {
  const experts = await service(t);
  assert.deepEqual((await experts.list()).items, []);
  const saved = await offer(experts);
  assert.deepEqual(saved.agents.map(agent => [agent.name, agent.expert]), [['老张', true], ['小李', false]]);
  const { items } = await experts.list();
  assert.deepEqual(Object.keys(items[0]).sort(), ['avatarColor', 'avatarShape', 'id', 'name', 'summary']);
  assert.match(items[0].id, /^[a-f0-9]{16}$/);
  assert.ok(!JSON.stringify(items).includes(DESIGNER) && !JSON.stringify(items).includes('老张'));
  // Saving again keeps the ID that clients may already show.
  await offer(experts);
  assert.equal((await experts.list()).items[0].id, items[0].id);
  // An expert whose Bot is gone is not offered.
  experts.agents.splice(0, 1);
  assert.deepEqual((await experts.list()).items, []);
});

test('an expert needs a Bot that exists, a name and one line of what it does', async t => {
  const experts = await service(t), item = { agentId: DESIGNER, name: '平面设计师', summary: '做海报', enabled: true };
  for (const bad of [{ ...item, name: ' ' }, { ...item, summary: '' }, { ...item, name: '字'.repeat(21) }, { ...item, summary: '字'.repeat(61) },
    { ...item, agentId: ROOM }, { ...item, agentId: 'gone' }, { ...item, enabled: 'yes' }]) await assert.rejects(experts.save({ items: [bad] }), { status: 400 });
  await assert.rejects(experts.save({ items: [item, item] }), { status: 400 });
  await assert.rejects(experts.save({}), { status: 400 });
  // Switched off with its words kept; switched off and empty is simply not stored.
  const saved = await experts.save({ items: [{ ...item, enabled: false }, { agentId: CLERK, name: '', summary: '', enabled: false }] });
  assert.deepEqual(saved.items, [{ ...item, enabled: false }]);
  assert.deepEqual((await experts.list()).items, []);
});

test('using an expert makes a Bot of the caller with the expert name, and a repeated click answers the same', async t => {
  const experts = await service(t);
  await offer(experts);
  const [{ id }] = (await experts.list()).items;
  const [first, same] = await Promise.all([experts.use(ALICE, id, { requestId: REQUEST }), experts.use(ALICE, id, { requestId: REQUEST })]);
  assert.deepEqual(first, same);
  assert.equal(first.name, '平面设计师');
  assert.equal(experts.owners.get(first.agentId), 'alice');
  const imports = experts.calls.filter(([method]) => method === 'importLocalSharedBot');
  assert.equal(imports.length, 1);
  const sent = imports[0][1];
  assert.match(sent.digest, /^[a-f0-9]{64}$/);
  assert.deepEqual(Object.keys(sent.recipe).sort(), ['memory', 'plugins', 'profile', 'routines', 'skills']);
  assert.equal(sent.recipe.routines[0].isEnabled, false);
  // After a restart the finished request is still answered without another copy.
  const again = await service(t, { dataDir: experts.dataDir });
  assert.deepEqual(await again.use(ALICE, id, { requestId: REQUEST }), first);
  assert.equal(again.calls.filter(([method]) => method === 'importLocalSharedBot').length, 0);
  // Someone else cannot ride on that request, and gets a Bot of their own with a new one.
  await assert.rejects(again.use(BOB, id, { requestId: REQUEST }), { status: 409 });
  const second = await again.use(BOB, id, { requestId: OTHER });
  assert.notEqual(second.agentId, first.agentId);
  assert.equal(again.owners.get(second.agentId), 'bob');
  // Nothing of what was copied stays in the settings file.
  assert.ok(!(await readFile(join(experts.dataDir, 'experts.json'), 'utf8')).includes('A3'));
});

test('only what the allowlist names is copied; anything that looks like a key stops the copy', async t => {
  const leaky = await service(t, { read: () => ({ recipe: { ...recipe(), transcript: [{ text: '昨天的对话' }], secrets: [{ name: 'TOKEN', value: 'x' }], executionConfig: { image: 'x' },
    profile: { ...recipe().profile, model: 'big', systemPrompt: '内部' } } }) });
  await offer(leaky);
  const [{ id }] = (await leaky.list()).items;
  await leaky.use(ALICE, id, { requestId: REQUEST });
  const sent = JSON.stringify(leaky.calls.find(([method]) => method === 'importLocalSharedBot')[1]);
  for (const word of ['昨天的对话', 'TOKEN', 'executionConfig', 'systemPrompt', '老张']) assert.ok(!sent.includes(word), word);

  const keyed = await service(t, { read: () => ({ recipe: recipe({ memory: [{ kind: 'log', content: `接口密钥 sk-${'a'.repeat(30)}` }] }) }) });
  await offer(keyed);
  const [expert] = (await keyed.list()).items;
  await assert.rejects(keyed.use(ALICE, expert.id, { requestId: REQUEST }), { status: 409, message: /联系管理员/ });
  assert.equal(keyed.calls.filter(([method]) => method === 'importLocalSharedBot').length, 0);
  assert.equal(keyed.owners.size, 0);
});

test('a copy that fails leaves no Bot, no owner and no request behind', async t => {
  const experts = await service(t, { fail: Object.assign(new Error('Skill could not be imported'), { status: 422 }) });
  await offer(experts);
  const [{ id }] = (await experts.list()).items;
  await assert.rejects(experts.use(ALICE, id, { requestId: REQUEST }), /Skill could not be imported/);
  assert.equal(experts.owners.size, 0);
  assert.equal(experts.calls.filter(([method]) => method === 'deleteAgents').length, 1);
  assert.deepEqual(JSON.parse(await readFile(join(experts.dataDir, 'experts.json'), 'utf8')).uses, []);
});

test('an account that may not add Bots cannot use an expert; bad IDs are refused', async t => {
  const experts = await service(t, { allow: user => { if (user.userId === 'bob') throw Object.assign(new Error('no'), { status: 403 }); } });
  await offer(experts);
  const [{ id }] = (await experts.list()).items;
  await assert.rejects(experts.use(BOB, id, { requestId: REQUEST }), { status: 403 });
  assert.equal(experts.calls.filter(([method]) => method === 'importLocalSharedBot').length, 0);
  await assert.rejects(async () => experts.use(ALICE, DESIGNER, { requestId: REQUEST }), { status: 404 });
  await assert.rejects(async () => experts.use(ALICE, '0'.repeat(16), { requestId: REQUEST }), { status: 404 });
  await assert.rejects(async () => experts.use(ALICE, id, { requestId: 'again' }), { status: 400 });
  // Switched off after the client listed it.
  await experts.save({ items: [{ agentId: DESIGNER, name: '平面设计师', summary: '做海报', enabled: false }] });
  await assert.rejects(experts.use(ALICE, id, { requestId: OTHER }), { status: 404 });
});

test('the runtime reads duties, memories, own skills and routines of a Bot, and nothing else', async () => {
  const closed = [];
  const host = {
    transcript: {
      listAgentsSync: () => [{ id: DESIGNER, name: '老张', title: '平面设计师', description: '做海报和主图', avatarShape: 'cube', avatarColor: 'blue', model: 'big', machineId: 'pc-1' }, { id: ROOM, name: '群', isGroup: true }],
      getAgentWorkflows: async () => [{ id: 'w1', name: '出主图', description: '', body: '先问尺寸', source: 'agent' }, { id: 'w2', name: '应用自带', body: 'x', source: 'managed' }, { id: 'w3', name: '空的', body: ' ', source: 'agent' }],
      getAgentAutomations: async () => [{ id: 'r1', name: '周一 汇总!', prompt: '汇总上周的图', trigger: { type: 'cron', schedule: '0 9 * * 1' }, isEnabled: true, webhookSecret: 'hidden' }, { id: 'r2', name: '收到通知', prompt: '看一下', trigger: { type: 'webhook' } }],
    },
    requireHostExtensions: () => ({ api: () => ({ options: { agentsRootDir: '/agents' }, createAgentStore: dir => ({ dir,
      listMemories: () => [{ content: '旧的', createdAt: Date.UTC(2026, 0, 2), kind: 'log' }, { content: '用户叫王姐', createdAt: Date.UTC(2026, 1, 3), kind: 'profile', via: 'agent' }, { content: '  ' }],
      setOnChange: value => closed.push(value) }) }) }),
  };
  const { recipe: read } = await expertRecipe(host, { agentId: DESIGNER });
  assert.deepEqual(read.profile, { name: '老张', title: '平面设计师', description: '做海报和主图', avatarShape: 'cube', avatarColor: 'blue' });
  assert.deepEqual(read.skills, [{ name: '出主图', description: '出主图', content: '先问尺寸' }]);
  assert.deepEqual(read.routines.map(({ name, schedule, slug }) => [name, schedule, /^[a-z][a-z0-9-]{0,63}$/.test(slug)]), [['周一 汇总!', '0 9 * * 1', true], ['收到通知', undefined, true]]);
  assert.deepEqual(read.memory, [{ kind: 'log', createdAt: '2026-01-02', content: '旧的' }, { kind: 'profile', createdAt: '2026-02-03', content: '用户叫王姐' }]);
  assert.ok(!/hidden|pc-1|big/.test(JSON.stringify(read)));
  assert.deepEqual(closed, [undefined]);
  await assert.rejects(expertRecipe(host, { agentId: ROOM }), /not found/);
  await assert.rejects(expertRecipe(host, { agentId: '../x' }), /Invalid/);
});
