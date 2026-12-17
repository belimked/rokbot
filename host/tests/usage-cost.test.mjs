// The money-only view of the usage ledger (host/runtime/usage-report.mjs usageCost(), served as
// GET /local/usage/cost): the clients show it to people who should not see tokens or models.
import assert from 'node:assert/strict';
import { mkdtemp, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import test from 'node:test';
import { usageCost, usageReport } from '../runtime/usage-report.mjs';

const row = (id, at, extra = {}) => JSON.stringify({ id, at, model: 'm1', kind: 'chat', input: 1_000_000, output: 100_000,
  total: 1_100_000, cached: 0, cacheWrite: 0, reasoning: 0, ...extra }) + '\n';
async function ledger(t, rows) {
  const directory = await mkdtemp(join(tmpdir(), 'rokbot-usage-cost-'));
  t.after(() => rm(directory, { recursive: true, force: true }));
  const days = Map.groupBy(rows, line => JSON.parse(line).at.slice(0, 10));
  for (const [day, lines] of days) await writeFile(join(directory, `${day}.jsonl`), lines.join(''));
  return directory;
}
const NOW = new Date('2026-12-17T08:00:00Z'); // 16:00 in Shanghai
const PRICES = { currency: 'CNY', m1: { input: 2, output: 8 } }; // 1M in + 0.1M out = ¥2.8

test('usageCost: today, 7 and 30 days, this and last month, members by amount; nothing but money', async t => {
  const directory = await ledger(t, [
    row('a', '2026-12-17T01:00:00Z', { agentId: 'bot-1' }),
    row('b', '2026-12-14T01:00:00Z', { agentId: 'bot-2' }),
    row('c', '2026-12-01T01:00:00Z', { agentId: 'bot-1' }),
    // 23:30 on 30 November in UTC is 07:30 on 1 December in Shanghai: this month.
    row('d', '2026-11-30T23:30:00Z', { agentId: 'bot-2' }),
    row('e', '2026-11-20T01:00:00Z', { agentId: 'bot-1' }),
    row('f', '2026-10-31T01:00:00Z', { agentId: 'bot-1' }),
  ]);
  const cost = await usageCost(directory, { timeZone: 'Asia/Shanghai', now: NOW, prices: PRICES,
    names: { agents: new Map([['bot-1', '老张']]) } });
  assert.equal(cost.priced, true);
  assert.equal(cost.currency, 'CNY');
  assert.equal(cost.partial, false);
  assert.deepEqual(cost.today, { cost: 2.8 });
  assert.deepEqual(cost.last7, { cost: 5.6 });
  assert.deepEqual(cost.last30, { cost: 14 });
  assert.deepEqual(cost.month, { from: '2026-12-01', to: '2026-12-17', cost: 11.2 });
  assert.deepEqual(cost.lastMonth, { from: '2026-11-01', to: '2026-11-30', cost: 2.8 });
  assert.deepEqual(cost.members, [{ id: 'bot-1', name: '老张', cost: 5.6 }, { id: 'bot-2', name: null, cost: 5.6 }]);
  // Only amounts: no token counts, models or request counts anywhere in the answer.
  const text = JSON.stringify(cost);
  for (const word of ['input', 'output', 'total', 'requests', 'm1', 'token', 'model']) assert.ok(!text.includes(word), word);

  // The same pricing as the report.
  const report = await usageReport(directory, { timeZone: 'Asia/Shanghai', now: NOW, range: '7d', prices: PRICES });
  assert.equal(Math.round(report.totals.cost * 1e6) / 1e6, cost.last7.cost);
});

test('usageCost: without prices every amount is null; unpriced models make it partial; a member sees their own', async t => {
  const directory = await ledger(t, [
    row('a', '2026-12-17T01:00:00Z', { agentId: 'bot-1' }),
    row('b', '2026-12-17T02:00:00Z', { agentId: 'bot-2', model: 'other' }),
    row('c', '2026-12-16T02:00:00Z', { agentId: 'bot-2' }),
  ]);
  const none = await usageCost(directory, { timeZone: 'Asia/Shanghai', now: NOW });
  assert.equal(none.priced, false);
  assert.equal(none.currency, null);
  assert.deepEqual([none.today.cost, none.last7.cost, none.month.cost, none.lastMonth.cost], [null, null, null, null]);
  assert.deepEqual(none.members, []);

  const all = await usageCost(directory, { timeZone: 'Asia/Shanghai', now: NOW, prices: { m1: { input: 2, output: 8 } } });
  assert.equal(all.partial, true);
  assert.equal(all.currency, null);
  assert.equal(all.today.cost, 2.8);
  assert.equal(all.month.cost, 5.6);

  const own = await usageCost(directory, { timeZone: 'Asia/Shanghai', now: NOW, prices: PRICES, rowFilter: item => item.agentId === 'bot-1' });
  assert.equal(own.partial, false, 'the unpriced row is someone else\'s');
  assert.equal(own.month.cost, 2.8);
  assert.deepEqual(own.members.map(item => item.id), ['bot-1']);

  const empty = await usageCost(join(directory, 'missing'), { timeZone: 'Asia/Shanghai', now: NOW, prices: PRICES });
  assert.equal(empty.month.cost, 0);
  assert.deepEqual(empty.members, []);
});
