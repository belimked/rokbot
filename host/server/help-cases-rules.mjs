// The rules behind the help center's conversation context and daily failure cases (help-cases.mjs).
// No model is called: failures are found by plain rules (rather too many than too few; the help
// center's model decides which are real) and relevant passages by character n-gram overlap, which
// works for Chinese without a tokenizer.
//
// Nothing here reads files or talks to the network; every text that leaves goes through `safeText`,
// which redacts first and only then cuts to length (a cut secret can no longer be recognized).
import { createHash } from 'node:crypto';
import { LEARNING_REPLY } from '../runtime/apprentice-learning.mjs';
import { FAILURE_NOTICE_RE } from './transcript-reader.mjs';

export const CONTEXT_LIMITS = Object.freeze({ bots: 6, snippets: 40, snippetChars: 1000, failures: 20, reasonChars: 200, detailChars: 500, bodyBytes: 256 * 1024, items: 5, queryChars: 1500 });
export const CASE_LIMITS = Object.freeze({ cases: 100, snippets: 8, snippetChars: 600, requestChars: 500, reasonChars: 200, detailChars: 500, bodyBytes: 1024 * 1024 });
export const CASE_KINDS = Object.freeze(['turn-error', 'no-reply', 'tool-failure', 'gave-up', 'repeated']);
export const NO_REPLY_MS = 30 * 60_000;
export const MERGE_GAP_MS = 30 * 60_000;
const REPEAT_WINDOW_MS = 15 * 60_000;
const REQUEST_LOOKBACK_MS = 2 * 60 * 60_000;
const SHANGHAI_OFFSET_MS = 8 * 60 * 60_000; // Asia/Shanghai has had no daylight saving since 1991.
const DAY_MS = 86_400_000;

// ---- dates (Asia/Shanghai, independent of the process time zone) ----

/** "YYYY-MM-DD" of a time in Asia/Shanghai. */
export const shanghaiDate = time => new Date(time + SHANGHAI_OFFSET_MS).toISOString().slice(0, 10);
/** The first millisecond of a Shanghai date. */
export function shanghaiDayStart(date) {
  const match = /^(\d{4})-(\d{2})-(\d{2})$/.exec(String(date));
  if (!match) throw new TypeError('bad date');
  return Date.UTC(Number(match[1]), Number(match[2]) - 1, Number(match[3])) - SHANGHAI_OFFSET_MS;
}
export const shanghaiDayRange = date => { const start = shanghaiDayStart(date); return { start, end: start + DAY_MS }; };
export const previousDate = (date, days = 1) => shanghaiDate(shanghaiDayStart(date) - days * DAY_MS + 1);

// ---- text ----

/** At most `limit` UTF-16 units, never splitting a character; an ellipsis marks a cut. */
export function truncate(text, limit) {
  const value = String(text ?? '');
  if (value.length <= limit) return value;
  let end = Math.max(0, limit - 1);
  const code = value.charCodeAt(end - 1);
  if (code >= 0xd800 && code <= 0xdbff) end -= 1;
  return `${value.slice(0, end)}…`;
}

/**
 * The redact-then-cut function for everything that leaves the Host. Throws (and the caller sends
 * nothing) when there is no redactor or it fails.
 */
export function safeTextWith(redact) {
  if (typeof redact !== 'function') throw Object.assign(new Error('redaction unavailable'), { code: 'redaction-unavailable' });
  return (text, limit) => {
    let clean;
    try { clean = redact(String(text ?? ''), { detect: true }); }
    catch { throw Object.assign(new Error('redaction failed'), { code: 'redaction-unavailable' }); }
    if (typeof clean !== 'string') throw Object.assign(new Error('redaction failed'), { code: 'redaction-unavailable' });
    return truncate(clean, limit);
  };
}

const CJK = /[\u3400-\u9fff\uf900-\ufaff]+/g;
const WORD = /[a-z0-9][a-z0-9_.+#-]*[a-z0-9+#]|[a-z0-9]{2,}/g;
const STOP_GRAMS = new Set(['一个', '一下', '我们', '你们', '他们', '什么', '怎么', '可以', '没有', '这个', '那个', '就是', '不是', '现在', '为什么', '因为', '然后', '还是', '已经', '时候', '的时', '了吗', '是不', '不是', '一直', '有点', '我的', '你的', '的话', '之后', '然后', '这样', '那样', '如果', '但是', '所以', '还有', '自己', '知道', '觉得', '应该', '需要', '问题', '谢谢', '你好', '好的']);
const STOP_WORDS = new Set(['the', 'and', 'for', 'you', 'are', 'was', 'not', 'but', 'with', 'this', 'that', 'have', 'has', 'can', 'its', 'it', 'is', 'to', 'of', 'in', 'on', 'my', 'me', 'do', 'be', 'an', 'or', 'at']);

/** Character 2- and 3-grams of Chinese runs and the words of other scripts, lower-cased. */
export function grams(text) {
  const out = new Set();
  const value = String(text ?? '').normalize('NFKC').toLowerCase();
  for (const [run] of value.matchAll(CJK)) {
    for (let i = 0; i + 2 <= run.length; i++) { const g = run.slice(i, i + 2); if (!STOP_GRAMS.has(g)) out.add(g); }
    for (let i = 0; i + 3 <= run.length; i++) out.add(run.slice(i, i + 3));
  }
  for (const [word] of value.matchAll(WORD)) if (!STOP_WORDS.has(word)) out.add(word);
  return out;
}

function similarity(a, b) {
  if (!a.size || !b.size) return 0;
  let shared = 0;
  for (const g of a) if (b.has(g)) shared += 1;
  return shared / (a.size + b.size - shared);
}

// ---- failure rules ----

const GAVE_UP_RE = /(做不到|办不到|做不了|无法完成|没法完成|没办法(?:完成|做|处理|帮)|没能(?:完成|做到|成功|找到|打开|处理)|未能(?:完成|成功|找到)|失败了|没有成功|无能为力|无法(?:处理|帮你|访问|打开|获取|执行|连接|读取|下载|上传)|不支持这(?:个|种|项)|\bI can(?:'|’|no)t\b|\bI(?: was|'m|’m| am) unable\b|\bunable to\b|\bfailed to\b|\bcouldn(?:'|’)t\b)/i;
const SYSTEM_ASSISTANT_NOT_FOUND_RE = /(没找到|找不到|查不到|没有查到|没查到|暂时连不上|连不上)/;
const DISSATISFIED_RE = /(不对|不是这样|不是这个|不是我要的|没用|没有用|不管用|还是不行|还是不对|还是没|又错|错了|搞错|你没(?:听懂|理解|明白)|答非所问|看不懂|重新(?:来|做|弄)|怎么还是|根本没|没反应|怎么回事|what i (?:asked|meant)|doesn'?t work|does not work|still (?:not|wrong|broken)|that'?s wrong|wrong answer)/i;
const NOTICE_REASON_RE = /^⚠️ ?(?:这次没能回复。|这次没有做完就中断了。|I couldn't reply this time\. ?|I was interrupted before finishing\. ?)([^\n]*)/;

/** The plain sentence and the copied details of a failure notice. */
export function parseFailureNotice(text) {
  const value = String(text ?? '');
  const reason = (NOTICE_REASON_RE.exec(value)?.[1] ?? '').trim();
  const detail = (/```\n?([\s\S]*?)```/.exec(value)?.[1] ?? '').trim();
  return { reason: reason || '这一轮出错了', detail };
}

const learningAt = (periods, time) => (periods ?? []).some(period => time >= period.startedAt && (period.finishedAt == null || time <= period.finishedAt));

/**
 * The failures of one Bot in [from, to): { kind, agentId, at, triggerId, index, requestIndex, reason,
 * detail }, `index` being the entry the failure is about (for its passage). `entries` are the Bot's
 * normalized entries (a little wider than the range), `tools` its tool calls, `cancellations` the
 * chat requests that were stopped, `learning` its learning periods.
 */
export function detectFailures({ bot, entries = [], tools = [], cancellations = [], learning = [], isSystemAssistant = false, from, to, now = Date.now() }) {
  const out = [];
  const agentId = bot.agentId;
  const inRange = time => time >= from && time < to;
  const requestBefore = (index, time) => {
    for (let i = index; i >= 0; i--) {
      const entry = entries[i];
      if (time - entry.at > REQUEST_LOOKBACK_MS) break;
      if (entry.who === 'user' && entry.type === 'text') return i;
    }
    return -1;
  };
  const textGrams = new Map();
  const gramsOf = index => { if (!textGrams.has(index)) textGrams.set(index, grams(entries[index].text)); return textGrams.get(index); };

  entries.forEach((entry, index) => {
    if (!inRange(entry.at) || learningAt(learning, entry.at)) return;
    if (entry.type === 'failure-notice') {
      const { reason, detail } = parseFailureNotice(entry.text);
      out.push({ kind: 'turn-error', agentId, at: entry.at, triggerId: entry.id || `seq-${entry.seq}`, index, requestIndex: requestBefore(index, entry.at), reason, detail });
      return;
    }
    if (entry.who === 'bot' && entry.type === 'text' && entry.text !== LEARNING_REPLY && GAVE_UP_RE.test(entry.text)
      && !(isSystemAssistant && SYSTEM_ASSISTANT_NOT_FOUND_RE.test(entry.text))) {
      out.push({ kind: 'gave-up', agentId, at: entry.at, triggerId: entry.id || `seq-${entry.seq}`, index, requestIndex: requestBefore(index, entry.at),
        reason: 'Bot 说做不到或失败了', detail: entry.text });
      return;
    }
    if (entry.who !== 'user') return;
    // No reply: only the last of messages sent one after another needs one.
    const next = entries[index + 1];
    const burstGoesOn = next && next.who === 'user' && next.at - entry.at <= NO_REPLY_MS;
    if (!bot.isGroup && !burstGoesOn) {
      const reply = entries.slice(index + 1).find(item => item.who !== 'user' && item.type !== 'tool');
      const waited = (reply ? reply.at : now) - entry.at;
      const stopped = cancellations.some(item => item.agentId === agentId && item.at >= entry.at - 60_000 && item.at <= entry.at + Math.max(waited, NO_REPLY_MS));
      if (waited > NO_REPLY_MS && !stopped) {
        out.push({ kind: 'no-reply', agentId, at: entry.at, triggerId: entry.id || `seq-${entry.seq}`, index, requestIndex: entry.type === 'text' ? index : requestBefore(index, entry.at),
          reason: reply ? `${Math.round(waited / 60_000)} 分钟后才有回复` : '一直没有回复', detail: '' });
      }
    }
    if (entry.type !== 'text') return;
    let repeated = DISSATISFIED_RE.test(entry.text) && entry.text.length <= 300;
    if (!repeated) {
      const mine = gramsOf(index);
      for (let i = index - 1; i >= 0 && entry.at - entries[i].at <= REPEAT_WINDOW_MS; i--) {
        const earlier = entries[i];
        if (earlier.who !== 'user' || earlier.type !== 'text') continue;
        const same = earlier.text.trim() === entry.text.trim() && entry.text.trim().length >= 4;
        if (same || (mine.size >= 3 && similarity(mine, gramsOf(i)) >= 0.6)) { repeated = true; break; }
      }
    }
    if (repeated) out.push({ kind: 'repeated', agentId, at: entry.at, triggerId: entry.id || `seq-${entry.seq}`, index, requestIndex: requestBefore(index - 1, entry.at) >= 0 ? requestBefore(index - 1, entry.at) : index,
      reason: DISSATISFIED_RE.test(entry.text) ? '用户表示不对或没用' : '用户短时间内重复同一要求', detail: '' });
  });

  // Tools that kept failing within one turn and never succeeded afterwards.
  const turns = new Map();
  for (const call of tools) {
    if (call.agentId !== agentId) continue;
    if (!turns.has(call.turnId)) turns.set(call.turnId, []);
    turns.get(call.turnId).push(call);
  }
  for (const calls of turns.values()) {
    calls.sort((a, b) => a.at - b.at);
    const streaks = new Map();
    for (const call of calls) {
      if (call.cancelled) continue;
      if (call.isError) {
        const streak = streaks.get(call.toolName) ?? { count: 0, first: call, last: call };
        if (streak.count === 0) streak.first = call;
        streak.count += 1; streak.last = call;
        streaks.set(call.toolName, streak);
      } else streaks.delete(call.toolName);
    }
    for (const [toolName, streak] of streaks) {
      if (streak.count < 2 || !inRange(streak.first.at) || learningAt(learning, streak.first.at)) continue;
      let index = entries.findIndex(entry => entry.at >= streak.first.at);
      if (index < 0) index = entries.length - 1;
      const request = index >= 0 ? requestBefore(Math.min(index, entries.length - 1), streak.first.at) : -1;
      out.push({ kind: 'tool-failure', agentId, at: streak.first.at, triggerId: streak.first.toolCallId || `${toolName}-${streak.first.at}`, index, requestIndex: request,
        reason: `工具 ${toolName || '（未知）'} 连续失败 ${streak.count} 次，最后没有成功`, detail: streak.last.error ?? '' });
    }
  }
  return out.sort((a, b) => a.at - b.at);
}

/** Failures of one Bot and kind close together become one case: { ...first, count, startedAt, endedAt }. */
export function mergeFailures(failures, gapMs = MERGE_GAP_MS) {
  const open = new Map(), cases = [];
  for (const failure of [...failures].sort((a, b) => a.at - b.at)) {
    const key = `${failure.agentId}\n${failure.kind}`;
    const current = open.get(key);
    if (current && failure.at - current.endedAt <= gapMs) {
      current.count += 1; current.endedAt = failure.at; current.lastDetail = failure.detail || current.lastDetail;
      continue;
    }
    const next = { ...failure, count: 1, startedAt: failure.at, endedAt: failure.at, lastDetail: failure.detail };
    open.set(key, next);
    cases.push(next);
  }
  return cases;
}

/** A case key that stays the same when the same day is worked out again. */
export const caseKey = (date, item) => createHash('sha256').update(`${date}\n${item.agentId}\n${item.kind}\n${item.triggerId}`).digest('hex').slice(0, 32);

const readable = entry => entry && entry.type !== 'tool' && entry.text;
const snippetText = entry => (entry.who === 'bot' && entry.authorName ? `${entry.authorName}：${entry.text}` : entry.text);

/** Up to `count` readable entries around `index` (more after than before), with `include` kept in. */
export function around(entries, index, count, include = -1) {
  if (index < 0 || !entries.length) return [];
  const picked = new Set([index]);
  if (include >= 0 && include < index && count > 1) picked.add(include);
  let before = index - 1, after = index + 1;
  for (let turn = 0; picked.size < count && (before >= 0 || after < entries.length); turn++) {
    const takeAfter = turn % 2 === 0 ? after < entries.length : before < 0;
    if (takeAfter) { if (readable(entries[after])) picked.add(after); after += 1; }
    else { if (readable(entries[before])) picked.add(before); before -= 1; }
  }
  return [...picked].filter(i => readable(entries[i])).sort((a, b) => a - b);
}

/** One case of the daily report, every text redacted and cut. */
export function buildCase({ date, item, bot, user, entries, safeText }) {
  const indices = around(entries, Math.min(item.index, entries.length - 1), CASE_LIMITS.snippets, item.requestIndex);
  const request = item.requestIndex >= 0 ? entries[item.requestIndex]?.text ?? '' : '';
  return {
    key: caseKey(date, item),
    userId: user.id,
    userName: safeText(user.name, 64),
    agentId: bot.agentId,
    botName: safeText(bot.name, 120),
    botTitle: safeText(bot.title, 200),
    kind: item.kind,
    count: item.count,
    startedAt: item.startedAt,
    endedAt: item.endedAt,
    request: safeText(request, CASE_LIMITS.requestChars),
    reason: safeText(item.reason, CASE_LIMITS.reasonChars),
    detail: safeText(item.lastDetail || item.detail || '', CASE_LIMITS.detailChars),
    snippets: indices.slice(0, CASE_LIMITS.snippets).map(i => ({ at: entries[i].at, who: entries[i].who, text: safeText(snippetText(entries[i]), CASE_LIMITS.snippetChars) })),
  };
}

const kindRank = kind => { const rank = CASE_KINDS.indexOf(kind); return rank < 0 ? CASE_KINDS.length : rank; };
export const byPriority = (a, b) => kindRank(a.kind) - kindRank(b.kind) || a.startedAt - b.startedAt;

/** The daily body: at most 100 cases in kind order, and no more than 1 MB. */
export function boundedDailyBody(body) {
  let truncated = Boolean(body.truncated);
  let cases = [...body.cases].sort(byPriority);
  if (cases.length > CASE_LIMITS.cases) { cases = cases.slice(0, CASE_LIMITS.cases); truncated = true; }
  let out = { ...body, truncated, cases };
  while (Buffer.byteLength(JSON.stringify(out)) > CASE_LIMITS.bodyBytes && out.cases.length) {
    out = { ...out, truncated: true, cases: out.cases.slice(0, -1) };
  }
  return out;
}

// ---- choosing what is relevant to what the person wrote ----

const FAILURE_WORDS_RE = /(出错|报错|错误|失败|没反应|不回|没回|没有回复|卡住|卡了|不动|中断|error|fail|stuck)/i;

/**
 * The passages of the account's Bots that bear on `query`: [{ bot, picks: [{ index, score }] }]
 * in order of relevance, at most `bots` Bots and `snippets` entries; `truncated` when more matched.
 * `sources` are [{ bot, entries, failures }].
 */
export function selectContext({ query, sources, until, limits = CONTEXT_LIMITS }) {
  const text = String(query ?? '').slice(0, limits.queryChars);
  const wanted = grams(text);
  const lowered = text.normalize('NFKC').toLowerCase();
  const aboutFailure = FAILURE_WORDS_RE.test(text);
  const documents = [];
  for (const source of sources) {
    source.entries.forEach((entry, index) => { if (readable(entry)) documents.push({ source, index, grams: grams(entry.text) }); });
  }
  const df = new Map();
  for (const doc of documents) for (const g of doc.grams) if (wanted.has(g)) df.set(g, (df.get(g) ?? 0) + 1);
  const weight = g => Math.log(1 + (documents.length + 1) / (1 + (df.get(g) ?? 0))) * (g.length >= 3 || /[a-z0-9]/.test(g) ? 1.5 : 1);
  let total = 0;
  for (const g of wanted) total += weight(g);
  const anchors = [];
  for (const doc of documents) {
    const { source, index } = doc;
    const entry = source.entries[index];
    const named = source.bot.name.length >= 2 && lowered.includes(source.bot.name.normalize('NFKC').toLowerCase());
    let matched = 0, hits = 0, strong = false;
    for (const g of doc.grams) if (wanted.has(g)) { matched += weight(g); hits += 1; if (g.length >= 3 || /^[a-z0-9]/.test(g)) strong = true; }
    const overlap = total ? matched / total : 0;
    const nearFailure = source.failures.some(failure => Math.abs(failure.at - entry.at) <= 15 * 60_000);
    let score = overlap;
    if (named) score += 0.25;
    score += 0.15 * Math.exp(-Math.max(0, until - entry.at) / (2 * DAY_MS));
    if (nearFailure) score += aboutFailure ? 0.25 : 0.1;
    if (entry.type === 'failure-notice') score += aboutFailure ? 0.3 : 0.1;
    const relevant = (overlap >= 0.12 && (hits >= 2 || strong)) || (named && (nearFailure || overlap > 0)) || (aboutFailure && entry.type === 'failure-notice');
    if (relevant) anchors.push({ source, index, score });
  }
  // A Bot named with nothing else in common: its latest exchange.
  for (const source of sources) {
    const named = source.bot.name.length >= 2 && lowered.includes(source.bot.name.normalize('NFKC').toLowerCase());
    if (!named || anchors.some(anchor => anchor.source === source)) continue;
    for (let i = source.entries.length - 1; i >= 0; i--) {
      if (source.entries[i].who === 'user' && readable(source.entries[i])) { anchors.push({ source, index: i, score: 0.3 }); break; }
    }
  }
  anchors.sort((a, b) => b.score - a.score || b.source.entries[b.index].at - a.source.entries[a.index].at);
  const chosen = new Map();
  let used = 0, truncated = false;
  for (const anchor of anchors) {
    if (!chosen.has(anchor.source) && chosen.size >= limits.bots) { truncated = true; continue; }
    const picks = chosen.get(anchor.source) ?? new Map();
    const window = around(anchor.source.entries, anchor.index, 6);
    const fresh = window.filter(i => !picks.has(i));
    if (!fresh.length) continue;
    if (used >= limits.snippets) { truncated = true; break; }
    // The anchor first, then its neighbours nearest first, while there is room.
    fresh.sort((a, b) => (a === anchor.index ? -1 : b === anchor.index ? 1 : Math.abs(a - anchor.index) - Math.abs(b - anchor.index)));
    for (const i of fresh) {
      if (used >= limits.snippets) { truncated = true; break; }
      picks.set(i, i === anchor.index ? anchor.score : anchor.score / 2);
      used += 1;
    }
    chosen.set(anchor.source, picks);
  }
  const bots = [...chosen.entries()].map(([source, picks]) => ({
    source,
    best: Math.max(...picks.values()),
    picks: [...picks.entries()].map(([index, score]) => ({ index, score })).sort((a, b) => source.entries[a.index].at - source.entries[b.index].at || a.index - b.index),
  })).sort((a, b) => b.best - a.best);
  return { bots, truncated };
}

/** The context answer, every text redacted and cut, no larger than 256 KB. */
export function contextBody({ id, selection, failures, safeText, truncated = false }) {
  const flat = [];
  const bots = selection.bots.map(({ source, picks }) => {
    const bot = { agentId: source.bot.agentId, name: safeText(source.bot.name, 120), title: safeText(source.bot.title, 200), snippets: [] };
    for (const pick of picks) {
      const entry = source.entries[pick.index];
      const snippet = { at: entry.at, who: entry.who, text: safeText(snippetText(entry), CONTEXT_LIMITS.snippetChars) };
      bot.snippets.push(snippet);
      flat.push({ bot, snippet, score: pick.score });
    }
    return bot;
  });
  const failureItems = failures.slice(0, CONTEXT_LIMITS.failures).map(item => ({
    at: item.startedAt ?? item.at, agentId: item.agentId, botName: safeText(item.botName, 120), kind: item.kind,
    reason: safeText(item.count > 1 ? `${item.reason}（${item.count} 次）` : item.reason, CONTEXT_LIMITS.reasonChars),
    detail: safeText(item.lastDetail || item.detail || '', CONTEXT_LIMITS.detailChars),
  }));
  const cut = truncated || selection.truncated || failures.length > CONTEXT_LIMITS.failures;
  const shape = () => ({ id, status: 'ok', error: null, truncated: cut || shrunk, bots: bots.filter(bot => bot.snippets.length), failures: failureItems });
  let shrunk = false;
  flat.sort((a, b) => a.score - b.score);
  let body = shape();
  while (Buffer.byteLength(JSON.stringify(body)) > CONTEXT_LIMITS.bodyBytes && (flat.length || failureItems.length)) {
    shrunk = true;
    if (flat.length) { const { bot, snippet } = flat.shift(); bot.snippets.splice(bot.snippets.indexOf(snippet), 1); }
    else failureItems.pop();
    body = shape();
  }
  return body;
}
