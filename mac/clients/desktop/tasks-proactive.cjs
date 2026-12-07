// Muse-style Bot Task Progress (sidebar badges, header dynamic progress capsule +
// frosted floating popover) and Proactive Interaction settings page, shared by
// Desktop (macOS, Windows, Linux) and Web.
// Pure helpers (formatDuration, archetypeMeta, statusLabel, formatProgressChip) have no DOM dependency.
(function (root, factory) {
  const api = factory();
  if (typeof module === 'object' && module && module.exports) module.exports = api;
  if (root && typeof root === 'object') root.RokBotTasksProactive = api;
})(typeof globalThis !== 'undefined' ? globalThis : this, function () {
  'use strict';

  const CAPSULE_CLASS = 'rokbot-task-capsule';
  const CAPSULE_CAPTION_CLASS = 'rokbot-task-capsule__caption';
  const POPOVER_CLASS = 'rokbot-task-popover';
  const ROW_BADGE_CLASS = 'rokbot-row-progress';
  const NAV_ATTR = 'data-rokbot-proactive-nav';
  const PANE_ATTR = 'data-rokbot-settings-pane';
  const PAGE_ATTR = 'data-rokbot-proactive-page';
  const PAGE_OPEN_CLASS = 'rokbot-proactive-page-open';
  const CAPSULE_ENABLED_KEY = 'rokbot:task-capsule-enabled';
  const SVG_NS = 'http://www.w3.org/2000/svg';

  function isZhLocale(lang) {
    return /^zh\b/i.test(String(lang || ''));
  }

  function t(isZh, zh, en) {
    return isZh ? zh : en;
  }

  function formatDuration(ms, isZh = true) {
    const sec = Math.max(0, Math.round(Number(ms || 0) / 1000));
    if (sec < 60) return isZh ? `${sec}秒` : `${sec}s`;
    const min = Math.floor(sec / 60);
    if (min < 60) return isZh ? `${min}分${sec % 60 ? `${sec % 60}秒` : ''}` : `${min}m ${sec % 60}s`;
    const hr = Math.floor(min / 60);
    return isZh ? `${hr}小时${min % 60}分` : `${hr}h ${min % 60}m`;
  }

  function formatActivityTime(atMs) {
    const ts = Number(atMs || 0);
    if (!Number.isFinite(ts) || ts <= 0) return '';
    try {
      const d = new Date(ts);
      if (Number.isNaN(d.getTime())) return '';
      const pad = (n) => String(n).padStart(2, '0');
      return `${pad(d.getHours())}:${pad(d.getMinutes())}:${pad(d.getSeconds())}`;
    } catch {
      return '';
    }
  }

  const ARCHETYPES = {
    executive: {
      zh: '执行助理', en: 'Executive Assistant',
      toneZh: '务实高效、聚焦交付与拍板', toneEn: 'Action-focused deliverables & clear decisions',
    },
    companion: {
      zh: '温暖伙伴', en: 'Warm Companion',
      toneZh: '自然温暖、带生活记忆与轻快互动', toneEn: 'Warm, memory-grounded natural check-ins',
    },
    coach: {
      zh: '督促教练', en: 'Accountability Coach',
      toneZh: '温和督促、打卡推进与小步建议', toneEn: 'Encouraging habit & goal check-ins',
    },
    researcher: {
      zh: '情报研究', en: 'Research Analyst',
      toneZh: '高信噪比简报与新洞察推送', toneEn: 'High-signal briefs & fresh insights',
    },
    concise: {
      zh: '极简克制', en: 'Minimal & Quiet',
      toneZh: '仅在阻塞或完成时简短同步', toneEn: 'Quiet unless blocked or completed',
    },
  };

  function archetypeMeta(archetype, isZh = true) {
    const entry = ARCHETYPES[archetype] || ARCHETYPES.executive;
    return {
      archetype: ARCHETYPES[archetype] ? archetype : 'executive',
      label: isZh ? entry.zh : entry.en,
      tone: isZh ? entry.toneZh : entry.toneEn,
    };
  }

  function statusLabel(status, isZh = true) {
    const map = {
      queued: isZh ? '排队中' : 'Queued',
      in_progress: isZh ? '进行中' : 'In Progress',
      for_review: isZh ? '待确认' : 'Needs Review',
      done: isZh ? '已完成' : 'Done',
      canceled: isZh ? '已取消' : 'Canceled',
    };
    return map[status] || String(status || '');
  }

  const STALE_IN_PROGRESS_MS = 6 * 60 * 60 * 1000;
  const STALE_OPEN_MS = 24 * 60 * 60 * 1000;

  function taskStampMs(task) {
    return Number(task?.updatedAtMs || task?.createdAtMs || 0);
  }

  function filterCurrentTasks(tasks, { nowMs = Date.now(), isRunning = false, workers = [] } = {}) {
    const list = Array.isArray(tasks) ? tasks : [];
    const hasRunningWorker = Array.isArray(workers) && workers.some((w) => w && w.status === 'running');
    const activeRun = Boolean(isRunning || hasRunningWorker);
    return list.filter((item) => {
      if (!item || item.status === 'done' || item.status === 'canceled') return false;
      const stamp = taskStampMs(item);
      if (stamp > 0 && nowMs > 0) {
        const age = nowMs - stamp;
        if (age > STALE_OPEN_MS) return false;
        if (item.status === 'in_progress' && !activeRun && age > STALE_IN_PROGRESS_MS) return false;
      }
      return true;
    });
  }

  function resolvePhase(snap, summary) {
    const tasks = filterCurrentTasks(snap?.tasks ?? [], {
      isRunning: snap?.isRunning === true,
      workers: snap?.workers ?? [],
    });
    const workers = Array.isArray(snap?.workers) ? snap.workers : [];
    const runningWorkers = workers.filter((w) => w && w.status === 'running');
    const isActivelyExecuting = Boolean(snap?.isRunning === true || runningWorkers.length > 0);
    if (summary?.phase) {
      if (summary.phase === 'working' && snap && !isActivelyExecuting) {
        if (tasks.some((item) => item && item.status === 'for_review')) return 'blocked';
        return tasks.length > 0 ? 'waiting' : 'idle';
      }
      return summary.phase;
    }
    if (tasks.some((item) => item && item.status === 'for_review')) return 'blocked';
    if (isActivelyExecuting) return 'working';
    if (tasks.some((item) => item && item.status !== 'done' && item.status !== 'canceled')) return 'waiting';
    return 'idle';
  }

  function stripLegacyRatioPrefix(text) {
    return String(text || '').replace(/^\d+\s*\/\s*\d+\s*·\s*/, '').trim();
  }

  function hasActiveWork(snap, summary) {
    const workers = Array.isArray(snap?.workers) ? snap.workers : [];
    const currentTasks = filterCurrentTasks(snap?.tasks ?? [], {
      isRunning: snap?.isRunning === true,
      workers,
    });
    const runningWorkers = workers.some((w) => w && w.status === 'running');
    const staleFiltered = Boolean(snap && Array.isArray(snap.tasks) && snap.tasks.length > currentTasks.length);
    const activeSummary = Boolean(!staleFiltered && summary && summary.phase && summary.phase !== 'idle' && summary.phase !== 'done');
    return currentTasks.length > 0 || runningWorkers || activeSummary || snap?.isRunning === true;
  }

  function effectiveSnapshotState(snap, overviewSummary, nowMs = Date.now()) {
    if (!snap) {
      const cleanSummary = overviewSummary && typeof overviewSummary === 'object'
        ? { ...overviewSummary, summary: stripLegacyRatioPrefix(overviewSummary.summary) }
        : null;
      return {
        currentTasks: [],
        workers: [],
        activity: [],
        summary: cleanSummary,
        done: 0,
        total: Number(cleanSummary?.open ?? cleanSummary?.total ?? 0),
        pct: 0,
        phase: resolvePhase(null, cleanSummary),
      };
    }
    const rawTasks = Array.isArray(snap.tasks) ? snap.tasks : [];
    const workers = Array.isArray(snap.workers) ? snap.workers : [];
    const activity = Array.isArray(snap.activity)
      ? snap.activity.filter((a) => a && String(a.label || '').trim())
      : [];
    const runningWorkers = workers.filter((w) => w && w.status === 'running');
    const isActivelyExecuting = Boolean(snap.isRunning === true || runningWorkers.length > 0);
    const currentTasks = filterCurrentTasks(rawTasks, {
      nowMs,
      isRunning: snap.isRunning === true,
      workers,
    });
    const staleFiltered = rawTasks.length > currentTasks.length;

    let summary;
    if (snap.activeProgress === null) {
      summary = null;
    } else if (staleFiltered) {
      const newest = sortTasks(currentTasks, 'newest');
      const curTask = newest.find((item) => item.status === 'in_progress')
        || newest.find((item) => item.status === 'for_review')
        || newest[0]
        || null;
      let phase = 'idle';
      if (newest.some((item) => item.status === 'for_review') || runningWorkers.some((w) => w.stalled)) phase = 'blocked';
      else if (isActivelyExecuting) phase = 'working';
      else if (currentTasks.length > 0) phase = 'waiting';
      const latestActivityLabel = activity.length > 0 ? String(activity[activity.length - 1].label || '').trim() : '';
      const headlineSummary = curTask
        ? String(curTask.title || curTask.key || '').trim()
        : (runningWorkers[0]?.lastActivity
          || runningWorkers[0]?.title
          || latestActivityLabel
          || (snap.isRunning === true ? stripLegacyRatioPrefix(snap.activeProgress?.summary) : ''));
      summary = (currentTasks.length > 0 || runningWorkers.length > 0 || snap.isRunning === true)
        ? { summary: headlineSummary, phase, done: 0, total: currentTasks.length, open: currentTasks.length, runningWorkers: runningWorkers.length }
        : null;
    } else {
      const baseSummary = snap.activeProgress !== undefined ? snap.activeProgress : (overviewSummary ?? null);
      summary = baseSummary && typeof baseSummary === 'object'
        ? { ...baseSummary, summary: stripLegacyRatioPrefix(baseSummary.summary), done: 0, total: currentTasks.length }
        : null;
    }

    const done = 0;
    const total = currentTasks.length;
    const pct = 0;
    const phase = resolvePhase({ ...snap, tasks: currentTasks }, summary);
    return { currentTasks, workers, activity, summary, done, total, pct, phase };
  }

  function sortTasks(tasks, order = 'newest') {
    const list = Array.isArray(tasks) ? tasks.map((item, idx) => ({ item, idx })) : [];
    if (order === 'oldest') {
      return list.sort((a, b) => a.idx - b.idx).map((entry) => entry.item);
    }
    const isFinished = (item) => item?.status === 'done' || item?.status === 'canceled';
    const stampOf = (item) => Number(item?.updatedAtMs || item?.createdAtMs || 0);
    return list
      .sort((a, b) => {
        const aDone = isFinished(a.item) ? 1 : 0;
        const bDone = isFinished(b.item) ? 1 : 0;
        if (aDone !== bDone) return aDone - bDone;
        const diff = stampOf(b.item) - stampOf(a.item);
        if (diff !== 0) return diff;
        return b.idx - a.idx;
      })
      .map((entry) => entry.item);
  }

  function formatProgressChip(activeProgress, isZh = true) {
    if (!activeProgress || typeof activeProgress !== 'object') return null;
    if (activeProgress.phase === 'idle') return null;
    const ratio = activeProgress.total > 0 ? `${activeProgress.done ?? 0}/${activeProgress.total}` : '';
    const text = String(activeProgress.summary || '').trim()
      || (activeProgress.phase === 'blocked'
        ? t(isZh, '等待确认', 'Needs input')
        : activeProgress.phase === 'working'
          ? t(isZh, '进行中', 'Working')
          : ratio);
    if (!text) return null;
    return {
      text: ratio && !text.includes(ratio) ? `${ratio} · ${text}` : text,
      phase: activeProgress.phase || 'idle',
      ratio,
    };
  }

  function isOwnNode(node) {
    if (!node || typeof node.closest !== 'function') return false;
    return Boolean(node.closest(
      `.${CAPSULE_CLASS}, .${POPOVER_CLASS}, .${ROW_BADGE_CLASS}, .rokbot-proactive-select-menu, [${NAV_ATTR}], [${PANE_ATTR}="proactive-interaction"], [${PAGE_ATTR}], [data-rokbot-suggestions-page], [data-rokbot-suggestions-nav], [data-rokbot-about-page], [data-rokbot-about-nav], [data-rokbot-about-settings], .rokbot-settings-nav-host`,
    ));
  }

  function createSvgEl(doc, tag, attrs = {}) {
    const el = doc.createElementNS(SVG_NS, tag);
    for (const [k, v] of Object.entries(attrs)) {
      if (v !== undefined && v !== null) el.setAttribute(k, String(v));
    }
    return el;
  }

  function createToolbarIconSvg(doc, kind) {
    const svg = createSvgEl(doc, 'svg', {
      width: 14,
      height: 14,
      viewBox: '0 0 16 16',
      fill: 'none',
      stroke: 'currentColor',
      'stroke-width': 1.8,
      'stroke-linecap': 'round',
      'stroke-linejoin': 'round',
      'aria-hidden': 'true',
    });
    if (kind === 'ping') {
      svg.append(
        createSvgEl(doc, 'path', { d: 'M8 2.2v1.2M4.3 6.8a3.7 3.7 0 0 1 7.4 0c0 2.5.9 3.6 1.5 4.2H2.8c.6-.6 1.5-1.7 1.5-4.2Z' }),
        createSvgEl(doc, 'path', { d: 'M6.6 12.6a1.5 1.5 0 0 0 2.8 0' }),
      );
      return svg;
    }
    if (kind === 'resume') {
      svg.append(createSvgEl(doc, 'path', {
        d: 'M5.2 3.6L12.2 8l-7 4.4V3.6Z',
        fill: 'currentColor',
        stroke: 'none',
      }));
      return svg;
    }
    if (kind === 'computer') {
      svg.append(
        createSvgEl(doc, 'rect', { x: 2.2, y: 3, width: 11.6, height: 7.8, rx: 1.5 }),
        createSvgEl(doc, 'path', { d: 'M5.6 13.2h4.8M8 10.8v2.4' }),
      );
      return svg;
    }
    if (kind === 'refresh') {
      svg.append(
        createSvgEl(doc, 'path', { d: 'M13.2 7.6A5.2 5.2 0 1 1 11.7 4.3' }),
        createSvgEl(doc, 'path', { d: 'M12.5 2.4v2.4h-2.4' }),
      );
      return svg;
    }
    if (kind === 'plus') {
      svg.append(createSvgEl(doc, 'path', { d: 'M8 3.2v9.6M3.2 8h9.6' }));
      return svg;
    }
    if (kind === 'sort-desc') {
      svg.append(
        createSvgEl(doc, 'path', { d: 'M5.2 3.2v9.6M3 10.6l2.2 2.2 2.2-2.2' }),
        createSvgEl(doc, 'path', { d: 'M9 4.5h4.2M9 8h3M9 11.5h1.8' }),
      );
      return svg;
    }
    if (kind === 'sort-asc') {
      svg.append(
        createSvgEl(doc, 'path', { d: 'M5.2 12.8V3.2M3 5.4l2.2-2.2 2.2 2.2' }),
        createSvgEl(doc, 'path', { d: 'M9 4.5h1.8M9 8h3M9 11.5h4.2' }),
      );
      return svg;
    }
    if (kind === 'hide') {
      svg.append(
        createSvgEl(doc, 'path', { d: 'M2.2 8s2.2-3.8 5.8-3.8c1.1 0 2.1.3 3 .8M13.8 8s-2.2 3.8-5.8 3.8c-1.1 0-2.1-.3-3-.8' }),
        createSvgEl(doc, 'path', { d: 'M2.4 2.4l11.2 11.2' }),
      );
      return svg;
    }
    if (kind === 'clear') {
      svg.append(
        createSvgEl(doc, 'path', { d: 'M3.2 4.6h9.6M6 4.6V3.2h4v1.4' }),
        createSvgEl(doc, 'path', { d: 'M4.5 4.6l.6 8.2h5.8l.6-8.2' }),
      );
      return svg;
    }
    // stop
    svg.append(createSvgEl(doc, 'rect', {
      x: 4.5,
      y: 4.5,
      width: 7,
      height: 7,
      rx: 1.4,
      fill: 'currentColor',
      stroke: 'none',
    }));
    return svg;
  }

  function createTaskStatusIconSvg(doc, status) {
    const svg = createSvgEl(doc, 'svg', {
      class: 'rokbot-status-icon',
      width: 18,
      height: 18,
      viewBox: '0 0 20 20',
      fill: 'none',
      'aria-hidden': 'true',
      'data-status': status,
    });
    if (status === 'done') {
      svg.append(
        createSvgEl(doc, 'circle', { class: 'rokbot-status-icon__done-bg', cx: 10, cy: 10, r: 8.5 }),
        createSvgEl(doc, 'path', {
          class: 'rokbot-status-icon__done-mark',
          d: 'M6.6 10.3l2.3 2.3 4.6-4.8',
          'stroke-width': 1.9,
          'stroke-linecap': 'round',
          'stroke-linejoin': 'round',
        }),
      );
      return svg;
    }
    if (status === 'for_review') {
      svg.append(
        createSvgEl(doc, 'circle', {
          class: 'rokbot-status-icon__review-bg',
          cx: 10,
          cy: 10,
          r: 8,
          'stroke-width': 1.5,
        }),
        createSvgEl(doc, 'path', {
          class: 'rokbot-status-icon__review-mark',
          d: 'M10 6.2v4.6',
          'stroke-width': 1.9,
          'stroke-linecap': 'round',
        }),
        createSvgEl(doc, 'circle', {
          class: 'rokbot-status-icon__review-dot',
          cx: 10,
          cy: 13.7,
          r: 1.05,
        }),
      );
      return svg;
    }
    if (status === 'in_progress') {
      const r = 7.4;
      const c = (2 * Math.PI * r).toFixed(2);
      svg.append(
        createSvgEl(doc, 'circle', {
          class: 'rokbot-status-icon__track',
          cx: 10,
          cy: 10,
          r,
          'stroke-width': 1.8,
        }),
        createSvgEl(doc, 'circle', {
          class: 'rokbot-status-icon__spin',
          cx: 10,
          cy: 10,
          r,
          'stroke-width': 1.9,
          'stroke-linecap': 'round',
          'stroke-dasharray': `${(Number(c) * 0.34).toFixed(2)} ${(Number(c) * 0.66).toFixed(2)}`,
        }),
      );
      return svg;
    }
    if (status === 'canceled') {
      svg.append(
        createSvgEl(doc, 'circle', {
          class: 'rokbot-status-icon__muted-ring',
          cx: 10,
          cy: 10,
          r: 7.5,
          'stroke-width': 1.4,
        }),
        createSvgEl(doc, 'path', {
          class: 'rokbot-status-icon__muted-x',
          d: 'M7.4 7.4l5.2 5.2M12.6 7.4l-5.2 5.2',
          'stroke-width': 1.5,
          'stroke-linecap': 'round',
        }),
      );
      return svg;
    }
    // queued / default
    svg.append(
      createSvgEl(doc, 'circle', {
        class: 'rokbot-status-icon__queued-ring',
        cx: 10,
        cy: 10,
        r: 7.4,
        'stroke-width': 1.5,
        'stroke-dasharray': '2.4 2.4',
      }),
    );
    return svg;
  }

  function createProgressRingSvg(doc, pct, phase, activeSweep, size = 18) {
    const svg = doc.createElementNS(SVG_NS, 'svg');
    svg.setAttribute('class', 'rokbot-task-ring');
    svg.setAttribute('width', String(size));
    svg.setAttribute('height', String(size));
    svg.setAttribute('viewBox', '0 0 24 24');
    svg.setAttribute('aria-hidden', 'true');

    const r = 8.5;
    const c = 2 * Math.PI * r;

    const track = doc.createElementNS(SVG_NS, 'circle');
    track.setAttribute('class', 'rokbot-task-ring__track');
    track.setAttribute('cx', '12');
    track.setAttribute('cy', '12');
    track.setAttribute('r', String(r));
    track.setAttribute('fill', 'none');
    track.setAttribute('stroke-width', '2.5');
    svg.append(track);

    const arc = doc.createElementNS(SVG_NS, 'circle');
    arc.setAttribute('class', 'rokbot-task-ring__arc');
    arc.setAttribute('cx', '12');
    arc.setAttribute('cy', '12');
    arc.setAttribute('r', String(r));
    arc.setAttribute('fill', 'none');
    arc.setAttribute('stroke-width', '2.5');
    arc.setAttribute('stroke-linecap', 'round');
    const clampedPct = Math.max(phase === 'working' && pct === 0 ? 22 : 0, Math.min(100, pct));
    const dashOffset = c * (1 - clampedPct / 100);
    arc.setAttribute('stroke-dasharray', c.toFixed(2));
    arc.setAttribute('stroke-dashoffset', dashOffset.toFixed(2));
    arc.setAttribute('transform', 'rotate(-90 12 12)');
    svg.append(arc);

    if (activeSweep) {
      const orbit = doc.createElementNS(SVG_NS, 'circle');
      orbit.setAttribute('class', 'rokbot-task-ring__orbit');
      orbit.setAttribute('cx', '12');
      orbit.setAttribute('cy', '12');
      orbit.setAttribute('r', String(r));
      orbit.setAttribute('fill', 'none');
      orbit.setAttribute('stroke-width', '2.5');
      orbit.setAttribute('stroke-linecap', 'round');
      orbit.setAttribute('stroke-dasharray', `${(c * 0.28).toFixed(2)} ${(c * 0.72).toFixed(2)}`);
      svg.append(orbit);
    }

    if (phase === 'done') {
      const check = doc.createElementNS(SVG_NS, 'path');
      check.setAttribute('class', 'rokbot-task-ring__check');
      check.setAttribute('d', 'M8.5 12.2l2.3 2.3 4.7-4.8');
      check.setAttribute('fill', 'none');
      check.setAttribute('stroke-width', '2');
      check.setAttribute('stroke-linecap', 'round');
      check.setAttribute('stroke-linejoin', 'round');
      svg.append(check);
    }
    return svg;
  }

  function installTasksProactive({
    document: doc = globalThis.document,
    window: win = globalThis.window,
    locale = '',
    getViewingAgentId = () => '',
    listOverview,
    getSnapshot,
    mutateTask,
    nudgeTask,
    getProactiveSettings,
    saveProactiveSettings,
    getProactiveHistory,
    triggerProactive,
    onTaskProgress,
    openComputer,
  } = {}) {
    if (!doc) return { openDrawer() {}, closeDrawer() {}, refresh() {}, setLocale() {}, destroy() {} };

    let currentLocale = locale || doc.documentElement?.lang || 'zh';
    const isZh = () => isZhLocale(doc.documentElement?.lang || currentLocale);

    let overviewMap = new Map();
    const snapshotMap = new Map();
    let popoverOpen = false;
    let forcedOpenAgentId = '';
    let proactiveSettingsState = null;
    let proactiveHistoryState = [];
    let settingsOpen = false;
    let activeProactiveMenu = null;
    let settingsNavBtn = null;
    let settingsPage = null;
    let settingsPane = null;
    let swappedNav = null;
    let look = {};
    let capsuleEl = null;
    let popoverEl = null;
    let addRowOpen = false;
    let sortOrder = (() => {
      try {
        const stored = win?.localStorage?.getItem?.('rokbot:task-sort-order');
        return stored === 'oldest' || stored === 'newest' ? stored : 'newest';
      } catch {
        return 'newest';
      }
    })();
    function readCapsuleEnabled() {
      try {
        const stored = win?.localStorage?.getItem?.(CAPSULE_ENABLED_KEY);
        return stored !== 'false';
      } catch {
        return true;
      }
    }
    let capsuleEnabled = readCapsuleEnabled();
    let lastCapsuleRenderKey = '';
    let lastPopoverRenderKey = '';
    let isUserScrolling = false;
    let scrollIdleTimer = null;
    let pendingPopoverRender = null;
    let savedBodyScrollTop = 0;
    let observer = null;
    let pollTimer = null;
    let closeTimer = null;
    let syncing = false;
    let destroyed = false;

    function persistSortOrder(next) {
      try { win?.localStorage?.setItem?.('rokbot:task-sort-order', next); } catch {}
    }

    function setCapsuleEnabled(next) {
      capsuleEnabled = Boolean(next);
      try { win?.localStorage?.setItem?.(CAPSULE_ENABLED_KEY, capsuleEnabled ? 'true' : 'false'); } catch {}
      lastCapsuleRenderKey = '';
      lastPopoverRenderKey = '';
      if (!capsuleEnabled) hidePopover({ syncCapsule: false });
      renderCapsuleAndPopover();
      if (settingsOpen) renderProactiveSettingsPane();
    }

    function capsuleRenderKey(agentId, phase, captionPhase, pct, headlineText, stateText, activeSweep, open) {
      return JSON.stringify([agentId, phase, captionPhase, pct, headlineText, stateText, Boolean(activeSweep), Boolean(open)]);
    }

    function popoverRenderKey(agentId, phase, pct, titleText, tasks, workers, activity, isRunning, addOpen, order, zh) {
      return JSON.stringify([
        agentId,
        phase,
        pct,
        titleText,
        Boolean(isRunning),
        Boolean(addOpen),
        order,
        Boolean(zh),
        tasks.map((task) => [task.key, task.title, task.status, task.notes || '', task.updatedAtMs || 0]),
        workers.map((w) => [w.workId, w.kind, w.title, w.status, w.lastActivity || '', w.elapsedMs || 0, w.toolCallCount || 0, Boolean(w.stalled)]),
        activity.map((a) => [a.id || '', a.label || '', a.detail || '', a.atMs || 0, a.status || '']),
      ]);
    }

    function isInputActiveInPopover() {
      const active = doc.activeElement;
      return Boolean(active && popoverEl?.contains?.(active) && active.classList?.contains?.('rokbot-task-drawer__input'));
    }

    function flushPendingPopoverRender() {
      if (!pendingPopoverRender || !popoverOpen || destroyed) return;
      if (isUserScrolling || isInputActiveInPopover()) return;
      const next = pendingPopoverRender;
      pendingPopoverRender = null;
      renderPopoverContent(next.agentId, next.snap, next.summary, { scrollMode: 'preserve' });
    }

    function markUserScrolling() {
      isUserScrolling = true;
      if (scrollIdleTimer) clearTimeout(scrollIdleTimer);
      scrollIdleTimer = setTimeout(() => {
        scrollIdleTimer = null;
        isUserScrolling = false;
        flushPendingPopoverRender();
      }, 800);
      scrollIdleTimer.unref?.();
    }

    function activeAgentId() {
      const id = typeof getViewingAgentId === 'function' ? String(getViewingAgentId() || '').trim() : '';
      return id || forcedOpenAgentId || '';
    }

    function findCapsuleMountPoint() {
      const row = doc.querySelector('.sand-chat-header__identity-row');
      if (row) {
        const identity = row.querySelector('.sand-chat-header__identity');
        return { parent: row, after: identity };
      }
      const header = doc.querySelector('.sand-chat-header');
      if (header) {
        const identity = header.querySelector('.sand-chat-header__identity');
        return { parent: header, after: identity };
      }
      const main = doc.querySelector('.sand-chat-main, [data-testid="chat-pane"], main');
      if (main) return { parent: main, after: null };
      return null;
    }

    function ensureCapsule() {
      const mount = findCapsuleMountPoint();
      if (!mount) {
        if (capsuleEl?.isConnected) capsuleEl.remove();
        return null;
      }
      if (!capsuleEl) {
        capsuleEl = doc.createElement('button');
        capsuleEl.type = 'button';
        capsuleEl.className = CAPSULE_CLASS;
      }
      if (mount.after && mount.after.parentElement === mount.parent) {
        if (capsuleEl.previousElementSibling !== mount.after || capsuleEl.parentElement !== mount.parent) {
          mount.after.after(capsuleEl);
        }
      } else if (capsuleEl.parentElement !== mount.parent) {
        mount.parent.prepend(capsuleEl);
      }
      return capsuleEl;
    }

    function positionPopover() {
      if (!popoverEl) return;
      const vw = win?.innerWidth || 1280;
      const vh = win?.innerHeight || 800;
      const anchorEl = (capsuleEl?.isConnected && !capsuleEl.hidden)
        ? capsuleEl
        : (doc.querySelector?.('.sand-chat-header__identity') || null);
      const rect = anchorEl?.getBoundingClientRect?.() ?? null;
      const targetW = vw <= 640
        ? Math.min(340, Math.max(260, vw - 24))
        : Math.min(308, vw - 32);
      popoverEl.style.width = `${targetW}px`;

      if (rect && (rect.width > 0 || rect.height > 0 || rect.bottom > 0)) {
        const capCenter = rect.left + rect.width / 2;
        let left = Math.round(capCenter - targetW / 2);
        left = Math.max(14, Math.min(vw - targetW - 14, left));
        const top = Math.min(vh - 160, Math.max(54, Math.round(rect.bottom + 8)));
        const originX = Math.max(24, Math.min(targetW - 24, Math.round(capCenter - left)));
        popoverEl.style.left = `${left}px`;
        popoverEl.style.top = `${top}px`;
        popoverEl.style.transformOrigin = `${originX}px top`;
      } else {
        const left = Math.max(14, Math.round((vw - targetW) / 2));
        popoverEl.style.left = `${left}px`;
        popoverEl.style.top = '56px';
        popoverEl.style.transformOrigin = `${Math.round(targetW / 2)}px top`;
      }
    }

    function hidePopover({ syncCapsule = true } = {}) {
      const hadForced = Boolean(forcedOpenAgentId);
      forcedOpenAgentId = '';
      pendingPopoverRender = null;
      lastPopoverRenderKey = '';
      isUserScrolling = false;
      if (scrollIdleTimer) {
        clearTimeout(scrollIdleTimer);
        scrollIdleTimer = null;
      }
      if (!popoverOpen && (!popoverEl || popoverEl.hidden)) {
        if (hadForced && syncCapsule) renderCapsuleAndPopover();
        return;
      }
      popoverOpen = false;
      capsuleEl?.setAttribute('aria-expanded', 'false');
      capsuleEl?.classList.remove('is-open');
      if (popoverEl) popoverEl.dataset.open = 'false';
      if (closeTimer) clearTimeout(closeTimer);
      closeTimer = setTimeout(() => {
        if (!popoverOpen && popoverEl) {
          popoverEl.hidden = true;
        }
      }, 220);
      closeTimer.unref?.();
      if (hadForced && syncCapsule) renderCapsuleAndPopover();
    }

    function ensurePopoverPortal() {
      if (!doc.body) return null;
      if (!popoverEl) {
        popoverEl = doc.createElement('div');
        popoverEl.className = POPOVER_CLASS;
        popoverEl.setAttribute('role', 'dialog');
        popoverEl.hidden = true;
        popoverEl.dataset.open = 'false';
      }
      if (!popoverEl.isConnected) doc.body.append(popoverEl);
      return popoverEl;
    }

    function renderPopoverContent(agentId, snap, summary, { force = false, scrollMode = 'preserve' } = {}) {
      const pop = ensurePopoverPortal();
      if (!pop) return;
      const zh = isZh();
      const eff = effectiveSnapshotState(snap, summary);
      const rawTasks = eff.currentTasks;
      const sortedTasks = sortTasks(rawTasks, sortOrder);
      const workers = eff.workers;
      const activity = eff.activity;
      const orderedActivity = sortOrder === 'oldest' ? activity.slice(-12) : activity.slice(-12).reverse();
      const effSummary = eff.summary;
      const done = eff.done;
      const total = eff.total;
      const pct = eff.pct;
      const phase = eff.phase;
      const isRunning = snap?.isRunning === true;
      const activeSweep = phase === 'working' || isRunning || workers.some((w) => w.status === 'running');
      const titleText = effSummary?.summary
        || (rawTasks.length ? t(zh, '当前任务清单', 'Current Tasks')
          : (workers.length || orderedActivity.length || isRunning ? t(zh, '正在处理当前请求…', 'Processing request…')
            : t(zh, '任务与后台进度', 'Task Progress')));

      const nextKey = popoverRenderKey(agentId, phase, pct, titleText, sortedTasks, workers, orderedActivity, isRunning, addRowOpen, sortOrder, zh);
      if (!force && popoverEl && !popoverEl.hidden && popoverEl.dataset.open === 'true' && nextKey === lastPopoverRenderKey) {
        return;
      }
      if (!force && (isUserScrolling || isInputActiveInPopover())) {
        pendingPopoverRender = { agentId, snap, summary };
        return;
      }

      const prevBody = pop.querySelector?.('.rokbot-task-popover__body') || null;
      const prevScroll = prevBody ? Number(prevBody.scrollTop || 0) : savedBodyScrollTop;

      pop.dataset.phase = phase;
      pop.replaceChildren();

      // Compact 1-line header
      const head = doc.createElement('div');
      head.className = 'rokbot-task-popover__head';
      head.append(createProgressRingSvg(doc, pct, phase, activeSweep, 18));

      const headTitle = doc.createElement('div');
      headTitle.className = 'rokbot-task-popover__title';
      headTitle.textContent = titleText;

      const closeBtn = doc.createElement('button');
      closeBtn.type = 'button';
      closeBtn.className = 'rokbot-task-popover__close';
      closeBtn.setAttribute('aria-label', t(zh, '收起', 'Close'));
      closeBtn.textContent = '×';
      closeBtn.addEventListener('click', () => hidePopover());
      head.append(headTitle, closeBtn);
      pop.append(head);

      // Thin progress track
      const track = doc.createElement('div');
      track.className = 'rokbot-task-popover__track';
      const fill = doc.createElement('div');
      fill.className = 'rokbot-task-popover__fill';
      fill.style.width = `${activeSweep ? 38 : 0}%`;
      track.append(fill);
      pop.append(track);

      // Compact scrollable body
      const body = doc.createElement('div');
      body.className = 'rokbot-task-popover__body';
      body.addEventListener('scroll', () => {
        savedBodyScrollTop = Number(body.scrollTop || 0);
        markUserScrolling();
      }, { passive: true });
      body.addEventListener('wheel', markUserScrolling, { passive: true });
      body.addEventListener('touchmove', markUserScrolling, { passive: true });

      const hasAddForm = typeof mutateTask === 'function' && addRowOpen;
      if (sortedTasks.length > 0 || hasAddForm) {
        const tasksSec = doc.createElement('div');
        tasksSec.className = 'rokbot-task-drawer__section';
        for (const task of sortedTasks) {
          const item = doc.createElement('div');
          item.className = 'rokbot-task-drawer__item';
          item.dataset.status = task.status;

          const check = doc.createElement('button');
          check.type = 'button';
          check.className = 'rokbot-task-drawer__check';
          check.setAttribute('aria-label', statusLabel(task.status, zh));
          check.title = statusLabel(task.status, zh);
          check.replaceChildren(createTaskStatusIconSvg(doc, task.status));
          check.addEventListener('click', () => {
            if (typeof mutateTask !== 'function') return;
            const nextStatus = task.status === 'done' ? 'in_progress' : 'done';
            void mutateTask(agentId, { op: 'update', key: task.key, status: nextStatus }).then((res) => {
              if (res?.snapshot) snapshotMap.set(agentId, res.snapshot);
              lastPopoverRenderKey = '';
              renderCapsuleAndPopover();
            }).catch(() => {});
          });

          const copy = doc.createElement('div');
          copy.className = 'rokbot-task-drawer__copy';
          const titleLine = doc.createElement('div');
          titleLine.className = 'rokbot-task-drawer__title';
          titleLine.textContent = task.title || task.key;
          copy.append(titleLine);
          if (task.notes) {
            const notesLine = doc.createElement('div');
            notesLine.className = 'rokbot-task-drawer__note';
            notesLine.textContent = task.notes;
            copy.append(notesLine);
          }

          item.append(check, copy);
          tasksSec.append(item);
        }

        if (hasAddForm) {
          const addForm = doc.createElement('form');
          addForm.className = 'rokbot-task-drawer__add';
          const input = doc.createElement('input');
          input.type = 'text';
          input.className = 'rokbot-task-drawer__input';
          input.placeholder = t(zh, '+ 添加待办步骤…', '+ Add step…');
          input.addEventListener('blur', () => {
            setTimeout(() => flushPendingPopoverRender(), 0);
          });
          const addSubmit = doc.createElement('button');
          addSubmit.type = 'submit';
          addSubmit.className = 'rokbot-task-btn';
          addSubmit.textContent = t(zh, '添加', 'Add');
          addForm.append(input, addSubmit);
          addForm.addEventListener('submit', (ev) => {
            ev.preventDefault();
            const title = input.value.trim();
            if (!title) return;
            void mutateTask(agentId, { op: 'create', title, status: 'queued' }).then((res) => {
              input.value = '';
              addRowOpen = false;
              lastPopoverRenderKey = '';
              pendingPopoverRender = null;
              if (res?.snapshot) snapshotMap.set(agentId, res.snapshot);
              renderCapsuleAndPopover();
            }).catch(() => {});
          });
          tasksSec.append(addForm);
        }
        body.append(tasksSec);
      }

      // Compact Live Background Workers
      if (workers.length > 0) {
        const workersSec = doc.createElement('div');
        workersSec.className = 'rokbot-task-drawer__section';
        for (const w of workers) {
          const wRow = doc.createElement('div');
          wRow.className = 'rokbot-task-drawer__worker';
          const pulseDot = doc.createElement('span');
          pulseDot.className = 'rokbot-worker-pulse';
          const wCopy = doc.createElement('div');
          wCopy.className = 'rokbot-task-drawer__copy';
          const wName = doc.createElement('div');
          wName.className = 'rokbot-task-drawer__title';
          wName.textContent = `[${w.kind}] ${w.title || w.workId}`;
          const wMeta = doc.createElement('div');
          wMeta.className = 'rokbot-task-drawer__note';
          wMeta.textContent = [
            w.lastActivity ? String(w.lastActivity).trim() : '',
            formatDuration(w.elapsedMs, zh),
            t(zh, `${w.toolCallCount ?? 0} 次调用`, `${w.toolCallCount ?? 0} calls`),
            w.stalled ? t(zh, '停滞', 'Stalled') : '',
          ].filter(Boolean).join(' · ');
          wCopy.append(wName, wMeta);
          wRow.append(pulseDot, wCopy);
          if (w.status === 'running' && typeof nudgeTask === 'function') {
            const abortBtn = doc.createElement('button');
            abortBtn.type = 'button';
            abortBtn.className = 'rokbot-task-icon-btn rokbot-task-icon-btn--danger';
            abortBtn.title = t(zh, '中止任务', 'Abort');
            abortBtn.setAttribute('aria-label', t(zh, '中止任务', 'Abort'));
            abortBtn.append(createToolbarIconSvg(doc, 'stop'));
            abortBtn.addEventListener('click', () => {
              void nudgeTask(agentId, { kind: 'cancel_worker', workId: w.workId }).then((res) => {
                if (res?.snapshot) snapshotMap.set(agentId, res.snapshot);
                lastPopoverRenderKey = '';
                renderCapsuleAndPopover();
              }).catch(() => {});
            });
            wRow.append(abortBtn);
          }
          workersSec.append(wRow);
        }
        body.append(workersSec);
      }

      // Live execution activity or active turn status when no tracked tasks exist
      if (orderedActivity.length > 0) {
        const actSec = doc.createElement('div');
        actSec.className = 'rokbot-task-drawer__section';
        if (sortedTasks.length > 0 || workers.length > 0) {
          const subhead = doc.createElement('div');
          subhead.className = 'rokbot-task-drawer__subhead';
          subhead.textContent = t(zh, '实时执行动态', 'Live activity');
          actSec.append(subhead);
        }
        for (let idx = 0; idx < orderedActivity.length; idx += 1) {
          const entry = orderedActivity[idx];
          const actRow = doc.createElement('div');
          actRow.className = 'rokbot-task-drawer__activity';
          const isLatest = sortOrder === 'oldest' ? idx === orderedActivity.length - 1 : idx === 0;
          const dot = doc.createElement('span');
          dot.className = (isRunning && isLatest) ? 'rokbot-worker-pulse' : 'rokbot-task-drawer__activity-dot';
          const actCopy = doc.createElement('div');
          actCopy.className = 'rokbot-task-drawer__copy';
          const actTitle = doc.createElement('div');
          actTitle.className = 'rokbot-task-drawer__title';
          actTitle.textContent = String(entry.label || '').trim();
          actCopy.append(actTitle);
          if (entry.detail) {
            const actNote = doc.createElement('div');
            actNote.className = 'rokbot-task-drawer__note';
            actNote.textContent = String(entry.detail).trim();
            actCopy.append(actNote);
          }
          actRow.append(dot, actCopy);
          const timeText = formatActivityTime(entry.atMs);
          if (timeText) {
            const timeEl = doc.createElement('span');
            timeEl.className = 'rokbot-task-drawer__activity-time';
            timeEl.textContent = timeText;
            actRow.append(timeEl);
          }
          actSec.append(actRow);
        }
        body.append(actSec);
      } else if (isRunning && sortedTasks.length === 0 && workers.length === 0) {
        const turnSec = doc.createElement('div');
        turnSec.className = 'rokbot-task-drawer__section';
        const turnRow = doc.createElement('div');
        turnRow.className = 'rokbot-task-drawer__worker';
        const pulseDot = doc.createElement('span');
        pulseDot.className = 'rokbot-worker-pulse';
        const turnCopy = doc.createElement('div');
        turnCopy.className = 'rokbot-task-drawer__copy';
        const turnTitle = doc.createElement('div');
        turnTitle.className = 'rokbot-task-drawer__title';
        turnTitle.textContent = effSummary?.summary || t(zh, '正在处理当前请求…', 'Processing current request…');
        const turnNote = doc.createElement('div');
        turnNote.className = 'rokbot-task-drawer__note';
        turnNote.textContent = t(zh, '正在执行中，实时步骤将在此更新', 'Running turn — live steps appear here');
        turnCopy.append(turnTitle, turnNote);
        turnRow.append(pulseDot, turnCopy);
        turnSec.append(turnRow);
        body.append(turnSec);
      } else if (sortedTasks.length === 0 && workers.length === 0) {
        const emptySec = doc.createElement('div');
        emptySec.className = 'rokbot-task-drawer__section';
        const emptyEl = doc.createElement('div');
        emptyEl.className = 'rokbot-task-drawer__empty';
        emptyEl.textContent = !snap
          ? t(zh, '正在加载任务详情…', 'Loading task details…')
          : t(zh, '当前暂无进行中的任务', 'No active tasks');
        emptySec.append(emptyEl);
        body.append(emptySec);
      }

      pop.append(body);

      // Simplified icon-only footer toolbar
      const addIconBtn = (kind, label, cls, onClick) => {
        const b = doc.createElement('button');
        b.type = 'button';
        b.className = `rokbot-task-icon-btn ${cls || ''}`.trim();
        b.title = label;
        b.setAttribute('aria-label', label);
        b.append(createToolbarIconSvg(doc, kind));
        b.addEventListener('click', onClick);
        return b;
      };
      const footer = doc.createElement('div');
      footer.className = 'rokbot-task-popover__footer';
      if (typeof nudgeTask === 'function') {
        footer.append(
          addIconBtn('ping', t(zh, '催看进度', 'Ask update'), 'rokbot-task-icon-btn--primary', () => {
            void nudgeTask(agentId, { kind: 'status' }).then((res) => {
              if (res?.snapshot) snapshotMap.set(agentId, res.snapshot);
              lastPopoverRenderKey = '';
              renderCapsuleAndPopover();
            }).catch(() => {});
          }),
          addIconBtn('resume', t(zh, '继续推进', 'Resume'), '', () => {
            void nudgeTask(agentId, { kind: 'resume' }).then((res) => {
              if (res?.snapshot) snapshotMap.set(agentId, res.snapshot);
              lastPopoverRenderKey = '';
              renderCapsuleAndPopover();
            }).catch(() => {});
          }),
        );
      }
      if (typeof openComputer === 'function') {
        footer.append(addIconBtn('computer', t(zh, '电脑', 'Computer'), '', () => {
          hidePopover();
          openComputer(agentId);
        }));
      }
      footer.append(addIconBtn('refresh', t(zh, '刷新', 'Refresh'), '', () => {
        if (typeof getSnapshot === 'function') {
          void getSnapshot(agentId).then((res) => {
            if (res?.snapshot) snapshotMap.set(agentId, res.snapshot);
            lastPopoverRenderKey = '';
            renderCapsuleAndPopover();
          }).catch(() => {});
        }
      }));
      const sortKind = sortOrder === 'oldest' ? 'sort-asc' : 'sort-desc';
      const sortLabel = sortOrder === 'oldest'
        ? t(zh, '排序：最早在前（点击切换）', 'Sort: Oldest first (click to toggle)')
        : t(zh, '排序：最新在前（点击切换）', 'Sort: Newest first (click to toggle)');
      const sortBtn = addIconBtn(sortKind, sortLabel, sortOrder === 'oldest' ? 'is-active' : '', () => {
        sortOrder = sortOrder === 'oldest' ? 'newest' : 'oldest';
        persistSortOrder(sortOrder);
        lastPopoverRenderKey = '';
        pendingPopoverRender = null;
        renderPopoverContent(agentId, snap, summary, { force: true, scrollMode: 'auto-latest' });
        positionPopover();
      });
      sortBtn.setAttribute('data-rokbot-task-sort', sortOrder);
      sortBtn.setAttribute('aria-pressed', String(sortOrder === 'oldest'));
      footer.append(sortBtn);

      if (typeof mutateTask === 'function') {
        footer.append(addIconBtn('plus', t(zh, '添加步骤', 'Add step'), addRowOpen ? 'is-active' : '', () => {
          addRowOpen = !addRowOpen;
          lastPopoverRenderKey = '';
          renderPopoverContent(agentId, snap, summary, { force: true, scrollMode: 'preserve' });
          positionPopover();
        }));
        if (sortedTasks.length > 0) {
          const clearBtn = addIconBtn('clear', t(zh, '清空当前任务列表', 'Clear active tasks'), '', () => {
            void mutateTask(agentId, { op: 'clear_open' }).then((res) => {
              if (res?.snapshot) snapshotMap.set(agentId, res.snapshot);
              lastPopoverRenderKey = '';
              renderCapsuleAndPopover();
            }).catch(() => {});
          });
          clearBtn.setAttribute('data-rokbot-task-clear', '1');
          footer.append(clearBtn);
        }
      }
      if (capsuleEnabled) {
        const hideCapBtn = addIconBtn(
          'hide',
          t(zh, '关闭顶部任务胶囊（可在设置 → 主动互动重新开启）', 'Hide task capsule (re-enable in Settings → Proactive)'),
          '',
          () => setCapsuleEnabled(false),
        );
        hideCapBtn.setAttribute('data-rokbot-task-hide-capsule', '1');
        footer.append(hideCapBtn);
      }
      const pctNote = doc.createElement('span');
      pctNote.className = 'rokbot-task-popover__pct';
      pctNote.textContent = sortedTasks.length > 0
        ? t(zh, `当前 ${sortedTasks.length} 项`, `${sortedTasks.length} active`)
        : (activeSweep ? t(zh, '进行中', 'Running') : '');
      footer.append(pctNote);
      pop.append(footer);

      lastPopoverRenderKey = nextKey;
      if (scrollMode === 'auto-latest') {
        const targetTop = sortOrder === 'oldest' ? Number(body.scrollHeight || 0) : 0;
        body.scrollTop = targetTop;
        savedBodyScrollTop = targetTop;
      } else {
        body.scrollTop = prevScroll;
        savedBodyScrollTop = prevScroll;
      }
    }

    function showPopover(agentId, snap, summary) {
      if (closeTimer) {
        clearTimeout(closeTimer);
        closeTimer = null;
      }
      popoverOpen = true;
      renderPopoverContent(agentId, snap, summary, { force: true, scrollMode: 'auto-latest' });
      if (popoverEl) popoverEl.hidden = false;
      positionPopover();
      capsuleEl?.setAttribute('aria-expanded', 'true');
      capsuleEl?.classList.add('is-open');
      const raf = typeof win?.requestAnimationFrame === 'function' ? win.requestAnimationFrame.bind(win) : (fn) => setTimeout(fn, 16);
      raf(() => {
        if (!popoverOpen) return;
        if (popoverEl) popoverEl.dataset.open = 'true';
      });
    }

    function renderCapsuleAndPopover() {
      const agentId = activeAgentId();
      const snap = agentId ? snapshotMap.get(agentId) : null;
      const overviewSummary = agentId ? overviewMap.get(agentId)?.activeProgress : null;
      const eff = effectiveSnapshotState(snap, overviewSummary);
      const summary = eff.summary;
      const isForcedOpen = Boolean(forcedOpenAgentId && forcedOpenAgentId === agentId && popoverOpen);
      const hasContent = hasActiveWork(snap, summary) || isForcedOpen;

      if (!agentId || !hasContent || (!capsuleEnabled && !isForcedOpen)) {
        lastCapsuleRenderKey = '';
        if (capsuleEl?.isConnected) capsuleEl.hidden = true;
        hidePopover({ syncCapsule: false });
        return;
      }

      if (!capsuleEnabled && isForcedOpen) {
        lastCapsuleRenderKey = '';
        if (capsuleEl?.isConnected) capsuleEl.hidden = true;
        if (!popoverEl || popoverEl.hidden || popoverEl.dataset.open !== 'true') {
          showPopover(agentId, snap, summary);
        } else {
          renderPopoverContent(agentId, snap, summary);
          positionPopover();
        }
        return;
      }

      const cap = ensureCapsule();
      if (!cap) return;
      cap.hidden = false;
      cap.style.order = '';
      const zh = isZh();
      const tasks = sortTasks(eff.currentTasks, 'newest');
      const workers = eff.workers;
      const done = eff.done;
      const total = eff.total;
      const pct = eff.pct;
      const phase = eff.phase;
      const hasStalled = workers.some((w) => w.stalled);
      const captionPhase = hasStalled ? 'stalled' : phase;
      const activeSweep = phase === 'working' || workers.some((w) => w.status === 'running');

      cap.dataset.phase = phase;
      cap.setAttribute('aria-expanded', String(popoverOpen));
      cap.setAttribute('aria-label', summary?.summary || t(zh, '查看任务进度', 'Task Progress'));
      cap.classList.toggle('is-open', popoverOpen);

      const openTaskTitle = tasks[0]?.title || '';
      const headlineText = String(summary?.summary || '').trim()
        || openTaskTitle
        || t(zh, '任务进度', 'Task Progress');

      const stateText = captionPhase === 'stalled'
        ? t(zh, '疑似停滞', 'Stalled')
        : captionPhase === 'blocked'
          ? t(zh, '待确认', 'Needs input')
          : captionPhase === 'done'
            ? t(zh, '已完成', 'Done')
            : captionPhase === 'waiting'
              ? t(zh, '待继续', 'Paused')
              : captionPhase === 'idle'
                ? t(zh, '空闲', 'Idle')
                : workers.some((w) => w.status === 'running')
                  ? t(zh, '后台运行中', 'Running')
                  : t(zh, '推进中', 'Working');

      const capKey = capsuleRenderKey(agentId, phase, captionPhase, pct, headlineText, stateText, activeSweep, popoverOpen);
      if (capKey !== lastCapsuleRenderKey || !cap.isConnected) {
        cap.replaceChildren();
        cap.append(createProgressRingSvg(doc, pct, phase, activeSweep, 19));

        const stack = doc.createElement('span');
        stack.className = 'rokbot-task-capsule__stack';

        const headline = doc.createElement('span');
        headline.className = 'rokbot-task-capsule__headline';
        headline.textContent = headlineText;

        const capLine = doc.createElement('span');
        capLine.className = CAPSULE_CAPTION_CLASS;
        capLine.dataset.phase = captionPhase;
        const indicator = doc.createElement('span');
        indicator.className = captionPhase === 'done'
          ? 'rokbot-task-capsule__check'
          : 'rokbot-task-capsule__dot';
        indicator.setAttribute('aria-hidden', 'true');
        if (captionPhase === 'done') indicator.textContent = '✓';
        const capTxt = doc.createElement('span');
        capTxt.className = 'rokbot-task-capsule__caption-text';
        capTxt.textContent = stateText;
        capLine.append(indicator, capTxt);

        stack.append(headline, capLine);
        cap.append(stack);

        const chev = doc.createElementNS(SVG_NS, 'svg');
        chev.setAttribute('class', 'rokbot-task-capsule__chev');
        chev.setAttribute('width', '12');
        chev.setAttribute('height', '12');
        chev.setAttribute('viewBox', '0 0 16 16');
        chev.setAttribute('fill', 'none');
        chev.setAttribute('aria-hidden', 'true');
        const chevPath = doc.createElementNS(SVG_NS, 'path');
        chevPath.setAttribute('d', 'M4.2 6.2L8 10l3.8-3.8');
        chevPath.setAttribute('stroke', 'currentColor');
        chevPath.setAttribute('stroke-width', '1.8');
        chevPath.setAttribute('stroke-linecap', 'round');
        chevPath.setAttribute('stroke-linejoin', 'round');
        chev.append(chevPath);
        cap.append(chev);
        lastCapsuleRenderKey = capKey;
      }

      if (!cap.dataset.rokbotBound) {
        cap.dataset.rokbotBound = '1';
        cap.addEventListener('click', (ev) => {
          ev.preventDefault();
          ev.stopPropagation();
          const curId = activeAgentId();
          if (popoverOpen) {
            hidePopover();
            return;
          }
          const curSnap = curId ? snapshotMap.get(curId) : null;
          const curSum = curSnap?.activeProgress ?? (curId ? overviewMap.get(curId)?.activeProgress : null);
          showPopover(curId, curSnap, curSum);
          if (curId && typeof getSnapshot === 'function') {
            void getSnapshot(curId).then((res) => {
              if (res?.snapshot) snapshotMap.set(curId, res.snapshot);
              if (popoverOpen) renderCapsuleAndPopover();
            }).catch(() => {});
          }
        });
      }

      if (popoverOpen) {
        if (!popoverEl || popoverEl.hidden || popoverEl.dataset.open !== 'true') {
          showPopover(agentId, snap, summary);
        } else {
          renderPopoverContent(agentId, snap, summary);
          positionPopover();
        }
      }
    }

    function syncSidebarBadges() {
      for (const el of doc.querySelectorAll?.(`.${ROW_BADGE_CLASS}`) ?? []) {
        el.remove();
      }
    }

    // Settings page integration ("主动互动 / Proactive") inside .sand-settings-layout
    function buildProactiveSettingsNavBtn(nav) {
      const items = [...nav.querySelectorAll(':scope > .sand-settings-nav__item')].filter((el) => el !== settingsNavBtn);
      const template = items.find((el) => el.getAttribute('aria-current') !== 'page') ?? items[0];
      const btn = doc.createElement('button');
      btn.type = 'button';
      btn.className = template?.className || 'sand-settings-nav__item';
      btn.setAttribute(NAV_ATTR, '1');
      const iconWrap = doc.createElement('span');
      iconWrap.innerHTML = '<svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M12 3v3M12 18v3M4.93 4.93l2.12 2.12M16.95 16.95l2.12 2.12M3 12h3M18 12h3M4.93 19.07l2.12-2.12M16.95 7.05l2.12-2.12"/></svg>';
      const templateIcon = template?.querySelector('svg');
      if (templateIcon?.getAttribute('class') && iconWrap.firstChild) {
        iconWrap.firstChild.setAttribute('class', templateIcon.getAttribute('class'));
      }
      const label = doc.createElement('span');
      label.textContent = t(isZh(), '主动互动', 'Proactive');
      if (iconWrap.firstChild) btn.append(iconWrap.firstChild);
      btn.append(label);
      btn.addEventListener('click', () => openProactiveSettingsPage());
      return btn;
    }

    let proactiveModelLabel = '';

    function resolveProactiveModelLabel(cfg, zh) {
      if (!cfg || typeof cfg !== 'object') return '';
      const profiles = Array.isArray(cfg.profiles) ? cfg.profiles : [];
      const route = cfg.scenarioRoutes?.proactive;
      if (route?.profileId) {
        const p = profiles.find((item) => item && item.id === route.profileId);
        const name = p?.name || p?.model || route.profileId;
        const effort = route.effort && route.effort !== 'default' ? ` · ${route.effort}` : '';
        return `${name}${effort}`;
      }
      const defId = cfg.defaultRoute?.profileId;
      const defP = defId ? profiles.find((item) => item && item.id === defId) : null;
      const defName = defP?.name || defP?.model || cfg.model || '';
      return defName ? t(zh, `跟随默认 (${defName})`, `Follow default (${defName})`) : t(zh, '跟随默认模型', 'Follow default');
    }

    function closeProactiveSelectMenu({ restoreFocus = false } = {}) {
      if (!activeProactiveMenu) return false;
      const { trigger, menu, cleanup } = activeProactiveMenu;
      activeProactiveMenu = null;
      cleanup?.();
      menu?.remove?.();
      trigger?.setAttribute?.('aria-expanded', 'false');
      if (restoreFocus) trigger?.focus?.();
      return true;
    }

    function openProactiveSelectMenu(trigger, labelText, value, options, onSelect) {
      if (!trigger || !doc?.createElement) return;
      if (activeProactiveMenu?.trigger === trigger) {
        closeProactiveSelectMenu({ restoreFocus: true });
        return;
      }
      closeProactiveSelectMenu();
      const menu = doc.createElement('div');
      menu.className = 'rokbot-proactive-select-menu';
      menu.setAttribute('role', 'listbox');
      menu.setAttribute('aria-label', labelText);
      const optButtons = [];
      for (const [optVal, optLabel] of options) {
        const selected = optVal === value;
        const btn = doc.createElement('button');
        btn.type = 'button';
        btn.className = 'rokbot-proactive-select-option';
        btn.setAttribute('role', 'option');
        btn.setAttribute('aria-selected', String(selected));
        btn.dataset.optionValue = optVal;
        const lbl = doc.createElement('span');
        lbl.textContent = optLabel;
        btn.append(lbl);
        if (selected) {
          const chk = createSvgEl(doc, 'svg', {
            class: 'rokbot-proactive-select-check',
            width: 14, height: 14, viewBox: '0 0 24 24', fill: 'none',
            stroke: 'currentColor', 'stroke-width': 2.2, 'stroke-linecap': 'round', 'stroke-linejoin': 'round', 'aria-hidden': 'true',
          });
          chk.append(createSvgEl(doc, 'path', { d: 'M5 12.5l4.5 4.5L19 7.5' }));
          btn.append(chk);
        }
        btn.addEventListener('click', (ev) => {
          ev.stopPropagation();
          closeProactiveSelectMenu({ restoreFocus: true });
          onSelect(optVal, optLabel);
        });
        menu.append(btn);
        optButtons.push(btn);
      }
      const host = doc.body || doc.documentElement;
      host?.append?.(menu);
      trigger.setAttribute('aria-expanded', 'true');
      const rect = typeof trigger.getBoundingClientRect === 'function' ? trigger.getBoundingClientRect() : null;
      if (rect && menu.style) {
        const vw = win?.innerWidth || 1024;
        const vh = win?.innerHeight || 768;
        const minW = Math.max(rect.width || 0, 176);
        const estH = options.length * 34 + 12;
        const placeAbove = rect.bottom + 6 + estH > vh && rect.top - 6 - estH >= 8;
        const left = Math.max(8, Math.min(rect.left, vw - minW - 8));
        menu.style.minWidth = `${Math.round(minW)}px`;
        menu.style.left = `${Math.round(left)}px`;
        if (placeAbove) {
          menu.style.bottom = `${Math.round(vh - rect.top + 4)}px`;
          menu.style.top = 'auto';
        } else {
          menu.style.top = `${Math.round(rect.bottom + 4)}px`;
          menu.style.bottom = 'auto';
        }
      }
      const onMenuOutside = (ev) => {
        if (!menu.contains?.(ev.target) && !trigger.contains?.(ev.target)) closeProactiveSelectMenu();
      };
      const onMenuScroll = (ev) => {
        if (ev?.target && menu.contains?.(ev.target)) return;
        closeProactiveSelectMenu();
      };
      const onMenuKey = (ev) => {
        if (!activeProactiveMenu) return;
        if (ev.key === 'ArrowDown' || ev.key === 'ArrowUp') {
          ev.preventDefault();
          const curIdx = optButtons.indexOf(doc.activeElement);
          const delta = ev.key === 'ArrowDown' ? 1 : -1;
          const nextIdx = curIdx < 0 ? 0 : (curIdx + delta + optButtons.length) % optButtons.length;
          optButtons[nextIdx]?.focus?.();
        } else if (ev.key === 'Tab') {
          closeProactiveSelectMenu();
        }
      };
      doc.addEventListener?.('pointerdown', onMenuOutside, true);
      win?.addEventListener?.('scroll', onMenuScroll, true);
      win?.addEventListener?.('resize', onMenuScroll);
      menu.addEventListener?.('keydown', onMenuKey);
      activeProactiveMenu = {
        trigger,
        menu,
        cleanup: () => {
          doc.removeEventListener?.('pointerdown', onMenuOutside, true);
          win?.removeEventListener?.('scroll', onMenuScroll, true);
          win?.removeEventListener?.('resize', onMenuScroll);
          menu.removeEventListener?.('keydown', onMenuKey);
        },
      };
      const selectedBtn = optButtons.find((b) => b.getAttribute('aria-selected') === 'true') || optButtons[0];
      selectedBtn?.focus?.();
    }

    function renderProactiveSettingsPane() {
      closeProactiveSelectMenu();
      const zh = isZh();
      const titleText = t(zh, '主动互动与进度汇报', 'Proactive Interactions');
      const titleEl = settingsPage?.querySelector?.('[data-rokbot-proactive-title="1"]');
      if (titleEl) titleEl.textContent = titleText;
      settingsPage?.setAttribute?.('aria-label', titleText);
      if (!settingsPane) return;
      const d = proactiveSettingsState?.defaults ?? {
        enabled: true, mode: 'full', personaAdapt: true,
        quietHours: { enabled: true, start: '22:30', end: '08:00' },
        maxDailyPerBot: 3, checkInIntervalMinutes: 120, milestoneReportMinutes: 5, backoffAfterUnanswered: 2,
      };
      settingsPane.replaceChildren();

      const buildSection = (headingText, ...children) => {
        const wrap = doc.createElement('section');
        wrap.className = `${look.section || ''} rokbot-sug-settings__section`.trim();
        let h;
        if (look.title && typeof look.title.cloneNode === 'function') {
          h = look.title.cloneNode(true);
          h.querySelectorAll?.('button, input, select, a, svg').forEach((el) => el.remove?.());
          const leaves = [...(h.querySelectorAll?.('*') || [])].filter(
            (el) => (el.children?.length || 0) === 0 && String(el.textContent || '').trim(),
          );
          if (leaves.length) {
            leaves[0].textContent = headingText;
            leaves.slice(1).forEach((el) => el.remove?.());
          } else {
            h.textContent = headingText;
          }
          h.classList?.add('rokbot-sug-settings__title-row');
        } else {
          h = doc.createElement('h3');
          h.className = 'rokbot-sug-settings__heading';
          h.textContent = headingText;
        }
        const card = doc.createElement('div');
        card.className = 'rokbot-sug-settings__card';
        if (look.card) {
          card.classList.add('rokbot-sug-settings__card--official', ...String(look.card).split(/\s+/).filter(Boolean));
        }
        card.append(...children);
        wrap.append(h, card);
        return wrap;
      };

      const mkRowCopy = (labelText, descText) => {
        const copy = doc.createElement('div');
        copy.className = 'rokbot-sug-settings__copy';
        const lbl = doc.createElement('div');
        lbl.className = 'rokbot-sug-settings__label';
        lbl.textContent = labelText;
        const desc = doc.createElement('div');
        desc.className = 'rokbot-sug-settings__desc';
        desc.textContent = descText;
        copy.append(lbl, desc);
        return copy;
      };

      const mkToggle = (labelText, descText, checked, disabled, onChange) => {
        const row = doc.createElement('div');
        row.className = 'rokbot-sug-settings__row';
        if (disabled) row.classList.add('rokbot-sug-settings__row--disabled');
        const sw = doc.createElement('button');
        sw.type = 'button';
        sw.className = 'rokbot-sug-settings__switch';
        sw.setAttribute('role', 'switch');
        sw.setAttribute('aria-label', labelText);
        sw.setAttribute('aria-checked', String(Boolean(checked)));
        sw.disabled = Boolean(disabled);
        const thumb = doc.createElement('span');
        thumb.className = 'rokbot-sug-settings__switch-thumb';
        sw.append(thumb);
        sw.addEventListener('click', () => {
          if (!disabled) onChange(!checked);
        });
        row.append(mkRowCopy(labelText, descText), sw);
        return row;
      };

      const mkSelectRow = (labelText, descText, fieldKey, value, options, disabled, onChange) => {
        const row = doc.createElement('div');
        row.className = 'rokbot-sug-settings__row';
        if (disabled) row.classList.add('rokbot-sug-settings__row--disabled');
        const sel = doc.createElement('button');
        sel.type = 'button';
        sel.className = 'rokbot-proactive-select';
        sel.setAttribute('role', 'combobox');
        sel.setAttribute('aria-haspopup', 'listbox');
        sel.setAttribute('aria-expanded', 'false');
        sel.setAttribute('data-rokbot-proactive-field', fieldKey);
        sel.setAttribute('aria-label', labelText);
        sel.disabled = Boolean(disabled);
        const matched = options.find(([optVal]) => optVal === value) || options[0];
        let currentValue = matched?.[0] ?? value;
        sel.dataset.value = currentValue;
        const lbl = doc.createElement('span');
        lbl.className = 'rokbot-proactive-select__label';
        lbl.textContent = matched?.[1] ?? currentValue;
        const chev = createSvgEl(doc, 'svg', {
          class: 'rokbot-proactive-select__chev',
          width: 13, height: 13, viewBox: '0 0 24 24', fill: 'none',
          stroke: 'currentColor', 'stroke-width': 2, 'stroke-linecap': 'round', 'stroke-linejoin': 'round', 'aria-hidden': 'true',
        });
        chev.append(createSvgEl(doc, 'path', { d: 'm6 9 6 6 6-6' }));
        sel.append(lbl, chev);
        const triggerOpen = () => {
          if (disabled) return;
          openProactiveSelectMenu(sel, labelText, currentValue, options, (nextVal, nextLabel) => {
            currentValue = nextVal;
            sel.dataset.value = nextVal;
            lbl.textContent = nextLabel;
            onChange(nextVal);
          });
        };
        sel.addEventListener('click', (ev) => {
          ev.stopPropagation();
          triggerOpen();
        });
        sel.addEventListener('keydown', (ev) => {
          if (ev.key === 'ArrowDown' || ev.key === 'ArrowUp' || ev.key === 'Enter' || ev.key === ' ') {
            ev.preventDefault();
            triggerOpen();
          }
        });
        row.append(mkRowCopy(labelText, descText), sel);
        return row;
      };

      const mkQuietRangeRow = (quietObj, disabled) => {
        const row = doc.createElement('div');
        row.className = 'rokbot-sug-settings__row';
        if (disabled) row.classList.add('rokbot-sug-settings__row--disabled');
        const wrap = doc.createElement('div');
        wrap.className = 'rokbot-proactive-time-range';
        const startInput = doc.createElement('input');
        startInput.type = 'time';
        startInput.className = 'rokbot-proactive-time-input';
        startInput.setAttribute('data-rokbot-proactive-quiet', 'start');
        startInput.setAttribute('aria-label', t(zh, '开始时间', 'Start time'));
        startInput.value = quietObj?.start || '22:30';
        startInput.disabled = Boolean(disabled);
        const sep = doc.createElement('span');
        sep.className = 'rokbot-proactive-time-sep';
        sep.textContent = '–';
        const endInput = doc.createElement('input');
        endInput.type = 'time';
        endInput.className = 'rokbot-proactive-time-input';
        endInput.setAttribute('data-rokbot-proactive-quiet', 'end');
        endInput.setAttribute('aria-label', t(zh, '结束时间', 'End time'));
        endInput.value = quietObj?.end || '08:00';
        endInput.disabled = Boolean(disabled);
        const timeRe = /^([01]\d|2[0-3]):([0-5]\d)$/;
        const onTimeChange = () => {
          if (disabled) return;
          if (!timeRe.test(startInput.value) || !timeRe.test(endInput.value)) return;
          void savePatch({
            quietHours: {
              ...(quietObj ?? {}),
              enabled: quietObj?.enabled !== false,
              start: startInput.value,
              end: endInput.value,
            },
          });
        };
        startInput.addEventListener('change', onTimeChange);
        endInput.addEventListener('change', onTimeChange);
        wrap.append(startInput, sep, endInput);
        row.append(
          mkRowCopy(
            t(zh, '免打扰时段', 'Quiet hours range'),
            t(zh, '自定义每日静默起止时间（各 Bot 也可在「Bot 详情」中单独覆盖）', 'Customize daily quiet hours (each Bot can also override this in Bot details)'),
          ),
          wrap,
        );
        return row;
      };

      const mkModelRouteRow = () => {
        const row = doc.createElement('button');
        row.type = 'button';
        row.className = 'rokbot-sug-settings__row rokbot-proactive-link-row';
        row.setAttribute('data-rokbot-proactive-action', 'model-route');
        const meta = doc.createElement('span');
        meta.className = 'rokbot-proactive-link-row__meta';
        const val = doc.createElement('span');
        val.className = 'rokbot-proactive-link-row__value';
        val.textContent = proactiveModelLabel || t(zh, '跟随默认模型', 'Follow default');
        const chev = createSvgEl(doc, 'svg', {
          width: 15, height: 15, viewBox: '0 0 24 24', fill: 'none',
          stroke: 'currentColor', 'stroke-width': 2, 'stroke-linecap': 'round', 'stroke-linejoin': 'round', 'aria-hidden': 'true',
        });
        chev.append(createSvgEl(doc, 'path', { d: 'm9 6 6 6-6 6' }));
        meta.append(val, chev);
        row.append(
          mkRowCopy(
            t(zh, '任务进度与主动提醒模型', 'Proactive & progress model'),
            t(zh, '前往「模型配置」的「场景路由」自定义专属模型与思考强度', 'Customize dedicated model and reasoning effort in Model Config > Scenario routes'),
          ),
          meta,
        );
        row.addEventListener('click', () => {
          closeProactiveSettingsPage();
          const target = { group: 'models', section: 'model' };
          if (win) {
            win.__rokbotPendingSettingsTarget = target;
            try {
              const ev = typeof win.CustomEvent === 'function'
                ? new win.CustomEvent('rokbot-local:open-settings-target', { detail: target })
                : new Event('rokbot-local:open-settings-target');
              win.dispatchEvent?.(ev);
            } catch {}
          }
        });
        return row;
      };

      const savePatch = async (nextDefaults) => {
        if (typeof saveProactiveSettings !== 'function') return;
        const payload = {
          defaults: { ...d, ...nextDefaults },
          bots: proactiveSettingsState?.bots ?? {},
        };
        const res = await saveProactiveSettings(payload).catch(() => null);
        if (res?.settings) {
          proactiveSettingsState = res.settings;
          renderProactiveSettingsPane();
        }
      };

      const globalDisabled = d.enabled === false;
      const quietDisabled = globalDisabled || d.quietHours?.enabled === false;
      settingsPane.append(buildSection(
        t(zh, '主动互动', 'Proactive Interactions'),
        mkToggle(
          t(zh, '启用全局主动互动', 'Enable Proactive Interactions'),
          t(zh,
            '让 Bot 在长任务推进时自动报进度，并在空闲时根据各自人设决定是否主动发消息互动。具体人设与时段可在每个 Bot 的详情页微调。',
            'Allow Bots to report progress on long tasks and check in proactively based on their persona. Fine-tune per Bot inside Bot Details.'),
          d.enabled !== false,
          false,
          (val) => void savePatch({ enabled: val }),
        ),
        mkSelectRow(
          t(zh, '默认互动模式', 'Default proactive mode'),
          t(zh, '未单独覆写的 Bot 将使用此默认互动策略。', 'Bots without a custom override inherit this mode.'),
          'mode',
          d.mode || 'full',
          [
            ['full', t(zh, '完整主动互动', 'Full proactive')],
            ['task_only', t(zh, '仅任务节点汇报', 'Task milestones only')],
            ['off', t(zh, '关闭', 'Off')],
          ],
          globalDisabled,
          (val) => void savePatch({ mode: val }),
        ),
        mkToggle(
          t(zh, '根据 Bot 人设自动适配风格', 'Adapt Style to Bot Persona'),
          t(zh,
            '依据各 Bot 的人设定位自动调整主动汇报的语气、节奏与内容重心。',
            'Automatically tailor check-in tone, cadence, and focus to each Bot persona.'),
          d.personaAdapt !== false,
          globalDisabled,
          (val) => void savePatch({ personaAdapt: val }),
        ),
        mkToggle(
          t(zh, '夜间免打扰', 'Quiet hours'),
          t(zh,
            '在夜间免打扰时段内暂停发送主动互动提醒，保持静默。',
            'Pause proactive check-in notifications during configured quiet hours.'),
          d.quietHours?.enabled !== false,
          globalDisabled,
          (val) => void savePatch({ quietHours: { ...(d.quietHours ?? {}), enabled: val } }),
        ),
        mkQuietRangeRow(d.quietHours, quietDisabled),
        (() => {
          const capRow = mkToggle(
            t(zh, '显示顶部任务进度胶囊', 'Show task progress capsule'),
            t(zh,
              '在聊天顶栏显示实时任务进度胶囊，关闭后仍可从「Bot 详情 → 查看任务进度」查看。',
              'Show the task progress capsule in the chat header. Tasks remain accessible from Bot Details when off.'),
            capsuleEnabled,
            false,
            (val) => setCapsuleEnabled(val),
          );
          capRow.querySelector?.('[role="switch"]')?.setAttribute('data-rokbot-proactive-toggle', 'capsule');
          return capRow;
        })(),
        mkModelRouteRow(),
      ));

      if (proactiveHistoryState.length > 0) {
        const historyRows = proactiveHistoryState.slice(0, 8).map((item) => {
          const row = doc.createElement('div');
          row.className = 'rokbot-sug-settings__row';
          const copy = doc.createElement('div');
          copy.className = 'rokbot-sug-settings__copy';
          const label = doc.createElement('div');
          label.className = 'rokbot-sug-settings__label';
          const meta = archetypeMeta(item.archetype, zh);
          label.textContent = `${item.botName || item.agentId} · ${meta.label}`;
          copy.append(label);
          if (item.preview) {
            const preview = doc.createElement('div');
            preview.className = 'rokbot-sug-settings__desc';
            preview.textContent = item.preview;
            copy.append(preview);
          }
          const isSent = item.decision === 'sent';
          const badge = doc.createElement('span');
          badge.className = 'rokbot-proactive-history__badge';
          badge.setAttribute('data-decision', isSent ? 'sent' : 'silent');
          badge.textContent = isSent ? t(zh, '已发送', 'Sent') : t(zh, '静默', 'Silent');
          row.append(copy, badge);
          return row;
        });
        settingsPane.append(buildSection(
          t(zh, '最近主动互动记录', 'Recent Proactive Check-ins'),
          ...historyRows,
        ));
      }
    }

    function isInjectedSettingsPage(el) {
      return el === settingsPage
        || el?.classList?.contains('rokbot-proactive-page')
        || el?.classList?.contains('rokbot-sug-page')
        || el?.classList?.contains('rokbot-about-page');
    }

    function findPanelHeader(panel) {
      for (const child of panel.children || []) {
        if (isInjectedSettingsPage(child)) continue;
        if (child.classList?.contains('sand-settings-pane-header')
          || String(child.tagName || '').toUpperCase() === 'HEADER'
          || child.querySelector?.('h2')) {
          return child;
        }
      }
      return null;
    }

    function findPanelBody(panel) {
      for (const child of panel.children || []) {
        if (isInjectedSettingsPage(child)) continue;
        if (child.classList?.contains('sand-settings-panel__body')) {
          return child;
        }
      }
      return null;
    }

    function mountProactiveSettingsPage(panel) {
      if (!panel) return;
      panel.classList?.add(PAGE_OPEN_CLASS);
      if (settingsPage && settingsPage.isConnected && settingsPage.parentElement === panel) {
        renderProactiveSettingsPane();
        return;
      }
      settingsPage?.remove?.();
      settingsPage = doc.createElement('div');
      settingsPage.className = 'rokbot-proactive-page';
      settingsPage.setAttribute(PAGE_ATTR, '1');
      settingsPage.setAttribute('role', 'region');

      const officialHeader = findPanelHeader(panel);
      const officialBody = findPanelBody(panel);
      const officialPane = officialBody?.querySelector?.('.sand-settings-pane');
      const officialSection = officialPane?.querySelector?.('section');
      look = {
        pane: officialPane?.getAttribute?.('class') ?? '',
        section: officialSection?.getAttribute?.('class') ?? '',
        title: officialSection?.children?.length >= 2 ? officialSection.children[0] : null,
        card: officialSection?.children?.length >= 2 ? officialSection.children[1].getAttribute?.('class') : '',
      };

      let header;
      if (officialHeader && typeof officialHeader.cloneNode === 'function') {
        header = officialHeader.cloneNode(true);
        header.querySelectorAll?.('button, input, select, a').forEach((el) => el.remove?.());
        header.removeAttribute?.('id');
        const h2 = header.querySelector?.('h2') || header;
        h2.removeAttribute?.('id');
        h2.setAttribute('data-rokbot-proactive-title', '1');
        h2.textContent = '';
      } else {
        header = doc.createElement('div');
        header.className = 'rokbot-proactive-page__header';
        const h2 = doc.createElement('h2');
        h2.setAttribute('data-rokbot-proactive-title', '1');
        header.append(h2);
      }
      header.classList?.add('rokbot-proactive-page__header');

      const body = doc.createElement('div');
      body.className = officialBody?.className || 'sand-settings-panel__body';
      body.classList?.add('rokbot-proactive-page__body');

      settingsPane = doc.createElement('div');
      settingsPane.className = `${look.pane || 'sand-settings-pane'} rokbot-sug-settings rokbot-proactive-pane`;
      settingsPane.setAttribute(PANE_ATTR, 'proactive-interaction');
      body.append(settingsPane);
      settingsPage.append(header, body);

      const first = panel.firstElementChild;
      if (first && String(first.tagName || '').toUpperCase() === 'BUTTON' && typeof first.after === 'function') {
        first.after(settingsPage);
      } else if (typeof panel.prepend === 'function') {
        panel.prepend(settingsPage);
      } else {
        panel.append(settingsPage);
      }
      renderProactiveSettingsPane();
    }

    function openProactiveSettingsPage() {
      const layout = settingsNavBtn?.closest('.sand-settings-layout') || doc.querySelector('.sand-settings-layout');
      const panel = layout?.querySelector('.sand-settings-panel');
      if (!layout || !panel) return;
      settingsOpen = true;
      const nav = settingsNavBtn?.parentElement;
      const items = nav ? [...nav.querySelectorAll('.sand-settings-nav__item')].filter((el) => el !== settingsNavBtn) : [];
      const isItemActive = (el) => el.getAttribute?.('aria-current') === 'page' || el.getAttribute?.('data-active') === 'true';
      const active = items.find(isItemActive);
      if (active && !swappedNav) {
        swappedNav = {
          el: active,
          className: active.className,
          ariaCurrent: active.getAttribute?.('aria-current') ?? null,
          dataActive: active.getAttribute?.('data-active') ?? null,
          activeIcon: active.querySelector?.('svg')?.getAttribute?.('class') ?? null,
        };
        const inactive = items.find((el) => el !== active && !isItemActive(el));
        if (settingsNavBtn) settingsNavBtn.className = active.className;
        if (inactive) active.className = inactive.className;
        active.removeAttribute?.('aria-current');
        active.removeAttribute?.('data-active');
        const ownIcon = settingsNavBtn?.querySelector?.('svg');
        const inactiveIcon = inactive?.querySelector?.('svg')?.getAttribute?.('class');
        if (ownIcon && swappedNav.activeIcon) ownIcon.setAttribute('class', swappedNav.activeIcon);
        if (inactiveIcon) active.querySelector?.('svg')?.setAttribute?.('class', inactiveIcon);
      }
      settingsNavBtn?.setAttribute('aria-current', 'page');
      settingsNavBtn?.setAttribute('data-active', 'true');
      mountProactiveSettingsPage(panel);
      if (typeof getProactiveSettings === 'function') {
        void Promise.all([
          getProactiveSettings().catch(() => null),
          typeof getProactiveHistory === 'function' ? getProactiveHistory({ limit: 15 }).catch(() => null) : Promise.resolve(null),
          typeof win?.localBot?.getModelConfig === 'function' ? win.localBot.getModelConfig().catch(() => null) : Promise.resolve(null),
        ]).then(([sRes, hRes, mRes]) => {
          if (sRes?.settings) proactiveSettingsState = sRes.settings;
          if (Array.isArray(hRes?.items)) proactiveHistoryState = hRes.items;
          const mCfg = mRes?.config ?? mRes;
          if (mCfg && typeof mCfg === 'object') proactiveModelLabel = resolveProactiveModelLabel(mCfg, isZh());
          if (settingsOpen) renderProactiveSettingsPane();
        });
      }
    }

    function closeProactiveSettingsPage() {
      closeProactiveSelectMenu();
      if (!settingsOpen && !settingsPage) return;
      settingsOpen = false;
      if (swappedNav?.el?.isConnected) {
        const nav = settingsNavBtn?.parentElement;
        const items = nav ? [...nav.querySelectorAll('.sand-settings-nav__item')].filter((el) => el !== settingsNavBtn) : [];
        const isItemActive = (el) => el.getAttribute?.('aria-current') === 'page' || el.getAttribute?.('data-active') === 'true';
        const inactive = items.find((el) => el !== swappedNav.el && !isItemActive(el));
        swappedNav.el.className = swappedNav.className;
        if (swappedNav.ariaCurrent !== null) swappedNav.el.setAttribute('aria-current', swappedNav.ariaCurrent);
        if (swappedNav.dataActive !== null) swappedNav.el.setAttribute('data-active', swappedNav.dataActive);
        if (swappedNav.activeIcon) swappedNav.el.querySelector?.('svg')?.setAttribute?.('class', swappedNav.activeIcon);
        if (settingsNavBtn && inactive) {
          settingsNavBtn.className = inactive.className;
          const inactiveIcon = inactive.querySelector?.('svg')?.getAttribute?.('class');
          if (inactiveIcon) settingsNavBtn.querySelector?.('svg')?.setAttribute?.('class', inactiveIcon);
        }
      }
      swappedNav = null;
      settingsNavBtn?.removeAttribute('aria-current');
      settingsNavBtn?.removeAttribute('data-active');
      settingsPage?.closest?.('.sand-settings-panel')?.classList?.remove(PAGE_OPEN_CLASS);
      settingsPage?.remove?.();
      settingsPage = null;
      settingsPane = null;
    }

    function syncSettingsNav() {
      const layout = doc.querySelector('.sand-settings-layout');
      const nav = layout?.querySelector('.sand-settings-nav');
      const panel = layout?.querySelector('.sand-settings-panel');
      if (!nav) {
        settingsPage?.closest?.('.sand-settings-panel')?.classList?.remove(PAGE_OPEN_CLASS);
        settingsPage?.remove?.();
        settingsNavBtn = null;
        settingsPage = null;
        settingsPane = null;
        settingsOpen = false;
        swappedNav = null;
        return;
      }
      if (!settingsNavBtn || !settingsNavBtn.isConnected) {
        settingsNavBtn = buildProactiveSettingsNavBtn(nav);
        nav.append(settingsNavBtn);
      } else {
        const label = settingsNavBtn.querySelector?.('span');
        const nextLabel = t(isZh(), '主动互动', 'Proactive');
        if (label && label.textContent !== nextLabel) label.textContent = nextLabel;
      }
      if (settingsOpen) {
        if (panel && (!settingsPage || !settingsPage.isConnected)) {
          mountProactiveSettingsPage(panel);
        }
        if (swappedNav?.el?.isConnected && (swappedNav.el.getAttribute?.('aria-current') === 'page' || swappedNav.el.getAttribute?.('data-active') === 'true')) {
          swappedNav.el.removeAttribute?.('aria-current');
          swappedNav.el.removeAttribute?.('data-active');
        }
      }
    }

    function syncDom() {
      if (destroyed || syncing) return;
      syncing = true;
      try {
        renderCapsuleAndPopover();
        syncSidebarBadges();
        syncSettingsNav();
      } finally {
        observer?.takeRecords?.();
        syncing = false;
      }
    }

    async function refresh() {
      if (destroyed) return;
      const id = activeAgentId();
      try {
        if (typeof listOverview === 'function') {
          const ov = await listOverview();
          const next = new Map();
          for (const item of ov?.items ?? []) {
            if (item?.agentId) next.set(item.agentId, item);
          }
          overviewMap = next;
          if (id && !snapshotMap.has(id)) syncDom();
        }
        if (id && typeof getSnapshot === 'function') {
          const res = await getSnapshot(id);
          if (res?.snapshot) snapshotMap.set(id, res.snapshot);
        }
      } catch {}
      syncDom();
    }

    function openDrawer(agentId) {
      const targetId = String(agentId || activeAgentId() || '').trim();
      if (!targetId) return;
      forcedOpenAgentId = targetId;
      popoverOpen = true;
      renderCapsuleAndPopover();
      const snap = snapshotMap.get(targetId) ?? null;
      const summary = snap?.activeProgress ?? overviewMap.get(targetId)?.activeProgress ?? null;
      showPopover(targetId, snap, summary);
      void refresh();
    }

    function closeDrawer() {
      hidePopover();
    }

    function onAgentChange() {
      forcedOpenAgentId = '';
      lastCapsuleRenderKey = '';
      lastPopoverRenderKey = '';
      savedBodyScrollTop = 0;
      pendingPopoverRender = null;
      hidePopover({ syncCapsule: false });
      syncDom();
      void refresh();
    }

    const onSettingsNavClick = (ev) => {
      if (!settingsOpen) return;
      const target = ev?.target;
      if (!target || typeof target.closest !== 'function') return;
      const item = target.closest('.sand-settings-nav__item');
      if (item && item !== settingsNavBtn && !item.closest(`[${NAV_ATTR}]`)) {
        closeProactiveSettingsPage();
        return;
      }
      const row = target.closest('.rokbot-settings-nav-list__row');
      if (row) {
        if (row.getAttribute('data-rokbot-settings-row') !== 'proactive-interaction') {
          closeProactiveSettingsPage();
        }
        return;
      }
      const groupBtn = target.closest('.rokbot-settings-nav-list__group');
      if (groupBtn) {
        const section = groupBtn.closest('.rokbot-settings-nav-list__section');
        const ownRow = section?.querySelector?.('[data-rokbot-settings-row="proactive-interaction"]');
        const firstRow = section?.querySelector?.('.rokbot-settings-nav-list__row');
        if (!ownRow || (firstRow && firstRow !== ownRow)) {
          closeProactiveSettingsPage();
        }
      }
    };

    const onKeyDown = (ev) => {
      if (ev.key === 'Escape') {
        if (closeProactiveSelectMenu({ restoreFocus: true })) return;
        if (popoverOpen) hidePopover();
      }
    };
    const onResize = () => {
      if (popoverOpen) positionPopover();
    };
    const onPointerDown = (ev) => {
      if (!popoverOpen) return;
      const tgt = ev.target;
      if (popoverEl?.contains?.(tgt) || capsuleEl?.contains?.(tgt)) return;
      hidePopover();
    };
    const onStorage = (ev) => {
      if (!ev || ev.key !== CAPSULE_ENABLED_KEY) return;
      capsuleEnabled = ev.newValue !== 'false';
      lastCapsuleRenderKey = '';
      lastPopoverRenderKey = '';
      if (!capsuleEnabled) hidePopover({ syncCapsule: false });
      renderCapsuleAndPopover();
      if (settingsOpen) renderProactiveSettingsPane();
    };
    win?.addEventListener?.('keydown', onKeyDown);
    win?.addEventListener?.('resize', onResize);
    win?.addEventListener?.('storage', onStorage);
    doc?.addEventListener?.('pointerdown', onPointerDown, true);
    doc?.addEventListener?.('click', onSettingsNavClick, true);

    let unsubProgress = null;
    if (typeof onTaskProgress === 'function') {
      unsubProgress = onTaskProgress((payload) => {
        if (!payload?.agentId) return;
        if (payload.snapshot) snapshotMap.set(payload.agentId, payload.snapshot);
        const existing = overviewMap.get(payload.agentId) ?? { agentId: payload.agentId };
        const workers = Array.isArray(payload.snapshot?.workers) ? payload.snapshot.workers : [];
        const current = payload.snapshot
          ? filterCurrentTasks(payload.snapshot.tasks ?? [], { isRunning: payload.snapshot.isRunning === true, workers })
          : [];
        overviewMap.set(payload.agentId, {
          ...existing,
          activeProgress: payload.activeProgress ?? null,
          ...(payload.snapshot ? {
            isRunning: payload.snapshot.isRunning === true,
            openTaskCount: current.length,
            runningWorkerCount: workers.filter((w) => w && w.status === 'running' && w.kind !== 'turn').length,
          } : {}),
        });
        syncDom();
      });
    }

    if (typeof MutationObserver === 'function' && doc.documentElement) {
      observer = new MutationObserver((mutations) => {
        if (mutations.every((m) => isOwnNode(m.target))) return;
        syncDom();
      });
      observer.observe(doc.documentElement, { childList: true, subtree: true });
    }

    const schedulePoll = () => {
      if (destroyed) return;
      const anyActive = [...overviewMap.values()].some((item) => item.isRunning || item.runningWorkerCount > 0 || item.openTaskCount > 0);
      pollTimer = setTimeout(() => {
        void refresh().finally(schedulePoll);
      }, anyActive ? 8_000 : 25_000);
      pollTimer.unref?.();
    };
    void refresh().finally(schedulePoll);

    return {
      openDrawer,
      closeDrawer,
      onAgentChange,
      refresh,
      setCapsuleEnabled,
      isCapsuleEnabled: () => capsuleEnabled,
      setLocale(next) {
        currentLocale = next || currentLocale;
        syncDom();
        if (settingsOpen) renderProactiveSettingsPane();
      },
      destroy() {
        destroyed = true;
        if (pollTimer) clearTimeout(pollTimer);
        if (closeTimer) clearTimeout(closeTimer);
        if (scrollIdleTimer) clearTimeout(scrollIdleTimer);
        pollTimer = null;
        closeTimer = null;
        scrollIdleTimer = null;
        pendingPopoverRender = null;
        try { unsubProgress?.(); } catch {}
        observer?.disconnect?.();
        win?.removeEventListener?.('keydown', onKeyDown);
        win?.removeEventListener?.('resize', onResize);
        win?.removeEventListener?.('storage', onStorage);
        doc?.removeEventListener?.('pointerdown', onPointerDown, true);
        doc?.removeEventListener?.('click', onSettingsNavClick, true);
        closeProactiveSelectMenu();
        closeProactiveSettingsPage();
        capsuleEl?.remove?.();
        popoverEl?.remove?.();
      },
    };
  }

  return {
    isZhLocale,
    formatDuration,
    archetypeMeta,
    statusLabel,
    hasActiveWork,
    sortTasks,
    filterCurrentTasks,
    STALE_IN_PROGRESS_MS,
    STALE_OPEN_MS,
    formatProgressChip,
    installTasksProactive,
  };
});
