export const VOICE_CHUNK_DEFAULTS = Object.freeze({
  firstStrongMin: 14,
  firstSoftMin: 28,
  firstHardMax: 60,
  nextStrongMin: 40,
  nextSoftMin: 70,
  nextHardMax: 120,
});

const STRONG_BREAK_RE = /[。！？.!?\n]/;
const SOFT_BREAK_RE = /[，,、；;：:]/;
const CLOSING_PUNCT_RE = /[”’」』）)\]"']/;
const SPEAKABLE_RE = /[\p{L}\p{N}]/u;

function isSpeakable(text) {
  return SPEAKABLE_RE.test(text);
}

/**
 * Splits streamed LLM text deltas into speakable clauses/sentences for low-latency TTS.
 * Uses shorter thresholds on the first segment so playback starts quickly while keeping
 * follow-up segments larger for smooth prosody.
 */
export class VoiceSentenceChunker {
  constructor(options = {}) {
    this.buffer = '';
    this.emittedFirst = false;
    this.carryTag = '';
    this.thresholds = { ...VOICE_CHUNK_DEFAULTS, ...options };
  }

  push(delta) {
    if (typeof delta !== 'string' || !delta) return [];
    this.buffer += delta;
    const out = [];
    while (true) {
      const cut = this.nextBoundary();
      if (cut <= 0) break;
      const segment = this.buffer.slice(0, cut).trim();
      this.buffer = this.buffer.slice(cut);
      if (segment && isSpeakable(segment)) {
        out.push(this.withTag(segment));
        this.emittedFirst = true;
      }
    }
    return out;
  }

  // Keep the emotion/tone tag such as [温柔] going across split segments so TTS does not reset tone.
  withTag(segment) {
    const m = /^\s*(\[[^\]\n]{1,12}\])/.exec(segment);
    if (m) { this.carryTag = m[1]; return segment; }
    return this.carryTag ? this.carryTag + ' ' + segment : segment;
  }

  flush() {
    const tail = this.buffer.trim();
    this.buffer = '';
    if (!tail || !isSpeakable(tail)) return [];
    const withTag = this.withTag(tail);
    this.emittedFirst = true;
    return [withTag];
  }

  nextBoundary() {
    const trimmedStart = this.buffer.search(/\S/);
    if (trimmedStart === -1) return 0;

    const { firstStrongMin, firstSoftMin, firstHardMax, nextStrongMin, nextSoftMin, nextHardMax } = this.thresholds;
    const strongMin = this.emittedFirst ? nextStrongMin : firstStrongMin;
    const softMin = this.emittedFirst ? nextSoftMin : firstSoftMin;
    const hardMax = this.emittedFirst ? nextHardMax : firstHardMax;

    let visible = 0;
    let lastWhitespace = -1;
    let lastSoftBreak = -1;
    for (let i = trimmedStart; i < this.buffer.length; i++) {
      const ch = this.buffer[i];
      if (!/\s/.test(ch)) visible += 1;
      else lastWhitespace = i + 1;

      if (STRONG_BREAK_RE.test(ch) && visible >= strongMin) {
        if (ch === '.') {
          if (i + 1 >= this.buffer.length) return 0;
          if ((i > 0 && this.buffer[i - 1] === '.') || /[A-Za-z0-9.]/.test(this.buffer[i + 1])) continue;
        }
        let end = i + 1;
        while (end < this.buffer.length && CLOSING_PUNCT_RE.test(this.buffer[end])) end += 1;
        return end;
      }
      if (SOFT_BREAK_RE.test(ch)) {
        lastSoftBreak = i + 1;
        if (visible >= softMin) return i + 1;
      }
      if (visible >= hardMax) {
        if (lastSoftBreak > trimmedStart) return lastSoftBreak;
        if (lastWhitespace > trimmedStart) return lastWhitespace;
        const code = this.buffer.charCodeAt(i);
        return code >= 0xd800 && code <= 0xdbff && i + 1 < this.buffer.length ? i + 2 : i + 1;
      }
    }
    return 0;
  }
}

/**
 * Pipelines sentence-level TTS synthesis so sentence k+1 starts fetching audio while
 * sentence k streams PCM chunks to the WebSocket in strict order.
 */
export function createVoiceSynthesisPipeline({ synthesize, onChunk, onSegmentStart, onSegmentEnd, signal, prefetch = 1 }) {
  const maxConcurrent = Math.max(1, 1 + Math.max(0, prefetch));
  const pendingStarts = [];
  const queue = [];
  let draining = null;
  let firstError = null;
  let runningSyntheses = 0;
  let finished = false;

  const startItem = (item) => {
    runningSyntheses += 1;
    (async () => {
      try {
        for await (const chunk of synthesize(item.text, item.signal)) {
          if (item.signal?.aborted) break;
          item.chunks.push(chunk);
          item.notify?.();
        }
        item.done = true;
      } catch (error) {
        item.error = error;
        item.done = true;
      } finally {
        runningSyntheses -= 1;
        item.notify?.();
        pumpStarts();
      }
    })();
  };

  const pumpStarts = () => {
    while (runningSyntheses < maxConcurrent && pendingStarts.length > 0 && !signal?.aborted && !firstError) {
      startItem(pendingStarts.shift());
    }
  };

  const drain = async () => {
    while (queue.length > 0) {
      if (signal?.aborted) break;
      const item = queue[0];
      if (onSegmentStart) await onSegmentStart(item.text);
      while (true) {
        if (signal?.aborted) break;
        while (item.chunks.length > 0) {
          if (signal?.aborted) break;
          const chunk = item.chunks.shift();
          await onChunk(chunk, item.text);
        }
        if (item.done) {
          if (item.error) throw item.error;
          break;
        }
        await new Promise((resolve) => {
          item.notify = resolve;
          if (item.chunks.length > 0 || item.done || signal?.aborted) resolve();
        });
        item.notify = null;
      }
      if (!signal?.aborted && onSegmentEnd) await onSegmentEnd(item.text);
      queue.shift();
    }
  };

  const ensureDraining = () => {
    if (!draining) {
      draining = drain().catch((error) => {
        if (!firstError) firstError = error;
        throw error;
      }).finally(() => {
        draining = null;
        if (queue.length > 0 && !signal?.aborted && !firstError) ensureDraining();
      });
    }
    return draining;
  };

  return {
    push(text) {
      if (finished || signal?.aborted || firstError) return;
      if (typeof text !== 'string' || !text.trim() || !isSpeakable(text)) return;
      const item = { text: text.trim(), signal, chunks: [], done: false, error: null, notify: null };
      queue.push(item);
      pendingStarts.push(item);
      pumpStarts();
      void ensureDraining().catch(() => {});
    },
    async finish() {
      finished = true;
      while (queue.length > 0 || draining) {
        if (signal?.aborted) break;
        if (draining) await draining;
        else await ensureDraining();
      }
      if (firstError) throw firstError;
    },
  };
}
