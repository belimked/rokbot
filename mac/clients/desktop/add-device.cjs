// 「添加新设备」 in the account menu, for the desktop apps and the Web client (docs/client-ux-v2.md §18).
// A signed-in person makes a one-time pairing code for their own account and types it, with the
// server address, on the new computer or phone. The Host decides who may and for which account
// (host/server/device-self-pairing.mjs); this only shows its answers.
//
// Loaded like apprentice-ux.cjs (which puts the entry in the menu and calls into this):
//   - desktop: required by apprentice-ux.cjs in the preload, asking through rokbot-local:ux;
//   - Web: packaged as client/desktop/add-device.js, imported by bridge.js before apprentice-ux.js
//     (globalThis.RokBotAddDevice).
// Requests (add-device-bridge.mjs through ux-bridge.mjs): add-device-available, add-device-create,
// add-device-status. An older Host or the administrator's switch off: no entry, nothing else.
// The dialog keeps its keys to itself, so nothing typed or copied in it reaches the chat.
(function (root, factory) {
  const api = factory();
  if (typeof module === 'object' && module && module.exports) module.exports = api;
  if (root && typeof root === 'object') root.RokBotAddDevice = api;
})(typeof globalThis !== 'undefined' ? globalThis : this, function () {
  'use strict';

  const TEXT = Object.freeze({
    zh: Object.freeze({
      'menu': '添加新设备',
      'title': '添加新设备',
      'server': '服务地址',
      'web': '网页版地址',
      'code': '配对码',
      'left': '还剩 {time}',
      'valid': '{minutes} 分钟内有效，只能用一次',
      'how': '在新设备上打开 RokBot，填上面的地址和配对码。',
      'warn': '不要把配对码发给别人，拿到的人能登录你的账号。',
      'copy': '复制',
      'copied': '已复制',
      'copyFailed': '没有复制上，请照着屏幕填写',
      'regenerate': '重新生成',
      'close': '关闭',
      'loading': '正在生成配对码…',
      'expired': '已过期，请重新生成',
      'used': '新设备已连上',
      'failed': '没有生成出来，请稍后再试',
      'tooMany': '生成太频繁了，请过几分钟再试',
      'off': '管理员已关闭这个功能',
    }),
    en: Object.freeze({
      'menu': 'Add a new device',
      'title': 'Add a new device',
      'server': 'Server address',
      'web': 'Web address',
      'code': 'Pairing code',
      'left': '{time} left',
      'valid': 'Valid for {minutes} minutes, one use only',
      'how': 'On the new device, open RokBot and enter the address and pairing code above.',
      'warn': 'Do not send this code to anyone: whoever has it can sign in to your account.',
      'copy': 'Copy',
      'copied': 'Copied',
      'copyFailed': 'That was not copied. Type it from the screen instead.',
      'regenerate': 'Generate again',
      'close': 'Close',
      'loading': 'Making a pairing code…',
      'expired': 'Expired. Generate a new one.',
      'used': 'The new device is connected.',
      'failed': 'No code was made. Try again later.',
      'tooMany': 'Too many codes in a short time. Try again in a few minutes.',
      'off': 'Your administrator turned this off.',
    }),
  });
  // While the dialog is open and the code waits: how often the Host is asked whether it was used.
  const POLL_MS = 3000;
  // How long a known answer to "is it there" holds before the menu asks again.
  const AVAILABLE_FRESH_MS = 60_000;
  const STYLE_ATTR = 'data-rokbot-add-device-style';

  const fill = (words, vars) => String(words).replace(/\{(\w+)\}/g, (match, name) => (vars && name in vars ? String(vars[name]) : match));
  function textOf(zh, key, vars) { return fill((zh ? TEXT.zh : TEXT.en)[key] ?? TEXT.en[key] ?? key, vars); }

  /** "4:59" for what is left; 0 and less is "0:00". */
  function formatLeft(ms) {
    const seconds = Math.max(0, Math.ceil(ms / 1000));
    return `${Math.floor(seconds / 60)}:${String(seconds % 60).padStart(2, '0')}`;
  }

  /** What 「复制」 puts on the clipboard: the addresses and the code, one per line. */
  function copyText(code, zh) {
    if (!code?.pairingKey) return '';
    return [code.serverUrl && `${textOf(zh, 'server')}: ${code.serverUrl}`, code.webUrl && `${textOf(zh, 'web')}: ${code.webUrl}`,
      `${textOf(zh, 'code')}: ${code.pairingKey}`].filter(Boolean).join('\n');
  }

  const CSS = `
[data-rokbot-add-device] { cursor: pointer; }
[data-rokbot-add-device]:hover, [data-rokbot-add-device]:focus-visible { background: var(--sand-bg-hover, rgba(28, 28, 28, .06)); outline: none; }
.rokbot-add-device__mark { display: inline-flex; align-items: center; justify-content: center; }
.rokbot-add-device { width: min(440px, 100%); }
.rokbot-add-device .rokbot-ux-dialog__body { display: flex; flex-direction: column; gap: 14px; padding: 4px 22px 20px; }
.rokbot-add-device__fields { display: grid; grid-template-columns: auto 1fr; gap: 6px 12px; margin: 0; font-size: 13px; line-height: 19px; }
.rokbot-add-device__fields dt { color: var(--sand-text-secondary, rgba(28, 28, 28, .68)); white-space: nowrap; }
.rokbot-add-device__fields dd { margin: 0; min-width: 0; max-height: 80px; overflow: auto; overflow-wrap: anywhere; user-select: text; font-variant-numeric: tabular-nums; }
.rokbot-add-device__code {
  display: flex; align-items: center; justify-content: center; min-height: 72px; border-radius: 12px; background: var(--sand-bg-secondary, rgba(28, 28, 28, .04));
  font: 600 34px/1 ui-monospace, SFMono-Regular, Menlo, Consolas, monospace; letter-spacing: .28em; text-indent: .28em; user-select: all; font-variant-numeric: tabular-nums;
}
.rokbot-add-device__code[data-state="expired"], .rokbot-add-device__code[data-state="used"] { color: var(--sand-text-tertiary, rgba(28, 28, 28, .4)); text-decoration: line-through; }
.rokbot-add-device__code[data-state="loading"] { font-size: 14px; font-weight: 400; letter-spacing: 0; text-indent: 0; color: var(--sand-text-secondary, rgba(28, 28, 28, .68)); }
.rokbot-add-device__status { margin: -6px 0 0; font-size: 13px; line-height: 19px; text-align: center; color: var(--sand-text-secondary, rgba(28, 28, 28, .68)); font-variant-numeric: tabular-nums; }
.rokbot-add-device__status[data-tone="done"] { color: var(--sand-text-primary, #1c1c1c); font-weight: 600; }
.rokbot-add-device__status[data-tone="bad"] { color: var(--sand-text-danger-primary, #cd2834); }
.rokbot-add-device__how { margin: 0; font-size: 13px; line-height: 19px; }
.rokbot-add-device__warn { margin: 0; padding: 8px 10px; border-radius: 8px; font-size: 12px; line-height: 18px;
  background: rgba(245, 158, 11, .14); color: var(--sand-text-primary, #1c1c1c); }
.rokbot-add-device__actions { display: flex; justify-content: flex-end; gap: 8px; }
.rokbot-add-device__actions .rokbot-ux-button { min-width: 72px; height: 36px; padding: 0 14px; }
`;

  const svg = body => `<svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">${body}</svg>`;
  const ICON = svg('<rect x="3" y="4" width="13" height="10" rx="1.5"/><path d="M7 18h5M9.5 14v4"/><path d="M19 13v6M16 16h6"/>');
  const ICON_CLOSE = svg('<path d="M6 6l12 12M18 6L6 18"/>');
  const KEY_EVENTS = ['keydown', 'keyup', 'keypress', 'beforeinput', 'input', 'paste', 'copy', 'cut'];

  /**
   * `zh()`: whether the interface is in Chinese now. `layer(node)`: puts the dialog where the
   * client's other dialogs go (apprentice-ux.cjs). `onChange()`: the menu should be drawn again.
   */
  function createAddDevice({ document: doc, window: win, call, zh = () => true, layer = node => (doc.body ?? doc.documentElement).appendChild(node),
    onChange = () => {}, now = () => Date.now() } = {}) {
    let destroyed = false;
    let offer = null;             // { available, serverUrl, webUrl } of the Host, null until asked
    let offerAt = 0, offerLoading = null;
    let open = null;              // the dialog while it is shown
    const timers = new Set();
    const later = (fn, ms) => { const id = (win?.setTimeout ?? setTimeout)(() => { timers.delete(id); if (!destroyed) fn(); }, ms); timers.add(id); return id; };
    const clear = id => { if (id !== null && id !== undefined) { (win?.clearTimeout ?? clearTimeout)(id); timers.delete(id); } };
    const text = (key, vars) => textOf(zh(), key, vars);
    const el = (tag, className, content) => {
      const node = doc.createElement(tag);
      if (className) node.className = className;
      if (content !== undefined) node.textContent = content;
      return node;
    };
    const setText = (node, value) => { if (node && node.textContent !== value) node.textContent = value; };
    const ownText = node => [...node.childNodes].filter(child => child.nodeType === 3).map(child => child.nodeValue).join('').trim();

    if (!doc.querySelector?.(`style[${STYLE_ATTR}]`)) {
      const style = doc.createElement('style');
      style.setAttribute(STYLE_ATTR, '1');
      style.textContent = CSS;
      (doc.head || doc.documentElement)?.appendChild?.(style);
    }

    function load() {
      if (destroyed) return Promise.resolve();
      if (offerLoading) return offerLoading;
      offerAt = now();
      offerLoading = Promise.resolve().then(() => call('add-device-available')).then(reply => {
        offer = reply?.available === true ? { available: true, serverUrl: reply.serverUrl ?? null, webUrl: reply.webUrl ?? null } : { available: false };
      }, () => { offer = offer ?? null; }).finally(() => { offerLoading = null; onChange(); });
      return offerLoading;
    }
    const available = () => offer?.available === true;

    // ---- the entry in the account menu: a copy of the official Settings row ----

    function menuItem(settings) {
      const entry = settings.cloneNode(true);
      for (const node of [entry, ...entry.querySelectorAll('*')]) {
        for (const name of ['id', 'data-highlighted', 'aria-describedby', 'aria-labelledby', 'aria-keyshortcuts', 'data-rokbot-ux-hidden']) node.removeAttribute?.(name);
      }
      entry.setAttribute('data-rokbot-add-device', '');
      entry.setAttribute('tabindex', '-1');
      entry.setAttribute('aria-haspopup', 'dialog');
      const icon = entry.querySelector('[data-icon-name]');
      const mark = el('span', `rokbot-add-device__mark ${icon?.getAttribute('class') ?? ''}`.trim());
      mark.setAttribute('data-icon-name', 'rokbot-add-device');
      mark.setAttribute('aria-hidden', 'true');
      mark.innerHTML = ICON;
      if (icon) icon.replaceWith(mark);
      // The first words are the label; anything after them (a shortcut) goes.
      const words = [...entry.querySelectorAll('*')].filter(node => !node.closest('[data-icon-name]') && ownText(node));
      const label = words.shift() ?? entry.appendChild(el('span'));
      for (const node of words) node.remove();
      label.classList.add('rokbot-add-device__label');
      const run = event => { event.preventDefault(); event.stopPropagation(); openFrom(entry); };
      entry.addEventListener('click', run);
      entry.addEventListener('keydown', event => { if (event.key === 'Enter' || event.key === ' ') run(event); });
      return entry;
    }

    /** Right above 「我要反馈/吐槽」 when it is there, else right above Settings. */
    function syncItem(popup, settings) {
      if (destroyed || !popup) return;
      if (now() - offerAt > AVAILABLE_FRESH_MS) void load();
      let entry = popup.querySelector('[data-rokbot-add-device]');
      if (!available() || !settings?.parentNode) { entry?.remove(); return; }
      if (!entry) entry = menuItem(settings);
      const feedback = popup.querySelector('[data-rokbot-ux-feedback]');
      const next = feedback?.parentNode === settings.parentNode ? feedback : settings;
      if (entry.nextElementSibling !== next || entry.parentNode !== next.parentNode) next.parentNode.insertBefore(entry, next);
      setText(entry.querySelector('.rokbot-add-device__label'), text('menu'));
    }

    function openFrom(entry) {
      const popup = entry?.closest?.('[role="menu"]');
      // The official menu closes (as for Feedback); focus comes back to the account button afterwards.
      popup?.dispatchEvent?.(new (win?.KeyboardEvent ?? KeyboardEvent)('keydown', { key: 'Escape', bubbles: true, cancelable: true }));
      const back = doc.querySelector('.sand-agents-sidebar [data-sidebar-account] button, .sand-agents-sidebar .sand-agents-sidebar__account button');
      openDialog(back);
    }

    // ---- the dialog ----

    function close() {
      if (!open) return;
      const { veil, back, onFocus } = open;
      clear(open.tick); clear(open.poll); clear(open.copiedTimer);
      open.token = null;
      open = null;
      doc.removeEventListener('focusin', onFocus, true);
      veil.remove();
      if (back?.isConnected) back.focus?.();
    }

    function openDialog(back = null) {
      close();
      const veil = el('div', 'rokbot-ux-veil');
      const box = el('div', 'rokbot-ux-dialog rokbot-add-device');
      box.setAttribute('role', 'dialog');
      box.setAttribute('aria-modal', 'true');
      box.setAttribute('aria-labelledby', 'rokbot-add-device-title');
      box.setAttribute('aria-describedby', 'rokbot-add-device-warn');
      const head = el('div', 'rokbot-ux-dialog__head');
      const title = el('h2', 'rokbot-ux-dialog__title', text('title'));
      title.id = 'rokbot-add-device-title';
      const x = el('button', 'rokbot-ux-icon-button');
      x.type = 'button';
      x.setAttribute('aria-label', text('close'));
      x.setAttribute('data-part', 'x');
      x.innerHTML = ICON_CLOSE;
      x.addEventListener('click', close);
      head.append(title, x);

      const body = el('div', 'rokbot-ux-dialog__body');
      const fields = el('dl', 'rokbot-add-device__fields');
      const code = el('div', 'rokbot-add-device__code');
      code.setAttribute('data-part', 'code');
      const status = el('p', 'rokbot-add-device__status');
      status.setAttribute('data-part', 'status');
      const live = el('p');
      live.setAttribute('role', 'status');
      live.setAttribute('aria-live', 'polite');
      live.style.cssText = 'position:absolute;width:1px;height:1px;margin:-1px;overflow:hidden;clip:rect(0 0 0 0);white-space:nowrap;';
      const how = el('p', 'rokbot-add-device__how', text('how'));
      const warn = el('p', 'rokbot-add-device__warn', text('warn'));
      warn.id = 'rokbot-add-device-warn';
      const actions = el('div', 'rokbot-add-device__actions');
      const button = (key, part, primary = false) => {
        const node = el('button', 'rokbot-ux-button', text(key));
        node.type = 'button';
        node.setAttribute('data-part', part);
        if (primary) node.dataset.kind = 'primary';
        return node;
      };
      const closeButton = button('close', 'close'), again = button('regenerate', 'regenerate'), copy = button('copy', 'copy', true);
      closeButton.addEventListener('click', close);
      again.addEventListener('click', () => void generate());
      copy.addEventListener('click', () => void copyCode());
      actions.append(closeButton, again, copy);
      body.append(fields, code, status, how, warn, actions, live);
      box.append(head, body);
      veil.append(box);

      veil.addEventListener('mousedown', event => { if (event.target === veil) close(); });
      veil.addEventListener('keydown', event => {
        if (event.key === 'Escape') { event.preventDefault(); close(); }
        else if (event.key === 'Tab') {
          // Keyboard focus goes round inside the dialog.
          const stops = [...box.querySelectorAll('button:not([disabled])')], first = stops[0], last = stops.at(-1);
          const at = stops.indexOf(doc.activeElement);
          if (event.shiftKey && (at <= 0)) { event.preventDefault(); last?.focus(); }
          else if (!event.shiftKey && (at === -1 || doc.activeElement === last)) { event.preventDefault(); first?.focus(); }
        }
      });
      // Nothing typed, pasted or copied in here reaches the official interface (and the chat input).
      for (const type of KEY_EVENTS) veil.addEventListener(type, event => event.stopPropagation());
      // The official menu gives focus back to its button once it has closed: it stays in the dialog.
      const onFocus = event => {
        if (!open || box.contains(event.target)) return;
        event.stopPropagation?.();
        (box.querySelector('[data-part="copy"]:not([disabled])') ?? x).focus();
      };
      doc.addEventListener('focusin', onFocus, true);
      layer(veil);
      open = { veil, box, back, onFocus, fields, code, status, live, copy, again, state: 'loading', key: null, deadline: 0, tick: null, poll: null,
        copiedTimer: null, copied: '', token: null, minutes: 5 };
      render();
      x.focus();
      void generate();
    }

    function announce(words) { if (open) setText(open.live, words); }

    function render() {
      if (!open) return;
      const { fields, code, status, copy, again, state } = open;
      const shown = open.key ?? offer;
      // The addresses: the client's, then the Web client's; a line only when there is one.
      const rows = [['server', shown?.serverUrl], ['web', shown?.webUrl]].filter(([, value]) => value);
      const signature = JSON.stringify(rows) + (zh() ? 'zh' : 'en');
      if (fields.dataset.signature !== signature) {
        fields.dataset.signature = signature;
        fields.replaceChildren(...rows.flatMap(([key, value]) => {
          const dd = el('dd', '', value);
          dd.setAttribute('data-part', key);
          return [el('dt', '', text(key)), dd];
        }));
        fields.hidden = rows.length === 0;
      }
      code.setAttribute('data-state', state);
      if (state === 'loading') { setText(code, text('loading')); code.removeAttribute('aria-label'); }
      else if (open.key?.pairingKey && state !== 'failed') {
        setText(code, open.key.pairingKey);
        // Read out one character at a time.
        code.setAttribute('aria-label', `${text('code')}: ${[...open.key.pairingKey].join(' ')}`);
      } else { setText(code, '—'); code.removeAttribute('aria-label'); }
      let words = '', tone = null;
      if (state === 'pending') words = `${text('left', { time: formatLeft(open.deadline - now()) })} · ${text('valid', { minutes: open.minutes })}`;
      else if (state === 'expired') { words = text('expired'); tone = 'bad'; }
      else if (state === 'used') { words = text('used'); tone = 'done'; }
      else if (state === 'failed') { words = open.failure || text('failed'); tone = 'bad'; }
      setText(status, words);
      if (tone) status.setAttribute('data-tone', tone); else status.removeAttribute('data-tone');
      status.hidden = !words;
      copy.disabled = state !== 'pending';
      setText(copy, text(open.copied === 'ok' ? 'copied' : 'copy'));
      again.disabled = state === 'loading' || state === 'off';
    }

    async function generate() {
      if (!open || open.state === 'loading' && open.token) return;
      const mine = {};
      open.token = mine;
      clear(open.tick); clear(open.poll);
      open.state = 'loading'; open.key = null; open.copied = ''; open.failure = '';
      render();
      let reply = null;
      try { reply = await call('add-device-create', {}); } catch { reply = { available: true, failed: 'other' }; }
      if (!open || open.token !== mine) return;
      open.token = null;
      if (reply?.available === false) {
        // The switch went off (or the Host lost this): the entry goes from the menu too.
        offer = { available: false }; onChange();
        open.state = 'failed'; open.failure = text('off');
      } else if (reply?.failed || !reply?.pairingKey) {
        open.state = 'failed';
        open.failure = reply?.failed === 'too-many' ? (zh() && reply.message ? reply.message : text('tooMany')) : text('failed');
      } else {
        open.key = reply;
        open.state = 'pending';
        open.deadline = now() + reply.ttlSeconds * 1000;
        open.minutes = Math.max(1, Math.round(reply.ttlSeconds / 60));
        if (reply.serverUrl || reply.webUrl) offer = { ...(offer ?? {}), available: true, serverUrl: reply.serverUrl ?? null, webUrl: reply.webUrl ?? null };
        tick(); schedulePoll();
      }
      announce(open.state === 'failed' ? open.failure : '');
      render();
      // Focus on 「复制」 once there is something to copy; on 「重新生成」 when nothing came.
      if (open.state === 'pending' && (open.box.contains(doc.activeElement) || !doc.activeElement || doc.activeElement === doc.body)) open.copy.focus();
      else if (open.state === 'failed' && !open.box.contains(doc.activeElement)) open.again.focus();
    }

    function tick() {
      if (!open || open.state !== 'pending') return;
      if (now() >= open.deadline) { finish('expired'); return; }
      render();
      open.tick = later(tick, ((open.deadline - now()) % 1000 || 1000) + 5);
    }

    function schedulePoll() {
      if (!open || open.state !== 'pending') return;
      open.poll = later(async () => {
        if (!open || open.state !== 'pending' || !open.key) return;
        const asked = open.key;
        let reply = null;
        try { reply = await call('add-device-status', { id: asked.id }); } catch {}
        if (!open || open.key !== asked || open.state !== 'pending') return;
        if (reply?.status === 'used' || reply?.status === 'expired') finish(reply.status);
        else schedulePoll();
      }, POLL_MS);
    }

    function finish(state) {
      if (!open) return;
      clear(open.tick); clear(open.poll);
      open.state = state;
      announce(text(state));
      render();
      // 「重新生成」 is what is left to do; 「复制」 is off now and would drop the focus.
      if (doc.activeElement === open.copy || !open.box.contains(doc.activeElement)) open.again.focus();
    }

    async function copyCode() {
      if (!open || open.state !== 'pending') return;
      const words = copyText(open.key, zh());
      let ok = false;
      try { await win?.navigator?.clipboard?.writeText?.(words); ok = typeof win?.navigator?.clipboard?.writeText === 'function'; } catch {}
      if (!ok) {
        // Without the clipboard API (an http address): the old way, from a field inside the dialog.
        const field = el('textarea');
        field.value = words;
        field.setAttribute('readonly', '');
        field.style.cssText = 'position:fixed;top:0;left:0;width:1px;height:1px;opacity:0;';
        open.box.appendChild(field);
        try { field.select(); ok = doc.execCommand?.('copy') === true; } catch {}
        field.remove();
        open.copy.focus();
      }
      if (!open) return;
      open.copied = ok ? 'ok' : '';
      announce(text(ok ? 'copied' : 'copyFailed'));
      render();
      clear(open.copiedTimer);
      open.copiedTimer = later(() => { if (open) { open.copied = ''; render(); } }, 2000);
    }

    return {
      load,
      syncItem,
      get available() { return available(); },
      get isOpen() { return Boolean(open); },
      open: openDialog,
      close,
      destroy() {
        destroyed = true;
        close();
        for (const id of timers) (win?.clearTimeout ?? clearTimeout)(id);
        timers.clear();
        for (const node of doc.querySelectorAll('[data-rokbot-add-device]')) node.remove();
      },
    };
  }

  return { TEXT, POLL_MS, AVAILABLE_FRESH_MS, textOf, formatLeft, copyText, createAddDevice };
});
