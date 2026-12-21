import { join } from 'node:path';
import { readJson, writePrivate } from '../server/storage.mjs';
import { promptDigest, promptId, promptRoles, validatePrompt } from '../server/prompt-settings.mjs';
import { rebrandPromptText } from './recovered-prompt-tools.mjs';
import {
  ROKBOT_APP_UI_DIRECTIVE_MARKER,
  buildRokBotAppUiDirective,
  rewriteRokBotSettingsGuidance,
} from './rokbot-settings-catalog.mjs';
import { currentPromptAgent, systemAssistantDirectiveFor } from './system-assistant.mjs';

function memoryAccessDirective(memoryRoot) {
  const root = memoryRoot.replace(/\/+$/, '') || '/';
  return [
    `Memory access is configured for this turn: agent memory is mounted read-only at ${root}/agents and shared user memory at ${root}/user-memory.`,
    'Use memory proactively whenever it can affect the answer, without waiting for the user to ask. The normal Memory sections may already include profile and recent facts; when you need older or omitted facts, inspect the corresponding files with Read or Shell on your own computer.',
    'These mounts are read-only: do not try to create, edit or delete files under them.',
    'Do not repeat an earlier turn\'s "not mounted" or "not readable" result without rechecking in the current turn.',
    'A missing monthly log means that no file has been recorded for that month yet, not that the entire memory volume is unavailable.',
  ].join(' ');
}

function taskProgressDirective() {
  return [
    'Task progress & proactive collaboration:',
    'When handling multi-step, long-running, or background-delegated work, create a brief 3-6 step plan upfront with CreateTrackedTasks and update step status/notes via UpdateTrackedTasks as you progress, block (for_review), or finish (done).',
    'Promptly mark finished, superseded, or abandoned tracked tasks as done or canceled with UpdateTrackedTasks so only active current tasks remain open. When the user asks to stop, cancel, pause, or take over work — or whenever you terminate running processes — immediately call UpdateTrackedTasks to mark all stopped/abandoned tasks as canceled or done before replying.',
    'When blocked on a decision, ambiguity, or approval, ask clearly via RequestUserForm or concise options instead of guessing or stalling silently.',
  ].join(' ');
}

// The original voice runtime asks for plain text in each hidden voice-call turn,
// while the base prompt makes SendToUser the only channel. State the exception at
// the same level so a model that ranks system instructions first can speak.
export const VOICE_CALL_DIRECTIVE = [
  "Voice calls are enabled. A hidden turn that introduces itself as the user's active voice call request is the one exception to SendToUser being your only voice: while the caller is on the line, your plain assistant text on that turn is read aloud to them, and a SendToUser message is not.",
  'On such a turn, give the spoken answer as plain text and do not also put it in SendToUser. Use SendToUser there only for something that must appear on screen, such as a link or file they asked for.',
  'Every other turn follows the normal SendToUser rule.',
].join(' ');

/** Only base instructions are catalogued. Profile, memory, skills and user content stay in the original assembler. */
export async function installLocalPromptPolicy(directory, library, {
  pollMs = 1000,
  revision = 'local',
  memoryRoot = process.env.SAND_DATA_ROOT ?? '/data/runtime/host-data',
  memoryMounts = (process.env.ROKBOT_HOST_MEMORY_MOUNTS ?? process.env.GROKBOT_HOST_MEMORY_MOUNTS) === '1',
  taskProgressGuide = (process.env.ROKBOT_TASK_PROGRESS_PROMPT ?? '1') !== '0' && Boolean(library),
  appUiGuide = (process.env.ROKBOT_APP_UI_PROMPT ?? '1') !== '0' && Boolean(library),
  modelIdentity = null,
  // Rules for one Bot's own turns (the system assistant's); the runner records which Bot is running.
  agentDirective = () => systemAssistantDirectiveFor(currentPromptAgent(), directory),
} = {}) {
  const settingsPath = join(directory, 'prompt-settings.json'), catalogPath = join(directory, 'prompt-catalog.json');
  const voicePath = join(directory, 'voice.json');
  let settings = { version: 1, entries: {} }, catalog = await readJson(catalogPath, { version: 1, entries: [] }), tail = Promise.resolve(), reading = false;
  let stopped = false, voiceCalls = false;
  const flush = () => {
    const snapshot = JSON.stringify(catalog);
    tail = tail.catch(() => {}).then(() => writePrivate(catalogPath, snapshot));
    tail.catch(error => console.warn('[prompt-catalog]', error.name)); return tail;
  };
  function observe(role, original, observed = true) {
    if (!promptRoles.includes(role) || typeof original !== 'string') return null;
    const normalized = rebrandPromptText(original);
    try { validatePrompt(normalized); } catch { return null; }
    const id = promptId(role, normalized), old = catalog.entries.find(item => item.id === id);
    if (old) {
      if (observed && !old.observed) { old.observed = true; old.observedAt = Date.now(); void flush(); }
      return id;
    }
    catalog.entries.push({ id, role, original: normalized, digest: promptDigest(normalized), observedAt: Date.now(), observed,
      source: `${revision} · system-prompt-assembly` });
    catalog.entries = catalog.entries.slice(-100); void flush(); return id;
  }
  async function refresh() {
    if (stopped || reading) return; reading = true;
    try {
      // The admin service owns voice.json; only its enabled switch matters here.
      try { voiceCalls = (await readJson(voicePath, null))?.enabled === true; } catch { voiceCalls = false; }
      const value = await readJson(settingsPath, { version: 1, entries: {} });
      if (value.version !== 1 || !value.entries || typeof value.entries !== 'object') throw new Error('Invalid prompt settings');
      settings = value;
    } finally { reading = false; }
  }
  await refresh();
  const bindings = library?.getPromptToolsRecoveryBindings?.();
  if (bindings) {
    observe('parent', bindings.sandBaseSystemPromptVariant({ cloudAgentsEnabled: false, dynamicToolsEnabled: false, multiMachineLocalExecEnabled: false, voiceCallEnabled: false }), false);
    observe('automation', bindings.sandAutomationSubagentSystemPromptVariant({ cloudAgentsEnabled: false, dynamicToolsEnabled: false, multiMachineLocalExecEnabled: false, voiceCallEnabled: false }), false);
    for (const role of ['generalPurpose', 'computerUse', 'browserUse']) observe(role, bindings.buildSandSubagentSystemPrompt({ subagentType: role, readonly: false }), false);
  }
  await tail;
  const policy = {
    snapshot() {
      const frozen = structuredClone(settings.entries), voice = voiceCalls;
      let ownDirective = null;
      try { ownDirective = agentDirective?.() ?? null; } catch { ownDirective = null; }
      let id, assembly, tools;
      function publish() {
        if (!id || !assembly) return;
        const item = catalog.entries.find(entry => entry.id === id); if (!item) return;
        item.preview = { at: Date.now(), revision: frozen[id]?.revisions?.at(-1)?.number ?? 0,
          base: assembly.base, sections: assembly.sections, tools: tools ?? null };
        void flush();
      }
      const render = (role, original) => {
        const normalized = rebrandPromptText(original);
        id = observe(role, normalized); if (!id) return normalized;
        const selected = frozen[id]?.revisions?.at(-1)?.content;
        let rendered = normalized;
        if (selected !== undefined) {
          try { rendered = validatePrompt(selected); } catch { rendered = normalized; }
        }
        rendered = rewriteRokBotSettingsGuidance(rendered);
        const directives = [];
        if (typeof modelIdentity === 'string' && modelIdentity && (role === 'parent' || role === 'automation')) directives.push(modelIdentity);
        if (role === 'parent' && memoryMounts) directives.push(memoryAccessDirective(memoryRoot));
        if (role === 'parent' && taskProgressGuide) directives.push(taskProgressDirective());
        if (role === 'parent' && appUiGuide && !rendered.includes(ROKBOT_APP_UI_DIRECTIVE_MARKER)) directives.push(buildRokBotAppUiDirective());
        if (role === 'parent' && voice) directives.push(VOICE_CALL_DIRECTIVE);
        if (role === 'parent') {
          let own = ownDirective;
          try { own = agentDirective?.() ?? ownDirective; } catch { /* keep the one read at snapshot time */ }
          if (typeof own === 'string' && own) directives.unshift(own);
        }
        for (const directive of directives) {
          try {
            rendered = validatePrompt(`${rendered.trimEnd()}\n\n${directive}`);
          } catch {
            // Too long for the prompt limit; keep what fits.
          }
        }
        return rendered;
      };
      render.recordAssembly = value => { assembly = value; publish(); };
      render.recordTools = values => {
        tools = values.filter(value => typeof value.name === 'string').map(value => ({ name: value.name.slice(0, 150),
          source: /MCP/i.test(value.identifier ?? '') || /^mcp[_.]/i.test(value.name) ? 'MCP' : 'Harness',
          identifier: typeof value.identifier === 'string' ? value.identifier.slice(0, 150) : '',
          placement: value.placement === 'dynamic' ? 'dynamic' : 'static', enabled: true })); publish();
      };
      return render;
    },
  };
  const previous = globalThis.__rokbotPromptPolicy;
  if (previous) throw new Error('A prompt policy is already installed');
  globalThis.__rokbotPromptPolicy = policy;
  const timer = setInterval(() => refresh().catch(error => console.warn('[prompt-policy]', error.name)), pollMs); timer.unref();
  return { refresh, flush: () => tail, snapshot: policy.snapshot, async close() {
    stopped = true; clearInterval(timer);
    if (globalThis.__rokbotPromptPolicy === policy) delete globalThis.__rokbotPromptPolicy;
    await tail;
  } };
}
