// Tasks & interaction > Learning: which knowledge base Bots learn from, how often by Bot age,
// each Bot's own switch, and what the last visits kept (host/server/learning.mjs); and where new
// Bots look up the duties of their position (host/server/job-descriptions.mjs), and whether apprentices
// pick up skills from GitHub while they learn (host/server/skill-learning.mjs).
import { t, html, locale } from './i18n.js';
import { $, node, badge, button, dropdown, empty, errorText, toggle } from './ui.js';

const API = '/admin/api/learning', JOBS_API = '/admin/api/job-descriptions', SKILLS_API = '/admin/api/skill-learning';
const RESULTS = {
  learned: ['学到新内容', 'success'], 'nothing-relevant': ['与岗位无关', ''], empty: ['没有新内容', ''], error: ['失败', 'danger'],
};
const PROBLEMS = {
  'no-connector': '还没有选择知识库，选择后才会开始学习。',
  disabled: '所选知识库已停用，请先在「应用」中启用。',
  'no-tool': '所选知识库还没有“查询更新”工具，提供后一小时内会自动开始学习，在此之前不调用模型。',
};
const JOB_PROBLEMS = {
  'no-connector': '所选应用已不存在，请重新选择资料来源。',
  disabled: '所选应用已停用或未授权，请先在「应用」中处理。',
  'no-tool': '所选应用的查询工具已停用，请先在「应用」中启用。',
};
const formatTime = value => value ? new Date(value).toLocaleString(locale, { month: 'numeric', day: 'numeric', hour: '2-digit', minute: '2-digit' }) : '—';
const everyText = minutes => minutes % 60 === 0 ? t('每 {0} 小时', minutes / 60) : t('每 {0} 分钟', minutes);

function select(options, value, label) {
  const element = dropdown({ label });
  element.replaceChildren(...options.map(([id, text]) => new Option(text, id)));
  element.value = value;
  return element;
}

export function createLearningPage({ api, toast, act }) {
  const panel = $('[data-panel=learning]');
  panel.innerHTML = html(`
    <header class="page-header"><h1>定期学习</h1></header>
    <p id="learning-error" class="error" role="alert" hidden></p>
    <section class="section">
      <div class="section-head"><h2 class="section-title">学习设置</h2>
        <p class="section-hint">Bot 定期到知识库查看有没有新内容，逐条对照自己的职责，用得上的才记入记忆。写了职责的 Bot 才会学习，没写的会主动问你；没有新内容时不调用模型，也不会发消息。</p></div>
      <p id="learning-problem" class="hint" hidden></p>
      <form id="learning-form" class="card form-card">
        <div class="row"><span class="row-copy"><span class="row-title">启用定期学习</span><span class="row-hint">整理内容使用「模型」页的记忆提取模型</span></span><span class="row-control auto" id="learning-enabled-slot"></span></div>
        <div class="row"><span class="row-copy"><span class="row-title">参与的 Bot</span><span class="row-hint">下方可以为单个 Bot 另行设置</span></span><span class="row-control" id="learning-scope-slot"></span></div>
        <div class="row"><span class="row-copy"><span class="row-title">知识库</span><span class="row-hint">从已添加的应用中选择</span></span><span class="row-control" id="learning-connector-slot"></span></div>
        <div class="row"><span class="row-copy"><span class="row-title">查询更新的工具</span><span class="row-hint">知识库用来返回新内容的工具名称</span></span><span class="row-control"><input id="learning-tool" type="text" maxlength="200" autocomplete="off" spellcheck="false" aria-label="查询更新的工具"></span></div>
        <div class="learning-tiers"><span class="row-title">学习频率</span><span class="row-hint">按 Bot 添加后的天数计算</span><div id="learning-tiers"></div></div>
        <div class="actions"><button id="learning-add-tier" class="btn" type="button">增加阶段</button><button id="learning-save" class="btn btn-primary" type="submit">保存</button></div>
      </form>
    </section>
    <section class="section">
      <div class="section-head"><h2 class="section-title">新 Bot 的岗位资料</h2>
        <p class="section-hint">添加 Bot 后，它会先问怎么称呼、担任什么岗位，再查询这个岗位通常负责什么，整理成职责请用户确认。</p></div>
      <p id="jobs-problem" class="hint" hidden></p>
      <div class="card form-card" id="jobs-card">
        <div class="row"><span class="row-copy"><span class="row-title">查询岗位资料</span><span class="row-hint">关闭后，Bot 会多问几个问题，自己拟定职责</span></span><span class="row-control auto" id="jobs-enabled-slot"></span></div>
        <div class="row"><span class="row-copy"><span class="row-title">资料来源</span><span class="row-hint" id="jobs-connector-hint">提供网页搜索的爬虫应用</span></span><span class="row-control" id="jobs-connector-slot"></span></div>
        <div class="row"><span class="row-copy"><span class="row-title">学徒从 GitHub 学技能</span><span class="row-hint">学习期从公开仓库挑最多 3 个与职责相符的技能。注意：装上的技能这台 Host 的所有 Bot 都会带上，默认关闭</span></span><span class="row-control auto" id="skills-enabled-slot"></span></div>
        <form class="row" id="jobs-test"><span class="row-copy"><span class="row-title">试查一个岗位</span><span class="row-hint">通常需要 10–50 秒</span></span><span class="row-control"><input id="jobs-title" type="text" required minlength="2" maxlength="60" autocomplete="off" aria-label="岗位名称" placeholder="岗位名称"><button id="jobs-run" class="btn" type="submit">查询</button></span></form>
        <div id="jobs-result"></div>
      </div>
    </section>
    <section class="section"><div class="section-head"><h2 class="section-title">各 Bot 学习情况</h2></div><div id="learning-bots" class="card"></div></section>
    <section class="section"><div class="section-head"><h2 class="section-title">最近学习记录</h2>
      <p class="section-hint">学到的内容保存在 Bot 的记忆里，可以让 Bot 修改或忘记。</p></div><div id="learning-history" class="card"></div></section>`);

  let data = null;
  const enabled = toggle(false, t('启用定期学习'));
  const scope = select([['new', t('启用后新添加的 Bot')], ['all', t('全部 Bot')]], 'new', t('参与的 Bot'));
  const connector = dropdown({ label: t('知识库') });
  $('#learning-enabled-slot', panel).append(enabled);
  $('#learning-scope-slot', panel).append(scope);
  $('#learning-connector-slot', panel).append(connector);
  const tiers = $('#learning-tiers', panel);

  function tierRow({ untilDays, everyMinutes }) {
    const row = node('div', 'learning-tier'), hours = everyMinutes % 60 === 0;
    if (untilDays !== null) {
      const days = node('input', 'learning-days');
      Object.assign(days, { type: 'number', min: '1', max: '3650', required: true, value: String(untilDays) });
      days.setAttribute('aria-label', t('阶段天数'));
      row.append(node('span', '', t('前')), days, node('span', '', t('天内，每')));
    } else row.append(node('span', '', t('之后，每')));
    const amount = node('input', 'learning-amount');
    Object.assign(amount, { type: 'number', min: '1', max: '10080', required: true, value: String(hours ? everyMinutes / 60 : everyMinutes) });
    amount.setAttribute('aria-label', t('学习间隔'));
    const unit = select([['1', t('分钟')], ['60', t('小时')]], hours ? '60' : '1', t('时间单位'));
    row.append(amount, unit, node('span', '', t('一次')));
    if (untilDays !== null) row.append(button(t('删除阶段'), { size: 'sm', onClick: () => row.remove() }));
    row.read = () => ({ untilDays: untilDays === null ? null : Number($('.learning-days', row).value), everyMinutes: Number(amount.value) * Number(unit.value) });
    return row;
  }
  $('#learning-add-tier', panel).onclick = () => {
    const rows = [...tiers.children], before = rows.at(-2)?.read();
    tiers.insertBefore(tierRow({ untilDays: (before?.untilDays ?? 0) + 7, everyMinutes: before?.everyMinutes ?? 60 }), rows.at(-1));
  };

  const formValue = () => ({ ...data.settings, enabled: enabled.checked, scope: scope.value, connectorId: connector.value,
    toolName: $('#learning-tool', panel).value.trim(), tiers: [...tiers.children].map(row => row.read()) });

  function renderForm() {
    const { settings, connectors } = data;
    enabled.checked = settings.enabled;
    scope.value = settings.scope;
    connector.replaceChildren(...[['', t('未选择')], ...connectors.map(item => [item.id, item.name])].map(([id, text]) => new Option(text, id)));
    connector.value = connectors.some(item => item.id === settings.connectorId) ? settings.connectorId : '';
    $('#learning-tool', panel).value = settings.toolName;
    tiers.replaceChildren(...settings.tiers.map(tierRow));
  }

  function renderStatus() {
    const notice = $('#learning-problem', panel);
    notice.hidden = !data.settings.enabled || !data.problem;
    notice.textContent = t(PROBLEMS[data.problem] ?? '');
    $('#learning-bots', panel).replaceChildren(...(data.bots.length ? data.bots.map(botRow) : [empty(t('还没有 Bot'))]));
    $('#learning-history', panel).replaceChildren(...(data.history.length ? data.history.map(historyRow) : [empty(t('还没有学习记录'))]));
  }

  function botRow(bot) {
    const row = node('div', 'proactive-bot-row'), info = node('div', 'proactive-bot-info'), head = node('div', 'tasks-task-topline'), controls = node('div', 'proactive-bot-controls');
    head.append(node('strong', '', bot.name), badge(bot.learns ? everyText(bot.everyMinutes) : t('不学习'), bot.learns ? 'accent' : ''));
    if (bot.learns && !bot.hasRole) head.append(badge(t('未写职责')));
    if (bot.result === 'error') head.append(badge(t('上次失败'), 'danger'));
    const details = [`${t('上次')} ${formatTime(bot.lastAt)}`];
    if (bot.nextAt && !data.problem) details.push(`${t('下次')} ${formatTime(Math.max(bot.nextAt, Date.now()))}`);
    details.push(t('已学到 {0} 条', bot.learned));
    if (bot.needsDuties && bot.askedAt) details.push(`${t('已问过职责')} ${formatTime(bot.askedAt)}`);
    info.append(head, node('div', 'tasks-task-notes', details.join(' · ')));
    const own = select([['', t('跟随全局')], ['on', t('学习')], ['off', t('不学习')]], bot.override === null ? '' : bot.override ? 'on' : 'off', `${bot.name} ${t('定期学习')}`);
    own.addEventListener('change', () => void act(own, async () => {
      // Only this switch is saved here; edits in the form above stay unsaved.
      const bots = { ...data.settings.bots };
      if (own.value) bots[bot.agentId] = { enabled: own.value === 'on' }; else delete bots[bot.agentId];
      data = await api(API, { method: 'PUT', body: { ...data.settings, bots } });
      toast(t('已保存'));
      renderStatus();
    }));
    const run = button(t('立即学习'), { size: 'sm', onClick: event => act(event.currentTarget, async () => {
      data = await api(`${API}/${encodeURIComponent(bot.agentId)}/run`, { method: 'POST', body: {} });
      const { result, learned, error } = data.record;
      toast(result === 'learned' ? t('学到 {0} 条新内容', learned.length) : result === 'error' ? `${t('失败')}: ${error}` : t(RESULTS[result][0]));
      renderStatus();
    }) });
    run.disabled = Boolean(data.problem) || !bot.hasRole;
    if (!bot.hasRole) run.title = t('写好职责后才会学习');
    controls.append(own);
    if (bot.needsDuties) controls.append(button(t('让它问职责'), { size: 'sm', onClick: event => act(event.currentTarget, async () => {
      data = await api(`${API}/${encodeURIComponent(bot.agentId)}/ask`, { method: 'POST', body: {} });
      toast(t('已让 Bot 在对话里提问'));
      renderStatus();
    }) }));
    if (bot.hasRole) controls.append(run);
    row.append(info, controls);
    return row;
  }

  function historyRow(entry) {
    const row = node('div', 'row'), copy = node('span', 'row-copy'), top = node('div', 'tasks-task-topline'), time = node('span', 'row-control auto');
    const [label, tone] = RESULTS[entry.result] ?? [entry.result, ''];
    top.append(node('span', 'row-title', entry.name || entry.agentId), badge(t(label), tone));
    copy.append(top);
    for (const text of entry.learned ?? []) copy.append(node('span', 'row-hint', text));
    if (entry.error) copy.append(node('span', 'row-hint', entry.error));
    time.append(node('span', 'row-value', formatTime(entry.at)));
    row.append(copy, time);
    return row;
  }

  $('#learning-form', panel).addEventListener('submit', event => {
    event.preventDefault();
    if (data) void act($('#learning-save', panel), async () => {
      data = await api(API, { method: 'PUT', body: formValue() });
      toast(t('已保存定期学习设置'));
      renderForm(); renderStatus();
    });
  });

  let jobs = null;
  const jobsEnabled = toggle(false, t('查询岗位资料')), jobsConnector = dropdown({ label: t('资料来源') });
  $('#jobs-enabled-slot', panel).append(jobsEnabled);
  $('#jobs-connector-slot', panel).append(jobsConnector);

  function renderJobs() {
    const { enabled: on, connectorId, connectors, problem } = jobs, notice = $('#jobs-problem', panel);
    jobsEnabled.checked = on;
    jobsConnector.replaceChildren(...[['', t('未选择')], ...connectors.map(item => [item.id, item.name])].map(([id, text]) => new Option(text, id)));
    jobsConnector.value = connectors.some(item => item.id === connectorId) ? connectorId : '';
    $('#jobs-connector-hint', panel).textContent = connectors.length ? t('提供网页搜索的爬虫应用') : t('请先在「应用」中添加爬虫服务并完成授权');
    notice.hidden = !on || !problem;
    notice.textContent = t(JOB_PROBLEMS[problem] ?? '');
    $('#jobs-run', panel).disabled = Boolean(problem);
  }
  const saveJobs = control => void act(control, async () => {
    try {
      jobs = await api(JOBS_API, { method: 'PUT', body: { enabled: jobsEnabled.checked, connectorId: jobsConnector.value } });
      toast(t('已保存'));
    } finally { renderJobs(); }
  });
  jobsEnabled.addEventListener('change', () => {
    // The only source is the obvious choice.
    if (jobsEnabled.checked && !jobsConnector.value && jobs?.connectors.length === 1) jobsConnector.value = jobs.connectors[0].id;
    saveJobs(jobsEnabled);
  });
  jobsConnector.addEventListener('change', () => { if (!jobsConnector.value) jobsEnabled.checked = false; saveJobs(jobsConnector); });
  $('#jobs-test', panel).addEventListener('submit', event => {
    event.preventDefault();
    const list = $('#jobs-result', panel);
    void act($('#jobs-run', panel), async () => {
      list.replaceChildren(empty(t('正在查询…')));
      try {
        const { status, pages, error } = await api(`${JOBS_API}/test`, { method: 'POST', body: { title: $('#jobs-title', panel).value } });
        list.replaceChildren(...(pages.length ? pages.map(jobRow) : [empty(status === 'running' ? t('还在查询，请稍后再点一次') : error ? `${t('失败')}: ${error}` : t('没有查到可用的资料'))]));
      } catch (error) { list.replaceChildren(); throw error; }
    });
  });
  const skillsEnabled = toggle(true, t('学徒从 GitHub 学技能'));
  $('#skills-enabled-slot', panel).append(skillsEnabled);
  const renderSkills = settings => { if (settings) skillsEnabled.checked = settings.enabled; };
  skillsEnabled.addEventListener('change', () => void act(skillsEnabled, async () => {
    try {
      renderSkills(await api(SKILLS_API, { method: 'PUT', body: { enabled: skillsEnabled.checked } }));
      toast(t('已保存'));
    } catch (error) { skillsEnabled.checked = !skillsEnabled.checked; throw error; }
  }));
  function jobRow(page) {
    const details = node('details', 'jobs-page');
    details.append(node('summary', '', page.title || page.url), node('div', 'row-hint', page.url), node('pre', '', page.text));
    return details;
  }

  async function load() {
    try {
      let skills;
      [data, jobs, skills] = await Promise.all([api(API), api(JOBS_API), api(SKILLS_API)]);
      renderJobs(); renderSkills(skills);
      $('#learning-error', panel).hidden = true;
      renderForm(); renderStatus();
    } catch (error) { errorText('#learning-error', error); }
  }
  return { load };
}
