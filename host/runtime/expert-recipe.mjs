// What an expert carries to a copy of itself (host/server/experts.mjs): who it is, what it
// remembers, the skills it wrote and its routines. Never the conversation, credentials, files or
// execution settings: the list below is everything that is read, and the server passes it through
// the sharing allowlist (normalizeRecipe) before a new Bot is made from it.
import { join } from 'node:path';

const AGENT_ID = /^[A-Za-z0-9_-]{1,128}$/;
const MEMORY_LIMIT = 500, LIST_LIMIT = 100;
const day = value => { const time = Number(value); return Number.isFinite(time) && time > 0 ? new Date(time).toISOString().slice(0, 10) : undefined; };
const slug = (name, index) => `routine-${index + 1}-${String(name).toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-+|-+$/g, '').slice(0, 40)}`.replace(/-$/, '');

export async function expertRecipe(host, { agentId } = {}) {
  if (typeof agentId !== 'string' || !AGENT_ID.test(agentId)) throw new Error('Invalid Bot ID');
  const manager = host.transcript;
  const agent = (manager?.listAgentsSync?.() ?? []).find(item => item?.id === agentId && item.isGroup !== true);
  if (!agent) throw new Error('Bot not found');
  const profile = { name: agent.name, title: agent.title || agent.name, description: agent.description,
    ...(agent.avatarShape ? { avatarShape: agent.avatarShape } : {}), ...(agent.avatarColor ? { avatarColor: agent.avatarColor } : {}) };

  // Skills of apps installed on this Host are there for every Bot; only its own are copied.
  const skills = (await manager.getAgentWorkflows(agentId) ?? [])
    .filter(item => item && !['managed', 'plugin'].includes(item.source) && typeof item.name === 'string' && typeof item.body === 'string' && item.body.trim())
    .slice(0, LIST_LIMIT).map(item => ({ name: item.name, description: item.description || item.name, content: item.body }));
  const routines = (await manager.getAgentAutomations(agentId) ?? [])
    .filter(item => item && typeof item.name === 'string' && typeof item.prompt === 'string' && item.prompt.trim())
    .slice(0, LIST_LIMIT).map((item, index) => ({ name: item.name, slug: slug(item.name, index), description: item.name, content: item.prompt,
      ...(item.trigger?.type === 'cron' && typeof item.trigger.schedule === 'string' ? { schedule: item.trigger.schedule } : {}) }));

  const memory = host.requireHostExtensions().api('memory');
  const store = memory.createAgentStore(join(memory.options.agentsRootDir, agentId));
  let memories = [];
  try {
    memories = (store.listMemories?.(5000) ?? []).filter(item => typeof item?.content === 'string' && item.content.trim())
      // The newest ones when there are more than a copy takes.
      .sort((a, b) => Number(b.createdAt ?? 0) - Number(a.createdAt ?? 0)).slice(0, MEMORY_LIMIT).reverse()
      .map(item => ({ kind: item.kind === 'profile' ? 'profile' : 'log', ...(day(item.createdAt) ? { createdAt: day(item.createdAt) } : {}), content: item.content }));
  } finally { store.setOnChange?.(undefined); }
  return { recipe: { profile, memory: memories, skills, routines, plugins: [] } };
}
