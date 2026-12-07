import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { existsSync } from 'node:fs';
import { mkdtemp, readFile, rm } from 'node:fs/promises';
import { createServer } from 'node:http';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import test from 'node:test';
import { VoiceConfig, callVoicePreference } from '../server/voice-config.mjs';
import { Voice } from '../server/voice.mjs';
import { INITIAL_BUFFER_BYTES, MIN_CHUNK_BYTES, VoiceSynthesis } from '../server/voice-synthesis.mjs';
import { selectVoiceCandidate } from '../server/voice-selection.mjs';
import { parseSampleRateHeader, PcmResampler, pcmWav, WavStreamDecoder } from '../server/voice-audio.mjs';

const key = 'fixture-voice-credential';
const pcm = Buffer.from([0, 0, 1, 0, 2, 0, 3, 0]);
const dependencies = existsSync(new URL('../server/node_modules/ws/package.json', import.meta.url));

function sinePcm16({ freqHz = 1000, sampleRate = 48_000, durationSec = 0.05, channels = 1, amplitude = 0.5 } = {}) {
  const frames = Math.round(sampleRate * durationSec);
  const buf = Buffer.allocUnsafe(frames * channels * 2);
  for (let i = 0; i < frames; i++) {
    const val = Math.round(amplitude * 32767 * Math.sin(2 * Math.PI * freqHz * i / sampleRate));
    for (let ch = 0; ch < channels; ch++) buf.writeInt16LE(val, (i * channels + ch) * 2);
  }
  return buf;
}

function dftMagnitudeAt(pcm16, sampleRate, targetFreqHz) {
  const count = pcm16.length / 2;
  let re = 0, im = 0;
  for (let n = 0; n < count; n++) {
    const s = pcm16.readInt16LE(n * 2) / 32768;
    const angle = 2 * Math.PI * targetFreqHz * n / sampleRate;
    re += s * Math.cos(angle);
    im -= s * Math.sin(angle);
  }
  return Math.hypot(re, im) / count;
}

async function fixture(t) {
  const directory = await mkdtemp(join(tmpdir(), 'grokbot-voice-test-'));
  t.after(() => rm(directory, { recursive: true, force: true }));
  const config = await new VoiceConfig(directory).load();
  return { directory, config, synthesis: new VoiceSynthesis(config) };
}

async function upstream(t, handler) {
  const server = createServer(handler);
  await new Promise(resolve => server.listen(0, '127.0.0.1', resolve));
  t.after(() => new Promise(resolve => server.close(resolve)));
  return `http://127.0.0.1:${server.address().port}`;
}

test('OpenAI-compatible TTS saves privately, requests WAV first, and falls back to PCM on 422', async t => {
  const value = await fixture(t);
  const received = [];
  const origin = await upstream(t, async (request, response) => {
    const chunks = [];
    for await (const chunk of request) chunks.push(chunk);
    const body = JSON.parse(Buffer.concat(chunks).toString('utf8'));
    received.push({ path: request.url, authorization: request.headers.authorization, body });
    if (body.response_format === 'wav') {
      response.writeHead(422, { 'content-type': 'application/json' });
      response.end('{"error":"wav unsupported"}');
      return;
    }
    response.writeHead(200, { 'content-type': 'audio/pcm' });
    response.write(pcm.subarray(0, 3));
    response.end(pcm.subarray(3));
  });

  const saved = await value.config.save({ enabled: true, tts: {
    provider: 'openai', endpoint: `${origin}/v1/audio/speech`, apiKey: key,
    model: 'gpt-4o-mini-tts', voice: 'alloy', speed: 1.25,
  } });
  assert.equal(saved.tts.hasApiKey, true);
  assert.equal(JSON.stringify(saved).includes(key), false);

  assert.deepEqual(Buffer.concat(await Array.fromAsync(value.synthesis.stream('Hello'))), pcm);
  assert.deepEqual(received, [
    {
      path: '/v1/audio/speech', authorization: `Bearer ${key}`,
      body: { input: 'Hello', model: 'gpt-4o-mini-tts', voice: 'alloy', response_format: 'wav', speed: 1.25 },
    },
    {
      path: '/v1/audio/speech', authorization: `Bearer ${key}`,
      body: { input: 'Hello', model: 'gpt-4o-mini-tts', voice: 'alloy', response_format: 'pcm', speed: 1.25 },
    },
  ]);
  const persisted = await readFile(join(value.directory, 'voice.json'), 'utf8');
  assert.match(persisted, new RegExp(key));
  assert.equal(createHash('sha256').update(persisted).digest('hex').length, 64);
  await value.synthesis.close();
});

test('Fish TTS uses its own payload and cannot reuse a credential at another origin', async t => {
  const value = await fixture(t);
  const received = [];
  const origin = await upstream(t, async (request, response) => {
    const chunks = [];
    for await (const chunk of request) chunks.push(chunk);
    received.push({ authorization: request.headers.authorization, model: request.headers.model,
      body: JSON.parse(Buffer.concat(chunks).toString('utf8')) });
    response.writeHead(200, { 'content-type': 'audio/wav' });
    response.end(pcmWav(pcm, { sampleRate: 44_100 }));
  });
  await value.config.save({ enabled: true, tts: {
    provider: 'fish', endpoint: `${origin}/v1/tts`, apiKey: key, referenceId: 'voice_test',
    model: 'fish-model', speed: 0.75, latency: 'low',
  } });
  const wavResult = await value.synthesis.synthesizeWav('你好');
  assert.equal(wavResult.sampleRate, 44_100);
  assert.equal(wavResult.wav.readUInt32LE(24), 44_100);
  await Array.fromAsync(value.synthesis.stream('你好'));
  assert.deepEqual(received, [
    {
      authorization: `Bearer ${key}`, model: 'fish-model',
      body: { text: '你好', format: 'wav', latency: 'low',
        prosody: { speed: 0.75 }, reference_id: 'voice_test' },
    },
    {
      authorization: `Bearer ${key}`, model: 'fish-model',
      body: { text: '你好', format: 'wav', sample_rate: 24000, latency: 'low',
        prosody: { speed: 0.75 }, reference_id: 'voice_test' },
    },
  ]);
  await assert.rejects(value.config.save({ enabled: true, tts: {
    provider: 'fish', endpoint: 'https://elsewhere.invalid/v1/tts', apiKeySource: 'speech', referenceId: 'voice_test',
  } }), error => error.status === 400 && error.message === 'A Fish speech key with the same service origin is required');
  await value.synthesis.close();
});

test('voice configuration rejects missing required fields and hides API keys', async t => {
  const value = await fixture(t);
  await assert.rejects(value.config.save({ enabled: true, tts: {
    provider: 'openai', endpoint: 'https://voice.example.invalid/v1/audio/speech', model: '', voice: '',
  } }), error => error.status === 400 && error.message === 'Voice model is required');
  const saved = await value.config.save({ enabled: false, tts: {
    provider: 'openai', endpoint: 'https://voice.example.invalid/v1/audio/speech', apiKey: key,
    model: 'demo-tts', voice: 'alloy',
  } });
  assert.equal(saved.tts.hasApiKey, true);
  assert.equal(Object.hasOwn(saved.tts, 'apiKey'), false);
  await value.synthesis.close();
});

test('automatic selection chooses the strongest matching candidate and otherwise preserves the default', async t => {
  const value = await fixture(t);
  await value.config.save({ enabled: true, tts: {
    provider: 'openai', endpoint: 'https://voice.example.invalid/v1/audio/speech', apiKey: key,
    model: 'demo-tts', voice: 'alloy',
  }, selection: { enabled: true, candidates: [
    { id: 'analyst', name: 'Analyst', provider: 'openai', voice: 'sage', keywords: ['research', 'analysis'], languages: ['en'] },
    { id: 'host', name: 'Host', provider: 'openai', voice: 'echo', keywords: ['主持人'], languages: ['zh'] },
    { id: 'fish-only', name: 'Fish', provider: 'fish', referenceId: 'fish-ref', keywords: ['research'], languages: ['en'] },
  ] } });

  const selected = value.config.resolveSynthesisConfig({ name: 'Research Bot', description: 'Deep analysis and research.' });
  assert.equal(selected.voice, 'sage');
  assert.equal(Object.hasOwn(selected, 'selectedVoice'), false);
  assert.equal(value.config.resolveSynthesisConfig({ name: 'General Bot' }).voice, 'alloy');
  // Internal Host fields such as purpose ("plugin-auth", "disk-saver") must not match or skew language detection.
  assert.equal(
    selectVoiceCandidate(
      { enabled: true, candidates: [{ id: 'plug', provider: 'openai', voice: 'sage', keywords: ['plugin', 'auth'], languages: ['en'] }] },
      'openai',
      { name: '日常助手', purpose: 'plugin-auth', role: 'plugin' },
    ),
    null,
  );
  assert.equal(selectVoiceCandidate({ enabled: false, candidates: [{ provider: 'openai', voice: 'sage', keywords: ['research'] }] }, 'openai', { name: 'Research' }), null);
  assert.equal(selectVoiceCandidate({ enabled: true, candidates: [
    { id: 'zulu', provider: 'openai', keywords: ['research'], languages: [] },
    { id: 'alpha', provider: 'openai', keywords: ['research'], languages: [] },
  ] }, 'openai', { name: 'Research' }).candidate.id, 'alpha');
  assert.equal(selectVoiceCandidate({ enabled: true, candidates: [
    { id: 'localized', provider: 'openai', keywords: ['research'], languages: ['en_US'] },
  ] }, 'openai', { name: 'Research' }).language, 'en');
  await value.synthesis.close();
});

test('a Bot-specific voice stays selected after the default voice changes', async t => {
  const value = await fixture(t);
  const received = [];
  const origin = await upstream(t, async (request, response) => {
    const chunks = [];
    for await (const chunk of request) chunks.push(chunk);
    received.push(JSON.parse(Buffer.concat(chunks).toString('utf8')).voice);
    response.writeHead(200, { 'content-type': 'audio/pcm' }); response.end(pcm);
  });
  await value.config.save({ enabled: true, tts: {
    provider: 'openai', endpoint: `${origin}/v1/audio/speech`, apiKey: key, model: 'demo-tts', voice: 'alloy',
  }, selection: { enabled: true, candidates: [
    { id: 'analyst', name: 'Analyst', provider: 'openai', voice: 'sage', keywords: ['research'], languages: ['en'] },
  ] } });
  await value.config.save({ enabled: true, tts: { voice: 'nova' } });
  await Array.fromAsync(value.synthesis.stream('First', { agent: { name: 'Research Bot' } }));
  await Array.fromAsync(value.synthesis.stream('Second'));
  assert.deepEqual(received, ['sage', 'nova']);
  await value.synthesis.close();
});

test('a caller-chosen call voice and speed override automatic selection, and unknown voices fall back', async t => {
  const value = await fixture(t);
  const received = [];
  const origin = await upstream(t, async (request, response) => {
    const chunks = [];
    for await (const chunk of request) chunks.push(chunk);
    const body = JSON.parse(Buffer.concat(chunks).toString('utf8'));
    received.push([body.voice, body.speed]);
    response.writeHead(200, { 'content-type': 'audio/pcm' }); response.end(pcm);
  });
  await value.config.save({ enabled: true, tts: {
    provider: 'openai', endpoint: `${origin}/v1/audio/speech`, apiKey: key, model: 'demo-tts', voice: 'alloy', speed: 1.1,
  }, selection: { enabled: true, candidates: [
    { id: 'analyst', name: 'Analyst', provider: 'openai', voice: 'sage', keywords: ['research'], languages: ['en'] },
    { id: 'warm', name: '温柔女声', provider: 'openai', voice: 'nova', keywords: ['陪伴'], languages: ['zh'] },
    { id: 'fish-only', name: 'Fish', provider: 'fish', referenceId: 'fish-ref', keywords: ['research'] },
  ] } });

  // Options list only voices the current provider can speak; provider voice IDs stay private.
  const options = value.config.callOptions();
  assert.deepEqual(options, { enabled: true, automatic: true, speed: { min: 0.5, max: 2, default: 1.1 }, voices: [
    { id: 'analyst', name: 'Analyst', languages: ['en'] }, { id: 'warm', name: '温柔女声', languages: ['zh'] },
  ] });
  assert.equal(JSON.stringify(options).includes('sage'), false);

  const agent = { name: 'Research Bot' };
  await Array.fromAsync(value.synthesis.stream('Auto', { agent }));
  await Array.fromAsync(value.synthesis.stream('Chosen', { agent, preference: { id: 'warm', speed: 0.8 } }));
  await Array.fromAsync(value.synthesis.stream('Speed only', { agent, preference: { id: '', speed: 1.5 } }));
  await Array.fromAsync(value.synthesis.stream('Other provider', { agent, preference: { id: 'fish-only', speed: null } }));
  await Array.fromAsync(value.synthesis.stream('Removed', { agent: { name: 'General' }, preference: { id: 'gone', speed: null } }));
  assert.deepEqual(received, [['sage', 1.1], ['nova', 0.8], ['sage', 1.5], ['sage', 1.1], ['alloy', 1.1]]);

  assert.equal(callVoicePreference(undefined), null);
  assert.deepEqual(callVoicePreference({ id: 'warm', speed: 1.234 }), { id: 'warm', speed: 1.23 });
  assert.deepEqual(callVoicePreference({}), { id: '', speed: null });
  for (const bad of [[], 'warm', { id: 'a b' }, { id: 7 }, { speed: 3 }, { speed: 0.1 }, { speed: '1' }, { speed: Infinity }])
    assert.throws(() => callVoicePreference(bad), { status: 400 });
  await value.synthesis.close();
});

test('a call ticket carries the voice preference and an active call takes a new one live', async t => {
  const value = await fixture(t);
  await value.config.save({ enabled: true, tts: {
    provider: 'openai', endpoint: 'https://voice.example.invalid/v1/audio/speech', apiKey: key, model: 'demo-tts', voice: 'alloy',
  }, selection: { enabled: false, candidates: [
    { id: 'warm', name: 'Warm', provider: 'openai', voice: 'nova', keywords: ['warm'] },
  ] } });
  assert.deepEqual(value.config.callOptions().automatic, false);
  const voice = new Voice({ config: value.config, speech: { publicConfig: () => ({ enabled: true }) }, synthesis: value.synthesis,
    hostCall: async () => ({}), auth: { device: () => null }, connections: { track() {} } });
  t.after(() => voice.close());
  voice.issue('device-1', { id: 'bot-1' }, 'http://127.0.0.1', 'native-aec-v1', { id: 'warm', speed: 1.2 });
  const [ticket] = voice.tickets.values();
  assert.deepEqual(ticket.voicePreference, { id: 'warm', speed: 1.2 });
  assert.equal(value.config.resolveSynthesisConfig({ id: 'bot-1' }, ticket.voicePreference).voice, 'nova');

  assert.deepEqual(voice.updatePreference('device-1', 'bot-1', { id: '', speed: null }), { applied: false });
  const session = { agentId: 'bot-1', closed: false, voicePreference: null };
  voice.sessions.set('device-1', session);
  assert.deepEqual(voice.updatePreference('device-1', 'bot-2', { id: 'warm', speed: null }), { applied: false });
  assert.deepEqual(voice.updatePreference('device-1', 'bot-1', { id: 'warm', speed: 0.9 }), { applied: true });
  assert.deepEqual(session.voicePreference, { id: 'warm', speed: 0.9 });
  voice.sessions.clear();
  await value.synthesis.close();
});

test('WavStreamDecoder handles extra chunks, streaming 0xFFFFFFFF length, float32 WAV, and raw PCM sample-rate headers', () => {
  const wav48 = pcmWav(pcm, { sampleRate: 48_000, channels: 1, bitsPerSample: 16 });
  const listBody = Buffer.from('info');
  const listChunk = Buffer.concat([Buffer.from('LIST'), Buffer.from([listBody.length, 0, 0, 0]), listBody]);
  const dataOffset = wav48.indexOf('data');
  const withExtra = Buffer.concat([wav48.subarray(0, dataOffset), listChunk, wav48.subarray(dataOffset)]);
  withExtra.writeUInt32LE(withExtra.length - 8, 4);

  const d1 = new WavStreamDecoder();
  const out1 = Buffer.concat([d1.push(withExtra.subarray(0, 15)), d1.push(withExtra.subarray(15)), d1.finish()]);
  assert.equal(d1.format.sampleRate, 48_000);
  assert.deepEqual(out1, pcm);

  const floatSamples = Buffer.alloc(8);
  floatSamples.writeFloatLE(0.5, 0);
  floatSamples.writeFloatLE(-0.5, 4);
  const floatWav = Buffer.alloc(44);
  floatWav.write('RIFF'); floatWav.writeUInt32LE(0xFFFFFFFF, 4); floatWav.write('WAVEfmt ', 8);
  floatWav.writeUInt32LE(16, 16); floatWav.writeUInt16LE(3, 20); floatWav.writeUInt16LE(1, 22);
  floatWav.writeUInt32LE(48_000, 24); floatWav.writeUInt32LE(48_000 * 4, 28);
  floatWav.writeUInt16LE(4, 32); floatWav.writeUInt16LE(32, 34);
  floatWav.write('data', 36); floatWav.writeUInt32LE(0xFFFFFFFF, 40);
  const streamed = Buffer.concat([floatWav, floatSamples]);
  const d2 = new WavStreamDecoder();
  const out2 = Buffer.concat([d2.push(streamed), d2.finish()]);
  assert.equal(d2.format.audioFormat, 3);
  assert.equal(d2.format.bitsPerSample, 32);
  assert.deepEqual(out2, floatSamples);

  assert.equal(parseSampleRateHeader({ 'content-type': 'audio/pcm; rate=48000' }), 48_000);
  assert.equal(parseSampleRateHeader({ 'x-sample-rate': '44100' }), 44_100);
  assert.equal(parseSampleRateHeader({ 'content-type': 'audio/pcm; rate=999999' }), null);
  const d3 = new WavStreamDecoder({ fallbackSampleRate: 48_000 });
  const out3 = Buffer.concat([d3.push(pcm.subarray(0, 4)), d3.push(pcm.subarray(4)), d3.finish()]);
  assert.equal(d3.format.sampleRate, 48_000);
  assert.deepEqual(out3, pcm);
});

test('PcmResampler downsamples 48 kHz and 44.1 kHz to 24 kHz mono while preserving tone frequency', () => {
  const tone48 = sinePcm16({ freqHz: 1000, sampleRate: 48_000, durationSec: 0.1, channels: 2, amplitude: 0.5 });
  const r48 = new PcmResampler({ audioFormat: 1, channels: 2, sampleRate: 48_000, bitsPerSample: 16 }, 24_000);
  const out48 = Buffer.concat([r48.push(tone48.subarray(0, 1001)), r48.push(tone48.subarray(1001)), r48.flush()]);
  assert.equal(out48.length, 4800);
  const mag1k = dftMagnitudeAt(out48, 24_000, 1000);
  const mag500 = dftMagnitudeAt(out48, 24_000, 500);
  const mag2k = dftMagnitudeAt(out48, 24_000, 2000);
  assert.ok(mag1k > 0.2 && mag1k > mag500 * 10 && mag1k > mag2k * 10, `expected 1 kHz peak (got 1k=${mag1k}, 500=${mag500}, 2k=${mag2k})`);

  const tone44 = sinePcm16({ freqHz: 1000, sampleRate: 44_100, durationSec: 0.1, channels: 1, amplitude: 0.5 });
  const r44 = new PcmResampler({ audioFormat: 1, channels: 1, sampleRate: 44_100, bitsPerSample: 16 }, 24_000);
  const out44 = Buffer.concat([r44.push(tone44), r44.flush()]);
  assert.ok(Math.abs(out44.length / 2 - 2400) <= 2);
  assert.ok(dftMagnitudeAt(out44, 24_000, 1000) > 0.2);

  const rTiny = new PcmResampler({ audioFormat: 1, channels: 1, sampleRate: 48_000, bitsPerSample: 16 }, 24_000);
  const outTiny = Buffer.concat([rTiny.push(pcm), rTiny.flush()]);
  assert.equal(outTiny.length, 4);
});

test('VoiceSynthesis preserves 48 kHz WAV for preview and resamples to 24 kHz PCM for realtime stream', async t => {
  const value = await fixture(t);
  const tone48 = sinePcm16({ freqHz: 1000, sampleRate: 48_000, durationSec: 0.05 });
  const wav48 = pcmWav(tone48, { sampleRate: 48_000 });
  const origin = await upstream(t, async (_request, response) => {
    response.writeHead(200, { 'content-type': 'audio/wav' });
    response.end(wav48);
  });
  await value.config.save({ enabled: true, tts: {
    provider: 'openai', endpoint: `${origin}/v1/audio/speech`, apiKey: key, model: 'demo-tts', voice: 'alloy',
  } });

  const preview = await value.synthesis.synthesizeWav('Hi');
  assert.equal(preview.sampleRate, 48_000);
  assert.equal(preview.wav.readUInt32LE(24), 48_000);
  assert.equal(preview.wav.readUInt32LE(4), preview.wav.length - 8);
  assert.equal(preview.wav.readUInt32LE(40), tone48.length);

  const streamed = Buffer.concat(await Array.fromAsync(value.synthesis.stream('Hi')));
  assert.equal(streamed.length, 24_000 * 0.05 * 2);
  assert.ok(dftMagnitudeAt(streamed, 24_000, 1000) > 0.2);
  await value.synthesis.close();
});

test('resolvePreviewConfig safely overrides voice/speed and rejects provider mismatch', async t => {
  const value = await fixture(t);
  await value.config.save({ enabled: true, tts: {
    provider: 'openai', endpoint: 'https://voice.example.invalid/v1/audio/speech', apiKey: key,
    model: 'demo-tts', voice: 'alloy', speed: 1,
  } });
  const next = value.config.resolvePreviewConfig({ provider: 'openai', voice: 'nova', speed: 1.5, endpoint: 'https://evil.invalid' });
  assert.equal(next.voice, 'nova');
  assert.equal(next.speed, 1.5);
  assert.equal(next.endpoint, 'https://voice.example.invalid/v1/audio/speech');
  assert.equal(next.apiKey, key);
  assert.throws(() => value.config.resolvePreviewConfig({ provider: 'fish', referenceId: 'abc' }),
    error => error.status === 400 && error.message === 'Voice candidate does not match its provider');
  await value.synthesis.close();
});

test('self-host server: POST /admin/api/voice/test preserves 48 kHz WAV and supports candidate voice overrides', { skip: !dependencies && 'run npm ci --prefix host/server' }, async t => {
  const { createSelfHostServer } = await import('../server/index.mjs');
  const dir = await mkdtemp(join(tmpdir(), 'rokbot-voice-http-'));
  const core = createServer((_req, res) => { res.writeHead(200, { 'content-type': 'application/json' }); res.end('null'); });
  await new Promise(resolve => core.listen(0, '127.0.0.1', resolve));
  const coreUrl = `http://127.0.0.1:${core.address().port}`;
  const ttsCalls = [];
  const wav48 = pcmWav(sinePcm16({ freqHz: 1000, sampleRate: 48_000, durationSec: 0.05 }), { sampleRate: 48_000 });
  const ttsOrigin = await upstream(t, async (request, response) => {
    const chunks = [];
    for await (const chunk of request) chunks.push(chunk);
    ttsCalls.push(JSON.parse(Buffer.concat(chunks).toString('utf8')));
    response.writeHead(200, { 'content-type': 'audio/wav' });
    response.end(wav48);
  });
  const host = await createSelfHostServer({ dataDir: dir, hostUrl: coreUrl, vncUrl: coreUrl, forkVncUrl: coreUrl, internalToken: 'e'.repeat(40) });
  await host.start(0, '127.0.0.1');
  t.after(async () => {
    await host.close();
    await new Promise(resolve => core.close(resolve));
    await rm(dir, { recursive: true, force: true });
  });
  const origin = `http://127.0.0.1:${host.server.address().port}`;
  await host.auth.setup(host.auth.setupKey, 'AdminPass123');
  const login = await fetch(`${origin}/admin/api/login`, {
    method: 'POST', headers: { 'content-type': 'application/json', 'x-rokbot-csrf': '1' },
    body: JSON.stringify({ password: 'AdminPass123' }),
  });
  assert.equal(login.status, 200);
  const cookie = login.headers.getSetCookie().map(c => c.split(';')[0]).join('; ');
  const headers = { 'content-type': 'application/json', 'x-rokbot-csrf': '1', cookie };

  const put = await fetch(`${origin}/admin/api/voice`, {
    method: 'PUT', headers,
    body: JSON.stringify({ enabled: true, tts: {
      provider: 'openai', endpoint: `${ttsOrigin}/v1/audio/speech`, apiKey: key, model: 'demo-tts', voice: 'alloy', speed: 1,
    } }),
  });
  assert.equal(put.status, 200);

  const r1 = await fetch(`${origin}/admin/api/voice/test`, { method: 'POST', headers, body: JSON.stringify({ text: '试听默认' }) });
  assert.equal(r1.status, 200);
  assert.equal(r1.headers.get('content-type'), 'audio/wav');
  assert.equal(r1.headers.get('x-audio-sample-rate'), '48000');
  const b1 = Buffer.from(await r1.arrayBuffer());
  assert.equal(b1.readUInt32LE(24), 48_000);

  const r2 = await fetch(`${origin}/admin/api/voice/test`, {
    method: 'POST', headers,
    body: JSON.stringify({ text: '试听候选', provider: 'openai', voice: 'nova', speed: 1.25 }),
  });
  assert.equal(r2.status, 200);
  await r2.arrayBuffer();
  assert.equal(ttsCalls[0].voice, 'alloy');
  assert.equal(ttsCalls[1].voice, 'nova');
  assert.equal(ttsCalls[1].speed, 1.25);

  const badProvider = await fetch(`${origin}/admin/api/voice/test`, {
    method: 'POST', headers,
    body: JSON.stringify({ text: '试听', provider: 'fish', referenceId: 'ref-1' }),
  });
  assert.equal(badProvider.status, 400);
  const emptyText = await fetch(`${origin}/admin/api/voice/test`, {
    method: 'POST', headers,
    body: JSON.stringify({ text: '   ' }),
  });
  assert.equal(emptyText.status, 400);
});

test('VoiceSynthesis caches wav-to-pcm fallback per provider/endpoint/model', async t => {
  const value = await fixture(t);
  const formatsSeen = [];
  const pcm44 = sinePcm16({ freqHz: 1000, sampleRate: 44_100, durationSec: 0.05 });
  const origin = await upstream(t, async (request, response) => {
    const chunks = [];
    for await (const chunk of request) chunks.push(chunk);
    const body = JSON.parse(Buffer.concat(chunks).toString('utf8'));
    formatsSeen.push(body.response_format);
    if (body.response_format === 'wav') {
      response.writeHead(400, { 'content-type': 'application/json' });
      response.end(JSON.stringify({ error: { message: 'wav unsupported' } }));
      return;
    }
    response.writeHead(200, { 'content-type': 'audio/pcm;rate=44100;channels=1' });
    response.end(pcm44);
  });
  await value.config.save({ enabled: true, tts: {
    provider: 'openai', endpoint: `${origin}/v1/audio/speech`, apiKey: key, model: 'fish-audio/s3-pro:free', voice: 'v1',
  } });

  await Array.fromAsync(value.synthesis.stream('第一句测试音频长度。'));
  await Array.fromAsync(value.synthesis.stream('第二句测试直接走PCM。'));
  assert.deepEqual(formatsSeen, ['wav', 'pcm', 'pcm']);
  await value.synthesis.close();
});

test('VoiceSynthesis.stream coalesces tiny upstream PCM fragments into 960ms initial jitter-buffered chunks and flushes short streams', async t => {
  assert.equal(INITIAL_BUFFER_BYTES, 46_080);
  assert.equal(MIN_CHUNK_BYTES, 11_520);
  const value = await fixture(t);
  // 1.5s @ 44.1 kHz (total 132300 bytes -> ~72000 bytes @ 24 kHz)
  const full44 = sinePcm16({ freqHz: 440, sampleRate: 44_100, durationSec: 1.5 });
  const splitPoint = Math.floor(full44.length * 0.4) & ~1; // ~0.6s (< 960ms)
  let releaseRest;
  let shortStream = false;
  const origin = await upstream(t, async (_request, response) => {
    if (shortStream) {
      const short44 = sinePcm16({ freqHz: 440, sampleRate: 44_100, durationSec: 0.4 });
      response.writeHead(200, { 'content-type': 'audio/pcm;rate=44100;channels=1' });
      response.end(short44);
      return;
    }
    response.writeHead(200, { 'content-type': 'audio/pcm;rate=44100;channels=1' });
    const step = 1368;
    for (let off = 0; off < splitPoint; off += step) {
      response.write(full44.subarray(off, Math.min(splitPoint, off + step)));
    }
    await new Promise((resolve) => { releaseRest = resolve; });
    for (let off = splitPoint; off < full44.length; off += step) {
      response.write(full44.subarray(off, Math.min(full44.length, off + step)));
      await new Promise((resolve) => setTimeout(resolve, 1));
    }
    response.end();
  });
  await value.config.save({ enabled: true, tts: {
    provider: 'openai', endpoint: `${origin}/v1/audio/speech`, apiKey: key, model: 'fish-audio/s3-pro:free', voice: 'v1',
  } });

  const chunks = [];
  const consumer = (async () => {
    for await (const chunk of value.synthesis.stream('一段用于测试九百六十毫秒首包抗抖动缓冲的示例文本。')) {
      chunks.push(chunk);
    }
  })();
  while (!releaseRest) await new Promise((resolve) => setTimeout(resolve, 5));
  await new Promise((resolve) => setTimeout(resolve, 25));
  // Upstream sent ~0.6s (< 960ms): consumer must wait before first chunk emits.
  assert.equal(chunks.length, 0);

  releaseRest();
  await consumer;
  const totalOut = Buffer.concat(chunks).length;
  assert.ok(chunks.length < 10, `expected coalesced chunks < 10, got ${chunks.length}`);
  assert.ok(chunks.every((c) => c.length <= 24_000), 'expected all chunks <= 24000 bytes');
  assert.ok(Math.abs(totalOut - 24_000 * 2 * 1.5) <= 6, `expected ~72000 bytes, got ${totalOut}`);

  // Short audio (< 960 ms) still flushes cleanly at stream end.
  shortStream = true;
  const shortChunks = await Array.fromAsync(value.synthesis.stream('短句。'));
  const shortTotal = Buffer.concat(shortChunks).length;
  assert.ok(shortChunks.length >= 1);
  assert.ok(Math.abs(shortTotal - 24_000 * 2 * 0.4) <= 6, `expected ~19200 bytes, got ${shortTotal}`);
  await value.synthesis.close();
});

test('VoiceSynthesis.stream retries transient HTTP 429 before failing', async t => {
  const value = await fixture(t);
  let attempts = 0;
  const origin = await upstream(t, (_request, response) => {
    attempts += 1;
    if (attempts === 1) {
      response.writeHead(429, { 'retry-after': '0.01' }).end('rate limited');
      return;
    }
    response.writeHead(200, { 'content-type': 'audio/pcm;rate=24000;channels=1' });
    response.end(pcm);
  });
  await value.config.save({ enabled: true, tts: {
    provider: 'openai', endpoint: `${origin}/v1/audio/speech`, apiKey: key, model: 'fish-audio/s3-pro:free', voice: 'v1',
  } });

  const retrying = new VoiceSynthesis(value.config, { retryDelaysMs: [10, 20] });
  const chunks = await Array.fromAsync(retrying.stream('重试限流测试。'));
  assert.equal(attempts, 2);
  assert.deepEqual(Buffer.concat(chunks), pcm);
  await retrying.close();
  await value.synthesis.close();
});
