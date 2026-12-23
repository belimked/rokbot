import assert from 'node:assert/strict';
import { mkdtemp, rm, utimes, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import test from 'node:test';
import { ClientFeatures, OFFICE_PACK, readOfficePack } from '../server/client-features.mjs';
import { OfficeWorld } from '../server/client-features/office/world.js';

// A made-up floor of the real size: open, with a wall across it that has one door. The artwork is not in this repository.
const COLS = 230, ROWS = 170;
const grid = Array.from({ length: ROWS }, (_, r) => Array.from({ length: COLS }, (_, c) => (!r || !c || r === ROWS - 1 || c === COLS - 1 || (r === 50 && (c < 100 || c > 104)) ? '0' : '1')).join(''));
const seats = Array.from({ length: 18 }, (_, i) => ({ name: `s${i}`, face: i % 2 ? 'N' : 'S', x: 10 + i, y: 25, enter: [50 + i * 5, 130] }));
const nav = { cell: 0.2, cols: COLS, rows: ROWS, grid, zones: {}, seats };
const bot = (id, status = 'idle', more = {}) => ({ id, name: id, title: '', status, home: 'library', lastAt: 0, arriving: false, done: false, ...more });

test('a way leads through the door and never through a wall', () => {
  const path = OfficeWorld.route(nav, [20, 20], [20, 100]);
  assert.equal(path[0].dir, path[1].dir);
  for (let i = 1; i < path.length; i++) {
    const [a, b] = [path[i - 1], path[i]];
    assert.ok(Math.abs(a.x - b.x) < 1e-9 || Math.abs(a.y - b.y) < 1e-9, 'four directions only');
    const steps = Math.round((Math.abs(a.x - b.x) + Math.abs(a.y - b.y)) / nav.cell);
    for (let k = 0; k <= steps; k++) { const [c, r] = OfficeWorld.cellOf(nav, a.x + (b.x - a.x) * k / (steps || 1), a.y + (b.y - a.y) * k / (steps || 1)); assert.notEqual(nav.grid[r][c], '0'); }
  }
  assert.equal(OfficeWorld.route(nav, [20, 20], [20, 50]), null);
});

test('everyone is in the one room, whatever the status and however many there are', () => {
  const now = Date.now();
  const bots = Array.from({ length: 60 }, (_, i) => bot(`b${i}`, ['idle', 'busy', 'wait'][i % 3], { home: ['library', 'gym', 'roof', 'office', 'other'][i % 5], lastAt: now - i * 3600e3 }));
  const goals = OfficeWorld.plan(nav, bots, { now }), places = OfficeWorld.places(nav, goals);
  assert.deepEqual([...places.keys()].sort(), bots.map(item => item.id).sort());
  assert.deepEqual([...new Set([...places.values()].map(place => place.room))], [OfficeWorld.ROOM]);
  const taken = [...goals.values()].filter(goal => goal.kind === 'seat').map(goal => goal.seat);
  assert.equal(new Set(taken).size, taken.length, 'one person per seat');
  assert.ok(!taken.includes(17), 'the seat of the boss is the user\'s');
});

test('work is done at a desk, waiting in front of the boss, dozing only after hours of silence', () => {
  const now = Date.now(), old = now - 5 * 3600e3;
  const goals = OfficeWorld.plan(nav, [bot('sys'), bot('a', 'busy'), bot('b', 'wait'), bot('c', 'idle', { lastAt: old }), bot('d', 'idle', { lastAt: now }), bot('e', 'idle', { done: true })], { fixed: ['sys'], now });
  assert.deepEqual([goals.get('sys').seat, goals.get('a').act, goals.get('b').kind, goals.get('b').mood, goals.get('c').act, goals.get('d').kind, goals.get('e').mood], [16, 'type', 'stand', 'alert', 'sleep', 'roam', 'done']);
});

test('a status change of one Bot leaves the desks of the others alone', () => {
  const staff = Array.from({ length: 8 }, (_, i) => bot(`b${i}`, 'busy')), before = OfficeWorld.plan(nav, staff);
  const after = OfficeWorld.plan(nav, staff.map((item, i) => (i === 2 ? { ...item, status: 'wait' } : item)));
  for (const { id } of staff) if (id !== 'b2') assert.equal(after.get(id).seat, before.get(id).seat);
});

test('people look like what they do and differ while there are enough of them', () => {
  const ids = ['ads', 'mail', 'sales', 'assist', 'boss', 'fresh', 'neat'];
  const looks = OfficeWorld.looks([{ id: 'x', name: '小助手' }, { id: 'a', name: '邮件营销' }, { id: 'b', name: '外贸销售' }, { id: 'c', name: '邮箱' }, { id: 'd', name: '无名' }], ids, ['x']);
  assert.deepEqual([looks.get('x'), looks.get('a'), looks.get('b')], ['assist', 'mail', 'sales']);
  assert.equal(new Set(looks.values()).size, 5);
  assert.ok(![...looks.values()].includes('boss'));
});

const image = 'UklGRg==', part = { crop: [0, 0, 1, 1], cols: 4, rows: 4, image, depth: image }, look = { sit: part, walk: part };
const pack = { version: 1, id: 'yanlin', title: ['岩霖办公室', 'Yanlin office'], size: [3108, 2080], background: image, depth: image, nav, looks: { boss: { sit: part }, assist: look, ads: look } };
async function service(t) {
  const dataDir = await mkdtemp(join(tmpdir(), 'office-pack-'));
  t.after(() => rm(dataDir, { recursive: true, force: true }));
  const features = await new ClientFeatures({ dataDir, users: () => [{ id: 'u1', name: 'One' }], fixedBots: () => ['sys', '</script>'] }).load();
  await features.choose('u1', 'office', { enabled: true, consent: 1 });
  return { features, file: join(dataDir, OFFICE_PACK), version: async () => (await features.listFor('u1')).features[0].version };
}

test('the artwork is offered once its file is there, without a restart, and only when it is usable', async t => {
  const { features, file, version } = await service(t), warn = console.warn, first = await version();
  t.after(() => { console.warn = warn; });
  assert.ok(!(await features.frame('u1', 'office')).html.includes('id="office-pack"'));
  await writeFile(file, JSON.stringify(pack));
  const { html } = await features.frame('u1', 'office'), second = await version();
  assert.notEqual(second, first);
  assert.ok(html.includes('const OfficeWorld'));
  const data = JSON.parse(/<script type="application\/json" id="office-pack">(.*?)<\/script>/s.exec(html)[1]);
  assert.deepEqual([data.assistants, data.pack.id, html.match(/<\/script>/g).length], [['sys', '</script>'], 'yanlin', 2]);
  console.warn = () => {};
  await writeFile(file, '{"version":1}'); await utimes(file, new Date(), new Date(Date.now() + 5000));
  assert.equal(await version(), first);
});

test('a pack that is damaged or from another version is refused', () => {
  assert.ok(readOfficePack(JSON.stringify(pack)));
  for (const broken of [{ version: 2 }, { id: 'No' }, { background: '"><script>' }, { nav: { ...nav, seats: [] } }, { looks: { ads: look } }]) assert.equal(readOfficePack(JSON.stringify({ ...pack, ...broken })), null);
  assert.equal(readOfficePack('{'), null);
});
