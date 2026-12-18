import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import test from 'node:test';
import vm from 'node:vm';
import { fileURLToPath } from 'node:url';
import { createRequire } from 'node:module';

const require = createRequire(import.meta.url);
const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../..');
const tasksProactive = require('../clients/desktop/tasks-proactive.cjs');
const settingsNav = require('../clients/desktop/settings-nav.cjs');
const botProfile = require('../clients/desktop/bot-profile.cjs');

function createDomStub() {
  const matchSingle = (el, part) => {
    if (!el || el.nodeType !== 1) return false;
    let rest = part.trim();
    const tagMatch = /^[a-zA-Z0-9_-]+/.exec(rest);
    if (tagMatch) {
      if (el.tagName.toLowerCase() !== tagMatch[0].toLowerCase()) return false;
      rest = rest.slice(tagMatch[0].length);
    }
    const attrRe = /\[([^\]]+)\]/g;
    let m;
    while ((m = attrRe.exec(rest)) !== null) {
      const expr = m[1];
      const eq = expr.indexOf('=');
      if (eq < 0) {
        if (!el.hasAttribute(expr)) return false;
      } else {
        const key = expr.slice(0, eq);
        const val = expr.slice(eq + 1).replace(/^["']|["']$/g, '');
        if (key.endsWith('^')) {
          if (!String(el.getAttribute(key.slice(0, -1)) || '').startsWith(val)) return false;
        } else if (key.endsWith('*')) {
          if (!String(el.getAttribute(key.slice(0, -1)) || '').includes(val)) return false;
        } else if (el.getAttribute(key) !== val) {
          return false;
        }
      }
    }
    rest = rest.replace(attrRe, '');
    for (const seg of rest.split(/(?=[.#])/).filter(Boolean)) {
      if (seg.startsWith('.')) {
        if (!el.classList.contains(seg.slice(1))) return false;
      } else if (seg.startsWith('#')) {
        if (el.id !== seg.slice(1)) return false;
      }
    }
    return true;
  };

  const matchSelector = (el, sel) => {
    if (!el || el.nodeType !== 1) return false;
    return sel.split(',').some(branch => {
      const tokens = branch.trim().split(/\s+/).filter(Boolean);
      if (!tokens.length) return false;
      let i = tokens.length - 1;
      if (!matchSingle(el, tokens[i])) return false;
      i -= 1;
      let cur = el.parentElement;
      while (i >= 0) {
        if (tokens[i] === '>') {
          i -= 1;
          if (!cur || !matchSingle(cur, tokens[i])) return false;
          cur = cur.parentElement;
          i -= 1;
          continue;
        }
        while (cur && !matchSingle(cur, tokens[i])) cur = cur.parentElement;
        if (!cur) return false;
        cur = cur.parentElement;
        i -= 1;
      }
      return true;
    });
  };

  class StubNode {
    constructor(nodeType, tagName = '', ownerDocument = null) {
      this.nodeType = nodeType;
      this.tagName = String(tagName).toUpperCase();
      this.ownerDocument = ownerDocument;
      this.children = [];
      this.parentElement = null;
      this.attributes = new Map();
      this.listeners = new Map();
      this.style = {};
      this.dataset = {};
      this.hidden = false;
      this.disabled = false;
      this.value = '';
      this._text = '';
      this._html = '';
      this.classList = {
        add: (...names) => {
          const cur = new Set(this.className.split(/\s+/).filter(Boolean));
          names.forEach(n => cur.add(n));
          this.className = [...cur].join(' ');
        },
        remove: (...names) => {
          const cur = new Set(this.className.split(/\s+/).filter(Boolean));
          names.forEach(n => cur.delete(n));
          this.className = [...cur].join(' ');
        },
        toggle: (name, force) => {
          const has = this.classList.contains(name);
          const next = force !== undefined ? Boolean(force) : !has;
          if (next) this.classList.add(name);
          else this.classList.remove(name);
          return next;
        },
        contains: name => this.className.split(/\s+/).filter(Boolean).includes(name),
      };
    }
    get isConnected() {
      let cur = this;
      while (cur) {
        if (cur === this.ownerDocument?.documentElement) return true;
        cur = cur.parentElement;
      }
      return false;
    }
    get className() { return this.attributes.get('class') || ''; }
    set className(val) { this.attributes.set('class', String(val || '')); }
    get id() { return this.attributes.get('id') || ''; }
    set id(val) { this.attributes.set('id', String(val || '')); }
    get firstElementChild() { return this.children[0] || null; }
    get previousElementSibling() {
      const sibs = this.parentElement?.children || [];
      const idx = sibs.indexOf(this);
      return idx > 0 ? sibs[idx - 1] : null;
    }
    get textContent() {
      if (this.children.length) return this.children.map(c => c.textContent).join('');
      return this._text;
    }
    set textContent(val) {
      this._text = val == null ? '' : String(val);
      this.children = [];
    }
    get innerHTML() { return this._html; }
    set innerHTML(val) {
      this._html = String(val || '');
      this.children = [];
      // Lightweight HTML parser for SVG icons and template blocks used in bot-profile / tasks-proactive.
      const attrMatches = (attrStr, node) => {
        const re = /([a-zA-Z0-9_:-]+)="([^"]*)"/g;
        let m;
        while ((m = re.exec(attrStr)) !== null) {
          node.setAttribute(m[1], m[2]);
        }
      };
      const stack = [this];
      const tagRe = /<\/?([a-zA-Z0-9_-]+)([^>]*)>|([^<]+)/g;
      let tok;
      while ((tok = tagRe.exec(this._html)) !== null) {
        if (tok[3]) {
          const txt = tok[3].trim();
          if (txt && stack[stack.length - 1]) {
            stack[stack.length - 1]._text += tok[3];
          }
          continue;
        }
        const raw = tok[0];
        const tag = tok[1];
        const attrs = tok[2] || '';
        if (raw.startsWith('</')) {
          if (stack.length > 1) stack.pop();
          continue;
        }
        const el = this.ownerDocument.createElement(tag);
        attrMatches(attrs, el);
        stack[stack.length - 1].appendChild(el);
        if (!raw.endsWith('/>') && !['input'].includes(tag.toLowerCase())) {
          stack.push(el);
        }
      }
    }
    setAttribute(k, v) { this.attributes.set(k, String(v)); }
    getAttribute(k) { return this.attributes.has(k) ? this.attributes.get(k) : null; }
    hasAttribute(k) { return this.attributes.has(k); }
    removeAttribute(k) { this.attributes.delete(k); }
    appendChild(child) {
      if (!child) return child;
      if (child.parentElement) child.parentElement.removeChild(child);
      child.parentElement = this;
      this.children.push(child);
      return child;
    }
    removeChild(child) {
      const idx = this.children.indexOf(child);
      if (idx >= 0) {
        this.children.splice(idx, 1);
        child.parentElement = null;
      }
      return child;
    }
    append(...nodes) { for (const n of nodes) if (n) this.appendChild(n); }
    prepend(...nodes) {
      const list = nodes.filter(Boolean);
      for (let i = list.length - 1; i >= 0; i--) {
        const child = list[i];
        if (child.parentElement) child.parentElement.removeChild(child);
        child.parentElement = this;
        this.children.unshift(child);
      }
    }
    after(...nodes) {
      if (!this.parentElement) return;
      const sibs = this.parentElement.children;
      const idx = sibs.indexOf(this);
      let insertAt = idx + 1;
      for (const n of nodes) {
        if (!n) continue;
        if (n.parentElement) n.parentElement.removeChild(n);
        n.parentElement = this.parentElement;
        sibs.splice(insertAt++, 0, n);
      }
    }
    replaceChildren(...nodes) {
      for (const c of [...this.children]) this.removeChild(c);
      this.append(...nodes);
    }
    remove() { this.parentElement?.removeChild(this); }
    cloneNode(deep = false) {
      const copy = new StubNode(this.nodeType, this.tagName, this.ownerDocument);
      for (const [k, v] of this.attributes.entries()) copy.setAttribute(k, v);
      copy._text = this._text;
      if (deep) {
        for (const c of this.children) copy.appendChild(c.cloneNode(true));
      }
      return copy;
    }
    addEventListener(type, fn, capture = false) {
      const key = `${type}:${capture ? 'cap' : 'bub'}`;
      if (!this.listeners.has(key)) this.listeners.set(key, []);
      this.listeners.get(key).push(fn);
    }
    removeEventListener(type, fn, capture = false) {
      const key = `${type}:${capture ? 'cap' : 'bub'}`;
      const arr = this.listeners.get(key) || [];
      const idx = arr.indexOf(fn);
      if (idx >= 0) arr.splice(idx, 1);
    }
    dispatchEvent(ev) {
      ev.target = ev.target || this;
      ev.preventDefault = ev.preventDefault || (() => { ev.defaultPrevented = true; });
      ev.stopPropagation = ev.stopPropagation || (() => { ev.propagationStopped = true; });
      const pathNodes = [];
      let cur = this;
      while (cur) { pathNodes.unshift(cur); cur = cur.parentElement; }
      for (const node of pathNodes) {
        for (const fn of [...(node.listeners.get(`${ev.type}:cap`) || [])]) fn(ev);
        if (ev.propagationStopped) return;
      }
      for (const fn of [...(this.ownerDocument?.listeners.get(`${ev.type}:cap`) || [])]) fn(ev);
      if (ev.propagationStopped) return;
      for (let i = pathNodes.length - 1; i >= 0; i--) {
        for (const fn of [...(pathNodes[i].listeners.get(`${ev.type}:bub`) || [])]) fn(ev);
        if (ev.propagationStopped) return;
      }
      for (const fn of [...(this.ownerDocument?.listeners.get(`${ev.type}:bub`) || [])]) fn(ev);
    }
    click() {
      this.clicked = (this.clicked || 0) + 1;
      this.dispatchEvent({ type: 'click', target: this });
    }
    contains(other) {
      let cur = other;
      while (cur) {
        if (cur === this) return true;
        cur = cur.parentElement;
      }
      return false;
    }
    closest(sel) {
      let cur = this;
      while (cur) {
        if (matchSelector(cur, sel)) return cur;
        cur = cur.parentElement;
      }
      return null;
    }
    matches(sel) { return matchSelector(this, sel); }
    querySelector(sel) { return this.querySelectorAll(sel)[0] || null; }
    querySelectorAll(sel) {
      const results = [];
      const walk = node => {
        for (const c of node.children || []) {
          if (matchSelector(c, sel)) results.push(c);
          walk(c);
        }
      };
      walk(this);
      return results;
    }
    getBoundingClientRect() {
      return { left: 260, top: 8, width: 140, height: 36, bottom: 44, right: 400 };
    }
  }

  const doc = {
    listeners: new Map(),
    createElement(tag) { return new StubNode(1, tag, doc); },
    createElementNS(_ns, tag) { return new StubNode(1, tag, doc); },
    addEventListener(type, fn, capture = false) {
      const key = `${type}:${capture ? 'cap' : 'bub'}`;
      if (!this.listeners.has(key)) this.listeners.set(key, []);
      this.listeners.get(key).push(fn);
    },
    removeEventListener(type, fn, capture = false) {
      const key = `${type}:${capture ? 'cap' : 'bub'}`;
      const arr = this.listeners.get(key) || [];
      const idx = arr.indexOf(fn);
      if (idx >= 0) arr.splice(idx, 1);
    },
    querySelector(sel) { return this.documentElement.querySelector(sel); },
    querySelectorAll(sel) { return this.documentElement.querySelectorAll(sel); },
    getElementById(id) {
      const walk = n => {
        if (n.id === id) return n;
        for (const c of n.children || []) {
          const hit = walk(c);
          if (hit) return hit;
        }
        return null;
      };
      return walk(this.documentElement);
    },
  };
  doc.documentElement = new StubNode(1, 'html', doc);
  doc.documentElement.setAttribute('lang', 'zh-CN');
  doc.head = new StubNode(1, 'head', doc);
  doc.body = new StubNode(1, 'body', doc);
  doc.documentElement.append(doc.head, doc.body);
  return doc;
}

function createWindowStub(doc) {
  const win = {
    document: doc,
    innerWidth: 1280,
    innerHeight: 800,
    navigator: { platform: 'Win32' },
    matchMedia: () => ({ matches: true }),
    requestAnimationFrame: fn => { fn(0); return 1; },
    setTimeout,
    clearTimeout,
    listeners: new Map(),
    addEventListener(type, fn) {
      if (!this.listeners.has(type)) this.listeners.set(type, []);
      this.listeners.get(type).push(fn);
    },
    removeEventListener(type, fn) {
      const arr = this.listeners.get(type) || [];
      const idx = arr.indexOf(fn);
      if (idx >= 0) arr.splice(idx, 1);
    },
    dispatchEvent(ev) {
      for (const fn of [...(this.listeners.get(ev.type) || [])]) fn(ev);
    },
  };
  doc.defaultView = win;
  return win;
}

test('tasks-proactive.cjs pure helpers format durations, personas, statuses, and progress chips', () => {
  assert.equal(tasksProactive.formatDuration(45_000, true), '45秒');
  assert.equal(tasksProactive.formatDuration(125_000, false), '2m 5s');

  assert.equal(tasksProactive.archetypeMeta('companion', true).label, '温暖伙伴');
  assert.equal(tasksProactive.archetypeMeta('researcher', false).label, 'Research Analyst');
  assert.equal(tasksProactive.statusLabel('for_review', true), '待确认');

  const chip = tasksProactive.formatProgressChip({ summary: '调研竞品', phase: 'working', done: 2, total: 4 }, true);
  assert.equal(chip.text, '2/4 · 调研竞品');
  assert.equal(chip.phase, 'working');
  assert.equal(tasksProactive.formatProgressChip(null, true), null);
});

test('tasks-proactive.cjs runs cleanly in a pure browser context without Node globals', () => {
  const code = fs.readFileSync(path.join(ROOT, 'mac/clients/desktop/tasks-proactive.cjs'), 'utf8');
  const sandbox = { globalThis: {} };
  sandbox.globalThis = sandbox;
  vm.runInNewContext(code, sandbox);
  assert.equal(typeof sandbox.RokBotTasksProactive?.installTasksProactive, 'function');
  assert.equal(sandbox.RokBotTasksProactive.formatDuration(10_000, false), '10s');
});

test('settings-nav.cjs groups proactive-interaction under notifications', () => {
  assert.equal(settingsNav.groupOf('proactive-interaction'), 'notifications');
  const grouped = settingsNav.catalog([
    { key: 'general', text: 'General' },
    { key: 'notifications', text: 'Notifications' },
    { key: 'proactive-interaction', text: '主动互动' },
  ]);
  const notifGroup = grouped.find((g) => g.group === 'notifications');
  assert.ok(notifGroup);
  assert.deepEqual(notifGroup.rows, ['notifications', 'proactive-interaction']);
});

test('Desktop preload, main.mjs, Web patcher, and Web bridge wire tasks-proactive cleanly', () => {
  const preload = fs.readFileSync(path.join(ROOT, 'mac/clients/desktop/preload.cjs'), 'utf8');
  const main = fs.readFileSync(path.join(ROOT, 'mac/clients/desktop/main.mjs'), 'utf8');
  const patch = fs.readFileSync(path.join(ROOT, 'web/patchers/patch.mjs'), 'utf8');
  const bridge = fs.readFileSync(path.join(ROOT, 'web/client/bridge.js'), 'utf8');
  const routes = fs.readFileSync(path.join(ROOT, 'host/server/web-routes.mjs'), 'utf8');

  assert.ok(preload.includes("require('./tasks-proactive-loader.cjs')"));
  assert.ok(preload.includes('tasksOverview:'));
  assert.ok(preload.includes('proactiveTrigger:'));
  assert.ok(main.includes("ipcMain.handle('rokbot-local:tasks-overview'"));
  assert.ok(main.includes("ipcMain.handle('rokbot-local:proactive-trigger'"));
  assert.ok(main.includes("'rokbot-local:task-progress'"));
  assert.ok(patch.includes("'tasks-proactive.cjs'"));
  assert.ok(bridge.includes("import './desktop/tasks-proactive.js'"));
  assert.ok(bridge.includes('RokBotTasksProactive?.installTasksProactive'));
  assert.ok(routes.includes('tasks(') && routes.includes('proactive('));
});

test('hasActiveWork keeps idle/sleeping Bots hidden and never falls back to Working caption', () => {
  assert.equal(tasksProactive.hasActiveWork(null, null), false);
  assert.equal(tasksProactive.hasActiveWork({ isRunning: false, tasks: [], workers: [] }, null), false);
  assert.equal(tasksProactive.hasActiveWork({ isRunning: false, tasks: [{ status: 'done', title: 'Finished' }], workers: [] }, { phase: 'done' }), false);
  assert.equal(tasksProactive.hasActiveWork({ isRunning: false, tasks: [], workers: [] }, { phase: 'idle', summary: '' }), false);
  assert.equal(tasksProactive.hasActiveWork({ isRunning: false, tasks: [{ status: 'in_progress', title: 'Render' }], workers: [] }, null), true);
  assert.equal(tasksProactive.hasActiveWork({ isRunning: true, tasks: [], workers: [] }, null), true);
  assert.equal(tasksProactive.formatProgressChip({ phase: 'idle', summary: 'Idle' }, true), null);
});

test('workspace.css exempts task capsule and popover from Electron drag region and keeps hover chevron reveal', () => {
  const css = fs.readFileSync(path.join(ROOT, 'mac/clients/desktop/workspace.css'), 'utf8');
  const capIdx = css.indexOf('.rokbot-task-capsule {');
  const capBlock = css.slice(capIdx, capIdx + 1100);
  assert.match(capBlock, /-webkit-app-region:\s*no-drag/);
  assert.match(capBlock, /app-region:\s*no-drag/);
  assert.match(capBlock, /--cap-reveal:\s*0/);

  const popIdx = css.indexOf('\n.rokbot-task-popover {');
  const popBlock = css.slice(popIdx, popIdx + 350);
  assert.match(popBlock, /-webkit-app-region:\s*no-drag/);
  assert.match(popBlock, /app-region:\s*no-drag/);
  assert.match(css, /\.rokbot-proactive-page-open\s*>/);
  assert.match(css, /--tp-bg:/);
  assert.match(css, /--tp-surface:/);
  assert.match(css, /--tp-text:/);
  assert.doesNotMatch(css, /\.sand-grok-bot-mark\b/);
});

test('workspace.css and settings-nav.cjs align Model Config and Usage Dashboard with Sand 1.7.0', () => {
  const css = fs.readFileSync(path.join(ROOT, 'mac/clients/desktop/workspace.css'), 'utf8');
  const nav = fs.readFileSync(path.join(ROOT, 'mac/clients/desktop/settings-nav.cjs'), 'utf8');

  assert.match(css, /\.rok-model-settings-root\b/);
  assert.match(css, /\.rok-select-wrap\b/);
  assert.match(css, /\.rokbot-proactive-select-menu\b/);
  assert.match(css, /\[data-rokbot-section="usage"\]\s*>\s*section\s*>\s*div:has\(>\s*\.rok-usage-host\)/);
  assert.match(css, /\[data-rokbot-virtual-solo="1"\]\[data-rokbot-section="usage"\]/);
  assert.match(css, /\[data-rokbot-section="usage"\] \.rok-usage-host/);
  assert.match(nav, /data-rokbot-virtual-solo/);
});

test('host admin pages.css and usage-dashboard.css use valid Sand tokens for cards and dark primary buttons', () => {
  const pagesCss = fs.readFileSync(path.join(ROOT, 'host/server/public/pages.css'), 'utf8');
  assert.doesNotMatch(pagesCss, /--surface-card|--sand-surface-primary|--sand-surface-secondary|--border-subtle/);
  assert.match(pagesCss, /--sand-bg-elevated/);
  assert.match(pagesCss, /--sand-border-tertiary-translucent/);

  const usageCss = fs.readFileSync(path.join(ROOT, 'host/server/public/usage-dashboard.css'), 'utf8');
  const btnIdx = usageCss.indexOf('.rud-button-primary');
  const btnBlock = usageCss.slice(btnIdx, btnIdx + 250);
  assert.match(btnBlock, /--sand-text-inverted/);
});

test('idle Bot hides capsule and only shows popover while manually opened from drawer', async () => {
  const doc = createDomStub();
  const win = createWindowStub(doc);
  const header = doc.createElement('div');
  header.className = 'sand-chat-header';
  const row = doc.createElement('div');
  row.className = 'sand-chat-header__identity-row';
  const identity = doc.createElement('button');
  identity.className = 'sand-chat-header__identity';
  row.append(identity);
  header.append(row);
  doc.body.append(header);

  let activeId = 'idle-bot';
  const ctrl = tasksProactive.installTasksProactive({
    document: doc,
    window: win,
    locale: 'zh-CN',
    getViewingAgentId: () => activeId,
    listOverview: async () => ({
      items: [
        { agentId: 'idle-bot', isRunning: false, activeProgress: null, openTaskCount: 0, runningWorkerCount: 0 },
        { agentId: 'busy-bot', isRunning: true, activeProgress: { summary: '第 1 镜生成中', phase: 'working', done: 1, total: 3 }, openTaskCount: 1, runningWorkerCount: 0 },
      ],
    }),
    getSnapshot: async (id) => ({
      ok: true,
      snapshot: id === 'busy-bot'
        ? { agentId: 'busy-bot', isRunning: true, tasks: [{ key: 't1', title: '第 1 镜生成中', status: 'in_progress' }], workers: [] }
        : { agentId: 'idle-bot', isRunning: false, tasks: [], workers: [] },
    }),
  });

  await ctrl.refresh();
  const capIdle = doc.querySelector('.rokbot-task-capsule');
  assert.ok(!capIdle || capIdle.hidden === true, 'idle Bot hides capsule instead of showing 推进中');

  ctrl.openDrawer('idle-bot');
  await new Promise(r => setTimeout(r, 10));
  const popover = doc.querySelector('.rokbot-task-popover');
  assert.ok(popover && popover.hidden === false, 'openDrawer shows task popover even for idle Bot');

  ctrl.closeDrawer();
  assert.equal(doc.querySelector('.rokbot-task-capsule').hidden, true, 'closing drawer re-hides idle Bot capsule');

  activeId = 'busy-bot';
  ctrl.onAgentChange('busy-bot');
  await new Promise(r => setTimeout(r, 10));
  const capBusy = doc.querySelector('.rokbot-task-capsule');
  assert.equal(capBusy.hidden, false);
  assert.match(capBusy.textContent, /第 1 镜生成中/);
  assert.match(capBusy.textContent, /推进中/);

  capBusy.click();
  assert.equal(popover.hidden, false, 'clicking capsule toggles popover open');
  capBusy.click();
  assert.equal(capBusy.classList.contains('is-open'), false, 'second click closes popover');

  ctrl.destroy();
});

test('proactive settings page replaces general panel cleanly and preserves notifications group under settings-nav', async () => {
  const doc = createDomStub();
  const win = createWindowStub(doc);
  const layout = doc.createElement('div');
  layout.className = 'sand-settings-layout';
  const nav = doc.createElement('nav');
  nav.className = 'sand-settings-nav';
  const genBtn = doc.createElement('button');
  genBtn.className = 'sand-settings-nav__item';
  genBtn.setAttribute('aria-controls', 'sand-settings-panel-general');
  genBtn.setAttribute('aria-current', 'page');
  genBtn.textContent = '通用';
  nav.append(genBtn);

  const panel = doc.createElement('div');
  panel.className = 'sand-settings-panel';
  const header = doc.createElement('div');
  header.className = 'sand-settings-pane-header';
  const h2 = doc.createElement('h2');
  h2.textContent = '通用';
  header.append(h2);
  const body = doc.createElement('div');
  body.className = 'sand-settings-panel__body';
  const pane = doc.createElement('div');
  pane.className = 'sand-settings-pane';
  const generalRoot = doc.createElement('div');
  generalRoot.className = 'sand-settings-general';
  const secGen = doc.createElement('section');
  const secGenH = doc.createElement('h3');
  secGenH.textContent = '账户';
  secGen.append(secGenH);
  const secNotif = doc.createElement('section');
  const secNotifH = doc.createElement('h3');
  secNotifH.textContent = '通知';
  secNotif.append(secNotifH);
  generalRoot.append(secGen, secNotif);
  pane.append(generalRoot);
  body.append(pane);
  panel.append(header, body);
  layout.append(nav, panel);
  doc.body.append(layout);

  const navUi = settingsNav.installSettingsNav({ document: doc, locale: 'zh-CN' });
  const tpUi = tasksProactive.installTasksProactive({
    document: doc,
    window: win,
    locale: 'zh-CN',
    getProactiveSettings: async () => ({ settings: { defaults: { enabled: true, personaAdapt: true, quietHours: { enabled: true } }, bots: {} } }),
    getProactiveHistory: async () => ({ items: [] }),
  });
  await tpUi.refresh();
  navUi.sync();

  const notifGroup = navUi.groups.find(g => g.group === 'notifications');
  assert.ok(notifGroup, 'notifications group present');
  assert.deepEqual(notifGroup.rows.map(r => r.key), ['virtual:notifications', 'proactive-interaction']);

  const proactiveRow = doc.querySelector('[data-rokbot-settings-row="proactive-interaction"]');
  assert.ok(proactiveRow, 'proactive-interaction row rendered under notifications');
  proactiveRow.click();
  navUi.sync();

  assert.equal(panel.classList.contains('rokbot-proactive-page-open'), true);
  const proactivePage = panel.querySelector('[data-rokbot-proactive-page="1"]');
  assert.ok(proactivePage);
  assert.ok(proactivePage.querySelector('.rokbot-sug-settings__card'), 'proactive page uses native settings card');
  assert.ok(proactivePage.querySelectorAll('.rokbot-sug-settings__row').length >= 4, 'proactive page uses native settings rows');
  const switches = proactivePage.querySelectorAll('[role="switch"]');
  assert.equal(switches.length, 4);
  for (const sw of switches) assert.ok(sw.getAttribute('aria-label'), 'every switch has accessible aria-label');
  assert.equal(body.hidden, false, 'official body not mutated with hidden=true');

  const notifRow = doc.querySelector('[data-rokbot-settings-row="virtual:notifications"]');
  assert.ok(notifRow);
  notifRow.click();
  navUi.sync();

  assert.equal(panel.classList.contains('rokbot-proactive-page-open'), false, 'switching to Notifications closes proactive page');
  assert.equal(panel.querySelector('[data-rokbot-proactive-page="1"]'), null, 'proactive page removed instead of stacked');

  navUi.destroy();
  tpUi.destroy();
});

test('bot-profile closes panel cleanly on view tasks (never clicks back into Computer) and surfaces test-check-in feedback', async () => {
  const doc = createDomStub();
  const win = createWindowStub(doc);

  const chat = doc.createElement('div');
  chat.className = 'sand-chat';
  const header = doc.createElement('div');
  header.className = 'sand-chat-header';
  const identity = doc.createElement('button');
  identity.className = 'sand-chat-header__identity';
  header.append(identity);
  chat.append(header);

  const pane = doc.createElement('section');
  pane.className = 'sand-info-pane';
  pane.setAttribute('data-open', 'true');
  const backWrap = doc.createElement('span');
  backWrap.className = 'sand-info-pane__back';
  const backBtn = doc.createElement('button');
  backBtn.addEventListener('click', () => { backBtn.clickedBack = (backBtn.clickedBack || 0) + 1; });
  backWrap.append(backBtn);
  const actionsWrap = doc.createElement('span');
  actionsWrap.className = 'sand-info-pane__actions';
  const gearBtn = doc.createElement('button');
  const closeBtn = doc.createElement('button');
  closeBtn.addEventListener('click', () => { closeBtn.clickedClose = (closeBtn.clickedClose || 0) + 1; });
  actionsWrap.append(gearBtn, closeBtn);
  const inner = doc.createElement('div');
  inner.className = 'sand-info-pane__inner';
  pane.append(backWrap, actionsWrap, inner);
  doc.body.append(chat, pane);

  let openedDrawerFor = '';
  let triggerCalls = 0;
  let triggerMode = 'sent';
  const ui = botProfile.installBotProfile({
    document: doc,
    window: win,
    locale: 'zh-CN',
    getViewingAgentId: () => 'bot-42',
    getAgent: async () => ({ agent: { id: 'bot-42', name: 'Colab' } }),
    getAutomations: async () => ({ automations: [] }),
    setNotify: async () => ({ ok: true }),
    usage: async () => null,
    modelConfig: async () => null,
    getTaskProgress: async () => ({ ok: true, snapshot: { tasks: [] } }),
    getProactiveSettings: async () => ({ ok: true, settings: { defaults: {}, bots: {} }, bots: [] }),
    saveProactiveSettings: async () => ({ ok: true, settings: { defaults: {}, bots: {} }, bots: [] }),
    triggerProactive: async () => {
      triggerCalls += 1;
      if (triggerMode === '404') throw Object.assign(new Error('HTTP 404'), { httpStatus: 404 });
      if (triggerMode === 'busy') return { ok: false, reason: 'in_flight' };
      return { ok: true, decision: 'sent', preview: '已完成第 1 镜测试' };
    },
    openTaskDrawer: (id) => { openedDrawerFor = id; },
  });

  identity.click();
  await new Promise(r => setTimeout(r, 10));
  assert.equal(ui.isOpen, true);

  const testBtn = inner.querySelector('[data-bot-proactive="test"]');
  const statusEl = inner.querySelector('[data-bot-proactive="status"]');
  testBtn.click();
  await new Promise(r => setTimeout(r, 10));
  assert.equal(triggerCalls, 1);
  assert.match(statusEl.textContent, /已完成第 1 镜测试/);

  triggerMode = '404';
  testBtn.click();
  await new Promise(r => setTimeout(r, 10));
  assert.match(statusEl.textContent, /暂不支持/);

  triggerMode = 'busy';
  testBtn.click();
  await new Promise(r => setTimeout(r, 10));
  assert.match(statusEl.textContent, /正在执行/);

  const tasksBtn = inner.querySelector('[data-bot-action="tasks"]');
  tasksBtn.click();
  assert.equal(ui.isOpen, false);
  assert.equal(openedDrawerFor, 'bot-42');
  assert.equal(closeBtn.clickedClose, 1, 'clicks pane close button rather than back button');
  assert.equal(backBtn.clickedBack || 0, 0, 'does not click back button into Computer/overview view');

  ui.destroy();
});

test('workspace.css prevents hidden task popovers from blocking voice calls, keeps capsule non-draggable, and isolates popover scroll', () => {
  const css = fs.readFileSync(path.join(ROOT, 'mac/clients/desktop/workspace.css'), 'utf8').replace(/\/\*[\s\S]*?\*\//g, '');
  const extractRule = (selector) => {
    const escaped = selector.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
    const match = css.match(new RegExp(`(?:^|[\\r\\n}])\\s*${escaped}\\s*\\{([^}]*)\\}`));
    assert.ok(match, `Missing CSS rule for ${selector}`);
    return match[1];
  };

  assert.match(
    css,
    /\.rokbot-task-capsule\[hidden\][\s\S]*?\.rokbot-task-popover\[hidden\][\s\S]*?\.rokbot-proactive-pane\[hidden\]\s*\{[^}]*display:\s*none\s*!important/,
  );

  const popoverRule = extractRule('.rokbot-task-popover');
  assert.match(popoverRule, /pointer-events:\s*none\b/);
  assert.match(popoverRule, /-webkit-app-region:\s*no-drag\b/);
  assert.match(popoverRule, /app-region:\s*no-drag\b/);

  const popoverOpenRule = extractRule('.rokbot-task-popover[data-open="true"]');
  assert.match(popoverOpenRule, /pointer-events:\s*auto\b/);

  const bodyRule = extractRule('.rokbot-task-popover__body');
  assert.match(bodyRule, /overscroll-behavior:\s*contain\b/);

  const capsuleRule = extractRule('.rokbot-task-capsule');
  assert.match(capsuleRule, /-webkit-app-region:\s*no-drag\b/);
  assert.match(capsuleRule, /app-region:\s*no-drag\b/);

  assert.match(
    css,
    /\[data-voice-call-popover\][\s\S]*?\[data-voice-call-popover\]\s+button\s*\{[^}]*-webkit-app-region:\s*no-drag[\s\S]*?app-region:\s*no-drag/,
  );
  assert.doesNotMatch(
    css,
    /\[data-voice-call-popover\]\s+button\s*\{[^}]*pointer-events:\s*auto/,
  );
});

test('left sidebar omits task progress badges, sortTasks defaults to newest, and popover preserves scroll', async () => {
  const sortedNewest = tasksProactive.sortTasks([
    { key: 'T-1', title: '旧完成', status: 'done', updatedAtMs: 100 },
    { key: 'T-2', title: '较早进行中', status: 'in_progress', updatedAtMs: 200 },
    { key: 'T-3', title: '最新进行中', status: 'in_progress', updatedAtMs: 300 },
  ], 'newest');
  assert.deepEqual(sortedNewest.map(t => t.key), ['T-3', 'T-2', 'T-1']);

  const sortedOldest = tasksProactive.sortTasks([
    { key: 'T-1', title: 'A', status: 'done', updatedAtMs: 100 },
    { key: 'T-2', title: 'B', status: 'in_progress', updatedAtMs: 200 },
    { key: 'T-3', title: 'C', status: 'in_progress', updatedAtMs: 300 },
  ], 'oldest');
  assert.deepEqual(sortedOldest.map(t => t.key), ['T-1', 'T-2', 'T-3']);

  const doc = createDomStub();
  const win = createWindowStub(doc);
  const store = new Map();
  win.localStorage = {
    getItem: k => (store.has(k) ? store.get(k) : null),
    setItem: (k, v) => { store.set(k, String(v)); },
  };
  const header = doc.createElement('div');
  header.className = 'sand-chat-header';
  const row = doc.createElement('div');
  row.className = 'sand-chat-header__identity-row';
  const identity = doc.createElement('button');
  identity.className = 'sand-chat-header__identity';
  row.append(identity);
  header.append(row);

  const sidebarRow = doc.createElement('div');
  sidebarRow.setAttribute('data-agent-id', 'bot-1');
  const staleBadge = doc.createElement('div');
  staleBadge.className = 'rokbot-row-progress';
  staleBadge.textContent = '1/2 · stale';
  sidebarRow.append(staleBadge);
  doc.body.append(header, sidebarRow);

  const now = Date.now();
  let tasks = [
    { key: 'T-1', title: '第一步（历史完成）', status: 'done', updatedAtMs: now - 300_000 },
    { key: 'T-old', title: '六天前未关闭旧任务', status: 'for_review', updatedAtMs: now - (48 * 3600_000) },
    { key: 'T-stuck', title: '十小时未动处理中', status: 'in_progress', updatedAtMs: now - (10 * 3600_000) },
    { key: 'T-2', title: '第二步', status: 'in_progress', updatedAtMs: now - 200_000 },
    { key: 'T-3', title: '第三步', status: 'in_progress', updatedAtMs: now - 100_000 },
  ];
  let overviewActive = { summary: '1/3 · 推进中', phase: 'working', done: 1, total: 3 };
  let isBotRunning = false;
  const ctrl = tasksProactive.installTasksProactive({
    document: doc,
    window: win,
    locale: 'zh-CN',
    getViewingAgentId: () => 'bot-1',
    listOverview: async () => ({
      items: [{ agentId: 'bot-1', isRunning: isBotRunning, activeProgress: overviewActive, openTaskCount: 2, runningWorkerCount: 0 }],
    }),
    getSnapshot: async () => ({ ok: true, snapshot: { agentId: 'bot-1', isRunning: isBotRunning, tasks, workers: [] } }),
  });

  await ctrl.refresh();
  assert.equal(doc.querySelectorAll('.rokbot-row-progress').length, 0, 'left sidebar never renders or retains task progress badges');

  const cap = doc.querySelector('.rokbot-task-capsule');
  cap.click();
  await new Promise(r => setTimeout(r, 10));
  const popover = doc.querySelector('.rokbot-task-popover');
  const bodyBefore = popover.querySelector('.rokbot-task-popover__body');
  assert.deepEqual(
    bodyBefore.querySelectorAll('.rokbot-task-drawer__item .rokbot-task-drawer__title').map(el => el.textContent),
    ['第三步', '第二步'],
    'popover hides done and stale tasks and orders current tasks newest-first',
  );

  // Unchanged refresh must NOT tear down the popover body DOM
  await ctrl.refresh();
  assert.equal(popover.querySelector('.rokbot-task-popover__body'), bodyBefore, 'unchanged refresh leaves popover body node intact');

  // Simulate user scrolling and verify active scroll defers re-render, then preserves scrollTop when flushed
  bodyBefore.scrollTop = 92;
  bodyBefore.dispatchEvent({ type: 'scroll', target: bodyBefore });
  tasks = [
    ...tasks,
    { key: 'T-4', title: '新到达步骤', status: 'in_progress', updatedAtMs: now - 50_000 },
  ];
  await ctrl.refresh();
  assert.equal(popover.querySelector('.rokbot-task-popover__body'), bodyBefore, 're-render deferred while user is actively scrolling');

  await new Promise(r => setTimeout(r, 850));
  const bodyAfterFlush = popover.querySelector('.rokbot-task-popover__body');
  assert.equal(bodyAfterFlush.scrollTop, 92, 'scrollTop preserved after deferred flush');

  // Toggle sort order to oldest and back
  const sortBtn = popover.querySelector('[data-rokbot-task-sort]');
  assert.equal(sortBtn.getAttribute('data-rokbot-task-sort'), 'newest');
  sortBtn.click();
  assert.equal(store.get('rokbot:task-sort-order'), 'oldest');
  assert.deepEqual(
    popover.querySelectorAll('.rokbot-task-drawer__item .rokbot-task-drawer__title').map(el => el.textContent),
    ['第二步', '第三步', '新到达步骤'],
  );

  // Snapshot with activeProgress: null and no current work hides capsule instead of falling back to stale overviewActive
  tasks = [
    { key: 'T-1', title: '第一步（历史完成）', status: 'done', updatedAtMs: now - 300_000 },
    { key: 'T-old', title: '六天前未关闭旧任务', status: 'for_review', updatedAtMs: now - (48 * 3600_000) },
  ];
  isBotRunning = false;
  await ctrl.refresh();
  assert.equal(doc.querySelector('.rokbot-task-capsule').hidden, true, 'capsule hides when only historical/stale tasks remain');

  ctrl.destroy();
});

test('bot-profile updates routines and current tasks live via onAutomations and onTaskProgress', async () => {
  const doc = createDomStub();
  const win = createWindowStub(doc);
  const chat = doc.createElement('div');
  chat.className = 'sand-chat';
  const header = doc.createElement('div');
  header.className = 'sand-chat-header';
  const identity = doc.createElement('button');
  identity.className = 'sand-chat-header__identity';
  header.append(identity);
  chat.append(header);
  const pane = doc.createElement('section');
  pane.className = 'sand-info-pane';
  pane.setAttribute('data-open', 'true');
  const inner = doc.createElement('div');
  inner.className = 'sand-info-pane__inner';
  pane.append(inner);
  doc.body.append(chat, pane);

  let emitTasks = null;
  let emitAutomations = null;
  const ui = botProfile.installBotProfile({
    document: doc,
    window: win,
    locale: 'zh-CN',
    getViewingAgentId: () => 'bot-live',
    getAgent: async () => ({ agent: { id: 'bot-live', name: 'LiveBot' } }),
    getAutomations: async () => ({ automations: [{ id: 'a1', isEnabled: true }] }),
    getTaskProgress: async () => ({ ok: true, snapshot: { tasks: [{ key: 'T-1', title: '旧完成', status: 'done' }] } }),
    getProactiveSettings: async () => ({ ok: true, settings: { defaults: {}, bots: {} }, bots: [] }),
    onTaskProgress: cb => { emitTasks = cb; return () => {}; },
    onAutomations: cb => { emitAutomations = cb; return () => {}; },
  });

  identity.click();
  await new Promise(r => setTimeout(r, 15));
  assert.equal(inner.querySelector('[data-bot-meta="routines"]').textContent, '1 已开启');
  assert.equal(inner.querySelector('[data-bot-meta="tasks"]').textContent, '暂无进行中');

  const now = Date.now();
  emitAutomations({ agentId: 'bot-live', automations: [{ id: 'a1', isEnabled: true }, { id: 'a2', isEnabled: true }] });
  emitTasks({ agentId: 'bot-live', snapshot: { isRunning: true, tasks: [{ key: 'T-2', title: '新任务', status: 'in_progress', updatedAtMs: now }] } });
  assert.equal(inner.querySelector('[data-bot-meta="routines"]').textContent, '2 已开启');
  assert.equal(inner.querySelector('[data-bot-meta="tasks"]').textContent, '1 个进行中');

  ui.destroy();
});

test('Global proactive settings support custom quiet hours and Bot details saves per-Bot quietHours', async () => {
  const doc = createDomStub();
  const win = createWindowStub(doc);
  const layout = doc.createElement('div');
  layout.className = 'sand-settings-layout';
  const nav = doc.createElement('nav');
  nav.className = 'sand-settings-nav';
  const genBtn = doc.createElement('button');
  genBtn.className = 'sand-settings-nav__item';
  genBtn.setAttribute('aria-controls', 'sand-settings-panel-general');
  genBtn.setAttribute('aria-current', 'page');
  genBtn.textContent = '通用';
  nav.append(genBtn);
  const panel = doc.createElement('div');
  panel.className = 'sand-settings-panel';
  const body = doc.createElement('div');
  body.className = 'sand-settings-panel__body';
  const pane = doc.createElement('div');
  pane.className = 'sand-settings-pane';
  body.append(pane);
  panel.append(body);
  layout.append(nav, panel);

  const chat = doc.createElement('div');
  chat.className = 'sand-chat';
  const header = doc.createElement('div');
  header.className = 'sand-chat-header';
  const identity = doc.createElement('button');
  identity.className = 'sand-chat-header__identity';
  header.append(identity);
  chat.append(header);
  const infoPane = doc.createElement('section');
  infoPane.className = 'sand-info-pane';
  infoPane.setAttribute('data-open', 'true');
  const backWrap = doc.createElement('span');
  backWrap.className = 'sand-info-pane__back';
  const actionsWrap = doc.createElement('span');
  actionsWrap.className = 'sand-info-pane__actions';
  actionsWrap.append(doc.createElement('button'));
  const inner = doc.createElement('div');
  inner.className = 'sand-info-pane__inner';
  infoPane.append(backWrap, actionsWrap, inner);
  doc.body.append(layout, chat, infoPane);

  let savedPayloads = [];
  let storeState = {
    defaults: { enabled: true, mode: 'full', personaAdapt: true, quietHours: { enabled: true, start: '22:30', end: '08:00' } },
    bots: {},
  };

  const tp = tasksProactive.installTasksProactive({
    document: doc,
    window: win,
    locale: 'zh-CN',
    getProactiveSettings: async () => ({ settings: storeState, bots: [] }),
    saveProactiveSettings: async (payload) => {
      savedPayloads.push(payload);
      storeState = payload;
      return { ok: true, settings: payload, bots: [] };
    },
    getProactiveHistory: async () => ({ items: [] }),
  });

  await tp.refresh();
  doc.querySelector('[data-rokbot-proactive-nav="1"]').click();
  await new Promise(r => setTimeout(r, 10));

  const startEl = doc.querySelector('[data-rokbot-proactive-quiet="start"]');
  const endEl = doc.querySelector('[data-rokbot-proactive-quiet="end"]');
  assert.ok(startEl && endEl, 'global proactive settings expose custom quiet hours start/end inputs');
  startEl.value = '23:15';
  endEl.value = '07:45';
  endEl.dispatchEvent({ type: 'change', target: endEl });
  await new Promise(r => setTimeout(r, 10));
  assert.deepEqual(savedPayloads.at(-1).defaults.quietHours, { enabled: true, start: '23:15', end: '07:45' });

  const bp = botProfile.installBotProfile({
    document: doc,
    window: win,
    locale: 'zh-CN',
    getViewingAgentId: () => 'bot-7',
    getAgent: async () => ({ agent: { id: 'bot-7', name: 'Mimi' } }),
    getAutomations: async () => ({ automations: [] }),
    getProactiveSettings: async () => ({ ok: true, settings: storeState, bots: [] }),
    saveProactiveSettings: async (payload) => {
      savedPayloads.push(payload);
      storeState = payload;
      return { ok: true, settings: payload, bots: [] };
    },
  });

  identity.click();
  await new Promise(r => setTimeout(r, 10));
  const qModeEl = inner.querySelector('[data-bot-proactive="quietMode"]');
  const qStartEl = inner.querySelector('[data-bot-proactive="quietStart"]');
  const qEndEl = inner.querySelector('[data-bot-proactive="quietEnd"]');
  const saveBtn = inner.querySelector('[data-bot-proactive="save"]');

  qModeEl.value = 'custom';
  qModeEl.dispatchEvent({ type: 'change', target: qModeEl });
  qStartEl.value = '01:00';
  qEndEl.value = '09:00';
  saveBtn.click();
  await new Promise(r => setTimeout(r, 10));
  assert.deepEqual(savedPayloads.at(-1).bots['bot-7'].quietHours, { enabled: true, start: '01:00', end: '09:00' });

  qModeEl.value = 'inherit';
  qModeEl.dispatchEvent({ type: 'change', target: qModeEl });
  saveBtn.click();
  await new Promise(r => setTimeout(r, 10));
  assert.equal('quietHours' in savedPayloads.at(-1).bots['bot-7'], false);

  bp.destroy();
  tp.destroy();
});

test('popover shows live execution activity, running turn state, and loading text instead of empty placeholder', async () => {
  const doc = createDomStub();
  const win = createWindowStub(doc);
  const header = doc.createElement('div');
  header.className = 'sand-chat-header';
  const row = doc.createElement('div');
  row.className = 'sand-chat-header__identity-row';
  const identity = doc.createElement('button');
  identity.className = 'sand-chat-header__identity';
  row.append(identity);
  header.append(row);
  doc.body.append(header);

  const now = Date.now();
  let mode = 'slow-load';
  let resolveSlow = null;
  const ctrl = tasksProactive.installTasksProactive({
    document: doc,
    window: win,
    locale: 'zh-CN',
    getViewingAgentId: () => 'live-bot',
    listOverview: async () => ({
      items: [{
        agentId: 'live-bot',
        isRunning: true,
        activeProgress: { summary: '正在处理中…', phase: 'working', done: 0, total: 0 },
        openTaskCount: 0,
        runningWorkerCount: 0,
      }],
    }),
    getSnapshot: async () => {
      if (mode === 'slow-load') {
        await new Promise((r) => { resolveSlow = r; });
      }
      if (mode === 'activity') {
        return {
          ok: true,
          snapshot: {
            agentId: 'live-bot',
            isRunning: true,
            tasks: [{ key: 'T-old', title: '历史已完成', status: 'done', updatedAtMs: now - 1000 }],
            workers: [],
            activity: [
              { id: 'a1', kind: 'tool', label: '执行工具: readFile', atMs: now - 1000 },
              { id: 'a2', kind: 'tool', label: '执行工具: grep', atMs: now },
            ],
            activeProgress: { summary: '正在处理中…', phase: 'working', done: 0, total: 0 },
          },
        };
      }
      return {
        ok: true,
        snapshot: {
          agentId: 'live-bot',
          isRunning: true,
          tasks: [],
          workers: [],
          activity: [],
          activeProgress: { summary: '正在处理中…', phase: 'working', done: 0, total: 0 },
        },
      };
    },
  });

  // Initial click before snapshot finishes loading shows loading text, not empty placeholder
  await new Promise((r) => setTimeout(r, 10));
  const cap = doc.querySelector('.rokbot-task-capsule');
  assert.ok(cap && cap.hidden === false);
  cap.click();
  const popover = doc.querySelector('.rokbot-task-popover');
  assert.match(popover.textContent, /正在加载任务详情/);
  assert.doesNotMatch(popover.textContent, /当前暂无进行中的任务/);

  // Complete with activity + stale/done task filtered out -> shows live activity newest-first and "进行中"
  mode = 'activity';
  resolveSlow?.();
  await new Promise((r) => setTimeout(r, 20));
  await ctrl.refresh();
  assert.match(cap.textContent, /执行工具: grep/);
  const actTitles = popover.querySelectorAll('.rokbot-task-drawer__activity .rokbot-task-drawer__title').map((el) => el.textContent);
  assert.deepEqual(actTitles, ['执行工具: grep', '执行工具: readFile']);
  assert.doesNotMatch(popover.textContent, /当前暂无进行中的任务/);
  assert.equal(popover.querySelector('.rokbot-task-popover__pct').textContent, '进行中');

  // Switch to running turn with empty tasks/workers/activity -> shows running row instead of empty placeholder
  mode = 'running-turn';
  await ctrl.refresh();
  assert.match(popover.textContent, /正在执行中/);
  assert.doesNotMatch(popover.textContent, /当前暂无进行中的任务/);

  ctrl.destroy();
});

test('capsule toggle hides header capsule, keeps Bot Details drawer working, and Settings switch re-enables it', async () => {
  const doc = createDomStub();
  const win = createWindowStub(doc);
  const store = new Map();
  win.localStorage = {
    getItem: (k) => (store.has(k) ? store.get(k) : null),
    setItem: (k, v) => { store.set(k, String(v)); },
  };

  const layout = doc.createElement('div');
  layout.className = 'sand-settings-layout';
  const nav = doc.createElement('nav');
  nav.className = 'sand-settings-nav';
  const genBtn = doc.createElement('button');
  genBtn.className = 'sand-settings-nav__item';
  genBtn.setAttribute('aria-controls', 'sand-settings-panel-general');
  genBtn.setAttribute('aria-current', 'page');
  genBtn.textContent = '通用';
  nav.append(genBtn);
  const panel = doc.createElement('div');
  panel.className = 'sand-settings-panel';
  const body = doc.createElement('div');
  body.className = 'sand-settings-panel__body';
  const pane = doc.createElement('div');
  pane.className = 'sand-settings-pane';
  body.append(pane);
  panel.append(body);
  layout.append(nav, panel);

  const header = doc.createElement('div');
  header.className = 'sand-chat-header';
  const row = doc.createElement('div');
  row.className = 'sand-chat-header__identity-row';
  const identity = doc.createElement('button');
  identity.className = 'sand-chat-header__identity';
  row.append(identity);
  header.append(row);
  doc.body.append(layout, header);

  const now = Date.now();
  const mutated = [];
  let tasks = [
    { key: 'T-0', title: '已结束步骤', status: 'done', updatedAtMs: now - 50_000 },
    { key: 'T-1', title: '步骤1', status: 'in_progress', updatedAtMs: now - 40_000 },
    { key: 'T-2', title: '步骤2', status: 'queued', updatedAtMs: now - 30_000 },
    { key: 'T-3', title: '步骤3', status: 'queued', updatedAtMs: now - 20_000 },
    { key: 'T-4', title: '步骤4', status: 'queued', updatedAtMs: now - 10_000 },
  ];
  let isRunning = false;

  const ctrl = tasksProactive.installTasksProactive({
    document: doc,
    window: win,
    locale: 'zh-CN',
    getViewingAgentId: () => 'busy-bot',
    listOverview: async () => ({
      items: [{
        agentId: 'busy-bot',
        isRunning,
        activeProgress: { summary: '1/5 · 步骤1', phase: 'working', done: 1, total: 5 },
        openTaskCount: tasks.filter((t) => t.status !== 'done' && t.status !== 'canceled').length,
        runningWorkerCount: 0,
      }],
    }),
    getSnapshot: async () => ({
      ok: true,
      snapshot: { agentId: 'busy-bot', isRunning, tasks, workers: [] },
    }),
    mutateTask: async (_agentId, payload) => {
      mutated.push(payload);
      if (payload?.op === 'clear_open') {
        tasks = tasks.map((t) => (t.status === 'done' || t.status === 'canceled' ? t : { ...t, status: 'canceled' }));
      }
      return { ok: true, snapshot: { agentId: 'busy-bot', isRunning, tasks, workers: [] } };
    },
    getProactiveSettings: async () => ({
      settings: { defaults: { enabled: true, personaAdapt: true, quietHours: { enabled: true } }, bots: {} },
    }),
    getProactiveHistory: async () => ({ items: [] }),
  });

  await ctrl.refresh();
  const cap = doc.querySelector('.rokbot-task-capsule');
  assert.equal(cap.hidden, false);
  // Idle Bot with in_progress task shows 待继续 instead of 推进中 and strips legacy 1/5 prefix
  assert.match(cap.textContent, /待继续/);
  assert.doesNotMatch(cap.textContent, /推进中/);
  assert.doesNotMatch(cap.textContent, /1\/5/);

  cap.click();
  const popover = doc.querySelector('.rokbot-task-popover');
  assert.equal(popover.querySelector('.rokbot-task-popover__pct').textContent, '当前 4 项');
  assert.equal(popover.querySelectorAll('.rokbot-task-drawer__item').length, 4);

  // Clicking hide button hides capsule + popover and persists preference
  const hideBtn = popover.querySelector('[data-rokbot-task-hide-capsule="1"]');
  assert.ok(hideBtn, 'hide capsule button rendered in popover footer');
  hideBtn.click();
  assert.equal(store.get('rokbot:task-capsule-enabled'), 'false');
  assert.equal(cap.hidden, true);
  assert.equal(popover.dataset.open, 'false');

  // Even when running, capsule stays hidden while disabled
  isRunning = true;
  await ctrl.refresh();
  assert.equal(cap.hidden, true);

  // Bot Details openDrawer still opens popover while keeping header capsule hidden
  ctrl.openDrawer('busy-bot');
  await new Promise((r) => setTimeout(r, 10));
  assert.equal(cap.hidden, true);
  assert.equal(popover.hidden, false);

  // Settings -> Proactive switch re-enables header capsule
  doc.querySelector('[data-rokbot-proactive-nav="1"]').click();
  await new Promise((r) => setTimeout(r, 10));
  const capSwitch = doc.querySelector('[data-rokbot-proactive-toggle="capsule"]');
  assert.ok(capSwitch);
  assert.equal(capSwitch.getAttribute('aria-checked'), 'false');
  capSwitch.click();
  assert.equal(store.get('rokbot:task-capsule-enabled'), 'true');
  assert.equal(cap.hidden, false);

  // Clear active tasks button cancels all remaining open tasks cleanly
  isRunning = false;
  cap.click();
  const clearBtn = popover.querySelector('[data-rokbot-task-clear="1"]');
  assert.ok(clearBtn);
  clearBtn.click();
  await new Promise((r) => setTimeout(r, 10));
  assert.deepEqual(mutated.at(-1), { op: 'clear_open' });
  assert.equal(cap.hidden, true, 'capsule hides automatically after clearing open tasks when idle/no run');

  ctrl.destroy();
});

test('desktop scripts replace native select/checkbox controls with official-styled components', () => {
  const botProfileSrc = fs.readFileSync(path.join(ROOT, 'mac/clients/desktop/bot-profile.cjs'), 'utf8');
  assert.doesNotMatch(botProfileSrc, /<select\b/);
  assert.match(botProfileSrc, /role="combobox"[^>]*data-bot-proactive="mode"/);
  assert.match(botProfileSrc, /role="combobox"[^>]*data-bot-proactive="style"/);
  assert.match(botProfileSrc, /role="combobox"[^>]*data-bot-proactive="quietMode"/);
  assert.match(botProfileSrc, /menu\.setAttribute\('role',\s*'listbox'\)/);

  const tasksProactiveSrc = fs.readFileSync(path.join(ROOT, 'mac/clients/desktop/tasks-proactive.cjs'), 'utf8');
  assert.doesNotMatch(tasksProactiveSrc, /createElement\('select'/);
  assert.doesNotMatch(tasksProactiveSrc, /<select\b/);
  assert.match(tasksProactiveSrc, /sel\.setAttribute\('role',\s*'combobox'\)/);
  assert.match(tasksProactiveSrc, /\.rokbot-proactive-select-menu/);

  const groupCreateSrc = fs.readFileSync(path.join(ROOT, 'mac/clients/desktop/group-create.cjs'), 'utf8');
  assert.match(groupCreateSrc, /\.rokbot-group-create__checkbox\s*\{[^}]*appearance:\s*none/s);
});

// docs/client-ux-v2.md section 15: the plain profile page for everyone but administrators.
function profileFixture(doc) {
  const chat = doc.createElement('div');
  chat.className = 'sand-chat';
  const header = doc.createElement('div');
  header.className = 'sand-chat-header';
  const identity = doc.createElement('button');
  identity.className = 'sand-chat-header__identity';
  header.append(identity);
  chat.append(header);
  const pane = doc.createElement('section');
  pane.className = 'sand-info-pane';
  pane.setAttribute('data-open', 'true');
  const inner = doc.createElement('div');
  inner.className = 'sand-info-pane__inner';
  pane.append(inner);
  doc.body.append(chat, pane);
  return { identity, inner };
}

test('bot-profile: the plain page shows the name without its title, what it can do, and sends what is missing', async () => {
  const doc = createDomStub();
  const win = createWindowStub(doc);
  const { identity, inner } = profileFixture(doc);
  const sent = [];
  const ui = botProfile.installBotProfile({
    document: doc,
    window: win,
    locale: 'zh-CN',
    storage: { getItem: () => null },
    getViewingAgentId: () => 'bot-plain',
    getAgent: async () => ({ agent: { id: 'bot-plain', name: '老张-PA', title: '运营', description: '1. 做海报\n2. 写文案。' } }),
    sendMessage: (id, text) => { sent.push([id, text]); return true; },
  });
  identity.click();
  await new Promise(r => setTimeout(r, 15));
  const root = inner.querySelector('.rokbot-bot-details');
  assert.equal(root.dataset.mode, 'simple', 'not known to be an administrator: the plain page');
  assert.equal(inner.querySelector('.rokbot-bot-details__name').textContent, '老张');
  assert.deepEqual(inner.querySelector('[data-bot-duties]').children.map(li => li.textContent), ['做海报', '写文案']);
  assert.equal(inner.querySelector('[data-bot-duties-empty]').hidden, true);
  assert.equal(inner.querySelector('[data-bot-learning]').hidden, true, 'it has a position: not learning');
  const form = inner.querySelector('[data-bot-missing]');
  const input = form.querySelector('input');
  input.value = '  会做 PPT ';
  form.dispatchEvent({ type: 'submit' });
  assert.deepEqual(sent, [['bot-plain', '还缺：会做 PPT']]);
  assert.equal(input.value, '');
  assert.equal(inner.querySelector('[data-bot-missing-status]').textContent, '已经告诉它了');
  form.dispatchEvent({ type: 'submit' });
  assert.equal(sent.length, 1, 'nothing typed: nothing sent');
  ui.destroy();
});

test('bot-profile: the whole page for administrators or when the Host turns it on; learning and empty duties on the plain one', async () => {
  for (const [setup, expected] of [
    [doc => doc.documentElement.setAttribute('data-rokbot-ux-profile', 'full'), 'full'],
    [doc => doc.documentElement.setAttribute('data-rokbot-ux-profile', 'simple'), 'simple'],
    [() => ({ 'rokbot.account.v1': '{"admin":true}' }), 'full'],
    [() => ({ 'rokbot.interface.v1': '{"show":{"fullProfile":true}}' }), 'full'],
    [() => ({ 'rokbot.account.v1': '{"admin":false}' }), 'simple'],
  ]) {
    const doc = createDomStub();
    const win = createWindowStub(doc);
    const { identity, inner } = profileFixture(doc);
    const saved = setup(doc) ?? {};
    const ui = botProfile.installBotProfile({
      document: doc,
      window: win,
      locale: 'zh-CN',
      storage: { getItem: key => saved[key] ?? null },
      getViewingAgentId: () => 'bot-new',
      getAgent: async () => ({ agent: { id: 'bot-new', name: '新学徒', createdAt: Date.now() - 60_000 } }),
    });
    identity.click();
    await new Promise(r => setTimeout(r, 15));
    assert.equal(inner.querySelector('.rokbot-bot-details').dataset.mode, expected, JSON.stringify(saved));
    if (expected === 'simple') {
      assert.equal(inner.querySelector('[data-bot-learning]').hidden, false);
      assert.equal(inner.querySelector('[data-bot-duties-empty]').hidden, false);
      assert.equal(inner.querySelector('[data-bot-duties-empty]').textContent, '还在学，学完会列在这里');
    }
    ui.destroy();
  }
});

test('bot-profile: the plain page hides the rest by CSS only, in words people need not learn', () => {
  const src = fs.readFileSync(path.join(ROOT, 'mac/clients/desktop/bot-profile.cjs'), 'utf8');
  assert.match(src, /\[data-mode="simple"\] \[data-bot-full\]/);
  for (const action of ['edit', 'model', 'usage', 'tasks', 'routines', 'library', 'computer', 'settings']) {
    assert.ok(new RegExp(`data-bot-full=""[^>]*data-bot-action="${action}"|<div class="rokbot-bot-details__section" data-bot-full="">[\\s\\S]*?data-bot-action="${action}"`).test(src), action);
  }
  const ux = require('../clients/desktop/apprentice-ux.cjs');
  const keys = ['simpleDetails', 'learning', 'canDo', 'canDoEmpty', 'missingLabel', 'missingPlaceholder', 'missingSend', 'missingSent', 'missingFailed', 'missingDraft', 'missingMessage'];
  for (const language of ['zh', 'en']) {
    for (const key of keys) {
      const value = botProfile.STRINGS[language][key];
      const text = typeof value === 'function' ? value('x') : value;
      assert.ok(text, `${language} ${key}`);
      for (const word of ux.BANNED_WORDS) assert.ok(!text.toLowerCase().includes(word.toLowerCase()), `${language} ${key}: "${text}" contains "${word}"`);
    }
  }
  assert.equal(botProfile.STRINGS.zh.canDo, '我会做的事');
  assert.equal(botProfile.STRINGS.zh.missingSend, '发给它');
  assert.equal(botProfile.missingMessage('a\n b'), '还缺：a b');
  assert.equal(botProfile.missingMessage('   '), '');
});

test('bot-profile: "还缺" goes through the chat box like the job chips, never over an unsent draft or into another conversation', async () => {
  const doc = createDomStub();
  const win = createWindowStub(doc);
  const { identity, inner } = profileFixture(doc);
  const main = doc.createElement('main');
  main.className = 'sand-chat';
  const promptForm = doc.createElement('form');
  promptForm.className = 'sand-prompt-form';
  const box = doc.createElement('textarea');
  promptForm.append(box);
  main.append(promptForm);
  doc.body.append(main);
  const calls = [];
  const saved = globalThis.RokBotComposerAssist;
  globalThis.RokBotComposerAssist = { sendSuggestionText: (form, input, text) => { calls.push([form, input, text]); return true; } };
  let viewing = 'bot-a';
  try {
    const ui = botProfile.installBotProfile({
      document: doc, window: win, locale: 'zh-CN', storage: { getItem: () => null },
      getViewingAgentId: () => viewing,
      getAgent: async () => ({ agent: { id: 'bot-a', name: '小林', title: '文员' } }),
    });
    identity.click();
    await new Promise(r => setTimeout(r, 15));
    const form = inner.querySelector('[data-bot-missing]');
    const input = form.querySelector('input');
    const status = inner.querySelector('[data-bot-missing-status]');
    box.value = '写了一半';
    input.value = '会做表格';
    form.dispatchEvent({ type: 'submit' });
    assert.equal(calls.length, 0);
    assert.equal(input.value, '会做表格', 'kept for another try');
    assert.equal(status.textContent, '对话框里还有没发的字，先发出去或清空再试');
    box.value = '';
    form.dispatchEvent({ type: 'submit' });
    assert.deepEqual(calls.map(call => call[2]), ['还缺：会做表格']);
    assert.equal(calls[0][0], promptForm);
    assert.equal(status.textContent, '已经告诉它了');
    viewing = 'bot-b';
    input.value = '会做表格';
    form.dispatchEvent({ type: 'submit' });
    assert.equal(calls.length, 1, 'another conversation on screen: not sent');
    ui.destroy();
  } finally {
    if (saved === undefined) delete globalThis.RokBotComposerAssist; else globalThis.RokBotComposerAssist = saved;
  }
});
