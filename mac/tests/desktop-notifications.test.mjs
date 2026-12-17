// What a delivered Bot update leads to on the desktop: a system toast whose sound the
// client plays itself, so the same setting and the same off switch work on macOS,
// Linux and Windows alike.
import assert from 'node:assert/strict';
import { readFile, mkdtemp, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import path from 'node:path';
import test from 'node:test';
import { fileURLToPath } from 'node:url';

// notification-policy.mjs is generated from the verified official app at patch time and
// its rules are covered by the patcher tests; here every gated transition is let through.
const policyPath = fileURLToPath(new URL('../clients/desktop/notification-policy.mjs', import.meta.url));
await writeFile(policyPath, `export class NotificationDecider {
  constructor() {}
  seedBaseline() {}
  retainOnly() {}
  gateTransitions(list) { return list.map(transition => ({ transition, verdict: 'deliver' })); }
}
`);
const { createNotifications, notificationAgent } = await import('../clients/desktop/notifications.mjs');

class FakeNotification {
  static supported = true;
  static created = [];
  static isSupported() { return FakeNotification.supported; }
  constructor(options) { this.options = options; this.handlers = new Map(); FakeNotification.created.push(this); }
  on(name, handler) { this.handlers.set(name, handler); }
  show() { this.handlers.get('show')?.(); }
  close() { this.handlers.get('close')?.(); }
}

// Two EventSource streams; the test pushes frames in and reads decisions out.
function fakeSubscribe(streams) {
  return (config, route, consume, signal, { onConnected } = {}) => {
    let opened;
    streams[route] = {
      send: data => consume({ data }),
      // The client pulls its baseline when the stream reports it is connected.
      connect: () => { onConnected?.(); opened?.(); },
    };
    const ready = new Promise(resolve => { opened = resolve; });
    const closed = new Promise(resolve => signal.addEventListener('abort', resolve, { once: true }));
    if (route === '/events') setImmediate(() => streams['/events']?.connect());
    return Promise.race([ready, closed]).then(() => closed);
  };
}

const bot = overrides => notificationAgent({
  id: 'bot-1', name: 'Builder', isGroup: false, isRunning: false,
  lastMessageId: 'm-1', lastMessagePreview: 'first reply', snapshotEpoch: 1, snapshotSeq: 1,
  ...overrides,
});

async function harness(t, { protocolLaunch = false, agentId = 'bot-1' } = {}) {
  FakeNotification.created.length = 0;
  const profile = await mkdtemp(path.join(tmpdir(), 'rokbot-notify-'));
  t.after(() => rm(profile, { recursive: true, force: true }));
  const streams = {}, played = [], decisions = [];
  let agents = [bot({ id: agentId })];
  const settle = async () => { for (let i = 0; i < 30; i++) await new Promise(resolve => setImmediate(resolve)); };
  const until = async predicate => {
    for (let i = 0; i < 200; i++) { if (predicate()) return; await settle(); }
    assert.fail(`timed out; decisions so far: ${JSON.stringify(decisions)}`);
  };
  const notices = await createNotifications({
    config: { server: 'http://127.0.0.1:1', token: 't' }, profile, Notification: FakeNotification,
    openAgent: () => {}, onUnauthorized: () => {}, sounds: { play: sound => played.push(sound), stop() {} },
    command: async () => agents, getWindow: () => null, reportDecision: item => decisions.push(item),
    now: () => 1_000, subscribe: fakeSubscribe(streams), protocolLaunch,
  });
  t.after(() => notices.stop());
  await until(() => streams['/events'] && streams['/local/notification-settings/events']);
  // The frequency setting may arrive before the Bots exist; the client holds it until
  // the baseline lands, so the reply below is still the first thing it evaluates.
  streams['/local/notification-settings/events'].send({ frequency: 'every-reply' });
  await settle();
  return {
    notices, played, decisions, profile,
    async reply(preview = 'second reply') {
      agents = [bot({ id: agentId, lastMessageId: 'm-2', lastMessagePreview: preview, snapshotSeq: 2 })];
      streams['/events'].send({ channel: 'agents', payload: { agents } });
      await settle();
    },
    async update(overrides) {
      agents = [bot({ id: agentId, ...overrides })];
      streams['/events'].send({ channel: 'agents', payload: { agents } });
      await settle();
    },
  };
}

test('a Bot reply raises a toast and plays the selected sound', async t => {
  const { notices, played, decisions, reply } = await harness(t);
  const { sound } = notices.getPreferences();
  await reply();
  assert.equal(FakeNotification.created.length, 1);
  const [toast] = FakeNotification.created;
  assert.equal(toast.options.title, 'Builder');
  assert.equal(toast.options.body, 'second reply');
  // The OS sound stays off on purpose: the client plays the chosen sound so the
  // preference (and the off switch) means the same thing on every platform.
  assert.equal(toast.options.silent, true);
  assert.deepEqual(played, [sound]);
  assert.ok(decisions.some(item => item.outcome === 'delivered' && item.sound === sound));
});

test('turning the sound off keeps toasts and stops playback', async t => {
  const { notices, played, decisions, reply } = await harness(t);
  await notices.setPreferences({ sound: 'ping-3-double-tick', playSound: false });
  await reply();
  assert.deepEqual(played, []);
  assert.equal(FakeNotification.created.at(-1)?.options.title, 'Builder');
  assert.ok(decisions.some(item => item.outcome === 'delivered' && item.sound === null));
});

test('the choice is stored in the profile and read back on the next launch', async t => {
  const { notices, profile } = await harness(t);
  await notices.setPreferences({ sound: 'ping-5-chime-b', playSound: false });
  assert.deepEqual(await notices.getPreferences(), { sound: 'ping-5-chime-b', playSound: false, desktop: true });
  const saved = JSON.parse(await readFile(path.join(profile, 'notifications.json'), 'utf8'));
  assert.deepEqual(saved.preferences, { sound: 'ping-5-chime-b', playSound: false, desktop: true });
});

test('the person can turn system notifications off on this computer; saving the sound keeps the choice', async t => {
  const { notices, played, decisions, reply, profile } = await harness(t);
  assert.equal(notices.getPreferences().desktop, true, 'on unless turned off');
  await notices.setPreferences({ ...notices.getPreferences(), desktop: false });
  // The official settings page saves the sound without the switch.
  await notices.setPreferences({ sound: 'ping-2-tick', playSound: true });
  assert.equal(notices.getPreferences().desktop, false);
  assert.equal(JSON.parse(await readFile(path.join(profile, 'notifications.json'), 'utf8')).preferences.desktop, false);
  await reply();
  assert.equal(FakeNotification.created.length, 0);
  assert.deepEqual(played, [], 'no sound either');
  assert.ok(decisions.some(item => item.outcome === 'turned-off'));
  await assert.rejects(notices.setPreferences({ sound: 'ping-2-tick', playSound: true, desktop: 'no' }), /Invalid notification preferences/);

  await notices.setPreferences({ ...notices.getPreferences(), desktop: true });
  await reply('third reply');
  assert.equal(FakeNotification.created.length, 0, 'the same reply is not a new one');
});

test('a toast says whether the work is finished or an answer is needed, with two buttons on Windows', async t => {
  const { reply } = await harness(t, { protocolLaunch: true });
  await reply();
  assert.equal(FakeNotification.created.at(-1).options.title, 'Builder', 'a reply while nothing was running: just the name');
  const xml = FakeNotification.created.at(-1).options.toastXml;
  assert.match(xml, /<actions><action content="(去看看|Take a look)" activationType="protocol" arguments="rokbot-local:\/\/agent\/bot-1"\/><action content="(稍后|Later)" activationType="system" arguments="dismiss"\/><\/actions>/);
});

test('a reply that ends a turn at work is announced as finished', async t => {
  const { update } = await harness(t);
  await update({ isRunning: true, snapshotSeq: 2 });
  await update({ isRunning: false, lastMessageId: 'm-2', lastMessagePreview: 'poster done', snapshotSeq: 3 });
  const shown = FakeNotification.created.at(-1)?.options;
  assert.match(shown?.title ?? '', /^Builder (干完活了|has finished)$/);
  assert.equal(shown.body, 'poster done');
});

test('unknown sounds or a non-boolean switch are rejected', async t => {
  const { notices } = await harness(t);
  await assert.rejects(notices.setPreferences({ sound: 'nope', playSound: true }), /Invalid notification preferences/);
  await assert.rejects(notices.setPreferences({ sound: 'ping-1-open-blip', playSound: 'yes' }), /Invalid notification preferences/);
});

test('protocolLaunch adds Windows protocol-activation toastXml only for valid agent links', async t => {
  const enabled = await harness(t, { protocolLaunch: true, agentId: 'bot-1' });
  await enabled.reply('ready');
  const toastWithXml = FakeNotification.created.at(-1);
  assert.match(toastWithXml.options.toastXml, /activationType="protocol"/);
  assert.match(toastWithXml.options.toastXml, /launch="rokbot-local:\/\/agent\/bot-1"/);
  assert.match(toastWithXml.options.toastXml, /<audio silent="true"\/>/);

  const disabled = await harness(t, { protocolLaunch: false, agentId: 'bot-1' });
  await disabled.reply('ready');
  assert.equal(FakeNotification.created.at(-1).options.toastXml, undefined);

  const invalidId = await harness(t, { protocolLaunch: true, agentId: 'bad id?x=1' });
  await invalidId.reply('ready');
  assert.equal(FakeNotification.created.at(-1).options.toastXml, undefined);
});
