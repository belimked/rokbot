import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import test from 'node:test';
import vm from 'node:vm';

const extDir = new URL('./desktop-recipes/extensions/', import.meta.url);
const avatarSource = await readFile(new URL('avatar-style.js', extDir), 'utf8');
const generalPane = (await readFile(new URL('general-pane.js', extDir), 'utf8'))
  .replace(/export \{[^}]+\};?/g, '')
  .replaceAll('import.meta.url', JSON.stringify(new URL('module.js', extDir).href));

const zh = zhText => zhText;

function memoryStorage(initial = {}) {
  const values = new Map(Object.entries(initial));
  return {
    getItem: key => (values.has(key) ? values.get(key) : null),
    setItem: (key, value) => values.set(key, String(value)),
    values,
  };
}

function eventTarget() {
  const listeners = new Map();
  return {
    addEventListener: (type, fn) => listeners.set(type, [...(listeners.get(type) ?? []), fn]),
    removeEventListener: (type, fn) => listeners.set(type, (listeners.get(type) ?? []).filter(item => item !== fn)),
    dispatch: (type, event) => { for (const fn of listeners.get(type) ?? []) fn(event); },
  };
}

function createJsxRuntime() {
  const jsx = (type, props, key) => ({ type, props, key });
  return { jsx, jsxs: jsx, Fragment: 'Fragment' };
}

function load({ storage = memoryStorage(), window = eventTarget(), extra = {} } = {}) {
  const G = createJsxRuntime();
  const context = vm.createContext({
    localStorage: storage,
    window,
    grokText: zh,
    G,
    W: {
      useSyncExternalStore: (subscribe, getSnapshot) => getSnapshot(),
      useRef: value => ({ current: value }),
      useEffect: () => {},
      useLayoutEffect: () => {},
    },
    U: (root, style) => ({ className: root?.className ?? '', style: style ?? {} }),
    JW: { root: { className: 'sand-root' } },
    zB: (...parts) => parts.filter(Boolean).join(' '),
    // The official YW: --grok-bot-ink = ink ?? iC(color), and iC(undefined) is the theme's own
    // --grok-bot-ink token (the official colour map has no entry for "no colour").
    YW: (props, color, ink, eyeColor, style) => ({
      ...style,
      width: props.sizePx ?? '100%',
      height: props.sizePx ?? '100%',
      '--grok-bot-ink': ink ?? (color === undefined ? 'var(--grok-bot-ink)' : `var(--${color})`),
      ...(eyeColor === undefined ? {} : { '--grok-bot-eye': eyeColor }),
    }),
    ...extra,
  });
  context.globalThis = context;
  vm.runInContext(avatarSource, context);
  return { context, storage, window };
}

test('avatar style store defaults to chassis, persists valid choices, rejects invalid values, and syncs across tabs', () => {
  const storage = memoryStorage();
  const first = load({ storage });
  const store = first.context.rokAvatarStyleStore();
  assert.equal(store.getStyle(), 'chassis');

  let updates = 0;
  store.subscribe(() => updates++);
  for (const style of ['antenna', 'visor', 'pixel', 'orb', 'official', 'chassis']) {
    store.setStyle(style);
    assert.equal(store.getStyle(), style);
  }
  assert.equal(updates, 6);

  // Repeating same style or passing invalid style must be ignored.
  store.setStyle('chassis');
  store.setStyle('unknown-style');
  store.setStyle(123);
  assert.equal(updates, 6);
  assert.equal(store.getStyle(), 'chassis');

  // Corrupt or denied storage gracefully falls back to chassis.
  const corrupt = load({ storage: memoryStorage({ 'rokbot.avatarStyle.v1': '{broken json' }) });
  assert.equal(corrupt.context.rokAvatarStyleStore().getStyle(), 'chassis');

  // Persistence across reloads.
  store.setStyle('visor');
  assert.deepEqual(JSON.parse(storage.getItem('rokbot.avatarStyle.v1')), { style: 'visor' });
  const reloaded = load({ storage });
  assert.equal(reloaded.context.rokAvatarStyleStore().getStyle(), 'visor');

  // Cross-tab storage sync.
  first.window.dispatch('storage', { key: 'rokbot.avatarStyle.v1', newValue: JSON.stringify({ style: 'pixel' }) });
  assert.equal(store.getStyle(), 'pixel');
  first.window.dispatch('storage', { key: 'unrelated', newValue: '{}' });
  assert.equal(store.getStyle(), 'pixel');
});

test('rokNormalizeAvatarState maps all official Bot states accurately', () => {
  const { context } = load();
  const norm = context.rokNormalizeAvatarState;
  assert.equal(norm('idle'), 'idle');
  assert.equal(norm(undefined), 'idle');
  assert.equal(norm('sleeping'), 'sleeping');
  for (const s of ['happy', 'excited', 'laughing', 'proud', 'finished', 'playful']) {
    assert.equal(norm(s), 'happy', s);
  }
  for (const s of ['failed', 'error']) {
    assert.equal(norm(s), 'error', s);
  }
  for (const s of ['waiting', 'blocked', 'attention', 'needs-attention']) {
    assert.equal(norm(s), 'waiting', s);
  }
  for (const s of ['working', 'coding', 'running', 'computing', 'controlling', 'streaming']) {
    assert.equal(norm(s), 'working', s);
  }
  for (const s of ['thinking', 'searching', 'reading', 'listening', 'curious', 'waking']) {
    assert.equal(norm(s), 'thinking', s);
  }
});

test('rokAvatarPalette produces valid gradients for all 11 official colors and custom hex/rgb inks', () => {
  const { context } = load();
  const palette = context.rokAvatarPalette;
  const officialColors = ['black', 'gray', 'brown', 'red', 'orange', 'yellow', 'green', 'cyan', 'blue', 'violet', 'magenta'];
  for (const color of officialColors) {
    const dark = palette(color, null, false);
    const light = palette(color, null, true);
    for (const p of [dark, light]) {
      assert.ok(p.top && p.mid && p.bot && p.accent && p.rim, color);
    }
  }
  assert.notDeepEqual(JSON.parse(JSON.stringify(palette('black', null, false))), JSON.parse(JSON.stringify(palette('black', null, true))));
  const customHex = palette(undefined, '#33aa55', false);
  assert.equal(customHex.mid, '#33aa55');
  assert.ok(customHex.top.startsWith('#') && customHex.bot.startsWith('#'));
  const customRgb = palette(undefined, 'rgb(200, 100, 50)', false);
  assert.equal(customRgb.mid, '#c86432');
});

test('RokGrokBotMark and RokGrokBotMarkMirror preserve mirror DOM structure, shape attribute, and safe Ott colors', () => {
  const shapes = [];
  const { context } = load({
    extra: {
      xbt: (frame, body) => {
        shapes.push([frame, body]);
        return { body: 'M 10 10 L 90 10 L 50 90 Z' };
      },
      qr: s => `shape:${s}`,
      WW: s => `inner:${s}`,
      va: 0.84,
    },
  });
  const markTree = context.RokGrokBotMark({ sizePx: 22, className: 'custom', color: undefined, shape: 'star' });
  assert.equal(markTree.type, 'span');
  assert.ok(markTree.props.className.includes('sand-grok-bot-mark'));
  // No colour: the official Mst keeps the theme's own ink, exactly as bT_orig does.
  assert.equal(markTree.props.style['--grok-bot-ink'], 'var(--grok-bot-ink)');
  assert.equal(context.RokGrokBotMark({ color: 'red' }).props.style['--grok-bot-ink'], 'var(--red)', 'an explicit colour still wins');
  assert.equal(markTree.props['data-rokbot-avatar-style'], 'chassis');
  assert.equal(markTree.props['data-rokbot-avatar-shape'], 'star');

  const mirrorTree = context.RokGrokBotMarkMirror({ sourceId: 'bot-1', sizePx: 22, shape: 'heart' });
  assert.ok(mirrorTree.props.className.includes('sand-grok-bot-mark--mirror'));
  assert.equal(mirrorTree.props.style['--grok-bot-ink'], 'var(--grok-bot-ink)');
  assert.equal(mirrorTree.props['data-rokbot-avatar-shape'], 'heart');

  assert.equal(context.rokResolveShapePathD('star'), 'M 10 10 L 90 10 L 50 90 Z');
  assert.deepEqual(shapes, [['inner:shape:star', 'shape:star']]);
});

test('rokAvatarParse defaults to official on Android/Web (rokbot-android) and chassis on Desktop', () => {
  const { context: desktopCtx } = load();
  assert.equal(desktopCtx.rokAvatarParse(null).style, 'chassis');

  const classes = new Set(['rokbot-android']);
  const { context: webCtx } = load({
    extra: {
      document: { documentElement: { classList: { contains: c => classes.has(c) } } },
    },
  });
  assert.equal(webCtx.rokAvatarParse(null).style, 'official');
  assert.equal(webCtx.rokAvatarParse('{"style":"chassis"}').style, 'chassis');
});

test('a Bot without its own colour takes the theme ink, as the official GrokBotMark does', () => {
  // Official iC(): the colour map only knows named colours; anything else (undefined) keeps the
  // theme's --grok-bot-ink. RokBot used to force "cyan", which recoloured every uncoloured Bot.
  const { context } = load();
  const plain = context.RokGrokBotMark({ shape: 'blob' });
  assert.equal(plain.props.style['--grok-bot-ink'], 'var(--grok-bot-ink)');
  assert.equal(plain.props.style['--grok-bot-eye'], undefined, 'no eye colour unless the caller sets one');
  const ink = context.RokGrokBotMark({ shape: 'blob', ink: 'var(--sand-bg-red-bright)' });
  assert.equal(ink.props.style['--grok-bot-ink'], 'var(--sand-bg-red-bright)', 'an explicit ink wins');
});

test('Settings > General renders all 6 avatar style radio options and switches live via shared store', () => {
  const page = load();
  const store = page.context.rokAvatarStyleStore();
  const $ = createJsxRuntime();
  const context = vm.createContext({
    __rokAvatarStyle: store,
    __rokAvatarDraw: page.context.__rokAvatarDraw,
    grokText: zh,
    window: {},
    $: $,
    Q: {
      useSyncExternalStore: (subscribe, getSnapshot) => getSnapshot(),
      useRef: value => ({ current: value }),
      useEffect: () => {},
    },
    qn: 'Section',
    X: 'Row',
    q: 'Toggle',
    J: 'Button',
    bt: {},
    vr: {},
  });
  context.globalThis = context;
  vm.runInContext(generalPane, context);

  const findRadios = node => {
    if (!node || typeof node !== 'object') return [];
    const results = node.props?.role === 'radio' ? [node] : [];
    const ch = node.props?.children;
    if (Array.isArray(ch)) for (const c of ch) results.push(...findRadios(c));
    else if (ch && typeof ch === 'object') results.push(...findRadios(ch));
    return results;
  };

  let radios = findRadios(context.RokAvatarStyleSettings());
  assert.equal(radios.length, 6);
  assert.deepEqual(radios.map(r => r.props['data-rok-avatar-option']), ['chassis', 'antenna', 'visor', 'pixel', 'orb', 'official']);
  assert.equal(radios[0].props['aria-checked'], true);
  assert.equal(radios[5].props['aria-checked'], false);

  radios[5].props.onClick();
  assert.equal(store.getStyle(), 'official');
  radios = findRadios(context.RokAvatarStyleSettings());
  assert.equal(radios[0].props['aria-checked'], false);
  assert.equal(radios[5].props['aria-checked'], true);

  radios[2].props.onClick();
  assert.equal(store.getStyle(), 'visor');
});

test('RokBot marks implement the 1.3.0 mark controller (gaze, setExpression, poke)', () => {
  const ext = avatarSource;
  // The Bot list calls setMarkGaze -> controller.gaze(vec); the computer preview calls setExpression.
  // Without them the renderer threw "gaze is not a function" on opening a conversation.
  assert.match(ext, /gaze\(vec\) \{ handle\.setGaze\(vec\); \},/);
  assert.match(ext, /setExpression\(expression\) \{/);
  assert.match(ext, /poke\(kind\) \{/);
});

// Regression: issue reported from the official group. A theme (or a Bot custom colour) injected
// --grok-bot-ink = var(--sand-bg-chrome), getPropertyValue() handed back that raw text, and the
// canvas threw SyntaxError: 'addColorStop' on 'CanvasGradient' ... could not be parsed as a color,
// so the avatar never rendered. Every canvas colour now goes through a validity guard.

function strictCanvas() {
  // Mimics the browser: <canvas> never accepts "var(--x)" for a colour property,
  // while CanvasGradient / CanvasPattern objects are valid paint styles.
  const isPaintObject = value => Boolean(value && typeof value === 'object' && (typeof value.addColorStop === 'function' || typeof value.setTransform === 'function'));
  const check = (name, value) => {
    if (isPaintObject(value) && name !== 'addColorStop') return;
    if (typeof value !== 'string' || /var\(/i.test(value)) {
      throw new SyntaxError(`'${name}' received '${value}' which cannot be parsed as a color`);
    }
  };
  const gradient = () => ({
    addColorStop: (stop, color) => check('addColorStop', color),
  });
  return {
    createLinearGradient: () => gradient(),
    createRadialGradient: () => gradient(),
    save() {}, restore() {}, beginPath() {}, closePath() {}, moveTo() {}, lineTo() {},
    arc() {}, arcTo() {}, quadraticCurveTo() {}, bezierCurveTo() {}, rect() {}, ellipse() {}, fill() {}, stroke() {}, fillRect() {}, clearRect() {},
    translate() {}, rotate() {}, scale() {}, setTransform() {},
    set fillStyle(value) { check('fillStyle', value); },
    get fillStyle() { return '#000'; },
    set strokeStyle(value) { check('strokeStyle', value); },
    get strokeStyle() { return '#000'; },
    set shadowColor(value) { check('shadowColor', value); },
  };
}

function recordingBrowserCanvas() {
  // Simulates Chromium CanvasRenderingContext2D: fillStyle/strokeStyle live on the prototype,
  // default to '#000000', and save()/restore() preserve them across frames.
  const state = { fillStyle: '#000000', strokeStyle: '#000000', shadowColor: '#000000' };
  const stack = [];
  const fills = [];
  const fillAssignments = [];
  const strokeAssignments = [];
  const isPaintObject = value => Boolean(value && typeof value === 'object' && (typeof value.addColorStop === 'function' || typeof value.setTransform === 'function'));
  const validateColor = (name, value) => {
    if (typeof value !== 'string' || !value.trim() || /var\(/i.test(value)) {
      throw new SyntaxError(`'${name}' received '${value}' which cannot be parsed as a color`);
    }
  };
  const proto = {
    get fillStyle() { return state.fillStyle; },
    set fillStyle(value) {
      fillAssignments.push(value);
      if (!isPaintObject(value)) validateColor('fillStyle', value);
      state.fillStyle = value;
    },
    get strokeStyle() { return state.strokeStyle; },
    set strokeStyle(value) {
      strokeAssignments.push(value);
      if (!isPaintObject(value)) validateColor('strokeStyle', value);
      state.strokeStyle = value;
    },
    get shadowColor() { return state.shadowColor; },
    set shadowColor(value) {
      validateColor('shadowColor', value);
      state.shadowColor = value;
    },
  };
  const ctx = Object.create(proto);
  Object.assign(ctx, {
    fills,
    fillAssignments,
    strokeAssignments,
    createLinearGradient() {
      const grad = {
        kind: 'linearGradient',
        stops: [],
        addColorStop(stop, color) {
          validateColor('addColorStop', color);
          grad.stops.push({ stop, color });
        },
      };
      return grad;
    },
    createRadialGradient() {
      const grad = {
        kind: 'radialGradient',
        stops: [],
        addColorStop(stop, color) {
          validateColor('addColorStop', color);
          grad.stops.push({ stop, color });
        },
      };
      return grad;
    },
    save() { stack.push({ ...state }); },
    restore() { Object.assign(state, stack.pop() || { fillStyle: '#000000', strokeStyle: '#000000', shadowColor: '#000000' }); },
    beginPath() {}, closePath() {}, moveTo() {}, lineTo() {},
    arc() {}, arcTo() {}, quadraticCurveTo() {}, bezierCurveTo() {}, rect() {}, ellipse() {}, roundRect() {},
    fill() { fills.push(state.fillStyle); },
    stroke() {},
    fillRect() { fills.push(state.fillStyle); },
    clearRect() {},
    translate() {}, rotate() {}, scale() {}, setTransform() {},
  });
  return ctx;
}

function fakeDocument({ vars = {}, unresolvable = [] } = {}) {
  // A theme whose --grok-bot-ink is itself just another var() reference: getPropertyValue() hands
  // back the raw text "var(--sand-bg-chrome)" rather than a colour.
  void unresolvable;
  return {
    documentElement: {
      classList: { contains: () => false },
      dataset: {},
      getAttribute: () => null,
    },
    createElement: () => ({ style: {} }),
    vars,
  };
}

// ROK_AVATAR_PRESETS is a module-level const inside the vm context, not a global; read it from the
// same source file so the expected values cannot drift from the implementation.
const presets = context => vm.runInContext('ROK_AVATAR_PRESETS', context);

function themedLoad({ tokenValue, eyeValue, vars = {} }) {
  const allVars = Object.freeze({ '--sand-bg-chrome': '#1c1c22', '--sand-text-primary': '#e5e7eb', ...vars });
  const document = fakeDocument({ vars: allVars });
  const getComputedStyle = element => ({
    colorScheme: '',
    backgroundColor: '#0b0d12',
    getPropertyValue: name => {
      if (element === document.documentElement) return allVars[name] ?? '';
      if (name === '--grok-bot-ink') return tokenValue ?? '';
      if (name === '--grok-bot-eye') return eyeValue ?? '';
      return '';
    },
  });
  return load({ extra: { document, getComputedStyle } });
}

test('an unresolved var() ink (var(--sand-bg-chrome)) never reaches the canvas: palette falls back and every style draws', () => {
  const { context } = themedLoad({ tokenValue: 'var(--sand-bg-chrome)' });
  const palette = context.rokAvatarPalette(undefined, 'var(--sand-bg-chrome)', false);
  assert.deepEqual(JSON.parse(JSON.stringify(palette)), JSON.parse(JSON.stringify(presets(context).cyan)));
  const ctx = strictCanvas();
  for (const styleId of ['chassis', 'antenna', 'visor', 'pixel', 'orb', 'official']) {
    // The raw token as the eye colour is the historical crash: it used to be written straight to fillStyle.
    assert.doesNotThrow(() => context.rokDrawAvatarStyle(ctx, styleId, 'blob', 40, 1.2, { x: 0, y: 0 }, 0, { angle: 0, bounce: 0 }, 'working', palette, false, 'var(--sand-bg-chrome)'), styleId);
  }
  // A var() reference cannot be resolved without a real document: the resolver must return null so
  // the palette falls back to cyan instead of passing the raw text on to the canvas.
  assert.equal(context.rokAvatarConcreteColor('var(--sand-bg-red-bright)'), null);
  // A materialised colour is passed through untouched.
  assert.equal(context.rokAvatarConcreteColor('rgb(255, 0, 0)'), 'rgb(255, 0, 0)');
});

test('a themed Bot keeps its own palette: var(--grok-bot-ink) is resolved through the probe and the inherited colour', () => {
  // Regression: 1.3.12 shipped a resolver that only accepted colours the probe returned verbatim,
  // so a themed mark whose token lived on <html> resolved to null and every Bot fell back to the
  // cyan preset (all avatars looked identical). The token must resolve; when it cannot, the colour
  // this element actually inherits is used instead of the preset.
  const inkOnRoot = 'rgb(44, 198, 180)';
  const allVars = { '--sand-text-primary': '#e5e7eb' };
  const documentElement = {
    dataset: {},
    classList: { contains: () => false },
    getAttribute: () => null,
    // The token is declared on <html>, as a theme does; the mark element only repeats the var().
    ownerVars: { '--grok-bot-ink': inkOnRoot },
  };
  const markElement = { className: 'sand-grok-bot-mark' };
  const document = {
    documentElement,
    createElement: () => ({ style: {} }),
    querySelector: () => null,
  };
  const getComputedStyle = element => ({
    colorScheme: '',
    backgroundColor: '#0b0d12',
    color: 'rgb(44, 198, 180)',
    getPropertyValue: name => {
      if (element === documentElement) return documentElement.ownerVars[name] ?? allVars[name] ?? '';
      if (element === markElement) return name === '--grok-bot-ink' ? 'var(--grok-bot-ink)' : '';
      return allVars[name] ?? '';
    },
  });
  const { context } = load({ extra: { document, getComputedStyle } });
  const hooks = context.__rokAvatarDraw;
  // The literal token stays unusable as a canvas colour...
  assert.equal(hooks.isCanvasColor('var(--grok-bot-ink)'), false);
  // ...but the resolved colour is what the render path ends up with, not the cyan preset.
  assert.equal(hooks.isCanvasColor(inkOnRoot), true);
  const pal = hooks.palette(undefined, inkOnRoot, false);
  assert.notDeepEqual(JSON.parse(JSON.stringify(pal)), JSON.parse(JSON.stringify(presets(context).cyan)));
});

test('rokMakeAvatarGrad never throws addColorStop on a bad colour and keeps the gradient valid', () => {
  const { context } = load();
  const ctx = strictCanvas();
  const stops = [];
  ctx.createLinearGradient = () => ({ addColorStop: (stop, color) => { stops.push(color); } });
  const pal = { top: 'var(--sand-bg-chrome)', mid: 'var(--x)', bot: '', accent: null, rim: null };
  assert.doesNotThrow(() => context.rokMakeAvatarGrad(ctx, pal, 0, 100));
  assert.deepEqual(stops, [presets(context).cyan.mid, presets(context).cyan.mid, presets(context).cyan.mid]);
  const partBad = { top: '#22d3ee', mid: 'var(--x)', bot: '#0e7490' };
  stops.length = 0;
  context.rokMakeAvatarGrad(ctx, partBad, 0, 100);
  assert.equal(stops[0], '#22d3ee');
  assert.equal(stops[1], presets(context).cyan.mid);
  assert.equal(stops[2], '#0e7490');
});

test('valid hex and rgb inks keep their exact pre-fix palette (no behaviour change)', () => {
  const { context } = load();
  for (const ink of ['#22d3ee', 'rgb(34,211,238)']) {
    const pal = context.rokAvatarPalette(undefined, ink, false);
    assert.equal(pal.mid, '#22d3ee', ink);
    assert.equal(pal.top, context.rokAvatarMixRgb([34, 211, 238], [255, 255, 255], 0.24), ink);
    assert.equal(pal.bot, context.rokAvatarMixRgb([34, 211, 238], [10, 15, 28], 0.34), ink);
  }
  const before = context.rokAvatarPalette('violet', null, false);
  assert.equal(before.mid, '#8b5cf6');
  // Legit colours pass the guard untouched.
  for (const c of ['#22d3ee', 'rgb(34,211,238)', 'rgba(0,0,0,0.5)', 'transparent', 'currentColor']) {
    assert.equal(context.rokAvatarIsCanvasColor(c), true, c);
  }
  // 'inherit' is a bare keyword too, but it is never a paint colour, so it is still rejected below by
  // the browser; here only the values this guard must reject are asserted.
  for (const c of ['var(--sand-bg-chrome)', '', null, undefined, 'var(--x, #fff)']) {
    assert.equal(context.rokAvatarIsCanvasColor(c), false, String(c));
  }
});

test('all 5 custom avatar renderers draw a non-black gradient on Settings cards (with or without color/theme vars)', () => {
  const { context } = load();
  const isNonBlackColor = c => typeof c === 'string' && c.trim() !== '' && !/^#0{3,6}$/i.test(c.trim()) && !/^rgba?\(\s*0\s*,\s*0\s*,\s*0(?:\s*,\s*0?)?\s*\)$/i.test(c.trim());
  const cards = [
    { id: 'chassis', color: 'cyan', shape: 'blob' },
    { id: 'antenna', color: 'violet', shape: 'cloud' },
    { id: 'visor', color: 'orange', shape: 'hex' },
    { id: 'pixel', color: 'green', shape: 'star' },
    { id: 'orb', color: 'magenta', shape: 'heart' },
  ];
  const paletteCases = card => [
    ['defaultColor dark', context.rokAvatarPalette(card.color, null, false)],
    ['defaultColor light', context.rokAvatarPalette(card.color, null, true)],
    ['no color & no --grok-bot-ink dark', context.rokAvatarPalette(undefined, null, false)],
    ['no color & no --grok-bot-ink light', context.rokAvatarPalette(undefined, null, true)],
    ['null palette', null],
    ['empty palette', {}],
    ['bad token palette', { top: '', mid: 'var(--bad)', bot: null, accent: 'var(--bad)', rim: '' }],
  ];

  for (const card of cards) {
    for (const [label, pal] of paletteCases(card)) {
      const ctx = recordingBrowserCanvas();
      ctx.save();
      context.rokDrawAvatarStyle(ctx, card.id, card.shape, 44, 0.5, { x: 0, y: 0 }, 0, { angle: 0, bounce: 0 }, 'idle', pal, false, null, false);
      ctx.restore();

      const gradients = ctx.fills.filter(f => f && typeof f === 'object' && f.kind === 'linearGradient');
      assert.ok(gradients.length >= 1, `${card.id} (${label}) must fill with a real CanvasGradient, got fills=${JSON.stringify(ctx.fills)}`);
      for (const grad of gradients) {
        assert.ok(grad.stops.length >= 2, `${card.id} (${label}) gradient must have stops`);
        for (const { color } of grad.stops) {
          assert.ok(isNonBlackColor(color), `${card.id} (${label}) gradient stop must be non-black, got ${color}`);
        }
      }
      for (const assigned of [...ctx.fillAssignments, ...ctx.strokeAssignments]) {
        assert.notEqual(assigned, '', `${card.id} (${label}) must never assign empty string`);
        assert.notEqual(assigned, null, `${card.id} (${label}) must never assign null`);
        assert.notEqual(assigned, undefined, `${card.id} (${label}) must never assign undefined`);
      }
    }
  }
});

test('visor thinking/working scanner beam keeps its linear gradient through rokAvatarGuardCtx', () => {
  const { context } = load();
  for (const state of ['thinking', 'working']) {
    const ctx = recordingBrowserCanvas();
    const pal = context.rokAvatarPalette('orange', null, false);
    context.rokDrawAvatarStyle(ctx, 'visor', 'hex', 44, 0.75, { x: 0, y: 0 }, 0, { angle: 0, bounce: 0 }, state, pal, false, null, true);
    const gradients = ctx.fills.filter(f => f && typeof f === 'object' && f.kind === 'linearGradient');
    assert.ok(gradients.length >= 2, `visor (${state}) must keep both body gradient and scanner beam gradient`);
  }
});

test('RokAvatarCanvas resolves var(--prop) theme tokens and falls back cleanly when Settings has no --grok-bot-ink', () => {
  const scenarios = [
    {
      name: 'Settings card without --grok-bot-ink and without color prop',
      rootVars: {},
      parentVars: {},
      colorProp: undefined,
      expectedStopMid: '#06b6d4',
    },
    {
      name: 'Mark with --grok-bot-ink: var(--grok-bot-ink) pointing to rgb on <html>',
      rootVars: { '--grok-bot-ink': 'rgb(44, 198, 180)' },
      parentVars: { '--grok-bot-ink': 'var(--grok-bot-ink)' },
      colorProp: undefined,
      expectedStopMid: '#2cc6b4',
    },
    {
      name: 'Mark with chained var(--sand-bg-chrome) resolved on <html>',
      rootVars: { '--sand-bg-chrome': '#3b82f6' },
      parentVars: { '--grok-bot-ink': 'var(--sand-bg-chrome)' },
      colorProp: undefined,
      expectedStopMid: '#3b82f6',
    },
  ];

  for (const s of scenarios) {
    const canvasCtx = recordingBrowserCanvas();
    const fakeCanvas = {
      clientWidth: 44,
      clientHeight: 44,
      width: 0,
      height: 0,
      parentElement: { clientWidth: 44, clientHeight: 44 },
      closest: () => ({ className: 'sand-grok-bot-mark' }),
      getContext: () => canvasCtx,
    };
    const documentElement = { classList: { contains: () => false }, dataset: {}, getAttribute: () => null };
    const document = {
      hidden: true,
      documentElement,
      createElement: () => ({ style: {} }),
      addEventListener: () => {},
    };
    const getComputedStyle = el => ({
      colorScheme: '',
      backgroundColor: '#0b0d12',
      color: '',
      getPropertyValue: name => (el === documentElement ? (s.rootVars[name] ?? '') : (s.parentVars[name] ?? '')),
    });
    const effects = [];
    const refs = [{ current: fakeCanvas }, { current: { gaze: { x: 0, y: 0 }, manualGaze: null, blinkAt: 999, pokeStart: -10, lastDrawMs: 0, lastSpin: 0, resolvedInk: null, resolvedEye: null } }, { current: {} }];
    let refIdx = 0;
    const { context } = load({
      extra: {
        document,
        getComputedStyle,
        W: {
          useSyncExternalStore: (sub, snap) => snap(),
          useRef: init => refs[refIdx++] ?? { current: init },
          useEffect: fn => { effects.push(fn); },
          useLayoutEffect: fn => { effects.push(fn); },
        },
      },
    });
    context.RokAvatarCanvas({ styleId: 'chassis', shape: 'blob', color: s.colorProp, state: 'idle', isPaused: true });
    for (const eff of effects) eff();
    const bodyGrad = canvasCtx.fills.find(f => f && typeof f === 'object' && f.kind === 'linearGradient');
    assert.ok(bodyGrad, `${s.name}: must render a gradient`);
    assert.equal(bodyGrad.stops[1].color, s.expectedStopMid, `${s.name}: mid stop`);
  }
});

test('RokAvatarCanvas without --grok-bot-eye never paints eyes in the body ink color (keeps high-contrast white/LED eyes)', () => {
  const canvasCtx = recordingBrowserCanvas();
  const markEl = { className: 'sand-grok-bot-mark', clientWidth: 36, clientHeight: 36 };
  const fakeCanvas = {
    clientWidth: 36,
    clientHeight: 36,
    width: 0,
    height: 0,
    parentElement: { clientWidth: 36, clientHeight: 36, parentElement: markEl },
    closest: () => markEl,
    getContext: () => canvasCtx,
  };
  const documentElement = { classList: { contains: () => false }, dataset: {}, getAttribute: () => null };
  const document = { hidden: true, documentElement, createElement: () => ({ style: {} }), addEventListener: () => {} };
  const getComputedStyle = el => ({
    colorScheme: 'light',
    backgroundColor: '#ffffff',
    color: '#111111',
    getPropertyValue: name => {
      if (name === '--grok-bot-ink') return '#13b7a2';
      if (name === '--grok-bot-eye') return '';
      if (name === '--sand-text-primary') return '#111111';
      return '';
    },
  });
  const effects = [];
  let refIdx = 0;
  const refs = [{ current: fakeCanvas }];
  const { context } = load({
    extra: {
      document,
      getComputedStyle,
      W: {
        useSyncExternalStore: (sub, snap) => snap(),
        useRef: init => (refIdx < refs.length ? refs[refIdx++] : { current: init }),
        useEffect: fn => { effects.push(fn); },
        useLayoutEffect: fn => { effects.push(fn); },
      },
    },
  });
  context.RokAvatarCanvas({ styleId: 'chassis', shape: 'blob', color: 'cyan', state: 'idle', isPaused: true });
  for (const eff of effects) eff();
  // Body gradient + beacon + two eyes must be drawn, and eyes must NOT be painted in body ink (#13b7a2).
  assert.ok(canvasCtx.fills.includes('#ffffff'), `eyes should be #ffffff when --grok-bot-eye is unset, got fills=${JSON.stringify(canvasCtx.fills)}`);
  assert.ok(!canvasCtx.fills.includes('#13b7a2'), `eyes must never fall back to --grok-bot-ink (#13b7a2), got fills=${JSON.stringify(canvasCtx.fills)}`);
});

test('RokAvatarCanvas inherits size from ancestor container and redraws when a 0x0 paused container resizes', () => {
  const canvasCtx = recordingBrowserCanvas();
  const observed = [];
  let roCallback = null;
  class FakeResizeObserver {
    constructor(cb) { roCallback = cb; }
    observe(el) { observed.push(el); }
    disconnect() {}
  }
  const markParent = { clientWidth: 64, clientHeight: 64 };
  const markEl = { className: 'sand-grok-bot-mark', clientWidth: 0, clientHeight: 0, parentElement: markParent };
  const wrapper = { clientWidth: 0, clientHeight: 0, parentElement: markEl };
  const fakeCanvas = {
    clientWidth: 0,
    clientHeight: 0,
    width: 0,
    height: 0,
    parentElement: wrapper,
    closest: () => markEl,
    getContext: () => canvasCtx,
  };
  const documentElement = { classList: { contains: () => false }, dataset: {}, getAttribute: () => null };
  const document = { hidden: true, documentElement, createElement: () => ({ style: {} }), addEventListener: () => {} };
  const getComputedStyle = () => ({ colorScheme: '', backgroundColor: '#0b0d12', color: '', getPropertyValue: () => '' });
  const effects = [];
  let refIdx = 0;
  const refs = [{ current: fakeCanvas }];
  const { context } = load({
    extra: {
      document,
      getComputedStyle,
      ResizeObserver: FakeResizeObserver,
      window: { ...eventTarget(), devicePixelRatio: 2 },
      W: {
        useSyncExternalStore: (sub, snap) => snap(),
        useRef: init => (refIdx < refs.length ? refs[refIdx++] : { current: init }),
        useEffect: fn => { effects.push(fn); },
        useLayoutEffect: fn => { effects.push(fn); },
      },
    },
  });
  context.RokAvatarCanvas({ styleId: 'chassis', shape: 'blob', color: undefined, state: 'idle', isPaused: true });
  for (const eff of effects) eff();
  // Must inherit 64x64 from ancestor container instead of falling back to 24x24 (48px).
  assert.equal(fakeCanvas.width, 128, 'canvas width should inherit ancestor 64px * dpr(2)');
  assert.equal(fakeCanvas.height, 128, 'canvas height should inherit ancestor 64px * dpr(2)');
  assert.ok(observed.includes(markEl), 'ResizeObserver must observe the .sand-grok-bot-mark ancestor as well');

  // Simulate hidden container becoming 72x72 later while isPaused=true.
  const fillsBefore = canvasCtx.fills.length;
  markEl.clientWidth = 72;
  markEl.clientHeight = 72;
  fakeCanvas.clientWidth = 72;
  fakeCanvas.clientHeight = 72;
  roCallback();
  assert.equal(fakeCanvas.width, 144, 'canvas must resize to 72 * dpr(2) on ResizeObserver');
  assert.ok(canvasCtx.fills.length > fillsBefore, 'paused canvas must redraw on resize');
});

test('RokAvatarCanvas resolves var() prop ink/eyeColor via theme vars and preserves bright eyes on dark-screen styles', () => {
  const canvasCtx = recordingBrowserCanvas();
  const markEl = { className: 'sand-grok-bot-mark', clientWidth: 28, clientHeight: 28 };
  const fakeCanvas = {
    clientWidth: 28,
    clientHeight: 28,
    width: 0,
    height: 0,
    parentElement: { clientWidth: 28, clientHeight: 28, parentElement: markEl },
    closest: () => markEl,
    getContext: () => canvasCtx,
  };
  const documentElement = { classList: { contains: c => c === 'dark' }, dataset: { theme: 'dark' }, getAttribute: () => 'dark' };
  const document = { hidden: true, documentElement, createElement: () => ({ style: {} }), addEventListener: () => {} };
  const rootVars = { '--sand-activity-mark-ink': '#ec4899', '--sand-bg-chrome': '#1c1c22' };
  const getComputedStyle = el => ({
    colorScheme: 'dark',
    backgroundColor: '#1c1c22',
    color: '#ffffff',
    getPropertyValue: name => (el === documentElement ? (rootVars[name] ?? '') : (name === '--grok-bot-ink' ? 'var(--sand-activity-mark-ink)' : name === '--grok-bot-eye' ? 'var(--sand-bg-chrome)' : '')),
  });
  const effects = [];
  let refIdx = 0;
  const refs = [{ current: fakeCanvas }];
  const { context } = load({
    extra: {
      document,
      getComputedStyle,
      W: {
        useSyncExternalStore: (sub, snap) => snap(),
        useRef: init => (refIdx < refs.length ? refs[refIdx++] : { current: init }),
        useEffect: fn => { effects.push(fn); },
        useLayoutEffect: fn => { effects.push(fn); },
      },
    },
  });
  // Simulates chat activity line mark: ink='var(--sand-activity-mark-ink)', eyeColor='var(--sand-bg-chrome)' in dark mode.
  context.RokAvatarCanvas({ styleId: 'visor', shape: 'hex', color: undefined, ink: 'var(--sand-activity-mark-ink)', eyeColor: 'var(--sand-bg-chrome)', state: 'idle', isPaused: true });
  for (const eff of effects) eff();
  const bodyGrad = canvasCtx.fills.find(f => f && typeof f === 'object' && f.kind === 'linearGradient');
  assert.ok(bodyGrad, 'activity mark must draw body gradient');
  assert.equal(bodyGrad.stops[1].color, '#ec4899', 'var(--sand-activity-mark-ink) prop must resolve to #ec4899 instead of falling back to cyan');
  assert.ok(!canvasCtx.fills.includes('#1c1c22'), 'visor dark screen must not paint dark #1c1c22 eyes on #090d16 visor');
});

test('RokAvatarCanvas mirror syncs immediately when its source registers later (even when paused)', () => {
  const mirrorCtx = recordingBrowserCanvas();
  const sourceCtx = recordingBrowserCanvas();
  const makeCanvas = (ctx) => ({
    clientWidth: 36, clientHeight: 36, width: 0, height: 0,
    parentElement: { clientWidth: 36, clientHeight: 36 },
    closest: () => ({ className: 'sand-grok-bot-mark', setAttribute() {} }),
    getContext: () => ctx,
  });
  const documentElement = { classList: { contains: () => false }, dataset: {}, getAttribute: () => null };
  const document = { hidden: true, documentElement, createElement: () => ({ style: {} }), addEventListener: () => {} };
  const getComputedStyle = () => ({ colorScheme: '', backgroundColor: '#0b0d12', color: '', getPropertyValue: () => '' });

  let activeCanvas = makeCanvas(mirrorCtx);
  const mirrorEffects = [];
  const sourceEffects = [];
  let targetList = mirrorEffects;
  let refIdx = 0;
  const { context } = load({
    extra: {
      document,
      getComputedStyle,
      W: {
        useSyncExternalStore: (sub, snap) => snap(),
        useRef: init => (refIdx++ === 0 ? { current: activeCanvas } : { current: init }),
        useEffect: fn => { targetList.push(fn); },
        useLayoutEffect: fn => { targetList.push(fn); },
      },
    },
  });

  // Mount mirror first while source is not yet in rokAvatarSources.
  context.RokAvatarCanvas({ styleId: 'chassis', mirrorOf: 'bot-mirror-1', isPaused: true });
  for (const eff of mirrorEffects) eff();
  const initialGrad = mirrorCtx.fills.find(f => f && typeof f === 'object' && f.kind === 'linearGradient');
  assert.equal(initialGrad.stops[1].color, '#06b6d4', 'mirror starts with fallback cyan');

  // Now mount source with orange + star.
  activeCanvas = makeCanvas(sourceCtx);
  targetList = sourceEffects;
  refIdx = 0;
  context.RokAvatarCanvas({ styleId: 'chassis', shape: 'star', color: 'orange', sourceId: 'bot-mirror-1', isPaused: true });
  for (const eff of sourceEffects) eff();

  const latestMirrorGrad = [...mirrorCtx.fills].reverse().find(f => f && typeof f === 'object' && f.kind === 'linearGradient');
  assert.equal(latestMirrorGrad.stops[1].color, '#f97316', 'mirror must redraw with source color (#f97316) as soon as source registers');
});

test('rokAvatarParseCssColor supports 4-digit and 8-digit hex inks returned by Chromium getComputedStyle', () => {
  const { context } = load();
  assert.deepEqual(Array.from(context.rokAvatarParseCssColor('#22d3eecc') || []), [0x22, 0xd3, 0xee]);
  assert.deepEqual(Array.from(context.rokAvatarParseCssColor('#3b8f') || []), [0x33, 0xbb, 0x88]);
  // Fully transparent hex (#00000000 / #0000) must return null so avatar falls back instead of drawing invisible.
  assert.equal(context.rokAvatarParseCssColor('#00000000'), null);
  assert.equal(context.rokAvatarParseCssColor('#0000'), null);
});

test('rokRepaintClonedMarks paints unmounted cloned .sand-grok-bot-mark canvases at full parent size with non-black gradient', () => {
  const clonedCtx = recordingBrowserCanvas();
  const clonedCanvas = {
    tagName: 'CANVAS',
    clientWidth: 0,
    clientHeight: 0,
    width: 48,
    height: 48,
    parentElement: { clientWidth: 0, clientHeight: 0 },
    closest: () => markEl,
    getContext: () => clonedCtx,
  };
  const markEl = {
    tagName: 'SPAN',
    className: 'sand-grok-bot-mark',
    clientWidth: 72,
    clientHeight: 72,
    getAttribute: name => (name === 'data-rokbot-avatar-style' ? 'chassis' : name === 'data-rokbot-avatar-shape' ? 'star' : name === 'data-grok-state' ? 'idle' : null),
    querySelector: sel => (sel === 'canvas' ? clonedCanvas : null),
  };
  const documentElement = { classList: { contains: () => false }, dataset: {}, getAttribute: () => null };
  const document = {
    hidden: false,
    documentElement,
    createElement: () => ({ style: {} }),
    querySelectorAll: sel => (sel === '.sand-grok-bot-mark' ? [markEl] : []),
  };
  const getComputedStyle = () => ({ colorScheme: '', backgroundColor: '#ffffff', color: '', getPropertyValue: () => '' });
  const { context } = load({
    extra: {
      document,
      getComputedStyle,
      window: { ...eventTarget(), devicePixelRatio: 2 },
    },
  });
  const painted = context.__rokAvatarDraw.repaintClonedMarks();
  assert.equal(painted, 1, 'cloned mark canvas must be repainted');
  assert.equal(clonedCanvas.width, 144, 'cloned canvas resizes to crisp 72 * dpr(2)');
  assert.equal(clonedCanvas.height, 144, 'cloned canvas resizes to crisp 72 * dpr(2)');
  const bodyGrad = clonedCtx.fills.find(f => f && typeof f === 'object' && f.kind === 'linearGradient');
  assert.ok(bodyGrad, 'cloned canvas draws body gradient');
  assert.equal(bodyGrad.stops[1].color, '#06b6d4', 'no color + no theme vars falls back to non-black cyan preset');
  assert.ok(clonedCtx.fills.includes('#ffffff'), 'cloned canvas draws bright white eyes');
});
