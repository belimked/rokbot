import { join } from 'node:path';
import { readJson } from '../server/storage.mjs';
import { defaultHarnessSettings, readHarnessSettings } from '../server/harness-settings.mjs';

const controlled = {
  sand_browser_use_subagent: 'browserUse', sand_user_form: 'userForm',
  agent_prompted_cookie_sync: 'browserLoginImport',
  sand_teach_by_demonstration: 'teachTask',
};
const disabled = new Set(['sand_draft_external_message', 'grok_bot_stripe_link', 'sand_voice_call']);

/**
 * Idle desktop parking (forever-box, host-main.cjs createIdleDesktopPark): every 60 s the shipped
 * loop parks fork desktops (:2 and up) that no running turn and no VNC viewer holds, once idle for
 * idleMinutes, or for pressureIdleMinutes while the box is short of memory. Park keeps the seat,
 * its owner token and the Chrome profile; the next computer use restarts the window. Upstream turns
 * it on from the server (fallback enabled: false); a local Host has no server, so it is on here with
 * the shipped defaults. The instance .env can turn it off (ROKBOT_DESKTOP_IDLE_PARK=0) or tune it.
 */
export const DESKTOP_IDLE_PARK_CONFIG = 'sand_desktop_idle_park';
const desktopIdleParkDefaults = Object.freeze({
  enabled: true, idleMinutes: 30, pressureIdleMinutes: 5,
  pressureAvailablePercent: 15, pressurePsiSomeAvg10: 10, maxParksPerTick: 5,
});
// Same bounds as the shipped schema for sand_desktop_idle_park; anything else keeps the default.
const desktopIdleParkEnv = [
  ['idleMinutes', 'DESKTOP_IDLE_MINUTES', value => Number.isInteger(value) && value > 0],
  ['pressureIdleMinutes', 'DESKTOP_PRESSURE_IDLE_MINUTES', value => Number.isInteger(value) && value > 0],
  ['pressureAvailablePercent', 'DESKTOP_PRESSURE_AVAILABLE_PERCENT', value => value >= 0 && value <= 100],
  ['pressurePsiSomeAvg10', 'DESKTOP_PRESSURE_PSI', value => value >= 0 && value <= 100],
  ['maxParksPerTick', 'DESKTOP_MAX_PARKS_PER_TICK', value => Number.isInteger(value) && value >= 0],
];

/** The sand_desktop_idle_park value for this Host; `invalid` names .env entries that were ignored. */
export function desktopIdleParkConfig(env = process.env) {
  const read = name => {
    const value = String(env[`ROKBOT_${name}`] ?? env[`GROKBOT_${name}`] ?? '').trim();
    return value === '' ? undefined : value;
  };
  const config = { ...desktopIdleParkDefaults }, invalid = [];
  const enabled = read('DESKTOP_IDLE_PARK')?.toLowerCase();
  if (enabled !== undefined) {
    if (['0', 'false', 'off', 'no'].includes(enabled)) config.enabled = false;
    else if (['1', 'true', 'on', 'yes'].includes(enabled)) config.enabled = true;
    else invalid.push('ROKBOT_DESKTOP_IDLE_PARK');
  }
  for (const [key, name, valid] of desktopIdleParkEnv) {
    const raw = read(name);
    if (raw === undefined) continue;
    const value = /^\d+(\.\d+)?$/.test(raw) ? Number(raw) : NaN;
    if (Number.isFinite(value) && valid(value)) config[key] = value;
    else invalid.push(`ROKBOT_${name}`);
  }
  return { config, invalid };
}

function formatDesktopIdlePark(config) {
  return config.enabled
    ? `enabled idleMinutes=${config.idleMinutes} pressureIdleMinutes=${config.pressureIdleMinutes}`
      + ` pressureAvailablePercent=${config.pressureAvailablePercent} pressurePsiSomeAvg10=${config.pressurePsiSomeAvg10}`
      + ` maxParksPerTick=${config.maxParksPerTick}`
    : 'disabled';
}

/** Original stateful services keep their lifetime; only local feature decisions change. */
export async function createLocalCapabilities(directory, { env = process.env, log = message => console.log(`[capabilities] ${message}`) } = {}) {
  const filename = join(directory, 'harness-settings.json');
  const desktopIdlePark = desktopIdleParkConfig(env);
  if (desktopIdlePark.invalid.length > 0) {
    log(`idle desktop park: ignoring invalid ${desktopIdlePark.invalid.join(', ')}`);
  }
  // The shipped loop reads the config only from its own 60 s tick, so the first read proves it runs.
  let desktopIdleParkReported = false;
  const readDesktopIdlePark = () => {
    if (!desktopIdleParkReported) {
      desktopIdleParkReported = true;
      log(`idle desktop park loop running: ${formatDesktopIdlePark(desktopIdlePark.config)}`);
    }
    return { ...desktopIdlePark.config };
  };
  let settings = { ...defaultHarnessSettings }, stopped = false, reading = null;
  const listeners = new Set();
  // Callers that need the current value (a card answer) await the read already in flight.
  function refresh() {
    if (stopped) return Promise.resolve();
    return (reading ??= read().finally(() => { reading = null; }));
  }
  async function read() {
    const stored = await readJson(filename, null);
    const next = readHarnessSettings(stored?.settings ?? defaultHarnessSettings);
    if (JSON.stringify(next) !== JSON.stringify(settings)) {
      settings = next;
      for (const listener of listeners) listener(settings);
    }
  }
  await refresh();
  const timer = setInterval(() => refresh().catch(error => console.warn('[capabilities]', error.name)), 1000);
  timer.unref();
  return {
    get: () => ({ ...settings }), refresh,
    subscribe(listener) { listeners.add(listener); return () => listeners.delete(listener); },
    experiments(original) {
      return new Proxy(original, { get(target, key) {
        if (key === 'checkFeatureGate') return (name, ...args) => name === 'sand_share_bot' ? true : controlled[name] ? settings[controlled[name]] :
          disabled.has(name) ? false : target.checkFeatureGate(name, ...args);
        if (key === 'getDynamicConfig') return (name, ...args) => name === DESKTOP_IDLE_PARK_CONFIG
          ? readDesktopIdlePark() : target.getDynamicConfig(name, ...args);
        const value = Reflect.get(target, key); return typeof value === 'function' ? value.bind(target) : value;
      } });
    },
    close() { stopped = true; clearInterval(timer); listeners.clear(); },
  };
}

export async function startLocalMemory(context, extension, capabilities) {
  let enable;
  const baseExperiments = context.deps?.experiments;
  const experiments = baseExperiments && typeof baseExperiments === 'object'
    ? new Proxy(baseExperiments, { get(target, key) {
        if (key === 'pinGateOnAuthenticatedBootstrap') return (name, callback) => {
          if (name === 'sand_memory_dreaming') { enable = callback; return () => {}; }
          return target.pinGateOnAuthenticatedBootstrap(name, callback);
        };
        const value = Reflect.get(target, key); return typeof value === 'function' ? value.bind(target) : value;
      } })
    : undefined;
  const service = await extension.start(
    experiments ? { ...context, deps: { ...context.deps, experiments } } : context,
  );
  const apply = ({ dreaming }) => {
    if (dreaming) enable?.(true);
    else if (service && 'synthesisService' in service) {
      service.synthesisService?.dispose?.();
      service.synthesisService = null;
    }
  };
  apply(capabilities.get());
  context.onStop(capabilities.subscribe(apply));
  return service;
}
