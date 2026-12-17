import { t, html, locale } from './i18n.js';
import { $, node, badge, button, dropdown, empty, errorText, toggle } from './ui.js';
import { icon } from './icons.js';

const STATUS_LABELS = {
  queued: '排队中',
  in_progress: '进行中',
  for_review: '待确认',
  done: '已完成',
  canceled: '已取消',
};

const STATUS_TONES = {
  queued: '',
  in_progress: 'accent',
  for_review: 'warn',
  done: 'success',
  canceled: '',
};

const MODE_LABELS = {
  inherit: '跟随默认',
  off: '关闭',
  task_only: '仅任务节点主动汇报',
  full: '完整主动互动',
};

const STYLE_LABELS = {
  auto: '跟随人设自动适配',
  executive: '执行助理',
  companion: '温暖伙伴',
  coach: '督促教练',
  researcher: '情报研究',
  concise: '极简克制',
};

const DECISION_LABELS = {
  sent: ['已发送', 'success'],
  silent: ['保持静默', ''],
  superseded: ['被打断', 'warn'],
  unavailable: ['不可用', 'danger'],
};

function formatElapsed(ms) {
  const sec = Math.max(0, Math.round(Number(ms || 0) / 1000));
  if (sec < 60) return `${sec}s`;
  const min = Math.floor(sec / 60);
  if (min < 60) return `${min}m ${sec % 60}s`;
  const hr = Math.floor(min / 60);
  return `${hr}h ${min % 60}m`;
}

function formatTime(ms) {
  if (!ms) return '—';
  return new Date(ms).toLocaleString(locale, {
    month: '2-digit',
    day: '2-digit',
    hour: '2-digit',
    minute: '2-digit',
    hour12: false,
  });
}

function makeDropdown(options, value, label = '') {
  const select = dropdown({ label });
  setDropdownOptions(select, options, value);
  return select;
}

function setDropdownOptions(select, options, value) {
  select.replaceChildren(...options.map(([val, text]) => new Option(text, val)));
  select.value = options.some(([val]) => val === value) ? value : (options[0]?.[0] ?? '');
}

export function createTasksPage({ api, toast, act }) {
  const panel = $('[data-panel=tasks]');
  panel.innerHTML = html(`
    <header class="page-header">
      <h1>任务与互动</h1>
      <div class="page-actions">
        <button id="tasks-refresh" class="icon-btn" type="button" aria-label="刷新">${icon('refresh')}</button>
      </div>
    </header>
    <p id="tasks-error" class="error" role="alert" hidden></p>

    <section id="tasks-board-section" class="section">
      <div class="section-head">
        <h2 class="section-title">任务进度看板</h2>
      </div>
      <div id="tasks-kpis" class="tasks-kpi-grid"></div>
      <div class="tasks-toolbar card">
        <div class="tasks-filter-row">
          <label class="field inline-field"><span>Bot 筛选</span><span id="tasks-bot-filter-slot"></span></label>
          <label class="field inline-field"><span>状态筛选</span><span id="tasks-status-filter-slot"></span></label>
        </div>
      </div>
      <div id="tasks-bot-cards" class="tasks-cards"></div>
    </section>

    <section id="run-limit-section" class="section" hidden>
      <div class="section-head">
        <h2 class="section-title">同时执行的任务</h2>
      </div>
      <form id="run-limit-form" class="card form-card">
        <div class="row">
          <span class="row-copy"><span class="row-title">限制同时执行的任务数量</span><span class="row-hint">超出的任务自动排队，用户发来的消息排在后台任务前面。等用户回答或批准的 Bot 不占名额。</span></span>
          <span class="row-control auto" id="run-limit-enabled-slot"></span>
        </div>
        <label class="row">
          <span class="row-copy"><span class="row-title">最多同时执行</span><span class="row-hint">对整个 Host 生效；调小时，正在执行的任务会先做完</span></span>
          <span class="row-control auto"><input id="run-limit-value" type="number" min="1" max="100" required /></span>
        </label>
        <div class="row">
          <span class="row-copy"><span class="row-title">常用档位</span><span class="row-hint">点一下填入上面的数字，保存后生效；也可以直接填别的数</span></span>
          <span class="row-control auto run-limit-presets" id="run-limit-presets" role="group" aria-label="常用档位"></span>
        </div>
        <div class="row">
          <span class="row-copy"><span id="run-limit-now" class="row-hint" role="status"></span></span>
          <span class="row-control auto"><button class="btn btn-primary" type="submit">保存</button></span>
        </div>
      </form>
    </section>

    <section id="proactive-defaults-section" class="section">
      <div class="section-head">
        <h2 class="section-title">全局主动互动策略</h2>
      </div>
      <form id="proactive-defaults-form" class="card form-card">
        <div class="row">
          <span class="row-copy"><span class="row-title">启用主动互动</span><span class="row-hint">允许 Bot 在后台推进长任务时汇报进度，或按人设在空闲窗口主动互动</span></span>
          <span class="row-control auto" id="proactive-enabled-slot"></span>
        </div>
        <div class="row">
          <span class="row-copy"><span class="row-title">默认互动模式</span><span class="row-hint">未单独配置的 Bot 将沿用此默认档位</span></span>
          <span class="row-control" id="proactive-default-mode-slot"></span>
        </div>
        <div class="row">
          <span class="row-copy"><span class="row-title">按 Bot 人设自动适配</span><span class="row-hint">自动读取 Bot 简介与记忆特征，调整语气、频次与互动形式</span></span>
          <span class="row-control auto" id="proactive-adapt-slot"></span>
        </div>
        <div class="row">
          <span class="row-copy"><span class="row-title">免打扰时段</span><span class="row-hint">在夜间或休息时段暂停非阻塞型主动消息</span></span>
          <span class="row-control auto" id="proactive-quiet-enabled-slot"></span>
        </div>
        <div class="tasks-grid-fields">
          <label class="field"><span>免打扰开始 (HH:MM)</span><input id="proactive-quiet-start" type="text" placeholder="22:30" /></label>
          <label class="field"><span>免打扰结束 (HH:MM)</span><input id="proactive-quiet-end" type="text" placeholder="08:00" /></label>
          <label class="field"><span>单 Bot 每日上限</span><input id="proactive-max-daily" type="number" min="1" max="50" /></label>
          <label class="field"><span>最短间隔 (分钟)</span><input id="proactive-min-interval" type="number" min="5" max="1440" /></label>
          <label class="field"><span>空闲巡检基准 (分钟)</span><input id="proactive-checkin-interval" type="number" min="10" max="2880" /></label>
          <label class="field"><span>长任务节点汇报 (分钟)</span><input id="proactive-milestone-interval" type="number" min="1" max="120" /></label>
          <label class="field"><span>连续未回复退避次数</span><input id="proactive-backoff" type="number" min="1" max="20" /></label>
        </div>
        <div class="actions">
          <button id="proactive-save-defaults" class="btn btn-primary" type="submit">保存全局策略</button>
        </div>
      </form>
    </section>

    <section id="proactive-bots-section" class="section">
      <div class="section-head">
        <h2 class="section-title">各 Bot 人设与主动互动设置</h2>
      </div>
      <div id="proactive-bots-list" class="card"></div>
    </section>

    <section id="proactive-history-section" class="section">
      <div class="section-head">
        <h2 class="section-title">最近主动互动记录</h2>
      </div>
      <div id="proactive-history-list" class="card"></div>
    </section>
  `);

  let overviewItems = [];
  const snapshots = new Map();
  let proactiveData = { settings: null, bots: [] };
  let historyItems = [];
  let filterBot = 'all';
  let filterStatus = 'active';
  let loading = false;

  const botFilterSelect = makeDropdown([['all', t('全部 Bot')]], 'all', t('Bot 筛选'));
  const statusFilterSelect = makeDropdown([
    ['active', t('仅看进行中与待确认')],
    ['all', t('全部（含已完成）')],
    ['blocked', t('仅看阻塞 / 待确认')],
  ], 'active', t('状态筛选'));
  $('#tasks-bot-filter-slot').append(botFilterSelect);
  $('#tasks-status-filter-slot').append(statusFilterSelect);
  botFilterSelect.addEventListener('change', () => {
    filterBot = botFilterSelect.value;
    void renderBoard();
  });
  statusFilterSelect.addEventListener('change', () => {
    filterStatus = statusFilterSelect.value;
    void renderBoard();
  });

  const enabledToggle = toggle(true, t('启用主动互动'));
  const adaptToggle = toggle(true, t('按 Bot 人设自动适配'));
  const quietToggle = toggle(true, t('免打扰时段'));
  const defaultModeSelect = makeDropdown([
    ['full', t('完整主动互动')],
    ['task_only', t('仅任务节点主动汇报')],
    ['off', t('关闭')],
  ], 'full', t('默认互动模式'));

  $('#proactive-enabled-slot').append(enabledToggle);
  $('#proactive-adapt-slot').append(adaptToggle);
  $('#proactive-quiet-enabled-slot').append(quietToggle);
  $('#proactive-default-mode-slot').append(defaultModeSelect);

  function renderKpis() {
    let openTasks = 0;
    let blockedTasks = 0;
    let liveWorkers = 0;
    for (const item of overviewItems) {
      openTasks += Number(item.openTaskCount || 0);
      blockedTasks += Number(item.blockedTaskCount || 0);
      liveWorkers += Number(item.runningWorkerCount || 0);
    }
    const proactiveEnabledCount = (proactiveData.bots ?? []).filter((b) => b.effective?.enabled).length;
    const cards = [
      [t('进行中任务'), String(openTasks)],
      [t('等待确认'), String(blockedTasks)],
      [t('活跃后台子任务'), String(liveWorkers)],
      [t('已启用主动互动 Bot'), String(proactiveEnabledCount)],
    ];
    $('#tasks-kpis').replaceChildren(...cards.map(([label, val]) => {
      const box = node('div', 'tasks-kpi-card');
      box.append(node('span', 'tasks-kpi-label', label), node('strong', 'tasks-kpi-value', val));
      return box;
    }));
  }

  async function ensureSnapshots(items) {
    const targets = items.filter((item) => {
      if (filterBot !== 'all' && item.agentId !== filterBot) return false;
      if (filterStatus === 'blocked') return item.blockedTaskCount > 0 || item.activeProgress?.phase === 'blocked';
      if (filterStatus === 'active') return item.openTaskCount > 0 || item.runningWorkerCount > 0 || item.isRunning;
      return true;
    });
    await Promise.all(targets.map(async (item) => {
      try {
        const res = await api(`/admin/api/tasks/${encodeURIComponent(item.agentId)}`);
        if (res?.snapshot) snapshots.set(item.agentId, res.snapshot);
      } catch {}
    }));
    return targets;
  }

  async function renderBoard() {
    renderKpis();
    const botOptions = [['all', t('全部 Bot')], ...overviewItems.map((item) => [item.agentId, item.name || item.agentId])];
    setDropdownOptions(botFilterSelect, botOptions, filterBot);

    const targets = await ensureSnapshots(overviewItems);
    const container = $('#tasks-bot-cards');
    if (targets.length === 0) {
      container.replaceChildren(empty(t('当前暂无进行中的任务'), t('仅展示当前正在推进或待确认的活跃任务；历史已完成或长时间停滞的任务会自动隐藏。')));
      return;
    }

    const cards = targets.map((item) => {
      const snap = snapshots.get(item.agentId) ?? { tasks: [], workers: [], activity: [], activeProgress: item.activeProgress };
      const card = node('div', 'card tasks-bot-card');
      const head = node('div', 'tasks-bot-head');
      const titleWrap = node('div', 'tasks-bot-title-wrap');
      titleWrap.append(node('strong', 'tasks-bot-name', item.name || item.agentId));
      const ap = snap.activeProgress ?? item.activeProgress;
      if (ap?.summary) {
        const tone = ap.phase === 'blocked' ? 'warn' : ap.phase === 'working' ? 'accent' : ap.phase === 'done' ? 'success' : '';
        titleWrap.append(badge(ap.summary, tone));
      }
      const headActions = node('div', 'tasks-bot-actions');
      headActions.append(
        button(t('催看进度'), {
          size: 'sm',
          onClick: (ev) => act(ev.currentTarget, async () => {
            await api(`/admin/api/tasks/${encodeURIComponent(item.agentId)}/nudge`, {
              method: 'POST',
              body: { kind: 'status' },
            });
            toast(t('已请求 Bot 汇报当前进度'));
            await load();
          }),
        }),
        button(t('继续推进'), {
          size: 'sm',
          onClick: (ev) => act(ev.currentTarget, async () => {
            await api(`/admin/api/tasks/${encodeURIComponent(item.agentId)}/nudge`, {
              method: 'POST',
              body: { kind: 'resume' },
            });
            toast(t('已唤醒 Bot 推进待办任务'));
            await load();
          }),
        }),
      );
      head.append(titleWrap, headActions);
      card.append(head);

      if (ap && ap.total > 0) {
        const pct = Math.max(0, Math.min(100, Math.round((ap.done / ap.total) * 100)));
        const barWrap = node('div', 'tasks-progress-track');
        const fill = node('div', 'tasks-progress-fill');
        fill.style.width = `${pct}%`;
        barWrap.append(fill);
        card.append(barWrap);
      }

      const taskList = node('div', 'tasks-sublist');
      const tasks = snap.tasks ?? [];
      if (tasks.length > 0) {
        taskList.append(node('div', 'tasks-subtitle', t('拆解步骤')));
        for (const task of tasks) {
          const row = node('div', 'tasks-task-row');
          const copyCol = node('div', 'tasks-task-copy');
          const topLine = node('div', 'tasks-task-topline');
          topLine.append(
            node('span', 'tasks-key', task.key),
            node('span', 'tasks-task-title', task.title),
            badge(t(STATUS_LABELS[task.status] ?? task.status), STATUS_TONES[task.status] ?? ''),
          );
          copyCol.append(topLine);
          if (task.notes) copyCol.append(node('div', 'tasks-task-notes', task.notes));

          const ctl = node('div', 'tasks-task-controls');
          const statusSel = makeDropdown([
            ['queued', t('排队中')],
            ['in_progress', t('进行中')],
            ['for_review', t('待确认')],
            ['done', t('已完成')],
            ['canceled', t('已取消')],
          ], task.status, t('状态筛选'));
          statusSel.addEventListener('change', () => {
            void act(statusSel, async () => {
              await api(`/admin/api/tasks/${encodeURIComponent(item.agentId)}/mutate`, {
                method: 'POST',
                body: { op: 'update', key: task.key, status: statusSel.value },
              });
              toast(t('任务状态已更新'));
              await load();
            });
          });
          ctl.append(statusSel);
          row.append(copyCol, ctl);
          taskList.append(row);
        }
      }

      const workers = (snap.workers ?? []).filter((w) => w.kind !== 'turn' || w.status === 'running');
      if (workers.length > 0) {
        taskList.append(node('div', 'tasks-subtitle', t('后台运行子任务')));
        for (const w of workers) {
          const wRow = node('div', 'tasks-worker-row');
          const wInfo = node('div', 'tasks-task-copy');
          const wTop = node('div', 'tasks-task-topline');
          wTop.append(
            badge(w.kind, ''),
            node('span', 'tasks-task-title', w.title || w.workId),
            badge(w.stalled ? t('疑似停滞') : t(w.status === 'running' ? '运行中' : '已结算'), w.stalled ? 'warn' : 'accent'),
          );
          wInfo.append(wTop);
          const metaParts = [
            `${t('耗时')} ${formatElapsed(w.elapsedMs)}`,
            `${t('工具调用')} ${w.toolCallCount ?? 0}`,
            w.lastActivity ? w.lastActivity : '',
          ].filter(Boolean);
          wInfo.append(node('div', 'tasks-task-notes', metaParts.join(' · ')));
          const wActions = node('div', 'tasks-task-controls');
          if (w.status === 'running') {
            wActions.append(button(t('中止'), {
              size: 'sm',
              variant: 'danger',
              onClick: (ev) => act(ev.currentTarget, async () => {
                await api(`/admin/api/tasks/${encodeURIComponent(item.agentId)}/nudge`, {
                  method: 'POST',
                  body: { kind: 'cancel_worker', workId: w.workId },
                });
                toast(t('已请求中止后台任务'));
                await load();
              }),
            }));
          }
          wRow.append(wInfo, wActions);
          taskList.append(wRow);
        }
      }

      const addForm = node('form', 'tasks-add-row');
      const addInput = node('input', 'tasks-add-input');
      addInput.type = 'text';
      addInput.placeholder = t('添加新任务步骤…');
      const addBtn = button(t('添加'), { type: 'submit', size: 'sm' });
      addForm.append(addInput, addBtn);
      addForm.addEventListener('submit', (e) => {
        e.preventDefault();
        const title = addInput.value.trim();
        if (!title) return;
        void act(addBtn, async () => {
          await api(`/admin/api/tasks/${encodeURIComponent(item.agentId)}/mutate`, {
            method: 'POST',
            body: { op: 'create', title, status: 'queued' },
          });
          addInput.value = '';
          toast(t('已添加任务步骤'));
          await load();
        });
      });

      card.append(taskList, addForm);
      return card;
    });

    container.replaceChildren(...cards);
  }

  function renderProactiveDefaults() {
    const d = proactiveData.settings?.defaults;
    if (!d) return;
    enabledToggle.checked = d.enabled !== false;
    defaultModeSelect.value = d.mode || 'full';
    adaptToggle.checked = d.personaAdapt !== false;
    quietToggle.checked = d.quietHours?.enabled !== false;
    $('#proactive-quiet-start').value = d.quietHours?.start || '22:30';
    $('#proactive-quiet-end').value = d.quietHours?.end || '08:00';
    $('#proactive-max-daily').value = String(d.maxDailyPerBot ?? 3);
    $('#proactive-min-interval').value = String(d.minIntervalMinutes ?? 60);
    $('#proactive-checkin-interval').value = String(d.checkInIntervalMinutes ?? 120);
    $('#proactive-milestone-interval').value = String(d.milestoneReportMinutes ?? 5);
    $('#proactive-backoff').value = String(d.backoffAfterUnanswered ?? 2);
  }

  function renderProactiveBots() {
    const bots = proactiveData.bots ?? [];
    const list = $('#proactive-bots-list');
    if (bots.length === 0) {
      list.replaceChildren(empty(t('暂无可配置的 Bot'), t('创建 Bot 后即可在此按人设调整主动互动方式。')));
      return;
    }

    const rows = bots.map((bot) => {
      const cfg = proactiveData.settings?.bots?.[bot.agentId] ?? {};
      const persona = bot.persona ?? {};
      const row = node('div', 'proactive-bot-row');
      const info = node('div', 'proactive-bot-info');
      const heading = node('div', 'tasks-task-topline');
      heading.append(
        node('strong', '', bot.name || bot.agentId),
        badge(`${t('人设适配')}: ${t(persona.labelZh || '执行助理')}`, 'accent'),
      );
      if (bot.state?.inQuietHours) heading.append(badge(t('免打扰中'), 'warn'));
      if (bot.state?.backedOff) heading.append(badge(t('已退避暂停'), 'warn'));
      info.append(
        heading,
        node('div', 'tasks-task-notes', t(persona.toneZh || '')),
        node('div', 'tasks-task-notes', `${t('今日已发')} ${bot.state?.dailySentCount ?? 0}/${bot.effective?.maxDaily ?? 3} · ${t('连续未回复')} ${bot.state?.unansweredCount ?? 0}`),
      );

      const controls = node('div', 'proactive-bot-controls');
      const modeSel = makeDropdown(Object.entries(MODE_LABELS).map(([k, v]) => [k, t(v)]), cfg.mode || 'inherit', t('默认互动模式'));
      const styleSel = makeDropdown(Object.entries(STYLE_LABELS).map(([k, v]) => [k, t(v)]), cfg.styleOverride || 'auto', t('人设适配'));
      const qCfg = cfg.quietHours;
      const initialQuietMode = !qCfg ? 'inherit' : (qCfg.enabled === false ? 'off' : 'custom');
      const quietSel = makeDropdown([
        ['inherit', t('跟随全局免打扰')],
        ['custom', t('自定义免打扰时段')],
        ['off', t('全天允许（不免打扰）')],
      ], initialQuietMode, t('免打扰时段'));
      const defQuiet = proactiveData.settings?.defaults?.quietHours ?? {};
      const quietTimesWrap = node('div', 'proactive-bot-quiet-times');
      quietTimesWrap.style.display = initialQuietMode === 'custom' ? 'inline-flex' : 'none';
      quietTimesWrap.style.gap = '6px';
      quietTimesWrap.style.alignItems = 'center';
      const quietStart = node('input', 'proactive-time-input');
      quietStart.type = 'time';
      quietStart.value = qCfg?.start || defQuiet.start || '22:30';
      const quietEnd = node('input', 'proactive-time-input');
      quietEnd.type = 'time';
      quietEnd.value = qCfg?.end || defQuiet.end || '08:00';
      quietTimesWrap.append(quietStart, node('span', '', '–'), quietEnd);
      quietSel.addEventListener('change', () => {
        quietTimesWrap.style.display = quietSel.value === 'custom' ? 'inline-flex' : 'none';
      });
      const hintInput = node('input', 'proactive-hint-input');
      hintInput.type = 'text';
      hintInput.placeholder = t('自定义主动互动提示（可选）');
      hintInput.value = cfg.customHint || '';

      const saveBtn = button(t('保存'), {
        size: 'sm',
        onClick: (ev) => act(ev.currentTarget, async () => {
          const current = proactiveData.settings ?? { defaults: {}, bots: {} };
          const nextBots = { ...(current.bots ?? {}) };
          const entry = {
            ...(nextBots[bot.agentId] ?? {}),
            mode: modeSel.value,
            styleOverride: styleSel.value,
            customHint: hintInput.value.trim(),
          };
          if (quietSel.value === 'inherit') {
            delete entry.quietHours;
          } else {
            entry.quietHours = {
              enabled: quietSel.value !== 'off',
              start: quietStart.value || defQuiet.start || '22:30',
              end: quietEnd.value || defQuiet.end || '08:00',
            };
          }
          nextBots[bot.agentId] = entry;
          proactiveData = await api('/admin/api/proactive/settings', {
            method: 'PUT',
            body: { defaults: current.defaults, bots: nextBots },
          });
          toast(t('已保存 Bot 主动互动设置'));
          renderProactiveBots();
        }),
      });

      const testBtn = button(t('立即测试互动'), {
        size: 'sm',
        variant: 'primary',
        onClick: (ev) => act(ev.currentTarget, async () => {
          const res = await api(`/admin/api/proactive/${encodeURIComponent(bot.agentId)}/trigger`, {
            method: 'POST',
            body: { promptHint: hintInput.value.trim() },
          });
          if (res?.decision === 'sent') {
            toast(`${t('测试已发送')}: ${res.preview || ''}`);
          } else {
            toast(`${t('测试结果')}: ${t(DECISION_LABELS[res?.decision]?.[0] || '保持静默')}`);
          }
          await load();
        }),
      });

      controls.append(modeSel, styleSel, quietSel, quietTimesWrap, hintInput, saveBtn, testBtn);
      row.append(info, controls);
      return row;
    });

    list.replaceChildren(...rows);
  }

  function renderProactiveHistory() {
    const list = $('#proactive-history-list');
    if (!historyItems.length) {
      list.replaceChildren(empty(t('暂无主动互动记录')));
      return;
    }
    const rows = historyItems.map((entry) => {
      const row = node('div', 'row');
      const copyCol = node('span', 'row-copy');
      const [label, tone] = DECISION_LABELS[entry.decision] ?? [entry.decision || '—', ''];
      const top = node('div', 'tasks-task-topline');
      top.append(
        node('span', 'row-title', entry.botName || entry.agentId),
        badge(t(entry.archetypeLabelZh || entry.archetype || ''), ''),
        badge(t(label), tone),
        ...(entry.manualTest ? [badge(t('手动测试'), 'accent')] : []),
      );
      copyCol.append(top);
      copyCol.append(node('span', 'row-hint', entry.preview || t('评估后决定保持静默，不打扰用户')));
      const right = node('span', 'row-control auto');
      right.append(node('span', 'row-value', formatTime(entry.atMs)));
      row.append(copyCol, right);
      return row;
    });
    list.replaceChildren(...rows);
  }

  $('#proactive-defaults-form').addEventListener('submit', (e) => {
    e.preventDefault();
    void act($('#proactive-save-defaults'), async () => {
      const current = proactiveData.settings ?? { bots: {} };
      const nextPayload = {
        defaults: {
          enabled: enabledToggle.checked,
          mode: defaultModeSelect.value,
          personaAdapt: adaptToggle.checked,
          quietHours: {
            enabled: quietToggle.checked,
            start: $('#proactive-quiet-start').value.trim() || '22:30',
            end: $('#proactive-quiet-end').value.trim() || '08:00',
          },
          maxDailyPerBot: Number($('#proactive-max-daily').value || 3),
          minIntervalMinutes: Number($('#proactive-min-interval').value || 60),
          checkInIntervalMinutes: Number($('#proactive-checkin-interval').value || 120),
          milestoneReportMinutes: Number($('#proactive-milestone-interval').value || 5),
          backoffAfterUnanswered: Number($('#proactive-backoff').value || 2),
        },
        bots: current.bots ?? {},
      };
      proactiveData = await api('/admin/api/proactive/settings', { method: 'PUT', body: nextPayload });
      toast(t('已保存全局主动互动策略'));
      renderProactiveDefaults();
      renderProactiveBots();
      renderKpis();
    });
  });

  $('#tasks-refresh').addEventListener('click', () => { void load(); });

  // Administrators only; for everyone else the request is refused and the section stays away.
  const runLimitInput = toggle(true, t('限制同时执行的任务数量'));
  $('#run-limit-enabled-slot').append(runLimitInput);
  function renderRunLimit(data) {
    $('#run-limit-section').hidden = !data;
    if (!data) return;
    runLimitInput.checked = data.enabled;
    $('#run-limit-value').value = String(data.limit);
    $('#run-limit-value').disabled = !data.enabled;
    markRunLimitPreset();
    $('#run-limit-now').textContent = data.running === null ? t('暂时读不到执行情况')
      : data.queue.length ? t('正在执行 {0} 个，排队 {1} 个：{2}', data.running, data.queue.length, data.queue.map(item => item.name).join(', '))
        : t('正在执行 {0} 个，没有排队', data.running);
  }
  // Three usual sizes; the number field stays the truth, so any other value simply selects none.
  const runLimitPresets = [4, 8, 12].map(value => {
    const preset = button(String(value), { onClick: () => { $('#run-limit-value').value = String(value); markRunLimitPreset(); } });
    preset.dataset.value = String(value);
    return preset;
  });
  $('#run-limit-presets').append(...runLimitPresets);
  function markRunLimitPreset() {
    for (const preset of runLimitPresets) {
      const on = preset.dataset.value === $('#run-limit-value').value;
      preset.classList.toggle('btn-primary', on); preset.setAttribute('aria-pressed', String(on)); preset.disabled = !runLimitInput.checked;
    }
  }
  $('#run-limit-value').addEventListener('input', markRunLimitPreset);
  runLimitInput.addEventListener('change', () => { $('#run-limit-value').disabled = !runLimitInput.checked; markRunLimitPreset(); });
  $('#run-limit-form').addEventListener('submit', (event) => {
    event.preventDefault();
    act(event.submitter, async () => {
      renderRunLimit(await api('/admin/api/run-limit', { method: 'PUT', body: { enabled: runLimitInput.checked, limit: Number($('#run-limit-value').value) } }));
      toast(t('已保存'));
    });
  });

  async function load() {
    if (loading) return;
    loading = true;
    try {
      const [overviewRes, proactiveRes, historyRes, limitRes] = await Promise.all([
        api('/admin/api/tasks/overview'),
        api('/admin/api/proactive/settings'),
        api('/admin/api/proactive/history?limit=40'),
        api('/admin/api/run-limit').catch(() => null),
      ]);
      renderRunLimit(limitRes);
      $('#tasks-error').hidden = true;
      overviewItems = overviewRes?.items ?? [];
      proactiveData = { settings: proactiveRes?.settings ?? null, bots: proactiveRes?.bots ?? [] };
      historyItems = historyRes?.items ?? [];
      await renderBoard();
      renderProactiveDefaults();
      renderProactiveBots();
      renderProactiveHistory();
    } catch (error) {
      errorText('#tasks-error', error);
    } finally {
      loading = false;
    }
  }

  return { load };
}
