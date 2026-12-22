// Entry of the Android workspace page. It runs before the original renderer (the
// patcher inserts it ahead of the renderer's module script) and plays the role of
// the Electron main process and preload of the desktop client:
//
// - runs the original preload (official-preload.js, copied from the user's own
//   download) against a small `electron` stand-in, so the renderer gets exactly the
//   window.desktop / window.coordinatorPort API it was built for;
// - answers the preload's IPC with the services of mac/clients/desktop, ported in
//   services.js and gateway.js;
// - adds window.localBot, the API that the RokBot renderer patches use.
import officialPreload, { methods as preloadMethods, edges as preloadEdges } from './official-preload.js';
import { boot as androidBoot, native, log, timeout } from './native.js';
import { createGateway } from './gateway.js';
import { installWebviewFrames } from './webview.js';
import { installLayoutFixes, computerStageOpen, phoneBack, showConversation } from './layout.js';
import './desktop/composer-assist.js';
import './desktop/group-create.js';
import './desktop/add-device.js';
import './desktop/apprentice-ux.js';
import './desktop/settings-nav.js';
import './desktop/about-settings.js';
import './desktop/bot-profile.js';
import './desktop/tasks-proactive.js';
import './desktop/voice-call-settings.js';
import './desktop/voice-call-replay.js';
import './desktop/brand-text.js';
import './desktop/list-groups.js';
import { installComposerSuggestions } from './suggestions.js';
import { installAnchorFallback } from './anchor-fallback.js';
import { rokText } from './desktop/i18n.mjs';
import { createModelBridge } from './desktop/model-bridge.mjs';
import { createUxBridge } from './desktop/ux-bridge.mjs';
import {
  auth, themeState, languageState, createStaging, createAttachments, createProfile,
  createVoiceAvailability, mintVoiceCredential, createPersistence, createServices, localFailureFor,
} from './services.js';

// Before the renderer sets any inline style (module scripts run in document order).
const anchorFallback = installAnchorFallback();

// Enable Chromium native AGC for voice calls when echoCancellation is enabled and autoGainControl is omitted.
(() => {
  const md = globalThis.navigator?.mediaDevices;
  if (!md || typeof md.getUserMedia !== 'function' || md.__rokbotVoiceAgcPatched) return;
  md.__rokbotVoiceAgcPatched = true;
  const original = md.getUserMedia.bind(md);
  md.getUserMedia = (constraints) => {
    if (
      constraints &&
      typeof constraints === 'object' &&
      constraints.audio &&
      typeof constraints.audio === 'object' &&
      !Array.isArray(constraints.audio) &&
      constraints.audio.echoCancellation === true &&
      constraints.audio.autoGainControl === undefined
    ) {
      return original({
        ...constraints,
        audio: { ...constraints.audio, autoGainControl: true },
      });
    }
    return original(constraints);
  };
})();

const settings = { theme: 'system', language: 'system', realtimeVoice: false, botColor: false, spellCheck: true, ...androidBoot.settings };
const systemLocale = androidBoot.systemLocale || navigator.language || 'en';
let systemDark = androidBoot.systemDark === true;
let connection = androidBoot.connection ?? {};
let server = connection.server ?? '';
const locale = settings.language === 'system' ? systemLocale : settings.language;
document.documentElement.lang = /^zh/i.test(locale) ? 'zh-CN' : 'en';
document.documentElement.classList.add('rokbot-android');

const theme = themeState(settings, systemDark);
const language = languageState(settings, systemLocale);
const experiments = {
  featureGates: {
    sand_create_temporal_agents: false,
    sand_client_pause: false,
    grok_bot_box_harness_turns_blocked: false,
    sand_profile_photo_edit: true,
    // Recording a demonstration needs the desktop screen; it stays on the computer clients.
    sand_teach_by_demonstration: false,
    publish_user_skills: true,
    // No local browser profile to import cookies from on the phone.
    agent_prompted_cookie_sync: false,
    sand_voice_call: false,
    sand_voice_resumption: false,
  },
  dynamicConfigs: {},
};
const bootSnapshot = {
  mainEdge: 'served', theme, language, experiments,
  isAssistiveTechEnabled: false, isEgressTunnelEnabled: false, isWebauthnProxyEnabled: false,
  isBotColorInChatEnabled: settings.botColor === true,
  egressTunnelStatus: { enabled: false, active: false },
  rosterPhotos: null, computerUseHelperName: 'Grok Bot Computer Use',
};

// ---- IPC towards the renderer -------------------------------------------------------------

const listeners = new Map();
function emitIpc(channel, payload, ports = []) {
  const event = { sender: null, ports };
  for (const listener of [...(listeners.get(channel) ?? [])]) {
    try { listener(event, payload); } catch (error) { log('[ipc listener]', channel, error); }
  }
}
const emit = (name, payload) => emitIpc(`dune-rpc:main:e:${name}`, payload);

// ---- connection, services ----------------------------------------------------------------

let focused = document.visibilityState === 'visible';
let blurredAt = focused ? 0 : Date.now();
const connectionListeners = new Set();
const voiceListeners = new Set();
let profile = null;
let localStatus = null;
const gateway = createGateway({
  onUnauthorized: () => { void native('unauthorized').catch(() => {}); },
  onConnected: () => { reportFocus(); void refreshRole(); },
  onStateChanged: () => reportConnection(),
  onRefused: text => showRefusal(text),
});
// A rename or removal the Host refused: the interface would say nothing, or only 「无法保存」. Once
// per message, and not when the interface's own dialog already shows it (a rename in the list).
let lastRefusal = { text: '', at: 0 };
const REFUSAL_DIALOG_SHOWN = text => [...document.querySelectorAll('[role=dialog],[role=alertdialog]')]
  .some(node => node.textContent?.includes(text));
function showRefusal(text) {
  const now = Date.now();
  if (text === lastRefusal.text && now - lastRefusal.at < 3000) return;
  lastRefusal = { text, at: now };
  setTimeout(() => { if (!REFUSAL_DIALOG_SHOWN(text)) alert(text); }, 400);
}
async function refreshRole() {
  try {
    const status = await gateway.request('/local/status', null, timeout(10000), 'GET');
    if (status && typeof status === 'object') {
      localStatus = status;
      const isMember = status.role === 'member' || status.hostConfigReadOnly === true;
      document.documentElement.classList.toggle('rokbot-role-member', isMember);
      document.documentElement.dataset.rokbotRole = isMember ? 'member' : 'admin';
      reportConnection();
    }
  } catch {}
}
function connectionStatus() {
  const role = localStatus?.role ?? connection.role ?? 'admin';
  const hostConfigReadOnly = localStatus?.hostConfigReadOnly === true || role === 'member';
  return { paired: true, connected: true, server, tailcat: connection.tailcat === true,
    transportPath: connection.transportPath ?? 'direct',
    role, hostConfigReadOnly,
    ...(connection.username ? { username: connection.username } : {}),
    state: gateway.getState(), profile: profile?.current() ?? null, error: '' };
}
function reportConnection() {
  const status = connectionStatus();
  for (const listener of [...connectionListeners]) { try { listener(status); } catch {} }
}
function reportFocus() {
  void gateway.command('setWindowFocused', { isFocused: focused }).catch(() => {});
  void gateway.request('/local/device', { foreground: focused }, undefined, 'PUT').catch(() => {});
  if (focused) {
    void profile?.refresh().catch(() => {});
    emit('window-focus', {});
  }
}

profile = createProfile({ request: gateway.request, server, emit, onChange: reportConnection });
const voice = createVoiceAvailability({ request: gateway.request, experiments, emit, getPreference: () => settings.realtimeVoice === true });
const persistence = createPersistence(androidBoot.persistence);
const voiceCallSettings = globalThis.RokBotVoiceCallSettings ?? null;
const VOICE_CALL_KEY = 'rokbot:voice-call-settings';
let voiceCallAgentId = '';
const staging = createStaging();
const attachments = createAttachments({ command: gateway.command, staging,
  onProgress: progress => emit('attachment-commit-progress', progress) });

let deepLinksReady = false;
let pendingAgent = androidBoot.pendingAgent ?? null;
let viewingAgentId = '';
function openAgent(id) {
  pendingAgent = id;
  viewingAgentId = typeof id === 'string' ? id : viewingAgentId;
  if (!deepLinksReady) return;
  pendingAgent = null;
  showConversation();
  emit('focus-agent', { id });
  void native('ready').catch(() => {});
}

/**
 * Opens a Bot from a notification or link at start-up. The interface drops a focus request
 * that arrives before its Bot list, so this waits for the first row; a Bot that no longer
 * exists stays closed instead of opening an empty conversation.
 */
async function openListedAgent(id) {
  const agents = await gateway.command('listAgents').catch(() => null);
  if (Array.isArray(agents) && !agents.some(agent => agent?.id === id)) return;
  await new Promise(resolve => {
    const listed = () => document.querySelector('[data-agent-id]');
    if (listed()) return resolve();
    const observer = new MutationObserver(() => { if (listed()) done(); });
    const timer = setTimeout(done, 15000);
    function done() { observer.disconnect(); clearTimeout(timer); resolve(); }
    observer.observe(document.documentElement, { childList: true, subtree: true });
  });
  setTimeout(() => { showConversation(); emit('focus-agent', { id }); }, 0);
}

function backgroundColor() {
  const parse = value => /^rgba?\((\d+),\s*(\d+),\s*(\d+)(?:,\s*([\d.]+))?\)$/.exec(value ?? '');
  for (const element of [document.querySelector('#root > *'), document.body, document.documentElement]) {
    if (!element) continue;
    const match = parse(getComputedStyle(element).backgroundColor);
    if (match && (match[4] === undefined || Number(match[4]) > 0.9))
      return `#${match.slice(1, 4).map(value => Number(value).toString(16).padStart(2, '0')).join('')}`;
  }
  return theme.resolved === 'dark' ? '#111111' : '#ffffff';
}
let chromeTimer = 0, lastChrome = '';
function applyChrome() {
  clearTimeout(chromeTimer);
  // Wait for the renderer to apply the theme before the system bars follow it.
  chromeTimer = setTimeout(() => {
    const chrome = { dark: theme.resolved === 'dark', background: backgroundColor() };
    const key = JSON.stringify(chrome);
    if (key === lastChrome) return;
    lastChrome = key;
    void native('theme', chrome).catch(() => { lastChrome = ''; });
  }, 120);
}

const services = createServices({
  gateway, server, emit, settings, systemLocale, theme, language, boot: bootSnapshot, experiments,
  profile, voice, persistence, attachments,
  reconnectStreams: () => gateway.reconnectStreams(),
  systemDark: () => systemDark,
  applyChrome,
  // The web client (web/client) runs this bridge too and has its own sign-in page.
  showConnection: () => { location.assign(androidBoot.connectPage ?? '/app/client/connect.html'); return null; },
  disconnect: async () => { await native('disconnect'); return null; },
  deepLinksReady: async () => {
    deepLinksReady = true;
    const fromShell = await native('ready').then(value => value.pendingAgent).catch(() => null);
    const id = fromShell ?? pendingAgent;
    pendingAgent = null;
    if (id) void openListedAgent(id);
    return null;
  },
  voicePreferenceChanged: enabled => {
    for (const listener of [...voiceListeners]) { try { listener(enabled); } catch {} }
  },
  onSettingsChanged: key => { if (key === 'theme') applyChrome(); },
  onViewingAgentChanged: id => { viewingAgentId = typeof id === 'string' ? id : ''; },
});

// ---- the Electron stand-in for the original preload ---------------------------------------

const methodNames = new Set(preloadMethods);
// The 1.1.0 desktop mount panels and Spotlight are official windows this client never opens.
const otherEdges = new Set(Object.keys(preloadEdges ?? {}));
const ports = new Set();
async function invoke(channel, args) {
  if (channel === 'dune-rpc:main:probe') return { ok: true, value: methodNames.has(args) || services.has(args) };
  if (channel.startsWith('dune-rpc:main:m:')) {
    const method = channel.slice('dune-rpc:main:m:'.length);
    try { return { ok: true, value: await services.call(method, args) }; }
    catch (error) { return { ok: false, failure: localFailureFor(error) ?? { code: 'edge/handler-failed', detail: error?.message ?? String(error) } }; }
  }
  const edge = /^dune-rpc:([a-z][a-z-]*):(probe|m:)/.exec(channel);
  if (edge && otherEdges.has(edge[1])) return edge[2] === 'probe' ? { ok: true, value: false }
    : { ok: false, failure: { code: 'edge/unknown-method', detail: `The local client does not provide ${edge[1]}` } };
  if (channel === 'sand:coordinator-port-request') {
    const { port1, port2 } = new MessageChannel();
    const dispose = gateway.attach(port1);
    ports.add(dispose);
    setTimeout(() => emitIpc('sand:coordinator-port', null, [port2]), 0);
    return undefined;
  }
  if (channel.startsWith('dune-rpc:')) return { ok: false, failure: { code: 'edge/unavailable', detail: 'Not available on Android' } };
  return undefined;
}
function sendSync(channel) {
  if (channel === 'sand:boot-snapshot-sync') return bootSnapshot;
  if (channel === 'rokbot-local:locale' || channel === 'grokbot-local:locale') return locale;
  return undefined;
}
const ipcRenderer = {
  invoke: (channel, ...args) => invoke(channel, args[0]),
  send: () => {},
  sendSync: channel => sendSync(channel),
  postMessage: (_channel, _message, transfer) => { for (const port of transfer ?? []) port?.close?.(); },
  on(channel, listener) {
    if (!listeners.has(channel)) listeners.set(channel, new Set());
    listeners.get(channel).add(listener);
    return ipcRenderer;
  },
  once(channel, listener) {
    const wrapper = (...args) => { ipcRenderer.off(channel, wrapper); listener(...args); };
    return ipcRenderer.on(channel, wrapper);
  },
  off(channel, listener) { listeners.get(channel)?.delete(listener); return ipcRenderer; },
  removeListener(channel, listener) { return ipcRenderer.off(channel, listener); },
  removeAllListeners(channel) { if (channel) listeners.delete(channel); else listeners.clear(); return ipcRenderer; },
};
const electron = {
  ipcRenderer,
  contextBridge: { exposeInMainWorld: (name, api) => Object.defineProperty(window, name, { value: api, configurable: true }) },
  webFrame: { getZoomFactor: () => 1 },
  // Browsers have no file paths. A placeholder lets the official preload stage a picked file by
  // "path" (services.js stageAttachmentPath), so it is read in slices instead of all at once.
  webUtils: { getPathForFile: file => staging.pathForFile(file) },
};
const preloadProcess = { platform: 'android', type: 'renderer', argv: [], env: {}, versions: {}, getSystemVersion: () => '' };

const modelBridge = createModelBridge({
  getGateway: () => gateway,
  getConnected: () => gateway.getState() !== 'disconnected',
  text: rokText,
});

function canvasId(value) {
  const id = String(value ?? '').toLowerCase();
  if (!/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/.test(id)) throw new Error('画布不存在');
  return id;
}

window.localBot = Object.freeze({
  locale,
  platform: 'android',
  openManagement: () => {
    if (localStatus?.role === 'member' || localStatus?.hostConfigReadOnly === true) return;
    void native('open-external', { url: `${server}/admin` }).catch(() => {});
  },
  updateProfile: async (id, fields) => {
    if (typeof id !== 'string' || !fields || Object.entries(fields).some(([key, value]) => !['title', 'description'].includes(key) || typeof value !== 'string'))
      throw new Error('Invalid Bot profile');
    const agents = await gateway.command('listAgents');
    const current = agents.find(agent => agent.id === id);
    if (!current) throw new Error(rokText('Bot 不存在', 'Bot not found'));
    return gateway.command('updateAgent', { id, profile: { name: current.name, title: current.title ?? '', description: current.description ?? '', ...fields } });
  },
  connectionStatus: async () => {
    await profile.refresh().catch(() => {});
    const latest = await native('status').catch(() => null);
    if (latest) { connection = latest; server = latest.server ?? server; }
    return connectionStatus();
  },
  mintVoiceCredential: async agentId => {
    try {
      if (settings.realtimeVoice !== true) throw new Error(rokText('请启用实时语音。', 'Enable realtime voice.'));
      const voice = voiceCallSettings?.requestVoice(voiceCallSettings.readPreference(persistence.readClientPersistence({ key: VOICE_CALL_KEY }), agentId));
      const credential = await mintVoiceCredential({ request: gateway.request }, agentId, voice);
      voiceCallAgentId = agentId;
      return { ok: true, credential };
    // 1.1.0 reads a missing usage refusal as a usage limit; this failure is never one.
    } catch (error) { return { ok: false, fault: { reason: 'unavailable' }, usageRefusal: null, detail: error.message }; }
  },
  getVoicePreference: () => services.call('getRealtimeVoiceEnabled'),
  setVoicePreference: enabled => services.call('setRealtimeVoiceEnabled', { enabled }),
  onVoicePreferenceChanged: callback => { voiceListeners.add(callback); return () => voiceListeners.delete(callback); },
  pair: async args => {
    try {
      const result = await native('pair', {
        server: args?.server ?? '',
        key: args?.key ?? '',
        ...(args?.mode !== undefined ? { mode: args.mode } : {}),
        ...(args?.username !== undefined ? { username: args.username } : {}),
        ...(args?.password !== undefined ? { password: args.password } : {}),
        edit: args?.edit === true,
        ...(args?.keepPrevious === true ? { keepPrevious: true } : {}),
        ...(args?.tailcat === true ? { tailcat: true } : {}),
      });
      if (result?.ok && result.connection) {
        connection = result.connection;
        server = connection.server ?? server;
        reportConnection();
      }
      return result;
    } catch (error) { return { ok: false, error: error.message }; }
  },
  disconnect: async () => { await native('disconnect'); return { ok: true }; },
  listAccounts: () => native('accounts-list'),
  switchAccount: accountId => native('accounts-switch', { accountId }),
  removeAccount: accountId => native('accounts-remove', { accountId }),
  onConnectionChanged: callback => { connectionListeners.add(callback); return () => connectionListeners.delete(callback); },
  pushState: () => native('push-state'),
  configurePush: config => native('push-config', config),
  testPush: agentId => native('push-test', { agentId: agentId ?? '' }),
  updateStatus: () => native('update-status'),
  checkForUpdates: () => native('update-check'),
  installUpdate: expectedVersion => native('update-install', { expectedVersion: expectedVersion ?? '' }),
  getLocalStatus: () => modelBridge.getLocalStatus(),
  listAgents: async () => {
    const reply = await gateway.command('listAgents', {}, timeout(15000));
    return Array.isArray(reply) ? reply : (Array.isArray(reply?.agents) ? reply.agents : []);
  },
  changePassword: ({ currentPassword, newPassword } = {}) => gateway.request('/local/account/password', { currentPassword, newPassword }, timeout(15000), 'POST'),
  getModelConfig: () => modelBridge.getModelConfig(),
  getUsage: payload => modelBridge.getUsage(payload),
  updateModelConfig: payload => modelBridge.updateModelConfig(payload),
  fetchModelCatalog: payload => modelBridge.fetchModelCatalog(payload),
  testModelConfig: payload => modelBridge.testModelConfig(payload),
  forceReloadModel: payload => modelBridge.forceReloadModel(payload),
  getSuggestionsSettings: () => gateway.request('/local/suggestions/settings', null, timeout(10000), 'GET'),
  updateSuggestionsSettings: payload => gateway.request('/local/suggestions/settings', payload, timeout(10000), 'PUT'),
  addQuickPhrase: text => gateway.request('/local/suggestions/phrases', { text }, timeout(10000), 'POST'),
  updateQuickPhrase: (id, text) => gateway.request(`/local/suggestions/phrases/${encodeURIComponent(id)}`, { text }, timeout(10000), 'PUT'),
  deleteQuickPhrase: id => gateway.request(`/local/suggestions/phrases/${encodeURIComponent(id)}`, null, timeout(10000), 'DELETE'),
  reorderQuickPhrases: ids => gateway.request('/local/suggestions/phrases/reorder', { ids }, timeout(10000), 'PUT'),
  downloadAttachmentsZip: payload => services.call('downloadAttachmentsZip', payload),
  // Canvases (desktop recipe extensions/canvas.js): the web listener serves private canvas frames
  // to this page's session, so frames load from the page's own origin.
  canvasList: ({ agentId } = {}) => gateway.request(`/local/canvases?agentId=${encodeURIComponent(agentId ?? '')}`, null, timeout(15000), 'GET'),
  canvasGet: ({ id } = {}) => gateway.request(`/local/canvases/${canvasId(id)}`, null, timeout(15000), 'GET'),
  canvasSetVisibility: ({ id, visibility } = {}) => gateway.request(`/local/canvases/${canvasId(id)}/visibility`, { visibility }, timeout(15000), 'POST'),
  canvasRegenerateLink: ({ id } = {}) => gateway.request(`/local/canvases/${canvasId(id)}/link`, {}, timeout(15000), 'POST'),
  canvasDelete: ({ id } = {}) => gateway.request(`/local/canvases/${canvasId(id)}`, null, timeout(15000), 'DELETE'),
  canvasOpenExternal: url => native('open-external', { url }),
  canvasFrameUrl: ({ id, theme } = {}) => `/canvas/app/${canvasId(id)}/frame?theme=${theme === 'dark' ? 'dark' : 'light'}`,
  tasksOverview: () => gateway.request('/local/tasks/overview', null, timeout(15000), 'GET'),
  tasksGet: agentId => gateway.request(`/local/tasks/${encodeURIComponent(String(agentId ?? ''))}`, null, timeout(15000), 'GET'),
  tasksMutate: (agentId, payload) => gateway.request(`/local/tasks/${encodeURIComponent(String(agentId ?? ''))}/mutate`, payload ?? {}, timeout(15000), 'POST'),
  tasksNudge: (agentId, payload) => gateway.request(`/local/tasks/${encodeURIComponent(String(agentId ?? ''))}/nudge`, payload ?? {}, timeout(90000), 'POST'),
  proactiveSettingsGet: () => gateway.request('/local/proactive/settings', null, timeout(15000), 'GET'),
  proactiveSettingsPut: payload => gateway.request('/local/proactive/settings', payload ?? {}, timeout(15000), 'PUT'),
  proactiveHistory: opts => {
    const params = new URLSearchParams();
    if (opts?.agentId) params.set('agentId', String(opts.agentId));
    if (opts?.limit) params.set('limit', String(opts.limit));
    const qs = params.toString();
    return gateway.request(`/local/proactive/history${qs ? `?${qs}` : ''}`, null, timeout(15000), 'GET');
  },
  proactiveTrigger: (agentId, payload) => gateway.request(`/local/proactive/${encodeURIComponent(String(agentId ?? ''))}/trigger`, payload ?? {}, timeout(90000), 'POST'),
  onTaskProgress: callback => gateway.onChannel('task-progress', callback),
  onAutomations: callback => gateway.onChannel('automations', callback),
});

officialPreload(name => {
  if (name === 'electron') return electron;
  throw new Error(`Cannot find module '${name}'`);
}, preloadProcess);

installWebviewFrames({ hostOrigin: () => server, vncOrigin: androidBoot.vncOrigin, tailcat: () => connection.tailcat === true, desktopTicket: gateway.desktopTicket });
globalThis.__rokbotProfile = Object.freeze({
  getAgent: id => gateway.command('getAgent', { id }),
  setNotify: (id, isEnabled) => gateway.command('setAgentNotifyOnUpdates', { id, isEnabled }),
  // Routines are the Host's automations; `getAgentWorkflows` lists the Bot's skills.
  getAutomations: id => gateway.command('getAgentAutomations', { id }),
  getModelConfig: () => modelBridge.getModelConfig(),
  getUsage: id => modelBridge.getUsage(id ? { report: { range: 'today', agent: id, limit: 0 } } : {}),
  openSettings: () => emit('open-settings', {}),
});
installLayoutFixes();
globalThis.RokBotBrandText?.installBrandTextRebrand?.({ document });
installComposerSuggestions({ request: gateway.request, locale, getViewingAgentId: () => viewingAgentId });
// The grouped settings navigation (same code as the desktop preload's settings-nav-loader.cjs).
const settingsNavUi = globalThis.RokBotSettingsNav?.installSettingsNav?.({ document, locale });
if (settingsNavUi && typeof MutationObserver === 'function') {
  let syncingNav = false;
  const isOwnNavMutation = m => {
    const target = m.target;
    if (!target) return false;
    if (target === document.documentElement && m.type === 'attributes' && m.attributeName === 'class') return true;
    return typeof target.closest === 'function' && Boolean(target.closest('.rokbot-settings-nav-host, [data-rokbot-settings-pane], [data-rokbot-proactive-page], [data-rokbot-proactive-nav], [data-rokbot-about-settings], [data-rokbot-about-page], [data-rokbot-about-nav], [data-rokbot-suggestions-page], [data-rokbot-suggestions-nav]'));
  };
  let navObserver = null;
  const runNavSync = () => {
    if (syncingNav) return;
    syncingNav = true;
    try { settingsNavUi.sync(); } finally {
      navObserver?.takeRecords?.();
      syncingNav = false;
    }
  };
  navObserver = new MutationObserver(mutations => {
    if (mutations.every(isOwnNavMutation)) return;
    runNavSync();
  });
  navObserver.observe(document.documentElement, { childList: true, subtree: true, attributes: true, attributeFilter: ['aria-current', 'data-active', 'class'] });
  runNavSync();
}
globalThis.RokBotAboutSettings?.installAboutSettings?.({
  document,
  window,
  locale,
  version: androidBoot.appVersion || '',
});
// The gear in the call bar (mac/clients/desktop/voice-call-settings.cjs): the voice and speed are
// kept per Bot in the client persistence, sent with the next call and applied to the active one.
voiceCallSettings?.installVoiceCallSettings({
  document,
  window,
  locale,
  load: async () => ({
    agentId: voiceCallAgentId,
    options: await gateway.request('/local/voice/options', null, timeout(10000), 'GET'),
    preference: voiceCallSettings.readPreference(persistence.readClientPersistence({ key: VOICE_CALL_KEY }), voiceCallAgentId),
  }),
  save: async (agentId, voice) => {
    if (typeof agentId !== 'string' || !/^[A-Za-z0-9_-]{1,256}$/.test(agentId)) throw new Error('Invalid Bot id');
    const stored = voiceCallSettings.writePreference(persistence.readClientPersistence({ key: VOICE_CALL_KEY }), agentId, voice);
    await persistence.writeClientPersistence({ key: VOICE_CALL_KEY, value: stored });
    const preference = voiceCallSettings.readPreference(stored, agentId);
    const result = await gateway.request('/local/voice/preference', { agentId, voice: voiceCallSettings.requestVoice(preference) ?? {} },
      timeout(10000), 'PUT').catch(() => ({ applied: false }));
    return { applied: result?.applied === true, preference };
  },
});
// Saved voice-call turn replay buttons (mac/clients/desktop/voice-call-replay.cjs).
globalThis.RokBotVoiceCallReplay?.installVoiceCallReplay({
  document,
  window,
  locale,
  getViewingAgentId: () => viewingAgentId,
  replay: async ({ agentId, speaker, text }) => {
    const resolvedId = (typeof agentId === 'string' && agentId.trim()) ? agentId.trim() : viewingAgentId;
    const voice = voiceCallSettings?.requestVoice?.(
      voiceCallSettings.readPreference(persistence.readClientPersistence({ key: VOICE_CALL_KEY }), resolvedId),
    ) ?? null;
    return gateway.request('/local/voice/replay', {
      agentId: resolvedId,
      speaker,
      text,
      ...(voice ? { voice } : {}),
    }, timeout(60000), 'POST');
  },
});
// Task progress strip/drawer & Proactive interaction settings (mac/clients/desktop/tasks-proactive.cjs).
const tasksProactiveController = globalThis.RokBotTasksProactive?.installTasksProactive?.({
  document,
  window,
  locale,
  getViewingAgentId: () => viewingAgentId,
  listOverview: () => window.localBot.tasksOverview(),
  getSnapshot: agentId => window.localBot.tasksGet(agentId),
  mutateTask: (agentId, payload) => window.localBot.tasksMutate(agentId, payload),
  nudgeTask: (agentId, payload) => window.localBot.tasksNudge(agentId, payload),
  getProactiveSettings: () => window.localBot.proactiveSettingsGet(),
  saveProactiveSettings: payload => window.localBot.proactiveSettingsPut(payload),
  getProactiveHistory: opts => window.localBot.proactiveHistory(opts),
  triggerProactive: (agentId, payload) => window.localBot.proactiveTrigger(agentId, payload),
  onTaskProgress: cb => window.localBot.onTaskProgress(cb),
});
globalThis.__rokbotTasksProactiveController = tasksProactiveController;
// Data for the desktop Bot details page (mac/clients/desktop/bot-profile.cjs).
globalThis.RokBotBotProfile?.installBotProfile?.({
  document,
  window,
  locale,
  getViewingAgentId: () => viewingAgentId,
  usage: () => modelBridge.getUsage({}),
  modelConfig: () => modelBridge.getModelConfig(),
  connection: () => window.localBot.connectionStatus(),
  openSettings: () => emit('open-settings', {}),
  getTaskProgress: id => window.localBot.tasksGet(id),
  getProactiveSettings: () => window.localBot.proactiveSettingsGet(),
  saveProactiveSettings: payload => window.localBot.proactiveSettingsPut(payload),
  triggerProactive: (id, payload) => window.localBot.proactiveTrigger(id, payload),
  openTaskDrawer: id => tasksProactiveController?.openDrawer?.(id),
  onTaskProgress: cb => window.localBot.onTaskProgress(cb),
  onAutomations: cb => window.localBot.onAutomations(cb),
});
globalThis.RokBotGroupCreate?.installGroupCreate?.({
  document,
  window,
  locale,
  listAgents: () => gateway.command('listAgents', {}),
  createGroup: body => gateway.command('createGroup', body),
  openAgent,
});
// "Take on an apprentice", the state of each member and whether there is room
// (mac/clients/desktop/apprentice-ux.cjs), through the same requests as the desktop main process.
// No software of this computer is used here, so Settings has no switch for it.
// "Feedback" opens the help center's page in a new tab. The tab is opened during the click (a
// later one would be blocked as a pop-up) and sent to the signed address once the Host answers;
// it gets no handle on this page.
function openFeedback(address) {
  const tab = window.open('', '_blank');
  if (tab) tab.opener = null;
  return address.then(url => {
    if (!url) { tab?.close(); return; }
    if (tab && !tab.closed) tab.location.replace(url);
    else window.open(url, '_blank', 'noopener,noreferrer');
  }, error => { tab?.close(); throw error; });
}
const uxBridge = createUxBridge({ request: gateway.request, command: gateway.command, openAgent, version: () => androidBoot.appVersion || '', openFeedback });
globalThis.__rokbotApprenticeUx = globalThis.RokBotApprenticeUx?.installApprenticeUx?.({
  document,
  window,
  locale,
  call: (action, payload) => uxBridge.handle({ ...payload, action }),
  getViewingAgentId: () => viewingAgentId,
  onProgress: callback => window.localBot.onTaskProgress(() => callback()),
  openSettings: () => emit('open-settings', {}),
});
if (anchorFallback) log(`[webview] CSS anchor positioning fallback active (${navigator.userAgent.match(/Chrome\/[\d.]+/)?.[0] ?? 'unknown'})`);

// ---- Android shell events and the back gesture --------------------------------------------

function visible(element) {
  const box = element.getBoundingClientRect();
  return box.width > 0 && box.height > 0 && getComputedStyle(element).visibility !== 'hidden';
}
function back() {
  const overlay = [...document.querySelectorAll('[role="dialog"], [role="alertdialog"], [role="menu"], [role="listbox"], [aria-modal="true"], [data-radix-popper-content-wrapper]')]
    .filter(visible).pop();
  if (overlay) {
    const target = document.activeElement && document.activeElement !== document.body ? document.activeElement : overlay;
    for (const type of ['keydown', 'keyup'])
      target.dispatchEvent(new KeyboardEvent(type, { key: 'Escape', code: 'Escape', keyCode: 27, which: 27, bubbles: true, cancelable: true }));
    return 'handled';
  }
  // Neither the large computer view nor the details pane closes on Escape; use their buttons.
  const button = computerStageOpen()
    ? document.querySelector('.sand-computer-fullscreen .sand-computer-top-bar__actions button')
    : paneBackButton() ?? [...document.querySelectorAll('[data-rokbot-back]')].filter(visible).pop();
  if (button) { button.click(); return 'handled'; }
  // On a phone a conversation is a screen of its own; back returns to the Bot list.
  return phoneBack() ? 'handled' : 'exit';
}

/** In a details sub-page (such as Bot settings) back returns to the details; otherwise it closes the pane. */
function paneBackButton() {
  const pane = document.querySelector('.sand-info-pane[data-open="true"]');
  if (!pane || !visible(pane)) return null;
  const profileBack = pane.querySelector('.rokbot-bot-profile:not([hidden]) .rokbot-bot-profile__back');
  if (profileBack && visible(profileBack)) return profileBack;
  return [...pane.querySelectorAll('.sand-info-pane__back button')].find(visible)
    ?? [...pane.querySelectorAll('.sand-info-pane__actions button')].filter(visible).pop() ?? null;
}

let resumeInFlight = null;
let lastReconnectAt = 0;

function runResumeRecovery({ reason = '', awayMs = 0, staleMs = Infinity, force = false } = {}) {
  if (resumeInFlight && !force) return resumeInFlight;
  const previous = resumeInFlight;
  const task = (async () => {
    if (previous) await previous.catch(() => {});
    const resumeResult = await native('resume', {
      ...(reason ? { reason } : {}),
      awayMs,
      staleMs: Number.isFinite(staleMs) ? staleMs : -1,
      ...(force ? { force: true } : {}),
    }, { signal: timeout(4500) }).catch(() => null);
    if (!focused) return;
    const forceStreams = Boolean(resumeResult?.reconnected || force || reason === 'online' || awayMs >= 5000 || staleMs >= 12000);
    if (gateway.reconnectStreams({ onlyIfStaleMs: forceStreams ? 0 : 12000 })) {
      lastReconnectAt = Date.now();
    }
    reportFocus();
    void voice.refresh();
  })().finally(() => {
    if (resumeInFlight === task) resumeInFlight = null;
  });
  resumeInFlight = task;
  return task;
}

window.__rokbotAndroid = Object.freeze({
  event({ type, payload } = {}) {
    if (type === 'focus') {
      const wasFocused = focused;
      focused = payload?.focused === true;
      if (!focused) {
        blurredAt = blurredAt || Date.now();
        reportFocus();
        // 1.1.0 tracks whether the workspace is on screen; 0.71.2 ignores these events.
        emit('window-visibility', { visible: false });
        return;
      }
      emit('window-visibility', { visible: true });
      const hostAwayMs = Number.isFinite(payload?.awayMs) && payload.awayMs >= 0 ? payload.awayMs : 0;
      const awayMs = Math.max(hostAwayMs, blurredAt ? Date.now() - blurredAt : 0);
      blurredAt = 0;
      const lastActivityAt = gateway.getLastActivityAt();
      const staleMs = lastActivityAt ? Date.now() - lastActivityAt : Infinity;
      if (!wasFocused || payload?.forceReconnect === true || staleMs >= 12000 || awayMs >= 5000) {
        void runResumeRecovery({ awayMs, staleMs, force: payload?.forceReconnect === true });
      } else {
        reportFocus();
      }
    } else if (type === 'reconnect-streams') {
      if (Date.now() - lastReconnectAt >= 300) {
        lastReconnectAt = Date.now();
        gateway.reconnectStreams();
        if (focused) emit('window-focus', {});
      }
    } else if (type === 'push-state' && payload) {
      androidBoot.push = payload;
      emit('push-state', payload);
    } else if (type === 'update-status' && payload?.state) {
      androidBoot.updateStatus = payload;
      emit('update-status', payload);
    } else if (type === 'focus-agent' && typeof payload?.id === 'string') {
      openAgent(payload.id);
    } else if (type === 'system-theme') {
      systemDark = payload?.dark === true;
      if (settings.theme === 'system') services.updateTheme(systemDark);
    }
  },
  back,
});

// ---- start --------------------------------------------------------------------------------

addEventListener('pagehide', () => { clearTimeout(chromeTimer); for (const dispose of ports) dispose(); ports.clear(); gateway.close(); });
if (typeof addEventListener === 'function') {
  addEventListener('online', () => {
    if (focused) {
      void runResumeRecovery({ reason: 'online', force: true });
    }
  });
}
if (typeof document.addEventListener === 'function') {
  document.addEventListener('visibilitychange', () => {
    if (document.visibilityState === 'visible' && !focused) {
      window.__rokbotAndroid.event({ type: 'focus', payload: { focused: true } });
    }
  });
}
// The Host lists unnamed desktop clients as Macs; report this device once per session.
void gateway.request('/local/device', {
  kind: 'desktop', clientKind: androidBoot.clientKind ?? 'android', appVersion: androidBoot.appVersion,
  ...(androidBoot.bundleId ? { bundleId: androidBoot.bundleId } : {}),
  foreground: focused,
}, undefined, 'PUT').catch(() => {});
void profile.refresh().catch(() => {});
void voice.refresh();
applyChrome();
addEventListener('load', applyChrome, { once: true });
new MutationObserver(applyChrome).observe(document.documentElement, { attributes: true, attributeFilter: ['data-theme', 'class', 'style'] });
