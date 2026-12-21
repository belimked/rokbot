// "Feedback" (我要反馈/吐槽) on the desktop: the help center's page in a small window of its own
// (mac/clients/desktop/feedback-window.mjs), wired from main.mjs through ux-bridge.mjs.
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { FEEDBACK_PARTITION, FEEDBACK_SIZE, createFeedbackWindow } from '../clients/desktop/feedback-window.mjs';

const DESKTOP = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../clients/desktop');

function electron() {
  const windows = [], partitions = [], permissions = [];
  class BrowserWindow {
    constructor(options) {
      this.options = options; this.loaded = []; this.handlers = {}; this.destroyed = false; this.shown = 0;
      this.webContents = {
        listeners: {},
        setWindowOpenHandler: handler => { this.openHandler = handler; },
        on: (name, fn) => { this.webContents.listeners[name] = fn; },
      };
      windows.push(this);
    }
    on(name, fn) { this.handlers[name] = fn; }
    async loadURL(url) { this.loaded.push(url); }
    isDestroyed() { return this.destroyed; }
    isMinimized() { return false; }
    setMenuBarVisibility() {}
    show() { this.shown++; }
    focus() {}
    close() { this.destroyed = true; this.handlers.closed?.(); }
  }
  const session = { fromPartition: name => { partitions.push(name); return {
    setPermissionRequestHandler: fn => permissions.push(fn), setPermissionCheckHandler: fn => permissions.push(fn) }; } };
  return { BrowserWindow, session, windows, partitions, permissions };
}

test('the feedback window: 420×680, no Node, isolated, a session of its own, titled 我要反馈/吐槽', async () => {
  const fake = electron(), external = [];
  const feedback = createFeedbackWindow({ ...fake, openExternal: url => external.push(url) });
  const win = await feedback.open('https://help.example.com/w/?t=abc.def');
  assert.equal(fake.windows.length, 1);
  const { options } = win;
  assert.equal(options.width, 420);
  assert.equal(options.height, 680);
  assert.deepEqual(FEEDBACK_SIZE, { width: 420, height: 680, minWidth: 360, minHeight: 480 });
  assert.equal(options.title, '我要反馈/吐槽');
  assert.equal(options.webPreferences.nodeIntegration, false);
  assert.equal(options.webPreferences.contextIsolation, true);
  assert.equal(options.webPreferences.sandbox, true);
  assert.equal(options.webPreferences.partition, FEEDBACK_PARTITION);
  assert.equal('preload' in options.webPreferences, false, 'nothing of this app is given to the page');
  assert.deepEqual(fake.partitions, [FEEDBACK_PARTITION]);
  // Every permission the page asks for is refused.
  const decided = [];
  fake.permissions[0](null, 'media', answer => decided.push(answer));
  assert.deepEqual(decided, [false]);
  assert.equal(fake.permissions[1](), false);
  assert.deepEqual(win.loaded, ['https://help.example.com/w/?t=abc.def']);

  // New windows and other sites go to the browser; the help center's own pages stay.
  assert.deepEqual(win.openHandler({ url: 'https://docs.example.org/a' }), { action: 'deny' });
  let prevented = 0;
  win.webContents.listeners['will-navigate']({ preventDefault: () => prevented++ }, 'https://help.example.com/w/t/1');
  win.webContents.listeners['will-navigate']({ preventDefault: () => prevented++ }, 'https://evil.example.net/');
  win.webContents.listeners['will-navigate']({ preventDefault: () => prevented++ }, 'javascript:alert(1)');
  assert.equal(prevented, 2);
  assert.deepEqual(external, ['https://docs.example.org/a', 'https://evil.example.net/']);

  // Asked again: the same window, with the new ticket.
  await feedback.open('https://help.example.com/w/?t=new.one');
  assert.equal(fake.windows.length, 1);
  assert.deepEqual(win.loaded, ['https://help.example.com/w/?t=abc.def', 'https://help.example.com/w/?t=new.one']);
  assert.equal(win.shown, 1);
  win.close();
  await feedback.open('https://help.example.com/w/?t=third');
  assert.equal(fake.windows.length, 2, 'closed: a new one');
  assert.deepEqual(fake.partitions, [FEEDBACK_PARTITION], 'the session is set up once');
});

test('main.mjs opens it from the "apprentice" interface; the Web opens a tab during the click', () => {
  const main = fs.readFileSync(path.join(DESKTOP, 'main.mjs'), 'utf8');
  assert.match(main, /import \{ createFeedbackWindow \} from '\.\/feedback-window\.mjs';/);
  assert.match(main, /createFeedbackWindow\(\{ BrowserWindow, session,[\s\S]*?localText\('我要反馈\/吐槽', 'Feedback'\)/);
  assert.match(main, /openFeedback: async address => \{ const url = await address; if \(url\) await feedbackWindow\.open\(url\); \}/);
  const web = fs.readFileSync(path.join(DESKTOP, '../../../web/client/bridge.js'), 'utf8');
  assert.match(web, /function openFeedback\(address\) \{\n  const tab = window\.open\('', '_blank'\);\n  if \(tab\) tab\.opener = null;/);
  assert.match(web, /createUxBridge\(\{[^\n]*openFeedback \}\)/);
});

test('the app\'s request filter lets the feedback window\'s own session reach its help center, nothing else', async () => {
  const fake = electron();
  const own = {}, other = {};
  fake.session.fromPartition = name => { fake.partitions.push(name); return Object.assign(own, {
    setPermissionRequestHandler: () => {}, setPermissionCheckHandler: () => {} }); };
  const feedback = createFeedbackWindow(fake);
  assert.equal(feedback.allows(own, 'https://help.example.com/w/'), false, 'nothing before it opens');
  await feedback.open('https://help.example.com/w/?t=abc.def');
  assert.equal(feedback.allows(own, 'https://help.example.com/w/?t=abc.def'), true);
  assert.equal(feedback.allows(own, 'https://help.example.com/api/w/events?since=0'), true);
  assert.equal(feedback.allows(own, 'data:image/png;base64,AA=='), true);
  assert.equal(feedback.allows(own, 'https://help.example.com:8443/w/'), false, 'another port is another site');
  assert.equal(feedback.allows(own, 'https://evil.example.net/'), false);
  assert.equal(feedback.allows(other, 'https://help.example.com/w/'), false, 'the app\'s own sessions stay on the Host');
  assert.equal(feedback.allows(own, 'not a url'), false);
});

test('main.mjs asks the feedback window before cancelling a request, and shows refusals', () => {
  const main = fs.readFileSync(path.join(DESKTOP, 'main.mjs'), 'utf8');
  // Every session gets the filter (session-created), the feedback window's too: without this the
  // window stays blank.
  assert.match(main, /restrict\(session\.defaultSession\); app\.on\('session-created', restrict\);/);
  assert.match(main, /callback\(\{ cancel: !\(isAsset \|\| \(expected && hostOrigin === expected\) \|\| feedbackWindow\.allows\(target, details\.url\)\) \}\);/);
  assert.match(main, /createGateway\(activeConfig, unauthorized, reportFocus, reportConnection, \(channel, payload\) => \{[\s\S]*?\}, showRefusal\);/);
  const web = fs.readFileSync(path.join(DESKTOP, '../../../web/client/bridge.js'), 'utf8');
  assert.match(web, /onRefused: text => showRefusal\(text\),/);
});
