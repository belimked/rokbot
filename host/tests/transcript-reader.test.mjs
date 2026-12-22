import assert from 'node:assert/strict';
import { mkdtempSync, mkdirSync, rmSync, statSync, symlinkSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { DatabaseSync } from 'node:sqlite';
import test from 'node:test';
import {
  accountBots, agentDirectory, botOwner, normalizeEntry, readCancellationsSync, readConversations, readConversationsSync,
  readToolJournalSync, readTranscriptRangeSync, READ_TEXT_CHARS, rosterRows,
} from '../server/transcript-reader.mjs';
import { PRIMARY_USER_ID, TenantStore } from '../server/tenants.mjs';
import { appendEntries, botText, failureNotice, userMessage, writeBot, writeToolCall, writeUsage } from './help-cases-fixture.mjs';

const T0 = Date.UTC(2026, 11, 21, 2, 0, 0);
const temp = t => { const dir = mkdtempSync(join(tmpdir(), 'rokbot-transcript-')); t.after(() => rmSync(dir, { recursive: true, force: true })); return dir; };

test('normalizeEntry: user, bot and event, and nothing for what a reader would not see', () => {
  assert.deepEqual(normalizeEntry(userMessage('u1', T0, ' 帮我做报价单 '), 3), { seq: 3, id: 'u1', at: T0, who: 'user', type: 'text', text: '帮我做报价单' });
  assert.equal(normalizeEntry(botText('b1', T0, '好的'), 4).who, 'bot');
  assert.equal(normalizeEntry({ kind: 'message', id: 'a', role: 'assistant', content: '嗯', timestampMs: T0 }).who, 'bot');
  const notice = normalizeEntry(failureNotice('n', T0));
  assert.equal(notice.who, 'event');
  assert.equal(notice.type, 'failure-notice');
  assert.equal(normalizeEntry({ kind: 'user-attachment', id: 'f', file_name: 'a.xlsx', timestampMs: T0 }).text, '[上传文件：a.xlsx]');
  assert.equal(normalizeEntry({ kind: 'send-message', id: 's', message: { type: 'secret-request', name: 'KEY' }, timestampMs: T0 }).who, 'event');
  assert.equal(normalizeEntry({ kind: 'send-message', id: 'w', message: { type: 'widget', html: '<b>x</b>' }, timestampMs: T0 }).text, '[发了一张卡片]');
  assert.equal(normalizeEntry({ kind: 'event', id: 'e', event: { type: 'automation-changed' }, timestampMs: T0 }).text, '[事件：automation-changed]');
  assert.deepEqual(normalizeEntry({ kind: 'tool-call', id: 't', name: 'Shell', status: 'failed', timestampMs: T0 }),
    { seq: 0, id: 't', at: T0, who: 'event', type: 'tool', failed: true, toolName: 'Shell', text: '' });
  // Group rooms say who wrote.
  assert.deepEqual(normalizeEntry(botText('g', T0, '收到', { author: { id: 'bot-2', name: '小王' } })).authorName, '小王');
  for (const entry of [null, {}, userMessage('x', T0, '  '), userMessage('x', 0, 'a'), { ...userMessage('x', T0, 'a'), branched: true },
    { kind: 'message', role: 'system', content: 'x', timestampMs: T0 }, { kind: 'tool-call', status: 'completed', timestampMs: T0 }, { kind: 'feedback', timestampMs: T0 }])
    assert.equal(normalizeEntry(entry), null);
  assert.equal(normalizeEntry(userMessage('long', T0, '长'.repeat(READ_TEXT_CHARS + 50))).text.length, READ_TEXT_CHARS);
});

test('readTranscriptRangeSync: a time range by binary search, read only, a large entry by its fields', t => {
  const dir = temp(t);
  const entries = [];
  for (let i = 0; i < 2000; i++) entries.push(i % 2 ? botText(`b${i}`, T0 + i * 60_000, `回复 ${i}`) : userMessage(`u${i}`, T0 + i * 60_000, `问题 ${i}`));
  entries.push(userMessage('huge', T0 + 2000 * 60_000, `大${'x'.repeat(300 * 1024)}`));
  writeBot(dir, 'bot-1', { entries });
  const db = join(dir, 'agents', 'bot-1', 'store.db');
  const before = statSync(db).mtimeMs;
  const range = readTranscriptRangeSync(DatabaseSync, db, { since: T0 + 100 * 60_000, until: T0 + 110 * 60_000 });
  assert.deepEqual(range.entries.map(e => e.id), Array.from({ length: 11 }, (_, i) => (100 + i) % 2 ? `b${100 + i}` : `u${100 + i}`));
  assert.equal(range.truncated, false);
  // More rows than allowed: the oldest, or with `newest` the most recent; both say truncated.
  const capped = readTranscriptRangeSync(DatabaseSync, db, { since: T0, until: T0 + 1999 * 60_000, maxRows: 50 });
  assert.equal(capped.truncated, true);
  assert.ok(capped.entries.length <= 50 && capped.entries[0].id === 'u0');
  const newest = readTranscriptRangeSync(DatabaseSync, db, { since: T0, until: T0 + 1999 * 60_000, maxRows: 50, newest: true });
  assert.equal(newest.truncated, true);
  assert.equal(newest.entries.at(-1).id, 'b1999');
  // A huge entry is not parsed whole; its text is cut to READ_TEXT_CHARS.
  const huge = readTranscriptRangeSync(DatabaseSync, db, { since: T0 + 2000 * 60_000, until: T0 + 2000 * 60_000 });
  assert.equal(huge.entries[0].text.length, READ_TEXT_CHARS);
  assert.equal(statSync(db).mtimeMs, before);
  // The read-only connection cannot write.
  const ro = new DatabaseSync(db, { readOnly: true });
  assert.throws(() => ro.exec("INSERT INTO transcript_entries (id, entry) VALUES ('z', '{}')"));
  ro.close();
});

test('readConversationsSync: reads while the runtime writes (WAL) and never blocks it', t => {
  const dir = temp(t);
  writeBot(dir, 'bot-1', { entries: [userMessage('u0', T0, '你好')] });
  const writer = new DatabaseSync(join(dir, 'agents', 'bot-1', 'store.db'));
  writer.exec('BEGIN IMMEDIATE');
  writer.prepare('INSERT INTO transcript_entries (id, entry) VALUES (?, ?)').run('u1', JSON.stringify(userMessage('u1', T0 + 1000, '未提交')));
  // An open write transaction: the reader sees the committed state and returns.
  const during = readConversationsSync({ hostDataDir: dir, bots: [{ agentId: 'bot-1', since: T0 - 1, until: T0 + 5000 }], since: T0 - 1, until: T0 + 5000 });
  assert.deepEqual(during.transcripts['bot-1'].entries.map(e => e.id), ['u0']);
  writer.exec('COMMIT');
  writer.close();
  appendEntries(dir, 'bot-1', [botText('b2', T0 + 2000, '好')]);
  const after = readConversationsSync({ hostDataDir: dir, bots: [{ agentId: 'bot-1', since: T0 - 1, until: T0 + 5000 }], since: T0 - 1, until: T0 + 5000 });
  assert.deepEqual(after.transcripts['bot-1'].entries.map(e => e.id), ['u0', 'u1', 'b2']);
  // A Bot with no database is empty, not an error.
  mkdirSync(join(dir, 'agents', 'bot-2'));
  assert.deepEqual(readConversationsSync({ hostDataDir: dir, bots: [{ agentId: 'bot-2' }] }).transcripts['bot-2'], { entries: [], truncated: false });
});

test('agentDirectory refuses odd ids and links; accountBots: the roster, under the product\'s ownership rule', async t => {
  const dir = temp(t);
  const hostDataDir = join(dir, 'host-data');
  const tenants = await new TenantStore(dir, { hostDataDir }).load();
  writeBot(hostDataDir, 'mine', { name: '小张', title: '外贸跟单' });
  writeBot(hostDataDir, 'theirs', { name: '小王' });
  writeBot(hostDataDir, 'unowned', { name: '老 Bot' });
  writeBot(hostDataDir, 'room', { name: '群', group: { members: ['mine'] } });
  writeBot(hostDataDir, 'deleted', { name: 'New Agent' });
  writeBot(hostDataDir, 'orphaned', { name: '前同事的' });
  writeBot(hostDataDir, 'gone-from-roster', { name: '删了' });
  symlinkSync(join(hostDataDir, 'agents', 'theirs'), join(hostDataDir, 'agents', 'linked'));
  writeFileSync(join(hostDataDir, 'agents', 'active-agent.json'), '{}');
  assert.equal(agentDirectory(hostDataDir, '../agents/mine'), null);
  assert.equal(agentDirectory(hostDataDir, 'linked'), null);
  assert.equal(agentDirectory(hostDataDir, 'active-agent.json'), null);
  for (const [id, owner] of [['mine', 'alice'], ['room', 'alice'], ['theirs', 'bob'], ['linked', 'alice'], ['orphaned', 'ex-staff'], ['gone-from-roster', 'alice'], ['carols', 'carol']])
    await tenants.assignAgentOwner(id, owner);
  writeBot(hostDataDir, 'carols', { name: '小赵' });
  const users = [{ id: 'alice', username: 'alice', displayName: '小明' }, { id: 'bob', username: 'bob' }, { id: 'carol', username: 'carol', disabled: true },
    { id: PRIMARY_USER_ID, username: 'admin', isPrimary: true }];
  // The runtime's roster: not the deleted Bot (its directory is still there), not the one whose record outlived it.
  const roster = { agents: ['mine', 'theirs', 'unowned', 'room', 'orphaned', 'linked', 'carols'].map(id => ({ id, name: id === 'room' ? '销售群' : '', title: '', isGroup: id === 'room' })) };
  const args = userId => ({ userId, users, agents: roster, canAccess: (u, a) => tenants.canAccessAgent(u, a), hostDataDir });
  const alice = accountBots(args('alice'));
  assert.deepEqual(alice.user, { id: 'alice', name: '小明' });
  assert.deepEqual(alice.bots.map(bot => [bot.agentId, bot.name, bot.title, bot.isGroup]), [['mine', '小张', '外贸跟单', false], ['room', '销售群', '', true]]);
  assert.deepEqual(accountBots(args('bob')).bots.map(bot => bot.agentId), ['theirs']);
  // No ownership record: the primary account's, as the clients show it; nobody else's.
  assert.deepEqual(accountBots(args(PRIMARY_USER_ID)).bots.map(bot => bot.agentId), ['unowned']);
  assert.equal(accountBots(args('carol')), null, 'disabled account');
  assert.equal(accountBots(args('nobody')), null, 'unknown account');
  assert.equal(accountBots(args('../x')), null);
  // A Bot whose recorded owner is gone is no one's.
  for (const userId of ['alice', 'bob', PRIMARY_USER_ID]) assert.ok(!accountBots(args(userId)).bots.some(bot => bot.agentId === 'orphaned'));
  assert.equal(botOwner('orphaned', users, (u, a) => tenants.canAccessAgent(u, a)), null);
  assert.equal(botOwner('carols', users, (u, a) => tenants.canAccessAgent(u, a)), null, 'a disabled account\'s Bot');
  // A reply that is not a roster is not an empty one.
  for (const bad of [null, {}, { agents: 'x' }, 'oops']) assert.throws(() => rosterRows(bad), { code: 'roster-unavailable' });
  assert.deepEqual(rosterRows([{ id: 'a' }, { id: 'a' }, { id: '../b' }, null]).map(row => row.id), ['a']);
});

test('the tool journal and the cancelled requests are read for the given Bots only', t => {
  const dir = temp(t), data = temp(t);
  writeToolCall(dir, 'mine', { turnId: 't1', toolCallId: 'c1', toolName: 'Shell', at: T0, isError: true, error: 'exit 1' });
  writeToolCall(dir, 'mine', { turnId: 't1', toolCallId: 'c2', toolName: 'Shell', at: T0 + 1000 });
  writeToolCall(dir, 'mine', { turnId: 't0', toolCallId: 'c0', toolName: 'Read', at: T0 - 86_400_000, isError: true });
  writeToolCall(dir, 'theirs', { turnId: 't9', toolCallId: 'c9', toolName: 'Shell', at: T0, isError: true, error: 'other account' });
  const calls = readToolJournalSync(dir, ['mine'], { since: T0 - 1000, until: T0 + 5000 });
  assert.deepEqual(calls.map(c => [c.agentId, c.toolCallId, c.isError, c.error]), [['mine', 'c1', true, 'exit 1'], ['mine', 'c2', false, '']]);
  assert.deepEqual(readToolJournalSync(dir, [], {}), []);
  writeUsage(data, [
    { at: T0 + 10, kind: 'chat', status: 'cancelled', agentId: 'mine' },
    { at: T0 + 20, kind: 'chat', status: 'ok', agentId: 'mine' },
    { at: T0 + 30, kind: 'chat', status: 'cancelled', agentId: 'theirs' },
    { at: T0 + 40, kind: 'suggestions', status: 'cancelled', agentId: 'mine' },
  ]);
  assert.deepEqual(readCancellationsSync(join(data, 'usage'), ['mine'], { since: T0, until: T0 + 1000 }), [{ agentId: 'mine', at: T0 + 10 }]);
});

test('readConversations runs in a worker, one at a time, and a failure says only that it failed', async t => {
  const dir = temp(t);
  writeBot(dir, 'bot-1', { entries: [userMessage('u0', T0, '你好'), botText('b0', T0 + 1, '你好呀')] });
  const job = { hostDataDir: dir, bots: [{ agentId: 'bot-1', since: T0 - 1, until: T0 + 10 }], since: T0 - 1, until: T0 + 10 };
  const [a, b] = await Promise.all([readConversations(job), readConversations(job)]);
  assert.deepEqual(a.transcripts['bot-1'].entries.map(e => e.who), ['user', 'bot']);
  assert.deepEqual(a, b);
  // A store.db that is not a database.
  writeFileSync(join(dir, 'agents', 'bot-1', 'store.db'), 'not sqlite 帮我做报价单');
  rmSync(join(dir, 'agents', 'bot-1', 'store.db-wal'), { force: true });
  rmSync(join(dir, 'agents', 'bot-1', 'store.db-shm'), { force: true });
  await assert.rejects(readConversations(job), error => !String(error.message).includes('报价单'));
});
