// Conversation context and daily failure cases for the help center (contract: Host ↔ 帮助中心 v1).
//
// Only the Host connects to the help center, with the same address and key as /api/host/unread:
//   - every 20 s it fetches GET /api/host/context-requests (someone asked for a person) and answers
//     each with POST /api/host/context: the passages of that person's own Bots that bear on what
//     they wrote, plus their recent failures;
//   - every day from 01:30 Asia/Shanghai (plus a fixed 0–10 minute spread) it posts the day before's
//     failure cases to POST /api/host/failure-cases, retrying every 15 minutes and catching up on the
//     last three days after a restart. What was sent is kept in <data>/help-cases.json.
// The Bots looked at are the runtime's current roster (listAgents), each the account's that the
// product's own rule gives it to (TenantStore#canAccessAgent: the recorded owner, or the primary
// account without a record); without the roster a request gets read-failed and a day is not sent.
// It runs only when the help center is configured; ROKBOT_HELP_CASES=0 turns it off. A help center
// without these endpoints (404) is skipped quietly. Every text is redacted before it leaves; without
// a working redactor nothing is sent (context: status "failed"). Logs never carry conversation text.
import { createHash } from 'node:crypto';
import { readFile } from 'node:fs/promises';
import { join } from 'node:path';
import { JsonStore } from './storage.mjs';
import { accountBots, botOwner, enabledUser, publicName, readConversations, rosterBot, rosterRows } from './transcript-reader.mjs';
import {
  boundedDailyBody, buildCase, CONTEXT_LIMITS, contextBody, detectFailures, mergeFailures, previousDate,
  safeTextWith, selectContext, shanghaiDate, shanghaiDayRange, shanghaiDayStart,
} from './help-cases-rules.mjs';

export const HELP_CASES_FILE = 'help-cases.json';
export const POLL_MS = 20_000;
export const RETRY_MS = 15 * 60_000;
export const CATCH_UP_DAYS = 3;
const DAILY_AT_MS = (1 * 60 + 30) * 60_000;
const SPREAD_MS = 10 * 60_000;
const MAX_BACKOFF_MS = 5 * 60_000;
const ABSENT_BACKOFF_MS = 10 * 60_000;
const REQUEST_TIMEOUT_MS = 15_000;
const MAX_RESPONSE_BYTES = 256 * 1024;
const CONTEXT_DEFAULT_SPAN_MS = 7 * 86_400_000;
const CONTEXT_MAX_SPAN_MS = 31 * 86_400_000;
const CONTEXT_MAX_ROWS = 4000;
const DAILY_MAX_ROWS = 20_000;
const DAILY_BEFORE_MS = 2 * 60 * 60_000;
const DAILY_AFTER_MS = 35 * 60_000;
const STATE_DAYS = 14;
const DATE_RE = /^\d{4}-\d{2}-\d{2}$/;

/** On with the help center unless ROKBOT_HELP_CASES says 0/false/off/no. */
export function helpCasesOn(env = process.env) {
  const value = String(env?.ROKBOT_HELP_CASES ?? '').trim().toLowerCase();
  return !['0', 'false', 'off', 'no'].includes(value);
}

class CenterError extends Error {
  constructor(status, code) { super(code); this.status = status; this.code = code; }
}

/** The spread after 01:30 that this Host keeps every day (so Hosts do not all come at once). */
export const dailySpreadMs = hostId => createHash('sha256').update(`help-cases\n${hostId ?? ''}`).digest().readUInt32BE(0) % SPREAD_MS;

const learningPeriods = (records, agentId, limitMs) => {
  const record = records?.[agentId];
  if (!record || typeof record !== 'object') return [];
  const startedAt = Number(record.startedAt) || 0;
  if (!startedAt) return [];
  const finishedAt = Number(record.finishedAt) || (record.state === 'learning' ? null : startedAt + limitMs);
  return [{ startedAt, finishedAt }];
};

export class HelpCases {
  /**
   * `config()` is helpCenterConfig(); `users()` the public user records; `listAgents()` the
   * runtime's current roster (hostCall('listAgents'), throws when the runtime cannot answer);
   * `canAccessAgent(userId, agentId)` the product's ownership rule (TenantStore#canAccessAgent: the
   * recorded owner, or the primary account without a record); `redactor()` the vault's
   * redact(text, { detect }) (may throw);
   * `isSystemAssistant(id)`; `hostVersion()` a string or null.
   */
  constructor({
    dataDir, hostDataDir, env = process.env, config, users, listAgents, canAccessAgent, redactor, isSystemAssistant = () => false,
    hostVersion = async () => '', fetchImpl = globalThis.fetch, now = Date.now, read = readConversations, log = console,
    pollMs = POLL_MS, retryMs = RETRY_MS, firstPollMs = POLL_MS, firstDailyMs = 60_000, random = Math.random,
  }) {
    Object.assign(this, { dataDir, hostDataDir, env, config, users, listAgents, canAccessAgent, redactor, isSystemAssistant, hostVersion,
      fetchImpl, now, read, log, pollMs, retryMs, firstPollMs, firstDailyMs, random });
    this.store = new JsonStore(join(dataDir, HELP_CASES_FILE), { version: 1, days: {} });
    this.usageDir = join(dataDir, 'usage');
    this.timers = new Set();
    this.stopped = true;
    this.pollFailures = 0;
    this.dailyBusy = null;
    this.pollBusy = null;
    this.quiet = new Map(); // what has been logged already, so a long outage is one line
  }

  enabled() { return Boolean(this.config()?.enabled) && helpCasesOn(this.env); }

  /** Starts both loops when the help center is configured; otherwise does nothing at all. */
  async start() {
    if (!this.stopped) return this;
    if (!this.enabled()) return this;
    this.stopped = false;
    await this.store.load();
    this.#later(() => this.#pollLoop(), this.firstPollMs);
    this.#later(() => this.#dailyLoop(), this.firstDailyMs + Math.floor(this.random() * 30_000));
    return this;
  }

  async stop() {
    this.stopped = true;
    for (const timer of this.timers) clearTimeout(timer);
    this.timers.clear();
    await Promise.allSettled([this.pollBusy, this.dailyBusy]);
  }

  #later(run, ms) {
    if (this.stopped) return;
    const timer = setTimeout(() => { this.timers.delete(timer); if (!this.stopped) void run(); }, Math.max(0, ms));
    timer.unref?.();
    this.timers.add(timer);
  }

  #note(key, message) {
    if (this.quiet.has(key)) return;
    this.quiet.set(key, true);
    this.log.warn?.(`[help-cases] ${message}`);
  }
  #clear(key, message) { if (this.quiet.delete(key) && message) this.log.info?.(`[help-cases] ${message}`); }

  // ---- talking to the help center ----

  async #call(method, path, body) {
    const config = this.config();
    if (!config?.enabled) throw new CenterError(0, 'not-configured');
    const url = new URL(path, config.apiUrl.endsWith('/') ? config.apiUrl : `${config.apiUrl}/`);
    let res;
    try {
      res = await this.fetchImpl(url, {
        method,
        headers: { authorization: `Bearer ${config.secret}`, accept: 'application/json', ...(body ? { 'content-type': 'application/json' } : {}) },
        body: body ? JSON.stringify(body) : undefined,
        redirect: 'error',
        signal: AbortSignal.timeout(REQUEST_TIMEOUT_MS),
      });
    } catch { throw new CenterError(0, 'unreachable'); }
    const length = Number(res.headers?.get?.('content-length') ?? 0);
    if (length > MAX_RESPONSE_BYTES) { await res.body?.cancel?.().catch(() => {}); throw new CenterError(res.status, 'too-large'); }
    const text = await res.text().catch(() => '');
    if (!res.ok) throw new CenterError(res.status, res.status === 404 ? 'absent' : `http-${res.status}`);
    if (text.length > MAX_RESPONSE_BYTES) throw new CenterError(res.status, 'too-large');
    try { return text ? JSON.parse(text) : {}; } catch { throw new CenterError(res.status, 'bad-json'); }
  }

  // ---- context requests ----

  async #pollLoop() {
    const work = this.pollOnce();
    this.pollBusy = work;
    let wait = this.pollMs;
    try {
      await work;
      this.pollFailures = 0;
      this.#clear('poll', '帮助中心恢复，继续取对话脉络请求');
    } catch (error) {
      if (error?.code === 'absent') { wait = ABSENT_BACKOFF_MS; this.pollFailures = 0; }
      else {
        this.pollFailures += 1;
        wait = Math.min(MAX_BACKOFF_MS, this.pollMs * 2 ** Math.min(this.pollFailures, 6));
        this.#note('poll', `取对话脉络请求失败（${error?.code ?? 'error'}），稍后再试`);
      }
    } finally { this.pollBusy = null; }
    this.#later(() => this.#pollLoop(), wait);
  }

  /** Fetches the open requests and answers each. Throws CenterError when the fetch itself fails. */
  async pollOnce() {
    const answer = await this.#call('GET', 'api/host/context-requests');
    const items = (Array.isArray(answer?.items) ? answer.items : []).slice(0, CONTEXT_LIMITS.items);
    for (const item of items) {
      const id = item?.id;
      if (!(typeof id === 'number' && Number.isSafeInteger(id)) && !(typeof id === 'string' && id.length > 0 && id.length <= 100)) continue;
      const body = await this.answerContext(item);
      try { await this.#call('POST', 'api/host/context', body); }
      catch (error) { if (error.code !== 'absent' && error.status !== 404) throw error; }
    }
    return items.length;
  }

  /** The answer to one request (never throws). */
  async answerContext(item) {
    const id = item.id;
    const fail = error => ({ id, status: 'failed', error, truncated: false, bots: [], failures: [] });
    let safeText;
    try { safeText = safeTextWith(this.#redact()); } catch { return fail('redaction-unavailable'); }
    const until = Math.min(Number.isFinite(item.until) && item.until > 0 ? item.until : this.now(), this.now());
    let since = Number.isFinite(item.since) && item.since > 0 ? item.since : until - CONTEXT_DEFAULT_SPAN_MS;
    since = Math.max(since, until - CONTEXT_MAX_SPAN_MS);
    let users;
    try { users = await this.users(); } catch { return fail('read-failed'); }
    if (!enabledUser(item.userId, users)) return fail('user-not-found');
    if (since >= until) return { id, status: 'none', error: null, truncated: false, bots: [], failures: [] };
    let account;
    // Without the roster nothing is known about the account's Bots: read-failed, never "none".
    try { account = accountBots({ userId: item.userId, users, agents: await this.#roster(), canAccess: this.#canAccess(), hostDataDir: this.hostDataDir }); }
    catch { return fail('read-failed'); }
    if (!account) return fail('user-not-found');
    if (!account.bots.length) return { id, status: 'none', error: null, truncated: false, bots: [], failures: [] };
    let read;
    try {
      read = await this.read({ hostDataDir: this.hostDataDir, usageDir: this.usageDir, since, until,
        bots: account.bots.map(bot => ({ agentId: bot.agentId, since, until, maxRows: CONTEXT_MAX_ROWS, newest: true })) });
    } catch (error) {
      this.#note(`read-${error?.message}`, `读对话记录失败（${String(error?.message ?? 'error').slice(0, 60)}）`);
      return fail('read-failed');
    }
    const learning = await this.#learning();
    const sources = account.bots.map(bot => {
      const transcript = read.transcripts?.[bot.agentId] ?? { entries: [], truncated: false };
      const failures = detectFailures({ bot, entries: transcript.entries, tools: read.tools ?? [], cancellations: read.cancellations ?? [],
        learning: learningPeriods(learning, bot.agentId, 15 * 60_000), isSystemAssistant: this.isSystemAssistant(bot.agentId), from: since, to: until + 1, now: this.now() });
      return { bot, entries: transcript.entries, truncated: transcript.truncated, failures };
    });
    const merged = mergeFailures(sources.flatMap(source => source.failures))
      .map(item => ({ ...item, botName: sources.find(source => source.bot.agentId === item.agentId)?.bot.name ?? '' }))
      .sort((a, b) => b.startedAt - a.startedAt);
    let selection;
    try { selection = selectContext({ query: item.query, sources, until }); } catch { return fail('read-failed'); }
    const readTruncated = sources.some(source => source.truncated);
    try {
      if (selection.bots.length) return contextBody({ id, selection, failures: merged, safeText, truncated: readTruncated });
      if (merged.length) return contextBody({ id, selection: { bots: [], truncated: false }, failures: merged, safeText, truncated: readTruncated });
    } catch (error) {
      if (error?.code === 'redaction-unavailable') return fail('redaction-unavailable');
      return fail('read-failed');
    }
    return { id, status: 'none', error: null, truncated: false, bots: [], failures: [] };
  }

  #redact() {
    let redactor;
    try { redactor = this.redactor?.(); } catch { return null; }
    if (typeof redactor === 'function') return redactor;
    if (typeof redactor?.redact === 'function') return (text, options) => redactor.redact(text, options);
    return null;
  }

  /** The runtime's current Bots; throws (code roster-unavailable) when it cannot be had. */
  async #roster() {
    let value;
    try { value = await this.listAgents(); }
    catch { throw Object.assign(new Error('roster unavailable'), { code: 'roster-unavailable' }); }
    return rosterRows(value);
  }

  #canAccess() {
    return (userId, agentId) => { try { return this.canAccessAgent(userId, agentId) === true; } catch { return false; } };
  }

  async #learning() {
    try {
      const raw = JSON.parse(await readFile(join(this.dataDir, 'apprentice-learning.json'), 'utf8'));
      return raw?.bots && typeof raw.bots === 'object' ? raw.bots : {};
    } catch { return {}; }
  }

  // ---- daily failure cases ----

  /** The dates (oldest first) that are due and not yet sent, among the last three. */
  dueDates(now = this.now()) {
    const spread = dailySpreadMs(this.config()?.hostId);
    const today = shanghaiDate(now);
    const out = [];
    for (let back = CATCH_UP_DAYS; back >= 1; back--) {
      const date = previousDate(today, back);
      const dueAt = shanghaiDayStart(previousDate(date, -1)) + DAILY_AT_MS + spread;
      if (now >= dueAt && !this.store.value?.days?.[date]?.sentAt) out.push(date);
    }
    return out;
  }

  /** The next time a date becomes due (for the timer). */
  nextDueAt(now = this.now()) {
    const spread = dailySpreadMs(this.config()?.hostId);
    const todayDue = shanghaiDayStart(shanghaiDate(now)) + DAILY_AT_MS + spread;
    return todayDue > now ? todayDue : todayDue + 86_400_000;
  }

  async #dailyLoop() {
    const work = this.runDaily();
    this.dailyBusy = work;
    let failed = false;
    try { failed = !(await work); } catch { failed = true; } finally { this.dailyBusy = null; }
    const now = this.now();
    const wait = failed ? this.retryMs : Math.max(1000, Math.min(this.retryMs, this.nextDueAt(now) - now));
    this.#later(() => this.#dailyLoop(), wait);
  }

  /** Sends every due date; true when nothing is left. */
  async runDaily() {
    if (!this.store.value) await this.store.load();
    let ok = true;
    for (const date of this.dueDates()) {
      try {
        const body = await this.buildDaily(date);
        await this.#call('POST', 'api/host/failure-cases', body);
        await this.#remember(date, { sentAt: this.now(), cases: body.cases.length, truncated: body.truncated });
        this.#clear('daily', '每日失败案例已补交');
      } catch (error) {
        ok = false;
        if (error?.code === 'absent') return false; // an older help center: try again later, quietly
        this.#note('daily', `提交每日失败案例失败（${error?.code ?? 'error'}），稍后重试`);
        return false;
      }
    }
    return ok;
  }

  async #remember(date, record) {
    await this.store.mutate(value => {
      const days = { ...(value.days ?? {}), [date]: record };
      const keep = Object.keys(days).filter(key => DATE_RE.test(key)).sort().slice(-STATE_DAYS);
      value.days = Object.fromEntries(keep.map(key => [key, days[key]]));
    });
  }

  /** The body for one Shanghai date. Throws (and nothing is sent) without a redactor or on a read failure. */
  async buildDaily(date) {
    const safeText = safeTextWith(this.#redact());
    const { start, end } = shanghaiDayRange(date);
    const since = start - DAILY_BEFORE_MS, until = Math.min(end + DAILY_AFTER_MS, this.now());
    const users = await this.users();
    // Without the roster the day is not sent (and retried): never an empty day for want of a list.
    const rows = await this.#roster();
    const canAccess = this.#canAccess();
    const byOwner = new Map();
    for (const row of rows) {
      const user = botOwner(row.id, users, canAccess);
      if (!user) continue; // a disabled account's, or one whose recorded owner is gone: no one's
      const bot = rosterBot(this.hostDataDir, row);
      if (bot) byOwner.set(row.id, { bot, user: { id: user.id, name: publicName(user) } });
    }
    const hostVersion = await Promise.resolve().then(() => this.hostVersion()).catch(() => '');
    const stats = { users: 0, activeBots: 0, userMessages: 0, failedTurns: 0 };
    const empty = { date, hostVersion: String(hostVersion ?? '').slice(0, 200), truncated: false, stats, cases: [] };
    if (!byOwner.size) return empty;
    const learning = await this.#learning();
    const activeUsers = new Set();
    const cases = [];
    let truncated = false;
    for (const [agentId, { bot, user }] of byOwner) {
      // One Bot at a time: a large Host never holds every conversation of the day at once.
      let read;
      try {
        read = await this.read({ hostDataDir: this.hostDataDir, usageDir: this.usageDir, since, until,
          bots: [{ agentId, since, until, maxRows: DAILY_MAX_ROWS, newest: false }] });
      } catch (error) { throw Object.assign(new Error('read failed'), { code: 'read-failed', cause: error }); }
      const transcript = read.transcripts?.[agentId] ?? { entries: [], truncated: false };
      truncated ||= transcript.truncated;
      const entries = transcript.entries;
      const inDay = entries.filter(entry => entry.at >= start && entry.at < end);
      const userMessages = inDay.filter(entry => entry.who === 'user').length;
      if (inDay.some(entry => entry.who === 'user' || entry.who === 'bot')) { stats.activeBots += 1; activeUsers.add(user.id); }
      stats.userMessages += userMessages;
      const failures = detectFailures({ bot, entries, tools: read.tools ?? [], cancellations: read.cancellations ?? [],
        learning: learningPeriods(learning, agentId, 15 * 60_000), isSystemAssistant: this.isSystemAssistant(agentId), from: start, to: end, now: this.now() });
      stats.failedTurns += failures.filter(item => item.kind === 'turn-error').length;
      for (const item of mergeFailures(failures)) cases.push(buildCase({ date, item, bot, user, entries, safeText }));
    }
    stats.users = activeUsers.size;
    return boundedDailyBody({ ...empty, truncated, stats, cases });
  }
}
