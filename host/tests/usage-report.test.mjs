import assert from 'node:assert/strict';
import fsPromises, { appendFile, mkdtemp, readFile, rm, unlink, writeFile } from 'node:fs/promises';
import { syncBuiltinESMExports } from 'node:module';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import test from 'node:test';
import { isDeepStrictEqual } from 'node:util';
import { anthropicUsage } from '../runtime/anthropic-messages.mjs';
import { ledgerCache, ledgerRows, recordUsage, shiftDate, usageCounts, usageSummary } from '../runtime/usage-ledger.mjs';
import { breakdown, csvCell, NONE, reportCache, resolveRange, rowCost, usageChanges, usageCsv, usageExport, usageReport } from '../runtime/usage-report.mjs';
import { DEMO_NAMES, demoRows, writeDemoLedger } from './fixtures/usage-demo.mjs';

// A second copy of the report module that keeps nothing, so each of its reports is a fresh read.
const uncached = await import('../runtime/usage-report.mjs?uncached');
uncached.reportCache.maxFolds = 0;

const row = (id, at, extra = {}) => {
  const input = extra.input ?? 100, output = extra.output ?? 10;
  return JSON.stringify({ id, at, model: 'm1', kind: 'chat', input, output, total: input + output, cached: 0, cacheWrite: 0, reasoning: 0, ...extra }) + '\n';
};
async function ledger(t, files) {
  const directory = await mkdtemp(join(tmpdir(), 'rokbot-usage-report-'));
  t.after(() => rm(directory, { recursive: true, force: true }));
  for (const [day, lines] of Object.entries(files)) await writeFile(join(directory, `${day}.jsonl`), lines.join(''));
  return directory;
}
const NOW = new Date('2026-11-25T08:00:00Z'); // 16:00 in Shanghai

test('resolveRange: fixed ranges end today, custom ranges are validated, the previous range has the same length', () => {
  assert.deepEqual(resolveRange('today', { today: '2026-11-25' }),
    { id: 'today', from: '2026-11-25', to: '2026-11-25', days: 1, unit: 'hour', previous: { from: '2026-11-24', to: '2026-11-24' } });
  assert.deepEqual(resolveRange('7d', { today: '2026-11-25' }),
    { id: '7d', from: '2026-11-19', to: '2026-11-25', days: 7, unit: 'day', previous: { from: '2026-11-12', to: '2026-11-18' } });
  assert.equal(resolveRange('30d', { today: '2026-03-01' }).from, '2026-01-31');
  assert.deepEqual(resolveRange('all', { today: '2026-11-25', first: '2026-01-01' }),
    { id: 'all', from: '2026-01-01', to: '2026-11-25', days: 329, unit: 'month', previous: null });
  assert.equal(resolveRange('all', { today: '2026-11-25', first: null }).from, '2026-11-25');
  assert.deepEqual(resolveRange('custom', { today: '2026-11-25', from: '2026-02-27', to: '2026-03-02' }),
    { id: 'custom', from: '2026-02-27', to: '2026-03-02', days: 4, unit: 'day', previous: { from: '2026-02-23', to: '2026-02-26' } });
  assert.equal(resolveRange('custom', { today: '2026-11-25', from: '2026-11-01', to: '2026-11-01' }).unit, 'hour');
  for (const [from, to] of [['2026-02-30', '2026-03-01'], ['2026-03-02', '2026-03-01'], ['2024-01-01', '2026-01-01'], ['x', '2026-01-01']])
    assert.throws(() => resolveRange('custom', { today: '2026-11-25', from, to }), /range/i);
  assert.throws(() => resolveRange('90d', { today: '2026-11-25' }), /Invalid range/);
});

test('usageReport: totals, the previous range and changes; latency and failures only from rows that recorded them', async t => {
  const directory = await ledger(t, {
    '2026-11-25': [
      row('a', '2026-11-25T01:00:00Z', { agentId: 'bot-1', durationMs: 1000, status: 'ok', cached: 40, reasoning: 4, profileId: 'p1', providerId: 'v1' }),
      row('b', '2026-11-25T02:00:00Z', { agentId: 'bot-2', durationMs: 3000, status: 'error', error: 'HTTP 429', input: 0, output: 0, model: 'm2', kind: 'suggestions' }),
      // An old row: no agent, duration or status.
      row('c', '2026-11-25T03:00:00Z', { input: 200, output: 20 }),
    ],
    '2026-11-24': [row('d', '2026-11-24T05:00:00Z', { durationMs: 500, status: 'ok' })],
    '2026-11-18': [row('e', '2026-11-18T05:00:00Z', { input: 1000, output: 100, status: 'ok', durationMs: 4000 })],
  });
  const report = await usageReport(directory, { timeZone: 'Asia/Shanghai', now: NOW, range: '7d',
    names: { agents: new Map([['bot-1', '写作助手']]), profiles: { p1: { name: '日常' } }, providers: { v1: 'DeepSeek' } } });
  assert.deepEqual(report.range, { id: '7d', from: '2026-11-19', to: '2026-11-25', days: 7, unit: 'day' });
  assert.deepEqual(report.previous, { from: '2026-11-12', to: '2026-11-18' });
  const { totals } = report;
  assert.deepEqual({ requests: totals.requests, total: totals.total, failed: totals.failed, statusRecorded: totals.statusRecorded, durationRecorded: totals.durationRecorded },
    { requests: 4, total: 440, failed: 1, statusRecorded: 3, durationRecorded: 3 });
  assert.equal(totals.avgDurationMs, 1500);
  assert.equal(totals.failureRate, 1 / 3);
  assert.equal(totals.cacheHitRate, 40 / 400);
  assert.equal(totals.cost, null);
  assert.equal(report.previousTotals.total, 1100);
  assert.equal(report.changes.total, (440 - 1100) / 1100);
  assert.equal(report.changes.avgDurationMs, (1500 - 4000) / 4000);
  assert.equal(report.changes.cost, null);
  assert.deepEqual(report.recorded, { rows: 4, agent: 2, duration: 3, status: 3, profile: 1 });
  // Seven daily buckets, empty days included.
  assert.deepEqual(report.buckets.map(bucket => [bucket.start, bucket.total]),
    [['2026-11-19', 0], ['2026-11-20', 0], ['2026-11-21', 0], ['2026-11-22', 0], ['2026-11-23', 0], ['2026-11-24', 110], ['2026-11-25', 330]]);
  assert.deepEqual(report.buckets.at(-1).models, [{ model: 'm1', total: 330 }, { model: 'm2', total: 0 }]);
  // Breakdowns: names from `names`, rows without the field under NONE with no label.
  assert.deepEqual(report.dimensions.agent.map(item => [item.key, item.label, item.requests]), [[NONE, null, 2], ['bot-1', '写作助手', 1], ['bot-2', 'bot-2', 1]]);
  assert.deepEqual(report.dimensions.profile.map(item => [item.key, item.label]), [[NONE, null], ['p1', '日常']]);
  assert.deepEqual(report.dimensions.provider.map(item => [item.key, item.label]), [[NONE, null], ['v1', 'DeepSeek']]);
  assert.deepEqual(report.dimensions.kind.map(item => item.key), ['chat', 'suggestions']);
  assert.equal(report.dimensions.model[0].share, 1);
  assert.deepEqual(report.options.status.map(item => item.key).sort(), [NONE, 'error', 'ok'].sort());
  // Requests: newest first, missing fields are null.
  assert.deepEqual(report.requests.items.map(item => item.id), ['c', 'b', 'a', 'd']);
  assert.deepEqual({ agent: report.requests.items[0].agent, durationMs: report.requests.items[0].durationMs, status: report.requests.items[0].status },
    { agent: null, durationMs: null, status: null });
  assert.equal(report.requests.items[1].error, 'HTTP 429');
});

test('usageReport: filters apply to everything but the options; pages; hours for today', async t => {
  const lines = [];
  for (let index = 0; index < 30; index++) lines.push(row(`r${index}`, `2026-11-25T0${index % 8}:0${index % 6}:00Z`, { agentId: index % 3 ? 'bot-1' : 'bot-2', status: 'ok' }));
  const directory = await ledger(t, { '2026-11-25': lines });
  const report = await usageReport(directory, { timeZone: 'UTC', now: NOW, range: 'today', filters: { agent: 'bot-2', bogus: 'x' }, offset: 4, limit: 3 });
  assert.deepEqual(report.filters, { agent: 'bot-2' });
  assert.equal(report.totals.requests, 10);
  assert.equal(report.buckets.length, 24);
  assert.equal(report.buckets[0].start, '2026-11-25T00');
  assert.deepEqual(report.dimensions.agent.map(item => item.key), ['bot-2']);
  assert.deepEqual(report.options.agent.map(item => [item.key, item.requests]), [['bot-1', 20], ['bot-2', 10]]);
  assert.deepEqual({ total: report.requests.total, offset: report.requests.offset, count: report.requests.items.length }, { total: 10, offset: 4, count: 3 });
  const missing = await usageReport(directory, { timeZone: 'UTC', now: NOW, range: 'today', filters: { status: NONE } });
  assert.equal(missing.totals.requests, 0);
  const capped = await usageReport(directory, { timeZone: 'UTC', now: NOW, range: 'today', limit: 10000 });
  assert.equal(capped.requests.limit, 200);
});

test('usageReport: "all" starts at the oldest ledger file and has no comparison; custom ranges read their own days', async t => {
  const directory = await ledger(t, {
    '2026-01-15': [row('old', '2026-01-15T12:00:00Z')], '2026-11-25': [row('new', '2026-11-25T01:00:00Z')], 'notes.txt': ['x'],
  });
  const all = await usageReport(directory, { timeZone: 'UTC', now: NOW, range: 'all' });
  assert.deepEqual([all.range.from, all.range.unit, all.previous, all.changes, all.totals.requests], ['2026-01-15', 'month', null, null, 2]);
  assert.equal(all.buckets.length, 11);
  assert.equal(all.buckets[0].start, '2026-01');
  const custom = await usageReport(directory, { timeZone: 'UTC', now: NOW, range: 'custom', from: '2026-01-10', to: '2026-01-20' });
  assert.deepEqual([custom.totals.requests, custom.buckets.length, custom.previous], [1, 11, { from: '2025-12-30', to: '2026-01-09' }]);
  const empty = await usageReport(join(directory, 'missing'), { timeZone: 'UTC', now: NOW, range: 'all' });
  assert.equal(empty.totals.requests, 0);
});

test('costs come from prices per million tokens; changes are null without a previous value', () => {
  const prices = { m1: { input: 2, output: 8, cached: 0.5, cacheWrite: 2.5 } };
  assert.equal(rowCost({ model: 'm1', input: 1_000_000, cached: 400_000, cacheWrite: 100_000, output: 500_000 }, prices), 1 + 0.2 + 0.25 + 4);
  assert.equal(rowCost({ model: 'other', input: 1 }, prices), null);
  const items = breakdown([{ model: 'm1', input: 1_000_000, output: 0, total: 1_000_000 }, { model: 'x', input: 5, output: 0, total: 5 }], 'model', { prices });
  assert.deepEqual(items.map(item => [item.key, item.cost, item.costRecorded]), [['m1', 2, 1], ['x', null, 0]]);
  assert.deepEqual(usageChanges({ total: 5, requests: 2, avgDurationMs: null }, { total: 0, requests: 1, avgDurationMs: 10 }),
    { requests: 1, total: null, input: null, output: null, cached: null, reasoning: null, cost: null, avgDurationMs: null, failureRate: null, cacheHitRate: null, outputTokensPerSec: null });
  assert.equal(usageChanges({}, null), null);
});

test('CSV: Chinese headers, local times, "未记录" for missing fields, quoting and no formulas', async t => {
  assert.equal(csvCell('a,b'), '"a,b"');
  assert.equal(csvCell('say "hi"'), '"say ""hi"""');
  assert.equal(csvCell('=SUM(A1)'), "'=SUM(A1)");
  assert.equal(csvCell(-5), '-5');
  assert.equal(csvCell(null), '');
  const csv = usageCsv([{ at: '2026-11-25T01:02:03Z', agent: '写作,助手', kind: 'suggestions', model: 'm1', provider: null, profile: null,
    input: 10, cached: 2, cacheWrite: 0, output: 3, reasoning: 0, total: 13, durationMs: null, status: 'error', error: 'HTTP 429', requestId: 'r1' }], 'Asia/Shanghai');
  const [head, line] = csv.slice(1).trim().split('\r\n');
  assert.ok(csv.startsWith('﻿'));
  assert.equal(head, '时间,Bot,场景,模型,服务商,配置,输入 Token,缓存命中 Token,缓存写入 Token,输出 Token,推理 Token,合计 Token,缓存命中率,输出吞吐（tok/s）,耗时（毫秒）,状态,错误,请求 ID,错误详情');
  assert.equal(line, '2026-11-25 09:02:03,"写作,助手",输入建议,m1,未记录,未记录,10,2,0,3,0,13,20.0%,未记录,未记录,失败,HTTP 429,r1,');

  const directory = await ledger(t, { '2026-11-25': [row('a', '2026-11-25T01:00:00Z', { agentId: 'bot-1' }), row('b', '2026-11-25T02:00:00Z')] });
  const result = await usageExport(directory, { timeZone: 'UTC', now: NOW, range: 'today', filters: { agent: 'bot-1' }, names: { agents: { 'bot-1': '写作助手' } } });
  assert.equal(result.filename, 'rokbot-usage-2026-11-25.csv');
  assert.equal(result.count, 1);
  assert.match(result.csv, /写作助手/);
  const week = await usageExport(directory, { timeZone: 'UTC', now: NOW, range: '7d', prices: { m1: { input: 1, output: 1 } } });
  assert.equal(week.filename, 'rokbot-usage-2026-11-19_2026-11-25.csv');
  assert.match(week.csv.split('\r\n')[0], /,花费,/);
});

test('recordUsage keeps the bot, duration, status and a short error; failed requests without tokens are kept', async t => {
  const directory = await mkdtemp(join(tmpdir(), 'rokbot-usage-record-'));
  t.after(() => rm(directory, { recursive: true, force: true }));
  const at = new Date('2026-11-25T01:00:00Z');
  await recordUsage(directory, { raw: { prompt_tokens: 5, completion_tokens: 1 }, model: 'm1', agentId: 'bot-1', durationMs: 1234.6, status: 'ok', error: 'ignored', at });
  await recordUsage(directory, { raw: {}, model: 'm1', status: 'error', error: 'HTTP 503', durationMs: 20, at });
  await recordUsage(directory, { raw: {}, model: 'm1', status: 'ok', at }); // nothing to count
  await recordUsage(directory, { raw: undefined, model: 'm1', status: 'bogus', at });
  await recordUsage(directory, {
    raw: anthropicUsage({
      input_tokens: 10,
      cache_read_input_tokens: 400,
      cache_creation: { ephemeral_5m_input_tokens: 150, ephemeral_1h_input_tokens: 50 },
      output_tokens: 25,
    }),
    model: 'claude-opus-5-5',
    agentId: 'bot-1',
    status: 'ok',
    at,
  });
  const rows = (await readFile(join(directory, '2026-11-25.jsonl'), 'utf8')).trim().split('\n').map(line => JSON.parse(line));
  assert.equal(rows.length, 3);
  assert.deepEqual({ agentId: rows[0].agentId, durationMs: rows[0].durationMs, status: rows[0].status, error: rows[0].error, total: rows[0].total },
    { agentId: 'bot-1', durationMs: 1235, status: 'ok', error: undefined, total: 6 });
  assert.deepEqual({ status: rows[1].status, error: rows[1].error, total: rows[1].total }, { status: 'error', error: 'HTTP 503', total: 0 });
  assert.deepEqual({ input: rows[2].input, cached: rows[2].cached, cacheWrite: rows[2].cacheWrite, output: rows[2].output },
    { input: 610, cached: 400, cacheWrite: 200, output: 25 });
  const report = await usageReport(directory, { timeZone: 'UTC', now: at, range: 'today' });
  assert.equal(report.totals.cacheWrite, 200);
  assert.equal(report.requests.items[0].cacheWrite, 200);
  assert.match(usageCsv(report.requests.items, 'UTC'), /,200,25,/);
});

test('rowCost bills Magpie cache write and cache read once each, never again as plain input', () => {
  const prices = { m1: { input: 1, output: 0, cached: 0.1, cacheWrite: 1.25 } };
  const write = usageCounts({ prompt_tokens: 11199, completion_tokens: 0, prompt_tokens_details: { cache_write_tokens: 11195, cached_tokens: 0 } });
  const read = usageCounts({ prompt_tokens: 11199, completion_tokens: 0, prompt_tokens_details: { cache_write_tokens: 0, cached_tokens: 11195 } });
  const close = (actual, expected) => assert.ok(Math.abs(actual - expected) < 1e-12, `${actual} != ${expected}`);
  close(rowCost({ model: 'm1', ...write }, prices), (4 * 1 + 11195 * 1.25) / 1e6);
  close(rowCost({ model: 'm1', ...read }, prices), (4 * 1 + 11195 * 0.1) / 1e6);
});

// Prices that count how often a model's price is looked up: once per row whenever rows are summed.
function countedPrices(prices) {
  const spy = { lookups: 0 };
  spy.prices = new Proxy(prices, { get(target, key, receiver) {
    if (Object.hasOwn(target, key) && key !== 'currency') spy.lookups++;
    return Reflect.get(target, key, receiver);
  } });
  return spy;
}
// The paths read from now on, also through the named imports of node:fs/promises.
function spyReads(t) {
  const reads = [], { readFile: original } = fsPromises;
  fsPromises.readFile = (path, ...rest) => { reads.push(String(path)); return original(path, ...rest); };
  syncBuiltinESMExports();
  t.after(() => { fsPromises.readFile = original; syncBuiltinESMExports(); });
  return reads;
}

test('usageReport: the next page of an unchanged range is not summed again, nor after a row is appended', async t => {
  const lines = [];
  for (let index = 0; index < 600; index++) lines.push(row(`r${index}`, new Date(Date.parse('2026-11-25T00:00:00Z') + index * 10000).toISOString(),
    { model: index % 3 ? 'm1' : 'm2', agentId: `bot-${index % 4}`, status: 'ok' }));
  const directory = await ledger(t, { '2026-11-25': lines });
  const spy = countedPrices({ m1: { input: 1, output: 2 }, m2: { input: 3, output: 4 } });
  const query = { timeZone: 'UTC', now: NOW, range: '7d', prices: spy.prices };
  const first = await usageReport(directory, query);
  spy.lookups = 0;
  const second = await usageReport(directory, { ...query, offset: 50 });
  // The 50 listed requests are priced; the 600 rows behind the sums are not added up again.
  assert.ok(spy.lookups < 100, `${spy.lookups} price lookups for the second page`);
  assert.deepEqual(second.totals, first.totals);
  assert.deepEqual(second.dimensions, first.dimensions);
  assert.deepEqual(second.requests.items.map(item => item.id), Array.from({ length: 50 }, (_, index) => `r${549 - index}`));
  // A row recorded meanwhile is added on, and the report is the one a fresh read gives.
  await appendFile(join(directory, '2026-11-25.jsonl'), row('later', '2026-11-25T07:00:00Z', { model: 'm2', input: 1000 }));
  spy.lookups = 0;
  const third = await usageReport(directory, { ...query, offset: 50 });
  assert.ok(spy.lookups < 100, `${spy.lookups} price lookups after an append`);
  assert.deepEqual([third.totals.requests, third.totals.total - second.totals.total, third.requests.items[0].id], [601, 1010, 'r550']);
  assert.deepEqual(third, await uncached.usageReport(directory, { ...query, offset: 50 }));
  // Prices that cannot be part of a cache key are read without one.
  const odd = { ...query, prices: { m1: { input: 1n, output: 2 }, m2: { input: 3, output: 4 } } };
  assert.deepEqual(await usageReport(directory, odd), await uncached.usageReport(directory, odd));
});

test('usageReport: paging reads no ledger file again, also after the usage summary dropped older days', async t => {
  const files = {};
  for (let day = 0; day < 60; day++) {
    const date = shiftDate('2026-11-25', -day);
    files[date] = [row(`d${day}`, `${date}T06:00:00Z`)];
  }
  const directory = await ledger(t, files);
  const query = { timeZone: 'UTC', now: NOW, range: '30d', limit: 10 };
  await usageReport(directory, query);
  // The summary keeps only the files of its own 30 days parsed; the comparison range is older.
  await usageSummary(directory, 'UTC', NOW);
  const reads = spyReads(t);
  const page = await usageReport(directory, { ...query, offset: 10 });
  assert.deepEqual(reads.filter(path => path.startsWith(directory)), []);
  assert.deepEqual([page.totals.requests, page.previousTotals.requests], [30, 30]);
  assert.deepEqual(page.requests.items.map(item => item.id), Array.from({ length: 10 }, (_, index) => `d${10 + index}`));
});

test('usageReport: the next page shows rows appended or older, a new UTC day, a rewritten and a pruned file', async t => {
  const directory = await ledger(t, {
    '2026-11-23': [row('a', '2026-11-23T10:00:00Z', { agentId: 'bot-1' })],
    '2026-11-24': [row('b', '2026-11-24T10:00:00Z'), row('c', '2026-11-24T23:30:00Z')],
    '2026-11-25': [row('d', '2026-11-25T01:00:00Z', { status: 'ok' })],
  });
  // 25 November in Los Angeles runs from 08:00 UTC that day to 08:00 UTC on the 26th.
  const query = { timeZone: 'America/Los_Angeles', now: new Date('2026-11-26T07:00:00Z'), range: '7d', limit: 3, prices: { m1: { input: 1, output: 3 } } };
  const read = async (offset = 0) => {
    const report = await usageReport(directory, { ...query, offset });
    assert.deepEqual(report, await uncached.usageReport(directory, { ...query, offset }));
    return report;
  };
  const page = async offset => {
    const report = await read(offset);
    return [report.totals.requests, report.totals.total, report.requests.items.map(item => item.id)];
  };
  assert.deepEqual(await page(), [4, 440, ['d', 'c', 'b']]);
  const today = join(directory, '2026-11-26.jsonl');
  await writeFile(today, row('e', '2026-11-26T06:00:00Z'));
  assert.deepEqual(await page(), [5, 550, ['e', 'd', 'c']]);
  await appendFile(today, row('f', '2026-11-26T06:30:00Z', { input: 200 }));
  assert.deepEqual(await page(), [6, 760, ['f', 'e', 'd']]);
  // A row older than the newest one, and an id already counted: the first one read counts.
  await appendFile(today, row('g', '2026-11-26T05:00:00Z') + row('d', '2026-11-26T06:45:00Z', { input: 9999 }));
  assert.deepEqual(await page(), [7, 870, ['f', 'e', 'g']]);
  assert.deepEqual(await page(3), [7, 870, ['d', 'c', 'b']]);
  // An older day rewritten (the same size, then a different one), then pruned.
  await writeFile(join(directory, '2026-11-23.jsonl'), row('a', '2026-11-23T10:00:00Z', { agentId: 'bot-2' }));
  assert.deepEqual((await read()).dimensions.agent.map(item => item.key), [NONE, 'bot-2']);
  await writeFile(join(directory, '2026-11-23.jsonl'), row('a', '2026-11-23T10:00:00Z', { input: 1000 }));
  assert.deepEqual(await page(3), [7, 1770, ['d', 'c', 'b']]);
  await unlink(join(directory, '2026-11-24.jsonl'));
  assert.deepEqual(await page(3), [5, 1550, ['d', 'a']]);
});

// The local hour ("2026-11-25T13") of every generated row in `timeZone`, by id.
function localStamps(rows, timeZone) {
  const format = new Intl.DateTimeFormat('en-CA', { timeZone, year: 'numeric', month: '2-digit', day: '2-digit', hour: '2-digit', hourCycle: 'h23' });
  return new Map(rows.map(item => {
    const parts = Object.fromEntries(format.formatToParts(new Date(item.at)).map(part => [part.type, part.value]));
    return [item.id, `${parts.year}-${parts.month}-${parts.day}T${parts.hour === '24' ? '00' : parts.hour}`];
  }));
}
const fieldOf = (item, key) => ({ model: item.model, provider: item.providerId, profile: item.profileId, kind: item.kind, agent: item.agentId, status: item.status })[key] || NONE;

test('usageReport: cached pages equal a fresh read and the rows themselves, in every zone, range and filter', async t => {
  const directory = await mkdtemp(join(tmpdir(), 'rokbot-usage-demo-'));
  t.after(() => rm(directory, { recursive: true, force: true }));
  const now = new Date('2026-11-27T10:00:00Z'), rows = demoRows({ now, days: 45 });
  await writeDemoLedger(directory, { now, days: 45 });
  const prices = { currency: 'USD', 'deepseek-v3.2': { input: 0.27, output: 1.1, cached: 0.07 }, 'claude-sonnet-4.5': { input: 3, output: 15, cached: 0.3, cacheWrite: 3.75 } };
  for (const timeZone of ['UTC', 'Asia/Shanghai', 'America/Los_Angeles', 'Asia/Kathmandu', 'Pacific/Kiritimati']) {
    const stamps = localStamps(rows, timeZone);
    for (const range of [{ range: 'today' }, { range: '7d' }, { range: '30d' }, { range: 'all' }, { range: 'custom', from: '2026-10-20', to: '2026-11-02' },
      { range: 'custom', from: '2026-11-03', to: '2026-11-03' }, { range: 'custom', from: '2026-01-01', to: '2026-11-27' }]) {
      for (const filters of range.from === '2026-01-01' ? [{ agent: NONE }] : [{}, { agent: 'agent-writer' }, { agent: NONE, kind: 'chat' }, { status: 'error', provider: 'prov-router' }]) {
        const query = { timeZone, now, ...range, filters, names: DEMO_NAMES, prices, limit: 40 };
        const first = await usageReport(directory, query), next = await usageReport(directory, { ...query, offset: 40 });
        assert.deepEqual(first, await uncached.usageReport(directory, query));
        assert.deepEqual(next, await uncached.usageReport(directory, { ...query, offset: 40 }));
        // The same worked out from the generated rows: local dates, filters, newest first.
        const label = `${timeZone} ${JSON.stringify(range)} ${JSON.stringify(filters)}`;
        const inRange = rows.filter(item => stamps.get(item.id).slice(0, 10) >= first.range.from && stamps.get(item.id).slice(0, 10) <= first.range.to);
        const matching = inRange.filter(item => Object.entries(filters).every(([key, value]) => fieldOf(item, key) === value));
        assert.deepEqual([first.totals.requests, first.totals.total, first.recorded.rows], [matching.length, matching.reduce((sum, item) => sum + item.total, 0), inRange.length], label);
        assert.deepEqual([...first.requests.items, ...next.requests.items].map(item => item.id), matching.slice(-80).reverse().map(item => item.id), label);
        const bucket = item => first.range.unit === 'hour' ? stamps.get(item.id) : stamps.get(item.id).slice(0, first.range.unit === 'day' ? 10 : 7);
        const counts = new Map();
        for (const item of matching) counts.set(bucket(item), (counts.get(bucket(item)) ?? 0) + 1);
        assert.deepEqual(first.buckets.filter(item => item.requests).map(item => [item.start, item.requests]), [...counts], label);
        const agents = new Map();
        for (const item of inRange) agents.set(fieldOf(item, 'agent'), (agents.get(fieldOf(item, 'agent')) ?? 0) + 1);
        assert.deepEqual(first.options.agent.map(item => [item.key, item.requests]).sort(), [...agents].sort(), label);
      }
    }
    const csv = { timeZone, now, range: '30d', filters: { status: 'ok' }, names: DEMO_NAMES, prices };
    assert.deepEqual(await usageExport(directory, csv), await uncached.usageExport(directory, csv));
  }
});

test('usage caches: parsed files and report folds stay within their limits, least recently used out first', async t => {
  const limits = { ledger: ledgerCache.maxRows, report: { ...reportCache } };
  t.after(() => { ledgerCache.maxRows = limits.ledger; Object.assign(reportCache, limits.report); });
  const files = {};
  for (let day = 0; day < 3; day++) {
    const date = shiftDate('2026-11-25', -day);
    files[date] = Array.from({ length: 10 }, (_, index) => row(`${date}-${index}`, `${date}T0${index}:00:00Z`));
  }
  const directory = await ledger(t, files), path = date => join(directory, `${date}.jsonl`);
  // Parsed rows: at most 25, so a third file of 10 rows drops the least recently read one.
  ledgerCache.maxRows = 25;
  const newest = await ledgerRows(path('2026-11-25')), older = await ledgerRows(path('2026-11-24'));
  assert.equal(await ledgerRows(path('2026-11-25')), newest);
  await ledgerRows(path('2026-11-23'));
  assert.equal(await ledgerRows(path('2026-11-25')), newest);
  assert.notEqual(await ledgerRows(path('2026-11-24')), older, 'parsed again');
  ledgerCache.maxRows = limits.ledger;
  // Folds: each report keeps two, its range and the one it is compared with. A range of more
  // rows than allowed is not kept. `served` tells a report answered from kept folds: only its
  // one listed request is priced, no row is summed again.
  Object.assign(reportCache, { maxFolds: 4, maxRows: 25 });
  const spy = countedPrices({ m1: { input: 1, output: 1 } });
  const served = async query => {
    const full = { timeZone: 'UTC', now: NOW, limit: 1, prices: spy.prices, ...query };
    spy.lookups = 0;
    const report = await usageReport(directory, full), lookups = spy.lookups;
    assert.deepEqual(report, await uncached.usageReport(directory, full));
    return lookups <= 2; // the prices in the fold's key and the listed request
  };
  const day = date => ({ range: 'custom', from: date, to: date });
  assert.equal(await served({ range: '7d' }), false);
  assert.equal(await served({ range: '7d' }), false, '30 rows are not kept');
  assert.equal(await served({ range: 'today' }), false);
  assert.equal(await served({ range: 'today' }), true);
  assert.equal(await served(day('2026-11-24')), false);
  assert.equal(await served(day('2026-11-23')), false);
  assert.equal(await served(day('2026-11-24')), true);
  assert.equal(await served({ range: 'today' }), false, 'the least recently used folds were dropped');
});

test('usageReport: requests at the same time, also while a row is appended, each answer like a fresh read', async t => {
  const lines = Array.from({ length: 40 }, (_, index) => row(`r${index}`, `2026-11-25T0${index % 8}:${String(index).padStart(2, '0')}:00Z`, { agentId: `bot-${index % 3}` }));
  const directory = await ledger(t, { '2026-11-25': lines, '2026-11-24': [row('old', '2026-11-24T12:00:00Z')] });
  const query = { timeZone: 'Asia/Shanghai', now: NOW, range: '7d', limit: 5, prices: { m1: { input: 2, output: 2 } } };
  const queries = [query, { ...query, offset: 5 }, { ...query, filters: { agent: 'bot-1' } }, { ...query, range: 'today' }];
  const fresh = () => Promise.all([...queries.map(item => uncached.usageReport(directory, item)), uncached.usageExport(directory, query)]);
  await Promise.all(queries.map(item => usageReport(directory, item)));
  for (let round = 0; round < 3; round++) {
    const before = await fresh();
    const appended = appendFile(join(directory, '2026-11-25.jsonl'), row(`new${round}`, `2026-11-25T07:5${round}:00Z`, { agentId: 'bot-1' }));
    const reports = await Promise.all([...queries.map(item => usageReport(directory, item)), usageExport(directory, query)]);
    await appended;
    const after = await fresh();
    // Each answer is the fresh read of the ledger before the append or after it.
    reports.forEach((report, index) => assert.ok(isDeepStrictEqual(report, before[index]) || isDeepStrictEqual(report, after[index]), `round ${round}, query ${index}`));
    assert.deepEqual(await Promise.all([...queries.map(item => usageReport(directory, item)), usageExport(directory, query)]), after);
  }
});

test('usageReport computes cacheHitRate, p50/p95 duration quantiles, and throughput stats on totals, breakdowns and request items', async t => {
  const rows = [
    row('r1', '2026-11-25T01:00:00Z', { model: 'm1', input: 1000, cached: 800, output: 200, total: 1200, durationMs: 1000 }),
    row('r2', '2026-11-25T02:00:00Z', { model: 'm1', input: 1000, cached: 600, output: 300, total: 1300, durationMs: 2000 }),
    row('r3', '2026-11-25T03:00:00Z', { model: 'm1', input: 1000, cached: 400, output: 500, total: 1500, durationMs: 10000 }),
  ];
  const directory = await ledger(t, { '2026-11-25': rows });
  const report = await uncached.usageReport(directory, { timeZone: 'UTC', now: NOW, range: 'today' });
  assert.equal(report.totals.cacheHitRate, 1800 / 3000);
  assert.equal(report.totals.p50DurationMs, 2000);
  assert.equal(report.totals.p95DurationMs, 10000);
  assert.equal(report.totals.outputTokensPerSec, 76.9);
  assert.equal(report.totals.totalTokensPerSec, 307.7);

  const modelRow = report.dimensions.model.find(item => item.key === 'm1');
  assert.equal(modelRow.p50DurationMs, 2000);
  assert.equal(modelRow.p95DurationMs, 10000);
  assert.equal(modelRow.outputTokensPerSec, 76.9);
  assert.equal(modelRow.cacheHitRate, 0.6);

  const itemR1 = report.requests.items.find(item => item.id === 'r1');
  assert.equal(itemR1.cacheHitRate, 0.8);
  assert.equal(itemR1.outputTokensPerSec, 200);
  assert.equal(itemR1.totalTokensPerSec, 1200);
});

test('usageReport uses decode generationMs when recorded, excludes failed/cancelled 0-token rows, and exposes TTFT stats', async t => {
  const rows = [
    // Cancelled/error requests with 0 output must NOT drag down throughput denominators.
    row('cancel-1', '2026-11-25T01:00:00Z', { model: 'm1', input: 0, output: 0, total: 0, durationMs: 30000, status: 'cancelled' }),
    row('err-1', '2026-11-25T01:05:00Z', { model: 'm1', input: 0, output: 0, total: 0, durationMs: 20000, status: 'error', error: 'HTTP 504' }),
    // Legacy row without generationMs (slow prefill + fast decode = 4s total, 200 out)
    row('legacy-ok', '2026-11-25T01:10:00Z', { model: 'm1', input: 1000, output: 200, total: 1200, durationMs: 4000, status: 'ok' }),
    // Streaming rows with TTFT and decode-only generationMs: (400 + 600) / ((1000 + 2000) / 1000) = 333.3 tok/s
    row('stream-1', '2026-11-25T02:00:00Z', { model: 'm1', input: 1000, output: 400, total: 1400, durationMs: 4000, ttftMs: 3000, generationMs: 1000, status: 'ok' }),
    row('stream-2', '2026-11-25T02:05:00Z', { model: 'm1', input: 1000, output: 600, total: 1600, durationMs: 6000, ttftMs: 4000, generationMs: 2000, status: 'ok' }),
  ];
  const directory = await ledger(t, { '2026-11-25': rows });
  const report = await uncached.usageReport(directory, { timeZone: 'UTC', now: NOW, range: 'today' });

  // Throughput comes from decode generationMs on rows that recorded it (excluding TTFT & cancelled/error rows)
  assert.equal(report.totals.outputTokensPerSec, 333.3);
  // totalTokensPerSec sums total across eligible rows (1200+1400+1600 = 4200 over 4+4+6 = 14s -> 300.0)
  assert.equal(report.totals.totalTokensPerSec, 300);
  assert.equal(report.totals.avgTtftMs, 3500);
  assert.equal(report.totals.p50TtftMs, 3000);

  const s1 = report.requests.items.find(item => item.id === 'stream-1');
  assert.equal(s1.ttftMs, 3000);
  assert.equal(s1.generationMs, 1000);
  assert.equal(s1.outputTokensPerSec, 400);

  const cancelled = report.requests.items.find(item => item.id === 'cancel-1');
  assert.equal(cancelled.outputTokensPerSec, null);
  assert.equal(cancelled.totalTokensPerSec, null);

  // Legacy-only report falls back to ok output/durationMs while still excluding cancelled/error 0-token rows
  const legacyDir = await ledger(t, { '2026-11-25': rows.slice(0, 3) });
  const legacyReport = await uncached.usageReport(legacyDir, { timeZone: 'UTC', now: NOW, range: 'today' });
  assert.equal(legacyReport.totals.outputTokensPerSec, 50);
  assert.equal(legacyReport.totals.avgTtftMs, null);
});
