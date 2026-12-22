// The system assistant on the runtime side (the Host service makes it: host/server/system-assistant.mjs).
//
// - search_help: only the system assistant has it. The runtime may not reach other hosts
//   (host-network.mjs), so the tool asks the Host service (/internal/help/search, localhost with the
//   internal token), which asks the help center for that Bot only.
// - Its prompt: the Chinese rules are added to the base prompt of its own turns (prompt-runtime.mjs
//   reads currentPromptAgent(), which the runner wrapper records for every run).
// - The guard: nothing deletes it and nothing changes its fixed profile, whatever path asks
//   (another Bot, its own UpdateProfile, an administrator's call). The Host service takes an
//   account's assistant off its map before it removes the account's Bots.
import { AsyncLocalStorage } from 'node:async_hooks';
import { readFileSync, statSync } from 'node:fs';
import { readFile } from 'node:fs/promises';
import { join } from 'node:path';
import {
  HELP_UNAVAILABLE, SYSTEM_ASSISTANT_DELETE_REFUSAL, SYSTEM_ASSISTANT_DIRECTIVE, SYSTEM_ASSISTANT_EDIT_REFUSAL,
  SYSTEM_ASSISTANT_FILE, changesSystemAssistantProfile, fixSystemAssistantProfile, systemAssistantIdsOf,
} from '../server/system-assistant-profile.mjs';
import { makeLocalHarnessTool } from './local-state-tools.mjs';

export const SEARCH_HELP_TOOL_NAME = 'search_help';
const SEARCH_TIMEOUT_MS = 20_000;

const defaultDataDir = () => process.env.ROKBOT_DATA_DIR ?? process.env.GROKBOT_DATA_DIR ?? process.env.ROKBOT_STATE_DIR ?? process.env.GROKBOT_STATE_DIR ?? '';

// The map is re-read when the file changes; a missing or broken file means no system assistant.
const cache = new Map();
export function systemAssistantIds(dataDir = defaultDataDir()) {
  if (!dataDir) return new Set();
  const file = join(dataDir, SYSTEM_ASSISTANT_FILE);
  let stamp;
  try { const st = statSync(file); stamp = `${st.mtimeMs}:${st.size}`; } catch { cache.delete(file); return new Set(); }
  const hit = cache.get(file);
  if (hit?.stamp === stamp) return hit.ids;
  let ids;
  try { ids = systemAssistantIdsOf(JSON.parse(readFileSync(file, 'utf8'))); } catch { ids = new Set(); }
  cache.set(file, { stamp, ids });
  return ids;
}
export const isSystemAssistant = (agentId, dataDir) => typeof agentId === 'string' && systemAssistantIds(dataDir).has(agentId);

// The Bot whose run is in progress, for the prompt policy.
const promptAgent = new AsyncLocalStorage();
export function withPromptAgent(agentId, fn) { return promptAgent.run(agentId, fn); }
export function currentPromptAgent() { return promptAgent.getStore() ?? null; }

/** The extra base-prompt rules for this Bot's own (parent) turns, or null. */
export function systemAssistantDirectiveFor(agentId, dataDir) {
  return isSystemAssistant(agentId, dataDir) ? SYSTEM_ASSISTANT_DIRECTIVE : null;
}

/**
 * Refuse deleting a system assistant and changing its fixed profile at the core's agent lifecycle.
 * The interface renames and removes a Bot before the Host answers and keeps that when the call
 * fails. The roster sends a Bot's row again only when it changed ("unchanged" otherwise), and a
 * refused change leaves it unchanged, so the whole roster goes out (new stamp, the true name, the
 * Bot still there): on a refusal, and after any change of a system assistant that goes through
 * (the server saves the fixed profile again after refusing a device call).
 */
export function installSystemAssistantGuard(AgentLifecycle, { isProtected = id => isSystemAssistant(id) } = {}) {
  const proto = AgentLifecycle?.prototype;
  if (!proto || proto.__rokbotSystemAssistantGuard) return false;
  // Markers other patches left on the methods (__rokbotRunnerEvict) stay, so they do not wrap twice.
  const keep = (wrapper, original) => Object.assign(wrapper, original);
  // Not awaited: the roster waits for running tasks before it sends.
  const resendRoster = life => {
    try { Promise.resolve(life.tm?.roster?.emitAgents?.()).catch(() => {}); } catch {}
  };
  const refuse = (life, message) => { resendRoster(life); throw new Error(message); };
  if (typeof proto.deleteAgents === 'function') {
    const original = proto.deleteAgents;
    proto.deleteAgents = keep(async function deleteAgents(agentIds, ...rest) {
      if (Array.isArray(agentIds) && agentIds.some(id => isProtected(id))) refuse(this, SYSTEM_ASSISTANT_DELETE_REFUSAL);
      return original.call(this, agentIds, ...rest);
    }, original);
  }
  if (typeof proto.deleteAgent === 'function') {
    const original = proto.deleteAgent;
    proto.deleteAgent = keep(async function deleteAgent(agentId, ...rest) {
      if (isProtected(agentId)) refuse(this, SYSTEM_ASSISTANT_DELETE_REFUSAL);
      return original.call(this, agentId, ...rest);
    }, original);
  }
  if (typeof proto.updateAgent === 'function') {
    const original = proto.updateAgent;
    proto.updateAgent = keep(async function updateAgent(agentId, profile, ...rest) {
      if (!isProtected(agentId)) return original.call(this, agentId, profile, ...rest);
      if (changesSystemAssistantProfile(profile)) refuse(this, SYSTEM_ASSISTANT_EDIT_REFUSAL);
      // A save that still carries an older fixed description writes today's instead.
      const result = await original.call(this, agentId, fixSystemAssistantProfile(profile), ...rest);
      resendRoster(this);
      return result;
    }, original);
  }
  Object.defineProperty(proto, '__rokbotSystemAssistantGuard', { value: true });
  return true;
}

/** POST /internal/help/search on the Host service, or null when this runtime has no way to reach it. */
export function internalHelpSearch({ env = process.env, fetchImpl = fetch } = {}) {
  const endpoint = env.ROKBOT_NOTIFICATION_URL ?? env.GROKBOT_NOTIFICATION_URL;
  const tokenFile = env.ROKBOT_INTERNAL_HOST_TOKEN_FILE ?? env.GROKBOT_INTERNAL_HOST_TOKEN_FILE;
  if (!endpoint || !tokenFile) return null;
  return async (body, signal) => {
    const token = (await readFile(tokenFile, 'utf8')).trim();
    const response = await fetchImpl(new URL('/internal/help/search', endpoint), {
      method: 'POST', redirect: 'error',
      headers: { authorization: `Bearer ${token}`, 'content-type': 'application/json' },
      body: JSON.stringify(body),
      signal: AbortSignal.any([AbortSignal.timeout(SEARCH_TIMEOUT_MS), ...(signal ? [signal] : [])]),
    });
    if (!response.ok) { await response.body?.cancel?.(); throw new Error(`help search: ${response.status}`); }
    return response.json();
  };
}

/** What the model reads back from one search. */
export function formatHelpResults(items) {
  const list = (Array.isArray(items) ? items : []).filter(item => item && (item.title || item.text));
  if (list.length === 0) return '帮助知识库里没有找到相关内容。';
  return [`帮助知识库找到 ${list.length} 条：`, ...list.map((item, index) => [
    `${index + 1}. 《${item.title || '未命名文档'}》`,
    ...(item.source ? [`来源：${item.source}`] : []),
    String(item.text ?? '').trim(),
  ].join('\n'))].join('\n\n');
}

export function createSearchHelpTool(library, { agentId, search = internalHelpSearch() }) {
  return makeLocalHarnessTool(library, {
    name: SEARCH_HELP_TOOL_NAME,
    description: '查 RokBot 帮助知识库（客户端、Bot、学徒、群聊、例行任务、设置、账号等怎么用）。'
      + '回答任何使用问题前先调用；返回匹配的文档标题、正文片段和来源。',
    schema: {
      type: 'object',
      properties: {
        query: { type: 'string', minLength: 1, maxLength: 500, description: '要查的问题或关键词，用用户的原话即可。' },
        limit: { type: 'integer', minimum: 1, maximum: 8, description: '最多返回几条（默认 5）。' },
      },
      required: ['query'],
      additionalProperties: false,
    },
    run: async (args, ctx) => {
      const query = typeof args?.query === 'string' ? args.query.trim().slice(0, 500) : '';
      if (!query) return '请给出要查的问题。';
      if (!search) return HELP_UNAVAILABLE;
      try {
        const result = await search({ agentId, query, ...(Number.isInteger(args?.limit) ? { limit: args.limit } : {}) }, ctx?.signal);
        return formatHelpResults(result?.items);
      } catch {
        return HELP_UNAVAILABLE;
      }
    },
  });
}

/** The system assistant's own tools; nothing for any other Bot. Read per turn, so a Bot made after its runner gets them too. */
export function systemAssistantToolsFor(library, agentId, { dataDir, search } = {}) {
  if (!isSystemAssistant(agentId, dataDir)) return [];
  return [createSearchHelpTool(library, { agentId, ...(search !== undefined ? { search } : {}) })];
}
