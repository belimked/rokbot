// What the "apprentice" interface asks of the Host through the desktop main process and the Web
// client (mac/clients/desktop/ux-bridge.mjs).
import test from 'node:test';
import assert from 'node:assert/strict';
import { APPRENTICE_NAMES, createUxBridge, feedbackUrl, HIRE_LIMITS, hireProfile, learningItems, listedAgent, newLook } from '../clients/desktop/ux-bridge.mjs';
import { APPRENTICE_PLACEHOLDER_NAMES } from '../../host/runtime/local-onboarding.mjs';

const REQUEST = '3f2b8a1c-4d5e-4f60-8a7b-9c0d1e2f3a4b';
const notFound = () => Object.assign(new Error('Not found'), { httpStatus: 404 });

function harness({ routes = {}, commands = {}, localExec = null, version = '', openFeedback } = {}) {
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
    localExec: () => localExec,
    version: () => version,
    ...(openFeedback === undefined ? {} : { openFeedback }),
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

test('the hire form: the position is sent with the name and duties, the name defaults to the position', async () => {
  const { bridge, sent } = harness({ commands: { listAgents: [], createAgent: { agent: { id: 'n' } } } });
  await bridge.handle({ action: 'hire', requestId: REQUEST, title: '  外贸\n跟单 ', name: '', duties: ' 跟进订单\r\n核对单据 ' });
  const create = sent.find(item => item.name === 'createAgent').args;
  assert.equal(create.title, '外贸 跟单');
  assert.equal(create.name, '外贸 跟单');
  assert.equal(create.description, '跟进订单\n核对单据');
  assert.equal(create.isKickstartRequested, true);
  assert.deepEqual(hireProfile({ title: '文员', name: '老张' }), { name: '老张', title: '文员', description: '' });
  assert.equal(hireProfile({ title: 'x'.repeat(500), duties: 'y'.repeat(5000) }).title.length, HIRE_LIMITS.title);
  assert.equal(hireProfile({ title: 'x'.repeat(500) }).name.length, HIRE_LIMITS.name);
  assert.equal(hireProfile({ title: '文员', duties: 'y'.repeat(5000) }).description.length, HIRE_LIMITS.duties);
  assert.throws(() => hireProfile({ title: '  ', name: '随便' }), /Invalid name/, 'without a position only a placeholder name');
});

test('which Bots are learning comes from the Host; an older Host says it does not know', async () => {
  const routes = { 'GET /local/apprentice-learning': { items: { a: { state: 'learning', startedAt: 5 }, b: { state: 'done', startedAt: '7' }, c: { state: 'odd' }, '../x': { state: 'learning' } } } };
  assert.deepEqual(await harness({ routes }).bridge.handle({ action: 'learning' }),
    { available: true, items: { a: { state: 'learning', startedAt: 5 }, b: { state: 'done', startedAt: 7 } } });
  assert.deepEqual(await harness().bridge.handle({ action: 'learning' }), { available: false, items: {} }, '404');
  assert.deepEqual(learningItems(null), {});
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

test('no notification switch any more: system notifications are always shown', async () => {
  for (const action of ['notify-get', 'notify-set']) await assert.rejects(harness().bridge.handle({ action, desktop: false }), /Unsupported request/);
});

test('who is signed in and the version: for which settings page to show and the line next to "Sign out"', async () => {
  assert.deepEqual(await harness({ routes: { 'GET /local/status': { role: 'admin', isAdmin: true } } }).bridge.handle({ action: 'account' }), { admin: true });
  assert.deepEqual(await harness({ routes: { 'GET /local/status': { role: 'member', isAdmin: false } } }).bridge.handle({ action: 'account' }), { admin: false });
  await assert.rejects(harness().bridge.handle({ action: 'account' }), /not found/i, 'the interface keeps what it knew');
  assert.deepEqual(await harness({ version: '1.8.0' }).bridge.handle({ action: 'about' }), { version: '1.8.0' });
  assert.deepEqual(await harness().bridge.handle({ action: 'about' }), { version: '' });
});

test('using the software of this computer is the local-exec permission: on unless "never"', async () => {
  let permission = 'never';
  const localExec = { getLocalToolPermission: () => permission, setLocalToolPermission: async ({ permission: next }) => (permission = next) };
  const { bridge } = harness({ localExec });
  assert.deepEqual(await bridge.handle({ action: 'local-get' }), { supported: true, allowed: false });
  assert.deepEqual(await bridge.handle({ action: 'local-set', allowed: true }), { supported: true, allowed: true });
  assert.equal(permission, 'ask', 'on means asking each time');
  assert.deepEqual(await bridge.handle({ action: 'local-set', allowed: false }), { supported: true, allowed: false });
  assert.equal(permission, 'never');
  permission = 'always';
  assert.deepEqual(await bridge.handle({ action: 'local-set', allowed: true }), { supported: true, allowed: true });
  assert.equal(permission, 'always', '"always" stays "always"');
  await assert.rejects(bridge.handle({ action: 'local-set', allowed: 'yes' }), /Invalid choice/);
  // The Web has no software of this computer to use.
  assert.deepEqual(await harness().bridge.handle({ action: 'local-get' }), { supported: false });
  await assert.rejects(harness().bridge.handle({ action: 'local-set', allowed: true }), /Invalid choice/);
});

test('the cost: amounts only, passed on from the Host; anything else in the answer is dropped', async () => {
  const reply = { version: 1, priced: true, currency: 'CNY', partial: false, today: { cost: 1.2, total: 99 }, last7: { cost: 8.5 }, last30: { cost: 30.1 },
    month: { from: '2026-12-01', to: '2026-12-17', cost: 21.4 }, lastMonth: { cost: 35 }, requests: 12, model: 'secret',
    members: [{ id: 'a', name: '老张', cost: 12.3, input: 5 }, { id: 'b', cost: 'x' }] };
  const { bridge, requests } = harness({ routes: { 'GET /local/usage/cost?timeZone=Asia%2FShanghai': reply } });
  assert.deepEqual(await bridge.handle({ action: 'cost', timeZone: 'Asia/Shanghai' }), { priced: true, currency: 'CNY', partial: false,
    today: { cost: 1.2 }, last7: { cost: 8.5 }, last30: { cost: 30.1 }, month: { cost: 21.4 }, lastMonth: { cost: 35 },
    members: [{ id: 'a', name: '老张', cost: 12.3 }] });
  assert.equal(requests.length, 1);
  // A time zone that is not one is not sent on.
  const other = harness({ routes: { 'GET /local/usage/cost?timeZone=UTC': { priced: false } } });
  assert.deepEqual((await other.bridge.handle({ action: 'cost', timeZone: '../x' })).month, { cost: null });
});

test('the cost from a Host before /local/usage/cost: read off the usage report', async () => {
  const report = (cost, extra = {}) => ({ today: '2026-12-17', priced: true, currency: 'CNY', totals: { cost, requests: 3, costRecorded: 3, total: 900 }, ...extra });
  const zone = 'timeZone=Asia%2FShanghai&limit=1';
  const { bridge, requests } = harness({ routes: {
    [`GET /local/usage/report?${zone}&range=today`]: report(1),
    [`GET /local/usage/report?${zone}&range=7d`]: report(7),
    [`GET /local/usage/report?${zone}&range=30d`]: report(30),
    [`GET /local/usage/report?${zone}&range=custom&from=2026-12-01&to=2026-12-17`]: report(20, { dimensions: { agent: [
      { key: 'b', label: 'b', cost: 5, total: 10 }, { key: 'a', label: '老张', cost: 15, total: 5 }, { key: '(none)', label: null, cost: 1 }] } }),
    [`GET /local/usage/report?${zone}&range=custom&from=2026-11-01&to=2026-11-30`]: report(40),
  } });
  assert.deepEqual(await bridge.handle({ action: 'cost', timeZone: 'Asia/Shanghai' }), { priced: true, currency: 'CNY', partial: false,
    today: { cost: 1 }, last7: { cost: 7 }, last30: { cost: 30 }, month: { cost: 20 }, lastMonth: { cost: 40 },
    members: [{ id: 'a', name: '老张', cost: 15 }, { id: 'b', name: '', cost: 5 }] });
  assert.equal(requests[0].endpoint, '/local/usage/cost?timeZone=Asia%2FShanghai');
  // Neither: the interface says it cannot see the cost now.
  await assert.rejects(harness().bridge.handle({ action: 'cost', timeZone: 'Asia/Shanghai' }));
});

test('anything else is refused', async () => {
  await assert.rejects(harness().bridge.handle({ action: 'createAgent' }), /Unsupported request/);
  await assert.rejects(harness().bridge.handle(null), /Unsupported request/);
});

test('"Feedback": the window is opened at once with the address still on its way, then sent to the signed address', async () => {
  const opened = [];
  let answer;
  const { bridge, requests } = harness({
    routes: { 'GET /local/help/ticket': () => new Promise(done => { answer = done; }) },
    openFeedback: address => { opened.push(address); return address.then(url => opened.push(url)); },
  });
  const reply = bridge.handle({ action: 'feedback' });
  assert.equal(opened.length, 1, 'called before the Host answered (the Web opens its tab within the click)');
  assert.ok(opened[0] instanceof Promise);
  assert.equal(requests[0].endpoint, '/local/help/ticket');
  assert.equal(requests[0].method, 'GET');
  answer({ url: 'https://help.example.com/w/?t=abc.def' });
  assert.deepEqual(await reply, { available: true });
  assert.equal(opened[1], 'https://help.example.com/w/?t=abc.def');
});

test('"Feedback": a Host without a help center gives no address; an odd address is not opened', async () => {
  const urls = [];
  const openFeedback = async address => { urls.push(await address); };
  assert.deepEqual(await harness({ openFeedback }).bridge.handle({ action: 'feedback' }), { available: false });
  for (const url of ['javascript:alert(1)', 'file:///etc/passwd', 'https://user:pw@help.example.com/w/', 7, '']) {
    await assert.rejects(harness({ routes: { 'GET /local/help/ticket': { url } }, openFeedback }).bridge.handle({ action: 'feedback' }), /No feedback address/);
  }
  assert.deepEqual(urls, [null]);
  assert.equal(feedbackUrl('https://help.example.com/w/?t=a.b'), 'https://help.example.com/w/?t=a.b');
  assert.equal(feedbackUrl('data:text/html,x'), null);
  await assert.rejects(harness().bridge.handle({ action: 'feedback' }), /Unsupported request/, 'no window to open it in');
});

test('"Feedback" unread replies: a count, available only where there is a help center and a window', async () => {
  const openFeedback = async () => {};
  assert.deepEqual(await harness({ routes: { 'GET /local/help/unread': { unread: 3 } }, openFeedback }).bridge.handle({ action: 'feedback-unread' }), { available: true, unread: 3 });
  assert.deepEqual(await harness({ routes: { 'GET /local/help/unread': { unread: -1 } }, openFeedback }).bridge.handle({ action: 'feedback-unread' }), { available: true, unread: 0 });
  assert.deepEqual(await harness({ routes: { 'GET /local/help/unread': { unread: '2x' } }, openFeedback }).bridge.handle({ action: 'feedback-unread' }), { available: true, unread: 0 });
  assert.deepEqual(await harness({ openFeedback }).bridge.handle({ action: 'feedback-unread' }), { available: false, unread: 0 }, 'an older Host or no help center: 404');
  assert.deepEqual(await harness({ routes: { 'GET /local/help/unread': { unread: 3 } } }).bridge.handle({ action: 'feedback-unread' }), { available: false, unread: 3 });
});
