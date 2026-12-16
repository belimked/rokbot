import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import test from 'node:test';
import vm from 'node:vm';
import { OFFICE_TARGETS, specForTarget } from './desktop-recipes/spec.mjs';

const read = name => readFileSync(new URL(`./desktop-recipes/extensions/${name}`, import.meta.url), 'utf8');
const groups = readFileSync(new URL('../../mac/clients/desktop/list-groups.cjs', import.meta.url), 'utf8');

/** The pure part of office.js, with the shared list helper it uses. */
function office(globals = {}) {
  const module = { exports: {} };
  const context = vm.createContext({ console, module, exports: module.exports, navigator: { userAgent: '' }, ...globals });
  vm.runInContext(`${groups};globalThis.__groups = typeof RokBotListGroups === 'undefined' ? module.exports : RokBotListGroups;`, context);
  const names = ['rokOfficeStatus', 'rokOfficeJob', 'rokOfficeLook', 'rokOfficeUsage', 'rokOfficeLastText', 'rokOfficeParse', 'rokOfficeAgo', 'rokOfficeCount', 'rokCreateOfficeStore', 'rokOfficeAvailable'];
  vm.runInContext(`const rokListGroupOf = agent => __groups.groupOf(agent);${read('office.js')};globalThis.out = { ${names} };`, context);
  return context.out;
}
const plain = value => JSON.parse(JSON.stringify(value));
const storage = (initial = {}) => { const map = new Map(Object.entries(initial)); return { getItem: key => map.get(key) ?? null, setItem: (key, value) => map.set(key, value) }; };
const engine = await import('./desktop-recipes/extensions/office-engine.js');

test('only the Windows and macOS recipes carry the office', () => {
  assert.deepEqual([...OFFICE_TARGETS], ['windows', 'mac']);
  for (const target of ['windows', 'mac', 'linux-x64', 'linux-arm64']) {
    assert.equal(JSON.stringify(specForTarget(target)).includes('RokOfficeHost'), OFFICE_TARGETS.includes(target), target);
    assert.equal(specForTarget(target).some(entry => entry.path.endsWith('rok-office-engine.js')), OFFICE_TARGETS.includes(target), target);
  }
});

test('the Web client does not offer the office', () => {
  assert.equal(office({ navigator: { userAgent: 'Mozilla/5.0 Chrome/140.0 Safari/537.36' } }).rokOfficeAvailable(), false);
  assert.equal(office({ navigator: { userAgent: 'Mozilla/5.0 Chrome/140.0 Electron/43.0.0 Safari/537.36' } }).rokOfficeAvailable(), true);
});

test('status follows the list: waiting before working before idle', () => {
  const { rokOfficeStatus } = office();
  assert.equal(rokOfficeStatus({ isRunning: true, pendingAction: { kind: 'question' } }), 'wait');
  assert.equal(rokOfficeStatus({ awaitingUserResponse: { reason: 'x' } }), 'wait');
  assert.equal(rokOfficeStatus({ isComposingMessage: true }), 'busy');
  assert.equal(rokOfficeStatus({ hasUnread: true }), 'idle');
});

test('outfits follow the name before the description, and the user can override them', () => {
  const { rokOfficeJob, rokOfficeLook } = office();
  assert.equal(rokOfficeJob({ id: 'a', name: '市场推广', description: '设计图纸' }).prop, 'horn');
  assert.equal(rokOfficeJob({ id: 'a', name: '邮件测试' }).hat, 'post');
  assert.deepEqual(plain(rokOfficeJob({ id: 'z', name: '小明' })), plain(rokOfficeJob({ id: 'z', name: '小红' })));
  const look = rokOfficeLook({ id: 'a', name: '结构工程师', avatarColor: 'green', avatarShape: 'hex' }, { hat: 'cap' });
  assert.equal(look.wear.hat, 'cap'); assert.equal(look.wear.kind, 'vest'); assert.equal(look.shape, 'hex');
});

test('usage reads the per-Bot dimension and stays empty when the Host has none', () => {
  const { rokOfficeUsage } = office();
  const usage = rokOfficeUsage({ ok: true, totals: { total: 30, requests: 3 }, dimensions: { agent: [{ key: 'a', total: 20, requests: 2 }] } });
  assert.deepEqual(plain(usage.byAgent.get('a')), { total: 20, requests: 2 });
  assert.equal(rokOfficeUsage({ ok: true, totals: { total: 1, requests: 1 } }).byAgent, null);
  assert.equal(rokOfficeUsage({ ok: true, periods: {} }), null);
  assert.equal(rokOfficeUsage({ ok: false }), null);
});

test('the store remembers outfits, greets only new Bots and survives damaged storage', () => {
  const { rokCreateOfficeStore, rokOfficeParse } = office(), disk = storage(), a = { id: 'a' }, b = { id: 'b' };
  const first = rokCreateOfficeStore(disk);
  first.feed([a]); first.open();
  assert.deepEqual(plain(first.getSnapshot().arriving), []);
  first.dress('a', { hat: 'cap' }); first.dress('a', { cloth: 'suit' });
  const second = rokCreateOfficeStore(disk);
  second.feed([a, b]); second.open();
  assert.deepEqual(plain(second.getSnapshot().arriving), ['b']);
  assert.deepEqual(plain(second.getSnapshot().outfits.a), { hat: 'cap', cloth: 'suit' });
  second.focus('b'); second.feed([a]);
  assert.equal(second.getSnapshot().focus, null);
  assert.deepEqual(plain(rokOfficeParse('{broken')), { outfits: {}, seen: null, folded: false });
  assert.deepEqual(plain(rokOfficeParse('{"outfits":{"a":{"hat":"crown"}},"seen":5}')), { outfits: {}, seen: null, folded: false });
});

test('opening a chat leaves the office and selects the Bot', () => {
  const store = office().rokCreateOfficeStore(storage()), picked = [];
  store.feed([{ id: 'a' }], id => picked.push(id));
  store.open(); store.openChat('a');
  assert.equal(store.getSnapshot().open, false); assert.deepEqual(picked, ['a']);
});

test('the folded list is remembered without marking any Bot as new', () => {
  const { rokCreateOfficeStore } = office(), disk = storage(), first = rokCreateOfficeStore(disk);
  first.fold(true);
  const second = rokCreateOfficeStore(disk);
  assert.equal(second.getSnapshot().folded, true);
  second.feed([{ id: 'a' }]); second.open();
  assert.deepEqual(plain(second.getSnapshot().arriving), []);
});

test('adding a Bot from the office uses the create call of the list header', () => {
  const store = office().rokCreateOfficeStore(storage()), calls = [];
  store.create();
  store.onCreate(from => calls.push(from));
  store.open(); store.create();
  assert.deepEqual(calls, ['sidebar']);
  assert.equal(store.getSnapshot().open, true);
});

test('every Bot has its own seat and a status change moves nobody else at rest', () => {
  const bots = Array.from({ length: 12 }, (_, i) => ({ id: `b${i}`, status: 'idle', home: ['library', 'gym', 'roof'][i % 3] }));
  const before = engine.officePlaces(bots).places;
  assert.equal(new Set([...before.values()].map(place => place.spot)).size, 12);
  const after = engine.officePlaces(bots.map((bot, i) => (i === 4 ? { ...bot, status: 'busy' } : bot))).places;
  assert.equal(after.get('b4').room, 'office'); assert.equal(after.get('b4').spot.pose, 'type');
  for (const [id, place] of before) if (id !== 'b4') assert.deepEqual(after.get(id), place);
});

test('a crowd fills every seat before anyone goes without', () => {
  const crowd = Array.from({ length: 60 }, (_, i) => ({ id: `b${i}`, status: i % 3 ? 'idle' : 'busy', home: 'library' }));
  const { places, hidden } = engine.officePlaces(crowd);
  assert.equal(places.size + hidden.length, 60);
  assert.equal(new Set([...places.values()].map(place => place.spot)).size, places.size);
  assert.ok(places.size >= 8 + 9 + 9 + 9);
});
