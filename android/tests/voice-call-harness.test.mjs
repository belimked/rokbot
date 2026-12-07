import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import test from 'node:test';
import { fileURLToPath } from 'node:url';
import { HbcVm } from './hbc-vm.mjs';
import {
  BACKEND_LOCAL_BYPASS_RPCS,
  BACKEND_LOCAL_BYPASS_SLASHED_RPCS,
  OPTIONAL_BACKEND_LOCAL_BYPASS_RPCS,
  allowLocalVoiceRealtimeEndpoint,
  buildAndroidHbcRecipes,
  buildBackendCallBody,
  findRealtimeEndpointCheckSites,
} from '../patchers/build-hbc-recipe.mjs';

const HERE = path.dirname(fileURLToPath(import.meta.url));
const COMPANION_DIR = path.resolve(HERE, '../companion/src/main/java/dev/rokbot/nativeapp');

function buildSyntheticHbcWithVoiceRpcs() {
  const strings = [
    '',
    'post',
    'apply',
    '/',
    ...BACKEND_LOCAL_BYPASS_RPCS,
    ...BACKEND_LOCAL_BYPASS_SLASHED_RPCS,
    ...OPTIONAL_BACKEND_LOCAL_BYPASS_RPCS,
  ];
  const stringFirstId = new Map(strings.map((s, idx) => [s, idx]));
  const callBody = buildBackendCallBody({ stringFirstId }, 0);

  const align4 = n => (n + 3) & ~3;
  const fhOff = 128;
  const stOff = align4(fhOff + 12);
  const ssOff = align4(stOff + 4 * strings.length);
  const strChunks = strings.map(s => Buffer.from(s, 'latin1'));
  const strOffsets = [];
  let ssSize = 0;
  for (const chunk of strChunks) {
    strOffsets.push(ssSize);
    ssSize += chunk.length;
  }
  const bcOff = align4(ssOff + ssSize);
  const totalLen = bcOff + callBody.length + 20;
  const buf = Buffer.alloc(totalLen);

  buf.writeBigUInt64LE(0x1f1903c103bc1fc6n, 0);
  buf.writeUInt32LE(98, 8);
  buf.writeUInt32LE(totalLen, 32);
  buf.writeUInt32LE(1, 40);
  buf.writeUInt32LE(strings.length, 52);
  buf.writeUInt32LE(ssSize, 60);

  const w0 = (bcOff & 0x01ffffff) | ((4 & 0x1f) << 25);
  const w1 = (callBody.length & 0x3fff);
  buf.writeUInt32LE(w0 >>> 0, fhOff);
  buf.writeUInt32LE(w1 >>> 0, fhOff + 4);
  buf[fhOff + 8] = 16;
  buf[fhOff + 9] = 2;
  buf[fhOff + 10] = 2;
  buf[fhOff + 11] = 5;

  for (let i = 0; i < strings.length; i++) {
    const word = ((strOffsets[i] & 0x7fffff) << 1) | ((strChunks[i].length & 0xff) << 24);
    buf.writeUInt32LE(word >>> 0, stOff + 4 * i);
    strChunks[i].copy(buf, ssOff + strOffsets[i]);
  }
  callBody.copy(buf, bcOff);
  return buf;
}

test('buildBackendCallBody routes VoiceCallHarness and optional voice RPCs to this.post', async () => {
  const buf = buildSyntheticHbcWithVoiceRpcs();
  const vm = new HbcVm(buf);
  const posted = [];
  const client = {
    async post(rpcPath, reqBody) {
      posted.push({ rpcPath, reqBody });
      return { ok: true, rpcPath };
    },
  };

  for (const rpc of [
    ...OPTIONAL_BACKEND_LOCAL_BYPASS_RPCS,
    'aiserver.v1.GrokBotService/VoiceCallHarnessSession',
    'aiserver.v1.GrokBotService/VoiceCallHarnessTool',
  ]) {
    const res = await vm.run(0, null, client, [rpc, { agentId: 'bot-1' }, { timeoutMs: 5000 }]);
    assert.deepEqual(res, { ok: true, rpcPath: rpc });
  }

  assert.equal(posted.length, OPTIONAL_BACKEND_LOCAL_BYPASS_RPCS.length + 2);
  assert.equal(posted.at(-2).rpcPath, 'aiserver.v1.GrokBotService/VoiceCallHarnessSession');
  assert.equal(posted.at(-1).rpcPath, 'aiserver.v1.GrokBotService/VoiceCallHarnessTool');
});

test('all Android OkHttp interceptors wire localVoiceHarnessResponseJson, localVoiceStubResponse, attachVoicePreference, and VoiceCallOverlay', () => {
  for (const name of [
    'R8OkHttpInterceptor127.java',
    'R8OkHttpInterceptor126.java',
    'R8OkHttpInterceptor.java',
    'NetworkInterceptor.java',
  ]) {
    const src = fs.readFileSync(path.join(COMPANION_DIR, name), 'utf8');
    assert.ok(src.includes('GatewayEndpointRouter.localVoiceHarnessResponseJson(path)'), `${name} missing localVoiceHarnessResponseJson`);
    assert.ok(src.includes('GatewayEndpointRouter.localVoiceStubResponse(path)'), `${name} missing localVoiceStubResponse`);
    assert.ok(src.includes('GatewayEndpointRouter.attachVoicePreference(mContext, normalized)'), `${name} missing attachVoicePreference`);
    assert.ok(src.includes('VoiceCallOverlay.onVoiceCallMinted(mContext'), `${name} missing VoiceCallOverlay hook`);
  }

  const routerSrc = fs.readFileSync(path.join(COMPANION_DIR, 'GatewayEndpointRouter.java'), 'utf8');
  for (const rpc of [
    '/aiserver.v1.GrokBotService/VoiceCallHarnessSession',
    '/aiserver.v1.GrokBotService/VoiceCallHarnessTool',
    '/aiserver.v1.GrokBotService/ReportGrokBotClientPresence',
    '/aiserver.v1.GrokBotService/SetGrokBotAgentVoice',
  ]) {
    assert.ok(routerSrc.includes(`"${rpc}"`), `GatewayEndpointRouter missing ${rpc}`);
  }
});

test('buildAndroidHbcRecipes exposes realtime endpoint patching helpers', () => {
  assert.equal(typeof findRealtimeEndpointCheckSites, 'function');
  assert.equal(typeof allowLocalVoiceRealtimeEndpoint, 'function');
  assert.equal(typeof buildAndroidHbcRecipes, 'function');
});

test('VoiceCallOverlay and TaskProgressOverlay isolate occluded screens, replace voice-call-settings cleanly, and enable replay on voice-call transcripts', () => {
  const voiceSrc = fs.readFileSync(path.join(COMPANION_DIR, 'VoiceCallOverlay.java'), 'utf8');
  assert.ok(voiceSrc.includes('static boolean isCallScreenActive()'), 'missing VoiceCallOverlay.isCallScreenActive');
  assert.ok(voiceSrc.includes('isOccludingFullScreenChild'), 'missing full-screen occlusion guard');
  assert.ok(voiceSrc.includes('clsName.contains("ScreenStack")'), 'missing ScreenStack topmost-child filter');
  assert.ok(voiceSrc.includes('"voice-call-settings"'), 'VoiceCallOverlay must replace RN voice-call-settings panel');
  assert.ok(voiceSrc.includes('SETTINGS_CARD_TAG'), 'VoiceCallOverlay must render Host settings card over voice-call-settings');
  assert.ok(!voiceSrc.includes('GEAR_TAG'), 'duplicate top-right GEAR_TAG button must be removed');
  assert.ok(voiceSrc.includes('"voice-call-turn"') && voiceSrc.includes('"voice-call-transcript"'), 'replay buttons must support voice-call-transcript/voice-call-turn views');
  assert.ok(!voiceSrc.includes('st.hasComposer && st.hasVoiceReceipt'), 'replay buttons must not require st.hasComposer');
  assert.ok(!voiceSrc.includes('allowByCallContext'), 'legacy allowByCallContext must not attach replay pills to live captions');

  const taskSrc = fs.readFileSync(path.join(COMPANION_DIR, 'TaskProgressOverlay.java'), 'utf8');
  assert.ok(taskSrc.includes('VoiceCallOverlay.isCallScreenActive()'), 'TaskProgressOverlay must hide when call screen is active');
  assert.ok(taskSrc.includes('clsName.contains("ScreenStack")'), 'TaskProgressOverlay must filter hidden ScreenStack children');
});

test('Per-Bot Host voice preferences replace Bot Edit voice settings cleanly', () => {
  const storageSrc = fs.readFileSync(path.join(COMPANION_DIR, 'Storage.java'), 'utf8');
  assert.ok(storageSrc.includes('"voicePreferencesByAgent"'), 'Storage.java must persist per-Bot voicePreferencesByAgent');
  assert.ok(storageSrc.includes('getVoicePreferenceId(Context context, String agentId)'), 'Storage.java must expose per-Bot getVoicePreferenceId');
  assert.ok(storageSrc.includes('saveVoicePreference(Context context, String agentId, String voiceId, float speed)'), 'Storage.java must expose per-Bot saveVoicePreference');

  const routerSrc = fs.readFileSync(path.join(COMPANION_DIR, 'GatewayEndpointRouter.java'), 'utf8');
  assert.ok(routerSrc.includes('Storage.getVoicePreferenceObject(context, agentId)'), 'GatewayEndpointRouter must resolve per-Bot voice preference');

  const voiceSrc = fs.readFileSync(path.join(COMPANION_DIR, 'VoiceCallOverlay.java'), 'utf8');
  assert.ok(voiceSrc.includes('EDIT_VOICE_CARD_TAG'), 'VoiceCallOverlay must define EDIT_VOICE_CARD_TAG');
  assert.ok(voiceSrc.includes('DROPDOWN_LAYER_TAG'), 'VoiceCallOverlay must define DROPDOWN_LAYER_TAG');
  assert.ok(voiceSrc.includes('UpDownChevronView'), 'VoiceCallOverlay must draw native UpDownChevronView');
  assert.ok(voiceSrc.includes('HIDDEN_EDIT_VOICE_CHILDREN'), 'VoiceCallOverlay must track hidden Bot Edit voice children non-destructively');
  assert.ok(voiceSrc.includes('"edit-bot-save"') && voiceSrc.includes('"voice-settings-row-slot"'), 'VoiceCallOverlay must recognize Bot Edit screen markers');
  assert.ok(voiceSrc.includes('Storage.getVoicePreferenceId(act, agentId)'), 'VoiceCallOverlay must read per-Bot voice id');
  assert.ok(voiceSrc.includes('Storage.saveVoicePreference(act, cleanAgent, voiceId, speed)'), 'VoiceCallOverlay must save per-Bot voice preference');
});
