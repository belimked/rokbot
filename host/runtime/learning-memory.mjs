// Writes what regular learning found (host/server/learning.mjs) to a Bot's own memory. The Bot
// sees, corrects and removes these entries like every other memory.
import { join } from 'node:path';

const AGENT_ID = /^[A-Za-z0-9_-]{1,128}$/;
const key = text => text.replace(/[\s，。、；：,.;:!?！？"'“”]/g, '').toLowerCase();

export function rememberLearned(host, { agentId, items } = {}, now = Date.now()) {
  if (typeof agentId !== 'string' || !AGENT_ID.test(agentId)) throw new Error('Invalid Bot ID');
  if (!(host.transcript?.listAgentsSync?.() ?? []).some(agent => agent?.id === agentId && agent.isGroup !== true)) throw new Error('Bot not found');
  const memory = host.requireHostExtensions().api('memory');
  const store = memory.createAgentStore(join(memory.options.agentsRootDir, agentId));
  if (typeof store?.addMemory !== 'function') throw new Error('Memory is unavailable');
  try {
    const known = new Set((store.listMemories?.(5000) ?? []).map(item => key(String(item?.content ?? ''))));
    const added = [];
    for (const item of Array.isArray(items) ? items.slice(0, 50) : []) {
      const content = typeof item === 'string' ? item.replace(/\s+/g, ' ').trim().slice(0, 500) : '';
      if (!content || known.has(key(content))) continue;
      known.add(key(content));
      store.addMemory(content, now, 'log', 'agent');
      added.push(content);
    }
    return { ok: true, added };
  } finally { store.setOnChange?.(undefined); }
}
