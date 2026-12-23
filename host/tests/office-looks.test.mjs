import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { mkdir, mkdtemp, rm, writeFile } from 'node:fs/promises';
import http from 'node:http';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import test from 'node:test';
import { ClientFeatures, OFFICE_PACK } from '../server/client-features.mjs';
import { checkLook, imageSize, OfficeLooks } from '../server/office-looks.mjs';

// The artwork is not in this repository: a closet with one choice of everything stands in for it.
const COLOR = [['黑', '#111111']];
const CATALOG = { version: 'v1', hair: { short: 's' }, outfit: { suit: 's' }, hat: { cap: 'c' }, eyes: { std: 's' }, glasses: { round: 'r' }, prop: { case: 'c' }, colors: { hair: COLOR, cloth: COLOR, hat: COLOR, eye: COLOR, skin: COLOR }, presets: [] };
const LOOK = { hair: 'short', hairColor: '#111111', outfit: 'suit', outfitColor: '#111111', hat: null, hatColor: '#111111', eyes: 'std', eyeColor: '#111111', glasses: 'round', phone: false, prop: null, skin: '#111111' };
/** Only the head of a PNG: nothing on the Host decodes more. */
const png = (width, height) => { const bytes = Buffer.alloc(48); bytes.writeUInt32BE(0x89504e47); bytes.writeUInt32BE(width, 16); bytes.writeUInt32BE(height, 20); return bytes.toString('base64'); };
const value = (look = LOOK) => ({ look, walk: { crop: [50, 10, 100, 120], cols: 8, rows: 4, image: png(800, 480) }, sit: { crop: [50, 10, 90, 100], cols: 4, rows: 4, image: png(360, 400), depth: png(360, 400) }, face: png(192, 192) });
const folder = async t => { const dir = await mkdtemp(join(tmpdir(), 'office-looks-')); t.after(() => rm(dir, { recursive: true, force: true })); return dir; };
async function closet(dataDir) {
  await mkdir(join(dataDir, 'office-closet', 'parts'), { recursive: true });
  for (const [name, text] of [['catalog.json', JSON.stringify(CATALOG)], ['colors.json', '{}'], ['thumbs.json', '{"set_0":"</script>"}'], ['avatar.js', 'const CELL = 200, look = 0, files = 0;\nexport const build = 1, conflict = 1;'], ['parts/hair_short_hd.webp', 'color'], ['parts/hair_short_hd_m.webp', 'mask'], ['parts/hair_short_hd_d.webp', 'depth']]) await writeFile(join(dataDir, 'office-closet', name), text);
}

test('a look is kept for everyone who can see the Bot, and only for them', async t => {
  const dataDir = await folder(t), canAccess = (user, agent) => user === 'u1' || agent === 'shared';
  await closet(dataDir);
  const looks = new OfficeLooks({ dataDir, canAccess });
  const [{ version }] = await Promise.all([looks.save('u1', 'shared', value()), looks.save('u1', 'own', value())]);
  const again = new OfficeLooks({ dataDir, canAccess });
  assert.deepEqual(Object.keys(await again.list('u1')).sort(), ['own', 'shared']);
  assert.deepEqual(await again.list('u2'), { shared: version });
  assert.deepEqual((await again.get('u2', 'shared')).look, LOOK);
  await assert.rejects(async () => again.get('u2', 'own'), { status: 404 });
  await assert.rejects(async () => again.save('u2', 'own', value()), { status: 404 });
  await assert.rejects(async () => again.remove('u2', 'own'), { status: 404 });
  await again.remove('u1', 'own');
  assert.deepEqual(Object.keys(await again.list('u1')), ['shared']);
  await assert.rejects(again.get('u1', 'own'), { status: 404 });
});

test('only choices of the catalog and pictures of the right size are kept', async t => {
  const dataDir = await folder(t);
  await closet(dataDir);
  const looks = new OfficeLooks({ dataDir, canAccess: () => true }), good = value();
  for (const change of [{ look: { ...LOOK, hair: 'constructor' } }, { look: { ...LOOK, hair: null } }, { look: { ...LOOK, skin: 'red' } }, { look: null }, { face: png(4000, 4000) }, { face: 'data:text/html,x' },
    { walk: { ...good.walk, image: png(30000, 30000) } }, { walk: { ...good.walk, crop: [150, 0, 100, 100] } }, { walk: { ...good.walk, cols: 80 } }, { sit: { ...good.sit, depth: undefined } }]) await assert.rejects(looks.save('u', 'a', { ...good, ...change }), { status: 400 }, JSON.stringify(change).slice(0, 80));
  assert.deepEqual(checkLook({ ...LOOK, extra: 'x' }, CATALOG), LOOK);
  assert.deepEqual(await looks.list('u'), {});
  assert.equal(imageSize(Buffer.from('GIF89a')), null);
});

test('parts are named, never paths', async t => {
  const dataDir = await folder(t);
  await closet(dataDir);
  const looks = new OfficeLooks({ dataDir });
  const bytes = await looks.part('hair_short_hd');
  assert.deepEqual([0, 4, 8].map(at => bytes.readUInt32LE(at)), [5, 4, 5]);
  assert.equal(bytes.subarray(12).toString(), 'colormaskdepth');
  for (const name of ['../catalog', 'hair_short_hd.webp', 'hair', 'hair_long_hd', '']) await assert.rejects(looks.part(name), { status: 404 }, name);
});

test('the closet is offered with the rendered office, over the device routes, to accounts that use it', async t => {
  const dataDir = await folder(t), image = 'UklGRg==', sheet = { sit: { image, depth: image }, walk: { image } };
  const features = await new ClientFeatures({ dataDir, users: () => [{ id: 'u1', name: 'One' }], canAccess: () => true }).load();
  const server = http.createServer((request, response) => features.handleDevice({ request, response, path: request.url, userId: 'u1' }).catch(error => { response.writeHead(error.status ?? 500); response.end(); }));
  await new Promise(resolve => server.listen(0, '127.0.0.1', resolve));
  t.after(() => server.close());
  const call = (path, method = 'GET', body) => fetch(`http://127.0.0.1:${server.address().port}/local/features${path}`, { method, ...(body ? { body: JSON.stringify(body), headers: { 'content-type': 'application/json' } } : {}) });
  const offered = async () => (await (await call('')).json()).features[0].closet;
  await closet(dataDir);
  assert.equal(await offered(), undefined, 'drawn styles have no closet');
  await writeFile(join(dataDir, OFFICE_PACK), JSON.stringify({ version: 1, id: 'yanlin', title: ['x', 'x'], background: image, depth: image, nav: { grid: ['1'], rows: 1, seats: Array(18).fill({}) }, looks: { boss: sheet, assist: sheet, ads: sheet } }));
  assert.match(await offered(), /^[0-9a-f]{16}$/);
  for (const path of ['/office-closet/frame', '/office/looks', '/office/looks/a', '/office/parts/hair_short_hd']) assert.equal((await call(path)).status, 404, `${path} before it is turned on`);
  await features.choose('u1', 'office', { enabled: true, consent: 1 });
  const page = await call('/office-closet/frame'), html = await page.text();
  assert.match(page.headers.get('content-security-policy'), /connect-src 'none'/);
  assert.equal(html.match(/<\/script>/g).length, 2, 'nothing on the page ends its element early');
  const code = /<script type="module"[^>]*>([\s\S]*)<\/script>/.exec(html)[1];
  await writeFile(join(dataDir, 'page.mjs'), code);
  const checked = spawnSync(process.execPath, ['--check', join(dataDir, 'page.mjs')], { encoding: 'utf8' });
  assert.equal(checked.status, 0, checked.stderr); // both files in one module, even where they use the same names
  assert.equal((await call('/office/looks/a', 'PUT', value())).status, 200);
  assert.equal(Object.keys((await (await call('/office/looks')).json()).looks).length, 1);
  assert.equal((await call('/office/looks/a', 'DELETE')).status, 200);
  assert.equal((await call('/office/looks/a')).status, 404);
  assert.equal((await call('/office/parts/hair_short_hd')).headers.get('content-type'), 'application/octet-stream');
});
