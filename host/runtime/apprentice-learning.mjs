// The learning period of a newly taken-on apprentice (docs/client-ux-v2.md section 17).
//
// A Bot created with a position from 「招一个学徒」 or the office's add dialog first learns its job
// (the Host service runs the steps: host/server/apprentice-learning.mjs) and only then works. While
// it learns it starts no conversation of its own, is not checked on, asks nothing about its duties,
// and stays silent in groups. Each message the person sends it is kept in `pending` and answered at
// once with LEARNING_REPLY, without a model; when learning ends the Bot posts what it learned and
// takes the kept messages in one ordinary turn.
//
// The runtime owns the file: the message path writes `pending` before it answers, so nothing the
// person sent is lost to a restart. The Host service reads and ends a period through
// localApplicationRpc (rokbot.apprentice.*).
import { mkdirSync, readFileSync, renameSync, rmSync, statSync, writeFileSync, openSync, fsyncSync, closeSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { randomBytes } from 'node:crypto';

/** agentId -> { state: 'learning' | 'done', startedAt, finishedAt, pending: [...] } under the data directory. */
export const APPRENTICE_LEARNING_FILE = 'apprentice-learning.json';
export const LEARNING_REPLY = '我还在学习中，建议等我学完再派活（一般几分钟，最长 15 分钟）。你发的消息我都记着，学完会接着处理。';
/** The Host service ends a period after this long, whatever is left of the steps. */
export const LEARNING_LIMIT_MS = 15 * 60_000;
const MAX_PENDING = 50, MAX_PENDING_CHARS = 8000, MAX_FILES = 10, MAX_DUTIES = 8;
const AGENT_ID_RE = /^[A-Za-z0-9_-]{1,128}$/;

const defaultDataDir = () => process.env.ROKBOT_DATA_DIR ?? process.env.GROKBOT_DATA_DIR ?? process.env.ROKBOT_STATE_DIR ?? process.env.GROKBOT_STATE_DIR ?? '';

function writePrivateSync(file, text) {
  mkdirSync(dirname(file), { recursive: true, mode: 0o700 });
  const temporary = `${file}.${randomBytes(8).toString('hex')}.tmp`;
  try {
    const fd = openSync(temporary, 'wx', 0o600);
    try { writeFileSync(fd, text); fsyncSync(fd); } finally { closeSync(fd); }
    renameSync(temporary, file);
  } finally {
    rmSync(temporary, { force: true });
  }
}

function cleanRecord(value) {
  if (!value || typeof value !== 'object' || !['learning', 'done'].includes(value.state)) return null;
  return {
    state: value.state,
    startedAt: Number(value.startedAt) || 0,
    finishedAt: Number(value.finishedAt) || null,
    pending: Array.isArray(value.pending) ? value.pending.filter(item => item && typeof item === 'object').slice(-MAX_PENDING) : [],
  };
}

export class ApprenticeLearningState {
  constructor(dataDir = defaultDataDir(), { now = Date.now } = {}) {
    this.file = dataDir ? join(dataDir, APPRENTICE_LEARNING_FILE) : '';
    this.now = now;
    this.stamp = null;
    this.records = {};
  }

  /** The records, read again when the file changed (a test, or a restore of the data directory). */
  #read() {
    if (!this.file) return this.records;
    let stamp;
    try { const st = statSync(this.file); stamp = `${st.mtimeMs}:${st.size}`; } catch { this.stamp = null; this.records = {}; return this.records; }
    if (stamp === this.stamp) return this.records;
    let records = {};
    try {
      const raw = JSON.parse(readFileSync(this.file, 'utf8'));
      for (const [id, value] of Object.entries(raw?.bots ?? {})) {
        const record = AGENT_ID_RE.test(id) ? cleanRecord(value) : null;
        if (record) records[id] = record;
      }
    } catch { records = {}; }
    this.stamp = stamp;
    this.records = records;
    return records;
  }

  #write(records) {
    this.records = records;
    if (!this.file) return;
    writePrivateSync(this.file, `${JSON.stringify({ version: 1, bots: records })}\n`);
    try { const st = statSync(this.file); this.stamp = `${st.mtimeMs}:${st.size}`; } catch { this.stamp = null; }
  }

  get(agentId) { return this.#read()[agentId] ?? null; }
  isLearning(agentId) { return typeof agentId === 'string' && this.get(agentId)?.state === 'learning'; }

  /** What the clients show: { agentId: { state, startedAt } } of the given Bots (all without a list). */
  items(agentIds = null) {
    const records = this.#read(), wanted = agentIds ? new Set(agentIds) : null, out = {};
    for (const [id, record] of Object.entries(records)) {
      if (!wanted || wanted.has(id)) out[id] = { state: record.state, startedAt: record.startedAt };
    }
    return out;
  }

  /** False without a data directory: messages kept while learning could not outlive a restart. */
  start(agentId) {
    if (!this.file || !AGENT_ID_RE.test(String(agentId ?? ''))) return false;
    const records = this.#read();
    if (records[agentId]) return false;
    this.#write({ ...records, [agentId]: { state: 'learning', startedAt: this.now(), finishedAt: null, pending: [] } });
    return true;
  }

  /** Keeps a message sent while learning; false when the Bot is not learning (then it is not kept here). */
  addPending(agentId, { text = '', files = [], messageId } = {}) {
    const records = this.#read(), record = records[agentId];
    if (record?.state !== 'learning') return false;
    const item = {
      at: this.now(),
      text: String(text ?? '').slice(0, MAX_PENDING_CHARS),
      ...(typeof messageId === 'string' && messageId ? { messageId } : {}),
      ...(Array.isArray(files) && files.length ? { files: files.slice(0, MAX_FILES).map(file => ({
        path: String(file?.path ?? ''), ...(file?.name ? { name: String(file.name).slice(0, 200) } : {}) })) } : {}),
    };
    this.#write({ ...records, [agentId]: { ...record, pending: [...record.pending, item].slice(-MAX_PENDING) } });
    return true;
  }

  /** Ends the period; returns the kept messages (null when it was not learning). */
  finish(agentId) {
    const records = this.#read(), record = records[agentId];
    if (record?.state !== 'learning') return null;
    this.#write({ ...records, [agentId]: { ...record, state: 'done', finishedAt: this.now(), pending: [] } });
    return record.pending;
  }

  forget(agentIds) {
    const records = this.#read(), next = { ...records };
    let changed = false;
    for (const id of agentIds ?? []) if (next[id]) { delete next[id]; changed = true; }
    if (changed) this.#write(next);
    return changed;
  }
}

const shared = new Map();
/** One state per data directory in this process, so the message path and the RPCs see the same. */
export function apprenticeLearning(dataDir = defaultDataDir()) {
  let state = shared.get(dataDir);
  if (!state) { state = new ApprenticeLearningState(dataDir); shared.set(dataDir, state); }
  return state;
}
export const isApprenticeLearning = (agentId, dataDir) => apprenticeLearning(dataDir).isLearning(agentId);

/** A group member's turn runner under which an apprentice still learning passes (says nothing). */
export function silentWhileLearning(runMember, isLearning = id => isApprenticeLearning(id)) {
  return async (tm, memberId, ...rest) => (isLearning(memberId)
    ? { result: { skipped: 'learning' }, cancelled: false }
    : await runMember(tm, memberId, ...rest));
}

// ---- what the Bot says ----

const DUTY_MARKER = /^\s*(?:[-*•·・●○▪◦]|\d{1,2}\s*[.、)）]|[（(]\d{1,2}[)）]|[①-⑳]|[一二三四五六七八九十]{1,2}\s*[、.])\s*/;
const DUTY_HEADING = /^(?:主要职责|工作职责|岗位职责|职责|我会做的事|duties|responsibilities)\s*[：:]\s*/i;

/** The duties of a description as at most eight plain lines (the clients list them the same way). */
export function dutyLines(description) {
  const out = [];
  for (const raw of String(description ?? '').replace(/\r/g, '').split('\n')) {
    const item = raw.replace(DUTY_HEADING, '').replace(DUTY_MARKER, '').replace(/[。；;，,、\s]+$/, '').trim();
    if (!item || (item.length <= 20 && /[：:]$/.test(item)) || out.includes(item)) continue;
    out.push(item);
    if (out.length === MAX_DUTIES) break;
  }
  return out;
}

/**
 * The message that ends the period. A blank line ends the list, or Markdown reads the closing lines
 * as part of the last duty.
 */
export function learningSummary({ title, description, learned = 0, skills = [] }) {
  const job = String(title ?? '').replace(/\s+/g, ' ').trim().slice(0, 120);
  const duties = dutyLines(description);
  const intro = job ? `学完了。我是${job}` : '学完了';
  const head = [duties.length ? `${intro}，我会做这些事：` : `${intro}。`];
  duties.forEach((item, index) => head.push(`${index + 1}. ${item}`));
  const tail = [];
  if (learned > 0) tail.push(`从知识库记下了 ${learned} 条资料。`);
  // Skills installed from GitHub (host/server/skill-learning.mjs); they show in the Bot's skills.
  const names = (Array.isArray(skills) ? skills : []).map(name => String(name ?? '').replace(/\s+/g, ' ').trim().slice(0, 80)).filter(Boolean);
  if (names.length) tail.push(`从 GitHub 学了 ${names.length} 个技能：${names.join('、')}。`);
  tail.push('有活直接交给我；哪里不对也直接告诉我。');
  return head.join('\n') + (duties.length ? '\n\n' : '\n') + tail.join('\n');
}

/** The hidden prompt of the one turn that takes the messages kept while learning. */
export function pendingPrompt(pending) {
  const lines = ['[学习结束] 你刚学完这份工作，已经把学到的职责发给了用户。学习期间用户发来了下面这些消息，当时只自动回复了「我还在学习中，学完会接着处理」。现在按你的岗位和职责一并处理它们；已经过时或重复的就合并处理，用 SendToUser 回复用户。不要提及这条说明。'];
  pending.forEach((item, index) => {
    const files = (item.files ?? []).map(file => `${file.name || file.path}（${file.path}）`).join('、');
    lines.push(`${index + 1}. ${item.text || '（只发了附件）'}${files ? `\n   附件：${files}` : ''}`);
  });
  return lines.join('\n');
}
