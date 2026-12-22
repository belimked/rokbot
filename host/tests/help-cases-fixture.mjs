// Bot directories as the runtime leaves them (profile.json, store.db with transcript_entries, the
// tool journal, the usage ledger) for the help-cases tests. Made-up conversations only.
import { createHash } from 'node:crypto';
import { mkdirSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { DatabaseSync } from 'node:sqlite';
import { serialize } from 'node:v8';

export const userMessage = (id, at, content, extra = {}) => ({ kind: 'message', id, role: 'user', content, isStreaming: false, timestampMs: at, ...extra });
export const botText = (id, at, content, extra = {}) => ({ kind: 'send-message', id, message: { type: 'text', content }, timestampMs: at, ...extra });
export const failureNotice = (id, at, reason = '模型服务出错了，请稍后再试。', detail = 'HTTP 500 upstream') =>
  botText(id, at, `⚠️ 这次没能回复。${reason}\n\n复制给管理员：\n\`\`\`\n${detail}\n\`\`\``);

/** A Bot with its profile and a store.db holding `entries` (seq in that order). */
export function writeBot(hostDataDir, agentId, { name = 'Bot', title = '', entries = [], group = null, wal = true } = {}) {
  const dir = join(hostDataDir, 'agents', agentId);
  mkdirSync(dir, { recursive: true });
  writeFileSync(join(dir, 'profile.json'), JSON.stringify({ name, title, description: '' }));
  if (group) writeFileSync(join(dir, 'group.json'), JSON.stringify(group));
  const db = new DatabaseSync(join(dir, 'store.db'));
  if (wal) db.exec('PRAGMA journal_mode = WAL');
  db.exec('CREATE TABLE IF NOT EXISTS kv (key TEXT PRIMARY KEY, value BLOB)');
  db.exec('CREATE TABLE IF NOT EXISTS transcript_entries (seq INTEGER PRIMARY KEY, id TEXT UNIQUE, entry TEXT NOT NULL)');
  const insert = db.prepare('INSERT INTO transcript_entries (id, entry) VALUES (?, ?)');
  db.exec('BEGIN');
  for (const entry of entries) insert.run(entry.id, JSON.stringify(entry));
  db.exec('COMMIT');
  db.close();
  return dir;
}

/** Appends entries to an existing store.db (as the runtime would while we read). */
export function appendEntries(hostDataDir, agentId, entries) {
  const db = new DatabaseSync(join(hostDataDir, 'agents', agentId, 'store.db'));
  const insert = db.prepare('INSERT INTO transcript_entries (id, entry) VALUES (?, ?)');
  for (const entry of entries) insert.run(entry.id, JSON.stringify(entry));
  db.close();
}

const sha = text => createHash('sha256').update(text).digest('hex');

/** One tool call in the runtime's journal for a Bot's conversation. */
export function writeToolCall(hostDataDir, agentId, { turnId, toolCallId, toolName, at, isError = false, error = '' }) {
  const dir = join(hostDataDir, 'tool-execution-journal', sha(agentId), sha(`${turnId}\n${toolCallId}`));
  mkdirSync(dir, { recursive: true });
  writeFileSync(join(hostDataDir, 'tool-execution-journal', sha(agentId), 'scope.json'), JSON.stringify({ conversationId: agentId, rootConversationId: agentId }));
  writeFileSync(join(dir, 'intent.json'), JSON.stringify({ version: 1, conversationId: agentId, turnId, toolCallId, toolName, fingerprint: 'f', startedAt: new Date(at).toISOString() }));
  writeFileSync(join(dir, 'result.v8'), serialize({ version: 1, result: { providerOptions: { cursor: { highLevelToolCallResult: { output: {}, isError, rawErrorMessages: error ? [error] : [] } } } } }));
}

/** A usage-ledger row (only what help-cases reads). */
export function writeUsage(dataDir, rows) {
  const dir = join(dataDir, 'usage');
  mkdirSync(dir, { recursive: true });
  const byDay = new Map();
  for (const row of rows) {
    const at = new Date(row.at).toISOString();
    const day = at.slice(0, 10);
    byDay.set(day, `${byDay.get(day) ?? ''}${JSON.stringify({ ...row, at })}\n`);
  }
  for (const [day, text] of byDay) writeFileSync(join(dir, `${day}.jsonl`), text);
}
