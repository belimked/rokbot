// The page of an HTML attachment preview: response headers, charset and the key bridge script.
// Used by the desktop client's sand-html-preview:// handler (mac/clients/desktop/html-preview.mjs)
// and by the Host's web route (host/server/html-preview.mjs). host/clients/shared/ holds a byte
// identical copy for the Host image; mac/tests/desktop-html-preview.test.mjs checks they match.
//
// The original renderer frames the page in <iframe sandbox="allow-scripts">. The CSP below repeats
// that sandbox (so the page has an opaque origin even when opened on its own), allows inline
// scripts and styles only, and blocks every network request.
//
// Keys: a frame keeps the keyboard to itself, so the app's own shortcuts stop working once the
// page has focus. The renderer offers a MessagePort handshake for this (message types below) and
// publishes the chords it wants back; previewKeyBridge answers it from inside the page. Escape is
// not one of those chords, but it is what closes the full-screen viewer, so the page also tells
// its parent about an Escape it did not handle itself (workspace-keys.cjs passes it on).

export const HTML_PREVIEW_MAX_BYTES = 25 * 1024 * 1024;
export const HTML_PREVIEW_NAME = /\.html?$/i;

export const HTML_PREVIEW_CSP = [
  "default-src 'none'", "script-src 'unsafe-inline'", "style-src 'unsafe-inline'", 'img-src data: blob:',
  'media-src data: blob:', 'font-src data:', "connect-src 'none'", "worker-src 'none'", "child-src 'none'",
  "frame-src 'none'", "object-src 'none'", "base-uri 'none'", "form-action 'none'", 'sandbox allow-scripts',
].join('; ');

export const HTML_PREVIEW_HEADERS = Object.freeze({ 'content-security-policy': HTML_PREVIEW_CSP,
  'referrer-policy': 'no-referrer', 'x-content-type-options': 'nosniff' });

/** Message types of the renderer's preview handshake, plus RokBot's own Escape notice. */
export const PREVIEW_MESSAGES = Object.freeze({
  port: 'sand-html-preview-shortcut-port',
  chords: 'sand-html-preview-shortcuts',
  shortcut: 'sand-html-preview-shortcut',
  escape: 'rokbot-html-preview-escape',
});

const UTF8_BOM = [0xef, 0xbb, 0xbf];
const startsWith = (bytes, prefix) => prefix.every((value, index) => bytes[index] === value);
/** 'utf-16le' / 'utf-16be' for a UTF-16 byte order mark, else null. */
function utf16(bytes) {
  if (bytes[0] === 0xff && bytes[1] === 0xfe) return 'utf-16le';
  if (bytes[0] === 0xfe && bytes[1] === 0xff) return 'utf-16be';
  return null;
}

/** The charset a page declares in a <meta> within the first 1024 bytes (the HTML prescan window). */
export function declaredCharset(bytes) {
  const head = Buffer.from(bytes.subarray(0, 1024)).toString('latin1');
  for (const [tag] of head.matchAll(/<meta\b[^>]*>/gi)) {
    const label = /charset\s*=\s*["']?\s*([A-Za-z0-9._:-]{1,40})/i.exec(tag)?.[1]?.toLowerCase();
    if (!label) continue;
    // HTML: a <meta> naming UTF-16 means UTF-8, x-user-defined means windows-1252.
    if (/^(utf-16|unicode)/.test(label)) return 'utf-8';
    return label === 'x-user-defined' ? 'windows-1252' : label;
  }
  return null;
}

/**
 * The Content-Type of a page. A byte order mark decides by itself; otherwise the header names the
 * charset the page declares (the key script inserted ahead of it may push its <meta> out of the
 * 1024-byte prescan window), or UTF-8 when it declares none.
 */
export function htmlContentType(bytes) {
  if (startsWith(bytes, UTF8_BOM) || utf16(bytes)) return 'text/html';
  return `text/html; charset=${declaredCharset(bytes) ?? 'utf-8'}`;
}

const escapeHtml = text => String(text).replace(/[&<>"']/g, c => `&#${c.charCodeAt(0)};`);
/** A short page shown in the frame instead of a blank one. */
export function previewNoticeHtml(text) {
  return `<!doctype html><meta charset="utf-8"><body style="font:14px system-ui,sans-serif;padding:32px;color:#888">${escapeHtml(text)}</body>`;
}

/**
 * Runs inside the previewed page, ahead of its own scripts. Everything it relies on later is taken
 * now, so the page cannot redirect it by replacing prototypes; the port stays in this closure, so
 * the page cannot send through it.
 */
export function previewKeyBridge(types) {
  const parentWindow = window.parent;
  if (!parentWindow || parentWindow === window || typeof MessageChannel !== 'function') return;
  const call = Reflect.apply;
  const getter = (proto, name) => {
    const get = Object.getOwnPropertyDescriptor(proto, name).get;
    return target => call(get, target, []);
  };
  const keyboard = KeyboardEvent.prototype;
  const read = {
    key: getter(keyboard, 'key'), code: getter(keyboard, 'code'), meta: getter(keyboard, 'metaKey'),
    ctrl: getter(keyboard, 'ctrlKey'), alt: getter(keyboard, 'altKey'), shift: getter(keyboard, 'shiftKey'),
    composing: getter(keyboard, 'isComposing'), handled: getter(Event.prototype, 'defaultPrevented'),
  };
  const isArray = Array.isArray, preventDefault = Event.prototype.preventDefault;
  const sendOnPort = MessagePort.prototype.postMessage;
  const lower = String.prototype.toLowerCase, replace = String.prototype.replace;
  const listen = EventTarget.prototype.addEventListener;
  const channel = new MessageChannel(), port = channel.port1;
  let wanted = [];
  port.onmessage = event => {
    const data = event.data;
    if (!data || data.type !== types.chords || !isArray(data.chords)) return;
    const next = [];
    for (let i = 0; i < data.chords.length; i++) {
      const chord = data.chords[i];
      if (chord && typeof chord.key === 'string')
        next[next.length] = { key: chord.key, meta: chord.meta === true, ctrl: chord.ctrl === true, alt: chord.alt === true, shift: chord.shift === true };
    }
    wanted = next;
  };
  // Chords name keys by position, like the renderer: KeyC -> c, Digit1 -> 1, Escape -> escape.
  const chordKey = code => call(replace, call(lower, String(code), []), [/^(?:key|digit|numpad)/, '']);
  call(listen, window, ['keydown', event => {
    if (event.isTrusted !== true || read.composing(event)) return;
    const pressed = { type: types.shortcut, key: read.key(event), code: read.code(event), metaKey: read.meta(event),
      ctrlKey: read.ctrl(event), altKey: read.alt(event), shiftKey: read.shift(event) };
    const key = chordKey(pressed.code);
    for (let i = 0; i < wanted.length; i++) {
      const chord = wanted[i];
      if (chord.key === key && chord.meta === pressed.metaKey && chord.ctrl === pressed.ctrlKey
        && chord.alt === pressed.altKey && chord.shift === pressed.shiftKey) {
        call(preventDefault, event, []);
        call(sendOnPort, port, [pressed]);
        return;
      }
    }
  }, true]);
  // Bubbling, so the page's own handlers come first: an Escape that closed something in the page stays there.
  call(listen, window, ['keydown', event => {
    if (event.isTrusted !== true || read.handled(event) || read.composing(event) || read.key(event) !== 'Escape') return;
    if (read.meta(event) || read.ctrl(event) || read.alt(event) || read.shift(event)) return;
    parentWindow.postMessage({ type: types.escape }, '*');
  }, false]);
  parentWindow.postMessage({ type: types.port }, '*', [channel.port2]);
}

export const PREVIEW_KEY_SCRIPT = `<script>(${previewKeyBridge})(${JSON.stringify(PREVIEW_MESSAGES)});</script>`;

// Leading whitespace, comments and XML declarations, then the doctype. The script goes right after
// the doctype (before it, the page would fall into quirks mode) and before anything of the page.
const LEADING_DOCTYPE = /^(?:[\t\n\f\r ]+|<!--[\s\S]*?-->|<\?[^>]*>)*<!doctype\b[^>]*>/i;
const SCAN_CHARS = 64 * 1024;

/** The page with the key script inserted, in the page's own encoding (UTF-8 compatible or UTF-16). */
export function withPreviewKeys(bytes) {
  const page = Buffer.from(bytes.buffer, bytes.byteOffset, bytes.length);
  const wide = utf16(page);
  if (wide) {
    const body = page.subarray(2, 2 + SCAN_CHARS * 2);
    const head = new TextDecoder(wide).decode(body.subarray(0, body.length & ~1));
    const at = 2 + (LEADING_DOCTYPE.exec(head)?.[0].length ?? 0) * 2;
    const script = Buffer.from(PREVIEW_KEY_SCRIPT, 'utf16le');
    if (wide === 'utf-16be') script.swap16();
    return Buffer.concat([page.subarray(0, at), script, page.subarray(at)]);
  }
  const bom = startsWith(page, UTF8_BOM) ? 3 : 0;
  const head = page.subarray(bom, bom + SCAN_CHARS).toString('latin1');
  const at = bom + (LEADING_DOCTYPE.exec(head)?.[0].length ?? 0);
  return Buffer.concat([page.subarray(0, at), Buffer.from(PREVIEW_KEY_SCRIPT, 'latin1'), page.subarray(at)]);
}
