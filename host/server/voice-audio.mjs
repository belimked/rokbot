import { check, HttpError } from './security.mjs';
import createVAD, { VADMode, VADEvent } from '@ozymandiasthegreat/vad';
import { VoiceOnset } from './voice-onset.mjs';

const WebRTCVoiceDetector = await createVAD();

export const SAMPLE_RATE = 24_000;
export const DEFAULT_VAD_SILENCE_MS = 500;
const ASR_LEAD_PAD_FRAMES = 12; // 240 ms @ 20 ms/frame
const ASR_TRAIL_PAD_FRAMES = 8; // 160 ms @ 20 ms/frame
const FRAME_BYTES = SAMPLE_RATE * 2 * 0.02;
const MIN_SAMPLE_RATE = 8000;
const MAX_SAMPLE_RATE = 192_000;
const LUT_SIZE = 2048;

export function pcmWav(pcm, options = {}) {
  const { sampleRate = SAMPLE_RATE, channels = 1, bitsPerSample = 16 } = options;
  const blockAlign = channels * (bitsPerSample / 8);
  const byteRate = sampleRate * blockAlign;
  const header = Buffer.alloc(44);
  header.write('RIFF'); header.writeUInt32LE(pcm.length + 36, 4); header.write('WAVEfmt ', 8);
  header.writeUInt32LE(16, 16); header.writeUInt16LE(1, 20); header.writeUInt16LE(channels, 22);
  header.writeUInt32LE(sampleRate, 24); header.writeUInt32LE(byteRate, 28);
  header.writeUInt16LE(blockAlign, 32); header.writeUInt16LE(bitsPerSample, 34);
  header.write('data', 36); header.writeUInt32LE(pcm.length, 40);
  return Buffer.concat([header, pcm]);
}

function headerValue(headers, name) {
  if (!headers) return '';
  if (typeof headers.get === 'function') return headers.get(name) || '';
  const target = name.toLowerCase();
  for (const [key, value] of Object.entries(headers)) {
    if (key.toLowerCase() === target) return Array.isArray(value) ? String(value[0] ?? '') : String(value ?? '');
  }
  return '';
}

function validSampleRate(value) {
  const rate = Number(value);
  return Number.isInteger(rate) && rate >= MIN_SAMPLE_RATE && rate <= MAX_SAMPLE_RATE ? rate : null;
}

export function parseSampleRateHeader(headers) {
  const contentType = headerValue(headers, 'content-type');
  const match = /;\s*rate\s*=\s*"?(\d+)"?/i.exec(contentType);
  if (match) {
    const rate = validSampleRate(match[1]);
    if (rate) return rate;
  }
  for (const name of ['x-audio-sample-rate', 'x-sample-rate', 'sample-rate']) {
    const raw = headerValue(headers, name).trim();
    if (!raw) continue;
    const rate = validSampleRate(raw);
    if (rate) return rate;
  }
  return null;
}

function validateWavFormat(fmt) {
  check(
    fmt &&
    ((fmt.audioFormat === 1 && [8, 16, 24, 32].includes(fmt.bitsPerSample)) ||
      (fmt.audioFormat === 3 && fmt.bitsPerSample === 32)) &&
    fmt.channels >= 1 && fmt.channels <= 8 &&
    fmt.sampleRate >= MIN_SAMPLE_RATE && fmt.sampleRate <= MAX_SAMPLE_RATE,
    502,
    'Voice service returned invalid WAV audio',
  );
}

/** Streaming WAV/PCM splitter that strips RIFF headers and detects native audio format. */
export class WavStreamDecoder {
  constructor({ fallbackSampleRate = SAMPLE_RATE, maxHeaderBytes = 65_536 } = {}) {
    this.fallbackSampleRate = fallbackSampleRate;
    this.maxHeaderBytes = maxHeaderBytes;
    this.mode = 'detect';
    this.buffer = Buffer.alloc(0);
    this.offset = 0;
    this.fmt = null;
    this.format = null;
    this.dataConsumed = 0;
  }

  emitData(chunk) {
    if (!chunk.length) return Buffer.alloc(0);
    const limit = this.format.dataLength;
    if (limit === null) return chunk;
    const remaining = limit - this.dataConsumed;
    if (remaining <= 0) {
      this.mode = 'done';
      return Buffer.alloc(0);
    }
    const slice = chunk.length <= remaining ? chunk : chunk.subarray(0, remaining);
    this.dataConsumed += slice.length;
    if (this.dataConsumed >= limit) this.mode = 'done';
    return slice;
  }

  push(input) {
    const chunk = Buffer.isBuffer(input) ? input : Buffer.from(input);
    if (!chunk.length || this.mode === 'done') return Buffer.alloc(0);
    if (this.mode === 'raw' || this.mode === 'data') return this.emitData(chunk);

    this.buffer = this.buffer.length ? Buffer.concat([this.buffer, chunk]) : chunk;

    if (this.mode === 'detect') {
      if (this.buffer.length < 12) return Buffer.alloc(0);
      if (this.buffer.toString('latin1', 0, 4) === 'RIFF' && this.buffer.toString('latin1', 8, 12) === 'WAVE') {
        this.mode = 'wav_header';
        this.offset = 12;
      } else {
        this.mode = 'raw';
        this.format = { audioFormat: 1, channels: 1, sampleRate: this.fallbackSampleRate, bitsPerSample: 16, dataLength: null };
        const out = this.buffer;
        this.buffer = Buffer.alloc(0);
        return out;
      }
    }

    check(this.buffer.length <= this.maxHeaderBytes, 502, 'Voice service returned invalid WAV audio');

    while (this.offset + 8 <= this.buffer.length) {
      const id = this.buffer.toString('latin1', this.offset, this.offset + 4);
      const size = this.buffer.readUInt32LE(this.offset + 4);
      if (id === 'data') {
        validateWavFormat(this.fmt);
        const dataLength = size === 0 || size === 0xFFFFFFFF ? null : size;
        this.format = { ...this.fmt, dataLength };
        this.mode = 'data';
        const rest = this.buffer.subarray(this.offset + 8);
        this.buffer = Buffer.alloc(0);
        return this.emitData(rest);
      }
      const padded = size + (size & 1);
      const nextOffset = this.offset + 8 + padded;
      check(this.offset + 8 + size <= this.maxHeaderBytes, 502, 'Voice service returned invalid WAV audio');
      if (nextOffset > this.buffer.length) return Buffer.alloc(0);
      if (id === 'fmt ') {
        check(size >= 16, 502, 'Voice service returned invalid WAV audio');
        let audioFormat = this.buffer.readUInt16LE(this.offset + 8);
        const channels = this.buffer.readUInt16LE(this.offset + 10);
        const sampleRate = this.buffer.readUInt32LE(this.offset + 12);
        const bitsPerSample = this.buffer.readUInt16LE(this.offset + 22);
        if (audioFormat === 0xFFFE && size >= 40) audioFormat = this.buffer.readUInt16LE(this.offset + 32);
        this.fmt = { audioFormat, channels, sampleRate, bitsPerSample };
      }
      this.offset = nextOffset;
    }

    return Buffer.alloc(0);
  }

  finish() {
    if (this.mode === 'detect' && this.buffer.length > 0) {
      this.mode = 'raw';
      this.format = { audioFormat: 1, channels: 1, sampleRate: this.fallbackSampleRate, bitsPerSample: 16, dataLength: null };
      const out = this.buffer;
      this.buffer = Buffer.alloc(0);
      return out;
    }
    check(this.mode === 'raw' || this.mode === 'data' || this.mode === 'done', 502, 'Voice service returned invalid WAV audio');
    return Buffer.alloc(0);
  }
}

export function pcmToInt16LE(pcm, { audioFormat = 1, bitsPerSample = 16 } = {}) {
  if (audioFormat === 1 && bitsPerSample === 16) return pcm;
  const bytesPerSample = bitsPerSample / 8;
  const count = Math.floor(pcm.length / bytesPerSample);
  const out = Buffer.allocUnsafe(count * 2);
  if (audioFormat === 1 && bitsPerSample === 8) {
    for (let i = 0; i < count; i++) out.writeInt16LE((pcm[i] - 128) << 8, i * 2);
    return out;
  }
  if (audioFormat === 1 && bitsPerSample === 24) {
    for (let i = 0; i < count; i++) {
      const off = i * 3;
      let sample = pcm[off] | (pcm[off + 1] << 8) | (pcm[off + 2] << 16);
      if (sample & 0x800000) sample |= ~0xFFFFFF;
      out.writeInt16LE(sample >> 8, i * 2);
    }
    return out;
  }
  if (audioFormat === 1 && bitsPerSample === 32) {
    for (let i = 0; i < count; i++) out.writeInt16LE(pcm.readInt32LE(i * 4) >> 16, i * 2);
    return out;
  }
  if (audioFormat === 3 && bitsPerSample === 32) {
    for (let i = 0; i < count; i++) {
      const clamped = Math.max(-1, Math.min(1, pcm.readFloatLE(i * 4)));
      out.writeInt16LE(Math.round(clamped < 0 ? clamped * 32768 : clamped * 32767), i * 2);
    }
    return out;
  }
  throw new HttpError(502, 'Voice service returned invalid WAV audio');
}

function readNormalizedSample(buffer, offset, audioFormat, bitsPerSample) {
  if (audioFormat === 1 && bitsPerSample === 16) return buffer.readInt16LE(offset) / 32768;
  if (audioFormat === 1 && bitsPerSample === 8) return (buffer[offset] - 128) / 128;
  if (audioFormat === 1 && bitsPerSample === 24) {
    let sample = buffer[offset] | (buffer[offset + 1] << 8) | (buffer[offset + 2] << 16);
    if (sample & 0x800000) sample |= ~0xFFFFFF;
    return sample / 8388608;
  }
  if (audioFormat === 1 && bitsPerSample === 32) return buffer.readInt32LE(offset) / 2147483648;
  if (audioFormat === 3 && bitsPerSample === 32) return Math.max(-1, Math.min(1, buffer.readFloatLE(offset)));
  throw new HttpError(502, 'Voice service returned invalid WAV audio');
}

function buildSincLut(fc, radius) {
  const lut = new Float64Array(LUT_SIZE + 1);
  lut[0] = 1;
  for (let i = 1; i <= LUT_SIZE; i++) {
    const u = i / LUT_SIZE;
    const x = 2 * fc * radius * u;
    const sinc = Math.sin(Math.PI * x) / (Math.PI * x);
    const hann = 0.5 * (1 + Math.cos(Math.PI * u));
    lut[i] = sinc * hann;
  }
  return lut;
}

/** Streaming Hann-windowed sinc resampler outputting 24 kHz mono 16-bit signed LE PCM. */
export class PcmResampler {
  constructor(format = {}, outputRate = SAMPLE_RATE) {
    const { audioFormat = 1, channels = 1, sampleRate = SAMPLE_RATE, bitsPerSample = 16 } = format;
    validateWavFormat({ audioFormat, channels, sampleRate, bitsPerSample });
    this.audioFormat = audioFormat;
    this.channels = channels;
    this.sampleRate = sampleRate;
    this.bitsPerSample = bitsPerSample;
    this.outputRate = outputRate;
    this.bytesPerSample = bitsPerSample / 8;
    this.frameBytes = channels * this.bytesPerSample;
    this.passthrough = audioFormat === 1 && channels === 1 && bitsPerSample === 16 && sampleRate === outputRate;
    this.remainder = Buffer.alloc(0);

    if (!this.passthrough) {
      this.ratio = sampleRate / outputRate;
      const scale = Math.max(1, this.ratio);
      const fc = 0.45 / scale;
      this.radius = Math.ceil(12 * scale);
      this.lut = buildSincLut(fc, this.radius);
      this.samples = new Float32Array(16_384);
      this.length = 0;
      this.headOffset = 0;
      this.totalInputFrames = 0;
      this.outIndex = 0;
    }
  }

  ensureCapacity(extra) {
    if (this.length + extra <= this.samples.length) return;
    let nextCap = this.samples.length * 2;
    while (nextCap < this.length + extra) nextCap *= 2;
    const next = new Float32Array(nextCap);
    next.set(this.samples.subarray(0, this.length));
    this.samples = next;
  }

  kernelWeight(distance) {
    const abs = Math.abs(distance);
    if (abs >= this.radius) return 0;
    const pos = (abs / this.radius) * LUT_SIZE;
    const idx = Math.floor(pos);
    const frac = pos - idx;
    const base = this.lut[idx];
    return idx >= LUT_SIZE ? base : base + (this.lut[idx + 1] - base) * frac;
  }

  synthesizeSample(pos) {
    const start = Math.max(0, Math.floor(pos - this.radius));
    const end = Math.min(this.length - 1, Math.ceil(pos + this.radius));
    let acc = 0;
    let weightSum = 0;
    for (let k = start; k <= end; k++) {
      const w = this.kernelWeight(pos - k);
      acc += this.samples[k] * w;
      weightSum += w;
    }
    const normalized = weightSum > 0 ? acc / weightSum : 0;
    const clamped = Math.max(-1, Math.min(1, normalized));
    return Math.round(clamped < 0 ? clamped * 32768 : clamped * 32767);
  }

  push(input) {
    const chunk = Buffer.isBuffer(input) ? input : Buffer.from(input);
    if (!chunk.length) return Buffer.alloc(0);
    const data = this.remainder.length ? Buffer.concat([this.remainder, chunk]) : chunk;
    const usable = data.length - (data.length % this.frameBytes);
    this.remainder = usable === data.length ? Buffer.alloc(0) : Buffer.from(data.subarray(usable));
    if (!usable) return Buffer.alloc(0);
    if (this.passthrough) return Buffer.from(data.subarray(0, usable));

    const frameCount = usable / this.frameBytes;
    this.ensureCapacity(frameCount);
    for (let f = 0; f < frameCount; f++) {
      let sum = 0;
      const frameOffset = f * this.frameBytes;
      for (let ch = 0; ch < this.channels; ch++) {
        sum += readNormalizedSample(data, frameOffset + ch * this.bytesPerSample, this.audioFormat, this.bitsPerSample);
      }
      this.samples[this.length++] = sum / this.channels;
    }
    this.totalInputFrames += frameCount;

    const out = [];
    while (true) {
      const pos = this.outIndex * this.ratio - this.headOffset;
      if (Math.ceil(pos + this.radius) >= this.length) break;
      out.push(this.synthesizeSample(pos));
      this.outIndex++;
    }

    const minKeep = Math.floor(this.outIndex * this.ratio - this.headOffset - this.radius);
    if (minKeep >= 4096) {
      this.samples.copyWithin(0, minKeep, this.length);
      this.length -= minKeep;
      this.headOffset += minKeep;
    }

    if (!out.length) return Buffer.alloc(0);
    const buffer = Buffer.allocUnsafe(out.length * 2);
    for (let i = 0; i < out.length; i++) buffer.writeInt16LE(out[i], i * 2);
    return buffer;
  }

  flush() {
    if (this.passthrough) {
      this.remainder = Buffer.alloc(0);
      return Buffer.alloc(0);
    }
    if (!this.length || !this.totalInputFrames) return Buffer.alloc(0);
    const targetOutFrames = Math.round(this.totalInputFrames * this.outputRate / this.sampleRate);
    const out = [];
    while (this.outIndex < targetOutFrames) {
      const pos = this.outIndex * this.ratio - this.headOffset;
      out.push(this.synthesizeSample(pos));
      this.outIndex++;
    }
    if (!out.length) return Buffer.alloc(0);
    const buffer = Buffer.allocUnsafe(out.length * 2);
    for (let i = 0; i < out.length; i++) buffer.writeInt16LE(out[i], i * 2);
    return buffer;
  }
}

export function decodeAudio(value) {
  check(typeof value === 'string' && value.length > 0 && value.length <= 256_000 &&
    /^[A-Za-z0-9+/]+={0,2}$/.test(value) && value.length % 4 === 0, 400, 'Invalid PCM audio');
  const pcm = Buffer.from(value, 'base64');
  check(pcm.length % 2 === 0, 400, 'Invalid PCM sample boundary');
  return pcm;
}

const VAD_DETECTION_GAIN = 2;
const VAD_MIN_RMS = 105;
const VAD_HOLD_MIN_RMS = 80;
const clampInt16 = value => Math.max(-32768, Math.min(32767, Math.round(value)));

export function pcmRms(pcm) {
  if (!Buffer.isBuffer(pcm) || pcm.length < 2) return 0;
  const usable = pcm.length - (pcm.length % 2);
  if (usable <= 0) return 0;
  let sumSq = 0;
  for (let i = 0; i < usable; i += 2) {
    const sample = pcm.readInt16LE(i);
    sumSq += sample * sample;
  }
  return Math.round(Math.sqrt(sumSq / (usable / 2)));
}

/**
 * Conservative peak-limited RMS normalization for ASR input: gently lifts very quiet
 * non-AGC captures (< RMS 600) by at most 3x, leaving normal/AGC speech unmodified.
 */
export function normalizeAsrPcm(pcm) {
  if (!Buffer.isBuffer(pcm) || pcm.length < 2) return pcm;
  const usable = pcm.length - (pcm.length % 2);
  if (usable <= 0) return pcm;
  let sumSq = 0;
  let peak = 0;
  const count = usable / 2;
  for (let i = 0; i < usable; i += 2) {
    const sample = pcm.readInt16LE(i);
    const abs = Math.abs(sample);
    if (abs > peak) peak = abs;
    sumSq += sample * sample;
  }
  const rms = Math.sqrt(sumSq / count);
  if (rms < 40 || rms >= 600 || peak <= 0 || peak >= 10000) return pcm;
  const gain = Math.min(3, 1400 / rms, 24000 / peak);
  if (gain <= 1.15) return pcm;
  const out = Buffer.allocUnsafe(pcm.length);
  for (let i = 0; i < usable; i += 2) {
    out.writeInt16LE(clampInt16(pcm.readInt16LE(i) * gain), i);
  }
  if (usable < pcm.length) pcm.copy(out, usable, usable);
  return out;
}

/** Normalize and downsample 24 kHz PCM to a 16 kHz mono WAV for ASR transcription. */
export function prepareAsrWav(pcm, inputSampleRate = SAMPLE_RATE) {
  const normalized = normalizeAsrPcm(pcm);
  const resampler = new PcmResampler(
    { audioFormat: 1, channels: 1, sampleRate: inputSampleRate, bitsPerSample: 16 },
    16_000,
  );
  const pcm16k = Buffer.concat([resampler.push(normalized), resampler.flush()]);
  return pcmWav(pcm16k, { sampleRate: 16_000, channels: 1, bitsPerSample: 16 });
}

/** WebRTC speech detection, 20 ms frames, onset confirmation and a short pre-roll. */
export class VoiceActivity {
  constructor({ onStart, onEnd, onDecision, silenceMs = DEFAULT_VAD_SILENCE_MS, maxMs = 30_000, onsetMs = 120, buffered = false } = {}) {
    Object.assign(this, { onStart, onEnd, onDecision, silenceMs, maxMs, onsetMs, buffered });
    this.onset = new VoiceOnset();
    this.detector = new WebRTCVoiceDetector(VADMode.LOW_BITRATE, 48_000);
    this.analysisFrame = new Int16Array(960);
    this.noise = 90; this.offsetMs = 0; this.remainder = Buffer.alloc(0); this.reset();
  }
  reset() {
    this.active = false;
    this.frames = [];
    this.pre = [];
    this.preVoiced = [];
    this.firstVoicedFrame = -1;
    this.lastVoicedFrame = -1;
    this.onset.reset();
    this.quiet = 0;
    this.duration = 0;
  }
  append(pcm) {
    const buffer = this.remainder.length ? Buffer.concat([this.remainder, pcm]) : pcm;
    let offset = 0;
    for (; offset + FRAME_BYTES <= buffer.length; offset += FRAME_BYTES)
      this.frame(Buffer.from(buffer.subarray(offset, offset + FRAME_BYTES)));
    this.remainder = Buffer.from(buffer.subarray(offset));
  }
  frame(data) {
    let sum = 0;
    // WebRTC accepts 48 kHz, not the clients' 24 kHz. Linear 2x interpolation
    // and detection gain are only used for detection; ASR receives unmodified PCM.
    for (let i = 0; i < data.length; i += 2) {
      const sample = data.readInt16LE(i), next = i + 2 < data.length ? data.readInt16LE(i + 2) : sample;
      const detectedSample = clampInt16(sample * VAD_DETECTION_GAIN);
      const detectedNext = clampInt16(next * VAD_DETECTION_GAIN);
      sum += detectedSample ** 2;
      this.analysisFrame[i] = detectedSample; this.analysisFrame[i + 1] = Math.round((detectedSample + detectedNext) / 2);
    }
    const rms = Math.sqrt(sum / (data.length / 2));
    const webrtcVoiced = this.detector.processFrame(this.analysisFrame) === VADEvent.VOICE;
    const startThreshold = Math.max(VAD_MIN_RMS, Math.min(1800, this.noise * 3.0));
    const holdThreshold = Math.max(VAD_HOLD_MIN_RMS, Math.min(1200, this.noise * 1.8));
    // Hysteresis while active keeps softer syllables and brief natural dips from ending the turn early.
    const voiced = this.active
      ? ((webrtcVoiced && rms > holdThreshold) || rms > startThreshold)
      : (webrtcVoiced && rms > startThreshold);
    this.offsetMs += 20;
    if (!this.active) {
      const decision = this.onset.push(voiced, this);
      this.pre.push(data);
      this.preVoiced.push(voiced);
      const preFrames = Math.max(50, Math.ceil((this.onsetMs + 100) / 20), Math.ceil(decision.retainMs / 20));
      if (this.pre.length > preFrames) {
        const drop = this.pre.length - preFrames;
        this.pre.splice(0, drop);
        this.preVoiced.splice(0, drop);
      }
      // Pauses inside a candidate are not a new ambient-noise baseline.
      if (!voiced && !this.onset.pending) this.noise = this.noise * 0.98 + rms * 0.02;
      if (decision.rejected && (decision.rejected.buffered || decision.rejected.voicedMs >= 80)) {
        this.onDecision?.({ state: 'rejected', ...decision.rejected, atMs: this.offsetMs });
      }
      if (!decision.confirmed) return;
      this.active = true; this.frames = this.pre; this.pre = [];
      const firstIdx = this.preVoiced.indexOf(true);
      const lastIdx = this.preVoiced.lastIndexOf(true);
      this.firstVoicedFrame = firstIdx >= 0 ? firstIdx : 0;
      this.lastVoicedFrame = lastIdx >= 0 ? lastIdx : Math.max(0, this.frames.length - 1);
      this.preVoiced = [];
      this.duration = this.frames.length * 20;
      this.onDecision?.({ state: 'confirmed', ...decision.evidence, atMs: this.offsetMs });
      this.onStart?.({ audioStartMs: Math.max(0, this.offsetMs - this.duration) });
      return;
    }
    this.frames.push(data);
    if (voiced) this.lastVoicedFrame = this.frames.length - 1;
    this.duration += 20; this.quiet = voiced ? 0 : this.quiet + 20;
    if (this.quiet >= this.silenceMs || this.duration >= this.maxMs) this.commit();
  }
  commit() {
    if (!this.active) return;
    const startFrame = this.firstVoicedFrame >= 0 ? Math.max(0, this.firstVoicedFrame - ASR_LEAD_PAD_FRAMES) : 0;
    const endFrame = this.lastVoicedFrame >= 0
      ? Math.min(this.frames.length, this.lastVoicedFrame + 1 + ASR_TRAIL_PAD_FRAMES)
      : this.frames.length;
    const selected = endFrame > startFrame ? this.frames.slice(startFrame, endFrame) : this.frames;
    const pcm = Buffer.concat(selected), audioEndMs = this.offsetMs;
    this.reset(); this.onEnd?.({ pcm, audioEndMs });
  }
  clear() { this.reset(); this.remainder = Buffer.alloc(0); }
  skip(pcm) { this.clear(); this.offsetMs += pcm.length / (SAMPLE_RATE * 2) * 1000; }
  close() { this.clear(); this.detector.destroy(); }
}
