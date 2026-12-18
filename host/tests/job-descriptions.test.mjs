// Job descriptions for new Bots: the built-in tool, the search behind it, waiting and joining,
// page filtering, where the result file may come from, and the admin settings.
import assert from 'node:assert/strict';
import { mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import test from 'node:test';
import { Applications } from '../server/applications.mjs';
import { Connectors } from '../server/connectors.mjs';
import { isJobText, JobDescriptions, JOB_DESCRIPTIONS_ID, jobExcerpt, jobPlan } from '../server/job-descriptions.mjs';
import { Plugins } from '../server/plugins.mjs';
import { encodeSharingZip } from '../server/sharing-zip.mjs';
import { Skills } from '../server/skills.mjs';

const DUTIES = `岗位职责\n1. 负责分析各期财务报表，为公司决策提供数据支持；\n任职要求\n本科以上学历，财务相关专业。${'熟悉预算与报表。'.repeat(12)}`;
const LOGIN = `Create an account or sign in. All fields marked with * are required. ${'Continue with Google. '.repeat(10)}`;
const ORIGIN = 'http://crawler.test:18090';
const row = (n, extra = {}) => ({ url: `https://site${n}.test/`, title: `页面${n}`, status: 200, text_path: `raw/text/${n}.txt`, ...extra });
const done = (sample, link = `${ORIGIN}/download/j1/bundle.zip`) => ({ ok: true, job_id: 'j1', status: 'done', stats: { s1: { out: 8 } }, sample, failures: [], downloads: { 'bundle.zip': link } });

async function setup(t, { reply, files = { 'j1/raw/text/1.txt': DUTIES }, waitMs = 2000 } = {}) {
  const dir = await mkdtemp(join(tmpdir(), 'rokbot-jobs-'));
  t.after(() => rm(dir, { recursive: true, force: true }));
  const connectors = await new Connectors(dir).load();
  t.after(() => connectors.close());
  const plugins = await new Plugins(dir, { connectors, skills: await new Skills(dir).load() }).load();
  const applications = await new Applications({ connectors, plugins }).load();
  await connectors.store.save({ id: 'crawler', name: 'Crawler', description: '', url: `${ORIGIN}/mcp`, auth: { type: 'none' }, enabled: true });
  await connectors.store.mutate(data => {
    Object.assign(data.connectors.find(item => item.id === 'crawler'), { installed: true, enabled: true, tools: [{ name: 'advanced_query', inputSchema: { type: 'object' } }] });
  });
  const calls = [], fetched = [], call = connectors.mcp.call.bind(connectors.mcp);
  connectors.mcp.call = async (id, name, args) => {
    if (id !== 'crawler') return call(id, name, args);
    calls.push(args);
    return { content: [{ type: 'text', text: JSON.stringify(await reply(args, calls.length)) }] };
  };
  const fetchImpl = async url => { fetched.push(String(url)); return new Response(encodeSharingZip(files)); };
  const jobs = await new JobDescriptions({ dataDir: dir, connectors, applications, fetchImpl, waitMs, pollMs: 5 }).load();
  const tool = async args => JSON.parse((await call(JOB_DESCRIPTIONS_ID, 'find_job_description', args)).content[0].text);
  return { jobs, tool, calls, fetched, connectors, applications };
}

test('Bots see the tool only while it is switched on', async t => {
  const { jobs, connectors } = await setup(t, { reply: () => done([row(1)]) });
  const visible = () => connectors.effective().some(item => item.name === 'Job descriptions');
  // On by default with the crawler as the source, until the admin saves the settings.
  assert.equal(visible(), true);
  assert.deepEqual(await jobs.overview(), { ok: true, enabled: true, connectorId: 'crawler', problem: '', connectors: [{ id: 'crawler', name: 'Crawler' }] });
  await jobs.save({ enabled: false, connectorId: '' });
  assert.equal(visible(), false);
  assert.deepEqual(await jobs.overview(), { ok: true, enabled: false, connectorId: '', problem: 'no-connector', connectors: [{ id: 'crawler', name: 'Crawler' }] });
  await assert.rejects(jobs.save({ enabled: true, connectorId: '' }), /资料来源/);
  await assert.rejects(jobs.save({ enabled: true, connectorId: 'app-builder' }), /不能查询/);
  await jobs.save({ enabled: true, connectorId: 'crawler' });
  assert.equal(visible(), true);
  await jobs.save({ enabled: false, connectorId: 'crawler' });
  assert.equal(visible(), false);
});

test('a position gives the pages that describe it, and a second question costs nothing', async t => {
  const { jobs, tool, calls, fetched } = await setup(t, {
    reply: () => done([row(1), row(2), row(3, { status: 503 }), row(4)]),
    files: { 'j1/raw/text/1.txt': DUTIES, 'j1/raw/text/2.txt': LOGIN, 'j1/raw/text/3.txt': DUTIES },
  });
  await jobs.save({ enabled: true, connectorId: 'crawler' });
  const found = await tool({ title: ' 财务分析师 ' });
  assert.equal(found.status, 'found');
  assert.deepEqual(found.pages.map(page => page.url), ['https://site1.test/']);
  assert.match(found.pages[0].text, /负责分析/);
  assert.match(found.next, /确认后才用 UpdateProfile/);
  assert.deepEqual(calls[0].plan, jobPlan('财务分析师', 'zh'));
  await tool({ title: '财务分析师' });
  assert.equal(calls.length, 1);
  assert.equal(fetched.length, 1);
  await tool({ title: 'Financial Analyst' });
  assert.equal(calls[1].plan.region.country, 'US');
});

test('a slow search reports running and the next question gets its result', async t => {
  let ready = false;
  const { jobs, tool, calls } = await setup(t, { waitMs: 30, reply: () => ready ? done([row(1)]) : { ok: true, job_id: 'j1', status: 'running' } });
  await jobs.save({ enabled: true, connectorId: 'crawler' });
  assert.equal((await tool({ title: '运营' })).status, 'running');
  ready = true;
  jobs.waitMs = 2000;
  assert.equal((await tool({ title: '运营' })).status, 'found');
  assert.equal(calls.filter(args => args.plan).length, 1);
  assert.deepEqual(calls.at(-1), { job_id: 'j1' });
});

test('failures are told to the Bot and not kept', async t => {
  const replies = [
    { ok: true, job_id: 'j1', status: 'done', stats: { s1: { out: 0 } }, sample: [], failures: [{ reason: 'usage limit' }] },
    done([row(1)], 'http://elsewhere.test/bundle.zip'),
    done([row(9)]),
    done([row(1)]),
  ];
  const { jobs, tool, fetched } = await setup(t, { reply: (_args, count) => replies[count - 1] });
  await jobs.save({ enabled: true, connectorId: 'crawler' });
  assert.match((await tool({ title: '会计' })).error, /usage limit/);
  assert.match((await tool({ title: '会计' })).error, /结果文件/);
  assert.deepEqual(fetched, []);
  assert.equal((await tool({ title: '会计' })).status, 'not_found');
  assert.equal((await tool({ title: '会计' })).status, 'found');
  assert.match((await tool({ title: 'x' })).error, /2–60/);
});

test('opening the page reads the tools of an application that was just added', async t => {
  const { jobs, connectors } = await setup(t, { reply: () => done([]) });
  const crawler = connectors.store.data.connectors.find(item => item.id === 'crawler'), [tool] = crawler.tools;
  await connectors.store.mutate(() => { crawler.tools = []; });
  connectors.mcp.tools = async id => { assert.equal(id, 'crawler'); crawler.tools = [tool]; };
  assert.deepEqual((await jobs.overview()).connectors.map(item => item.id), ['crawler']);
});

test('a source that was turned off is not asked', async t => {
  const { jobs, tool, calls, connectors } = await setup(t, { reply: () => done([row(1)]) });
  await jobs.save({ enabled: true, connectorId: 'crawler' });
  await connectors.store.mutate(data => { data.connectors.find(item => item.id === 'crawler').enabled = false; });
  assert.equal(jobs.problem(), 'disabled');
  assert.equal((await tool({ title: '会计' })).status, 'unavailable');
  assert.equal(calls.length, 0);
});

test('page texts: sign-in pages are dropped and long pages start near the duties', () => {
  assert.equal(isJobText(LOGIN), false);
  assert.equal(isJobText(DUTIES), true);
  const long = jobExcerpt(`${'菜单 '.repeat(3000)}${DUTIES}`);
  assert.ok(long.length <= 4000 && long.includes('负责分析'));
});

test('a crawler added later becomes the default source; saved settings stay', async t => {
  const { jobs, connectors } = await setup(t, { reply: () => done([]) });
  await jobs.save({ enabled: false, connectorId: '' });
  await connectors.store.save({ id: 'crawler2', name: '爬虫', description: '', url: `${ORIGIN}/mcp2`, auth: { type: 'none' }, enabled: true });
  await jobs.autoConfigure({ fetchTools: true });
  assert.equal((await jobs.overview()).enabled, false);
});
