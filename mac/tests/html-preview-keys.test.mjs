// The key script of an .html attachment preview (mac/clients/shared/html-preview-page.mjs), shared
// by the desktop sand-html-preview:// handler and the Host's web route. It answers the renderer's
// shortcut-port handshake from inside the sandboxed page and reports an unhandled Escape.
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import test from 'node:test';
import vm from 'node:vm';
import {
  PREVIEW_KEY_SCRIPT, PREVIEW_MESSAGES, declaredCharset, htmlContentType, withPreviewKeys,
} from '../clients/shared/html-preview-page.mjs';

// Objects built inside the vm context have another realm's prototypes; compare their data only.
const plain = value => JSON.parse(JSON.stringify(value));
const tick = () => new Promise(resolve => setTimeout(resolve, 20));
const openPorts = [];
// The key script keeps its end of the channel listening; close every pair so the run can exit.
test.after(() => { for (const port of openPorts) port.close(); });
const scriptBody = PREVIEW_KEY_SCRIPT.replace(/^<script>/, '').replace(/<\/script>$/, '');

/** A frame with just enough DOM for the key script: events, a parent window and MessageChannel. */
function frame({ top = false } = {}) {
  const posted = [], listeners = [];
  const context = vm.createContext({ MessageChannel, MessagePort, Reflect, Object, String, Array, JSON });
  vm.runInContext(`
    class EventTarget { addEventListener(type, listener, capture) { __listen(this, type, listener, capture); } }
    class Event {
      constructor(type, init = {}) { this.type = type; this._prevented = false; this.isTrusted = init.trusted === true; }
      get defaultPrevented() { return this._prevented; }
      preventDefault() { this._prevented = true; }
    }
    class KeyboardEvent extends Event {
      constructor(type, init = {}) { super(type, init); this._init = init; }
      get key() { return this._init.key ?? ''; } get code() { return this._init.code ?? ''; }
      get metaKey() { return this._init.metaKey === true; } get ctrlKey() { return this._init.ctrlKey === true; }
      get altKey() { return this._init.altKey === true; } get shiftKey() { return this._init.shiftKey === true; }
      get isComposing() { return this._init.isComposing === true; }
    }
    globalThis.window = new EventTarget();
  `, Object.assign(context, { __listen: (target, type, listener, capture) => listeners.push({ type, listener, capture }) }));
  context.window.parent = top ? context.window : { postMessage: (data, origin, transfer) => posted.push({ data, origin, transfer }) };
  vm.runInContext(scriptBody, context);
  for (const item of posted) openPorts.push(...(item.transfer ?? []));
  /** Dispatches like a browser: capture listeners first, then the page's own, then bubbling ones. */
  const press = (init, pageHandler) => {
    const event = vm.runInContext('(init => new KeyboardEvent("keydown", init))', context)(init);
    for (const item of listeners.filter(l => l.type === 'keydown' && l.capture)) item.listener(event);
    pageHandler?.(event);
    for (const item of listeners.filter(l => l.type === 'keydown' && !l.capture)) item.listener(event);
    return event;
  };
  return { context, posted, listeners, press };
}

test('the page offers the renderer a port and forwards the chords the renderer asks for', async t => {
  const page = frame();
  assert.equal(page.posted.length, 1);
  const [offer] = page.posted;
  assert.deepEqual(plain(offer.data), { type: 'sand-html-preview-shortcut-port' });
  assert.equal(offer.origin, '*');
  assert.equal(offer.transfer.length, 1);
  const port = offer.transfer[0], received = [];
  t.after(() => port.close());
  port.onmessage = event => received.push(event.data);

  // Before the renderer names any chord nothing is forwarded.
  assert.equal(page.press({ trusted: true, key: 'C', code: 'KeyC', metaKey: true, shiftKey: true }).defaultPrevented, false);
  port.postMessage({ type: 'sand-html-preview-shortcuts', chords: [
    { key: 'c', meta: true, ctrl: false, alt: false, shift: true }, { key: '1', ctrl: true }, null, { key: 7 }] });
  await tick();

  const hit = page.press({ trusted: true, key: 'C', code: 'KeyC', metaKey: true, shiftKey: true });
  assert.equal(hit.defaultPrevented, true, 'the page does not also act on an app shortcut');
  page.press({ trusted: true, key: '!', code: 'Digit1', ctrlKey: true });
  page.press({ trusted: true, key: 'c', code: 'KeyC', metaKey: true }, null); // no shift: not a chord
  page.press({ trusted: false, key: 'C', code: 'KeyC', metaKey: true, shiftKey: true }); // synthetic: ignored
  page.press({ trusted: true, key: 'C', code: 'KeyC', metaKey: true, shiftKey: true, isComposing: true }); // IME
  await tick();
  assert.deepEqual(received, [
    { type: 'sand-html-preview-shortcut', key: 'C', code: 'KeyC', metaKey: true, ctrlKey: false, altKey: false, shiftKey: true },
    { type: 'sand-html-preview-shortcut', key: '!', code: 'Digit1', metaKey: false, ctrlKey: true, altKey: false, shiftKey: false },
  ]);

  // The renderer replaces the chord list (it resends it on every frame load).
  port.postMessage({ type: 'sand-html-preview-shortcuts', chords: [] });
  await tick();
  assert.equal(page.press({ trusted: true, key: 'C', code: 'KeyC', metaKey: true, shiftKey: true }).defaultPrevented, false);
});

test('an Escape the page leaves alone is reported to the parent; a handled one stays in the page', () => {
  const page = frame();
  page.posted.length = 0;
  page.press({ trusted: true, key: 'Escape', code: 'Escape' });
  assert.deepEqual(plain(page.posted.map(item => [item.data, item.origin])), [[{ type: 'rokbot-html-preview-escape' }, '*']]);
  page.posted.length = 0;
  page.press({ trusted: true, key: 'Escape', code: 'Escape' }, event => event.preventDefault());
  page.press({ trusted: false, key: 'Escape', code: 'Escape' });
  page.press({ trusted: true, key: 'Escape', code: 'Escape', shiftKey: true });
  page.press({ trusted: true, key: 'Escape', code: 'Escape', isComposing: true });
  page.press({ trusted: true, key: 'a', code: 'KeyA' });
  assert.deepEqual(page.posted, []);
});

test('the page cannot take over the bridge after it loaded', async t => {
  const page = frame();
  const port = page.posted[0].transfer[0], received = [];
  t.after(() => port.close());
  port.onmessage = event => received.push(event.data);
  port.postMessage({ type: 'sand-html-preview-shortcuts', chords: [{ key: 'c', meta: true, ctrl: false, alt: false, shift: true }] });
  await tick();
  // A page script redefines what a key event reports and how ports send.
  const original = MessagePort.prototype.postMessage;
  vm.runInContext(`
    Object.defineProperty(KeyboardEvent.prototype, 'code', { get() { return 'KeyZ'; } });
    MessagePort.prototype.postMessage = function () { throw new Error('hijacked'); };
  `, page.context);
  try {
    page.press({ trusted: true, key: 'C', code: 'KeyC', metaKey: true, shiftKey: true });
    await tick();
  } finally {
    // Node's MessagePort is shared with the test; put it back.
    MessagePort.prototype.postMessage = original;
  }
  assert.equal(received.length, 1);
  assert.equal(received[0].code, 'KeyC');
});

test('a top-level page (opened outside the frame) does not offer a port', () => {
  const page = frame({ top: true });
  assert.equal(page.listeners.length, 0);
});

test('the script goes after the doctype, ahead of anything of the page, in the page encoding', () => {
  const insert = text => withPreviewKeys(Buffer.from(text)).toString('latin1');
  assert.equal(insert('<!DOCTYPE html><html><script>x()</script>'), `<!DOCTYPE html>${PREVIEW_KEY_SCRIPT}<html><script>x()</script>`);
  assert.equal(insert('\n<!-- c --> <!doctype html>\n<p>'), `\n<!-- c --> <!doctype html>${PREVIEW_KEY_SCRIPT}\n<p>`);
  assert.equal(insert('<p>no doctype'), `${PREVIEW_KEY_SCRIPT}<p>no doctype`);
  assert.equal(insert('<p>late <!doctype html>'), `${PREVIEW_KEY_SCRIPT}<p>late <!doctype html>`);
  const bom = withPreviewKeys(Buffer.from('\ufeff<!doctype html><p>é', 'utf8'));
  assert.equal(bom.toString('utf8'), `\ufeff<!doctype html>${PREVIEW_KEY_SCRIPT}<p>é`);
  const le = withPreviewKeys(Buffer.concat([Buffer.from([0xff, 0xfe]), Buffer.from('<!doctype html><p>页', 'utf16le')]));
  assert.equal(le.subarray(2).toString('utf16le'), `<!doctype html>${PREVIEW_KEY_SCRIPT}<p>页`);
  const beBody = Buffer.from('<p>页', 'utf16le').swap16();
  const be = withPreviewKeys(Buffer.concat([Buffer.from([0xfe, 0xff]), beBody]));
  assert.equal(Buffer.from(be.subarray(2)).swap16().toString('utf16le'), `${PREVIEW_KEY_SCRIPT}<p>页`);
  const gbk = Buffer.concat([Buffer.from('<meta charset="gbk"><p>'), Buffer.from([0xd2, 0xb3])]);
  assert.deepEqual(withPreviewKeys(gbk).subarray(PREVIEW_KEY_SCRIPT.length), gbk, 'the page bytes are untouched');
  assert.doesNotMatch(PREVIEW_KEY_SCRIPT, /[^\x20-\x7e\n]/, 'ASCII only, valid in any ASCII-compatible charset');
  assert.doesNotMatch(PREVIEW_KEY_SCRIPT.slice(8, -9), /<\/script/i);
});

test('the charset header follows the page: BOM, declared charset or UTF-8', () => {
  assert.equal(htmlContentType(Buffer.from('<p>x</p>')), 'text/html; charset=utf-8');
  assert.equal(htmlContentType(Buffer.from('<meta http-equiv="Content-Type" content="text/html; charset=GBK">')), 'text/html; charset=gbk');
  assert.equal(htmlContentType(Buffer.from('<meta charset=\'Shift_JIS\'>')), 'text/html; charset=shift_jis');
  assert.equal(htmlContentType(Buffer.from('<meta charset="utf-16">')), 'text/html; charset=utf-8');
  assert.equal(htmlContentType(Buffer.from([0xef, 0xbb, 0xbf, 0x3c])), 'text/html');
  assert.equal(htmlContentType(Buffer.from([0xff, 0xfe, 0x3c, 0x00])), 'text/html');
  assert.equal(htmlContentType(Buffer.from([0xfe, 0xff, 0x00, 0x3c])), 'text/html');
  assert.equal(declaredCharset(Buffer.from(`${' '.repeat(1100)}<meta charset="gbk">`)), null, 'only the prescan window counts');
  assert.deepEqual(Object.keys(PREVIEW_MESSAGES), ['port', 'chords', 'shortcut', 'escape']);
});

test('the Host image carries the same page module as the desktop clients', async () => {
  const [desktop, host] = await Promise.all([
    readFile(new URL('../clients/shared/html-preview-page.mjs', import.meta.url)),
    readFile(new URL('../../host/clients/shared/html-preview-page.mjs', import.meta.url)),
  ]);
  assert.ok(desktop.equals(host), 'host/clients/shared/html-preview-page.mjs must be a copy of mac/clients/shared/html-preview-page.mjs');
});
