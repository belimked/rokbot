import assert from 'node:assert/strict';
import { mkdtemp, readFile, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import test from 'node:test';
import { CLIENT_FEATURES, ClientFeatures, featureFrameCsp } from '../server/client-features.mjs';

const USERS = [{ id: 'u1', name: 'One' }, { id: 'u2', name: 'Two' }];
async function service(t, options = {}) {
  const dataDir = options.dataDir ?? await mkdtemp(join(tmpdir(), 'client-features-'));
  if (!options.dataDir) t.after(() => rm(dataDir, { recursive: true, force: true }));
  return Object.assign(await new ClientFeatures({ dataDir, users: () => USERS, ...options }).load(), { dataDir });
}
const office = async (features, user) => (await features.listFor(user)).features.find(item => item.id === 'office');

test('the Host serves the same scene as the packaged one', async () => {
  const [host, packaged] = await Promise.all(['../server/client-features/office/scene.js', '../../windows/tools/desktop-recipes/extensions/office-engine.js']
    .map(path => readFile(new URL(path, import.meta.url), 'utf8')));
  assert.equal(host, packaged, 'copy office-engine.js to host/server/client-features/office/scene.js');
});

test('an answer belongs to the account and survives a restart', async t => {
  const features = await service(t);
  assert.equal((await office(features, 'u1')).enabled, null);
  await features.choose('u1', 'office', { enabled: true, consent: 1 });
  await features.choose('u2', 'office', { enabled: false });
  const again = await service(t, { dataDir: features.dataDir });
  assert.equal((await office(again, 'u1')).enabled, true);
  assert.equal((await office(again, 'u2')).enabled, false);
  assert.deepEqual(again.overview().features.map(({ on, off }) => [on, off]), [[1, 1]]);
  await assert.rejects(features.choose('u1', 'office', { enabled: 'yes' }), { status: 400 });
  await assert.rejects(features.choose('u1', 'other', { enabled: true, consent: 1 }), { status: 404 });
});

test('a feature that needs more data asks again; a refusal stays', async t => {
  const features = await service(t);
  await features.choose('u1', 'office', { enabled: true, consent: 1 });
  await features.choose('u2', 'office', { enabled: false });
  const next = await service(t, { dataDir: features.dataDir, features: [{ ...CLIENT_FEATURES[0], consent: 2 }] });
  const { enabled, renew } = await office(next, 'u1');
  assert.deepEqual([enabled, renew], [null, true]);
  assert.equal((await office(next, 'u2')).enabled, false);
  await assert.rejects(next.frame('u1', 'office'), { status: 404 });
  // A client still showing the old text cannot agree to the new one.
  await next.choose('u1', 'office', { enabled: true, consent: 1 });
  assert.equal((await office(next, 'u1')).enabled, null);
  await next.choose('u1', 'office', { enabled: true, consent: 2 });
  assert.equal((await office(next, 'u1')).enabled, true);
});

test('only the chosen accounts are offered a feature', async t => {
  const features = await service(t);
  await features.choose('u2', 'office', { enabled: true, consent: 1 });
  await assert.rejects(features.save('office', { published: true, audience: 'users', users: ['gone'] }), { status: 400 });
  await features.save('office', { published: true, audience: 'users', users: ['u1', 'gone'], title: ' 像素办公室 ' });
  assert.deepEqual((await office(features, 'u1')).title, { zh: '像素办公室', en: '像素办公室' });
  assert.equal(await office(features, 'u2'), undefined);
  await assert.rejects(features.frame('u2', 'office'), { status: 404 });
  await assert.rejects(features.choose('u2', 'office', { enabled: false }), { status: 404 });
  await features.save('office', { published: false, audience: 'all' });
  assert.deepEqual((await features.listFor('u1')).features, []);
});

test('the frame is sandboxed, offline and only for accounts that turned the feature on', async t => {
  const features = await service(t, { read: async path => path.endsWith('scene.js') ? 'const a = "</script><!--";' : 'run();' });
  await assert.rejects(features.frame('u1', 'office'), { status: 404 });
  await features.choose('u1', 'office', { enabled: true, consent: 1 });
  const { html, csp, version } = await features.frame('u1', 'office');
  assert.equal(html.match(/<\/script>/g).length, 1);
  assert.ok(!html.includes('"</script>') && !html.includes('<!--";'));
  assert.equal((await office(features, 'u1')).version, version);
  for (const rule of ['sandbox allow-scripts', "default-src 'none'", "connect-src 'none'", "webrtc 'block'"]) assert.ok(csp.includes(rule), rule);
  assert.ok(!/allow-same-origin|unsafe-eval|https?:/.test(featureFrameCsp('n')));
});

test('a Host that was never set up sends the packaged interface switches', async t => {
  const features = await service(t);
  const reply = await features.listFor('u1');
  assert.deepEqual(reply.interface, { version: 1, show: { apps: false, manageApps: false, groups: false, experts: true, cost: true, fullSettings: false, fullProfile: false },
    jobs: ['平面设计师', '文员', '跟单', '出图'], contact: '', text: {} });
  assert.deepEqual(features.overview().interfaceDefaults, reply.interface);
  // The list of features is what it was, for clients that read nothing else.
  assert.deepEqual(reply.features.map(item => item.id), ['office']);
});

test('the administrator opens entries and sets job examples; they survive a restart', async t => {
  const features = await service(t);
  await features.saveInterface({ show: { apps: true, manageApps: false, groups: true, experts: false }, jobs: [' 会计 ', '', '会计', '外贸跟单'], contact: ' 找小王  分机 8001 ' });
  const again = await service(t, { dataDir: features.dataDir });
  const saved = (await again.listFor('u2')).interface;
  assert.deepEqual(saved.show, { apps: true, manageApps: false, groups: true, experts: false, cost: true, fullSettings: false, fullProfile: false });
  assert.deepEqual(saved.jobs, ['会计', '外贸跟单']);
  assert.equal(saved.contact, '找小王 分机 8001');
  // No job left: the defaults, never an empty row of examples.
  await again.saveInterface({ show: saved.show, jobs: ['  '] });
  assert.deepEqual(again.interface().jobs, ['平面设计师', '文员', '跟单', '出图']);
});

test('a form with a missing switch or oversized text is refused; wording in the file is kept', async t => {
  const features = await service(t), show = { apps: false, manageApps: false, groups: false, experts: true };
  await assert.rejects(features.saveInterface({ show: { apps: true } }), { status: 400 });
  await assert.rejects(features.saveInterface({ show: { ...show, groups: 'yes' } }), { status: 400 });
  await assert.rejects(features.saveInterface({ show, jobs: ['一二三四五六七八九十一二三'] }), { status: 400 });
  await assert.rejects(features.saveInterface({ show, jobs: ['a', 'b', 'c', 'd', 'e', 'f', 'g'] }), { status: 400 });
  await assert.rejects(features.saveInterface({ show, contact: 'x'.repeat(61) }), { status: 400 });
  await assert.rejects(features.saveInterface({ show, text: { 'Bad Key': 'x' } }), { status: 400 });
  await features.saveInterface({ show, text: { 'hire.title': '招一个帮手' } });
  await features.saveInterface({ show: { ...show, apps: true } });
  assert.deepEqual(features.interface().text, { 'hire.title': '招一个帮手' });
  assert.equal(features.interface().show.apps, true);
});

test('a damaged file gives the defaults field by field', async t => {
  const { interfaceSettings } = await import('../server/client-features.mjs');
  assert.deepEqual(interfaceSettings({ show: { apps: 1, groups: true }, jobs: 'x', contact: 5, text: ['a'] }),
    { version: 1, show: { apps: false, manageApps: false, groups: true, experts: true, cost: true, fullSettings: false, fullProfile: false }, jobs: ['平面设计师', '文员', '跟单', '出图'], contact: '', text: {} });
  assert.deepEqual(interfaceSettings('broken').show, { apps: false, manageApps: false, groups: false, experts: true, cost: true, fullSettings: false, fullProfile: false });
});

test('the cost line and the full settings page: saved when sent, kept when an older form leaves them out', async t => {
  const features = await service(t), show = { apps: false, manageApps: false, groups: false, experts: true };
  await assert.rejects(features.saveInterface({ show: { ...show, cost: 'no' } }), { status: 400 });
  await features.saveInterface({ show: { ...show, cost: false, fullSettings: true } });
  assert.deepEqual(features.interface().show, { ...show, cost: false, fullSettings: true, fullProfile: false });
  await features.saveInterface({ show: { ...show, groups: true } });
  assert.deepEqual(features.interface().show, { ...show, groups: true, cost: false, fullSettings: true, fullProfile: false });
});

test('the full profile page: off by default, saved when sent, kept when an older form leaves it out', async t => {
  const features = await service(t), show = { apps: false, manageApps: false, groups: false, experts: true };
  assert.equal(features.interface().show.fullProfile, false);
  await assert.rejects(features.saveInterface({ show: { ...show, fullProfile: 'yes' } }), { status: 400 });
  await features.saveInterface({ show: { ...show, fullProfile: true } });
  assert.equal(features.interface().show.fullProfile, true);
  await features.saveInterface({ show: { ...show, groups: true } });
  assert.equal(features.interface().show.fullProfile, true);
  assert.equal(features.interface().show.groups, true);
});

test('with the Host desktop off the interface says so, and only then', async t => {
  const { remoteDesktopOn } = await import('../server/index.mjs');
  assert.equal(remoteDesktopOn({}), true, 'unset: the runtime keeps its own default');
  assert.equal(remoteDesktopOn({ ROKBOT_REMOTE_BOX_DESKTOP: '1' }), true);
  for (const value of ['0', 'false', 'OFF', ' no ']) assert.equal(remoteDesktopOn({ ROKBOT_REMOTE_BOX_DESKTOP: value }), false, value);
  const on = await service(t);
  assert.equal('desktop' in (await on.listFor('u1')).interface, false);
  const off = await service(t, { desktop: () => false });
  assert.equal((await off.listFor('u1')).interface.desktop, false);
  assert.equal('desktop' in off.overview().interface, false, 'the administrator form keeps its own switches');
});
