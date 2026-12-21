import {
  fallbackCreateSendMessageEntry,
  fallbackNextEntryId,
  postUndeliveredText,
  readSessionTranscriptEntries,
  undeliveredFinalText,
  withBackgroundSessionLease,
} from './local-harness-bridge.mjs';
import { apprenticeLearning, pendingPrompt } from './apprentice-learning.mjs';

const INSTALLED = Symbol.for('rokbot.localOnboarding.installed');
const WRAPPED = Symbol.for('rokbot.localOnboarding.wrapped');
const managerStates = new WeakMap();

/** The names "take on an apprentice" creates with (mac/clients/desktop/apprentice-ux.cjs). */
export const APPRENTICE_PLACEHOLDER_NAMES = ['新学徒', 'New apprentice'];

export const LOCAL_ONBOARDING_KICKSTART_PROMPT = [
  '[首次启动] 这是你的第一轮对话。用户刚刚创建了你，还没有发送消息；这条提示只是让你主动开场，不要在回复中提及或复述它。',
  '请主动向用户打招呼并开启对话：先用简短自然的中文问候（你的名称和简介已在上方 Agent profile 中，不要照本宣科地背诵），也不要为了确认配置去读取 profile 文件。',
  '如果上方 Agent profile 没有具体任务说明（Description 为空），先弄清自己的身份：在问候里问用户想怎么称呼你、希望你担任什么岗位（名称看起来已经是岗位时，只需确认）。一次只发一个问题，像自然聊天一样，不要做成问卷表单。',
  '用户说出岗位后，如果有「岗位资料」应用的 find_job_description 工具，先说一声你去查一下这个岗位通常负责什么，再调用它；返回 running 就请用户稍等并用相同岗位再调用一次。然后整理出 5–8 条职责发给用户确认或修改；岗位有几个明显不同的方向时，先列出来让用户选。没有这个工具、没查到或查询失败时，问 2–3 个关键问题后自己拟一份，不要反复重试。',
  '用户确认之后，用 UpdateProfile 保存称呼（name）、岗位（title）和职责（description）；确认之前不要保存。用户不想设定身份，或者直接给出真实任务时，就停止询问并立即开始执行。',
  '如果上方 Agent profile 的 Description 已经给出了明确的具体任务，就把它当作用户创建你来做的事：跳过引导提问，先发一条简短消息说明你将立即着手处理，然后马上开始执行，并在拿到结果或需要确认时第一时间发给用户。',
  '用户只能看到 SendToUser 发出的内容，直接写在回复里的文字看不到。请用户确认职责时，先用 SendToUser（type: "text"）发出完整的职责列表，再发确认问题或选项；不能只问“这份职责可以吗”而没有发出列表。',
  '不要罗列你的工具列表，也不要向用户复述这些内部说明。如果后续任务需要连接外部服务，先按当前已配置的能力处理，或引导用户在本地设置中配置，不要凭空编造外部连接链接。',
  '请使用 SendToUser（type: "text"）发送简短问候；如果要提供选项，再单独发一条 SendToUser（type: "widget"，问题放在 widget.prompt）。不要提及这条首次启动提示或你收到了引导指令。',
].join('\n');

/**
 * The clients' "Add Bot" dialog asks for the position and, if the user likes, the duties. The Agent
 * profile in the system prompt has no position, so the first turn names it, and its rules replace
 * asking for an identity (no duties yet) or starting on the description as if it were a task.
 */
export function onboardingPrompt(prompt, agent) {
  const title = typeof agent?.title === 'string' ? agent.title.replace(/\s+/g, ' ').trim().slice(0, 120) : '';
  const duties = typeof agent?.description === 'string' ? agent.description.trim() : '';
  // "Take on an apprentice" in the clients creates it without asking anything; the name is a
  // placeholder until the person has said what work it is for.
  if (!title && !duties && APPRENTICE_PLACEHOLDER_NAMES.includes(String(agent?.name ?? '').trim())) {
    return [prompt, '用户是直接「招一个学徒」招来的你，你现在的名称只是占位，还没有岗位。以下要求优先于上面关于称呼的说明：',
      '- 不要问用户想怎么称呼你。问候之后只问一件事：想让你做什么工作（一句话，例如「平面设计师」「文员」）。',
      '- 用户确认职责后，用 UpdateProfile 一次保存：名称（name）用岗位名，岗位（title）和职责（description）照确认的内容。用户主动给你起了名字就用用户起的。',
      '- 你在了解岗位期间，用户可能先写下第一件要做的事：先把岗位和职责确认完，再去做那件事，不要丢掉它。'].join('\n');
  }
  if (!title) return prompt;
  const hasDuties = typeof agent.description === 'string' && agent.description.trim() !== '';
  return [prompt, `用户创建你时已经选定了名称和岗位（title）。岗位：「${title}」。以下要求优先于上面关于身份和任务的说明：`,
    hasDuties ? '- Description 是用户写的长期职责，不是现在要做的任务：用一两句话说明你会负责什么，再问用户第一件想交给你的事。不要重新拟定职责，也不要自行开工。'
      : '- 不要再问称呼和岗位：打完招呼直接按上面的方法查询这个岗位的资料，整理出职责请用户确认，确认后用 UpdateProfile 只保存职责（description）。'].join('\n');
}

/** For a Bot that has worked or waited without written duties; regular learning needs them. */
export const ASK_DUTIES_PROMPT = [
  '[补充职责] 你的资料里还没有写明长期职责（Description 为空或太简单）。用户看不到这条提示，不要提及或复述它。',
  '先回顾你和用户已有的对话。如果看得出你平时在做什么，就整理成 3–6 条职责，用 SendToUser（type: "text"）发出完整列表，再请用户确认或补充。',
  '如果看不出来，就主动问用户一个最关键的问题：平时主要让你处理什么工作。用户回答后，再追问还缺的内容（为谁做、要交出什么结果、有什么必须遵守的规则）。一次只发一个问题，总共不超过三个，然后整理成职责请用户确认。',
  '用户确认之后，用 UpdateProfile 只保存职责（description），每行一条；确认之前不要保存。用户说不用，就不再追问；用户直接交代任务时，先做任务。',
  '这一轮只发职责草稿或一个问题，用 SendToUser 发出，不要开始执行其他任务，也不要罗列工具。',
].join('\n');

/**
 * Ask the user about the duties of a Bot. `manual` is the administrator's button; otherwise the
 * Host chose the moment, so the Bot must be idle, in daytime and not already waiting for an answer.
 */
export async function askForDuties(hostOrManager, { agentId, manual = false } = {}, now = Date.now()) {
  const { host, manager } = resolveTarget(hostOrManager), state = manager && managerStates.get(manager);
  const agent = (manager?.listAgentsSync?.() ?? manager?.roster?.listAgentsSync?.() ?? []).find(item => item?.id === agentId);
  if (!state?.schedule || !agent || agent.isGroup === true || manager.sessions?.isAgentGone?.(agentId)
    || manager.sessions?.isServerHostedAgent?.(agentId)) return { ok: false, reason: 'unavailable' };
  // Learning writes the duties itself (apprentice-learning.mjs).
  if (state.learning.isLearning(agentId)) return { ok: false, reason: 'learning' };
  if (agent.isRunning === true || state.inFlight.has(agentId)) return { ok: false, reason: 'busy' };
  if (!manual) {
    const entries = await readTranscriptEntriesForAgent(manager, agentId).catch(() => []);
    const last = entries.at(-1), lastAt = Math.max(Number(last?.timestampMs) || 0, Number(agent.lastMessageAt ?? agent.lastActivityAt) || 0);
    const quiet = now - lastAt, answered = last && (last.kind !== 'send-message');
    if (agent.pendingAction || agent.awaitingUserResponse) return { ok: false, reason: 'waiting' };
    // Soon after a chat, not in the middle of it; a question nobody answered gets longer.
    if (!lastAt || quiet > 3 * DAY_MS) return { ok: false, reason: 'unused' };
    if (quiet < (answered ? 10 * 60_000 : UNANSWERED_MS)) return { ok: false, reason: 'recent' };
    if (!isDaytime(host, now)) return { ok: false, reason: 'night' };
  }
  state.schedule(agentId, agent, { text: ASK_DUTIES_PROMPT, source: 'duties' });
  return { ok: true };
}

const DAY_MS = 24 * 60 * 60_000, UNANSWERED_MS = 60 * 60_000;

/** rokbot.apprentice.list: the learning state of the given Bots (all without a list). */
export function apprenticeLearningItems(hostOrManager, { agentIds } = {}) {
  const { manager } = resolveTarget(hostOrManager);
  const learning = (manager && managerStates.get(manager)?.learning) ?? apprenticeLearning();
  return { items: learning.items(Array.isArray(agentIds) ? agentIds.filter(id => typeof id === 'string') : null) };
}

/**
 * rokbot.apprentice.finish: the Host service ends a learning period. The Bot posts `message` (what
 * it learned), and the messages kept meanwhile go to one ordinary turn, so none is lost.
 */
export async function finishApprenticeLearning(hostOrManager, { agentId, message } = {}, { library } = {}) {
  const { manager } = resolveTarget(hostOrManager);
  const learning = (manager && managerStates.get(manager)?.learning) ?? apprenticeLearning();
  if (!manager || typeof agentId !== 'string' || !learning.isLearning(agentId)) return { ok: false, reason: 'not-learning' };
  if (manager.sessions?.isAgentGone?.(agentId)) { learning.forget([agentId]); return { ok: false, reason: 'gone' }; }
  const text = typeof message === 'string' ? message.trim().slice(0, 4000) : '';
  if (text) {
    const builders = resolveEntryBuilders(library);
    await withOptionalSessionLease(manager.sessions, agentId, async (session) => {
      const before = new Set(readSessionTranscriptEntries(manager, session).map((entry) => entry?.id));
      postUndeliveredText(manager, session, text, before, builders);
    });
  }
  const pending = learning.finish(agentId) ?? [];
  await manager.roster?.emitAgentUpdate?.(agentId);
  if (pending.length > 0 && typeof manager.sendPipeline?.sendPrompt === 'function') {
    try {
      // The messages are in the chat already: only the turn runs, and it answers like any other.
      await manager.sendPipeline.sendPrompt(pendingPrompt(pending), { agentId, appendUserMessage: false, awaitTurn: false, requestSource: 'turn' });
    } catch (error) {
      manager.hostLog?.(`apprentice ${agentId} could not take the kept messages: ${error?.message ?? error}`, 'error');
    }
  }
  return { ok: true, pending: pending.length };
}

function isDaytime(host, now) {
  let timeZone;
  try { timeZone = host?.requireHostExtensions?.()?.api?.('settings')?.getUserTimeZone?.() || undefined; } catch {}
  let hour;
  try { hour = Number(new Intl.DateTimeFormat('en-US', { hour: 'numeric', hourCycle: 'h23', timeZone }).format(now)); }
  catch { hour = new Date(now).getHours(); }
  return hour >= 9 && hour < 21;
}

function stateFor(manager) {
  let state = managerStates.get(manager);
  if (!state) {
    state = {
      inFlight: new Map(),
      suppressed: new Set(),
      scheduledOnce: new Set(),
      learning: apprenticeLearning(),
    };
    managerStates.set(manager, state);
  }
  return state;
}

function resolveTarget(hostOrManager) {
  if (hostOrManager?.transcript && typeof hostOrManager.transcript === 'object') {
    return { host: hostOrManager, manager: hostOrManager.transcript };
  }
  return { host: null, manager: hostOrManager };
}

function resolveEntryBuilders(library) {
  const hostFlowBindings = library?.getHostFlowRecoveryBindings?.() ?? {};
  return {
    nextEntryId: hostFlowBindings.nextEntryId ?? fallbackNextEntryId,
    createSendMessageEntry: hostFlowBindings.createSendMessageEntry ?? fallbackCreateSendMessageEntry,
  };
}

function entriesFrom(value) {
  if (Array.isArray(value)) return value;
  if (Array.isArray(value?.entries)) return value.entries;
  if (Array.isArray(value?.transcript)) return value.transcript;
  return [];
}

async function readTranscriptEntriesForAgent(manager, agentId) {
  if (manager?.sessions?.activeSession?.id === agentId && typeof manager.sessions?.getEntries === 'function') {
    const live = manager.sessions.getEntries();
    if (Array.isArray(live)) return live;
  }
  if (typeof manager?.getAgentTranscriptTail === 'function') {
    return entriesFrom(await manager.getAgentTranscriptTail(agentId, { limit: 1 }));
  }
  if (typeof manager?.getAgentTranscript === 'function') {
    return entriesFrom(await manager.getAgentTranscript(agentId));
  }
  return [];
}

function hasUserMessage(entries) {
  if (!Array.isArray(entries)) return false;
  return entries.some((entry) =>
    entry?.kind === 'user-attachment'
    || entry?.kind === 'user-message'
    || (entry?.kind === 'message' && entry?.role === 'user'));
}

function getRunnerForSession(manager, host, session) {
  if (typeof manager?.ensureRunnerRegistry === 'function') {
    const runtimeCtx = {
      extensions: (id) => host?.hostExtensions?.api?.(id) ?? host?.requireHostExtensions?.()?.api?.(id),
    };
    return manager.ensureRunnerRegistry(runtimeCtx)?.getRunner?.(session);
  }
  if (typeof manager?.runnerRegistry?.getRunner === 'function') {
    return manager.runnerRegistry.getRunner(session);
  }
  if (typeof manager?.getRunner === 'function') {
    return manager.getRunner(session);
  }
  return undefined;
}

async function withOptionalSessionLease(sessions, agentId, fn) {
  if (typeof sessions?.leaseBackgroundSession === 'function' || typeof sessions?.resolveBackgroundSession === 'function') {
    return await withBackgroundSessionLease(sessions, agentId, fn);
  }
  return await fn({ id: agentId });
}

function agentIdOf(args) {
  const id = typeof args === 'string' ? args : (args?.id ?? args?.agentId);
  return typeof id === 'string' && id.length > 0 ? id : undefined;
}

function normalizeInterruptResult(result) {
  if (typeof result === 'boolean') return { hadActiveRun: result };
  if (result && typeof result === 'object') return { ...result, hadActiveRun: Boolean(result.hadActiveRun) };
  return { hadActiveRun: false };
}

/**
 * Wrap the gateway API so newly created local Bots run their onboarding welcome turn locally,
 * `kickstartAgent` triggers or reports that in-flight turn idempotently, and `interruptAgentRun`
 * delegates to the local transcript manager instead of returning the upstream empty stub.
 */
export function withLocalOnboarding(api, hostOrManager, { library, prompt = LOCAL_ONBOARDING_KICKSTART_PROMPT, learning } = {}) {
  const { host, manager } = resolveTarget(hostOrManager);
  if (api == null || manager == null) return api;
  if (api.createAgent?.[WRAPPED]) return api;

  const state = stateFor(manager);
  if (learning) state.learning = learning;
  const entryBuilders = resolveEntryBuilders(library);
  const baseCreateAgent = typeof api.createAgent === 'function' ? api.createAgent.bind(api) : null;
  const baseKickstartAgent = typeof api.kickstartAgent === 'function' ? api.kickstartAgent.bind(api) : null;
  const baseInterruptAgentRun = typeof api.interruptAgentRun === 'function' ? api.interruptAgentRun.bind(api) : null;
  const baseSendPrompt = typeof api.sendPrompt === 'function' ? api.sendPrompt.bind(api) : null;
  const baseDeleteAgent = typeof api.deleteAgent === 'function' ? api.deleteAgent.bind(api) : null;
  const baseDeleteAgents = typeof api.deleteAgents === 'function' ? api.deleteAgents.bind(api) : null;

  function cancelInFlight(agentId, reason) {
    const active = state.inFlight.get(agentId);
    if (active) active.cancelled = true;
    const runner = manager?.runnerRegistry?.peekRunner?.(agentId);
    if (typeof runner?.interrupt === 'function') {
      return Boolean(runner.interrupt(reason));
    }
    return false;
  }

  // `followUp` is a later question in a chat that already has messages (askForDuties).
  function scheduleOnboarding(agentId, agent, followUp) {
    if (state.inFlight.has(agentId)) return true;
    const entry = { cancelled: false, promise: null };
    state.inFlight.set(agentId, entry);

    const runPromise = (async () => {
      try {
        await withOptionalSessionLease(manager.sessions, agentId, async (session) => {
          const task = async () => {
            if (entry.cancelled || manager.disposed || manager.sessions?.isAgentGone?.(agentId)) return;
            if (!followUp && readSessionTranscriptEntries(manager, session).length > 0) return;
            const runner = getRunnerForSession(manager, host, session);
            if (!runner || typeof runner.run !== 'function') return;

            manager.runLifecycle?.beginSessionRun?.(session);
            const entryIdsBeforeRun = new Set(readSessionTranscriptEntries(manager, session).map((e) => e?.id));
            try {
              if (entry.cancelled || (!followUp && readSessionTranscriptEntries(manager, session).length > 0)) return;
              const result = await runner.run(followUp ? followUp.text : onboardingPrompt(prompt, agent), {
                hidden: true,
                isSilenceAllowed: false,
                agentId,
                requestSource: followUp?.source ?? 'onboarding',
              }, { kind: 'all' });
              if (
                entry.cancelled
                || result?.aborted
                || result?.pausedForUpgrade === true
                || result?.awaitingUserSelection === true
              ) {
                return;
              }
              const entries = readSessionTranscriptEntries(manager, session);
              if (!followUp && hasUserMessage(entries)) return;
              const fallbackText = undeliveredFinalText(result);
              if (fallbackText) {
                postUndeliveredText(manager, session, fallbackText, entryIdsBeforeRun, entryBuilders);
              }
            } catch (error) {
              manager.hostLog?.(`local onboarding kickstart failed for ${agentId}: ${error?.message ?? error}`, 'error');
            } finally {
              if (state.inFlight.get(agentId) === entry) {
                state.inFlight.delete(agentId);
              }
              manager.runLifecycle?.endSessionRun?.(session);
              await manager.roster?.emitAgentUpdate?.(agentId);
            }
          };

          if (typeof manager.runLifecycle?.enqueueExclusiveRun === 'function') {
            await manager.runLifecycle.enqueueExclusiveRun(agentId, task, {
              lane: 'background',
              source: followUp?.source ?? 'onboarding',
              onCancelled: () => { entry.cancelled = true; },
            });
            return;
          }
          await task();
        });
      } catch (error) {
        manager.hostLog?.(`local onboarding kickstart setup failed for ${agentId}: ${error?.message ?? error}`, 'error');
      } finally {
        if (state.inFlight.get(agentId) === entry) {
          state.inFlight.delete(agentId);
        }
      }
    })();

    entry.promise = runPromise;
    return true;
  }

  state.schedule = scheduleOnboarding;

  /** Taken on with a position ("招一个学徒", the office's add dialog): not a group, an import or a copy. */
  function startsLearning(args, agent, agentId) {
    const title = String(args?.title ?? agent?.title ?? '').trim();
    return Boolean(title) && args?.isKickstartRequested !== false && agent?.isGroup !== true
      && !manager.sessions?.isServerHostedAgent?.(agentId) && !state.scheduledOnce.has(agentId);
  }
  /** Without the state file the apprentice is welcomed as before, rather than not created. */
  function startLearning(agentId) {
    try { return Boolean(state.learning.get(agentId)) || state.learning.start(agentId); }
    catch (error) { manager.hostLog?.(`apprentice learning not started for ${agentId}: ${error?.message ?? error}`, 'error'); return false; }
  }

  const wrappedCreateAgent = baseCreateAgent
    ? async (args = {}) => {
      const result = await baseCreateAgent(args);
      const agentId = result?.agent?.id;
      if (typeof agentId === 'string' && agentId) {
        if (args?.isIntroductionSuppressed === true) {
          state.suppressed.add(agentId);
        } else if (startsLearning(args, result.agent, agentId) && startLearning(agentId)) {
          // A new apprentice with a position learns its job first; it opens no conversation.
          state.suppressed.add(agentId);
        } else if (
          args?.isKickstartRequested !== false
          && result?.agent?.isGroup !== true
          && !manager.sessions?.isServerHostedAgent?.(agentId)
          && !state.scheduledOnce.has(agentId)
        ) {
          const initialEntries = entriesFrom(result?.transcript);
          if (initialEntries.length === 0) {
            const currentEntries = await readTranscriptEntriesForAgent(manager, agentId).catch(() => []);
            if (currentEntries.length === 0 && !state.inFlight.has(agentId) && !state.scheduledOnce.has(agentId)) {
              state.scheduledOnce.add(agentId);
              scheduleOnboarding(agentId, { title: args?.title, description: args?.description, ...result.agent });
            }
          }
        }
      }
      return result;
    }
    : undefined;
  if (wrappedCreateAgent) wrappedCreateAgent[WRAPPED] = true;

  const wrappedKickstartAgent = async (args = {}) => {
    const targetId = agentIdOf(args);
    if (!targetId) return { isIntroductionInFlight: false };
    if (state.inFlight.has(targetId)) return { isIntroductionInFlight: true };
    if (state.suppressed.has(targetId) || state.learning.isLearning(targetId)) return { isIntroductionInFlight: false };
    if (manager.sessions?.isAgentGone?.(targetId)) return { isIntroductionInFlight: false };
    if (manager.sessions?.isServerHostedAgent?.(targetId)) {
      return baseKickstartAgent ? await baseKickstartAgent(args) : { isIntroductionInFlight: false };
    }
    let agent;
    if (typeof manager.listAgents === 'function') {
      const agents = await manager.listAgents();
      if (Array.isArray(agents)) {
        agent = agents.find((item) => item?.id === targetId);
        if (!agent || agent.isGroup === true) return { isIntroductionInFlight: false };
      }
    }
    let entries;
    try {
      entries = await readTranscriptEntriesForAgent(manager, targetId);
    } catch {
      return { isIntroductionInFlight: false };
    }
    if (entries.length > 0) return { isIntroductionInFlight: false };
    scheduleOnboarding(targetId, agent);
    return { isIntroductionInFlight: true };
  };
  wrappedKickstartAgent[WRAPPED] = true;

  const wrappedInterruptAgentRun = async (args = {}) => {
    const targetId = agentIdOf(args);
    if (targetId && manager.sessions?.isServerHostedAgent?.(targetId)) {
      return baseInterruptAgentRun ? await baseInterruptAgentRun(args) : { hadActiveRun: false };
    }
    const hadInFlightOnboarding = Boolean(targetId && state.inFlight.has(targetId));
    if (hadInFlightOnboarding) {
      state.inFlight.get(targetId).cancelled = true;
    }
    if (typeof manager.interruptAgentRun === 'function') {
      const result = normalizeInterruptResult(await manager.interruptAgentRun(args));
      return hadInFlightOnboarding ? { ...result, hadActiveRun: true } : result;
    }
    if (hadInFlightOnboarding) {
      cancelInFlight(targetId, 'user');
      return { hadActiveRun: true };
    }
    return baseInterruptAgentRun ? await baseInterruptAgentRun(args) : { hadActiveRun: false };
  };

  const wrappedSendPrompt = baseSendPrompt
    ? async (args = {}) => {
      const targetId = args?.agentId ?? manager.sessions?.activeSession?.id;
      if (typeof targetId === 'string' && targetId && state.inFlight.has(targetId)) {
        cancelInFlight(targetId, 'superseded by a new user message');
      }
      return await baseSendPrompt(args);
    }
    : undefined;

  const forgetIds = (ids) => {
    for (const id of ids) {
      if (typeof id !== 'string' || !id) continue;
      cancelInFlight(id, 'deleted');
      state.suppressed.delete(id);
      state.scheduledOnce.delete(id);
    }
    try { state.learning.forget(ids); } catch (error) { manager.hostLog?.(`apprentice learning state not saved: ${error?.message ?? error}`, 'error'); }
  };

  return {
    ...api,
    ...(wrappedCreateAgent ? { createAgent: wrappedCreateAgent } : {}),
    kickstartAgent: wrappedKickstartAgent,
    interruptAgentRun: wrappedInterruptAgentRun,
    ...(wrappedSendPrompt ? { sendPrompt: wrappedSendPrompt } : {}),
    ...(baseDeleteAgent ? {
      deleteAgent: async (args = {}) => {
        const result = await baseDeleteAgent(args);
        forgetIds([agentIdOf(args)]);
        return result;
      },
    } : {}),
    ...(baseDeleteAgents ? {
      deleteAgents: async (args = {}) => {
        const result = await baseDeleteAgents(args);
        forgetIds(Array.isArray(args?.ids) ? args.ids : []);
        return result;
      },
    } : {}),
  };
}

/** Patch `SandHost#getApi` so every gateway/internal API triggers and tracks local onboarding. */
export function installLocalOnboarding(library, options = {}) {
  const proto = library?.SandHost?.prototype;
  if (!proto || typeof proto.getApi !== 'function' || proto[INSTALLED]) return;
  const original = proto.getApi;
  proto.getApi = function getApiWithLocalOnboarding(...args) {
    return withLocalOnboarding(original.apply(this, args), this, { library, ...options });
  };
  Object.defineProperty(proto, INSTALLED, { value: true });
}
