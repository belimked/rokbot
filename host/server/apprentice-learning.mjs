// The learning period of a new apprentice, on the Host service side (docs/client-ux-v2.md section 17).
//
// The runtime marks an apprentice taken on with a position as learning and keeps what the person
// sends meanwhile (host/runtime/apprentice-learning.mjs). This service runs the steps, one after
// the other; a step that fails is left out, and after LEARNING_LIMIT_MS the rest is:
//   1. find_job_description, while the 「岗位资料」 application is on (job-descriptions.mjs);
//   2. without duties: 5–8 written by the `memoryExtraction` scenario model (learning.mjs, usage
//      recorded for the Bot) and saved as its description;
//   3. with a knowledge base set up for learning: one visit (LearningService#visit);
//   4. the runtime posts 「学完了…」, ends the period and runs one turn for the kept messages.
// A Host restart in the middle starts the steps again for what is still learning; the limit counts
// from when the apprentice was taken on.
import { LEARNING_LIMIT_MS, learningSummary } from '../runtime/apprentice-learning.mjs';

const AGENT_ID_RE = /^[A-Za-z0-9_-]{1,128}$/;
const FAILED = Symbol('failed');

export class ApprenticeLearning {
  constructor({ hostCall, jobDescriptions = null, learning = null, now = Date.now, scanMs = 30_000, limitMs = LEARNING_LIMIT_MS,
    log = line => console.warn(`[apprentice-learning] ${line}`) }) {
    Object.assign(this, { hostCall, jobDescriptions, learning, now, scanMs, limitMs, log });
    this.learningIds = new Set();
    this.running = new Map();
  }

  start() {
    this.timer ??= setInterval(() => this.poke(), this.scanMs);
    this.timer.unref?.();
    this.first ??= setTimeout(() => this.poke(), 5000);
    this.first.unref?.();
    return this;
  }
  stop() { clearInterval(this.timer); clearTimeout(this.first); this.timer = this.first = undefined; this.stopped = true; }

  isLearning(agentId) { return this.learningIds.has(agentId); }

  /** After a Bot was created, and on the timer: start the steps of whatever is learning. */
  poke() {
    void this.scan().then(() => { this.lastError = ''; }, (error) => {
      // The runtime may still be starting: the same failure is told once.
      const message = error?.message ?? String(error);
      if (message !== this.lastError) this.log(message);
      this.lastError = message;
    });
  }

  /** { agentId: { state, startedAt } } from the runtime; with no list, every Bot's. */
  async items(agentIds = null) {
    const reply = await this.hostCall('localApplicationRpc', { action: 'rokbot.apprentice.list', ...(agentIds ? { agentIds } : {}) });
    const items = {};
    for (const [id, item] of Object.entries(reply?.items ?? {})) {
      if (!AGENT_ID_RE.test(id) || !['learning', 'done'].includes(item?.state)) continue;
      items[id] = { state: item.state, startedAt: Number(item.startedAt) || 0 };
    }
    if (!agentIds) this.learningIds = new Set(Object.keys(items).filter(id => items[id].state === 'learning'));
    return items;
  }

  async scan() {
    if (this.scanning || this.stopped) return;
    this.scanning = true;
    try {
      const items = await this.items();
      for (const [agentId, item] of Object.entries(items)) {
        if (item.state === 'learning' && !this.running.has(agentId)) void this.run(agentId, item.startedAt);
      }
    } finally { this.scanning = false; }
  }

  run(agentId, startedAt = this.now()) {
    const current = this.running.get(agentId);
    if (current) return current;
    const work = this.#learn(agentId, startedAt)
      .catch(error => { this.log(`${agentId}: ${error?.message ?? error}`); return null; })
      .finally(() => this.running.delete(agentId));
    this.running.set(agentId, work);
    return work;
  }

  async #agent(agentId) {
    const rows = await this.hostCall('listAgents', {});
    const list = Array.isArray(rows) ? rows : rows?.agents ?? [];
    return list.find(agent => agent?.id === agentId) ?? null;
  }

  /** `work` with whatever is left of the limit; a step past it is given up (and keeps running on its own). */
  async #within(deadline, work) {
    const left = deadline - this.now();
    if (left <= 0) throw new Error('time is up');
    const controller = new AbortController();
    let timer;
    const late = new Promise((_resolve, reject) => { timer = setTimeout(() => { controller.abort(); reject(new Error('time is up')); }, left); });
    try { return await Promise.race([work(controller.signal), late]); }
    finally { clearTimeout(timer); }
  }

  async #findJob(title, deadline) {
    let answer = await this.jobDescriptions.find({ title });
    // "running": the search goes on; asking again with the same title joins it.
    while (answer?.status === 'running' && deadline - this.now() > 0) answer = await this.jobDescriptions.find({ title });
    return Array.isArray(answer?.pages) ? answer.pages : [];
  }

  async #learn(agentId, startedAt) {
    const deadline = (Number(startedAt) || this.now()) + this.limitMs;
    const agent = await this.#agent(agentId);
    if (!agent) return null;
    const title = String(agent.title ?? '').replace(/\s+/g, ' ').trim();
    let description = String(agent.description ?? '').trim(), learned = 0, pages = [];
    const step = async (name, work) => {
      try { return await this.#within(deadline, work); }
      catch (error) { this.log(`${agentId} ${name}: ${error?.message ?? error}`); return FAILED; }
    };
    if (title && this.jobDescriptions?.available?.()) {
      const found = await step('job description', () => this.#findJob(title, deadline));
      if (found !== FAILED) pages = found;
    }
    if (title && !description && this.learning) {
      const duties = await step('duties', signal => this.learning.draftDuties({ ...agent, title }, pages, { signal }));
      if (duties !== FAILED && duties?.length) {
        const text = duties.join('\n');
        // The Host's updateAgent wants the name with every profile change; the title stays as it is.
        const saved = await step('saving the duties', () => this.hostCall('updateAgent', { id: agentId, profile: { name: String(agent.name ?? ''), description: text } }));
        if (saved !== FAILED) description = text;
      }
    }
    const learning = this.learning;
    if (description && learning?.settings?.enabled && !learning.problem() && learning.ownsAgent(agentId)) {
      const record = await step('knowledge base', () => learning.visit({ ...agent, description }));
      learned = record !== FAILED && Array.isArray(record?.learned) ? record.learned.length : 0;
    }
    return this.hostCall('localApplicationRpc', { action: 'rokbot.apprentice.finish', agentId,
      message: learningSummary({ title, description, learned }) });
  }
}
