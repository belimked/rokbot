// The "apprentice" interface (mac/clients/desktop/apprentice-ux.cjs): reading the switches the Host
// sends, telling apart learning / working / out of order, and the words people see.
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { createRequire } from 'node:module';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import vm from 'node:vm';

const require = createRequire(import.meta.url);
const DESKTOP = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../clients/desktop');
const ux = require(path.join(DESKTOP, 'apprentice-ux.cjs'));
const { INTERFACE_DEFAULTS, interfaceSettings } = await import('../../host/server/client-features.mjs');

test('the built-in switches are the ones the Host sends when nothing is set', () => {
  assert.deepEqual(ux.normalizeInterface(null), interfaceSettings(null));
  assert.deepEqual(ux.INTERFACE_DEFAULTS, INTERFACE_DEFAULTS);
  assert.deepEqual(ux.normalizeInterface(undefined).show, { apps: false, manageApps: false, groups: false, experts: true, cost: true, fullSettings: false, fullProfile: false });
});

test('a broken interface table falls back part by part, never as a whole', () => {
  for (const raw of [null, undefined, 'x', 7, [], [1, 2], { show: 'all' }]) {
    const value = ux.normalizeInterface(raw);
    assert.deepEqual(value.show, INTERFACE_DEFAULTS.show);
    assert.deepEqual(value.jobs, [...INTERFACE_DEFAULTS.jobs]);
    assert.equal(value.contact, '');
    assert.deepEqual(value.text, {});
  }
  const value = ux.normalizeInterface({
    show: { apps: true, groups: 'yes', experts: false, unknown: true },
    jobs: ['  设计 ', '设计', '', 3, '一二三四五六七八九十一二三四', 'a', 'b', 'c', 'd', 'e'],
    contact: ' 王经理  分机 8001 ',
    text: { 'room.free': ' 有空 ', 'Bad Key': 'x', 'empty.title': '', 'room.queue': 5, ['x'.repeat(50)]: 'long key' },
  });
  assert.deepEqual(value.show, { apps: true, manageApps: false, groups: false, experts: false, cost: true, fullSettings: false, fullProfile: false });
  assert.deepEqual(value.jobs, ['设计', '一二三四五六七八九十一二', 'a', 'b', 'c', 'd']);
  assert.equal(value.contact, '王经理 分机 8001');
  assert.deepEqual(value.text, { 'room.free': '有空' });
  assert.deepEqual(ux.normalizeInterface({ jobs: ['', '  '] }).jobs, [...INTERFACE_DEFAULTS.jobs], 'no job left: the defaults');
  assert.equal(ux.normalizeInterface({ text: { 'room.free': 'x'.repeat(500) } }).text['room.free'].length, 120);
});

test('the client and the Host read the same table the same way', () => {
  const samples = [{ show: { apps: true } }, { show: { cost: false, fullSettings: true } }, { show: { cost: 'no' } }, { jobs: ['文员', 7, '文员'] }, { contact: 5 }, { text: { 'hire.title': '招人' } }];
  for (const raw of samples) assert.deepEqual(ux.normalizeInterface(raw), interfaceSettings(raw));
});

test('no word of this interface is one people should not have to learn', () => {
  for (const [language, table] of Object.entries(ux.TEXT)) {
    for (const [key, value] of Object.entries(table)) {
      for (const word of ux.BANNED_WORDS) {
        assert.ok(!value.toLowerCase().includes(word.toLowerCase()), `${language} ${key}: "${value}" contains "${word}"`);
      }
    }
  }
  for (const word of ['插件', '连接器', 'MCP', 'Token', '技能', 'Host', 'Bot']) assert.ok(ux.BANNED_WORDS.includes(word));
  assert.deepEqual(Object.keys(ux.TEXT.en).sort(), Object.keys(ux.TEXT.zh).sort(), 'both languages have every text');
});

test('the full settings page is for administrators, or for everyone when the Host says so', () => {
  const iface = ux.normalizeInterface(null);
  assert.equal(ux.simpleSettings(iface, null), true, 'not known who this is: the few rows');
  assert.equal(ux.simpleSettings(iface, { admin: false }), true);
  assert.equal(ux.simpleSettings(iface, { admin: true }), false);
  assert.equal(ux.simpleSettings(ux.normalizeInterface({ show: { fullSettings: true } }), { admin: false }), false);
  assert.equal(ux.simpleSettings(null, undefined), true);
});

test('amounts and the version are shown in plain form, or not at all', () => {
  assert.equal(ux.formatMoney(1234.5, 'CNY'), '¥1,234.50');
  assert.equal(ux.formatMoney(0.004, null), '¥0.00');
  assert.equal(ux.formatMoney(3, 'USD', 'en-US'), '$3.00');
  assert.equal(ux.formatMoney(null, 'CNY'), '');
  assert.equal(ux.formatMoney(Number.NaN, 'CNY'), '');
  assert.equal(ux.displayVersion('1.7.0'), '1.7.0');
  assert.equal(ux.displayVersion(' 1.8.0-beta.1 '), '1.8.0-beta.1');
  for (const value of ['web', '', null, undefined, '1', 'v1.7.0', '<b>1.7</b>']) assert.equal(ux.displayVersion(value), '', String(value));
});

test('"spent this month" shows an amount the Host priced, only while the switch is on', () => {
  const text = (key, vars) => ux.textOf(null, true, key, vars);
  const on = ux.normalizeInterface(null), off = ux.normalizeInterface({ show: { cost: false } });
  const cost = { priced: true, currency: 'CNY', month: { cost: 273.333 } };
  assert.equal(ux.costLine(on, cost, text), '本月已花 ¥273.33');
  assert.equal(ux.costLine(off, cost, text), '');
  assert.equal(ux.costLine(on, { ...cost, priced: false, month: { cost: null } }, text), '', 'no prices: nothing, not ¥0');
  assert.equal(ux.costLine(on, 'failed', text), '');
  assert.equal(ux.costLine(on, null, text), '');
  assert.equal(ux.costLine(on, { priced: true }, text), '', 'an older or odd answer: nothing');
});

test('spending by member: named ones first, the rest together as one row', () => {
  assert.deepEqual(ux.memberRows([{ id: 'a', name: '老张', cost: 5 }, { id: 'x', name: '', cost: 2 }, { id: 'b', name: '小李', cost: 1 }, { id: 'y', name: '', cost: 0.5 }]),
    [{ name: '老张', cost: 5 }, { name: '小李', cost: 1 }, { name: '', cost: 2.5 }]);
  assert.deepEqual(ux.memberRows([{ id: 'a', name: '老张', cost: null }]), []);
  assert.deepEqual(ux.memberRows(undefined), []);
});

test('the account menu keeps Settings and Sign out, told by icons', () => {
  assert.equal(ux.MENU_ICONS.settings, 'gear');
  assert.equal(ux.MENU_ICONS.signOut, 'arrow-bracket-from-left');
  assert.deepEqual([...ux.MENU_ICONS.hidden], ['book', 'person-add']);
  const source = fs.readFileSync(path.join(DESKTOP, 'apprentice-ux.cjs'), 'utf8');
  assert.match(source, /\[data-rokbot-ux-account-menu\] \[data-rokbot-ux-hidden\] \{ display: none !important; \}/);
  assert.match(source, /html\[data-rokbot-ux-settings="simple"\] \.sand-settings-general > :not\(\.rokbot-ux-settings-card\):not\(\[data-rokbot-ux-keep\]\) \{ display: none !important; \}/);
  assert.doesNotMatch(source, /notify-get|notify-set|rokbot-ux-notify/, 'the notification switch is gone');
});

test('text: the Host wording first, then the language, with values filled in', () => {
  assert.equal(ux.textOf(null, true, 'room.free'), '还有空位');
  assert.equal(ux.textOf(null, false, 'room.queue'), 'There is a queue');
  assert.equal(ux.textOf({ text: { 'room.free': '可以直接交代' } }, true, 'room.free'), '可以直接交代');
  assert.equal(ux.textOf(null, true, 'preview.working', { task: '新品海报' }), '正在做：新品海报');
  assert.equal(ux.textOf(null, true, 'down.card', { name: '老张', contact: '王经理' }), '老张暂时用不了，请联系管理员：王经理');
  assert.equal(ux.textOf(null, true, 'no.such.key'), '');
  assert.equal(ux.isZh(''), true);
  assert.equal(ux.isZh('zh-CN'), true);
  assert.equal(ux.isZh('en-US'), false);
});

test('an apprentice is learning until its work is written down, and not for ever', () => {
  const now = Date.parse('2026-12-17T10:00:00Z');
  const fresh = { id: 'a', name: '新学徒', title: '', hasDuties: false, isGroup: false, createdAt: now - 60_000 };
  assert.equal(ux.learningState(fresh, now), 'learning');
  assert.equal(ux.learningState({ ...fresh, createdAt: now - ux.LEARNING_WAIT_MS }, now), 'stalled', 'after ten minutes the wait is no progress');
  assert.equal(ux.learningState({ ...fresh, createdAt: now - ux.LEARNING_SHOWN_MS }, now), '', 'a day later it is not called learning');
  assert.equal(ux.learningState({ ...fresh, hasDuties: true }, now), '', 'duties confirmed');
  assert.equal(ux.learningState({ ...fresh, title: '平面设计师' }, now), '', 'created with a position');
  assert.equal(ux.learningState({ ...fresh, isGroup: true }, now), '');
  assert.equal(ux.learningState({ ...fresh, createdAt: 0 }, now), '', 'no creation time: not guessed');
  assert.equal(ux.learningState(null, now), '');
});

test('with the Host\'s word, an apprentice is learning until the Host says it is done; one without a position asks for it', () => {
  const now = Date.parse('2026-12-17T10:00:00Z');
  const host = new Map([['a', { state: 'learning', startedAt: now - 60_000 }], ['b', { state: 'done', startedAt: now - 60_000 }]]);
  const titled = { id: 'a', name: '外贸跟单', title: '外贸跟单', hasDuties: true, isGroup: false, createdAt: now - 60 * 60_000 };
  assert.equal(ux.learningState(titled, now, host), 'learning', 'a position or duties do not end it, the Host does');
  assert.equal(ux.learningState({ ...titled, id: 'b' }, now, host), '');
  assert.equal(ux.learningState({ ...titled, id: 'c' }, now, host), '', 'not on the Host\'s list: an ordinary Bot');
  const untitled = { id: 'd', name: '小林', title: '', hasDuties: false, isGroup: false, createdAt: now - 60_000 };
  assert.equal(ux.learningState(untitled, now, host), 'untitled', 'the card asks for the position');
  assert.equal(ux.learningState({ ...untitled, hasDuties: true }, now, host), '');
  assert.equal(ux.learningState({ ...untitled, createdAt: now - ux.LEARNING_SHOWN_MS }, now, host), '');
  assert.equal(ux.learningState({ ...titled, isGroup: true }, now, host), '');
  assert.equal(ux.LEARNING_POLL_MS, 15_000);
  assert.equal(ux.TEXT.zh['learning.card'], '正在学习这份工作，学完会告诉你。建议等学完再派活。');
  assert.match(ux.TEXT.zh['learning.ask'], /^告诉它做什么岗位/);
  // A Bot learning is not "working": its card is the learning one, and the input stays open.
  const source = fs.readFileSync(path.join(DESKTOP, 'apprentice-ux.cjs'), 'utf8');
  assert.match(source, /every\(\(\) => \{ if \(anyLearning\(\)\) void loadLearning\(true\); \}, LEARNING_POLL_MS\)/);
  assert.match(source, /learningAbsent = reply\?\.available !== true;\n\s+setHostLearning\(learningAbsent \? null : reply\.items\);/, 'an older Host: the old guess');
});

test('the hire form: a position is required, the name and duties are not, in both languages', () => {
  for (const lang of ['zh', 'en']) {
    for (const key of ['hire.job', 'hire.jobHint', 'hire.jobMissing', 'hire.nameLabel', 'hire.nameHint', 'hire.duties', 'hire.dutiesHint', 'hire.submit', 'hire.cancel']) {
      assert.ok(ux.TEXT[lang][key], `${lang} ${key}`);
    }
  }
  const source = fs.readFileSync(path.join(DESKTOP, 'apprentice-ux.cjs'), 'utf8');
  assert.match(source, /if \(!title\) \{ job\.setAttribute\('aria-invalid', 'true'\); showError\(text\('hire\.jobMissing'\)\); job\.focus\(\); return; \}/);
  assert.match(source, /void hire\(\{ requestId, title, name: name\.value\.trim\(\), duties: duties\.value\.trim\(\) \}\)/);
  assert.match(source, /openHireForm\(plus\);/, '"+" → "Take on an apprentice" opens the form');
});

test('the state of a member: working, out of order or free, and the line under its name', () => {
  const text = (key, vars) => ux.textOf(null, true, key, vars);
  assert.equal(ux.rowState({ isRunning: true }, null), 'working');
  assert.equal(ux.rowState({}, { isRunning: true }), 'working');
  assert.equal(ux.rowState({}, { activeProgress: { phase: 'working' } }), 'working');
  assert.equal(ux.rowState({}, null, true), 'working', 'the official row shows it at work');
  assert.equal(ux.rowState({}, { failure: { reason: 'auth' } }), 'down');
  assert.equal(ux.rowState({ isRunning: true }, { failure: { reason: 'auth' } }), 'working', 'a turn going through is not out of order');
  assert.equal(ux.rowState({}, { activeProgress: { phase: 'queued' } }), 'idle');
  assert.equal(ux.rowState(null, null), 'idle');

  assert.equal(ux.previewOf('working', { activeProgress: { task: '新品海报' } }, text), '正在做：新品海报');
  assert.equal(ux.previewOf('working', { activeProgress: { task: '' } }, text), '', 'no name of the work: the official line stays');
  assert.equal(ux.previewOf('working', { activeProgress: { task: '很'.repeat(80) } }, text).length, '正在做：'.length + 40);
  assert.equal(ux.previewOf('down', null, text), '暂时用不了');
  assert.equal(ux.previewOf('idle', { activeProgress: { task: 'x' } }, text), '');
});

test('"+" opens the menu whenever "Ask an expert" is on', () => {
  const on = ux.normalizeInterface(null), off = ux.normalizeInterface({ show: { experts: false } });
  assert.equal(ux.plusChoice(on, null), 'menu', 'not asked yet: offered, the dialog says if there is none');
  assert.equal(ux.plusChoice(on, [{ id: 'x' }]), 'menu');
  assert.equal(ux.plusChoice(on, []), 'menu', 'no expert set up: the menu stays, the dialog says there is none');
  assert.equal(ux.plusChoice(off, [{ id: 'x' }]), 'hire');
});

test('request ids are UUIDs, with or without crypto.randomUUID', () => {
  const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/;
  assert.match(ux.uuid(), UUID);
  assert.match(ux.uuid({ getRandomValues: bytes => bytes.fill(255) }), UUID);
  assert.match(ux.uuid({}), UUID);
});

test('without a document or a way to ask, nothing is installed and nothing throws', () => {
  for (const options of [{}, { document: {} }, { document: { querySelector: () => null } }]) {
    const installed = ux.installApprenticeUx(options);
    assert.equal(typeof installed.destroy, 'function');
    installed.destroy();
  }
});

test('the module also works as a plain browser script (the Web client)', () => {
  const sandbox = {};
  sandbox.globalThis = sandbox;
  vm.runInNewContext(fs.readFileSync(path.join(DESKTOP, 'apprentice-ux.cjs'), 'utf8'), sandbox);
  assert.equal(typeof sandbox.RokBotApprenticeUx.installApprenticeUx, 'function');
  assert.equal(sandbox.RokBotApprenticeUx.normalizeInterface(null).show.experts, true);
});

test('the desktop preload loads it, and the loader asks the main process on one channel', () => {
  const preload = fs.readFileSync(path.join(DESKTOP, 'preload.cjs'), 'utf8');
  assert.match(preload, /require\('\.\/apprentice-ux-loader\.cjs'\);/);
  const loader = fs.readFileSync(path.join(DESKTOP, 'apprentice-ux-loader.cjs'), 'utf8');
  assert.match(loader, /ipcRenderer\.invoke\('rokbot-local:ux'/);
  const main = fs.readFileSync(path.join(DESKTOP, 'main.mjs'), 'utf8');
  assert.match(main, /ipcMain\.handle\('rokbot-local:ux', \(event, payload\) => \{\s*if \(!trusted\(event, mainWindow\)\)/);
});

test('entries switched off are hidden by attributes on <html>, decision buttons keep a 44px target', () => {
  // The CSS is in the module; these are the rules the switches and the design rely on.
  const source = fs.readFileSync(path.join(DESKTOP, 'apprentice-ux.cjs'), 'utf8');
  assert.match(source, /html\[data-rokbot-ux-apps="0"\] \.sand-agents-sidebar \[data-sidebar-marketplace\] \{ display: none !important; \}/);
  assert.match(source, /html\[data-rokbot-ux-manage-apps="0"\] \.sand-plugins__installed-preview \{ display: none !important; \}/);
  assert.match(source, /html\[data-rokbot-ux-groups="0"\] \.sand-agents-sidebar button\[data-rokbot-group-create\] \{ display: none !important; \}/);
  assert.match(source, /html:not\(\[data-rokbot-ux-admin="1"\]\) \.rok-of \.rok-of__usage \{ display: none !important; \}/);
  assert.match(source, /setAttr\(rootEl, 'data-rokbot-ux-admin', account\?\.admin === true \? '1' : '0'\);/);
  assert.match(source, /setAttr\(rootEl, 'data-rokbot-ux-profile', fullProfile\(iface, account\) \? 'full' : 'simple'\);/);
  assert.match(source, /\.rokbot-ux-button \{[^}]*height: 40px; margin: 2px 0;/);
  assert.match(source, /\.sand-widget-wrap form\[data-rokbot-ux-options\] > div > button \{[^}]*height: 40px !important; margin: 2px 0 !important;/);
  assert.match(source, /\.rokbot-ux-menu__item \{[^}]*min-height: 56px;/);
});

test('the main button of a choice between two is on the right, as in the approval card', () => {
  const source = fs.readFileSync(path.join(DESKTOP, 'apprentice-ux.cjs'), 'utf8');
  // The first option is the main one (filled); it is shown last, so on the right.
  assert.match(source, /form\[data-rokbot-ux-options="2"\] > div \{ flex-direction: row-reverse !important; justify-content: flex-start !important;/);
  assert.match(source, /form\[data-rokbot-ux-options="2"\] > div > button:first-child:not\(\[disabled\]\) \{[^}]*background: var\(--sand-bg-primary/);
});

test('an approval card asks in plain words; questions that already name what is asked stay', () => {
  for (const zh of [true, false]) {
    const text = key => ux.textOf(null, zh, key);
    const title = zh ? '自动审核' : 'Auto-review';
    const ask = (question, heading = title) => ux.approvalWords(heading, question, text);
    assert.deepEqual(ask(zh ? '允许 新学徒 执行此操作吗？' : 'Allow New apprentice to do this?'), { title: text('decide.title'), question: text('decide.ask') });
    assert.deepEqual(ask(zh ? '允许 老张 在你的电脑上运行命令吗？' : 'Allow Zhang to run a command on your computer?'), { title: text('decide.titleComputer'), question: text('decide.ask') });
    assert.deepEqual(ask(zh ? '允许 老张 保存文件吗？' : 'Allow Zhang to save a file?'), { title: text('decide.title'), question: null });
    assert.deepEqual(ask(zh ? '允许 老张 执行此操作吗？' : 'Allow Zhang to do this?', '已允许'), { title: null, question: text('decide.ask') });
    assert.deepEqual(ask(null, null), { title: null, question: null });
  }
  assert.equal(ux.textOf(null, true, 'decide.titleComputer'), '这件活要用你电脑上的软件');
  assert.equal(ux.textOf(null, true, 'decide.ask'), '允许它这样做吗？');
});

test('the office\'s own "add" is the one this module takes over', () => {
  // office.js is a desktop recipe extension; this module finds its button by these classes.
  const office = fs.readFileSync(path.resolve(DESKTOP, '../../../windows/tools/desktop-recipes/extensions/office.js'), 'utf8');
  assert.equal(ux.OFFICE_ADD_SELECTOR, '.rok-of button.rok-of__add');
  assert.match(office, /rokOfficeEl\('section', \{ ref: root, tabIndex: -1, className: `rok-of[ $]/);
  assert.match(office, /rokOfficeEl\('button', \{ type: 'button', className: 'rok-of__add', onClick: \(\) => store\.create\(\)[^)]*\}, rokOfficeIcon\(ROK_OFFICE_ICONS\.plus\), rokOfficeEl\('span', null, addLabel\)\)/);
});

test('from the office, "take on an apprentice" goes on in the office\'s own add dialog', () => {
  const source = fs.readFileSync(path.resolve(DESKTOP, 'apprentice-ux.cjs'), 'utf8');
  // The menu item and the direct case both go through hireFrom; for the office's button it lets one
  // click through to office.js (store.create() opens its dialog) instead of creating a Bot here.
  assert.match(source, /item\(ICON_APPRENTICE, text\('hire\.title'\), text\('hire\.subtitle'\), \(\) => hireFrom\(plus\)\)/);
  assert.match(source, /if \(isOfficeAdd\(plus\) && plus\.isConnected\) \{ passOffice = plus; plus\.click\(\); passOffice = null; return; \}/);
  assert.match(source, /if \(!plus \|\| plus === passOffice\) return;/);
});

// docs/client-ux-v2.md section 15: the profile page, the group dialog and the office.
test('the whole profile page is for administrators, or for everyone when the Host says so', () => {
  const iface = ux.normalizeInterface(null);
  assert.equal(iface.show.fullProfile, false);
  assert.equal(ux.fullProfile(iface, null), false, 'not known who this is: the plain page');
  assert.equal(ux.fullProfile(iface, { admin: false }), false);
  assert.equal(ux.fullProfile(iface, { admin: true }), true);
  assert.equal(ux.fullProfile(ux.normalizeInterface({ show: { fullProfile: true } }), { admin: false }), true);
  assert.equal(ux.fullProfile(ux.normalizeInterface({ show: { fullSettings: true } }), { admin: false }), false, 'the settings switch is another one');
  assert.equal(ux.fullProfile(null, undefined), false);
});

test('a name without the title after it; never an empty name', () => {
  const cases = [['老张-PA', '老张'], ['老张 - PA', '老张'], ['老张（运营助理）', '老张'], ['老张(HR)', '老张'], ['张三 | Skill Expert', '张三'], ['老王·设计师-PA', '老王'],
    ['小李', '小李'], ['新学徒', '新学徒'], ['PA', 'PA'], ['-PA', '-PA'], ['GPT-4', 'GPT-4'], ['A/B测试', 'A/B测试'], ['Mary-Jane', 'Mary-Jane'], ['小林（周末）', '小林（周末）'],
    ['', ''], [null, ''], ['  老张   -  PA  ', '老张']];
  for (const [name, plain] of cases) assert.equal(ux.plainName(name), plain, String(name));
});

test('"What I can do": the duties as at most eight plain lines', () => {
  assert.deepEqual(ux.dutiesOf(''), []);
  assert.deepEqual(ux.dutiesOf(null), []);
  assert.deepEqual(ux.dutiesOf('1. 做海报\n2. 写文案。\n- 排版\n\n'), ['做海报', '写文案', '排版']);
  assert.deepEqual(ux.dutiesOf('主要职责：\n• 跟单\n• 对账'), ['跟单', '对账']);
  assert.deepEqual(ux.dutiesOf('职责：负责新品海报设计；整理素材。回复客户问题！'), ['负责新品海报设计', '整理素材', '回复客户问题']);
  assert.deepEqual(ux.dutiesOf('（1）接单\n（2）接单\n③ 出图'), ['接单', '出图']);
  assert.equal(ux.dutiesOf(Array.from({ length: 12 }, (_, i) => `事${i}`).join('\n')).length, 8);
  const long = ux.dutiesOf('长'.repeat(100))[0];
  assert.equal([...long].length, 80);
  assert.ok(long.endsWith('…'));
});

test('the Host desktop switch hides the computer entry of the Bot page, display only', () => {
  assert.equal(ux.normalizeInterface({ desktop: false }).desktop, false);
  for (const raw of [null, {}, { desktop: true }, { desktop: 'no' }]) assert.equal('desktop' in ux.normalizeInterface(raw), false);
  const source = fs.readFileSync(path.join(DESKTOP, 'apprentice-ux.cjs'), 'utf8');
  assert.match(source, /setAttr\(rootEl, 'data-rokbot-ux-desktop', iface\.desktop === false \? '0' : null\)/);
  const profile = fs.readFileSync(path.join(DESKTOP, 'bot-profile.cjs'), 'utf8');
  assert.match(profile, /html\[data-rokbot-ux-desktop="0"\] \.\$\{ROOT_CLASS\} \[data-bot-action="computer"\] \{ display: none !important; \}/);
});

test('the system assistant: its id comes with the switches, and its menus leave out "Delete"', () => {
  assert.deepEqual(ux.normalizeInterface({ systemAssistants: ['abc-1', 7, '../x', 'def_2'] }).systemAssistants, ['abc-1', 'def_2']);
  for (const raw of [null, {}, { systemAssistants: [] }, { systemAssistants: 'abc' }, { systemAssistants: [1] }]) assert.equal('systemAssistants' in ux.normalizeInterface(raw), false);
  assert.equal(ux.MENU_ICONS.remove, 'trash');
  const source = fs.readFileSync(path.join(DESKTOP, 'apprentice-ux.cjs'), 'utf8');
  assert.match(source, /\[data-rokbot-ux-fixed-menu\] \[data-rokbot-ux-hidden\] \{ display: none !important; \}/);
  assert.match(source, /function syncFixedMenus\(\)[\s\S]*?iconOf\(item\) === MENU_ICONS\.remove[\s\S]*?fixedBot\(menuAgent \|\| getViewingAgentId\(\) \|\| ''\)/);
  assert.match(source, /doc\.addEventListener\('contextmenu', onPointerCapture, true\)/);
});

test('"Feedback" in the account menu: both languages, asked every two minutes, through the shared bridge', () => {
  assert.equal(ux.TEXT.zh['feedback.title'], '我要反馈/吐槽');
  assert.equal(ux.TEXT.en['feedback.title'], 'Feedback');
  assert.equal(ux.FEEDBACK_POLL_MS, 2 * 60_000);
  const source = fs.readFileSync(path.join(DESKTOP, 'apprentice-ux.cjs'), 'utf8');
  assert.match(source, /const reply = await call\('feedback-unread'\);/);
  assert.match(source, /const opening = call\('feedback'\);/);
  assert.match(source, /const settingsItem = items\.find\(item => iconOf\(item\) === MENU_ICONS\.settings\);\s*syncFeedbackItem\(popup, settingsItem\);/);
  assert.match(source, /if \(entry\.nextElementSibling !== settings\) settings\.parentNode\.insertBefore\(entry, settings\);/);
});
