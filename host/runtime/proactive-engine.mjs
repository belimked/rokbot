import { closeSync, existsSync, fsyncSync, mkdirSync, openSync, readFileSync, renameSync, rmSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import {
  defaultProactiveSettings,
  isInsideQuietHours,
  readAllProactiveSettingsSync,
  resolveEffectiveBotProactiveConfig,
} from '../server/proactive-settings.mjs';
import { PRIMARY_USER_ID, readAgentOwnerSync } from '../server/tenants.mjs';
import { buildProactiveWakePrompt, inferBotProactivePersona, readBotPersonaInputs } from './proactive-persona.mjs';

const STATE_FILE = 'proactive-state.json';
const HISTORY_FILE = 'proactive-history.json';
const MAX_HISTORY = 200;
const SCAN_INTERVAL_MS = 60_000;

function atomicWriteJsonSync(filePath, value) {
  const dir = dirname(filePath);
  const tmp = `${filePath}.${process.pid}.tmp`;
  mkdirSync(dir, { recursive: true, mode: 0o700 });
  let fd;
  try {
    fd = openSync(tmp, 'w', 0o600);
    writeFileSync(fd, `${JSON.stringify(value, null, 2)}\n`);
    fsyncSync(fd);
    closeSync(fd);
    fd = undefined;
    renameSync(tmp, filePath);
  } finally {
    if (fd !== undefined) closeSync(fd);
    rmSync(tmp, { force: true });
  }
}

function readJsonSync(filePath, fallback) {
  try {
    if (!existsSync(filePath)) return fallback;
    return JSON.parse(readFileSync(filePath, 'utf8'));
  } catch {
    return fallback;
  }
}

function dayStamp(ms, timeZone = '') {
  const date = new Date(ms);
  if (timeZone) {
    try {
      return new Intl.DateTimeFormat('en-CA', { timeZone, year: 'numeric', month: '2-digit', day: '2-digit' }).format(date);
    } catch {}
  }
  return date.toISOString().slice(0, 10);
}

function extractEntryText(entry) {
  if (!entry || typeof entry !== 'object') return '';
  if (entry.kind === 'send-message') {
    const msg = entry.message;
    if (typeof msg?.content === 'string') return msg.content.trim();
    if (typeof msg?.widget?.prompt === 'string') return msg.widget.prompt.trim();
    if (typeof msg?.formRequest?.title === 'string') return msg.formRequest.title.trim();
  }
  if (entry.kind === 'message' && typeof entry.content === 'string') {
    return entry.content.trim();
  }
  return '';
}

function isUserVisibleBotEntry(entry) {
  if (!entry || typeof entry !== 'object') return false;
  if (entry.branched === true) return false;
  if (entry.kind === 'send-message') return true;
  return entry.kind === 'message' && entry.role === 'assistant' && Boolean(extractEntryText(entry));
}

function clip(text, max = 220) {
  const value = String(text ?? '').replace(/\s+/g, ' ').trim();
  return value.length > max ? `${value.slice(0, max - 1)}…` : value;
}

/**
 * Persona-adaptive proactive interaction engine.
 * Evaluates task milestones, blocked/stalled work, and idle persona check-ins using a
 * Silence-First rule, protected by quiet hours, daily caps, and unanswered backoff.
 */
export function createProactiveEngine({
  tm,
  library,
  dataDir,
  stateDir,
  taskProgress = null,
  settingsExt = null,
  isReady = () => true,
  readTranscriptTail = null,
  runWake = null,
  clock = { now: Date.now, setTimeout, clearTimeout },
  scanIntervalMs = SCAN_INTERVAL_MS,
  log = (msg) => console.log(msg),
  // Bots that never get a check-in: the system assistant, an apprentice still learning its job.
  skipAgent = () => false,
} = {}) {
  const statePath = join(stateDir || dataDir || '.', STATE_FILE);
  const historyPath = join(stateDir || dataDir || '.', HISTORY_FILE);
  const sandRoot = library?.getSandRootDir?.() ?? (stateDir ? join(stateDir, 'host-data') : '');
  let timer;
  let scanning = false;
  let disposed = false;
  const inFlightAgents = new Set();

  let stateByBot = readJsonSync(statePath, { version: 1, bots: {} });
  if (!stateByBot || typeof stateByBot.bots !== 'object') stateByBot = { version: 1, bots: {} };
  let historyList = readJsonSync(historyPath, { version: 1, items: [] });
  if (!historyList || !Array.isArray(historyList.items)) historyList = { version: 1, items: [] };
  let settingsByUser = dataDir ? readAllProactiveSettingsSync(dataDir) : new Map([[PRIMARY_USER_ID, defaultProactiveSettings()]]);

  function reloadSettings() {
    if (!dataDir) return;
    settingsByUser = readAllProactiveSettingsSync(dataDir);
  }

  function saveState() {
    try { atomicWriteJsonSync(statePath, stateByBot); } catch {}
  }

  function saveHistory() {
    try { atomicWriteJsonSync(historyPath, historyList); } catch {}
  }

  function botState(agentId) {
    if (!stateByBot.bots[agentId]) {
      stateByBot.bots[agentId] = {
        lastCheckInAtMs: 0,
        lastMilestoneAtMs: 0,
        lastBlockedAtMs: 0,
        dailyDate: '',
        dailySentCount: 0,
        unansweredCount: 0,
        lastProactiveSentAtMs: 0,
        lastUserMessageAtMs: 0,
      };
    }
    return stateByBot.bots[agentId];
  }

  function normalizeDailyCounter(st, nowMs, timeZone) {
    const today = dayStamp(nowMs, timeZone);
    if (st.dailyDate !== today) {
      st.dailyDate = today;
      st.dailySentCount = 0;
    }
  }

  function resolveAgentDir(agentId) {
    const fromStore = tm?.sessions?.store?.getAgentDir?.(agentId) ?? tm?.sessionStore?.getAgentDir?.(agentId);
    if (typeof fromStore === 'string' && fromStore) return fromStore;
    const root = library?.getSandAgentsRootDir?.() ?? (sandRoot ? join(sandRoot, 'agents') : '');
    return root ? join(root, agentId) : '';
  }

  function ownerSettingsFor(agentId) {
    const owner = sandRoot ? (readAgentOwnerSync(sandRoot, agentId) || PRIMARY_USER_ID) : PRIMARY_USER_ID;
    return settingsByUser.get(owner) ?? settingsByUser.get(PRIMARY_USER_ID) ?? defaultProactiveSettings();
  }

  function personaFor(agentId, summary = {}, effConfig = {}) {
    const agentDir = resolveAgentDir(agentId);
    const inputs = readBotPersonaInputs(agentDir, summary);
    const styleOverride = effConfig.personaAdapt === false ? 'executive' : (effConfig.styleOverride ?? 'auto');
    return inferBotProactivePersona({
      ...inputs,
      customHint: effConfig.customHint ?? '',
      styleOverride,
    });
  }

  function pushHistory(item) {
    historyList.items.unshift(item);
    if (historyList.items.length > MAX_HISTORY) {
      historyList.items = historyList.items.slice(0, MAX_HISTORY);
    }
    saveHistory();
  }

  function noteUserTurn(agentId) {
    if (!agentId) return;
    const st = botState(agentId);
    st.lastUserMessageAtMs = clock.now();
    st.unansweredCount = 0;
    saveState();
  }

  async function readRecentEntries(agentId) {
    try {
      const raw = readTranscriptTail
        ? await readTranscriptTail(agentId, 16)
        : await tm?.getAgentTranscriptTail?.(agentId, { limit: 16 });
      if (Array.isArray(raw)) return raw;
      return Array.isArray(raw?.entries) ? raw.entries : [];
    } catch {
      return [];
    }
  }

  function latestChatTimestamp(entries, rosterEntry) {
    let latest = Number(rosterEntry?.lastMessageAt || rosterEntry?.lastActivityAt || 0);
    for (let i = entries.length - 1; i >= 0; i--) {
      const ts = Number(entries[i]?.timestampMs || 0);
      if (ts > latest) latest = ts;
    }
    return latest;
  }

  async function executeProactiveWake(agentId, {
    trigger,
    persona,
    effConfig,
    botName,
    tasks,
    workers,
    entries,
    idleMinutes = 0,
    manualTest = false,
  }) {
    if (typeof runWake !== 'function') {
      return { ok: false, decision: 'unavailable', preview: '' };
    }
    const recentLines = entries
      .filter((e) => e?.kind === 'message' || e?.kind === 'send-message')
      .slice(-6)
      .map((e) => `${e.role === 'user' ? 'User' : 'Bot'}: ${extractEntryText(e)}`)
      .filter((line) => !line.endsWith(': '));

    const prompt = buildProactiveWakePrompt({
      trigger,
      persona,
      botName,
      tasks,
      workers,
      recentTranscript: recentLines,
      customHint: effConfig.customHint,
      idleMinutes,
      manualTest,
    });

    const beforeIds = new Set(entries.map((e) => e?.id).filter(Boolean));
    inFlightAgents.add(agentId);
    taskProgress?.noteActivity?.(agentId, {
      kind: 'proactive',
      label: manualTest ? '正在测试人设主动互动…' : `主动互动评估 (${persona.labelZh})`,
    });

    let outcome = 'error';
    try {
      outcome = await runWake(agentId, prompt, {
        source: `proactive-${trigger}`,
        isProactiveCheckIn: true,
        skipPlainTextNudge: true,
      });
    } finally {
      inFlightAgents.delete(agentId);
    }

    const afterEntries = await readRecentEntries(agentId);
    const newVisible = afterEntries.filter((e) => e?.id && !beforeIds.has(e.id) && isUserVisibleBotEntry(e));
    const preview = clip(newVisible.map(extractEntryText).filter(Boolean).join(' · '), 240);
    const sent = newVisible.length > 0 && Boolean(preview);
    const nowMs = clock.now();
    const st = botState(agentId);
    const tz = effConfig.quietHours?.timeZone || settingsExt?.getUserTimeZone?.() || '';
    normalizeDailyCounter(st, nowMs, tz);

    if (trigger === 'milestone') st.lastMilestoneAtMs = nowMs;
    else if (trigger === 'blocked') st.lastBlockedAtMs = nowMs;
    else st.lastCheckInAtMs = nowMs;

    const decision = outcome === 'superseded' || outcome === 'cancelled'
      ? 'superseded'
      : sent
        ? 'sent'
        : 'silent';

    if (sent && !manualTest) {
      st.dailySentCount += 1;
      st.unansweredCount += 1;
      st.lastProactiveSentAtMs = nowMs;
    }
    saveState();

    const record = {
      id: `${nowMs}-${Math.random().toString(36).slice(2, 8)}`,
      agentId,
      botName: botName || agentId,
      trigger,
      manualTest,
      archetype: persona.archetype,
      archetypeLabelZh: persona.labelZh,
      archetypeLabelEn: persona.labelEn,
      decision,
      preview,
      atMs: nowMs,
    };
    pushHistory(record);
    if (sent) {
      taskProgress?.noteActivity?.(agentId, { kind: 'proactive', label: `主动互动已发送: ${clip(preview, 60)}` });
    }
    return {
      ok: true,
      decision,
      outcome,
      persona,
      preview,
      record,
      atMs: nowMs,
    };
  }

  async function evaluateBot(agent, nowMs) {
    const agentId = agent?.id;
    if (!agentId || agent.isGroup === true) return;
    if (inFlightAgents.has(agentId)) return;
    if (skipAgent(agentId)) return;

    const userSettings = ownerSettingsFor(agentId);
    const effConfig = resolveEffectiveBotProactiveConfig(userSettings, agentId);
    if (!effConfig.enabled || effConfig.mode === 'off') return;

    const tz = effConfig.quietHours?.timeZone || settingsExt?.getUserTimeZone?.() || '';
    const st = botState(agentId);
    normalizeDailyCounter(st, nowMs, tz);

    const persona = personaFor(agentId, agent, effConfig);
    const snap = taskProgress?.getSnapshot?.(agentId) ?? { tasks: [], workers: [] };
    const tasks = snap.tasks ?? [];
    const workers = snap.workers ?? [];
    const openTasks = tasks.filter((t) => t.status !== 'done' && t.status !== 'canceled');
    const blockedTasks = tasks.filter((t) => t.status === 'for_review');
    const stalledWorkers = workers.filter((w) => w.status === 'running' && w.stalled);
    const activeWorkers = workers.filter((w) => w.status === 'running' && w.kind !== 'turn');
    const entries = await readRecentEntries(agentId);

    // 1. Blocked / awaiting decision (task_only + full)
    if ((blockedTasks.length > 0 || stalledWorkers.length > 0) && !agent.pendingAction && agent.isRunning !== true) {
      const minGapMs = 15 * 60_000;
      if (nowMs - (st.lastBlockedAtMs || 0) >= minGapMs && st.dailySentCount < effConfig.maxDaily) {
        await executeProactiveWake(agentId, {
          trigger: 'blocked',
          persona,
          effConfig,
          botName: agent.name || agent.title || agentId,
          tasks,
          workers,
          entries,
        });
        return;
      }
    }

    // 2. Long-running milestone progress report (task_only + full)
    const milestoneThresholdMs = effConfig.milestoneReportMinutes * 60_000;
    const hasLongWork = activeWorkers.some((w) => w.elapsedMs >= milestoneThresholdMs)
      || openTasks.some((t) => t.status === 'in_progress' && (nowMs - (t.updatedAtMs || nowMs)) >= milestoneThresholdMs);
    if (hasLongWork && !isInsideQuietHours(effConfig.quietHours, nowMs, tz)) {
      const lastChatAt = latestChatTimestamp(entries, agent);
      if (nowMs - Math.max(st.lastMilestoneAtMs || 0, lastChatAt) >= milestoneThresholdMs && st.dailySentCount < effConfig.maxDaily) {
        await executeProactiveWake(agentId, {
          trigger: 'milestone',
          persona,
          effConfig,
          botName: agent.name || agent.title || agentId,
          tasks,
          workers,
          entries,
        });
        return;
      }
    }

    // 3. Idle persona-adaptive check-in (full mode only)
    if (effConfig.mode !== 'full') return;
    if (agent.isRunning === true || agent.pendingAction || activeWorkers.length > 0) return;
    if (isInsideQuietHours(effConfig.quietHours, nowMs, tz)) return;
    if (st.dailySentCount >= effConfig.maxDaily) return;
    if (st.unansweredCount >= effConfig.backoffAfterUnanswered) return;

    const minIntervalMs = effConfig.minIntervalMinutes * 60_000;
    if (st.lastProactiveSentAtMs && nowMs - st.lastProactiveSentAtMs < minIntervalMs) return;

    const effectiveCheckInMs = Math.round(effConfig.checkInIntervalMinutes * 60_000 * persona.cadenceFactor);
    const lastChatAt = latestChatTimestamp(entries, agent);
    const lastReferenceMs = Math.max(lastChatAt, st.lastCheckInAtMs || 0, st.lastUserMessageAtMs || 0);
    if (lastReferenceMs === 0) return;
    if (nowMs - lastReferenceMs < effectiveCheckInMs) return;

    await executeProactiveWake(agentId, {
      trigger: 'checkin',
      persona,
      effConfig,
      botName: agent.name || agent.title || agentId,
      tasks,
      workers,
      entries,
      idleMinutes: (nowMs - lastChatAt) / 60_000,
    });
  }

  async function scanOnce() {
    if (disposed || scanning || !isReady()) return;
    scanning = true;
    try {
      reloadSettings();
      const nowMs = clock.now();
      const roster = tm?.roster?.listAgentsSync?.() ?? [];
      for (const agent of roster) {
        if (disposed || !isReady()) break;
        try {
          await evaluateBot(agent, nowMs);
        } catch (error) {
          log(`[rokbot:proactive] evaluate ${agent?.id ?? 'unknown'} failed: ${error?.message ?? error}`);
        }
      }
    } finally {
      scanning = false;
    }
  }

  function schedule() {
    if (disposed || timer) return;
    timer = clock.setTimeout(() => {
      timer = undefined;
      void scanOnce().finally(() => schedule());
    }, scanIntervalMs);
    timer?.unref?.();
  }

  function start() {
    if (disposed || timer) return;
    schedule();
  }

  function dispose() {
    if (disposed) return;
    disposed = true;
    if (timer) clock.clearTimeout(timer);
    timer = undefined;
  }

  async function triggerNow(agentId, { promptHint = '' } = {}) {
    reloadSettings();
    const roster = tm?.roster?.listAgentsSync?.() ?? [];
    const agent = roster.find((a) => a?.id === agentId) ?? { id: agentId, name: agentId };
    const userSettings = ownerSettingsFor(agentId);
    const effConfig = resolveEffectiveBotProactiveConfig(userSettings, agentId);
    const mergedConfig = promptHint ? { ...effConfig, customHint: promptHint } : effConfig;
    const persona = personaFor(agentId, agent, mergedConfig);
    const snap = taskProgress?.getSnapshot?.(agentId) ?? { tasks: [], workers: [] };
    const entries = await readRecentEntries(agentId);
    const nowMs = clock.now();
    const lastChatAt = latestChatTimestamp(entries, agent);
    return await executeProactiveWake(agentId, {
      trigger: 'checkin',
      persona,
      effConfig: mergedConfig,
      botName: agent.name || agent.title || agentId,
      tasks: snap.tasks ?? [],
      workers: snap.workers ?? [],
      entries,
      idleMinutes: lastChatAt ? (nowMs - lastChatAt) / 60_000 : 1,
      manualTest: true,
    });
  }

  function getBotStatus(agentId, summary = null) {
    reloadSettings();
    const roster = tm?.roster?.listAgentsSync?.() ?? [];
    const agent = summary ?? roster.find((a) => a?.id === agentId) ?? { id: agentId, name: agentId };
    const userSettings = ownerSettingsFor(agentId);
    const effConfig = resolveEffectiveBotProactiveConfig(userSettings, agentId);
    const persona = personaFor(agentId, agent, effConfig);
    const st = botState(agentId);
    const tz = effConfig.quietHours?.timeZone || settingsExt?.getUserTimeZone?.() || '';
    const nowMs = clock.now();
    normalizeDailyCounter(st, nowMs, tz);
    return {
      agentId,
      name: agent.name || agent.title || agentId,
      isGroup: agent.isGroup === true,
      effective: effConfig,
      persona,
      state: {
        dailySentCount: st.dailySentCount,
        unansweredCount: st.unansweredCount,
        backedOff: st.unansweredCount >= effConfig.backoffAfterUnanswered,
        inQuietHours: isInsideQuietHours(effConfig.quietHours, nowMs, tz),
        lastCheckInAtMs: st.lastCheckInAtMs || null,
        lastProactiveSentAtMs: st.lastProactiveSentAtMs || null,
      },
    };
  }

  function getOverview(agentIds = null) {
    reloadSettings();
    const allowed = Array.isArray(agentIds) ? new Set(agentIds) : null;
    const roster = tm?.roster?.listAgentsSync?.() ?? [];
    const items = [];
    for (const agent of roster) {
      if (!agent?.id || agent.isGroup === true) continue;
      if (allowed && !allowed.has(agent.id)) continue;
      items.push(getBotStatus(agent.id, agent));
    }
    return items;
  }

  function getHistory({ agentId = null, agentIds = null, limit = 50 } = {}) {
    const allowed = Array.isArray(agentIds) ? new Set(agentIds) : null;
    const filtered = historyList.items.filter((item) => {
      if (agentId && item.agentId !== agentId) return false;
      if (allowed && !allowed.has(item.agentId)) return false;
      return true;
    });
    return filtered.slice(0, Math.max(1, Math.min(200, Number(limit) || 50)));
  }

  return {
    start,
    dispose,
    scanOnce,
    reloadSettings,
    noteUserTurn,
    triggerNow,
    getBotStatus,
    getOverview,
    getHistory,
  };
}
