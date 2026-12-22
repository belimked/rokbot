// The learning period of a new apprentice, on the Host service side (docs/client-ux-v2.md section 17).
//
// The runtime marks an apprentice taken on with a position as learning and keeps what the person
// sends meanwhile (host/runtime/apprentice-learning.mjs). This service runs the steps; a step that
// fails is left out, and after LEARNING_LIMIT_MS the rest is:
//   1. without duties: find_job_description, while the 「岗位资料」 application is on
//      (job-descriptions.mjs), for at most JOB_LOOKUP_MS; meanwhile the skill catalog is listed;
//   2. without duties: 5–8 written by the `memoryExtraction` scenario model (learning.mjs, usage
//      recorded for the Bot) and saved as its description;
//   3. at the same time: with a knowledge base set up for learning, one visit
//      (LearningService#visit); while 「学徒从 GitHub 学技能」 is on, up to three skills from GitHub
//      (skill-learning.mjs, at most SKILL_STEP_MS);
//   4. the runtime posts 「学完了…」, ends the period and runs one turn for the kept messages.
// A Host restart in the middle starts the steps again for what is still learning; the limit counts
// from when the apprentice was taken on.
import { LEARNING_LIMIT_MS, learningSummary } from '../runtime/apprentice-learning.mjs';
import { SKILL_STEP_MS } from './skill-learning.mjs';

const AGENT_ID_RE = /^[A-Za-z0-9_-]{1,128}$/;
const FAILED = Symbol('failed');
// The crawler can take minutes; the duties are written without its pages after this.
export const JOB_LOOKUP_MS = 60_000;

export class ApprenticeLearning {
  constructor({ hostCall, jobDescriptions = null, learning = null, skills = null, now = Date.now, scanMs = 30_000, limitMs = LEARNING_LIMIT_MS,
    jobLookupMs = JOB_LOOKUP_MS, skillStepMs = SKILL_STEP_MS,
    log = line => console.warn(`[apprentice-learning] ${line}`) }) {
    Object.assign(this, { hostCall, jobDescriptions, learning, skills, now, scanMs, limitMs, jobLookupMs, skillStepMs, log });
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

  /** `work` with whatever is left of the limit (or `capMs`); a step past it is given up (and keeps running on its own). */
  async #within(deadline, work, capMs = Infinity) {
    const left = Math.min(deadline - this.now(), capMs);
    if (left <= 0) throw new Error('time is up');
    const controller = new AbortController();
    let timer;
    const late = new Promise((_resolve, reject) => { timer = setTimeout(() => { controller.abort(); reject(new Error('time is up')); }, left); });
    try { return await Promise.race([work(controller.signal), late]); }
    finally { clearTimeout(timer); }
  }

  async #findJob(title, deadline, signal) {
    let answer = await this.jobDescriptions.find({ title });
    // "running": the search goes on; asking again with the same title joins it.
    while (answer?.status === 'running' && deadline - this.now() > 0 && !signal?.aborted) answer = await this.jobDescriptions.find({ title });
    return Array.isArray(answer?.pages) ? answer.pages : [];
  }

  async #learn(agentId, startedAt) {
    const deadline = (Number(startedAt) || this.now()) + this.limitMs;
    const agent = await this.#agent(agentId);
    if (!agent) return null;
    const title = String(agent.title ?? '').replace(/\s+/g, ' ').trim();
    let description = String(agent.description ?? '').trim(), learned = 0, pages = [];
    const step = async (name, work, capMs) => {
      try { return await this.#within(deadline, work, capMs); }
      catch (error) { this.log(`${agentId} ${name}: ${error?.message ?? error}`); return FAILED; }
    };
    const skills = this.skills?.enabled?.() ? this.skills : null;
    // Listing the skill repositories needs no duties: it runs while they are looked up and written.
    skills?.warm().catch(() => {});
    // The pages only help to write duties; a Bot that has them skips the lookup.
    if (title && !description && this.jobDescriptions?.available?.()) {
      const found = await step('job description', signal => this.#findJob(title, deadline, signal), this.jobLookupMs);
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
    const visiting = description && learning?.settings?.enabled && !learning.problem() && learning.ownsAgent(agentId)
      ? step('knowledge base', () => learning.visit({ ...agent, description })) : null;
    const learningSkills = skills && (title || description)
      ? step('skills', signal => skills.learn({ ...agent, title, description }, { signal }), this.skillStepMs) : null;
    const [record, found] = await Promise.all([visiting, learningSkills]);
    learned = record && record !== FAILED && Array.isArray(record.learned) ? record.learned.length : 0;
    // Cut short at its limit, the skills installed until then still count.
    const installed = (found && found !== FAILED && Array.isArray(found.installed) ? found.installed
      : found === FAILED ? skills.installedFor?.(agentId) ?? [] : []).map(item => item.name);
    return this.hostCall('localApplicationRpc', { action: 'rokbot.apprentice.finish', agentId,
      message: learningSummary({ title, description, learned, skills: installed }) });
  }
}
