import assert from 'node:assert/strict';
import { mkdtemp, readFile, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import test from 'node:test';
import { SystemAssistants, systemAssistantRecipe } from '../server/system-assistant.mjs';
import {
  SYSTEM_ASSISTANT_DIRECTIVE, SYSTEM_ASSISTANT_FILE, SYSTEM_ASSISTANT_PAST_DESCRIPTIONS, SYSTEM_ASSISTANT_PROFILE, changesSystemAssistantProfile,
} from '../server/system-assistant-profile.mjs';
import {
  SEARCH_HELP_TOOL_NAME, createSearchHelpTool, formatHelpResults, installSystemAssistantGuard, isSystemAssistant,
  systemAssistantDirectiveFor, systemAssistantToolsFor, withPromptAgent, currentPromptAgent,
} from '../runtime/system-assistant.mjs';
import { installLocalPromptPolicy } from '../runtime/prompt-runtime.mjs';

const USERS = [
  { id: 'default', tenantId: 'default', username: 'admin', role: 'admin', disabled: false },
  { id: 'bob', tenantId: 'default', username: 'bob', role: 'member', disabled: false },
  { id: 'carol', tenantId: 'default', username: 'carol', role: 'member', disabled: true },
];

async function service(t, { enabled = true, users = USERS, fail = null } = {}) {
  const dataDir = await mkdtemp(join(tmpdir(), 'system-assistant-'));
  t.after(() => rm(dataDir, { recursive: true, force: true }));
  const agents = [{ id: 'other-bot', name: '小李' }], calls = [], owners = new Map(), log = [];
  const hostCall = async (method, args) => {
    calls.push([method, args]);
    if (method === 'listAgents') return agents.map(agent => ({ ...agent }));
    if (method === 'importLocalSharedBot') {
      if (fail?.(args)) throw new Error('import failed');
      agents.push({ id: args.agentId, ...args.recipe.profile });
      return { agent: { id: args.agentId, name: args.recipe.profile.name }, imported: true };
    }
    if (method === 'deleteAgents') { for (const id of args.ids) { const at = agents.findIndex(agent => agent.id === id); if (at >= 0) agents.splice(at, 1); } return {}; }
    if (method === 'updateAgent') { const agent = agents.find(item => item.id === args.id); if (agent) Object.assign(agent, args.profile); return { id: args.id }; }
    throw new Error(`unexpected ${method}`);
  };
  const list = [...users];
  const assistants = await new SystemAssistants({ dataDir, hostCall, enabled: () => enabled, users: () => list,
    assign: async (id, user) => { owners.set(id, user.id); }, release: async id => { owners.delete(id); },
    log: line => log.push(line) }).load();
  return Object.assign(assistants, { dataDir, agents, calls, owners, list, logLines: log });
}

test('every enabled account gets exactly one 系统助手, made with the fixed profile and its owner on record first', async t => {
  const assistants = await service(t);
  await assistants.reconcile();
  const map = JSON.parse(await readFile(join(assistants.dataDir, SYSTEM_ASSISTANT_FILE), 'utf8'));
  assert.deepEqual(Object.keys(map.users).sort(), ['bob', 'default']);
  for (const [userId, record] of Object.entries(map.users)) {
    assert.equal(assistants.owners.get(record.agentId), userId);
    const agent = assistants.agents.find(item => item.id === record.agentId);
    assert.equal(agent.name, '系统助手');
    assert.equal(agent.title, '系统助手');
    assert.equal(agent.avatarShape, SYSTEM_ASSISTANT_PROFILE.avatarShape);
    assert.equal(agent.avatarColor, SYSTEM_ASSISTANT_PROFILE.avatarColor);
  }
  // Owner first, then the import.
  const importCall = assistants.calls.find(([method]) => method === 'importLocalSharedBot');
  assert.deepEqual(importCall[1].recipe, systemAssistantRecipe());
  assert.match(importCall[1].digest, /^[a-f0-9]{64}$/);
  // A second check makes nothing new.
  const before = assistants.calls.filter(([method]) => method === 'importLocalSharedBot').length;
  await assistants.reconcile();
  assert.equal(assistants.calls.filter(([method]) => method === 'importLocalSharedBot').length, before);
  assert.equal(assistants.ids().size, 2);
});

test('a missing one is made again, a new account gets one, a gone account is dropped from the map', async t => {
  const assistants = await service(t);
  await assistants.reconcile();
  const bobs = assistants.agentFor('bob');
  assistants.agents.splice(assistants.agents.findIndex(agent => agent.id === bobs), 1);
  assistants.list.push({ id: 'dave', tenantId: 'default', disabled: false });
  await assistants.reconcile();
  assert.notEqual(assistants.agentFor('bob'), bobs);
  assert.ok(assistants.agents.some(agent => agent.id === assistants.agentFor('bob')));
  assert.equal(assistants.owners.has(bobs), false, 'the owner record of the lost one is released');
  assert.ok(assistants.agentFor('dave'));
  assistants.list.splice(assistants.list.findIndex(user => user.id === 'dave'), 1);
  await assistants.reconcile();
  assert.equal(assistants.agentFor('dave'), null);
  await assistants.forget('bob');
  assert.equal(assistants.agentFor('bob'), null);
});

test('nothing is made without the help center, and a failed import leaves nothing behind', async t => {
  const off = await service(t, { enabled: false });
  await off.reconcile();
  assert.deepEqual(off.calls, []);
  assert.equal(off.ids().size, 0);

  const broken = await service(t, { fail: () => true });
  await broken.reconcile();
  assert.equal(broken.ids().size, 0);
  assert.equal(broken.owners.size, 0);
  assert.ok(broken.calls.some(([method]) => method === 'deleteAgents'));
  assert.ok(broken.logLines.some(line => /could not make one/.test(line)));
});

test('the Host refuses deleting a system assistant and changing its name, title or duties', async t => {
  const assistants = await service(t);
  await assistants.reconcile();
  const id = assistants.agentFor('bob');
  assert.throws(() => assistants.guardRpc('deleteAgents', { ids: ['other-bot', id] }), { status: 403, message: '系统助手不能删除' });
  assert.throws(() => assistants.guardRpc('deleteAgent', { id }), { status: 403, message: '系统助手不能删除' });
  for (const profile of [{ name: '小助手' }, { title: '客服' }, { description: '随便聊' }, { avatarColor: 'red' }])
    assert.throws(() => assistants.guardRpc('updateAgent', { id, profile }), { status: 403 });
  // Saving the same profile back, or other Bots, pass.
  assistants.guardRpc('updateAgent', { id, profile: { name: ' 系统助手 ', title: '系统助手' } });
  assistants.guardRpc('deleteAgents', { ids: ['other-bot'] });
  assistants.guardRpc('updateAgent', { id: 'other-bot', profile: { name: 'x' } });
  assert.equal(changesSystemAssistantProfile({ notify: true }), false);
  // Each refusal saves the fixed profile again after a moment (the interface already shows the
  // new name or no Bot); calls that pass save nothing.
  const restored = () => assistants.calls.filter(([method]) => method === 'updateAgent');
  assert.equal(restored().length, 0, 'not before the refusal has been answered');
  await new Promise(resolve => setTimeout(resolve, 400));
  assert.equal(restored().length, 6);
  for (const [, args] of restored()) assert.deepEqual(args, { id, profile: { ...SYSTEM_ASSISTANT_PROFILE } });
});

test('the runtime guard refuses at the agent lifecycle, for every caller', async t => {
  const dataDir = await mkdtemp(join(tmpdir(), 'system-assistant-guard-'));
  t.after(() => rm(dataDir, { recursive: true, force: true }));
  await writeFile(join(dataDir, SYSTEM_ASSISTANT_FILE), JSON.stringify({ version: 1, users: { bob: { agentId: 'helper-1' } } }));
  assert.equal(isSystemAssistant('helper-1', dataDir), true);
  assert.equal(isSystemAssistant('other', dataDir), false);
  const seen = [], resent = [];
  class AgentLifecycle {
    constructor() {
      this.tm = { roster: { emitAgents: async () => { resent.push('all'); }, emitAgentUpdate: async id => { resent.push(id); } } };
    }
    async deleteAgents(ids) { seen.push(['deleteAgents', ids]); return ids; }
    async deleteAgent(id) { return this.deleteAgents([id]); }
    async updateAgent(id, profile) { seen.push(['updateAgent', id, profile]); return { id }; }
  }
  AgentLifecycle.prototype.deleteAgents.__rokbotRunnerEvict = true;
  assert.equal(installSystemAssistantGuard(AgentLifecycle, { isProtected: id => isSystemAssistant(id, dataDir) }), true);
  assert.equal(installSystemAssistantGuard(AgentLifecycle), false, 'installed once');
  assert.equal(AgentLifecycle.prototype.deleteAgents.__rokbotRunnerEvict, true, 'markers of other patches stay');
  const life = new AgentLifecycle();
  await assert.rejects(life.deleteAgents(['x', 'helper-1']), { message: '系统助手不能删除' });
  await assert.rejects(life.deleteAgent('helper-1'), { message: '系统助手不能删除' });
  await assert.rejects(life.updateAgent('helper-1', { description: '别的' }), /固定/);
  // The interface already shows the new name or no Bot, and the roster does not send an unchanged
  // row again: each refusal sends the whole roster.
  assert.deepEqual(resent, ['all', 'all', 'all']);
  // A change that goes through (the server saving the fixed profile again) sends it too.
  await life.updateAgent('helper-1', { avatarShape: SYSTEM_ASSISTANT_PROFILE.avatarShape });
  assert.equal(resent.length, 4);
  await life.deleteAgents(['x']);
  await life.updateAgent('other', { name: '别的' });
  assert.deepEqual(seen.map(item => item[0]), ['updateAgent', 'deleteAgents', 'updateAgent']);
  assert.equal(resent.length, 4, 'other Bots are left to the roster');
  // Sending the roster cannot fail or hold up the refusal.
  life.tm.roster.emitAgents = () => { throw new Error('closed'); };
  await assert.rejects(life.updateAgent('helper-1', { name: '改名' }), /固定/);
  life.tm.roster.emitAgents = () => new Promise(() => {});
  await assert.rejects(life.deleteAgent('helper-1'), { message: '系统助手不能删除' });
  // Taken off the map (the account's data is being cleared): the removal goes through.
  await writeFile(join(dataDir, SYSTEM_ASSISTANT_FILE), JSON.stringify({ version: 1, users: {} }) + ' ');
  await life.deleteAgent('helper-1');
  assert.deepEqual(seen.at(-1), ['deleteAgents', ['helper-1']]);
});

test('a system assistant made with an older description gets today\'s fixed profile, and old saves are not edits', async t => {
  const [old] = SYSTEM_ASSISTANT_PAST_DESCRIPTIONS;
  assert.notEqual(old, SYSTEM_ASSISTANT_PROFILE.description);
  const assistants = await service(t);
  await assistants.reconcile();
  const id = assistants.agentFor('bob');
  const agent = assistants.agents.find(item => item.id === id);
  agent.description = old;
  assistants.calls.length = 0;
  await assistants.reconcile();
  const updates = assistants.calls.filter(([method]) => method === 'updateAgent');
  assert.deepEqual(updates, [['updateAgent', { id, profile: { ...SYSTEM_ASSISTANT_PROFILE } }]], 'only the outdated one');
  assert.equal(agent.description, SYSTEM_ASSISTANT_PROFILE.description);
  // The Host's own guard lets that save through, and a client that still shows the old text and
  // saves the whole profile is not refused.
  assistants.guardRpc('updateAgent', { id, profile: { ...SYSTEM_ASSISTANT_PROFILE } });
  assistants.guardRpc('updateAgent', { id, profile: { ...SYSTEM_ASSISTANT_PROFILE, description: old } });
  assert.throws(() => assistants.guardRpc('updateAgent', { id, profile: { description: `${old}\n随便聊` } }), { status: 403 });
  // Up to date: nothing more is saved.
  assistants.calls.length = 0;
  await assistants.reconcile();
  assert.equal(assistants.calls.filter(([method]) => method === 'updateAgent').length, 0);

  // The runtime guard writes today's profile even when a save carries the old description.
  const dataDir = await mkdtemp(join(tmpdir(), 'system-assistant-upgrade-'));
  t.after(() => rm(dataDir, { recursive: true, force: true }));
  await writeFile(join(dataDir, SYSTEM_ASSISTANT_FILE), JSON.stringify({ version: 1, users: { bob: { agentId: 'helper-1' } } }));
  const seen = [];
  class AgentLifecycle { async updateAgent(agentId, profile) { seen.push(profile); return { id: agentId }; } }
  installSystemAssistantGuard(AgentLifecycle, { isProtected: agentId => isSystemAssistant(agentId, dataDir) });
  const life = new AgentLifecycle();
  await life.updateAgent('helper-1', { ...SYSTEM_ASSISTANT_PROFILE });
  await life.updateAgent('helper-1', { name: '系统助手', description: old, notify: true });
  assert.deepEqual(seen, [{ ...SYSTEM_ASSISTANT_PROFILE }, { name: '系统助手', description: SYSTEM_ASSISTANT_PROFILE.description, notify: true }]);
});

test('search_help is the system assistant\'s alone, and says so honestly when the center is down', async t => {
  const dataDir = await mkdtemp(join(tmpdir(), 'system-assistant-tool-'));
  t.after(() => rm(dataDir, { recursive: true, force: true }));
  await writeFile(join(dataDir, SYSTEM_ASSISTANT_FILE), JSON.stringify({ version: 1, users: { default: { agentId: 'helper-1' } } }));
  assert.deepEqual(systemAssistantToolsFor({}, 'other', { dataDir }), []);
  const asked = [];
  const [tool] = systemAssistantToolsFor({}, 'helper-1', { dataDir, search: async body => { asked.push(body); return { items: [{ title: '怎么招学徒', text: '点左上角 ＋', source: 'docs/hire.md', score: 0.9 }] }; } });
  assert.equal(tool.name, SEARCH_HELP_TOOL_NAME);
  const run = async (target, args) => {
    const out = await target.execute({}, null, (async function* () { yield JSON.stringify(args); })(), {});
    return out.result.value;
  };
  const found = await run(tool, { query: ' 怎么招学徒 ', limit: 3 });
  assert.equal(found.isError, false);
  assert.match(found.content[0].content.value.text, /《怎么招学徒》[\s\S]*来源：docs\/hire\.md[\s\S]*点左上角/);
  assert.deepEqual(asked, [{ agentId: 'helper-1', query: '怎么招学徒', limit: 3 }]);
  const down = createSearchHelpTool({}, { agentId: 'helper-1', search: async () => { throw new Error('ECONNREFUSED'); } });
  assert.equal((await run(down, { query: 'x' })).content[0].content.value.text, '帮助知识库暂时连不上');
  const none = createSearchHelpTool({}, { agentId: 'helper-1', search: null });
  assert.equal((await run(none, { query: 'x' })).content[0].content.value.text, '帮助知识库暂时连不上');
  assert.equal(formatHelpResults([]), '帮助知识库里没有找到相关内容。');
});

test('the system assistant\'s Chinese rules are added to its own turns only', async t => {
  const dataDir = await mkdtemp(join(tmpdir(), 'system-assistant-prompt-'));
  await writeFile(join(dataDir, SYSTEM_ASSISTANT_FILE), JSON.stringify({ version: 1, users: { default: { agentId: 'helper-1' } } }));
  assert.equal(systemAssistantDirectiveFor('helper-1', dataDir), SYSTEM_ASSISTANT_DIRECTIVE);
  assert.equal(systemAssistantDirectiveFor('other', dataDir), null);
  for (const words of ['search_help', '出处', '我要反馈/吐槽', '招一个学徒', '绝不编造', '一次性', '翻译', '不用查帮助知识库', '长期负责', '截图']) assert.ok(SYSTEM_ASSISTANT_DIRECTIVE.includes(words), words);
  const policy = await installLocalPromptPolicy(dataDir, null, { pollMs: 60_000 });
  t.after(async () => { await policy.close(); await rm(dataDir, { recursive: true, force: true }); });
  const base = 'You are a helpful teammate.';
  assert.equal(withPromptAgent('other', () => policy.snapshot()('parent', base)), base);
  const own = withPromptAgent('helper-1', () => { assert.equal(currentPromptAgent(), 'helper-1'); return policy.snapshot()('parent', base); });
  assert.ok(own.startsWith(base) && own.includes('你是 RokBot 的「系统助手」'));
  assert.equal(withPromptAgent('helper-1', () => policy.snapshot()('generalPurpose', base)), base, 'subagents keep their own prompt');
  assert.equal(currentPromptAgent(), null);
});
