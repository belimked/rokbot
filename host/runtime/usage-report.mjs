// The usage report (GET /local/usage/report, /admin/api/usage/report): one time range of the
// usage ledger (usage-ledger.mjs) with totals, the same totals for the range before it, a trend
// per hour or day, breakdowns per model / provider / profile / scene (kind) / bot and the
// requests themselves, newest first, a page at a time or as CSV.
//
// Only what the ledger recorded is reported. Rows written before a field was recorded (agentId,
// durationMs, status) count as "not recorded": averages and rates use the rows that have the
// field, `recorded` says how many did, and a breakdown keeps them under the key NONE.
import { readdir } from 'node:fs/promises';
import { join } from 'node:path';
import { ledgerKey, ledgerRows, localHours, shiftDate, USAGE_FIELDS } from './usage-ledger.mjs';

export const USAGE_RANGES = Object.freeze(['today', '7d', '30d', 'all', 'custom']);
export const USAGE_DIMENSIONS = Object.freeze(['model', 'provider', 'profile', 'kind', 'agent']);
/** The breakdown key (and filter value) of rows without the field. */
export const NONE = '(none)';
const RANGE_DAYS = { today: 1, '7d': 7, '30d': 30 };
const MAX_CUSTOM_DAYS = 400, MAX_PAGE = 200, MAX_EXPORT = 100000, SERIES = 7;
const DATE = /^\d{4}-\d{2}-\d{2}$/;
const DAY = 86400000;

export class UsageReportError extends Error {}
const fail = message => { throw new UsageReportError(message); };
const validDate = value => DATE.test(value) && new Date(`${value}T00:00:00Z`).toISOString().slice(0, 10) === value;
const daysBetween = (from, to) => Math.round((Date.parse(`${to}T00:00:00Z`) - Date.parse(`${from}T00:00:00Z`)) / DAY) + 1;

/** The local date "YYYY-MM-DD" of `now` in `zone`. */
export function localDate(now, zone) {
  return new Intl.DateTimeFormat('en-CA', { timeZone: zone, year: 'numeric', month: '2-digit', day: '2-digit' }).format(now);
}

/**
 * The range `id` ending today in local days, and the range of the same length just before it
 * (none for "all"). `first` is the oldest ledger date, used by "all". Hours for a single day,
 * days up to 92 days, months beyond.
 */
export function resolveRange(id = '7d', { today, from, to, first } = {}) {
  if (!USAGE_RANGES.includes(id)) fail('Invalid range');
  let start, end = today;
  if (RANGE_DAYS[id]) start = shiftDate(today, 1 - RANGE_DAYS[id]);
  else if (id === 'all') start = first && first < today ? first : today;
  else {
    if (!validDate(from ?? '') || !validDate(to ?? '')) fail('Invalid custom range');
    if (from > to) fail('The range starts after it ends');
    if (daysBetween(from, to) > MAX_CUSTOM_DAYS) fail(`The range is longer than ${MAX_CUSTOM_DAYS} days`);
    start = from; end = to;
  }
  const days = daysBetween(start, end);
  const unit = days === 1 ? 'hour' : days <= 92 ? 'day' : 'month';
  const previous = id === 'all' ? null : { from: shiftDate(start, -days), to: shiftDate(start, -1) };
  return { id, from: start, to: end, days, unit, previous };
}

// Every bucket key of a range: "2026-11-25T13" per hour, "2026-11-25" per day, "2026-11" per month.
function bucketKeys(range) {
  const keys = [];
  if (range.unit === 'hour') for (let hour = 0; hour < 24; hour++) keys.push(`${range.from}T${String(hour).padStart(2, '0')}`);
  else if (range.unit === 'day') for (let day = range.from; day <= range.to; day = shiftDate(day, 1)) keys.push(day);
  else {
    let [year, month] = range.from.split('-').map(Number);
    const last = range.to.slice(0, 7);
    for (let key = range.from.slice(0, 7); key <= last; key = `${year}-${String(month).padStart(2, '0')}`) {
      keys.push(key);
      if (++month > 12) { month = 1; year++; }
    }
  }
  return keys;
}
const bucketOf = (item, unit) => unit === 'hour' ? item.stamp : unit === 'day' ? item.date : item.date.slice(0, 7);

/** The ledger rows of local dates [from, to] in `zone`, each { row, date, stamp }, oldest first. */
export async function rangeRows(directory, zone, from, to) {
  const seen = new Set(), rows = [];
  // Every UTC day that can hold a row of a local day in [from, to], whatever the offset.
  for (let day = shiftDate(from, -1); day <= shiftDate(to, 1); day = shiftDate(day, 1)) {
    const entry = await ledgerRows(join(directory, day + '.jsonl'));
    if (!entry) continue;
    const stamps = localHours(entry, zone);
    entry.rows.forEach((row, index) => {
      const stamp = stamps[index], date = stamp.slice(0, 10);
      if (date < from || date > to || seen.has(row.id)) return;
      seen.add(row.id); rows.push({ row, date, stamp });
    });
  }
  return rows.sort((a, b) => a.row.atMs - b.row.atMs);
}

/** The oldest ledger file's UTC date, or null. */
export async function firstLedgerDate(directory) {
  const names = await readdir(directory).catch(error => { if (error.code === 'ENOENT') return []; throw error; });
  const dates = names.map(name => name.slice(0, -6)).filter((name, index) => names[index].endsWith('.jsonl') && validDate(name)).sort();
  return dates[0] ?? null;
}

const counted = value => Number.isSafeInteger(value) && value > 0 ? value : 0;
const text = value => typeof value === 'string' && value ? value : undefined;
/** The value of a row for a dimension or filter; NONE when the row did not record it. */
export function dimensionKey(row, dimension) {
  const value = { model: row.model, provider: row.providerId, profile: row.profileId, kind: row.kind, agent: row.agentId }[dimension];
  return text(value) ?? NONE;
}

/**
 * Cost per row from `prices`: { [model]: { input, output, cached?, cacheWrite? } } in currency
 * units per million tokens (input without the cached part). null when the model has no price.
 */
export function rowCost(row, prices) {
  const price = prices?.[row.model];
  if (!price || !Number.isFinite(price.input) || !Number.isFinite(price.output)) return null;
  const cached = counted(row.cached), write = counted(row.cacheWrite), input = Math.max(0, counted(row.input) - cached - write);
  return (input * price.input + counted(row.output) * price.output + cached * (Number.isFinite(price.cached) ? price.cached : price.input)
    + write * (Number.isFinite(price.cacheWrite) ? price.cacheWrite : price.input)) / 1e6;
}

function emptyTotals() {
  return { requests: 0, ...Object.fromEntries(USAGE_FIELDS.map(key => [key, 0])), failed: 0, cancelled: 0,
    statusRecorded: 0, durationRecorded: 0, durationMs: 0, ttftRecorded: 0, ttftMs: 0, ttfts: [],
    genDurationMs: 0, genOutputTokens: 0, okOutputDurationMs: 0, okOutputTokens: 0, okTotalDurationMs: 0, okTotalTokens: 0,
    durations: [], cost: 0, costRecorded: 0 };
}
function addRow(sum, row, prices, cost = prices ? rowCost(row, prices) : null) {
  sum.requests++;
  for (const key of USAGE_FIELDS) sum[key] += counted(row[key]);
  if (row.status) {
    sum.statusRecorded++;
    if (row.status === 'error') sum.failed++;
    else if (row.status === 'cancelled') sum.cancelled++;
  }
  if (Number.isFinite(row.durationMs)) {
    sum.durationRecorded++;
    sum.durationMs += row.durationMs;
    sum.durations.push(row.durationMs);
  }
  if (Number.isFinite(row.ttftMs) && row.ttftMs >= 0) {
    sum.ttftRecorded++;
    sum.ttftMs += row.ttftMs;
    sum.ttfts.push(row.ttftMs);
  }
  const eligible = row.status !== 'error' && row.status !== 'cancelled';
  if (eligible) {
    const outTok = counted(row.output), totTok = counted(row.total);
    if (Number.isFinite(row.generationMs) && row.generationMs > 0 && outTok > 0) {
      sum.genDurationMs += row.generationMs;
      sum.genOutputTokens += outTok;
    }
    if (Number.isFinite(row.durationMs) && row.durationMs > 0) {
      if (outTok > 0) {
        sum.okOutputDurationMs += row.durationMs;
        sum.okOutputTokens += outTok;
      }
      if (totTok > 0) {
        sum.okTotalDurationMs += row.durationMs;
        sum.okTotalTokens += totTok;
      }
    }
  }
  if (cost !== null) { sum.cost += cost; sum.costRecorded++; }
  return sum;
}
function percentile(values, p) {
  if (!values.length) return null;
  const sorted = values.slice().sort((a, b) => a - b);
  const index = Math.min(sorted.length - 1, Math.max(0, Math.ceil(sorted.length * p) - 1));
  return Math.round(sorted[index]);
}
// Totals with the derived values: null whenever nothing in the range recorded them.
function finish(sum, priced) {
  const { durationMs, ttftMs, ttfts, genDurationMs, genOutputTokens, okOutputDurationMs, okOutputTokens,
    okTotalDurationMs, okTotalTokens, durations, cost, costRecorded, ...rest } = sum;
  const outputTokensPerSec = genDurationMs > 0 && genOutputTokens > 0
    ? Math.round((genOutputTokens / (genDurationMs / 1000)) * 10) / 10
    : okOutputDurationMs > 0 && okOutputTokens > 0
      ? Math.round((okOutputTokens / (okOutputDurationMs / 1000)) * 10) / 10
      : null;
  return { ...rest,
    avgDurationMs: sum.durationRecorded ? Math.round(durationMs / sum.durationRecorded) : null,
    p50DurationMs: percentile(durations, 0.5),
    p95DurationMs: percentile(durations, 0.95),
    avgTtftMs: sum.ttftRecorded ? Math.round(ttftMs / sum.ttftRecorded) : null,
    p50TtftMs: percentile(ttfts, 0.5),
    outputTokensPerSec,
    totalTokensPerSec: okTotalDurationMs > 0 && okTotalTokens > 0
      ? Math.round((okTotalTokens / (okTotalDurationMs / 1000)) * 10) / 10 : null,
    failureRate: sum.statusRecorded ? sum.failed / sum.statusRecorded : null,
    cacheHitRate: sum.input ? sum.cached / sum.input : null,
    cost: priced && costRecorded ? Math.round(cost * 1e6) / 1e6 : null, costRecorded: priced ? costRecorded : 0 };
}
export function totalsOf(rows, prices) {
  const sum = emptyTotals();
  for (const row of rows) addRow(sum, row, prices);
  return finish(sum, Boolean(prices));
}

const CHANGE_KEYS = ['requests', 'total', 'input', 'output', 'cached', 'reasoning', 'cost', 'avgDurationMs', 'failureRate', 'cacheHitRate', 'outputTokensPerSec'];
/**
 * The change from `previous` to `current` per key: (current - previous) / previous, or null when
 * either side did not record the value or the previous one was 0.
 */
export function usageChanges(current, previous) {
  if (!previous) return null;
  return Object.fromEntries(CHANGE_KEYS.map(key => {
    const now = current[key], before = previous[key];
    return [key, typeof now === 'number' && typeof before === 'number' && before > 0 ? (now - before) / before : null];
  }));
}

const byTotal = (a, b) => b.total - a.total || b.requests - a.requests || String(a.label ?? '\uffff').localeCompare(String(b.label ?? '\uffff'));
/** The breakdown per dimension, largest total first; `share` is the part of all tokens. */
export function breakdown(rows, dimension, { prices, labels } = {}) {
  const groups = new Map();
  for (const row of rows) {
    const key = dimensionKey(row, dimension);
    addRow(groups.get(key) ?? groups.set(key, emptyTotals()).get(key), row, prices);
  }
  return ranked(groups, { prices, labels }, rows.reduce((sum, row) => sum + counted(row.total), 0));
}
// breakdown() of groups already summed (key → emptyTotals() sums); `all` is the total of all rows.
function ranked(groups, { prices, labels }, all) {
  return [...groups].map(([key, sum]) => {
    const totals = finish(sum, Boolean(prices)), label = key === NONE ? null : labels?.(key) ?? key;
    return { key, label, ...totals, share: all ? totals.total / all : 0 };
  }).sort(byTotal);
}

function normalizeFilters(filters = {}) {
  const kept = {};
  for (const key of [...USAGE_DIMENSIONS, 'status']) {
    const value = filters[key];
    if (typeof value === 'string' && value) kept[key] = value.slice(0, 300);
  }
  return kept;
}
function matches(row, filters) {
  for (const [key, value] of Object.entries(filters)) {
    if (key === 'status') { if ((row.status ?? NONE) !== value) return false; }
    else if (dimensionKey(row, key) !== value) return false;
  }
  return true;
}

function labelsFrom(names = {}) {
  const get = (map, key) => map instanceof Map ? map.get(key) : map?.[key];
  const name = value => typeof value === 'string' ? value : value?.name;
  return {
    model: key => key,
    provider: key => name(get(names.providers, key)) ?? key,
    profile: key => name(get(names.profiles, key)) ?? key,
    kind: key => key,
    agent: key => name(get(names.agents, key)) ?? key,
  };
}

/** One request of the details list. Missing fields are null ("not recorded"). */
function requestItem(row, labels, prices) {
  const value = (dimension, key) => key ? labels[dimension](key) : null;
  const counts = Object.fromEntries(USAGE_FIELDS.map(key => [key, counted(row[key])]));
  const durationMs = Number.isFinite(row.durationMs) ? row.durationMs : null;
  const ttftMs = Number.isFinite(row.ttftMs) ? row.ttftMs : null;
  const generationMs = Number.isFinite(row.generationMs) && row.generationMs > 0 ? row.generationMs : null;
  const eligible = row.status !== 'error' && row.status !== 'cancelled';
  const outDurMs = generationMs ?? durationMs;
  return { id: row.id, at: new Date(row.atMs).toISOString(), kind: row.kind ?? null, model: text(row.model) ?? null,
    agentId: row.agentId ?? null, agent: value('agent', row.agentId),
    profileId: row.profileId ?? null, profile: value('profile', row.profileId),
    providerId: row.providerId ?? null, provider: value('provider', row.providerId), effort: row.effort ?? null,
    ...counts,
    durationMs, ttftMs, generationMs,
    cacheHitRate: counts.input > 0 ? counts.cached / counts.input : null,
    outputTokensPerSec: eligible && outDurMs > 0 && counts.output > 0 ? Math.round((counts.output / (outDurMs / 1000)) * 10) / 10 : null,
    totalTokensPerSec: eligible && durationMs > 0 && counts.total > 0 ? Math.round((counts.total / (durationMs / 1000)) * 10) / 10 : null,
    status: row.status ?? null, error: row.error ?? null, ...(row.detail ? { detail: row.detail } : {}),
    cost: prices ? rowCost(row, prices) : null, requestId: row.requestId ?? null };
}

// ---------------------------------------------------------------------------------- folds
//
// A fold is one range summed: the rows of local dates [from, to] in one time zone that pass the
// filters, added oldest first like a fresh read adds them, so every sum (floating point costs
// too) comes out the same. Pages and refreshes reuse it and only stat the range's files: a fold
// whose files did not change is used as it is; rows appended to the newest files (the usual
// change while the Host runs) are added on; any other change, such as a rewritten or pruned
// file or a row older than the newest one added, folds the range again.
// At most `reportCache.maxFolds` folds are kept, holding `reportCache.maxRows` rows in all, the
// least recently used dropped first; a range with more rows is folded again for each request.
export const reportCache = { maxFolds: 16, maxRows: 200000 };
const folds = new Map();

// A `detail` fold keeps everything the report shows; the comparison range only needs its totals,
// and its ids are not kept: a change to its files folds it again.
function emptyFold(range, detail) {
  const fold = { files: [], seen: new Set(), newest: -Infinity, totals: emptyTotals() };
  if (!detail) return fold;
  const groups = () => Object.fromEntries(USAGE_DIMENSIONS.map(dimension => [dimension, new Map()]));
  return { ...fold, rows: [], dimensions: groups(), options: groups(), statuses: new Map(),
    buckets: new Map(bucketKeys(range).map(key => [key, { sum: emptyTotals(), models: new Map() }])),
    recorded: { rows: 0, agent: 0, duration: 0, status: 0, profile: 0 } };
}
const fileState = entry => ({ key: entry?.key ?? null, count: entry?.rows.length ?? 0, last: entry?.rows.at(-1) ?? null });

// The rows of a parsed file from `start` on that fall on local dates [from, to], as { row, date, stamp }.
function itemsOf(entry, start, { zone, from, to, rowFilter }) {
  const items = [];
  if (!entry) return items;
  const stamps = localHours(entry, zone);
  for (let index = start; index < entry.rows.length; index++) {
    const stamp = stamps[index], date = stamp.slice(0, 10);
    if (date < from || date > to) continue;
    const { [index]: row } = entry.rows;
    // `rowFilter` keeps only the rows a member may see, so options, recorded and every total below
    // count their own Bots only, exactly as the uncached path did.
    if (rowFilter && !rowFilter(row)) continue;
    items.push({ row, date, stamp });
  }
  return items;
}

// One row: the options and `recorded` count every row of the range, the rest the filtered ones.
function addItem(fold, item, { filters, priced, unit }) {
  const { row } = item;
  if (fold.rows) {
    const { recorded } = fold;
    recorded.rows++;
    if (row.agentId) recorded.agent++;
    if (Number.isFinite(row.durationMs)) recorded.duration++;
    if (row.status) recorded.status++;
    if (row.profileId) recorded.profile++;
    for (const dimension of USAGE_DIMENSIONS) {
      const options = fold.options[dimension], key = dimensionKey(row, dimension);
      const option = options.get(key) ?? options.set(key, { requests: 0, total: 0 }).get(key);
      option.requests++;
      option.total += counted(row.total);
    }
    fold.statuses.set(row.status ?? NONE, (fold.statuses.get(row.status ?? NONE) ?? 0) + 1);
  }
  if (!matches(row, filters)) return;
  const cost = priced ? rowCost(row, priced) : null;
  addRow(fold.totals, row, priced, cost);
  if (!fold.rows) return;
  fold.rows.push(row);
  for (const dimension of USAGE_DIMENSIONS) {
    const groups = fold.dimensions[dimension], key = dimensionKey(row, dimension);
    addRow(groups.get(key) ?? groups.set(key, emptyTotals()).get(key), row, priced, cost);
  }
  const bucket = fold.buckets.get(bucketOf(item, unit));
  if (!bucket) return;
  addRow(bucket.sum, row, priced, cost);
  const model = dimensionKey(row, 'model');
  bucket.models.set(model, (bucket.models.get(model) ?? 0) + counted(row.total));
}

// Adds `items`, in the order the files are read, each id once (the first), oldest first. False,
// with the fold unchanged, when a row would have to go before one that is already added.
function foldItems(fold, items, context) {
  const fresh = [], ids = new Set();
  for (const item of items) {
    const { id, atMs } = item.row;
    if (ids.has(id) || fold.seen.has(id)) continue;
    if (atMs < fold.newest) return false;
    ids.add(id);
    fresh.push(item);
  }
  // A stable sort: rows of the same time keep the order of the files, as rangeRows() has them.
  fresh.sort((a, b) => a.row.atMs - b.row.atMs);
  for (const item of fresh) addItem(fold, item, context);
  if (fold.seen.size) for (const id of ids) fold.seen.add(id);
  else fold.seen = ids;
  if (fresh.length) fold.newest = fresh.at(-1).row.atMs;
  return true;
}

// Adds the rows appended since the fold was made, when nothing else changed: the files before
// `first` are as they were, the changed ones still start with the rows already added (an append
// keeps their objects, see ledgerRows) and no file after the first changed one had rows, so all
// new rows come after the added ones in the order the files are read.
function extend(fold, first, entries, context) {
  for (let index = first; index < fold.files.length; index++) {
    const { count, last } = fold.files[index];
    if (count && (index > first || entries[index]?.rows[count - 1] !== last)) return false;
  }
  const items = entries.slice(first).flatMap((entry, offset) => itemsOf(entry, fold.files[first + offset].count, context));
  if (!foldItems(fold, items, context)) return false;
  for (let index = first; index < entries.length; index++) fold.files[index] = fileState(entries[index]);
  return true;
}

// Keeps `fold` as the most recently used one, then drops the least recently used past the limits.
function remember(key, fold) {
  if (key === null) return fold;
  folds.delete(key);
  if (!fold.rows || fold.seen.size <= reportCache.maxRows) folds.set(key, fold);
  let rows = 0;
  for (const other of folds.values()) if (other.rows) rows += other.seen.size;
  for (const [other, { rows: kept, seen }] of folds) {
    if (folds.size <= reportCache.maxFolds && rows <= reportCache.maxRows) break;
    folds.delete(other);
    if (kept) rows -= seen.size;
  }
  return fold;
}

// The fold of `range` for the query, up to date with the ledger files.
async function foldRange(directory, query, range, detail) {
  const { zone, applied, priced, pricesKey, rowFilter = null } = query, { from, to } = range;
  const paths = [];
  // Every UTC day that can hold a row of a local day in [from, to], whatever the offset.
  for (let day = shiftDate(from, -1); day <= shiftDate(to, 1); day = shiftDate(day, 1)) paths.push(join(directory, day + '.jsonl'));
  const versions = await Promise.all(paths.map(ledgerKey));
  // A per-user `rowFilter` is a closure, so it cannot form a cache key: those reports are folded
  // once per request and never shared, while the unfiltered ones keep the cached folds.
  const key = pricesKey === null || rowFilter ? null : JSON.stringify([directory, zone, from, to, detail, applied, pricesKey]);
  const context = { zone, from, to, filters: applied, priced, unit: range.unit, rowFilter };
  const fold = key === null ? undefined : folds.get(key);
  const first = fold ? versions.findIndex((version, index) => version !== fold.files[index].key) : 0;
  if (fold && first < 0) return remember(key, fold);
  const entries = [];
  for (let index = fold ? first : 0; index < paths.length; index++) entries[index] = await ledgerRows(paths[index]);
  if (fold?.rows && extend(fold, first, entries, context)) return remember(key, fold);
  for (let index = 0; index < paths.length; index++) if (entries[index] === undefined) entries[index] = await ledgerRows(paths[index]);
  const built = emptyFold(range, detail);
  foldItems(built, entries.flatMap(entry => itemsOf(entry, 0, context)), context);
  built.files = entries.map(fileState);
  if (!detail) built.seen = new Set();
  return remember(key, built);
}

// One report at a time per ledger, so two requests never bring the same fold up to date at once.
const queues = new Map();
function serial(directory, task) {
  const run = (queues.get(directory) ?? Promise.resolve()).then(task);
  const done = run.catch(() => {});
  queues.set(directory, done);
  done.then(() => { if (queues.get(directory) === done) queues.delete(directory); });
  return run;
}
// Prices as part of a fold's key; null (nothing kept) when they do not serialize.
function pricesKey(prices) {
  try { return JSON.stringify(prices); } catch { return null; }
}

/**
 * The report. `range`: today | 7d | 30d | all | custom (with `from` and `to`, local dates).
 * `filters` ({ model, provider, profile, kind, agent, status }, NONE for "not recorded") apply
 * to everything but `options`, which lists every value of the unfiltered range.
 * `names`: { agents, profiles, providers } as Maps or objects of id → name (or { name }).
 * `prices`: see rowCost(); without prices every cost is null.
 */
async function prepare(directory, { timeZone = 'UTC', now = new Date(), range: id = '7d', from, to, filters, names, prices, rowFilter = null } = {}) {
  const zone = new Intl.DateTimeFormat('en-CA', { timeZone }).resolvedOptions().timeZone;
  const today = localDate(now, zone);
  const first = id === 'all' ? await firstLedgerDate(directory) : null;
  const range = resolveRange(id, { today, from, to, first });
  const applied = normalizeFilters(filters), labels = labelsFrom(names), priced = prices && Object.keys(prices).length ? prices : null;
  return { zone, today, range, applied, labels, priced, rowFilter, pricesKey: pricesKey(priced) };
}

export async function usageReport(directory, request = {}) {
  const { now = new Date(), offset = 0, limit = 50 } = request;
  return serial(directory, async () => {
    const query = await prepare(directory, { ...request, now }), { zone, today, range, applied, labels, priced } = query;
    const fold = await foldRange(directory, query, range, true);
    const before = range.previous && await foldRange(directory, query, range.previous, false);
    const totals = finish(fold.totals, Boolean(priced)), previousTotals = before ? finish(before.totals, Boolean(priced)) : null;
    // Trend: every bucket of the range, also the empty ones, with tokens per model for the stacks.
    const byModel = ranked(fold.dimensions.model, { prices: priced, labels: labels.model }, totals.total);
    const series = byModel.filter(item => item.total > 0).slice(0, SERIES).map(item => item.key);
    const buckets = [...fold.buckets].map(([start, { sum: summed, models }]) => {
      const sum = finish(summed, Boolean(priced));
      return { start, requests: sum.requests, total: sum.total, input: sum.input, output: sum.output, cached: sum.cached,
        cacheWrite: sum.cacheWrite, reasoning: sum.reasoning, failed: sum.failed, avgDurationMs: sum.avgDurationMs,
        p50DurationMs: sum.p50DurationMs, p95DurationMs: sum.p95DurationMs,
        outputTokensPerSec: sum.outputTokensPerSec, totalTokensPerSec: sum.totalTokensPerSec,
        cacheHitRate: sum.cacheHitRate, cost: sum.cost,
        models: [...models].map(([model, total]) => ({ model, total })).sort((a, b) => b.total - a.total) };
    });
    const dimensions = Object.fromEntries(USAGE_DIMENSIONS.map(dimension => [dimension,
      dimension === 'model' ? byModel : ranked(fold.dimensions[dimension], { prices: priced, labels: labels[dimension] }, totals.total)]));
    // Filter choices come from the whole range, so a filter never hides its own alternatives.
    const options = Object.fromEntries(USAGE_DIMENSIONS.map(dimension => [dimension, [...fold.options[dimension]]
      .map(([key, { requests, total }]) => ({ key, label: key === NONE ? null : labels[dimension](key) ?? key, requests, total }))
      .sort(byTotal).map(({ key, label, requests }) => ({ key, label, requests }))]));
    options.status = [...fold.statuses].map(([key, requests]) => ({ key, label: key === NONE ? null : key, requests })).sort((a, b) => b.requests - a.requests);
    const size = Math.max(1, Math.min(MAX_PAGE, Number.isSafeInteger(Number(limit)) ? Number(limit) : 50));
    const start = Math.max(0, Number.isSafeInteger(Number(offset)) ? Number(offset) : 0);
    // Newest first: the page is read backwards from the end of the oldest-first rows.
    const items = [];
    for (let index = fold.rows.length - 1 - start; index >= 0 && items.length < size; index--) items.push(requestItem(fold.rows[index], labels, priced));
    return {
      version: 2, timeZone: zone, generatedAt: now.toISOString(), today,
      range: { id: range.id, from: range.from, to: range.to, days: range.days, unit: range.unit },
      previous: range.previous, filters: applied, priced: Boolean(priced),
      currency: priced && typeof priced.currency === 'string' && /^[A-Z]{3}$/.test(priced.currency) ? priced.currency : null,
      totals, previousTotals, changes: usageChanges(totals, previousTotals),
      series, buckets, dimensions, options, recorded: { ...fold.recorded },
      requests: { total: fold.rows.length, offset: start, limit: size, items },
    };
  });
}

// ---------------------------------------------------------------------------------------- CSV

const KIND_LABELS = { chat: '对话', suggestions: '输入建议', completion: '输入补全', autocomplete: '输入补全', test: '测试', title: '标题',
  summary: '摘要', memory: '记忆', subagent: '子任务', automation: '自动化', classifier: '路由判断', review: '自动审查' };
const STATUS_LABELS = { ok: '成功', error: '失败', cancelled: '已取消' };
const MISSING = '未记录';
/** One CSV cell: quoted when needed; text that a spreadsheet would run as a formula is prefixed with '. */
export function csvCell(value) {
  if (value === null || value === undefined) return '';
  let cell = String(value);
  if (typeof value === 'string' && /^[=+\-@\t\r]/.test(cell)) cell = `'${cell}`;
  return /[",\n\r]/.test(cell) ? `"${cell.replace(/"/g, '""')}"` : cell;
}
const localStamp = (iso, zone) => {
  const parts = Object.fromEntries(new Intl.DateTimeFormat('en-CA', { timeZone: zone, year: 'numeric', month: '2-digit', day: '2-digit',
    hour: '2-digit', minute: '2-digit', second: '2-digit', hourCycle: 'h23' }).formatToParts(new Date(iso)).map(part => [part.type, part.value]));
  return `${parts.year}-${parts.month}-${parts.day} ${parts.hour}:${parts.minute}:${parts.second}`;
};

/** The requests as CSV (UTF-8 with BOM for spreadsheets), local times in `zone`. */
export function usageCsv(items, zone = 'UTC', { priced = false } = {}) {
  const heads = ['时间', 'Bot', '场景', '模型', '服务商', '配置', '输入 Token', '缓存命中 Token', '缓存写入 Token', '输出 Token', '推理 Token',
    '合计 Token', '缓存命中率', '输出吞吐（tok/s）', ...(priced ? ['花费'] : []), '耗时（毫秒）', '状态', '错误', '请求 ID', '错误详情'];
  const lines = [heads.map(csvCell).join(',')];
  for (const item of items) {
    const hitRate = typeof item.cacheHitRate === 'number' ? item.cacheHitRate : (item.input > 0 ? item.cached / item.input : null);
    const tps = typeof item.outputTokensPerSec === 'number' ? item.outputTokensPerSec
      : (item.durationMs > 0 && item.output > 0 ? Math.round((item.output / (item.durationMs / 1000)) * 10) / 10 : null);
    lines.push([localStamp(item.at, zone), item.agent ?? MISSING, item.kind ? KIND_LABELS[item.kind] ?? item.kind : MISSING,
      item.model ?? MISSING, item.provider ?? MISSING, item.profile ?? MISSING, item.input, item.cached, item.cacheWrite, item.output,
      item.reasoning, item.total, hitRate === null ? MISSING : `${(hitRate * 100).toFixed(1)}%`, tps === null ? MISSING : tps,
      ...(priced ? [item.cost === null ? MISSING : Number(item.cost.toFixed(6))] : []),
      item.durationMs ?? MISSING, item.status ? STATUS_LABELS[item.status] ?? item.status : MISSING, item.error ?? '', item.requestId ?? '', item.detail ?? '']
      .map(csvCell).join(','));
  }
  return '﻿' + lines.join('\r\n') + '\r\n';
}

/** Every filtered request of the range (newest first, at most 100,000) as { filename, csv, count }. */
export async function usageExport(directory, options = {}) {
  return serial(directory, async () => {
    const query = await prepare(directory, options), { zone, range, labels, priced } = query;
    const { rows } = await foldRange(directory, query, range, true);
    const items = rows.slice(-MAX_EXPORT).reverse().map(row => requestItem(row, labels, priced));
    return { filename: `rokbot-usage-${range.from}${range.from === range.to ? '' : `_${range.to}`}.csv`, count: items.length,
      csv: usageCsv(items, zone, { priced: Boolean(priced) }) };
  });
}

// ---------------------------------------------------------------------------------- cost only

const COST_MEMBERS = 20;
const money = value => Math.round(value * 1e6) / 1e6;
const firstOfMonth = date => `${date.slice(0, 8)}01`;

/**
 * What was spent, in money only (GET /local/usage/cost): today, the last 7 and 30 days, this
 * month and the month before, and this month per member, priced like the report (rowCost(),
 * the same `prices`). No tokens, models or request counts. Without prices every cost is null;
 * `partial` says a row of the time read had a model without a price, so the amounts are short.
 * `rowFilter` keeps the rows a member may see; `names.agents` names the members.
 */
export async function usageCost(directory, { timeZone = 'UTC', now = new Date(), prices, names, rowFilter = null } = {}) {
  const zone = new Intl.DateTimeFormat('en-CA', { timeZone }).resolvedOptions().timeZone;
  const today = localDate(now, zone), month = firstOfMonth(today);
  const lastMonth = { from: firstOfMonth(shiftDate(month, -1)), to: shiftDate(month, -1) };
  const last7 = shiftDate(today, -6), last30 = shiftDate(today, -29);
  const priced = prices && Object.keys(prices).length ? prices : null;
  const currency = priced && typeof priced.currency === 'string' && /^[A-Z]{3}$/.test(priced.currency) ? priced.currency : null;
  const sums = { today: 0, last7: 0, last30: 0, month: 0, lastMonth: 0 }, members = new Map();
  let partial = false;
  if (priced) {
    const from = lastMonth.from < last30 ? lastMonth.from : last30;
    for (const { row, date } of await rangeRows(directory, zone, from, today)) {
      if (rowFilter && !rowFilter(row)) continue;
      const cost = rowCost(row, priced);
      if (cost === null) { if (counted(row.total) > 0 || counted(row.input) > 0 || counted(row.output) > 0) partial = true; continue; }
      if (date === today) sums.today += cost;
      if (date >= last7) sums.last7 += cost;
      if (date >= last30) sums.last30 += cost;
      if (date >= month) {
        sums.month += cost;
        if (row.agentId) members.set(row.agentId, (members.get(row.agentId) ?? 0) + cost);
      }
      if (date >= lastMonth.from && date <= lastMonth.to) sums.lastMonth += cost;
    }
  }
  const label = labelsFrom(names).agent;
  const amount = key => priced ? money(sums[key]) : null;
  return {
    version: 1, timeZone: zone, date: today, priced: Boolean(priced), currency, partial,
    today: { cost: amount('today') }, last7: { cost: amount('last7') }, last30: { cost: amount('last30') },
    month: { from: month, to: today, cost: amount('month') }, lastMonth: { ...lastMonth, cost: amount('lastMonth') },
    members: [...members].filter(([, cost]) => cost > 0).sort((a, b) => b[1] - a[1] || a[0].localeCompare(b[0])).slice(0, COST_MEMBERS)
      .map(([id, cost]) => { const name = label(id); return { id, name: name === id ? null : String(name).slice(0, 120), cost: money(cost) }; }),
  };
}
