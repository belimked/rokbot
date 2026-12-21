// Experts: Bots the administrator lets every user take a copy of ("Ask an expert" in the clients).
//
// A copy starts with the expert's duties, memories, own skills and routines (paused), under the
// name the administrator gave it. It never gets the conversation, credentials, files or execution
// settings: the runtime reads a fixed list (host/runtime/expert-recipe.mjs), the sharing allowlist
// (normalizeRecipe) drops everything else and refuses text that looks like a key, and the copy is
// made by the importer that shared Bots use (host/runtime/sharing-import.mjs).
//
// Users see a name and one line of what it helps with; the ID they send is the expert's own, not
// the Bot's, so nothing tells them whose Bot it was.
//
//   GET  /local/experts              { items: [{ id, name, summary, avatarShape?, avatarColor? }] }
//   POST /local/experts/<id>/use     { requestId } -> { agentId, name }; a repeated request answers the same
//   GET  /admin/api/experts          { items, agents }
//   PUT  /admin/api/experts          { items: [{ agentId, name, summary, enabled }] }
import { randomBytes, randomUUID } from 'node:crypto';
import { join } from 'node:path';
import { check, HttpError, jsonBody, sendJson } from './security.mjs';
import { normalizeRecipe, shareDigest } from './sharing-package.mjs';
import { JsonStore } from './storage.mjs';

const AGENT_ID = /^[A-Za-z0-9_-]{1,128}$/, EXPERT_ID = /^[a-f0-9]{16}$/, REQUEST_ID = /^[a-f0-9]{8}-[a-f0-9-]{27}$/i;
const EXPERT_LIMIT = 50, NAME_LENGTH = 20, SUMMARY_LENGTH = 60, USE_LIMIT = 2000;
const line = value => typeof value === 'string' ? value.replace(/\s+/g, ' ').trim() : '';

export class Experts {
  /**
   * hostCall reaches the runtime. allow(user) throws when the account may not add a Bot;
   * assign(agentId, user) records the owner before the copy exists, release(agentId) takes that back.
   * excluded(agentId) names Bots that cannot be experts (the system assistants).
   */
  constructor({ dataDir, hostCall, allow = () => {}, assign = async () => {}, release = async () => {}, excluded = () => false }) {
    Object.assign(this, { hostCall, allow, assign, release, excluded });
    this.store = new JsonStore(join(dataDir, 'experts.json'), { version: 1, items: [], uses: [] });
    this.running = new Map();
  }
  async load() { await this.store.load(); return this; }

  async #agents() {
    check(this.hostCall, 503, 'Host is unavailable');
    const rows = await this.hostCall('listAgents', {});
    return (Array.isArray(rows) ? rows : rows?.agents ?? []).filter(agent => AGENT_ID.test(agent?.id ?? '') && agent.isGroup !== true && !this.excluded(agent.id));
  }

  /** For the administrator: every Bot of this Host with its expert settings, chosen ones first. */
  async overview() {
    const agents = await this.#agents(), known = new Map(this.store.value.items.map(item => [item.agentId, item]));
    return { limits: { experts: EXPERT_LIMIT, name: NAME_LENGTH, summary: SUMMARY_LENGTH },
      items: this.store.value.items.filter(item => agents.some(agent => agent.id === item.agentId))
        .map(({ agentId, name, summary, enabled }) => ({ agentId, name, summary, enabled })),
      agents: agents.map(agent => ({ id: agent.id, name: agent.name ?? '', title: agent.title ?? '', expert: Boolean(known.get(agent.id)?.enabled) })) };
  }

  async save(input) {
    check(Array.isArray(input?.items) && input.items.length <= 500, 400, '设置无效');
    const agents = new Set((await this.#agents()).map(agent => agent.id)), before = new Map(this.store.value.items.map(item => [item.agentId, item]));
    const items = [];
    for (const raw of input.items) {
      check(raw && typeof raw === 'object' && typeof raw.agentId === 'string' && typeof raw.enabled === 'boolean', 400, '设置无效');
      check(!items.some(item => item.agentId === raw.agentId), 400, '同一个不能选两次');
      const name = line(raw.name), summary = line(raw.summary);
      // One that is switched off may be left half filled in; one that users see may not.
      if (raw.enabled) {
        check(agents.has(raw.agentId), 400, '选中的已经不在了，请刷新后重选');
        check(name.length >= 1 && name.length <= NAME_LENGTH, 400, `请填写名字（最多 ${NAME_LENGTH} 个字）`);
        check(summary.length >= 1 && summary.length <= SUMMARY_LENGTH, 400, `请用一句话写它能帮忙做什么（最多 ${SUMMARY_LENGTH} 个字）`);
      } else if (!agents.has(raw.agentId) || (!name && !summary)) continue;
      check(name.length <= NAME_LENGTH && summary.length <= SUMMARY_LENGTH, 400, '名字或说明太长');
      items.push({ id: before.get(raw.agentId)?.id ?? randomBytes(8).toString('hex'), agentId: raw.agentId, name, summary, enabled: raw.enabled });
    }
    check(items.filter(item => item.enabled).length <= EXPERT_LIMIT, 400, `最多选 ${EXPERT_LIMIT} 个`);
    await this.store.mutate(state => { state.items = items; });
    return this.overview();
  }

  /** What users may pick. An expert whose Bot was deleted is left out. */
  async list() {
    const enabled = this.store.value.items.filter(item => item.enabled);
    if (!enabled.length) return { items: [] };
    const agents = new Map((await this.#agents()).map(agent => [agent.id, agent]));
    return { items: enabled.filter(item => agents.has(item.agentId)).map(item => {
      const agent = agents.get(item.agentId);
      return { id: item.id, name: item.name, summary: item.summary,
        ...(agent.avatarShape ? { avatarShape: agent.avatarShape } : {}), ...(agent.avatarColor ? { avatarColor: agent.avatarColor } : {}) };
    }) };
  }

  use(user, expertId, input) {
    check(EXPERT_ID.test(expertId ?? ''), 404, '没有这个专家');
    const requestId = typeof input?.requestId === 'string' ? input.requestId.toLowerCase() : '';
    check(REQUEST_ID.test(requestId), 400, '请求无效');
    const key = `${user.userId}:${requestId}`;
    if (this.running.has(key)) return this.running.get(key);
    const run = this.#use(user, expertId, requestId).finally(() => this.running.delete(key));
    this.running.set(key, run);
    return run;
  }

  async #use(user, expertId, requestId) {
    const expert = this.store.value.items.find(item => item.id === expertId && item.enabled);
    let record = this.store.value.uses.find(item => item.requestId === requestId);
    if (record) check(record.userId === user.userId && record.expertId === expertId, 409, '请求重复');
    if (record?.status === 'complete') return record.result;
    check(expert, 404, '没有这个专家');
    await this.#sweep();
    record = this.store.value.uses.find(item => item.requestId === requestId);
    if (!record) {
      this.allow(user);
      const read = await this.hostCall('localApplicationRpc', { action: 'rokbot.experts.recipe', agentId: expert.agentId });
      let recipe;
      try { recipe = normalizeRecipe({ ...read?.recipe, profile: { ...read?.recipe?.profile, name: expert.name } }); }
      catch (error) {
        // "Remove credentials before sharing" and the like are for the administrator, not the user.
        throw new HttpError(409, `这个专家暂时请不了，请联系管理员（${error.message}）`);
      }
      record = { requestId, userId: user.userId, expertId, agentId: randomUUID(), at: Date.now(), status: 'pending' };
      // Finished requests are only kept to answer a repeated click; the oldest go first.
      await this.store.mutate(state => { state.uses = [...state.uses.slice(-USE_LIMIT), record]; });
      let imported;
      try {
        // The owner is recorded first: a Bot without one would show up in the Host owner's list.
        await this.assign(record.agentId, user);
        imported = await this.hostCall('importLocalSharedBot', { agentId: record.agentId, recipe,
          digest: shareDigest({ schemaVersion: 1, kind: 'bot', content: recipe }) });
      } catch (error) {
        await this.#discard(record);
        throw error;
      }
      const result = { agentId: imported.agent.id, name: imported.agent.name };
      await this.store.mutate(state => { Object.assign(state.uses.find(item => item.requestId === requestId) ?? {}, { status: 'complete', result }); });
      return result;
    }
    // Still marked as being made by a request that is no longer running here.
    throw new HttpError(409, '上一次没有请成，请再试一次');
  }

  /** Nothing half made stays: the Bot, its owner record and the request are removed. */
  async #discard(record) {
    await this.hostCall('deleteAgents', { ids: [record.agentId] }).catch(() => {});
    await Promise.resolve(this.release(record.agentId)).catch(() => {});
    await this.store.mutate(state => { state.uses = state.uses.filter(item => item.requestId !== record.requestId); });
  }

  /** Copies a restart interrupted are taken away before the next one is made. */
  async #sweep() {
    const live = new Set([...this.running.keys()].map(key => key.slice(key.indexOf(':') + 1)));
    for (const record of this.store.value.uses.filter(item => item.status !== 'complete' && !live.has(item.requestId))) await this.#discard(record);
  }

  /** Device routes; `user` is the authenticated device. False when the path is not one of them. */
  async handleDevice({ request, response, path, user }) {
    const match = /^\/local\/experts(?:\/([^/]+)\/use)?$/.exec(path);
    if (!match) return false;
    if (!match[1] && request.method === 'GET') return sendJson(response, 200, await this.list());
    if (match[1] && request.method === 'POST') return sendJson(response, 200, await this.use(user, match[1], await jsonBody(request, 4096)));
    throw new HttpError(405, 'Method not allowed');
  }

  async handleAdmin({ request, response, path }) {
    if (path !== '/admin/api/experts') return false;
    if (request.method === 'GET') return sendJson(response, 200, await this.overview());
    if (request.method === 'PUT') return sendJson(response, 200, await this.save(await jsonBody(request, 256 * 1024)));
    throw new HttpError(405, 'Method not allowed');
  }
}
