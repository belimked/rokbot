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
  const context = vm.createContext({ console, setTimeout: () => 0, module, exports: module.exports, navigator: { userAgent: '' }, ...globals });
  vm.runInContext(`${groups};globalThis.__groups = typeof RokBotListGroups === 'undefined' ? module.exports : RokBotListGroups;`, context);
  const names = ['rokCreateBot', 'rokOfficeNewBot', 'rokOfficeNewLook', 'ROK_OFFICE_SHAPES', 'ROK_OFFICE_TINTS', 'ROK_OFFICE_HEADS', 'ROK_OFFICE_COLORS', 'rokOfficeStatus', 'rokOfficeJob', 'rokOfficeLook', 'rokOfficeUsage', 'rokOfficeReply', 'rokOfficeQueued', 'rokOfficeDoing', 'rokOfficeMoves', 'rokOfficeRecent', 'rokOfficeParse', 'rokOfficeAgo', 'rokOfficeCount', 'rokOfficeChoices', 'rokOfficeSeats', 'rokOfficePositions', 'rokOfficeRemote', 'rokCreateOfficeStore', 'rokOfficeAvailable', 'rokOfficeDuties', 'rokOfficeLearning', 'rokOfficeSkin', 'ROK_OFFICE_SKINS', 'rokOfficeFrom', 'ROK_OFFICE_RPG_CSS', 'ROK_OFFICE_CSS', 'ROK_OFFICE_SIDES', 'rokOfficeSide', 'rokOfficeDock', 'rokOfficeSayAt'];
  vm.runInContext(`const rokListGroupOf = agent => __groups.groupOf(agent);${read('office.js')};${read('office-create.js')};globalThis.out = { ${names} };`, context);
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

test('usage reads today\'s totals and stays empty when the Host has none', () => {
  const { rokOfficeUsage } = office();
  const usage = rokOfficeUsage({ ok: true, totals: { total: 30, requests: 3 } });
  assert.deepEqual(plain(usage), { total: 30, requests: 3 });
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
  assert.deepEqual(plain(rokOfficeParse('{broken')), { outfits: {}, seen: null, style: null, skin: null, side: null });
  assert.deepEqual(plain(rokOfficeParse('{"outfits":{"a":{"hat":"crown"}},"seen":5}')), { outfits: {}, seen: null, style: null, skin: null, side: null });
});

test('after a message only the next answer of the Bot shows, not what it or the user said before', () => {
  const { rokCreateOfficeStore, rokOfficeReply } = office(), store = rokCreateOfficeStore(storage());
  const before = { id: 'a', lastMessageId: 'm1', lastMessagePreview: '旧消息', lastEntry: { kind: 'text', text: '你好' } };
  store.feed([before]); store.open(); store.focus('a');
  const talk = () => store.getSnapshot().talks.a, later = () => talk().at + 60_000;
  assert.equal(rokOfficeReply(before, talk()), null);
  store.sent('a');
  assert.equal(rokOfficeReply(before, talk()), '');
  assert.equal(rokOfficeReply({ ...before, isRunning: true }, talk(), later()), '');
  assert.equal(rokOfficeReply(before, talk(), later()), null);
  assert.equal(rokOfficeReply({ ...before, lastMessageId: 'm2', lastMessagePreview: ' 好的，\n马上办 ' }, talk(), later()), '好的， 马上办');
  assert.notEqual(rokOfficeReply({ ...before, lastMessageId: 'm3', lastMessagePreview: null }, talk()), '');
  store.focus(null, 'library'); assert.equal(store.getSnapshot().room, 'library');
  const b = { id: 'b' };
  store.feed([before, b]); store.focus('b'); assert.notEqual(talk(), undefined);
  store.feed([{ ...before, lastMessageId: 'm2' }, b]); store.focus('a'); assert.notEqual(talk(), undefined);
  store.focus('b'); assert.equal(talk(), undefined);
  store.sent('a'); store.hush('a'); assert.equal(talk(), undefined);
  store.sent('a'); store.close(); assert.deepEqual(plain(store.getSnapshot().talks), {});
});

test('the drawer stays open from one Bot to the next and closes with the last', () => {
  const store = office().rokCreateOfficeStore(storage()), drawer = () => store.getSnapshot().drawer;
  store.feed([{ id: 'a' }, { id: 'b' }]); store.open(); store.focus('a'); assert.equal(drawer(), false);
  store.setDrawer('look'); store.focus('b'); assert.equal(drawer(), 'look');
  store.setDrawer('tasks'); store.focus('a'); assert.equal(drawer(), 'tasks');
  store.visit('b', 'talk'); assert.deepEqual([store.getSnapshot().focus, drawer()], ['b', 'talk']);
  store.focus(null); assert.equal(drawer(), false);
  store.focus('a'); store.setDrawer('look'); store.close(); store.open(); assert.equal(drawer(), false);
});

test('opening a chat leaves the office and selects the Bot', () => {
  const store = office().rokCreateOfficeStore(storage()), picked = [];
  store.feed([{ id: 'a' }], id => picked.push(id));
  store.open(); store.openChat('a');
  assert.equal(store.getSnapshot().open, false); assert.deepEqual(picked, ['a']);
});

test('the list is folded when the office opens and again once a Bot is picked', () => {
  const { rokCreateOfficeStore } = office(), store = rokCreateOfficeStore(storage({ 'rokbot.office.v1': '{"folded":false}' }));
  const folded = () => store.getSnapshot().folded;
  store.feed([{ id: 'a' }]); store.open(); assert.equal(folded(), true);
  store.fold(false); assert.equal(folded(), false);
  store.focus('a'); assert.equal(folded(), true);
  store.fold(false); store.focus(null); assert.equal(folded(), false);
  store.close(); store.open(); assert.equal(folded(), true);
});

test('"+" opens the dialog over the chat; cancelling goes back, adding shows the office', () => {
  const store = office().rokCreateOfficeStore(storage()), shown = () => { const { open, creating } = store.getSnapshot(); return [open, creating]; };
  store.feed([{ id: 'a' }]);
  store.create(); assert.deepEqual(shown(), [true, true]);
  store.cancelCreate(); assert.deepEqual(shown(), [false, false]);
  store.open(); store.show('gym'); store.create(); store.cancelCreate(); assert.deepEqual(shown(), [true, false]);
  store.create(); store.created('b', { hat: 'cap' }); store.feed([{ id: 'b' }, { id: 'a' }]);
  assert.deepEqual(shown(), [true, false]);
  assert.equal(store.getSnapshot().room, 'office');
  assert.deepEqual(plain(store.getSnapshot().arriving), ['b']);
  assert.deepEqual(plain(store.getSnapshot().outfits.b), { hat: 'cap' });
});

test('"+" keeps the official flow where the office is off', () => {
  let shows = false, official = 0;
  const { rokCreateBot } = office({ navigator: { userAgent: 'Electron/43' }, rokFeatureStore: () => ({ shows: () => shows }) });
  rokCreateBot(() => { official += 1; }); assert.equal(official, 1);
  shows = true; rokCreateBot(() => { official += 1; }); assert.equal(official, 1);
  office({ rokFeatureStore: () => ({ shows: () => true }) }).rokCreateBot(() => { official += 1; }); assert.equal(official, 2, 'Web client');
});

test('a new Bot gets a look nobody has yet, drawn alike in the dialog and the office', () => {
  const { rokOfficeNewBot, rokOfficeNewLook, ROK_OFFICE_SHAPES, ROK_OFFICE_TINTS, ROK_OFFICE_HEADS, ROK_OFFICE_COLORS } = office();
  assert.equal(new Set(ROK_OFFICE_SHAPES.map(([id]) => ROK_OFFICE_HEADS[id])).size, 6);
  for (const [id] of ROK_OFFICE_TINTS) assert.ok(ROK_OFFICE_COLORS[id], id);
  const used = ROK_OFFICE_TINTS.slice(0, 8).map(([id]) => ({ id, avatarColor: id, avatarShape: 'blob' }));
  const look = rokOfficeNewLook(used, 'seed');
  assert.equal(look.avatarColor, ROK_OFFICE_TINTS[8][0]); assert.notEqual(look.avatarShape, 'blob');
  assert.deepEqual(plain(rokOfficeNewBot({ name: ' 小林 ', title: ' 跟单 ', duties: '', ...look })), { name: '小林', title: '跟单', description: '', ...look });
});

test('a Bot that finishes while the office is open is celebrated once', () => {
  const store = office().rokCreateOfficeStore(storage({ 'rokbot.office.v1': '{"seen":["a"]}' })), finished = () => plain(store.getSnapshot().finished);
  store.feed([{ id: 'a', isComposingMessage: true }]); store.open();
  store.feed([{ id: 'a', pendingAction: { kind: 'question' } }]); assert.deepEqual(finished(), [], 'it waits for the user');
  store.feed([{ id: 'a', isComposingMessage: true }]); store.feed([{ id: 'a' }]); assert.deepEqual(finished(), ['a']);
});

test('every Bot has its own seat and a status change moves nobody else at rest', () => {
  const bots = Array.from({ length: 12 }, (_, i) => ({ id: `b${i}`, status: 'idle', home: ['library', 'gym', 'roof'][i % 3] }));
  const before = engine.officePlaces(bots).places;
  assert.equal(new Set([...before.values()].map(place => place.spot)).size, 12);
  const after = engine.officePlaces(bots.map((bot, i) => (i === 4 ? { ...bot, status: 'busy' } : bot))).places;
  assert.equal(after.get('b4').room, 'office'); assert.equal(after.get('b4').spot.pose, 'type');
  for (const [id, place] of before) if (id !== 'b4') assert.deepEqual(after.get(id), place);
});

test('everyone without work can be called in; work, questions and the rest keep their places', () => {
  const bots = Array.from({ length: 24 }, (_, i) => ({ id: `b${i}`, status: i === 0 ? 'wait' : i < 3 ? 'busy' : 'idle', home: 'office' }));
  const { places, hidden } = engine.officePlaces(bots), inside = [...places].filter(([, place]) => place.room === 'office');
  assert.deepEqual(hidden, []); assert.equal(places.size, 24);
  assert.equal(inside.length, 1 + 9 + 6, 'a place to wait, nine desks and the lounge');
  assert.equal(new Set([...places.values()].map(place => place.spot)).size, 24);
  assert.equal(places.get('b1').spot.pose, 'type'); assert.equal(places.get('b3').spot.pose, 'sit');
  assert.ok(!engine.officePlaces(bots.slice(0, 8).map(bot => ({ ...bot, home: 'gym' }))).places.get('b5').room.includes('office'));
  const store = office().rokCreateOfficeStore(storage()); store.feed([{ id: 'a' }]); store.open(); store.show('gym'); store.gather(true);
  assert.deepEqual([store.getSnapshot().gathered, store.getSnapshot().room], [true, 'office']);
});

test('a Bot that leaves the room on view is noticed, others are not', () => {
  const { rokOfficeMoves } = office(), at = rooms => new Map(Object.entries(rooms).map(([id, room]) => [id, { room }]));
  const before = at({ a: 'office', b: 'office', c: 'gym' });
  assert.deepEqual(plain(rokOfficeMoves(before, at({ a: 'library', b: 'office', c: 'roof', d: 'gym' }), 'office')), [{ id: 'a', to: 'library' }]);
  assert.deepEqual(plain(rokOfficeMoves(null, before, 'office')), []);
});

test('a card comes with what led to it, also when much was said since', () => {
  const { rokOfficeRecent } = office(), entry = (id, kind = 'send-message', more = {}) => ({ id, kind, ...more }), user = id => entry(id, 'message', { role: 'user' });
  const widget = id => entry(id, 'send-message', { message: { type: 'widget' } });
  const talk = [entry('old'), user('u1'), entry('duties'), entry('t', 'tool-call'), widget('ask'), ...Array.from({ length: 5 }, (_, i) => entry(`n${i}`))];
  const ids = (asked, limit) => plain(rokOfficeRecent(talk, asked, limit).rows.map(row => row.entry.id));
  assert.deepEqual(ids('ask', 3), ['u1', 'duties', 'ask', 'n0', 'n1', 'n2', 'n3', 'n4']);
  assert.deepEqual(ids(null, 3), ['n2', 'n3', 'n4']);
  const stale = rokOfficeRecent([widget('w1'), user('u'), widget('w2')], 'w2').rows.map(row => row.isStale);
  assert.deepEqual(plain(stale), [true, false, false]);
});

test('work in line and the task on hand are told apart', () => {
  const { rokOfficeQueued, rokOfficeDoing, rokOfficeReply } = office(), queued = { id: 'a', activeProgress: { phase: 'queued', summary: '排队中，下一个就是' } };
  assert.deepEqual([rokOfficeQueued(queued), rokOfficeQueued({ ...queued, isComposingMessage: true }), rokOfficeQueued({ id: 'b' })], [true, false, false]);
  assert.equal(rokOfficeDoing({ id: 'a', isComposingMessage: true, activeProgress: { phase: 'working', summary: '整理 报价单' } }), '整理 报价单');
  assert.equal(rokOfficeDoing({ id: 'a', isComposingMessage: true, activeProgress: { phase: 'working', summary: '正在处理中…' } }), '');
  assert.equal(rokOfficeReply(queued, { last: null, at: 0 }), '', 'still on its way');
});

test('a crowd fills every seat before anyone goes without', () => {
  const crowd = Array.from({ length: 60 }, (_, i) => ({ id: `b${i}`, status: i % 3 ? 'idle' : 'busy', home: 'library' }));
  const { places, hidden } = engine.officePlaces(crowd);
  assert.equal(places.size + hidden.length, 60);
  assert.equal(new Set([...places.values()].map(place => place.spot)).size, places.size);
  assert.ok(places.size >= 8 + 9 + 9 + 9);
});

test('the frame can only seat known Bots in rooms it announced', () => {
  const { rokOfficeChoices, rokOfficeSeats, rokOfficePositions } = office();
  const rooms = rokOfficeChoices([['office', '办公室', 'Office'], ['office', 'x', 'x'], ['<b>', 'x', 'x'], 'no', ['lab', '一个特别特别特别特别长的房间名', 'Lab']]);
  assert.deepEqual(plain(rooms.map(row => row[0])), ['office', 'lab']);
  assert.ok([...rooms[1][1]].length <= 13);
  const seats = rokOfficeSeats({ places: [['a', 'office', { x: 1, y: 2, pose: 'type', path: [[1, 2], [3, 4]], onclick: 'x' }], ['b', 'cellar', { x: 1, y: 1 }], ['c', 'lab', { x: Infinity, y: 1 }], ['ghost', 'lab', { x: 1, y: 1 }], null],
    tags: { a: ' 写报告写报告写报告写报告写报告写报告 ', ghost: 'x', b: 5 }, hide: ['waits', 'nav'] }, ['a', 'b', 'c'], rooms);
  assert.deepEqual(plain([...seats.places]), [['a', { room: 'office', spot: { x: 1, y: 2, pose: 'type', path: [[1, 2], [3, 4]] } }]]);
  assert.deepEqual(plain(seats.hidden), ['b', 'c']);
  assert.deepEqual([...seats.tags.keys()], ['a']); assert.ok([...seats.tags.get('a')].length <= 17);
  assert.deepEqual(plain(seats.hide), ['waits']);
  assert.deepEqual(plain(rokOfficePositions({ a: { x: 1, top: 2, foot: 3, z: 9 }, b: { x: '1', top: 2, foot: 3 }, c: null })), { a: { x: 1, top: 2, foot: 3 } });
});

/** A window whose timers run by hand, with a frame that records what it is sent. */
function stage() {
  const timers = new Map(), listeners = new Set(), sent = [], events = [];
  let id = 0;
  const source = { postMessage: message => sent.push(plain(message)) }, target = { document: { hidden: false }, addEventListener: (_, listener) => listeners.add(listener), removeEventListener: (_, listener) => listeners.delete(listener) };
  const { rokOfficeRemote } = office({ console: { warn() {} }, setTimeout: run => { timers.set(id += 1, run); return id; }, clearTimeout: timer => timers.delete(timer) });
  const on = name => value => events.push([name, value]);
  const scene = rokOfficeRemote({ contentWindow: source, addEventListener() {}, removeEventListener() {} }, { target, onReady: on('ready'), onSeats: on('seats'), onFrame: on('frame'), onFail: on('fail') });
  return { scene, sent, events, target, timers, listeners, elapse: () => { for (const [timer, run] of [...timers]) { timers.delete(timer); run(); } },
    say: (data, from = source) => { for (const listener of [...listeners]) listener({ source: from, data: { rokbotScene: 1, ...data } }); } };
}

test('the scene from the Host seats and draws, and only its own frame is heard', () => {
  const { scene, sent, events, say, elapse } = stage(), rooms = [['office', '办公室', 'Office']];
  say({ type: 'ready', rooms }, {});
  assert.equal(events.length, 0);
  say({ type: 'ready', rooms });
  scene.seat('old', { bots: [{ id: 'a' }] }); scene.seat('new', { bots: [{ id: 'a' }] });
  say({ type: 'places', seq: 1, places: [['a', 'office', { x: 9, y: 9 }]] });
  say({ type: 'places', seq: 2, places: [['a', 'office', { x: 1, y: 1 }]] });
  scene.draw({ scene: 'office' }); say({ type: 'frame', positions: {} });
  elapse();
  assert.deepEqual(events.map(([name, value]) => [name, value?.key]), [['ready', undefined], ['seats', 'new'], ['frame', undefined]]);
  assert.deepEqual(sent.map(message => message.type), ['places', 'places', 'draw']);
});

test('a style may have fewer rooms, and the seats say which style they belong to', () => {
  const { scene, events, say } = stage(), rooms = [['library', '图书馆', 'Library'], ['office', '办公室', 'Office']], styles = [['yanlin', '岩霖办公室', 'Yanlin office'], ['classic', '经典', 'Classic']];
  say({ type: 'ready', rooms, styles, only: { yanlin: ['office', 'cellar'], classic: ['cellar'], ghost: ['office'] } });
  assert.deepEqual(plain(events[0][1].only), { yanlin: ['office'] });
  scene.seat('k', { style: 'yanlin', bots: [{ id: 'a' }] });
  say({ type: 'places', seq: 1, places: [['a', 'office', { x: 1, y: 1 }]] });
  assert.equal(events[1][1].style, 'yanlin');
  const older = stage();
  older.say({ type: 'ready', rooms, styles });
  assert.deepEqual(plain(older.events[0][1].only), {}, 'a Host that names none has them all');
});

test('a silent or failing frame gives way to the packaged scene once', () => {
  const silent = stage();
  silent.target.document.hidden = true; silent.elapse();
  assert.equal(silent.events.length, 0, 'a hidden window keeps waiting');
  silent.target.document.hidden = false; silent.elapse(); silent.say({ type: 'error', message: 'late' });
  assert.deepEqual(silent.events.map(([name]) => name), ['fail']);
  assert.equal(silent.timers.size + silent.listeners.size, 0);
  const broken = stage();
  broken.say({ type: 'ready', rooms: [['office', '办公室', 'Office']] }); broken.scene.draw({}); broken.say({ type: 'error', message: 'x' });
  assert.deepEqual(broken.events.map(([name]) => name), ['ready', 'fail']);
});

/** The pure part of client-features.js against a Host that keeps one answer. */
function features({ enabled = null, renew = false, host = true, used = false, consent = 1 } = {}) {
  const context = vm.createContext({ console: { warn() {} } }), disk = storage(used ? { 'rokbot.office.v1': '{"seen":["a"]}' } : {}), chosen = [];
  vm.runInContext(`${read('client-features.js')};globalThis.create = rokCreateFeatureStore;`, context);
  let current = { enabled, renew };
  const reply = () => (host ? { features: [{ id: 'office', consent, version: 'v1', title: { zh: '办公室', en: 'Office' }, ...current }, { id: 'future' }] } : { unsupported: true });
  const api = { featuresList: async () => reply(), featureFrameUrl: () => 'x', featuresChoose: async choice => { chosen.push(plain(choice)); current = { enabled: choice.enabled, renew: false }; return reply(); } };
  return { store: context.create(api, disk), again: () => context.create(api, disk), chosen };
}

test('a new feature is asked about once; unknown ones are ignored', async () => {
  const { store, chosen } = features();
  assert.equal(store.asking(), null); assert.equal(store.shows('office'), false);
  await store.load();
  assert.equal(store.asking().id, 'office'); assert.deepEqual(chosen, []);
  assert.deepEqual(plain(store.getSnapshot().features.map(item => item.id)), ['office']);
  store.later('office'); assert.equal(store.asking(), null); assert.equal(store.shows('office'), false);
  await store.choose('office', true);
  assert.deepEqual(chosen, [{ id: 'office', enabled: true, consent: 1 }]);
  assert.equal(store.shows('office'), true); assert.equal(store.remote('office'), true);
});

test('people already using the office keep it without being asked, unless it needs more than before', async () => {
  const current = features({ used: true });
  await current.store.load();
  assert.deepEqual(current.chosen, [{ id: 'office', enabled: true, consent: 1 }]); assert.equal(current.store.asking(), null);
  const renewed = features({ used: true, renew: true, consent: 2 });
  await renewed.store.load();
  assert.deepEqual(renewed.chosen, []); assert.equal(renewed.store.asking().renew, true);
  assert.equal(renewed.store.shows('office'), true); assert.equal(renewed.store.remote('office'), false);
  const refused = features({ used: true, enabled: false });
  await refused.store.load();
  assert.equal(refused.store.shows('office'), false); assert.equal(refused.store.asking(), null);
});

test('an older Host leaves the packaged office as it was, also before it has answered', async () => {
  const { store, again } = features({ host: false });
  await store.load();
  assert.equal(store.asking(), null);
  for (const item of [store, again()]) { assert.equal(item.shows('office'), true); assert.equal(item.remote('office'), false); }
});

test('the features section has a registered settings anchor; without one the whole page fails', () => {
  for (const target of OFFICE_TARGETS) {
    const spec = JSON.stringify(specForTarget(target));
    assert.ok(spec.includes('[`features`,`general`]') && spec.includes('RokFeatureSettings') && read('feature-settings.js').includes("anchorId: 'features'"), target);
  }
  assert.ok(!JSON.stringify(specForTarget('linux-x64')).includes('RokFeature'));
});

// docs/client-ux-v2.md section 15: the office says "apprentice", keeps today's figures for
// administrators and shows what a member can do as the profile page does.
const ux = (await import('node:module')).createRequire(import.meta.url)('../../mac/clients/desktop/apprentice-ux.cjs');

test('the office splits duties and tells learning the way the profile page does', () => {
  const { rokOfficeDuties, rokOfficeLearning } = office();
  const samples = ['', '  ', '1. 做海报\n2. 写文案。\n- 排版', '职责：负责新品海报设计；整理素材。回复客户问题！', '主要职责：\n• 跟单\n• 对账',
    Array.from({ length: 12 }, (_, i) => `第${i}件事`).join('\n'), 'x'.repeat(120), '一、接单\n二、出图\n二、出图'];
  for (const text of samples) assert.deepEqual(plain(rokOfficeDuties(text)), ux.dutiesOf(text), JSON.stringify(text));
  assert.deepEqual(plain(rokOfficeDuties('1. 做海报\n2. 写文案。\n- 排版')), ['做海报', '写文案', '排版']);
  assert.equal(rokOfficeDuties(Array.from({ length: 12 }, (_, i) => `第${i}件事`).join('\n')).length, 8);
  const now = Date.UTC(2025, 0, 2);
  for (const agent of [{ createdAt: now - 60_000 }, { createdAt: now - 3 * 3600_000 }, { createdAt: now - 30 * 3600_000 }, { createdAt: now - 60_000, title: '文员' },
    { createdAt: now - 60_000, description: '跟单' }, { createdAt: now - 60_000, isGroup: true }, {}]) {
    const hasDuties = typeof agent.description === 'string' && agent.description.trim() !== '';
    assert.equal(rokOfficeLearning(agent, now), ux.learningState({ ...agent, hasDuties }, now) !== '', JSON.stringify(agent));
  }
});

test('the office speaks of apprentices; today\'s figures only for administrators', () => {
  const source = read('office.js'), create = read('office-create.js');
  for (const text of [source, create]) assert.doesNotMatch(text, /rokOfficeText\('[^']*机器人/);
  assert.match(source, /rokOfficeText\('办公室', 'Office'\)/);
  assert.match(source, /rokOfficeText\('还没有学徒', 'No apprentices yet'\)/);
  assert.match(source, /addLabel = rokOfficeText\('招一个学徒', 'Take on an apprentice'\)/);
  assert.match(create, /rokOfficeText\('招一个学徒', 'Take on an apprentice'\)/);
  assert.match(create, /rokOfficeText\('新学徒', 'New apprentice'\)/);
  assert.match(source, /html:not\(\[data-rokbot-ux-admin="1"\]\) \.rok-of__usage\{display:none\}/);
  // The new words of the member panel avoid the words people should not have to learn.
  for (const text of ['办公室', '还没有学徒', '招一个学徒', '新学徒', '学习中', '我会做的事', '还在学，学完会列在这里', 'No apprentices yet', 'Take on an apprentice', 'New apprentice', 'What I can do', 'Still learning. It will be listed here once learned']) {
    assert.ok(source.includes(text) || create.includes(text), text);
    for (const word of ux.BANNED_WORDS) assert.ok(!text.toLowerCase().includes(word.toLowerCase()), `${text} contains ${word}`);
  }
});

// The look of the drawer and the words over the heads can be switched; the game window is the default.
test('the dialog style defaults to the game window, is kept with the rest and survives old or damaged storage', () => {
  const { rokCreateOfficeStore, rokOfficeParse, rokOfficeSkin, ROK_OFFICE_SKINS } = office();
  assert.deepEqual(plain(ROK_OFFICE_SKINS.map(([id]) => id)), ['rpg', 'classic']);
  assert.equal(rokOfficeSkin(null), 'rpg');
  assert.equal(rokOfficeSkin('rpg'), 'rpg');
  assert.equal(rokOfficeSkin('classic'), 'classic');
  assert.equal(rokOfficeSkin('sticker'), 'classic', 'kept for a later client, drawn plain until it exists here');
  assert.equal(rokOfficeSkin('neon'), 'rpg');
  assert.equal(rokOfficeParse('{"outfits":{},"seen":["a"]}').skin, null, 'data saved before the switch existed');
  assert.equal(rokOfficeParse('{"skin":"classic"}').skin, 'classic');
  assert.equal(rokOfficeParse('{"skin":"sticker"}').skin, 'sticker');
  assert.equal(rokOfficeParse('{"skin":"neon"}').skin, null);
  assert.equal(rokOfficeParse('{"skin":3}').skin, null);

  const disk = storage({ 'rokbot.office.v1': JSON.stringify({ outfits: { a: { hat: 'cap' } }, seen: ['a'], style: 'warm' }) });
  const first = rokCreateOfficeStore(disk);
  assert.equal(rokOfficeSkin(first.getSnapshot().skin), 'rpg');
  first.setSkin('neon');
  assert.equal(first.getSnapshot().skin, null);
  first.setSkin('classic');
  const saved = JSON.parse(disk.getItem('rokbot.office.v1'));
  assert.equal(saved.skin, 'classic');
  assert.deepEqual(saved.outfits, { a: { hat: 'cap' } });
  assert.equal(saved.style, 'warm');
  assert.equal(rokOfficeSkin(rokCreateOfficeStore(disk).getSnapshot().skin), 'classic');
});

test('name plates go on plain messages only', () => {
  const { rokOfficeFrom } = office();
  assert.equal(rokOfficeFrom({ kind: 'message', role: 'user', message: { type: 'text' } }), 'user');
  assert.equal(rokOfficeFrom({ kind: 'message', role: 'assistant', message: { type: 'text' } }), 'bot');
  assert.equal(rokOfficeFrom({ kind: 'message', role: 'assistant' }), 'bot');
  assert.equal(rokOfficeFrom({ kind: 'message', role: 'assistant', message: { type: 'widget' } }), null);
  assert.equal(rokOfficeFrom({ kind: 'user-attachment' }), null);
  assert.equal(rokOfficeFrom({ kind: 'tool-call' }), null);
});

test('the game window is scoped to its skin, calm and switchable from the office', () => {
  const { ROK_OFFICE_RPG_CSS } = office(), source = read('office.js');
  const rules = ROK_OFFICE_RPG_CSS.replace(/@keyframes [\w-]+\{(?:[^{}]*\{[^{}]*\})*[^{}]*\}/g, '').replace(/@media \(prefers-reduced-motion:reduce\)\{([^{}]*\{[^{}]*\})\}/g, '$1');
  for (const [, selectors] of rules.matchAll(/([^{}]+)\{[^{}]*\}/g)) {
    for (const selector of selectors.split(',')) assert.match(selector.trim(), /^\.rok-of\[data-skin="rpg"\]/, selector);
  }
  assert.doesNotMatch(ROK_OFFICE_RPG_CSS, /gradient\(|filter:|@import|font-family|url\(["']?https?:/);
  // What blinks moves in steps and stops for people who asked for less motion.
  for (const [, rule] of ROK_OFFICE_RPG_CSS.matchAll(/animation:([^;}]+)/g)) assert.ok(rule.includes('steps(') || rule.trim().startsWith('none'), rule);
  assert.match(ROK_OFFICE_RPG_CSS, /@media \(prefers-reduced-motion:reduce\)\{[^}]*\.rok-of__say i[^}]*\.rok-of__mk::before\{animation:none/);
  assert.match(source, /'data-skin': rokOfficeSkin\(state\.skin\)/);
  assert.match(source, /rokOfficeText\('对话框样式', 'Dialog style'\)/);
  for (const text of ['游戏窗口', '简洁', 'Game window', 'Simple', '对话框样式', 'Dialog style']) {
    assert.ok(source.includes(text), text);
    for (const word of ux.BANNED_WORDS) assert.ok(!text.toLowerCase().includes(word.toLowerCase()), `${text} contains ${word}`);
  }
});

// The dialog of a picked Bot stands on the right, or on the left once the user says so.
test('the side of the dialog defaults to the right, is kept with the rest and survives old or damaged storage', () => {
  const { rokCreateOfficeStore, rokOfficeParse, rokOfficeSide, ROK_OFFICE_SIDES } = office(), source = read('office.js');
  assert.deepEqual(plain(ROK_OFFICE_SIDES.map(([id]) => id)), ['left', 'right']);
  for (const [saved, side] of [[null, 'right'], [undefined, 'right'], ['right', 'right'], ['left', 'left'], ['top', 'right'], [3, 'right']]) assert.equal(rokOfficeSide(saved), side, String(saved));
  assert.equal(rokOfficeParse('{"outfits":{},"seen":["a"],"skin":"classic"}').side, null, 'data saved before the switch existed');
  assert.equal(rokOfficeParse('{"side":"left"}').side, 'left');
  assert.equal(rokOfficeParse('{"side":"right"}').side, 'right');
  for (const bad of ['"top"', '3', 'null', '["left"]']) assert.equal(rokOfficeParse(`{"side":${bad}}`).side, null, bad);

  const disk = storage({ 'rokbot.office.v1': JSON.stringify({ outfits: { a: { hat: 'cap' } }, seen: ['a'], style: 'silk', skin: 'classic' }) });
  const first = rokCreateOfficeStore(disk);
  assert.equal(rokOfficeSide(first.getSnapshot().side), 'right');
  first.setSide('top');
  assert.equal(first.getSnapshot().side, null);
  assert.equal(JSON.parse(disk.getItem('rokbot.office.v1')).side, undefined, 'nothing is written for a side that does not exist');
  first.setSide('left');
  assert.deepEqual(JSON.parse(disk.getItem('rokbot.office.v1')), { outfits: { a: { hat: 'cap' } }, seen: ['a'], style: 'silk', skin: 'classic', side: 'left' });
  const again = rokCreateOfficeStore(disk);
  assert.equal(rokOfficeSide(again.getSnapshot().side), 'left');
  again.setSkin('rpg'); again.dress('a', { hat: 'beret' });
  assert.equal(JSON.parse(disk.getItem('rokbot.office.v1')).side, 'left', 'other choices do not lose it');
  again.setSide('right');
  assert.equal(JSON.parse(disk.getItem('rokbot.office.v1')).side, 'right');

  assert.match(source, /'data-side': side/);
  assert.match(source, /chips\(rokOfficeText\('对话框位置', 'Dialog side'\), ROK_OFFICE_SIDES, rokOfficeSide\(store\.getSnapshot\(\)\.side\), side => store\.setSide\(side\)\)/);
  for (const text of ['对话框位置', 'Dialog side', '左侧', '右侧', 'Left', 'Right', '人物主题', 'Character theme']) {
    assert.ok(source.includes(text), text);
    for (const word of ux.BANNED_WORDS) assert.ok(!text.toLowerCase().includes(word.toLowerCase()), `${text} contains ${word}`);
  }
});

test('the dialog and the scene share the office: neither covers the picked Bot, nor leaves the window', () => {
  const { rokOfficeDock } = office();
  // No dialog: the scene has it all.
  assert.deepEqual(plain(rokOfficeDock(0, 420)), { width: 420, inset: 0, beside: false });
  // Room for both, as before the side could be picked: the scene gives up the dialog and its margin.
  assert.deepEqual(plain(rokOfficeDock(1280, 420)), { width: 420, inset: 434, beside: true });
  assert.deepEqual(plain(rokOfficeDock(772, 420)), { width: 420, inset: 434, beside: true });
  assert.deepEqual(plain(rokOfficeDock(700, 348)), { width: 348, inset: 362, beside: true });
  // The smallest window of the desktop client: the scene still gives way, so the Bot is beside the dialog.
  assert.deepEqual(plain(rokOfficeDock(720, 420)), { width: 420, inset: 434, beside: false });
  // Narrower still, the dialog gives way too.
  assert.deepEqual(plain(rokOfficeDock(560, 420)), { width: 364, inset: 378, beside: false });
  assert.deepEqual(plain(rokOfficeDock(496, 420)), { width: 300, inset: 314, beside: false });
  // Too narrow for both: the dialog covers the scene, inside the window.
  assert.deepEqual(plain(rokOfficeDock(495, 420)), { width: 420, inset: 0, beside: false });
  assert.deepEqual(plain(rokOfficeDock(400, 420)), { width: 372, inset: 0, beside: false });
  for (const wide of [348, 420]) for (let width = 320; width <= 1600; width += 1) {
    const dock = rokOfficeDock(width, wide);
    assert.ok(dock.width <= wide && dock.width + 28 <= width, `the dialog fits a ${width} px office`);
    assert.ok(dock.inset === 0 || (dock.inset === dock.width + 14 && width - dock.inset >= 168 + 14), `a ${width} px office keeps a strip for the Bot`);
    assert.ok(!dock.beside || width - dock.inset >= 338, `the message field has room at ${width} px`);
    if (width >= 496) assert.ok(dock.inset > 0, `at ${width} px the Bot is never covered`);
  }
});

test('what a Bot says stays clear of the dialog on either side', () => {
  const { rokOfficeSayAt } = office();
  // Without a dialog: inside the window, as it was.
  assert.equal(rokOfficeSayAt(500, 100, 1000, 0, 1000), 500);
  assert.equal(rokOfficeSayAt(30, 100, 1000, 0, 1000), 100);
  assert.equal(rokOfficeSayAt(990, 100, 1000, 0, 1000), 900);
  // Dialog on the right takes 434 px, then on the left.
  assert.equal(rokOfficeSayAt(540, 100, 1000, 0, 566), 466);
  assert.equal(rokOfficeSayAt(460, 100, 1000, 434, 1000), 534);
  assert.equal(rokOfficeSayAt(700, 100, 1000, 434, 1000), 700);
  // A Bot under the dialog is not dragged out from under it, and words wider than the strip follow the window.
  assert.equal(rokOfficeSayAt(800, 100, 1000, 0, 566), 800);
  assert.equal(rokOfficeSayAt(100, 100, 1000, 434, 1000), 100);
  assert.equal(rokOfficeSayAt(500, 100, 600, 434, 600), 500);
});

test('the dialog docks left with its own rules; the right side keeps the ones it had', () => {
  const { ROK_OFFICE_CSS, ROK_OFFICE_RPG_CSS } = office();
  assert.match(ROK_OFFICE_CSS, /\.rok-of__drawer\{position:absolute;right:14px;top:14px;bottom:14px;width:var\(--of-drawer\);max-width:calc\(100% - 28px\)/);
  assert.match(ROK_OFFICE_CSS, /\.rok-of\[data-side="left"\] \.rok-of__drawer\{right:auto;left:14px;animation-name:rok-of-drawer-left\}/);
  assert.match(ROK_OFFICE_CSS, /@keyframes rok-of-drawer-left\{from\{transform:translateX\(-24px\);opacity:0\}\}/);
  // The message field keeps to the scene's side, and goes where there is no room for it.
  assert.match(ROK_OFFICE_CSS, /\.rok-of--drawer \.rok-of__bar\{left:calc\(50% - var\(--of-inset\) \/ 2\);max-width:calc\(100% - var\(--of-inset\) - 32px\)\}/);
  assert.match(ROK_OFFICE_CSS, /\.rok-of--drawer\[data-side="left"\] \.rok-of__bar\{left:calc\(50% \+ var\(--of-inset\) \/ 2\)\}/);
  assert.match(ROK_OFFICE_CSS, /\.rok-of--tight>\.rok-of__bar\{display:none\}/);
  // Buttons at the top left move out from under a dialog on the left; words over heads are no wider than the scene.
  assert.match(ROK_OFFICE_CSS, /\.rok-of--drawer\.rok-of--bar\[data-side="left"\] \.rok-of__lead\{left:calc\(var\(--of-inset\) \+ 16px\)\}/);
  assert.match(ROK_OFFICE_CSS, /\.rok-of__say\{[^}]*max-width:min\(280px,calc\(100% - var\(--of-inset,0px\) - 16px\)\)/);
  // Both skins share these rules: the game window sets no side of its own.
  assert.doesNotMatch(ROK_OFFICE_RPG_CSS, /data-side|rok-of-drawer-left|[^-]left:14px|right:14px/);
});

// --- The thread knights ----------------------------------------------------------------------------
// A canvas that only remembers what was filled, for the drawing code of office-engine.js.
function drawingBoard() {
  const fills = [];
  const context = () => { const state = { fillStyle: '' }; return new Proxy(state, { get: (target, key) => (key in target ? target[key] : key === 'fillRect' ? (...box) => { fills.push(`${target.fillStyle} ${box.join(',')}`); }
    : key === 'createRadialGradient' ? () => ({ addColorStop() {} }) : () => {}), set: (target, key, value) => { target[key] = value; return true; } }); };
  const canvas = () => { const made = context(); return { width: 0, height: 0, clientWidth: 900, clientHeight: 640, getContext: () => made }; };
  return { fills, canvas, globals: { document: { createElement: canvas }, window: { devicePixelRatio: 1 }, requestAnimationFrame: () => 1, cancelAnimationFrame: () => {} } };
}
function withBoard(run) {
  const board = drawingBoard(), before = Object.fromEntries(Object.keys(board.globals).map(key => [key, Object.getOwnPropertyDescriptor(globalThis, key)]));
  for (const [key, value] of Object.entries(board.globals)) Object.defineProperty(globalThis, key, { value, configurable: true, writable: true });
  try { return run(board); } finally { for (const [key, descriptor] of Object.entries(before)) { if (descriptor) Object.defineProperty(globalThis, key, descriptor); else delete globalThis[key]; } }
}
const OFFICIAL_NAMES = /silksong|hollow\s*knight|hornet|team\s*cherry|pharloom|hallownest|丝之歌|空洞骑士|大黄蜂/i;

test('the thread knights are a style of the scene with a name of their own', () => {
  const { rokOfficeChoices } = office();
  assert.deepEqual(plain(rokOfficeChoices(engine.OFFICE_SCENE.styles)), [['classic', '经典', 'Classic'], ['silk', '丝线骑士', 'Thread knights']]);
  for (const [, zh, en] of engine.OFFICE_SCENE.styles) {
    for (const text of [zh, en]) { assert.doesNotMatch(text, OFFICIAL_NAMES); for (const word of ux.BANNED_WORDS) assert.ok(!text.toLowerCase().includes(word.toLowerCase()), `${text} contains ${word}`); }
  }
  // Nothing the user reads names the game; and no picture comes from anywhere but the drawing code.
  const scene = read('office-engine.js');
  for (const name of ['office.js', 'office-create.js']) assert.doesNotMatch(read(name), OFFICIAL_NAMES, name);
  assert.doesNotMatch(scene.replace(/^\s*\/\/.*$/gm, ''), OFFICIAL_NAMES, 'only a comment says what the style is in the spirit of');
  assert.doesNotMatch(scene, /new Image|\.src\s*=|fetch\(|XMLHttpRequest|data:image|https?:\/\/|atob\(/);
});

test('a portrait follows the theme of its Bot; the robots are drawn as they were', () => withBoard(board => {
  const bot = { id: 'a', color: '#f43b47', shape: 'round', wear: { hat: 'beret', kind: 'suit', cloth: '#3a3550' } }, face = board.canvas();
  const draw = look => { board.fills.length = 0; engine.PixelOffice.portrait(face, look); return [...board.fills]; };
  const robot = draw({ ...bot, sk: 't1' }), named = draw({ ...bot, theme: 'classic', sk: 't2' }), knight = draw({ ...bot, theme: 'silk', sk: 't3' }), unknown = draw({ ...bot, theme: 'neon', sk: 't4' });
  assert.ok(robot.length > 100);
  assert.deepEqual(named, robot);
  assert.deepEqual(unknown, robot, 'a style this scene does not know is the classic one');
  assert.notDeepEqual(knight, robot);
  // Mask of bone and the hat the Bot wears; a picture kept for the robot is not handed out for the knight of the same key.
  assert.ok(knight.some(fill => fill.startsWith('#f3eddd ')) && !robot.some(fill => fill.startsWith('#f3eddd ')));
  assert.ok(knight.some(fill => fill.startsWith('#a82a58 ')) && robot.some(fill => fill.startsWith('#a82a58 ')), 'the beret');
  assert.deepEqual(draw({ ...bot, theme: 'silk', sk: 't1' }), knight);
  // Every head shape has horns of its own.
  const masks = ['round', 'square', 'hex', 'penta', 'drop', 'cloud'].map((shape, index) => draw({ ...bot, shape, theme: 'silk', wear: { ...bot.wear, hat: '' }, sk: `m${index}` }).join('|'));
  assert.equal(new Set(masks).size, 6);
}));

test('a room is drawn in the style it is given, and goes back to the classic one', () => withBoard(board => {
  const bots = [{ id: 'a', color: '#2482ff', shape: 'hex', wear: { hat: '', kind: 'coat', cloth: '#f4f6fb' }, x: 5, y: 5, dir: -1, pose: 'idle', sk: 'r1' }];
  const colors = () => new Set(board.fills.map(fill => fill.split(' ')[0]));
  const scene = engine.PixelOffice.mount(board.canvas(), { scene: 'library', bots, still: true });
  const classic = colors();
  assert.ok(classic.has('#3d6b5c') && !classic.has('#f3eddd'), 'the green wall of the library, and a robot');
  let positions = null;
  board.fills.length = 0;
  // Drawn on the next frame, as the client does when the theme is switched.
  const frames = []; globalThis.requestAnimationFrame = callback => frames.push(callback);
  const again = engine.PixelOffice.mount(board.canvas(), { scene: 'library', style: 'silk', bots: bots.map(bot => ({ ...bot, sk: 'r2' })), still: true, onFrame: at => { positions = at; } });
  const silk = colors();
  assert.ok(!silk.has('#3d6b5c') && silk.has('#f3eddd'), 'walls recolored, and a knight');
  assert.ok(positions.a.top < positions.a.foot);
  let time = 0;
  for (const room of ['office', 'gym', 'roof']) { board.fills.length = 0; again.set({ scene: room, night: room === 'gym' }); frames.pop()(time += 1000); assert.ok(board.fills.length > 500, room); }
  board.fills.length = 0; again.set({ scene: 'library', style: 'classic' }); frames.pop()(time += 1000);
  assert.ok(colors().has('#3d6b5c'), 'and back');
  scene.stop(); again.stop();
}));
