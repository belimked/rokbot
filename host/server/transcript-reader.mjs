// Read-only access to the Bots' conversations for the help center (help-cases.mjs).
//
// The Host service runs in the same container and as the same user as the runtime, so it opens the
// files directly instead of asking the runtime over an RPC: nothing here is reachable from a device.
//   <hostData>/agents/<agentId>/store.db          transcript_entries(seq, id, entry JSON)
//   <hostData>/agents/<agentId>/profile.json      name, title
//   <hostData>/agents/<agentId>/group.json        present for a group room
//   <hostData>/tool-execution-journal/<sha256(conversation)>/<sha256(turn, call)>/{intent.json,result.v8}
//   <data>/usage/<UTC day>.jsonl                  model requests; "cancelled" marks a turn the person stopped
//
// Every store.db is opened read-only (never written, never checkpointed: a WAL database keeps
// working for the runtime), and statements are short so no long read transaction holds back its
// checkpoints. The reading runs in a worker thread, so a large database does not block the
// service's event loop; a range is found by binary search on seq, never by loading the whole table.
//
// Which Bots there are comes from the runtime's current roster (listAgents), never from the agents/
// directory or the ownership records: a deleted Bot whose directory or record was left behind is
// not on it. Whose a Bot is follows the product's own rule, TenantStore#canAccessAgent, passed in
// as `canAccess`: the recorded owner, or the primary account when there is no record (as the clients
// show it). A disabled or unknown account has none, and a Bot whose recorded owner is gone is no
// one's (canAccessAgent gives it to that owner only, who cannot ask).
import { createHash } from 'node:crypto';
import { closeSync, fstatSync, lstatSync, openSync, readdirSync, readFileSync, constants } from 'node:fs';
import { join } from 'node:path';
import { deserialize } from 'node:v8';
import { Worker } from 'node:worker_threads';

export const AGENT_ID_RE = /^[A-Za-z0-9_-]{1,128}$/;
// tenants.mjs VALID_USER_ID_RE (not imported: the worker loads this module and needs nothing else).
const USER_ID_RE = /^[a-z0-9][a-z0-9_-]{1,62}$/;
/** Characters of one entry's text kept from the database: well above what leaves the Host (1000). */
export const READ_TEXT_CHARS = 4000;
export const DEFAULT_MAX_ROWS = 5000;
const MAX_TOTAL_CHARS = 6_000_000;
const RAW_ENTRY_BYTES = 256 * 1024;
const BATCH = 500;
const SLACK_MS = 10 * 60_000;
const PAST_UNTIL_ROWS = 50;
const SMALL_FILE = 64 * 1024;
const MAX_RESULT_FILE = 4 * 1024 * 1024;
const MAX_JOURNAL_CALLS = 20_000;
const MAX_LEDGER_FILE = 64 * 1024 * 1024;
const WORKER_TIMEOUT_MS = 90_000;

/** The failure notice a turn leaves in the chat (host/runtime/turn-failure-notice.mjs). */
export const FAILURE_NOTICE_RE = /^⚠️ ?(这次没能回复。|这次没有做完就中断了。|I couldn't reply this time\. ?|I was interrupted before finishing\. ?)/;

const str = value => (typeof value === 'string' ? value : '');
const clip = (value, limit = READ_TEXT_CHARS) => { const text = str(value); return text.length > limit ? text.slice(0, limit) : text; };

/** A regular file read whole when it is no larger than `limit`, refusing links; null otherwise. */
function readSmallFile(path, limit = SMALL_FILE) {
  let fd;
  try {
    fd = openSync(path, constants.O_RDONLY | constants.O_NOFOLLOW | (constants.O_NONBLOCK ?? 0));
    const info = fstatSync(fd);
    if (!info.isFile() || info.size > limit) return null;
    return readFileSync(fd);
  } catch { return null; }
  finally { if (fd !== undefined) try { closeSync(fd); } catch {} }
}
const readJsonFile = (path, limit) => { const raw = readSmallFile(path, limit); if (!raw) return null; try { return JSON.parse(raw.toString('utf8')); } catch { return null; } };

const isRealDirectory = path => { try { const info = lstatSync(path); return info.isDirectory() && !info.isSymbolicLink(); } catch { return false; } };
const isRealFile = path => { try { const info = lstatSync(path); return info.isFile() && !info.isSymbolicLink(); } catch { return false; } };

/** The agent's directory when the id is well formed and the directory is a real one (no link). */
export function agentDirectory(hostDataDir, agentId) {
  if (!hostDataDir || typeof agentId !== 'string' || !AGENT_ID_RE.test(agentId)) return null;
  const root = join(hostDataDir, 'agents');
  const dir = join(root, agentId);
  return isRealDirectory(root) && isRealDirectory(dir) ? dir : null;
}

/** { name, title, isGroup } from the agent's own files; null when the Bot has no directory. */
export function agentProfile(hostDataDir, agentId) {
  const dir = agentDirectory(hostDataDir, agentId);
  if (!dir) return null;
  const profile = readJsonFile(join(dir, 'profile.json')) ?? {};
  return {
    agentId,
    name: str(profile.name).trim().slice(0, 120) || agentId.slice(0, 8),
    title: str(profile.title).trim().slice(0, 200),
    isGroup: isRealFile(join(dir, 'group.json')),
  };
}

/**
 * The rows of a listAgents reply (an array, or { agents }), each id once. Throws on any other
 * shape: a roster that cannot be read is not an empty one.
 */
export function rosterRows(value) {
  const rows = Array.isArray(value) ? value : Array.isArray(value?.agents) ? value.agents : null;
  if (!rows) throw Object.assign(new Error('roster unavailable'), { code: 'roster-unavailable' });
  const seen = new Set();
  return rows.filter(row => {
    const id = row?.id;
    if (typeof id !== 'string' || !AGENT_ID_RE.test(id) || seen.has(id)) return false;
    seen.add(id);
    return true;
  });
}

/** A roster row as a Bot: its name and title from the roster, falling back to its own files. */
export function rosterBot(hostDataDir, row) {
  const profile = agentProfile(hostDataDir, row.id);
  if (!profile) return null; // no real directory of its own: nothing to read
  const name = str(row.name).trim().slice(0, 120), title = str(row.title).trim().slice(0, 200);
  return { agentId: row.id, name: name || profile.name, title: title || profile.title, isGroup: row.isGroup === true || profile.isGroup };
}

/** The enabled account a Bot of the roster belongs to under `canAccess`, or null. */
export function botOwner(agentId, users, canAccess) {
  const owners = (users ?? []).filter(user => user && !user.disabled && typeof user.id === 'string' && USER_ID_RE.test(user.id) && canAccess(user.id, agentId) === true);
  return owners.length === 1 ? owners[0] : null;
}

/** The enabled account of that id, or null. */
export function enabledUser(userId, users) {
  if (typeof userId !== 'string' || !USER_ID_RE.test(userId)) return null;
  const user = (users ?? []).find(item => item?.id === userId);
  return user && !user.disabled ? user : null;
}

export const publicName = user => str(user.displayName || user.username).slice(0, 64);

/**
 * The account and its Bots, or null when the account is unknown or disabled. `users` are the
 * public user records (auth.users()), `agents` the runtime's roster (listAgents) and
 * `canAccess(userId, agentId)` the product's ownership rule (TenantStore#canAccessAgent).
 */
export function accountBots({ userId, users, agents, canAccess, hostDataDir }) {
  const user = enabledUser(userId, users);
  if (!user) return null;
  const bots = [];
  for (const row of rosterRows(agents)) {
    if (botOwner(row.id, users, canAccess)?.id !== user.id) continue;
    const bot = rosterBot(hostDataDir, row);
    if (bot) bots.push(bot);
  }
  return { user: { id: user.id, name: publicName(user) }, bots };
}

/**
 * One transcript entry as what the help center sees: `who` is user, bot or event (system content
 * such as the failure notice). Entries that say nothing to a reader give null; a failed tool step
 * gives { kind: 'tool', failed } with no text.
 */
export function normalizeEntry(entry, seq = 0) {
  if (!entry || typeof entry !== 'object' || entry.branched === true) return null;
  const at = Number(entry.timestampMs);
  if (!Number.isFinite(at) || at <= 0) return null;
  const base = { seq: Number(seq) || 0, id: str(entry.id).slice(0, 200), at };
  const author = entry.author && typeof entry.author === 'object'
    ? { authorId: str(entry.author.id).slice(0, 128), authorName: str(entry.author.name).slice(0, 120) } : {};
  switch (entry.kind) {
    case 'message': {
      const text = clip(entry.content).trim();
      if (!text) return null;
      if (entry.role === 'user') return { ...base, who: 'user', type: 'text', text };
      if (entry.role === 'assistant') return { ...base, who: 'bot', type: 'text', text, ...author };
      return null;
    }
    case 'user-attachment':
      return { ...base, who: 'user', type: 'attachment', text: `[上传文件：${clip(entry.file_name, 200)}]` };
    case 'send-message': {
      const message = entry.message && typeof entry.message === 'object' ? entry.message : {};
      const type = str(message.type);
      if (type === 'text') {
        const text = clip(message.content).trim();
        if (!text) return null;
        if (FAILURE_NOTICE_RE.test(text)) return { ...base, who: 'event', type: 'failure-notice', text, ...author };
        return { ...base, who: 'bot', type: 'text', text, ...author };
      }
      if (type === 'attachment') return { ...base, who: 'bot', type: 'attachment', text: `[发送文件：${clip(message.file_name, 200)}]`, ...author };
      if (type === 'widget') return { ...base, who: 'bot', type: 'widget', text: '[发了一张卡片]', ...author };
      if (type === 'secret-request') return { ...base, who: 'event', type, text: '[请用户填写凭证]', ...author };
      if (type === 'auto-review-approval' || type === 'local-tool-permission') return { ...base, who: 'event', type, text: '[请用户批准一项操作]', ...author };
      return type ? { ...base, who: 'event', type: 'other', text: `[${type.slice(0, 40)}]`, ...author } : null;
    }
    case 'notice': {
      const text = clip(entry.text).trim();
      return text ? { ...base, who: 'event', type: 'notice', text } : null;
    }
    case 'event': {
      const type = str(entry.event?.type).slice(0, 60);
      return type ? { ...base, who: 'event', type: 'event', text: `[事件：${type}]` } : null;
    }
    case 'voice-call':
      return { ...base, who: 'event', type: 'voice-call', text: '[语音通话]' };
    case 'tool-call':
      return entry.status === 'failed' ? { ...base, who: 'event', type: 'tool', failed: true, toolName: str(entry.name).slice(0, 80), text: '' } : null;
    default:
      return null;
  }
}

// ---- the database (runs in the worker) ----

function openReadOnly(DatabaseSync, path) {
  const db = new DatabaseSync(path, { readOnly: true });
  try {
    db.exec('PRAGMA busy_timeout = 3000');
    db.exec('PRAGMA query_only = 1');
    return db;
  } catch (error) { try { db.close(); } catch {} throw error; }
}

/**
 * Entries of one store.db with `since <= at <= until`, oldest first. At most `maxRows` rows are
 * read; with `newest` the most recent ones are kept when there are more. `truncated` says so.
 */
export function readTranscriptRangeSync(DatabaseSync, dbPath, { since = 0, until = Number.MAX_SAFE_INTEGER, maxRows = DEFAULT_MAX_ROWS, newest = false } = {}) {
  const db = openReadOnly(DatabaseSync, dbPath);
  try {
    const bounds = db.prepare('SELECT MIN(seq) AS lo, MAX(seq) AS hi FROM transcript_entries').get();
    if (bounds?.lo == null) return { entries: [], truncated: false };
    const stampAt = db.prepare(`SELECT seq, json_extract(entry, '$.timestampMs') AS at FROM transcript_entries
      WHERE seq >= ? AND json_type(entry, '$.timestampMs') IN ('integer', 'real') ORDER BY seq LIMIT 1`);
    // The first seq whose time is at or after `time` (hi + 1 when none): times grow with seq, give or take.
    const firstAtOrAfter = time => {
      let lo = Number(bounds.lo), hi = Number(bounds.hi) + 1;
      while (lo < hi) {
        const mid = Math.floor((lo + hi) / 2);
        const row = stampAt.get(mid);
        if (!row) { hi = mid; continue; }
        if (Number(row.at) < time) lo = Number(row.seq) + 1; else hi = mid;
      }
      return lo;
    };
    let start = firstAtOrAfter(since - SLACK_MS);
    const end = firstAtOrAfter(until + SLACK_MS); // exclusive, before the slack rows below
    let truncated = false;
    if (newest && end - start > maxRows) { start = Math.max(start, end - maxRows); truncated = true; }
    const page = db.prepare(`SELECT seq, length(entry) AS size, CASE WHEN length(entry) <= ${RAW_ENTRY_BYTES} THEN entry END AS entry
      FROM transcript_entries WHERE seq >= ? ORDER BY seq LIMIT ${BATCH}`);
    const big = db.prepare(`SELECT json_extract(entry, '$.kind') AS kind, json_extract(entry, '$.id') AS id, json_extract(entry, '$.role') AS role,
      substr(json_extract(entry, '$.content'), 1, ${READ_TEXT_CHARS}) AS content, json_extract(entry, '$.timestampMs') AS timestampMs,
      json_extract(entry, '$.branched') AS branched, json_extract(entry, '$.message.type') AS mtype,
      substr(json_extract(entry, '$.message.content'), 1, ${READ_TEXT_CHARS}) AS mcontent, json_extract(entry, '$.message.file_name') AS mfile,
      json_extract(entry, '$.author.id') AS authorId, json_extract(entry, '$.author.name') AS authorName,
      json_extract(entry, '$.file_name') AS file, substr(json_extract(entry, '$.text'), 1, ${READ_TEXT_CHARS}) AS text,
      json_extract(entry, '$.event.type') AS eventType, json_extract(entry, '$.status') AS status, json_extract(entry, '$.name') AS name
      FROM transcript_entries WHERE seq = ?`);
    const entries = [];
    let next = start, rows = 0, chars = 0, pastUntil = 0;
    scan: for (;;) {
      const batch = page.all(next);
      if (batch.length === 0) break;
      for (const row of batch) {
        next = Number(row.seq) + 1;
        if (++rows > maxRows) { truncated = true; break scan; }
        let entry = null;
        if (row.entry != null) { try { entry = JSON.parse(row.entry); } catch { entry = null; } }
        else {
          const f = big.get(row.seq);
          if (f) entry = { kind: f.kind, id: f.id, role: f.role, content: f.content, timestampMs: f.timestampMs, branched: f.branched === 1 || f.branched === true,
            message: { type: f.mtype, content: f.mcontent, file_name: f.mfile }, author: f.authorId || f.authorName ? { id: f.authorId, name: f.authorName } : undefined,
            file_name: f.file, text: f.text, event: { type: f.eventType }, status: f.status, name: f.name };
        }
        const item = normalizeEntry(entry, row.seq);
        if (!item) continue;
        if (item.at > until) { if (Number(row.seq) >= end && ++pastUntil >= PAST_UNTIL_ROWS) break scan; continue; }
        pastUntil = 0;
        if (item.at < since) continue;
        chars += item.text.length;
        if (chars > MAX_TOTAL_CHARS) { truncated = true; break scan; }
        entries.push(item);
      }
    }
    entries.sort((a, b) => a.at - b.at || a.seq - b.seq);
    return { entries, truncated };
  } finally {
    try { db.close(); } catch {}
  }
}

function sqlite() {
  try { return process.getBuiltinModule('node:sqlite').DatabaseSync; }
  catch { throw new Error('node:sqlite unavailable'); }
}

const sha256 = text => createHash('sha256').update(text).digest('hex');

/** The text of a failed tool result: the first raw error message, or the result text. */
function toolErrorText(result) {
  const high = result?.providerOptions?.cursor?.highLevelToolCallResult;
  const raw = Array.isArray(high?.rawErrorMessages) ? high.rawErrorMessages.find(item => typeof item === 'string' && item.trim()) : '';
  if (raw) return clip(raw, 2000);
  const part = Array.isArray(result?.content) ? result.content.find(item => item?.type === 'tool-result') : null;
  if (typeof part?.result === 'string') return clip(part.result, 2000);
  return clip(high?.output?.message, 2000);
}

/**
 * The tool calls of these Bots (and their sub-agents) that started in [since, until], from the
 * runtime's tool journal: { agentId, turnId, toolCallId, toolName, at, isError, cancelled, error }.
 */
export function readToolJournalSync(hostDataDir, agentIds, { since = 0, until = Number.MAX_SAFE_INTEGER } = {}) {
  const wanted = new Set(agentIds ?? []);
  const base = join(hostDataDir, 'tool-execution-journal');
  if (!wanted.size || !isRealDirectory(base)) return [];
  const own = new Map([...wanted].map(id => [sha256(id), id]));
  const calls = [];
  let names;
  try { names = readdirSync(base); } catch { return []; }
  for (const name of names) {
    if (!/^[a-f0-9]{64}$/.test(name)) continue;
    const dir = join(base, name);
    if (!isRealDirectory(dir)) continue;
    let agentId = own.get(name);
    if (!agentId) {
      const scope = readJsonFile(join(dir, 'scope.json'), 4096);
      const root = str(scope?.rootConversationId);
      if (!wanted.has(root) || sha256(str(scope?.conversationId)) !== name) continue;
      agentId = root;
    }
    let turns;
    try { turns = readdirSync(dir); } catch { continue; }
    for (const turn of turns) {
      if (calls.length >= MAX_JOURNAL_CALLS) return calls;
      if (!/^[a-f0-9]{64}$/.test(turn)) continue;
      const callDir = join(dir, turn);
      const intent = readJsonFile(join(callDir, 'intent.json'), 8192);
      const at = Date.parse(str(intent?.startedAt));
      if (!Number.isFinite(at) || at < since || at > until) continue;
      let isError = false, cancelled = false, error = '';
      const raw = readSmallFile(join(callDir, 'result.v8'), MAX_RESULT_FILE);
      if (raw) {
        try {
          const record = deserialize(raw);
          const result = record?.result;
          isError = result?.providerOptions?.cursor?.highLevelToolCallResult?.isError === true;
          if (isError) {
            error = toolErrorText(result);
            cancelled = /Cancellation was observed|aborted/i.test(error) && /UNKNOWN|abort/i.test(error);
          }
        } catch { /* unreadable: not counted as a failure */ }
      }
      calls.push({ agentId, turnId: str(intent?.turnId).slice(0, 128), toolCallId: str(intent?.toolCallId).slice(0, 200),
        toolName: str(intent?.toolName).slice(0, 80), at, isError, cancelled, error });
    }
  }
  return calls.sort((a, b) => a.at - b.at);
}

const utcDay = time => new Date(time).toISOString().slice(0, 10);

/** Chat requests the person cancelled (or that a newer message replaced): { agentId, at }. */
export function readCancellationsSync(usageDir, agentIds, { since = 0, until = Date.now() } = {}) {
  const wanted = new Set(agentIds ?? []), out = [];
  if (!wanted.size || !usageDir) return out;
  const days = new Set();
  for (let t = since - 86_400_000; t <= until + 86_400_000; t += 86_400_000) days.add(utcDay(t));
  for (const day of days) {
    const raw = readSmallFile(join(usageDir, `${day}.jsonl`), MAX_LEDGER_FILE);
    if (!raw) continue;
    for (const line of raw.toString('utf8').split('\n')) {
      if (!line.includes('"cancelled"')) continue;
      let row; try { row = JSON.parse(line); } catch { continue; }
      const at = Date.parse(row?.at);
      if (row?.status === 'cancelled' && (row.kind === 'chat' || row.kind === 'subagent') && wanted.has(row.agentId) && at >= since && at <= until) {
        out.push({ agentId: row.agentId, at });
      }
    }
  }
  return out.sort((a, b) => a.at - b.at);
}

/**
 * Runs in the worker: `bots` [{ agentId, since, until, maxRows, newest }] plus the tool journal and
 * cancellations of the same Bots over [since, until].
 */
export function readConversationsSync({ hostDataDir, usageDir, bots, since, until, journal = true }) {
  const DatabaseSync = sqlite();
  const transcripts = {};
  for (const bot of bots) {
    const dir = agentDirectory(hostDataDir, bot.agentId);
    const dbPath = dir && join(dir, 'store.db');
    if (!dbPath || !isRealFile(dbPath)) { transcripts[bot.agentId] = { entries: [], truncated: false }; continue; }
    transcripts[bot.agentId] = readTranscriptRangeSync(DatabaseSync, dbPath, bot);
  }
  const ids = bots.map(bot => bot.agentId);
  return {
    transcripts,
    tools: journal ? readToolJournalSync(hostDataDir, ids, { since, until }) : [],
    cancellations: journal ? readCancellationsSync(usageDir, ids, { since, until }) : [],
  };
}

let queue = Promise.resolve();

/**
 * readConversationsSync in a worker thread, one at a time; rejects after `timeoutMs`. A failure says
 * nothing about the conversations (only that the read failed).
 */
export function readConversations(job, { timeoutMs = WORKER_TIMEOUT_MS } = {}) {
  const run = queue.then(() => new Promise((resolve, reject) => {
    let worker;
    try {
      worker = new Worker(new URL('./transcript-reader-worker.mjs', import.meta.url), {
        workerData: job, resourceLimits: { maxOldGenerationSizeMb: 512 }, stdout: true, stderr: true,
      });
    } catch (error) { reject(error); return; }
    let done = false;
    const finish = (error, value) => {
      if (done) return;
      done = true;
      clearTimeout(timer);
      void worker.terminate().catch(() => {});
      if (error) reject(error); else resolve(value);
    };
    const timer = setTimeout(() => finish(new Error('read timed out')), timeoutMs);
    timer.unref?.();
    worker.once('message', message => (message?.ok ? finish(null, message.value) : finish(new Error(String(message?.error ?? 'read failed').slice(0, 200)))));
    worker.once('error', error => finish(error));
    worker.once('exit', () => finish(new Error('reader exited')));
  }));
  queue = run.catch(() => {});
  return run;
}
