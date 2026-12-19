// Model session for the original Harness: one streamed turn per call, in the configured
// API format. Formats share request selection, cancellation, usage and completion.
import { randomUUID } from 'node:crypto';
import { ModelRequestError } from './model-common.mjs';
import { isInputTokenLimitError, parseContextLimitDetailsFromError } from './model-errors.mjs';
import { safeErrorText } from './error-detail.mjs';
import { clampSupportedEffort, summaryThresholdFor } from './model-policy.mjs';
import { contextEntryKey, persistObservedCeiling, readContextCacheSync, resolveEffectiveContext, resolveEffectiveEfforts } from './model-context-cache.mjs';
import { ContextCacheTracker, estimateMessagesSize, messageDigest, rebuildPaysOff } from './context-cache-tracker.mjs';
import { pruneHistoricalToolResults } from './context-pruning.mjs';
import { optimizeMessageImages } from './image-context.mjs';
import { chatEndpoint, chatTurn, convertChatMessages, convertChatTools } from './openai-chat.mjs';
import { responsesEndpoint, responsesTurn } from './openai-responses.mjs';
import { anthropicEndpoint, anthropicTurn } from './anthropic-messages.mjs';
import { emitActiveVoiceCallDelta } from './local-voice-call.mjs';

export const OBSERVED_CEILING_TTL_MS = 6 * 60 * 60 * 1000;
export const MAX_OBSERVED_CEILINGS = 256;
const DEFAULT_OBSERVED_CEILINGS = new Map();

export function clearObservedContextCeilings() {
  DEFAULT_OBSERVED_CEILINGS.clear();
}

// Routes that answered a rate limit or overload with Retry-After, by candidateKey: the time
// until which later turns of this Host try their other routes first. Shared like the observed
// ceilings, because every turn opens its own session.
export const MAX_ROUTE_COOLDOWN_MS = 5 * 60 * 1000;
const MAX_ROUTE_COOLDOWNS = 256;
const DEFAULT_ROUTE_COOLDOWNS = new Map();
const DEFAULT_CONTEXT_CACHE_TRACKER = new ContextCacheTracker();
/** Whether Anthropic requests mark the conversation for the prompt cache: on every request, or from the second. */
export const MESSAGE_CACHE_MODES = Object.freeze(['always', 'after-first']);

export function clearRouteCooldowns() {
  DEFAULT_ROUTE_COOLDOWNS.clear();
}

export function clearContextCacheTracker() {
  DEFAULT_CONTEXT_CACHE_TRACKER.clear();
}

/** How long the provider asked callers of this route to wait, or 0 when it did not say. */
function cooldownMs(error) {
  const busy = error?.status === 429 || error?.status === 503 || error?.status === 529 || error?.code === 'overloaded_error';
  const wait = error?.retryAfterMs;
  return busy && Number.isFinite(wait) && wait > 0 ? Math.min(wait, MAX_ROUTE_COOLDOWN_MS) : 0;
}

function coolDown(cooldowns, key, ms, now = Date.now()) {
  if (!cooldowns.has(key) && cooldowns.size >= MAX_ROUTE_COOLDOWNS) {
    for (const [entryKey, until] of cooldowns) if (until <= now) cooldowns.delete(entryKey);
    while (cooldowns.size >= MAX_ROUTE_COOLDOWNS) cooldowns.delete(cooldowns.keys().next().value);
  }
  cooldowns.set(key, Math.max(cooldowns.get(key) ?? 0, now + ms));
}

function readCacheOnce(contextCachePath) {
  return contextCachePath ? readContextCacheSync(contextCachePath) : undefined;
}

// A short failure code for the usage ledger; the message itself goes to `detail`, without credentials.
function usageErrorCode(error) {
  if (Number.isInteger(error?.status)) return `HTTP ${error.status}`;
  if (error?.name === 'TimeoutError') return 'timeout';
  const code = typeof error?.code === 'string' ? error.code : typeof error?.name === 'string' ? error.name : 'error';
  return code.replace(/[^\w.-]/g, '').slice(0, 40) || 'error';
}

function resolveCandidateContext(candidate, observedCeilings, cache, { maxTokens, now = Date.now() } = {}) {
  const resolved = resolveEffectiveContext(candidate, {
    cache,
    observedCeilings,
    now,
    maxTokens,
    observedMemoryTtlMs: OBSERVED_CEILING_TTL_MS,
  });
  return {
    contextWindowTokens: resolved.contextWindowTokens,
    summaryThresholdTokens: resolved.summaryThresholdTokens,
  };
}

function resolveCandidateEfforts(candidate, cache, fallbackEfforts, rawEffort) {
  let efforts = candidate.efforts ?? fallbackEfforts;
  let effort = rawEffort;
  if (candidate.effortsMode === 'auto') {
    const resolved = resolveEffectiveEfforts(candidate, { cache });
    if (resolved.efforts.length) {
      efforts = resolved.efforts;
      effort = clampSupportedEffort(rawEffort, efforts);
    }
  }
  return { efforts, effort };
}

function recordObservedCeiling(candidate, parsedError, observedCeilings, contextCachePath, { maxTokens, now = Date.now() } = {}) {
  const observedLimit = parsedError?.limit;
  if (!observedCeilings || !Number.isSafeInteger(observedLimit) || observedLimit < 1_024) return null;
  if (candidate.contextMode !== 'auto') {
    return null;
  }
  const key = contextEntryKey(candidate);
  let existing = observedCeilings.get(key);
  if (existing && Number.isFinite(existing.observedAt) && now - existing.observedAt >= OBSERVED_CEILING_TTL_MS) {
    observedCeilings.delete(key);
    existing = undefined;
  }
  const cache = readCacheOnce(contextCachePath);
  const current = resolveCandidateContext(candidate, observedCeilings, cache, { maxTokens, now });
  const effectiveWindow = current.contextWindowTokens ?? 0;
  const effectiveThreshold = current.summaryThresholdTokens ?? 0;
  const observedThreshold = summaryThresholdFor(observedLimit, {
    apiFormat: candidate.apiFormat,
    model: candidate.model,
    maxTokens,
    outputReserve: parsedError.reserve,
  });
  const awaitingConfirmation = Boolean(existing && !existing.persisted && existing.contextWindowTokens === observedLimit);
  if (effectiveWindow > 0 && observedLimit > effectiveWindow) return null;
  if (!awaitingConfirmation && effectiveWindow > 0 && observedLimit === effectiveWindow &&
      effectiveThreshold > 0 && effectiveThreshold <= observedThreshold) return null;
  const nextWindow = existing ? Math.min(existing.contextWindowTokens, observedLimit) : observedLimit;
  const nextThreshold = nextWindow === observedLimit
    ? observedThreshold
    : Math.min(existing.summaryThresholdTokens, observedThreshold);
  const confirmCount = existing && existing.contextWindowTokens === observedLimit ? (existing.confirmCount ?? 1) + 1 : 1;
  const shouldPersist = Boolean(contextCachePath && (parsedError.isComparison || confirmCount >= 2));
  const entry = {
    contextWindowTokens: nextWindow,
    summaryThresholdTokens: nextThreshold,
    observedAt: now,
    confirmCount,
    persisted: Boolean(existing?.persisted || shouldPersist),
  };
  if (existing) {
    observedCeilings.delete(key);
  } else if (observedCeilings.size >= MAX_OBSERVED_CEILINGS) {
    for (const [entryKey, item] of observedCeilings) {
      if (Number.isFinite(item?.observedAt) && now - item.observedAt >= OBSERVED_CEILING_TTL_MS) {
        observedCeilings.delete(entryKey);
      }
    }
    while (observedCeilings.size >= MAX_OBSERVED_CEILINGS) {
      const oldestKey = observedCeilings.keys().next().value;
      if (oldestKey === undefined) break;
      observedCeilings.delete(oldestKey);
    }
  }
  observedCeilings.set(key, entry);
  // Persist 30-day ceilings only on unambiguous comparison errors (a + b > c / a > c) or two consistent observations.
  if (shouldPersist) {
    void persistObservedCeiling(contextCachePath, candidate, entry).catch(error => {
      console.warn(`[model-session] Unable to persist observed context ceiling: ${error.code ?? error.name}`);
    });
  }
  if (!existing || nextWindow < existing.contextWindowTokens || nextThreshold < existing.summaryThresholdTokens) {
    console.warn(`[model-session] Observed provider context ceiling ${nextWindow} for ${candidate.model}; clamping compaction threshold to ${nextThreshold}`);
  }
  return entry;
}

export { ModelRequestError };
export const SUPPORTED_MODELS = Object.freeze([
  'deepseek-flash', 'deepseek-v4.1-flash', 'deepseek-v4.1-flash-sg',
]);
export const API_FORMATS = Object.freeze(['openai', 'openai-responses', 'anthropic']);

/** Translate the original Harness CoreMessage representation (OpenAI Chat) without losing screenshots. */
export const convertMessages = messages => convertChatMessages(messages);
export const convertTools = convertChatTools;

const FORMATS = {
  openai: { endpoint: chatEndpoint, turn: chatTurn },
  'openai-responses': { endpoint: responsesEndpoint, turn: responsesTurn },
  anthropic: { endpoint: baseUrl => anthropicEndpoint(baseUrl), turn: anthropicTurn },
};
// Stream parts the user never sees. Every other part (text, tool calls) is visible output.
const HIDDEN_PARTS = new Set(['reasoning', 'reasoning-signature', 'redacted-reasoning']);

function deferred() {
  let resolve, reject;
  const promise = new Promise((yes, no) => { resolve = yes; reject = no; });
  // Consumers read several promises after fullStream; reject all without unhandled rejections.
  promise.catch(() => {});
  return { promise, resolve, reject };
}

function abortError(reason) {
  return reason instanceof Error ? reason : new DOMException('Model stream was canceled', 'AbortError');
}

// Arm a deadline only while waiting for upstream I/O, never while paused at a yield.
function ioDeadline(controller, ms) {
  const { signal } = controller;
  return async action => {
    signal.throwIfAborted();
    let onAbort;
    const canceled = new Promise((_, reject) => {
      onAbort = () => reject(signal.reason);
      signal.addEventListener('abort', onAbort, { once: true });
    });
    const timer = setTimeout(() => controller.abort(new DOMException(`Model upstream idle for ${ms} ms`, 'TimeoutError')), ms);
    timer.unref();
    try { return await Promise.race([canceled, Promise.resolve().then(() => { signal.throwIfAborted(); return action(); })]); }
    finally { clearTimeout(timer); signal.removeEventListener('abort', onAbort); }
  };
}

function candidateKey(candidate) {
  // Stable IDs keep provider URLs and credentials out of adaptation state and logs.
  return candidate.profileId ?? `${candidate.apiFormat}\n${candidate.baseUrl}\n${candidate.model}`;
}

function requestCandidate(value, defaults) {
  const candidate = {
    baseUrl: value?.baseUrl ?? defaults.baseUrl,
    apiKey: value?.apiKey ?? defaults.apiKey,
    apiFormat: value?.apiFormat ?? defaults.apiFormat,
    model: value?.model ?? defaults.model,
    effort: value?.effort ?? defaults.effort,
    efforts: value?.efforts ?? defaults.efforts,
    effortsMode: value?.effortsMode ?? defaults.effortsMode,
    requestOptions: value?.requestOptions ?? defaults.requestOptions,
    contextWindowTokens: value?.contextWindowTokens ?? defaults.contextWindowTokens,
    summaryThresholdTokens: value?.summaryThresholdTokens ?? defaults.summaryThresholdTokens,
    contextMode: value?.contextMode ?? defaults.contextMode,
    profileId: value?.profileId ?? defaults.profileId,
    profileName: value?.profileName ?? defaults.profileName,
    providerId: value?.providerId ?? defaults.providerId,
    providerName: value?.providerName ?? defaults.providerName,
  };
  if (typeof candidate.baseUrl !== 'string' || !candidate.baseUrl ||
      (candidate.apiKey !== undefined && typeof candidate.apiKey !== 'string') ||
      typeof candidate.model !== 'string' || !candidate.model.trim() ||
      !FORMATS[candidate.apiFormat]) {
    throw new TypeError('selected model must include a configured provider, format, and model');
  }
  return candidate;
}

function quotaExhausted(error) {
  const code = typeof error?.code === 'string' ? error.code : '';
  if (code === 'API_KEY_QUOTA_EXHAUSTED' || code === 'insufficient_quota') return true;
  // A bare 402 is a balance error, but a 429 or a model-specific quota
  // message can be temporary and must remain retryable.
  if (error?.status === 402 && !code) return true;
  return /(?:api[ _-]?key|account)\s+(?:quota|credit|balance)\s+(?:is\s+)?(?:exhausted|used up|depleted|exceeded)|(?:账户|账户余额|API\s*额度|额度)\s*(?:已)?\s*(?:用完|耗尽|不足)/i.test(error?.message ?? '');
}

function retryableFailure(error, { controller, upstreamSignal, idleTimedOut }) {
  if (controller.signal.aborted || upstreamSignal?.aborted) return idleTimedOut();
  if (error?.name === 'TimeoutError') return true;
  if (error?.name === 'AbortError') return false;
  // Any HTTP 4xx/5xx moves to the next routed candidate: a gateway may refuse one provider
  // (403 policy block, 401/404 misconfiguration, 400 format quirks) while another still works.
  // Only non-HTTP model errors (stream errors, content_filter, stop-reason checks) stay fatal.
  if ((Number.isInteger(error?.status) && error.status >= 400 && error.status <= 599) ||
      error?.code === 'overloaded_error') return true;
  if (Number.isInteger(error?.status) || error instanceof ModelRequestError) return false;
  return error?.name === 'TypeError' || ['ECONNABORTED', 'ECONNREFUSED', 'ECONNRESET', 'EHOSTUNREACH',
    'ENETUNREACH', 'ETIMEDOUT', 'UND_ERR_CONNECT_TIMEOUT', 'UND_ERR_SOCKET'].includes(error?.code);
}

function publicCandidate(candidate) {
  return { profileId: candidate.profileId, profileName: candidate.profileName,
    providerId: candidate.providerId, providerName: candidate.providerName,
    apiFormat: candidate.apiFormat, model: candidate.model };
}

function compactionCapabilities({ contextWindowTokens, summaryThresholdTokens }) {
  if (!Number.isSafeInteger(contextWindowTokens) || !Number.isSafeInteger(summaryThresholdTokens) ||
      summaryThresholdTokens <= 0 || summaryThresholdTokens >= contextWindowTokens) return {};
  return { supportsSelfSummary: true, earlyCompactionContextTokenThreshold: summaryThresholdTokens };
}

/** Usage arrives normalized to OpenAI Chat fields from every format. */
function usageValues(raw = {}, contextWindowTokens = 0) {
  const count = value => Number.isFinite(value) && value >= 0 ? value : 0;
  const rawInputTokens = count(raw.prompt_tokens), outputTokens = count(raw.completion_tokens);
  const cacheReadTokens = count(raw.prompt_cache_hit_tokens ?? raw.prompt_tokens_details?.cached_tokens);
  const cacheCreationBreakdown = count(raw.cache_creation?.ephemeral_5m_input_tokens)
    + count(raw.cache_creation?.ephemeral_1h_input_tokens);
  const cacheWriteTokens = Math.max(
    count(raw.cache_creation_input_tokens ?? raw.prompt_tokens_details?.cache_creation_tokens
      ?? raw.prompt_tokens_details?.cache_write_tokens ?? raw.input_tokens_details?.cache_write_tokens),
    cacheCreationBreakdown,
  );
  // Some OpenAI-compatible gateways report uncached-only prompt_tokens alongside a larger
  // cached token count; normalize back to total prompt tokens so compaction thresholds see the real context size.
  const inputTokens = cacheReadTokens > rawInputTokens
    ? rawInputTokens + cacheReadTokens + cacheWriteTokens
    : rawInputTokens;
  const totalTokens = Math.max(count(raw.total_tokens ?? inputTokens + outputTokens), inputTokens + outputTokens);
  return {
    usage: { promptTokens: inputTokens, completionTokens: outputTokens, totalTokens },
    extendedUsage: { inputTokens, outputTokens, cacheReadTokens, cacheWriteTokens, maxTokens: count(contextWindowTokens) },
  };
}

export function createModelSession({ baseUrl, apiKey, model, onRequestId, apiFormat = 'openai', policy,
  fetchImpl = globalThis.fetch, headers = {}, requestOptions = {}, contextWindowTokens = 0,
  summaryThresholdTokens = 0, contextMode, effortsMode, mapError = error => error, onUsage = async () => {}, selectRequest,
  onFallback = async () => {}, idleTimeoutMs = 300_000, profileId, providerId, effort, efforts, imageContext, contextPruning,
  observedCeilings = DEFAULT_OBSERVED_CEILINGS, routeCooldowns = DEFAULT_ROUTE_COOLDOWNS,
  contextCacheTracker = DEFAULT_CONTEXT_CACHE_TRACKER, contextCachePath, voiceStreamEnabled = true,
  messageCache = 'always' } = {}) {
  if (typeof model !== 'string' || !model.trim() || model !== model.trim() || model.length > 256 || /[\r\n\0]/.test(model)) {
    throw new TypeError('model must be an explicitly selected, nonempty model ID');
  }
  if (typeof fetchImpl !== 'function') throw new TypeError('fetchImpl must be a function');
  if (typeof mapError !== 'function') throw new TypeError('mapError must be a function');
  if (!Number.isInteger(idleTimeoutMs) || idleTimeoutMs < 1 || idleTimeoutMs > 2_147_483_647) {
    throw new TypeError('idleTimeoutMs must be a positive timer interval');
  }
  if (!Number.isSafeInteger(contextWindowTokens) || contextWindowTokens < 0) {
    throw new TypeError('contextWindowTokens must be a nonnegative integer');
  }
  if (!FORMATS[apiFormat]) throw new TypeError(`apiFormat must be one of ${API_FORMATS.join(', ')}`);
  if (!MESSAGE_CACHE_MODES.includes(messageCache)) throw new TypeError(`messageCache must be one of ${MESSAGE_CACHE_MODES.join(', ')}`);
  // Requests started in this session; with messageCache 'after-first' the first one leaves the
  // conversation out of the prompt cache (see messageCacheForScenario in host-extensions.mjs).
  let requestsStarted = 0;
  // Adaptive routing may select models with different parameter and replay support.
  const adaptations = new Map();
  // Once a fallback accepts a call, keep using it for the rest of this session.
  // The Harness opens a session per turn, so the next turn tries the primary
  // again. Returning to a primary that expects its own signed thinking within
  // the tool loop would make the next step invalid when the fallback stripped it.
  let preferredKey;
  const defaults = { baseUrl, apiKey, apiFormat, model, requestOptions, contextWindowTokens,
    summaryThresholdTokens, contextMode, effortsMode, profileId, providerId, effort, efforts };
  const effortsFor = id => policy?.models?.find(entry => entry.id === id)?.efforts;
  let resolvedModelId;
  // Credential-free record of the candidate that answered the latest call (see current-model.mjs).
  let servedModel;
  let selectedContext = { contextWindowTokens, summaryThresholdTokens };
  let earlyCompaction;
  let lastContextObservation;

  class Executor {
    constructor(initialMessages, trackModel) {
      this.messages = initialMessages ? [...(Array.isArray(initialMessages) ? initialMessages : [initialMessages])] : [];
      this.trackModel = trackModel;
      this.sentState = null;
    }
    appendMessages(value) { this.messages.push(...(Array.isArray(value) ? value : [value])); return this; }
    getState() { return [...this.messages]; }
    getMessages() { return [...this.messages]; }
    clearMessages() { this.messages = []; this.sentState = null; }
    stream(ctx, invocationId, tools, options = {}) {
      const executor = this;
      const slots = Object.fromEntries(['response', 'usage', 'extendedUsage', 'providerMetadata', 'invocationId'].map(key => [key, deferred()]));
      const controller = new AbortController();
      const signal = ctx?.signal;
      const waitForIO = ioDeadline(controller, idleTimeoutMs);
      let settled = false;
      const fail = error => {
        if (settled) return;
        settled = true;
        Object.values(slots).forEach(slot => slot.reject(error));
      };
      const messages = this.getMessages();
      const trackModel = this.trackModel;
      const cacheMessages = messageCache === 'always' || (messageCache === 'after-first' && requestsStarted > 0);
      requestsStarted += 1;
      async function* produce() {
        let notified = false;
        let recordedUsage, reportedModel = model, reportedId, selectedEffort, reportedCandidate;
        let usageWrite, usagePending = false;
        // The open attempt: its start (for durationMs), first token (ttftMs), and stream end (generationMs).
        let attemptStartedAt, firstTokenAt, streamFinishedAt, tokenChunkCount = 0;
        const attemptUsages = [], failedAttempts = [];
        const errorDetail = error => safeErrorText(error?.cause?.message && error.message === 'fetch failed'
          ? `${error.message}: ${error.cause.message}` : error?.message, { secrets: [apiKey, reportedCandidate?.apiKey] });
        const snapshotUsage = (status, error) => {
          if (attemptStartedAt === undefined) return;
          const endAt = status === 'ok' && streamFinishedAt !== undefined ? streamFinishedAt : Date.now();
          const durationMs = Math.max(0, endAt - attemptStartedAt);
          const ttftMs = firstTokenAt !== undefined ? Math.max(0, firstTokenAt - attemptStartedAt) : undefined;
          const rawGenMs = firstTokenAt !== undefined ? Math.max(0, endAt - firstTokenAt) : undefined;
          const generationMs = status === 'ok' && tokenChunkCount >= 2 && rawGenMs >= 5 ? rawGenMs : undefined;
          attemptStartedAt = undefined;
          firstTokenAt = undefined;
          streamFinishedAt = undefined;
          tokenChunkCount = 0;
          // A finished attempt without usage (a provider that reports none) is not a request to count.
          if (!recordedUsage && status === 'ok') return;
          attemptUsages.push({
            raw: recordedUsage ?? {},
            model: reportedModel,
            requestId: reportedId,
            effort: selectedEffort,
            profileId: reportedCandidate?.profileId,
            providerId: reportedCandidate?.providerId,
            durationMs,
            ...(ttftMs !== undefined ? { ttftMs } : {}),
            ...(generationMs !== undefined ? { generationMs } : {}),
            status,
            ...(status === 'error' ? { error: usageErrorCode(error), detail: errorDetail(error) } : {}),
          });
          if (status === 'error') failedAttempts.push({ model: reportedModel, provider: reportedCandidate?.providerName,
            error: usageErrorCode(error), detail: errorDetail(error) });
          recordedUsage = undefined;
        };
        // `ok` once the response finished; otherwise an open attempt was stopped: by a timeout
        // (a failure) or by the caller (cancelled).
        const recordUsage = (finished = false) => {
          const reason = controller.signal.reason;
          if (finished) snapshotUsage('ok');
          else if (reason?.name === 'TimeoutError') snapshotUsage('error', reason);
          else snapshotUsage('cancelled');
          if (!usageWrite || usagePending) {
            usagePending = true;
            const queued = usageWrite ?? Promise.resolve();
            usageWrite = queued.then(async () => {
              for (const usage of attemptUsages.splice(0)) await onUsage(usage);
            }).catch(error => console.error(`[usage] ${error.message}`))
              .finally(() => { usagePending = false; });
          }
          return usageWrite;
        };
        const notifyRequest = id => {
          if (!notified && id) {
            notified = true;
            try { onRequestId?.(id); } catch { /* Observers do not control model execution. */ }
          }
        };
        try {
          controller.signal.throwIfAborted();
          const selected = selectRequest ? await waitForIO(() => selectRequest({ messages, signal: controller.signal })) : undefined;
          const requested = requestCandidate(selected, defaults);
          const configured = [requested,
            ...((selected?.fallbacks ?? []).map(candidate => requestCandidate(candidate, defaults)))];
          const preferredIndex = preferredKey ? configured.findIndex(candidate => candidateKey(candidate) === preferredKey) : -1;
          const preferred = preferredIndex > 0
            ? [configured[preferredIndex], ...configured.filter((_, index) => index !== preferredIndex)]
            : configured;
          // Routes still cooling down go last, so a turn does not pay for a request the provider
          // already declined; when every route is cooling the order stays.
          const now = Date.now(), cooling = candidate => (routeCooldowns.get(candidateKey(candidate)) ?? 0) > now;
          const ready = preferred.filter(candidate => !cooling(candidate));
          const ordered = ready.length && ready.length < preferred.length ? [...ready, ...preferred.filter(cooling)] : preferred;
          if (ordered[0] !== preferred[0]) {
            try {
              await onFallback({ from: publicCandidate(preferred[0]), to: publicCandidate(ordered[0]), attempt: 0, reason: 'cooldown' });
            } catch (logError) {
              console.warn(`[model-session] Unable to record model fallback: ${logError.code ?? logError.name}`);
            }
            controller.signal.throwIfAborted();
          }
          const primary = ordered[0];
          let candidates = ordered;
          const initialCache = readCacheOnce(contextCachePath);
          let requestContext = resolveCandidateContext(primary, observedCeilings, initialCache, { maxTokens: options.maxTokens });
          if (trackModel) { selectedContext = requestContext; earlyCompaction = undefined; lastContextObservation = undefined; }
          const freshPruned = pruneHistoricalToolResults(messages, contextPruning);
          const freshMessages = await optimizeMessageImages(freshPruned, { ...imageContext, signal: controller.signal });
          const sourceHashes = messages.map(messageDigest);
          const prevSent = executor.sentState;
          let requestMessages = freshMessages;
          let nextSentState;
          const strictPrefix = Boolean(
            prevSent &&
            prevSent.sourceHashes.length <= sourceHashes.length &&
            prevSent.sourceHashes.every((hash, idx) => hash === sourceHashes[idx]),
          );
          if (strictPrefix) {
            const tail = messages.slice(prevSent.sourceHashes.length);
            const compressedTail = tail.length
              ? await optimizeMessageImages(tail, { ...imageContext, prune: false, signal: controller.signal })
              : [];
            const appended = [...prevSent.messages, ...compressedTail];
            const keptSize = estimateMessagesSize(appended);
            const freshSize = estimateMessagesSize(freshMessages);
            const windowLimit = requestContext.contextWindowTokens > 0 ? requestContext.contextWindowTokens : Infinity;
            const overTokens = keptSize.tokens > windowLimit && freshSize.tokens <= windowLimit;
            if (!overTokens && !rebuildPaysOff(keptSize, freshSize, prevSent.rebuiltTokens, prevSent.appends)) {
              requestMessages = appended;
              nextSentState = {
                sourceHashes,
                messages: appended,
                rebuiltTokens: prevSent.rebuiltTokens,
                appends: prevSent.appends + 1,
              };
            } else {
              nextSentState = {
                sourceHashes,
                messages: freshMessages,
                rebuiltTokens: freshSize.tokens,
                appends: 0,
              };
            }
          } else {
            nextSentState = {
              sourceHashes,
              messages: freshMessages,
              rebuiltTokens: estimateMessagesSize(freshMessages).tokens,
              appends: 0,
            };
          }
          let turn;
          let activeIterator;
          for (let attempt = 0; attempt < candidates.length; attempt++) {
            const candidate = candidates[attempt];
            const attemptCache = attempt === 0 ? initialCache : readCacheOnce(contextCachePath);
            requestContext = resolveCandidateContext(candidate, observedCeilings, attemptCache, { maxTokens: options.maxTokens });
            if (trackModel) selectedContext = requestContext;
            const format = FORMATS[candidate.apiFormat];
            const attemptController = new AbortController();
            const onCancel = () => attemptController.abort(controller.signal.reason);
            controller.signal.addEventListener('abort', onCancel, { once: true });
            const attemptSignal = attemptController.signal;
            let idleTimedOut = false;
            attemptSignal.addEventListener('abort', () => {
              if (attemptSignal.reason?.name === 'TimeoutError') idleTimedOut = true;
            }, { once: true });
            const attemptWaitForIO = ioDeadline(attemptController, idleTimeoutMs);
            const adaptationKey = candidateKey(candidate);
            if (!adaptations.has(adaptationKey)) adaptations.set(adaptationKey, { dropped: new Set(), stripReasoning: false, toolImagesAsMessage: false });
            let emittedVisibleOutput = false;
            recordedUsage = undefined;
            reportedId = undefined;
            reportedModel = candidate.model;
            const rawEffort = candidate.effort ?? candidate.requestOptions?.reasoning_effort;
            const { efforts: resolvedEfforts, effort: resolvedEffort } = resolveCandidateEfforts(
              candidate, attemptCache, effortsFor(candidate.model), rawEffort,
            );
            let attemptRequestOptions = candidate.requestOptions;
            if (resolvedEffort !== rawEffort && attemptRequestOptions &&
                (Object.hasOwn(attemptRequestOptions, 'reasoning_effort') || Object.hasOwn(attemptRequestOptions, 'thinking'))) {
              const { reasoning_effort: _ignoredEffort, thinking: _ignoredThinking, ...rest } = attemptRequestOptions;
              attemptRequestOptions = rest;
            }
            selectedEffort = resolvedEffort;
            reportedCandidate = candidate;
            firstTokenAt = undefined;
            streamFinishedAt = undefined;
            tokenChunkCount = 0;
            attemptStartedAt = Date.now();
            try {
              const iterator = format.turn({ fetchImpl, endpoint: format.endpoint(candidate.baseUrl), apiKey: candidate.apiKey,
                headers, model: candidate.model, messages: requestMessages, tools,
                effort: resolvedEffort,
                efforts: resolvedEfforts, maxTokens: options.maxTokens,
                requestOptions: attemptRequestOptions, signal: attemptSignal, waitForIO: attemptWaitForIO,
                state: adaptations.get(adaptationKey), notifyRequest, cacheMessages,
                providerId: candidate.providerId,
                onModel: value => { reportedModel = value; }, onId: value => { reportedId = value; },
                onUsage: value => { recordedUsage = value; },
                onToken: () => { if (firstTokenAt === undefined) firstTokenAt = Date.now(); tokenChunkCount += 1; } });
              activeIterator = iterator;
              while (true) {
                const next = await iterator.next();
                if (next.done) { streamFinishedAt = Date.now(); turn = next.value; break; }
                // Reasoning, its signature and redacted reasoning are hidden. A fallback is still safe
                // until text or a tool call escapes.
                if (!HIDDEN_PARTS.has(next.value?.type)) emittedVisibleOutput = true;
                if (trackModel && voiceStreamEnabled && next.value?.type === 'text-delta' && typeof next.value.textDelta === 'string' && next.value.textDelta) {
                  emitActiveVoiceCallDelta(next.value.textDelta);
                }
                yield next.value;
              }
              activeIterator = undefined;
              break;
            } catch (error) {
              // A cancellation can arrive while onFallback() is still awaiting. Do
              // not attach another request to an already-canceled controller.
              controller.signal.throwIfAborted();
              snapshotUsage('error', idleTimedOut ? { name: 'TimeoutError' } : error);
              const wait = cooldownMs(error);
              if (wait) coolDown(routeCooldowns, adaptationKey, wait);
              if (isInputTokenLimitError(error)) {
                const parsedLimit = parseContextLimitDetailsFromError(error.message);
                const recorded = recordObservedCeiling(candidate, parsedLimit, observedCeilings, contextCachePath, { maxTokens: options.maxTokens });
                if (recorded && trackModel) {
                  requestContext = resolveCandidateContext(candidate, observedCeilings, readCacheOnce(contextCachePath), { maxTokens: options.maxTokens });
                  selectedContext = requestContext;
                }
              }
              if (quotaExhausted(error)) {
                // Only later candidates on the exhausted key are skipped. Candidates already tried keep
                // their positions, so attempt + 1 still names the next untried candidate.
                const later = candidates.slice(attempt + 1);
                const skipped = later.filter(item => item.apiKey === candidate.apiKey);
                candidates = [...candidates.slice(0, attempt + 1), ...later.filter(item => item.apiKey !== candidate.apiKey)];
                const nextDistinct = candidates[attempt + 1];
                if (skipped.length) {
                  try {
                    await onFallback({ from: publicCandidate(candidate), to: nextDistinct ? publicCandidate(nextDistinct) : undefined,
                      attempt: attempt + 1, reason: 'quota', skipped: skipped.map(publicCandidate) });
                  } catch (logError) {
                    console.warn(`[model-session] Unable to record skipped model fallback: ${logError.code ?? logError.name}`);
                  }
                }
              }
              const next = candidates[attempt + 1];
              if (emittedVisibleOutput || !next || !retryableFailure(error, {
                controller: attemptController, upstreamSignal: signal, idleTimedOut: () => idleTimedOut,
              })) throw error;
              try {
                await onFallback({ from: publicCandidate(candidate), to: publicCandidate(next), attempt: attempt + 1,
                  reason: idleTimedOut ? 'timeout'
                    : Number.isInteger(error?.status) ? `HTTP ${error.status}` : 'network' });
              } catch (logError) {
                console.warn(`[model-session] Unable to record model fallback: ${logError.code ?? logError.name}`);
              }
              preferredKey = candidateKey(next);
              controller.signal.throwIfAborted();
            } finally {
              if (activeIterator) {
                await activeIterator.return().catch(() => {});
                activeIterator = undefined;
              }
              controller.signal.removeEventListener('abort', onCancel);
              attemptController.abort();
            }
          }
          if (!turn) throw new ModelRequestError('All configured model attempts failed');
          controller.signal.throwIfAborted();
          const responseId = turn.id ?? randomUUID();
          notifyRequest(responseId);
          const timestamp = new Date();
          // Harness interprets maxTokens as context capacity, not the output token limit.
          const values = usageValues(turn.usage, requestContext.contextWindowTokens);
          const compaction = compactionCapabilities(requestContext);
          const servedCandidate = reportedCandidate ?? primary;
          executor.sentState = nextSentState;
          contextCacheTracker?.record(
            { scope: candidateKey(servedCandidate), prefixMessages: requestMessages },
            values.extendedUsage.cacheReadTokens,
          );
          routeCooldowns.delete(candidateKey(servedCandidate));
          // A turn that started on another route while its primary cooled down stays there, like a
          // turn that fell back.
          if (candidateKey(servedCandidate) !== candidateKey(requested)) preferredKey = candidateKey(servedCandidate);
          servedModel = { ...publicCandidate(servedCandidate),
            reportedModel: typeof turn.model === 'string' ? turn.model : undefined,
            primaryModel: requested.model, primaryProviderName: requested.providerName,
            fallback: candidateKey(servedCandidate) !== candidateKey(requested), servedAt: Date.now() };
          if (trackModel) {
            resolvedModelId = turn.model;
            earlyCompaction = compaction.earlyCompactionContextTokenThreshold === undefined ? undefined : {
              threshold: compaction.earlyCompactionContextTokenThreshold,
              inputTokens: values.extendedUsage.inputTokens,
            };
            const explicitSummaryThresholdTokens =
              Number.isSafeInteger(servedCandidate.summaryThresholdTokens) && servedCandidate.summaryThresholdTokens > 0
                ? servedCandidate.summaryThresholdTokens
                : 0;
            lastContextObservation = {
              inputTokens: values.extendedUsage.inputTokens,
              cacheReadTokens: values.extendedUsage.cacheReadTokens,
              outputTokens: values.extendedUsage.outputTokens,
              contextWindowTokens: requestContext.contextWindowTokens,
              summaryThresholdTokens: requestContext.summaryThresholdTokens,
              explicitSummaryThresholdTokens,
              apiFormat: servedCandidate.apiFormat,
              model: servedCandidate.model,
              reportedModel: typeof turn.model === 'string' ? turn.model : undefined,
              maxTokens: Number.isSafeInteger(options.maxTokens) && options.maxTokens > 0 ? options.maxTokens : undefined,
              observedAt: Date.now(),
            };
          }
          slots.response.resolve({ id: responseId, timestamp, modelId: turn.model,
            messages: [{ id: responseId, role: 'assistant', content: turn.content }], ...compaction });
          slots.usage.resolve(values.usage);
          slots.extendedUsage.resolve(values.extendedUsage);
          slots.providerMetadata.resolve(undefined);
          slots.invocationId.resolve(invocationId ?? responseId);
          settled = true;
          // A consumer may stop on finish without ever asking for the iterator's done step.
          signal?.removeEventListener('abort', onAbort);
          recordUsage(true);
          yield { type: 'finish', finishReason: turn.toolCalls ? 'tool-calls' : 'stop',
            usage: values.usage, response: { id: responseId, timestamp, modelId: turn.model } };
        } catch (error) {
          let mapped;
          try { mapped = controller.signal.aborted ? controller.signal.reason : mapError(error); }
          catch (mappingError) { mapped = mappingError; }
          // For the notice in the chat (turn-failure-notice.mjs): every model this request tried.
          if (failedAttempts.length && mapped && typeof mapped === 'object') {
            try { Object.defineProperty(mapped, 'modelAttempts', { value: failedAttempts, configurable: true }); } catch { /* frozen */ }
          }
          fail(mapped);
          throw mapped;
        } finally {
          signal?.removeEventListener('abort', onAbort);
          if (!settled) fail(abortError());
          await recordUsage();
        }
      }
      const iterator = produce();
      let closing;
      const cancel = error => {
        signal?.removeEventListener('abort', onAbort);
        if (!settled) { controller.abort(error); fail(controller.signal.reason); }
      };
      const onAbort = () => {
        cancel(abortError(signal.reason));
        // A paused consumer need not pull again to unlock the reader and record observed usage.
        closing ??= iterator.return().catch(() => {});
      };
      if (signal?.aborted) onAbort();
      else signal?.addEventListener('abort', onAbort, { once: true });
      const fullStream = {
        [Symbol.asyncIterator]() { return this; },
        async next(value) {
          controller.signal.throwIfAborted();
          const step = await iterator.next(value);
          controller.signal.throwIfAborted();
          return step;
        },
        async return(value) {
          cancel(abortError());
          return closing ? await closing : iterator.return(value);
        },
        throw: error => { cancel(error); return iterator.throw(error); },
      };
      return { fullStream, ...Object.fromEntries(Object.entries(slots).map(([key, slot]) => [key, slot.promise])) };
    }
  }
  return {
    getModelId: () => model,
    getResolvedModelId: () => resolvedModelId,
    getServedModel: () => servedModel && { ...servedModel },
    getEarlyCompaction: () => earlyCompaction && { ...earlyCompaction },
    getContextObservation: () => lastContextObservation && { ...lastContextObservation },
    getLocalContextPolicy: () => ({ ...selectedContext }),
    getExecutor: state => new Executor(state, true),
    getExecutorWithoutResolvedModelTracking: state => new Executor(state, false),
  };
}
