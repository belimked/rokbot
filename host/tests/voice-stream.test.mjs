import assert from 'node:assert/strict';
import { createRequire } from 'node:module';
import test from 'node:test';
import { scopeEventFrame } from '../server/event-frame-filter.mjs';
import { DEFAULT_VAD_SILENCE_MS, normalizeAsrPcm, VoiceActivity } from '../server/voice-audio.mjs';
import { VoiceOnset } from '../server/voice-onset.mjs';
import { createVoiceSynthesisPipeline, VOICE_CHUNK_DEFAULTS, VoiceSentenceChunker } from '../server/voice-stream.mjs';

const require = createRequire(import.meta.url);
const { patchVoiceMicAgcInTarget } = require('../../mac/clients/desktop/voice-mic-agc.cjs');

test('VoiceSentenceChunker streams after a short first sentence while batching follow-up clauses', () => {
  assert.deepEqual(VOICE_CHUNK_DEFAULTS, {
    firstStrongMin: 14,
    firstSoftMin: 28,
    firstHardMax: 60,
    nextStrongMin: 40,
    nextSoftMin: 70,
    nextHardMax: 120,
  });

  const chunker = new VoiceSentenceChunker();
  // Tiny utterance (< 14 visible chars) stays buffered for more context or flush().
  assert.deepEqual(chunker.push('好的。'), []);
  // Combined with the first sentence (>= 14 chars ending with 。), it emits immediately.
  assert.deepEqual(chunker.push('我这就帮你看一下现在的语音配置。'), ['好的。我这就帮你看一下现在的语音配置。']);

  // Subsequent sentences (< 40 visible chars) stay grouped together until nextStrongMin.
  const f1 = '第一句还不到四十字，先留在缓冲区。'; // 16 visible chars
  const f2 = '第二句继续补充一些内容但仍然不够。'; // 16 visible chars (total 32 < 40)
  const f3 = '第三句加上之后总长度就会达到阈值了。'; // 17 visible chars (total 49 >= 40)
  assert.deepEqual(chunker.push(f1), []);
  assert.deepEqual(chunker.push(f2), []);
  assert.deepEqual(chunker.push(f3), [f1 + f2 + f3]);
  assert.deepEqual(chunker.flush(), []);

  // First long sentence without strong break falls back to a soft break (，) at >= 28 visible chars.
  const softChunker = new VoiceSentenceChunker();
  assert.deepEqual(softChunker.push('这是一个没有句号但是比较长的文本，接下来马上超过二十八字后，应该在这里断开'), [
    '这是一个没有句号但是比较长的文本，接下来马上超过二十八字后，',
  ]);
  assert.deepEqual(softChunker.flush(), ['应该在这里断开']);
  assert.deepEqual(softChunker.push('   ...   '), []);
  assert.deepEqual(softChunker.flush(), []);
});

test('VoiceSentenceChunker guards ASCII periods, attaches closing quotes, and hard-splits at 60/120 chars', () => {
  const chunker = new VoiceSentenceChunker();
  // Version numbers, decimals, domains, and ellipses must not split mid-token; trailing '.' waits.
  assert.deepEqual(chunker.push('Check 1.7.3 on a.bc with 3.14...'), []);
  assert.deepEqual(chunker.push(' next.'), []);
  assert.deepEqual(chunker.push(' Done!'), ['Check 1.7.3 on a.bc with 3.14... next.']);
  assert.deepEqual(chunker.flush(), ['Done!']);

  // Closing quotes/brackets after sentence-ending punctuation stay attached.
  const quoteChunker = new VoiceSentenceChunker();
  assert.deepEqual(quoteChunker.push('他说：「好的，我马上帮你处理。」然后继续检查'), [
    '他说：「好的，我马上帮你处理。」',
  ]);
  assert.deepEqual(quoteChunker.flush(), ['然后继续检查']);

  // Unpunctuated long text hard-splits at 60 chars first, then 120 chars cleanly.
  const hardChunker = new VoiceSentenceChunker();
  const unit = '没有标点的连续中文测试内容一共十八字'; // 18 chars
  const longText = unit.repeat(20); // 360 chars (> 60 + 120 + 120)
  const segments = hardChunker.push(longText);
  assert.equal(segments.length, 3);
  assert.equal(segments[0].length, 60);
  assert.equal(segments[1].length, 120);
  assert.equal(segments[2].length, 120);
  const tail = hardChunker.flush();
  assert.equal(tail.length, 1);
  assert.equal(tail[0].length, 60);
  assert.equal(segments[0] + segments[1] + segments[2] + tail[0], longText);
});

test('createVoiceSynthesisPipeline prefetches the next sentence while streaming the current one in order', async () => {
  const started = [];
  const emitted = [];
  let releaseFirst;
  const controller = new AbortController();

  const pipeline = createVoiceSynthesisPipeline({
    signal: controller.signal,
    prefetch: 1,
    async *synthesize(sentence) {
      started.push(sentence);
      if (sentence === 'First sentence.') {
        yield Buffer.from('1a');
        await new Promise((resolve) => { releaseFirst = resolve; });
        yield Buffer.from('1b');
      } else {
        yield Buffer.from('2a');
      }
    },
    onChunk(chunk, sentence) {
      emitted.push(`${sentence}:${chunk.toString()}`);
    },
  });

  pipeline.push('First sentence.');
  pipeline.push('Second sentence.');
  while (!releaseFirst) await new Promise((resolve) => setImmediate(resolve));
  await new Promise((resolve) => setTimeout(resolve, 10));

  // Second sentence synthesis started while first sentence is still mid-stream,
  // yet its chunks wait behind the first sentence.
  assert.deepEqual(started, ['First sentence.', 'Second sentence.']);
  assert.deepEqual(emitted, ['First sentence.:1a']);

  releaseFirst();
  await pipeline.finish();
  assert.deepEqual(emitted, ['First sentence.:1a', 'First sentence.:1b', 'Second sentence.:2a']);
});

test('createVoiceSynthesisPipeline aborts pending and active syntheses cleanly', async () => {
  const controller = new AbortController();
  let abortedObserved = false;
  const pipeline = createVoiceSynthesisPipeline({
    signal: controller.signal,
    async *synthesize(_sentence, sig) {
      yield Buffer.from('head');
      await new Promise((resolve) => {
        sig.addEventListener('abort', () => { abortedObserved = true; resolve(); }, { once: true });
      });
    },
    onChunk() {},
  });
  pipeline.push('Speak forever.');
  await new Promise((resolve) => setTimeout(resolve, 10));
  controller.abort(new DOMException('Stopped', 'AbortError'));
  await pipeline.finish();
  assert.equal(abortedObserved, true);
});

test('scopeEventFrame drops internal voice-call-stream events for all clients', () => {
  const frame = {
    channel: 'voice-call-stream',
    payload: { agentId: 'bot-1', callId: 'call-1', turnSeq: 1, seq: 1, type: 'text-delta', delta: 'hello' },
  };
  assert.equal(scopeEventFrame(frame, { canAccess: () => true, isPrimary: true }), null);
  assert.equal(scopeEventFrame(frame, { canAccess: () => true, isPrimary: false }), null);
});

test('VoiceActivity applies 2x detection gain to analysisFrame while keeping committed PCM unmodified', () => {
  let starts = 0;
  let committed = null;
  const vad = new VoiceActivity({
    onStart: () => { starts += 1; },
    onEnd: ({ pcm }) => { committed = pcm; },
  });
  // Stub WebRTC detector so unit test deterministically exercises the RMS gate + analysisFrame gain.
  let maxAnalyzed = 0;
  vad.detector = {
    processFrame(frame) {
      for (let i = 0; i < frame.length; i++) maxAnalyzed = Math.max(maxAnalyzed, Math.abs(frame[i]));
      return 1; // VADEvent.VOICE
    },
    destroy() {},
  };
  try {
    // 0.3s silence + 0.5s speech at ~RMS 110 (peak 155) + 1.0s silence (> 850ms cutoff)
    const silence = (sec) => Buffer.alloc(Math.round(24000 * sec) * 2);
    const speech = Buffer.alloc(24000 * 2 * 0.5);
    const peakInput = 155;
    for (let i = 0; i < speech.length / 2; i++) {
      speech.writeInt16LE(Math.round(peakInput * Math.sin(2 * Math.PI * 220 * (i / 24000))), i * 2);
    }
    vad.append(Buffer.concat([silence(0.3), speech, silence(1.0)]));
    assert.equal(starts, 1);
    assert.equal(maxAnalyzed, peakInput * 2);
    assert.ok(committed && committed.length > 0);
    let maxCommittedSample = 0;
    for (let i = 0; i < committed.length; i += 2) {
      maxCommittedSample = Math.max(maxCommittedSample, Math.abs(committed.readInt16LE(i)));
    }
    assert.equal(maxCommittedSample, peakInput);
  } finally {
    vad.close();
  }
});

test('VoiceActivity bridges a brief 0.35s pause and commits cleanly after 1.0s trailing silence', () => {
  let starts = 0;
  const commits = [];
  const vad = new VoiceActivity({
    onStart: () => { starts += 1; },
    onEnd: ({ pcm }) => { commits.push(pcm); },
  });
  try {
    const tone = (sec, amp = 1000) => {
      const buf = Buffer.alloc(Math.round(24000 * sec) * 2);
      for (let i = 0; i < buf.length / 2; i++) {
        buf.writeInt16LE(Math.round(amp * Math.sin(2 * Math.PI * 260 * (i / 24000))), i * 2);
      }
      return buf;
    };
    const silence = (sec) => Buffer.alloc(Math.round(24000 * sec) * 2);
    vad.append(Buffer.concat([silence(0.2), tone(0.5), silence(0.35), tone(0.5), silence(1.0)]));
    assert.equal(starts, 1);
    assert.equal(commits.length, 1);
  } finally {
    vad.close();
  }
});

test('VoiceActivity uses 500ms default silence cutoff and trims excess leading/trailing silence before ASR', () => {
  assert.equal(DEFAULT_VAD_SILENCE_MS, 500);
  const commits = [];
  const vad = new VoiceActivity({
    onEnd: ({ pcm, audioEndMs }) => { commits.push({ pcm, audioEndMs }); },
  });
  try {
    const tone = (sec, amp = 1000) => {
      const buf = Buffer.alloc(Math.round(24000 * sec) * 2);
      for (let i = 0; i < buf.length / 2; i++) {
        buf.writeInt16LE(Math.round(amp * Math.sin(2 * Math.PI * 260 * (i / 24000))), i * 2);
      }
      return buf;
    };
    const silence = (sec) => Buffer.alloc(Math.round(24000 * sec) * 2);
    // 1.0s silence + 0.5s speech + 0.34s mid-pause (bridged) + 0.4s speech + 0.56s trailing silence
    vad.append(Buffer.concat([silence(1.0), tone(0.5), silence(0.34), tone(0.4), silence(0.56)]));
    assert.equal(commits.length, 1);
    // Expected active speech span is ~1.25s + up to 0.24s lead + 0.16s trail (~1.65s), trimming off > 0.7s of silence.
    const committedSec = commits[0].pcm.length / (24000 * 2);
    assert.ok(committedSec >= 1.25 && committedSec <= 1.80, `expected trimmed duration in [1.25s, 1.80s], got ${committedSec.toFixed(3)}s`);

    // Single isolated utterance: 1.0s silence + 0.5s speech + 0.6s trailing silence -> ~0.90s (< 1.1s vs 2.1s untrimmed)
    commits.length = 0;
    vad.append(Buffer.concat([silence(1.0), tone(0.5), silence(0.6)]));
    assert.equal(commits.length, 1);
    const singleSec = commits[0].pcm.length / (24000 * 2);
    assert.ok(singleSec >= 0.6 && singleSec <= 1.1, `expected single trimmed utterance < 1.1s, got ${singleSec.toFixed(3)}s`);
  } finally {
    vad.close();
  }
});

test('normalizeAsrPcm gently lifts quiet non-AGC speech without clipping and leaves AGC/normal loudness intact', () => {
  const quiet = Buffer.alloc(2400 * 2);
  for (let i = 0; i < quiet.length / 2; i++) {
    const amp = i === 100 ? 1500 : 113; // ~RMS 80..90 with a minor transient
    quiet.writeInt16LE(Math.round(amp * Math.sin(2 * Math.PI * 220 * (i / 24000))), i * 2);
  }
  const boosted = normalizeAsrPcm(quiet);
  assert.notEqual(boosted, quiet);
  let boostedPeak = 0;
  let boostedSq = 0;
  for (let i = 0; i < boosted.length; i += 2) {
    const s = boosted.readInt16LE(i);
    boostedPeak = Math.max(boostedPeak, Math.abs(s));
    boostedSq += s * s;
  }
  const boostedRms = Math.sqrt(boostedSq / (boosted.length / 2));
  assert.ok(boostedRms > 200 && boostedRms < 600, `expected 200 < boosted RMS < 600, got ${boostedRms}`);
  assert.ok(boostedPeak <= 24000, `expected peak <= 24000, got ${boostedPeak}`);

  const agcNormal = Buffer.alloc(2400 * 2);
  for (let i = 0; i < agcNormal.length / 2; i++) {
    agcNormal.writeInt16LE(Math.round(1400 * Math.sin(2 * Math.PI * 220 * (i / 24000))), i * 2);
  }
  assert.equal(normalizeAsrPcm(agcNormal), agcNormal);
});

test('patchVoiceMicAgcInTarget defaults voice-call getUserMedia to autoGainControl: true without overriding false or unrelated calls', () => {
  const seen = [];
  const target = {
    navigator: {
      mediaDevices: {
        getUserMedia(constraints) { seen.push(constraints); return Promise.resolve(constraints); },
      },
    },
  };
  assert.equal(patchVoiceMicAgcInTarget(target), true);
  assert.equal(patchVoiceMicAgcInTarget(target), false); // idempotent

  // Voice call constraint: echoCancellation: true with omitted autoGainControl
  target.navigator.mediaDevices.getUserMedia({ audio: { channelCount: 1, echoCancellation: true, noiseSuppression: true } });
  assert.equal(seen[0].audio.autoGainControl, true);

  // Explicit false is respected
  target.navigator.mediaDevices.getUserMedia({ audio: { echoCancellation: true, autoGainControl: false } });
  assert.equal(seen[1].audio.autoGainControl, false);

  // Unrelated / boolean audio constraints pass through untouched
  target.navigator.mediaDevices.getUserMedia({ audio: true });
  assert.deepEqual(seen[2], { audio: true });
});

test('VoiceActivity does not false-trigger on low-level ambient noise (~RMS 18)', () => {
  let starts = 0;
  const vad = new VoiceActivity({
    onStart: () => { starts += 1; },
  });
  try {
    const noise = Buffer.alloc(24000 * 2 * 1.5);
    for (let i = 0; i < noise.length / 2; i++) {
      const val = Math.round(25 * Math.sin(2 * Math.PI * 180 * (i / 24000)));
      noise.writeInt16LE(val, i * 2);
    }
    vad.append(noise);
    assert.equal(starts, 0);
  } finally {
    vad.close();
  }
});

test('VoiceOnset tolerates brief AEC3/syllable dips during barge-in and keeps idle strict', () => {
  // Non-buffered barge-in (onsetMs = 240): 120 ms voiced + 60 ms dip + 120 ms voiced confirms.
  const bargeIn = new VoiceOnset();
  let last;
  for (let i = 0; i < 6; i++) last = bargeIn.push(true, { buffered: false, onsetMs: 240 });
  assert.equal(last.confirmed, false);
  for (let i = 0; i < 3; i++) last = bargeIn.push(false, { buffered: false, onsetMs: 240 });
  assert.equal(last.confirmed, false);
  assert.equal(last.rejected, undefined);
  for (let i = 0; i < 6; i++) last = bargeIn.push(true, { buffered: false, onsetMs: 240 });
  assert.equal(last.confirmed, true);

  // Non-buffered barge-in rejects after 140 ms (7 frames) continuous gap.
  const gapped = new VoiceOnset();
  for (let i = 0; i < 6; i++) gapped.push(true, { buffered: false, onsetMs: 240 });
  for (let i = 0; i < 7; i++) last = gapped.push(false, { buffered: false, onsetMs: 240 });
  assert.ok(last.rejected);
  assert.equal(gapped.pending, null);

  // Idle onsetMs = 120 still resets on a single unvoiced frame.
  const idle = new VoiceOnset();
  idle.push(true, { buffered: false, onsetMs: 120 });
  last = idle.push(false, { buffered: false, onsetMs: 120 });
  assert.ok(last.rejected);
  assert.equal(idle.pending, null);

  // Buffered barge-in (Android native-aec3-buffered-v1) confirms at 360 ms voiced / 420 ms span.
  const buffered = new VoiceOnset();
  for (let i = 0; i < 18; i++) buffered.push(true, { buffered: true, onsetMs: 400 });
  for (let i = 0; i < 2; i++) last = buffered.push(false, { buffered: true, onsetMs: 400 });
  assert.equal(last.confirmed, false);
  last = buffered.push(true, { buffered: true, onsetMs: 400 });
  assert.equal(last.confirmed, true);
});

test('VoiceSentenceChunker carries a leading tone tag across split segments', () => {
  const chunker = new VoiceSentenceChunker();
  const out = [];
  const text = '[温柔]你好呀，今天过得怎么样？我这边一切正常，有什么想聊的随时说，我都在这里陪着你，不着急慢慢来。然后呢，再补充一点说明让后面的段落也带上同样的语气。';
  for (const ch of text) out.push(...chunker.push(ch));
  out.push(...chunker.flush());
  assert.ok(out.length >= 2, `expected at least two segments, got ${out.length}`);
  assert.ok(out[0].startsWith('[温柔]'));
  for (const seg of out.slice(1)) assert.ok(seg.startsWith('[温柔]'), `later segment should carry the tag: ${seg}`);

  // An explicit new tag replaces the carried one; untagged text before any tag stays untagged.
  const next = new VoiceSentenceChunker();
  assert.deepEqual(next.push('没有标记的第一句话够长够长够长。'), ['没有标记的第一句话够长够长够长。']);
});
