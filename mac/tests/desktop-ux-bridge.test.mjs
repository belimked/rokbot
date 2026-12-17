// What the "apprentice" interface asks of the Host through the desktop main process and the Web
// client (mac/clients/desktop/ux-bridge.mjs).
import test from 'node:test';
import assert from 'node:assert/strict';
import { APPRENTICE_NAMES, createUxBridge, listedAgent, newLook } from '../clients/desktop/ux-bridge.mjs';
import { APPRENTICE_PLACEHOLDER_NAMES } from '../../host/runtime/local-onboarding.mjs';

const REQUEST = '3f2b8a1c-4d5e-4f60-8a7b-9c0d1e2f3a4b';
const notFound = () => Object.assign(new Error('Not found'), { httpStatus: 404 });

function harness({ routes = {}, commands = {}, notifications = null } = {}) {
  const requests = [], sent = [], opened = [];
  const bridge = createUxBridge({
    request: async (endpoint, body, signal, method) => {
      requests.push({ endpoint, body, method, signal });
      const route = routes[`${method} ${endpoint}`];
      if (!route) throw notFound();
      return typeof route === 'function' ? route(body) : route;
    },
    command: async (name, args) => {
      sent.push({ name, args });
      const reply = commands[name];
      if (reply instanceof Error) throw reply;
      return typeof reply === 'function' ? reply(args) : reply;
    },
    openAgent: id => opened.push(id),
    notifications: () => notifications,
    timeout: () => undefined,
  });
  return { bridge, requests, sent, opened };
}

test('the names an apprentice is created with are the placeholders the Host knows', () => {
  assert.deepEqual(APPRENTICE_NAMES, APPRENTICE_PLACEHOLDER_NAMES);
});

test('a new apprentice looks like the fewest others in the list, the same for the same request', () => {
  const agents = [{ avatarShape: 'blob', avatarColor: 'blue' }, { avatarShape: 'squircle', avatarColor: 'cyan' }, { isGroup: true, avatarShape: 'hex', avatarColor: 'green' }];
  const look = newLook(agents, REQUEST);
  assert.ok(['hex', 'star', 'cloud', 'teardrop'].includes(look.avatarShape), 'a shape nobody has');
  assert.ok(!['blue', 'cyan'].includes(look.avatarColor), 'a colour nobody has');
  assert.deepEqual(newLook({ agents }, REQUEST), look, 'the list may come wrapped');
  assert.deepEqual(newLook(agents, REQUEST), look);
  assert.ok(newLook(null, 'x').avatarShape);
});

test('what the interface gets of a member: no conversation, no settings', () => {
  const row = listedAgent({ id: 'a', name: '老张', title: '设计', description: ' 做海报 ', isGroup: false, isRunning: true,
    createdAt: '2026-12-17T01:00:00.000Z', systemPrompt: 'secret', transcript: [1], memberIds: [] });
  assert.deepEqual(row, { id: 'a', name: '老张', title: '设计', isGroup: false, isRunning: true, hasDuties: true, createdAt: Date.parse('2026-12-17T01:00:00.000Z') });
  assert.equal(listedAgent({ id: 'b', description: '  ' }).hasDuties, false);
  assert.equal(listedAgent({ id: 'b', createdAt: 1767225600000 }).createdAt, 1767225600000);
});

test('taking on an apprentice creates it without asking anything, opens it, and a repeated click gets the same one', async () => {
  let created = 0;
  const { bridge, sent, opened } = harness({ commands: {
    listAgents: [{ id: 'x', avatarShape: 'blob', avatarColor: 'blue' }],
    createAgent: async () => { created += 1; await new Promise(resolve => setTimeout(resolve, 10)); return { agent: { id: 'new-1' } }; },
  } });
  const [first, second] = await Promise.all([
    bridge.handle({ action: 'hire', requestId: REQUEST, name: '新学徒' }),
    bridge.handle({ action: 'hire', requestId: REQUEST, name: '新学徒' }),
  ]);
  assert.deepEqual(first, { agentId: 'new-1' });
  assert.deepEqual(second, first);
  assert.equal(created, 1);
  const create = sent.find(item => item.name === 'createAgent').args;
  assert.equal(create.clientNonce, REQUEST, 'the Host can tell a retry from a second apprentice');
  assert.equal(create.name, '新学徒');
  assert.equal(create.description, '');
  assert.equal(create.isKickstartRequested, true, 'it speaks first: asks what the work is');
  assert.ok(create.avatarShape && create.avatarColor);
  assert.deepEqual(opened, ['new-1', 'new-1']);
});

test('taking on an apprentice: bad input is refused, a list that cannot be read does not stop it', async () => {
  const { bridge, sent } = harness({ commands: { listAgents: new Error('offline'), createAgent: { agent: { id: 'n' } } } });
  await assert.rejects(bridge.handle({ action: 'hire', requestId: 'nope', name: '新学徒' }), /Invalid request/);
  await assert.rejects(bridge.handle({ action: 'hire', requestId: REQUEST, name: '随便' }), /Invalid name/);
  assert.equal(sent.length, 0);
  assert.deepEqual(await bridge.handle({ action: 'hire', requestId: REQUEST, name: 'New apprentice' }), { agentId: 'n' });
  const failing = harness({ commands: { listAgents: [], createAgent: { agent: null } } });
  await assert.rejects(failing.bridge.handle({ action: 'hire', requestId: REQUEST, name: '新学徒' }), /No apprentice/);
  assert.deepEqual(failing.opened, []);
});

test('the interface switches come from the feature list; an older Host gives none', async () => {
  const iface = { version: 1, show: { apps: true } };
  assert.deepEqual(await harness({ routes: { 'GET /local/features': { features: [], interface: iface } } }).bridge.handle({ action: 'interface' }), iface);
  assert.equal(await harness({ routes: { 'GET /local/features': { features: [] } } }).bridge.handle({ action: 'interface' }), null);
  assert.equal(await harness().bridge.handle({ action: 'interface' }), null, '404');
  const broken = createUxBridge({ request: async () => { throw new Error('offline'); }, command: async () => [] });
  await assert.rejects(broken.handle({ action: 'interface' }), /offline/, 'not a 404: the interface keeps what it has');
});

test('room is free, queue or unknown, never a number', async () => {
  assert.deepEqual(await harness({ routes: { 'GET /local/run-limit': { room: 'queue' } } }).bridge.handle({ action: 'room' }), { room: 'queue' });
  assert.deepEqual(await harness({ routes: { 'GET /local/run-limit': { room: 'free', limit: 8 } } }).bridge.handle({ action: 'room' }), { room: 'free' });
  assert.deepEqual(await harness({ routes: { 'GET /local/run-limit': { room: 3 } } }).bridge.handle({ action: 'room' }), { room: 'unknown' });
  assert.deepEqual(await harness().bridge.handle({ action: 'room' }), { room: 'unknown' }, 'an older Host');
});

test('the list state: members from the official list, the task overview when the Host has it', async () => {
  const agents = [{ id: 'a', name: '老张', description: 'x' }, { id: '', name: 'nobody' }];
  const withOverview = harness({ commands: { listAgents: agents },
    routes: { 'GET /local/tasks/overview': { items: [{ agentId: 'a', failure: { reason: 'auth' } }] } } });
  const state = await withOverview.bridge.handle({ action: 'state' });
  assert.deepEqual(state.agents.map(agent => agent.id), ['a']);
  assert.deepEqual(state.items, [{ agentId: 'a', failure: { reason: 'auth' } }]);
  assert.deepEqual((await harness({ commands: { listAgents: { agents } } }).bridge.handle({ action: 'state' })).items, [], 'an older Host');
});

test('experts: the list, and using one opens the copy; an older Host has none', async () => {
  const id = 'a1b2c3d4e5f60718';
  const { bridge, requests, opened } = harness({ routes: {
    'GET /local/experts': { items: [{ id, name: '平面设计师', summary: '做海报' }] },
    [`POST /local/experts/${id}/use`]: body => ({ agentId: 'copy-1', name: '平面设计师', echo: body }),
  } });
  assert.deepEqual(await bridge.handle({ action: 'experts' }), { items: [{ id, name: '平面设计师', summary: '做海报' }] });
  assert.deepEqual(await bridge.handle({ action: 'use-expert', id, requestId: REQUEST }), { agentId: 'copy-1', name: '平面设计师' });
  assert.deepEqual(requests.at(-1).body, { requestId: REQUEST });
  assert.deepEqual(opened, ['copy-1']);
  await assert.rejects(bridge.handle({ action: 'use-expert', id: '../admin', requestId: REQUEST }), /Invalid request/);
  await assert.rejects(bridge.handle({ action: 'use-expert', id, requestId: 'x' }), /Invalid request/);
  assert.deepEqual(await harness().bridge.handle({ action: 'experts' }), { items: [] });
  assert.equal(requests.filter(item => item.endpoint.includes('..')).length, 0);
});

test('the notification switch of this computer; none where there are no system notifications', async () => {
  let preferences = { sound: 'ping-2-tick', playSound: true, desktop: true };
  const notifications = { getPreferences: () => ({ ...preferences }), setPreferences: async value => (preferences = { ...value }) };
  const { bridge } = harness({ notifications });
  assert.deepEqual(await bridge.handle({ action: 'notify-get' }), { supported: true, desktop: true });
  assert.deepEqual(await bridge.handle({ action: 'notify-set', desktop: false }), { supported: true, desktop: false });
  assert.deepEqual(preferences, { sound: 'ping-2-tick', playSound: true, desktop: false }, 'the sound is kept');
  await assert.rejects(bridge.handle({ action: 'notify-set', desktop: 'no' }), /Invalid notification choice/);
  assert.deepEqual(await harness().bridge.handle({ action: 'notify-get' }), { supported: false });
  await assert.rejects(harness().bridge.handle({ action: 'notify-set', desktop: true }), /Invalid notification choice/);
});

test('anything else is refused', async () => {
  await assert.rejects(harness().bridge.handle({ action: 'createAgent' }), /Unsupported request/);
  await assert.rejects(harness().bridge.handle(null), /Unsupported request/);
});
