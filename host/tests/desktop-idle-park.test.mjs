// Idle fork desktops were never parked on a local Host (vm-70, 2026-12-19: nine forks, each Xvfb +
// x11vnc + xfwm4 + picom + plank + exec-daemon + Chrome, until the box ran out of memory). The
// shipped forever-box loop (createIdleDesktopPark) reads sand_desktop_idle_park, whose fallback is
// enabled: false and which only the official server turns on. These tests pin the local override,
// its .env knobs, the wiring through the experiments extension, and — with ROKBOT_TEST_HOST_SEED —
// the shipped park decisions under that config.
import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdtemp, readFile, rm } from 'node:fs/promises';
import { existsSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { runInNewContext } from 'node:vm';
import { createLocalCapabilities, desktopIdleParkConfig, DESKTOP_IDLE_PARK_CONFIG } from '../runtime/host-capabilities.mjs';
import { createExtensionStarter } from '../runtime/host-extensions.mjs';

const HOST_DIR = resolve(import.meta.dirname, '..');
const SHIPPED_DEFAULTS = {
  enabled: true, idleMinutes: 30, pressureIdleMinutes: 5,
  pressureAvailablePercent: 15, pressurePsiSomeAvg10: 10, maxParksPerTick: 5,
};

test('sand_desktop_idle_park is on with the shipped thresholds when the .env says nothing', () => {
  assert.deepEqual(desktopIdleParkConfig({}), { config: SHIPPED_DEFAULTS, invalid: [] });
  // Compose passes `${ROKBOT_DESKTOP_IDLE_PARK:-}`: an empty value means unset.
  const empty = Object.fromEntries(['DESKTOP_IDLE_PARK', 'DESKTOP_IDLE_MINUTES', 'DESKTOP_PRESSURE_IDLE_MINUTES',
    'DESKTOP_PRESSURE_AVAILABLE_PERCENT', 'DESKTOP_PRESSURE_PSI', 'DESKTOP_MAX_PARKS_PER_TICK'].map(name => [`ROKBOT_${name}`, ' ']));
  assert.deepEqual(desktopIdleParkConfig(empty), { config: SHIPPED_DEFAULTS, invalid: [] });
});

test('the .env turns idle parking off or tunes it', () => {
  for (const value of ['0', 'false', 'OFF', 'no']) {
    assert.equal(desktopIdleParkConfig({ ROKBOT_DESKTOP_IDLE_PARK: value }).config.enabled, false, value);
  }
  for (const value of ['1', 'true', 'on']) {
    assert.equal(desktopIdleParkConfig({ ROKBOT_DESKTOP_IDLE_PARK: value }).config.enabled, true, value);
  }
  assert.equal(desktopIdleParkConfig({ GROKBOT_DESKTOP_IDLE_PARK: '0' }).config.enabled, false, 'legacy prefix');
  assert.deepEqual(desktopIdleParkConfig({
    ROKBOT_DESKTOP_IDLE_MINUTES: '45', ROKBOT_DESKTOP_PRESSURE_IDLE_MINUTES: '2',
    ROKBOT_DESKTOP_PRESSURE_AVAILABLE_PERCENT: '20.5', ROKBOT_DESKTOP_PRESSURE_PSI: '0',
    ROKBOT_DESKTOP_MAX_PARKS_PER_TICK: '0',
  }), { config: { enabled: true, idleMinutes: 45, pressureIdleMinutes: 2, pressureAvailablePercent: 20.5,
    pressurePsiSomeAvg10: 0, maxParksPerTick: 0 }, invalid: [] });
});

test('values outside the shipped schema keep the default and are named', () => {
  const { config, invalid } = desktopIdleParkConfig({
    ROKBOT_DESKTOP_IDLE_PARK: 'maybe', ROKBOT_DESKTOP_IDLE_MINUTES: '0', ROKBOT_DESKTOP_PRESSURE_IDLE_MINUTES: '1.5',
    ROKBOT_DESKTOP_PRESSURE_AVAILABLE_PERCENT: '101', ROKBOT_DESKTOP_PRESSURE_PSI: '-1', ROKBOT_DESKTOP_MAX_PARKS_PER_TICK: 'x',
  });
  assert.deepEqual(config, SHIPPED_DEFAULTS);
  assert.deepEqual(invalid, ['ROKBOT_DESKTOP_IDLE_PARK', 'ROKBOT_DESKTOP_IDLE_MINUTES', 'ROKBOT_DESKTOP_PRESSURE_IDLE_MINUTES',
    'ROKBOT_DESKTOP_PRESSURE_AVAILABLE_PERCENT', 'ROKBOT_DESKTOP_PRESSURE_PSI', 'ROKBOT_DESKTOP_MAX_PARKS_PER_TICK']);
});

async function capabilitiesFor(t, env) {
  const dir = await mkdtemp(join(tmpdir(), 'rokbot-idle-park-'));
  const logs = [];
  const capabilities = await createLocalCapabilities(dir, { env, log: line => logs.push(line) });
  t.after(async () => { capabilities.close(); await rm(dir, { recursive: true, force: true }); });
  return { capabilities, logs };
}

test('the experiments proxy answers sand_desktop_idle_park and passes every other config through', async t => {
  const { capabilities, logs } = await capabilitiesFor(t, { ROKBOT_DESKTOP_IDLE_MINUTES: '20' });
  const seen = [];
  const original = {
    checkFeatureGate: name => name === 'gate_on',
    getDynamicConfig(name, options) { seen.push([name, options]); return name === DESKTOP_IDLE_PARK_CONFIG ? { enabled: false } : { rules: [] }; },
  };
  const experiments = capabilities.experiments(original);
  assert.deepEqual(logs, [], 'nothing is logged before the loop reads the config');
  const first = experiments.getDynamicConfig(DESKTOP_IDLE_PARK_CONFIG, { disableExposureLog: true });
  assert.deepEqual(first, { ...SHIPPED_DEFAULTS, idleMinutes: 20 });
  first.enabled = false;
  assert.equal(experiments.getDynamicConfig(DESKTOP_IDLE_PARK_CONFIG).enabled, true, 'callers get a copy');
  assert.deepEqual(logs, ['idle desktop park loop running: enabled idleMinutes=20 pressureIdleMinutes=5 '
    + 'pressureAvailablePercent=15 pressurePsiSomeAvg10=10 maxParksPerTick=5'], 'logged once, on the first read');
  assert.deepEqual(experiments.getDynamicConfig('sand_egress_tunnel_private_destinations', { disableExposureLog: true }), { rules: [] });
  assert.deepEqual(seen, [['sand_egress_tunnel_private_destinations', { disableExposureLog: true }]]);
  assert.equal(experiments.checkFeatureGate('gate_on'), true);
});

test('ROKBOT_DESKTOP_IDLE_PARK=0 hands the loop enabled: false; bad values are logged at start', async t => {
  const { capabilities, logs } = await capabilitiesFor(t, { ROKBOT_DESKTOP_IDLE_PARK: '0', ROKBOT_DESKTOP_IDLE_MINUTES: 'soon' });
  assert.deepEqual(logs, ['idle desktop park: ignoring invalid ROKBOT_DESKTOP_IDLE_MINUTES']);
  const experiments = capabilities.experiments({ getDynamicConfig: () => ({ enabled: true }) });
  assert.equal(experiments.getDynamicConfig(DESKTOP_IDLE_PARK_CONFIG).enabled, false);
  assert.match(logs[1], /idle desktop park loop running: disabled$/);
});

test('forever-box reads the override through the Host experiments extension', async t => {
  const dir = await mkdtemp(join(tmpdir(), 'rokbot-idle-park-start-'));
  const saved = Object.fromEntries(['ROKBOT_DATA_DIR', 'GROKBOT_DATA_DIR', 'ROKBOT_STATE_DIR', 'GROKBOT_STATE_DIR', 'ROKBOT_DESKTOP_IDLE_PARK']
    .map(key => [key, process.env[key]]));
  for (const key of Object.keys(saved)) delete process.env[key];
  process.env.ROKBOT_DATA_DIR = dir;
  t.after(async () => {
    for (const [key, value] of Object.entries(saved)) { if (value === undefined) delete process.env[key]; else process.env[key] = value; }
    await rm(dir, { recursive: true, force: true });
  });
  let parkConfig;
  const library = {
    hostExtensionRegistry: [
      { id: 'experiments', start: async () => ({
        checkFeatureGate: () => false,
        // The shipped fallback: off until the official server turns it on.
        getDynamicConfig: name => (name === DESKTOP_IDLE_PARK_CONFIG ? { enabled: false, idleMinutes: 30 } : {}),
      }) },
      // The shipped forever-box tick: { ...DEFAULT_DESKTOP_PARK_CONFIG, ...getDynamicConfig(...) }.
      { id: 'forever-box', start: async context => {
        parkConfig = { desktopEstimateKb: 409600, ...context.deps.experiments.getDynamicConfig(DESKTOP_IDLE_PARK_CONFIG, { disableExposureLog: true }) };
        return {};
      } },
    ],
    startHostExtensions: async ({ extensions, host }) => {
      const apis = {};
      for (const extension of extensions) {
        apis[extension.id] = await extension.start({ host, deps: { experiments: apis.experiments }, onStop() {} });
      }
      return { order: extensions.map(extension => extension.id), apis, stop() {} };
    },
  };
  const logs = [];
  const starter = createExtensionStarter(library, { policy: { models: [] }, model: 'm' });
  await starter({ host: { log: line => logs.push(line), events: { emit() {} } } });
  assert.deepEqual(parkConfig, { desktopEstimateKb: 409600, ...SHIPPED_DEFAULTS });
  assert.ok(logs.includes('idle desktop park loop running: enabled idleMinutes=30 pressureIdleMinutes=5 '
    + 'pressureAvailablePercent=15 pressurePsiSomeAvg10=10 maxParksPerTick=5'), logs.join('\n'));
});

test('host.mjs runs the Host as in-box, the condition the shipped loop is created under', async () => {
  // forever-box: `if (environment.inBox && desktops instanceof SharedDesktopSandBox)`, and
  // readSandHostEnvironment: inBox = env.SAND_HOST_IN_BOX === "1".
  const source = await readFile(join(HOST_DIR, 'runtime/host.mjs'), 'utf8');
  assert.match(source, /SAND_HOST_IN_BOX: '1'/);
});

for (const file of ['compose.yaml', 'compose.host.yaml']) {
  test(`${file} passes the desktop settings of the .env to the Host; the desktop is off unless the .env turns it on`, async () => {
    const compose = await readFile(join(HOST_DIR, 'release', file), 'utf8');
    const host = compose.split(/\n  box:\n/)[0];
    // Off by default on every Host; ROKBOT_REMOTE_BOX_DESKTOP=1 in the .env turns it back on.
    assert.ok(host.includes('      ROKBOT_REMOTE_BOX_DESKTOP: ${ROKBOT_REMOTE_BOX_DESKTOP:-0}\n'), `${file}: desktop default`);
    for (const name of ['ROKBOT_DESKTOP_IDLE_PARK', 'ROKBOT_DESKTOP_IDLE_MINUTES',
      'ROKBOT_DESKTOP_PRESSURE_IDLE_MINUTES', 'ROKBOT_DESKTOP_PRESSURE_AVAILABLE_PERCENT', 'ROKBOT_DESKTOP_PRESSURE_PSI',
      'ROKBOT_DESKTOP_MAX_PARKS_PER_TICK']) {
      assert.ok(host.includes(`      ${name}: \${${name}:-}\n`), `${file}: ${name}`);
    }
  });
}

// The ready-image deployment keeps the same default.
test('docker-compose.images.yml turns the desktop off unless the .env turns it on', async () => {
  const compose = await readFile(join(HOST_DIR, 'release', 'docker-compose.images.yml'), 'utf8');
  assert.ok(compose.split(/\n  box:\n/)[0].includes('      ROKBOT_REMOTE_BOX_DESKTOP: ${ROKBOT_REMOTE_BOX_DESKTOP:-0}\n'));
});

// The shipped decision and loop, cut out of the pinned host-library.cjs (they are not exported).
const seed = process.env.ROKBOT_TEST_HOST_SEED || process.env.PROKBOT_TEST_HOST_SEED;
const seedLibrary = seed && [join(seed, 'host-library.cjs'), join(seed, 'seed/host-library.cjs')].find(existsSync);

async function shippedPark() {
  const text = await readFile(seedLibrary, 'latin1');
  const section = (from, to) => {
    const start = text.indexOf(from), end = text.indexOf(to, start);
    assert.ok(start >= 0 && end > start, `section ${from}`);
    return text.slice(start, end);
  };
  const policy = section('// ../packages/grok-bot-harness/src/box/desktop-park-policy.ts', '// ../packages/grok-bot-harness/src/box/shared-desktop-sand-box.ts');
  const loop = section('// src/host/extensions/forever-box/idle-desktop-park.ts', '// src/host/extensions/forever-box/forever-box-service.ts');
  return runInNewContext(`${policy}\n${loop}\n({ decideDesktopParks, createIdleDesktopPark, DEFAULT_DESKTOP_PARK_CONFIG })`, {
    SAND_BOX_FIRST_FORK_WINDOW_INDEX: 2,
    init_scheduling2() {}, init_errors() {},
    elapsedMs: (since, now) => now - since,
    parseAgentId: id => (/^[0-9a-f-]{36}$/.test(id) ? id : null),
    errorLogTag: error => error?.name ?? 'Error',
  });
}

// Objects made in the vm realm have its prototypes; compare their JSON.
const plain = value => JSON.parse(JSON.stringify(value));
const MIN = 60_000;
const id = n => `00000000-0000-4000-8000-${String(n).padStart(12, '0')}`;
const seat = (windowIndex, lastUsedMinutesAgo, extra = {}) => ({
  agentId: id(windowIndex), windowIndex, running: true, viewerAttached: false,
  lastUsedAtMs: lastUsedMinutesAgo === undefined ? undefined : NOW - lastUsedMinutesAgo * MIN, ...extra,
});
const NOW = 1_797_686_809_000;
const ROOMY = { totalKb: 8_000_000, availableKb: 5_000_000, psiSomeAvg10: 0 };

test('shipped decideDesktopParks under the local config: idle threshold, primary, running turn, viewer', { skip: !seedLibrary && 'set ROKBOT_TEST_HOST_SEED' }, async () => {
  const { decideDesktopParks, DEFAULT_DESKTOP_PARK_CONFIG } = await shippedPark();
  const config = { ...DEFAULT_DESKTOP_PARK_CONFIG, ...desktopIdleParkConfig({}).config };
  const plan = decideDesktopParks({
    nowMs: NOW, idleClockStartMs: NOW - 120 * MIN, memory: ROOMY, config,
    liveAgentIds: new Set([id(5)]),
    seats: [
      seat(1, 600), // the primary desktop :1 is never a candidate
      seat(2, 30), // exactly idleMinutes
      seat(3, 29.9),
      seat(4, 90),
      seat(5, 90), // its Bot is running a turn
      seat(6, 90, { viewerAttached: true }), // someone watches it over VNC
      seat(7, 90, { running: false }),
      seat(8, undefined), // never used since the box clock started: counts from idleClockStartMs
    ],
  });
  assert.equal(plan.underPressure, false);
  assert.deepEqual(plain(plan.parks).map(park => [park.windowIndex, park.reason, park.minIdleSeconds]),
    [[8, 'idle', 1800], [4, 'idle', 1800], [2, 'idle', 1800]]);
});

test('shipped decideDesktopParks: a fresh Host waits idleMinutes; memory pressure parks after 5 minutes; 5 per tick', { skip: !seedLibrary && 'set ROKBOT_TEST_HOST_SEED' }, async () => {
  const { decideDesktopParks, DEFAULT_DESKTOP_PARK_CONFIG } = await shippedPark();
  const config = { ...DEFAULT_DESKTOP_PARK_CONFIG, ...desktopIdleParkConfig({}).config };
  // Host restarted 10 minutes ago: the idle clock starts then, however old the used markers are.
  const fresh = decideDesktopParks({ nowMs: NOW, idleClockStartMs: NOW - 10 * MIN, memory: ROOMY, config,
    liveAgentIds: new Set(), seats: [seat(2, 600), seat(3, 45)] });
  assert.deepEqual(plain(fresh.parks), []);
  // 6% available (< 15%): least recently used seats idle >= 5 minutes, enough to reach 15%.
  const tight = { totalKb: 8_000_000, availableKb: 500_000, psiSomeAvg10: 0 };
  const pressure = decideDesktopParks({ nowMs: NOW, idleClockStartMs: NOW - 10 * MIN, memory: tight, config,
    liveAgentIds: new Set(), seats: [seat(2, 4.9), seat(3, 6), seat(4, 8)] });
  assert.equal(pressure.underPressure, true);
  assert.deepEqual(plain(pressure.parks).map(park => [park.windowIndex, park.reason, park.minIdleSeconds]), [[4, 'pressure', 300], [3, 'pressure', 300]]);
  // PSI some avg10 above 10 is pressure too, with plenty of memory: at least one park.
  const psi = decideDesktopParks({ nowMs: NOW, idleClockStartMs: NOW - 10 * MIN, memory: { ...ROOMY, psiSomeAvg10: 12 }, config,
    liveAgentIds: new Set(), seats: [seat(2, 6), seat(3, 7)] });
  assert.deepEqual(plain(psi.parks).map(park => park.windowIndex), [3]);
  const many = decideDesktopParks({ nowMs: NOW, idleClockStartMs: NOW - 120 * MIN, memory: ROOMY, config,
    liveAgentIds: new Set(), seats: [2, 3, 4, 5, 6, 7, 8].map(n => seat(n, 60 + n)) });
  assert.equal(many.parks.length, 5);
  const capped = decideDesktopParks({ nowMs: NOW, idleClockStartMs: NOW - 120 * MIN, memory: ROOMY,
    config: { ...DEFAULT_DESKTOP_PARK_CONFIG, ...desktopIdleParkConfig({ ROKBOT_DESKTOP_MAX_PARKS_PER_TICK: '0' }).config },
    liveAgentIds: new Set(), seats: [seat(2, 600)] });
  assert.deepEqual(plain(capped.parks), []);
});

test('shipped idle park loop: off by .env, waits for the roster, parks through the seat owner and logs', { skip: !seedLibrary && 'set ROKBOT_TEST_HOST_SEED' }, async t => {
  const { createIdleDesktopPark, DEFAULT_DESKTOP_PARK_CONFIG } = await shippedPark();
  const loop = env => {
    let monotonic = 0, live;
    const logs = [], parked = [];
    let boxNow = NOW;
    const park = createIdleDesktopPark({
      ctx: {}, intervalMs: MIN, clock: { monotonicNow: () => monotonic },
      readConfig: () => ({ ...DEFAULT_DESKTOP_PARK_CONFIG, ...desktopIdleParkConfig(env).config }),
      liveAgentIds: () => live,
      log: line => logs.push(line),
      desktops: {
        snapshotForkDesktops: async () => ({ nowMs: boxNow, memory: ROOMY, seats: [seat(2, 45), seat(3, 45)].map(s => ({ ...s, lastUsedAtMs: NOW - 45 * MIN })) }),
        parkAgentWindow: async (_ctx, agentId, opts) => { parked.push([agentId, opts.minIdleSeconds]); return 'parked'; },
      },
    });
    return { park, logs, parked, setLive: value => { live = value; }, advance: ms => { monotonic += ms; boxNow += ms; } };
  };
  const off = loop({ ROKBOT_DESKTOP_IDLE_PARK: '0' });
  off.setLive(new Set());
  assert.deepEqual(plain(await off.park.tick()), { kind: 'disabled' });

  const on = loop({});
  assert.deepEqual(plain(await on.park.tick()), { kind: 'roster-pending' }, 'no running-turn roster yet: never park');
  on.setLive(new Set([id(3)]));
  // First tick starts the idle clock: nothing is idle for 30 minutes of this Host yet.
  assert.deepEqual(plain((await on.park.tick()).results), []);
  on.advance(30 * MIN);
  const result = await on.park.tick();
  assert.deepEqual(plain(result.results).map(r => [r.windowIndex, r.outcome]), [[2, 'parked']]);
  assert.deepEqual(on.parked, [[id(2), 1800]], 'window :3 belongs to a Bot running a turn');
  assert.deepEqual(on.logs, ['idle desktop park: :2 reason=idle idleMinutes=30 outcome=parked']);
});
