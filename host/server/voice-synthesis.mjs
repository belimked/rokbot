import { check, HttpError, RateLimit } from './security.mjs';
import { MAX_VOICE_CONCURRENT, MAX_VOICE_TEXT, VOICE_OUTPUT } from './voice-config.mjs';
import { parseSampleRateHeader, PcmResampler, pcmToInt16LE, pcmWav, WavStreamDecoder } from './voice-audio.mjs';

export const MAX_SYNTHESIS_BYTES = VOICE_OUTPUT.sampleRate * 2 * 300;
const MAX_UPSTREAM_BYTES = MAX_SYNTHESIS_BYTES * 4;
export const INITIAL_BUFFER_BYTES = 46_080; // 960 ms @ 24 kHz 16-bit mono
export const MIN_CHUNK_BYTES = 11_520; // 240 ms @ 24 kHz 16-bit mono
const maxChunkBytes = 24_000; // 500 ms @ 24 kHz 16-bit mono
const RATE_LIMIT_RETRY_DELAYS_MS = [1200, 2500];
const MAX_RETRY_AFTER_MS = 4000;

function sleepAbortable(ms, signal) {
  if (!signal) return ms > 0 ? new Promise((resolve) => setTimeout(resolve, ms)) : Promise.resolve();
  if (signal.aborted) return Promise.reject(signal.reason ?? new DOMException('Aborted', 'AbortError'));
  if (ms <= 0) return Promise.resolve();
  return new Promise((resolve, reject) => {
    const onAbort = () => {
      clearTimeout(timer);
      reject(signal.reason ?? new DOMException('Aborted', 'AbortError'));
    };
    const timer = setTimeout(() => {
      signal.removeEventListener('abort', onAbort);
      resolve();
    }, ms);
    signal.addEventListener('abort', onAbort, { once: true });
  });
}

function retryAfterMs(headers, fallbackMs) {
  const raw = headers?.get?.('retry-after');
  const sec = raw ? Number(raw.trim()) : NaN;
  if (Number.isFinite(sec) && sec > 0) {
    return Math.min(MAX_RETRY_AFTER_MS, Math.round(sec * 1000));
  }
  return fallbackMs;
}
const ALLOWED_TYPES = new Set([
  'audio/wav', 'audio/x-wav', 'audio/wave', 'audio/vnd.wave',
  'audio/pcm', 'audio/x-pcm', 'audio/raw', 'application/octet-stream',
]);

function synthesisRequest(text, config, { format = 'wav', nativeSampleRate = false } = {}) {
  const headers = {
    'content-type': 'application/json',
    accept: 'audio/wav, audio/x-wav, audio/wave, audio/pcm, application/octet-stream',
    ...(config.apiKey ? { authorization: `Bearer ${config.apiKey}` } : {}),
  };
  if (config.provider === 'fish') {
    return {
      headers: { ...headers, ...(config.model ? { model: config.model } : {}) },
      body: JSON.stringify({
        text,
        format,
        ...(nativeSampleRate ? {} : { sample_rate: VOICE_OUTPUT.sampleRate }),
        latency: config.latency,
        prosody: { speed: config.speed },
        ...(config.referenceId ? { reference_id: config.referenceId } : {}),
      }),
    };
  }
  check(config.provider === 'openai', 503, 'Unknown voice provider');
  check(text.length <= 4096, 413, 'Voice text exceeds the provider limit');
  return {
    headers,
    body: JSON.stringify({ input: text, model: config.model, voice: config.voice, response_format: format, speed: config.speed }),
  };
}

function upstreamError(status) {
  if (status === 402) return new HttpError(502, 'Voice service API credit is insufficient');
  if ([401, 403].includes(status)) return new HttpError(502, 'Voice service rejected the API key');
  if (status === 429) return new HttpError(429, 'Voice service is busy; try again');
  return new HttpError(502, `Voice service returned HTTP ${status}`);
}

function providerFormatKey(config) {
  return `${config.provider}\0${config.endpoint}\0${config.model}`;
}

async function requestOnce(text, config, { nativeSampleRate, signal, preferPcm = false }) {
  let response = null;
  let usedPcmFallback = false;
  if (preferPcm) {
    response = await fetch(config.endpoint, {
      ...synthesisRequest(text, config, { format: 'pcm', nativeSampleRate }),
      method: 'POST', redirect: 'error', signal,
    });
  } else {
    response = await fetch(config.endpoint, {
      ...synthesisRequest(text, config, { format: 'wav', nativeSampleRate }),
      method: 'POST', redirect: 'error', signal,
    });
    if (!response.ok && [400, 415, 422].includes(response.status) && !signal.aborted) {
      await response.body?.cancel().catch(() => {});
      usedPcmFallback = true;
      response = await fetch(config.endpoint, {
        ...synthesisRequest(text, config, { format: 'pcm', nativeSampleRate }),
        method: 'POST', redirect: 'error', signal,
      });
    }
  }
  return { response, usedPcmFallback };
}

async function fetchSynthesisResponse(text, config, { nativeSampleRate, signal, preferPcm = false, retryDelaysMs = RATE_LIMIT_RETRY_DELAYS_MS }) {
  let usedPcmFallback = false;
  let response = null;
  for (let attempt = 0; attempt <= retryDelaysMs.length; attempt += 1) {
    const res = await requestOnce(text, config, { nativeSampleRate, signal, preferPcm: preferPcm || usedPcmFallback });
    response = res.response;
    if (res.usedPcmFallback) usedPcmFallback = true;
    if (response.status === 429 && attempt < retryDelaysMs.length && !signal.aborted) {
      const waitMs = retryAfterMs(response.headers, retryDelaysMs[attempt]);
      await response.body?.cancel().catch(() => {});
      await sleepAbortable(waitMs, signal);
      continue;
    }
    break;
  }
  if (!response.ok) {
    await response.body?.cancel().catch(() => {});
    throw upstreamError(response.status);
  }
  const type = (response.headers.get('content-type') || '').split(';')[0].trim().toLowerCase();
  check(!type || ALLOWED_TYPES.has(type), 502, 'Voice service did not return playable audio');
  check(response.body, 502, 'Voice service returned no audio');
  return { response, fallbackSampleRate: parseSampleRateHeader(response.headers) ?? VOICE_OUTPUT.sampleRate, usedPcmFallback };
}

function* yieldAlignedChunks(buffer, signal) {
  for (let offset = 0; offset < buffer.length; offset += maxChunkBytes) {
    signal.throwIfAborted();
    yield buffer.subarray(offset, Math.min(buffer.length, offset + maxChunkBytes));
  }
}

/** Yields 24 kHz mono 16-bit PCM as it arrives, coalescing tiny fragments and buffering initial jitter. */
async function* audioChunks(body, { signal, fallbackSampleRate }) {
  const reader = body.getReader();
  const decoder = new WavStreamDecoder({ fallbackSampleRate });
  let resampler = null;
  let upstreamBytes = 0;
  let outputBytes = 0;
  let pending = [];
  let pendingBytes = 0;
  let emittedAny = false;

  const enqueueOut = (out) => {
    if (!out.length) return;
    outputBytes += out.length;
    check(outputBytes <= MAX_SYNTHESIS_BYTES, 502, 'Voice service audio exceeds five minutes');
    pending.push(out);
    pendingBytes += out.length;
  };

  async function* flushPending(force = false) {
    const threshold = emittedAny ? MIN_CHUNK_BYTES : INITIAL_BUFFER_BYTES;
    if (!pendingBytes || (!force && pendingBytes < threshold)) return;
    const joined = pending.length === 1 ? pending[0] : Buffer.concat(pending, pendingBytes);
    pending = [];
    pendingBytes = 0;
    emittedAny = true;
    yield* yieldAlignedChunks(joined, signal);
  }

  try {
    while (true) {
      signal.throwIfAborted();
      const { value, done } = await reader.read();
      if (done) break;
      upstreamBytes += value.byteLength;
      check(upstreamBytes <= MAX_UPSTREAM_BYTES, 502, 'Voice service audio exceeds five minutes');
      const pcmChunk = decoder.push(value);
      if (decoder.format && !resampler) resampler = new PcmResampler(decoder.format, VOICE_OUTPUT.sampleRate);
      if (resampler && pcmChunk.length) {
        enqueueOut(resampler.push(pcmChunk));
        yield* flushPending(false);
      }
    }
    const tailIn = decoder.finish();
    if (!resampler && decoder.format) resampler = new PcmResampler(decoder.format, VOICE_OUTPUT.sampleRate);
    if (resampler && tailIn.length) {
      enqueueOut(resampler.push(tailIn));
      yield* flushPending(false);
    }
    if (resampler) {
      check(resampler.remainder.length === 0, 502, 'Voice service returned incomplete PCM audio');
      enqueueOut(resampler.flush());
    }
    yield* flushPending(true);
    check(outputBytes > 0 && outputBytes % 2 === 0, 502, 'Voice service returned incomplete PCM audio');
  } finally {
    await reader.cancel().catch(() => {});
    reader.releaseLock();
  }
}

async function readWavAudio(body, { signal, fallbackSampleRate }) {
  const reader = body.getReader();
  const decoder = new WavStreamDecoder({ fallbackSampleRate });
  const chunks = [];
  let upstreamBytes = 0;
  let pcmBytes = 0;
  try {
    while (true) {
      signal.throwIfAborted();
      const { value, done } = await reader.read();
      if (done) break;
      upstreamBytes += value.byteLength;
      check(upstreamBytes <= MAX_UPSTREAM_BYTES, 502, 'Voice service audio exceeds five minutes');
      const decoded = decoder.push(value);
      if (decoded.length) {
        pcmBytes += decoded.length;
        chunks.push(decoded);
      }
    }
    const tail = decoder.finish();
    if (tail.length) {
      pcmBytes += tail.length;
      chunks.push(tail);
    }
    check(decoder.format && pcmBytes > 0, 502, 'Voice service returned no audio');
    const rawPcm = Buffer.concat(chunks);
    const frameBytes = decoder.format.channels * (decoder.format.bitsPerSample / 8);
    check(rawPcm.length % frameBytes === 0, 502, 'Voice service returned incomplete PCM audio');
    const pcm16 = pcmToInt16LE(rawPcm, decoder.format);
    const wav = pcmWav(pcm16, { sampleRate: decoder.format.sampleRate, channels: decoder.format.channels });
    return { wav, sampleRate: decoder.format.sampleRate, channels: decoder.format.channels };
  } finally {
    await reader.cancel().catch(() => {});
    reader.releaseLock();
  }
}

/** HTTP streaming adapter shared by Fish Audio and OpenAI-compatible speech services. */
export class VoiceSynthesis {
  constructor(config, { retryDelaysMs = RATE_LIMIT_RETRY_DELAYS_MS } = {}) {
    this.config = config;
    this.retryDelaysMs = retryDelaysMs;
    this.active = new Set();
    this.limiter = new RateLimit();
    this.pcmOnlyProviders = new Set();
    this.closed = false;
  }
  resolve(agent, preference, override) {
    return override
      ? this.config.resolvePreviewConfig(override)
      : this.config.resolveSynthesisConfig(agent, preference);
  }
  async *stream(text, { signal, agent, preference = null, override } = {}) {
    check(!this.closed, 503, 'Voice service is shutting down');
    check(typeof text === 'string' && text.trim().length > 0, 400, 'Voice text is required');
    check(text.length <= MAX_VOICE_TEXT, 413, 'Voice text is too long');
    // Every turn validates the latest Host configuration. When an agent is
    // supplied, the configured deterministic selection applies its voice; a caller's
    // per-call preference (voice-config.mjs callVoicePreference) overrides both.
    const config = this.resolve(agent, preference, override);
    const key = providerFormatKey(config);
    check(this.active.size < MAX_VOICE_CONCURRENT, 429, 'Voice synthesis is busy; try again');
    const abort = new AbortController();
    const timeout = AbortSignal.timeout(config.timeoutMs);
    const combined = AbortSignal.any([abort.signal, timeout, ...(signal ? [signal] : [])]);
    let response;
    this.active.add(abort);
    try {
      combined.throwIfAborted();
      this.limiter.check('synthesis', 120);
      const fetched = await fetchSynthesisResponse(text.trim(), config, {
        nativeSampleRate: false,
        signal: combined,
        preferPcm: this.pcmOnlyProviders.has(key),
        retryDelaysMs: this.retryDelaysMs,
      });
      if (fetched.usedPcmFallback) this.pcmOnlyProviders.add(key);
      response = fetched.response;
      yield* audioChunks(response.body, { signal: combined, fallbackSampleRate: fetched.fallbackSampleRate });
    } catch (error) {
      if (timeout.aborted) throw new HttpError(504, 'Voice synthesis timed out');
      if (combined.aborted) throw new HttpError(499, 'Voice synthesis cancelled');
      if (error instanceof HttpError) throw error;
      // Upstream bodies and transport errors can contain text, endpoints or credentials.
      throw new HttpError(502, 'Could not reach the voice service');
    } finally {
      abort.abort();
      await response?.body?.cancel().catch(() => {});
      this.active.delete(abort);
    }
  }
  async synthesizeWav(text, { signal, agent, preference = null, override } = {}) {
    check(!this.closed, 503, 'Voice service is shutting down');
    check(typeof text === 'string' && text.trim().length > 0, 400, 'Voice text is required');
    check(text.length <= MAX_VOICE_TEXT, 413, 'Voice text is too long');
    const config = this.resolve(agent, preference, override);
    const key = providerFormatKey(config);
    check(this.active.size < MAX_VOICE_CONCURRENT, 429, 'Voice synthesis is busy; try again');
    const abort = new AbortController();
    const timeout = AbortSignal.timeout(config.timeoutMs);
    const combined = AbortSignal.any([abort.signal, timeout, ...(signal ? [signal] : [])]);
    let response;
    this.active.add(abort);
    try {
      combined.throwIfAborted();
      this.limiter.check('synthesis', 120);
      const fetched = await fetchSynthesisResponse(text.trim(), config, {
        nativeSampleRate: true,
        signal: combined,
        preferPcm: this.pcmOnlyProviders.has(key),
        retryDelaysMs: this.retryDelaysMs,
      });
      if (fetched.usedPcmFallback) this.pcmOnlyProviders.add(key);
      response = fetched.response;
      return await readWavAudio(response.body, { signal: combined, fallbackSampleRate: fetched.fallbackSampleRate });
    } catch (error) {
      if (timeout.aborted) throw new HttpError(504, 'Voice synthesis timed out');
      if (combined.aborted) throw new HttpError(499, 'Voice synthesis cancelled');
      if (error instanceof HttpError) throw error;
      throw new HttpError(502, 'Could not reach the voice service');
    } finally {
      abort.abort();
      await response?.body?.cancel().catch(() => {});
      this.active.delete(abort);
    }
  }
  async close() {
    this.closed = true;
    for (const abort of this.active) abort.abort();
  }
}
