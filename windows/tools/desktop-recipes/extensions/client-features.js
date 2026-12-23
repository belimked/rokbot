// Features offered by the Host (host/server/client-features.mjs), appended to the app module of
// the clients that have the Bot office. The user is asked once; the answer is kept on the Host per
// account and can be changed in Settings > General > Features (feature-settings.js). A Host that
// predates this offers nothing to ask about: the packaged features then work as they always did.
const ROK_FEATURES_STORAGE_KEY = 'rokbot.features.v1';
const ROK_FEATURES_REFRESH = 10 * 60000;
// What this client has a place for, and how to tell that its user already works with it.
const ROK_KNOWN_FEATURES = {
  office: { used: storage => { try { return Array.isArray(JSON.parse(storage?.getItem?.('rokbot.office.v1') ?? 'null')?.seen); } catch { return false; } } },
};

function rokFeaturesParse(value) {
  const text = (part, limit) => ({ zh: String(part?.zh ?? '').slice(0, limit), en: String(part?.en ?? '').slice(0, limit) });
  return (Array.isArray(value) ? value : []).filter(item => item && Object.hasOwn(ROK_KNOWN_FEATURES, item.id)).map(item => ({
    id: item.id, consent: Number.isInteger(item.consent) ? item.consent : 1, version: typeof item.version === 'string' ? item.version.slice(0, 64) : null,
    ...(typeof item.closet === 'string' && item.closet ? { closet: item.closet.slice(0, 64) } : {}),
    title: text(item.title, 60), description: text(item.description, 400), uses: text(item.uses, 400),
    enabled: typeof item.enabled === 'boolean' ? item.enabled : null, renew: item.renew === true }));
}

/** status: 'loading' | 'ready' | 'unsupported'; the last answer is shown until the Host has replied. */
function rokCreateFeatureStore(api, storage) {
  const listeners = new Set();
  let saved = null;
  try { saved = JSON.parse(storage?.getItem?.(ROK_FEATURES_STORAGE_KEY) ?? 'null'); } catch {}
  let state = { status: 'loading', features: rokFeaturesParse(saved?.features), unsupported: saved?.unsupported === true, later: [] }, at = 0, loading = null;
  const set = patch => { state = { ...state, ...patch }; for (const listener of [...listeners]) listener(); };
  const take = reply => {
    const unsupported = reply?.unsupported === true;
    set({ status: unsupported ? 'unsupported' : 'ready', unsupported, features: unsupported ? [] : rokFeaturesParse(reply?.features) });
    try { storage?.setItem?.(ROK_FEATURES_STORAGE_KEY, JSON.stringify({ unsupported, features: state.features })); } catch {}
  };
  const find = id => state.features.find(item => item.id === id) ?? null;
  const store = {
    getSnapshot: () => state,
    subscribe(listener) { listeners.add(listener); return () => listeners.delete(listener); },
    load({ force = false } = {}) {
      if (typeof api?.featuresList !== 'function') { if (state.status !== 'unsupported') set({ status: 'unsupported', unsupported: true, features: [] }); return Promise.resolve(); }
      if (loading) return loading;
      if (!force && at && Date.now() - at < ROK_FEATURES_REFRESH) return Promise.resolve();
      loading = (async () => {
        take(await api.featuresList());
        at = Date.now();
        // Whoever already works with a feature keeps it without being asked.
        for (const item of state.features) if (item.enabled === null && !item.renew && ROK_KNOWN_FEATURES[item.id].used(storage)) await store.choose(item.id, true);
      })().catch(error => console.warn('[rokbot] features:', error)).finally(() => { loading = null; });
      return loading;
    },
    async choose(id, enabled) { take(await api.featuresChoose({ id, enabled, consent: find(id)?.consent })); },
    later(id) { set({ later: [...state.later, id] }); },
    /** Whether to show the feature. While a changed request waits for an answer the packaged version stays. */
    shows(id) { const item = find(id); return state.unsupported || item?.enabled === true || item?.renew === true; },
    /** Whether to load the feature's code from the Host. */
    remote(id) { const item = find(id); return item?.enabled === true && Boolean(item.version) && typeof api?.featureFrameUrl === 'function'; },
    asking() { return state.status === 'ready' ? state.features.find(item => item.enabled === null && !state.later.includes(item.id)) ?? null : null; },
  };
  return store;
}

function rokFeatureStore() {
  if (!globalThis.__rokFeatures) {
    let storage = null;
    try { storage = globalThis.localStorage ?? null; } catch {}
    globalThis.__rokFeatures = rokCreateFeatureStore(globalThis.window?.localBot, storage);
  }
  return globalThis.__rokFeatures;
}

function RokUseFeatures() {
  const store = rokFeatureStore();
  return Z.useSyncExternalStore(store.subscribe, store.getSnapshot, store.getSnapshot);
}

/** Loads the list at start and when the window is used again, and asks about new features. */
function RokFeatureHost() {
  const store = rokFeatureStore(), available = rokOfficeAvailable();
  RokUseFeatures();
  const [settled, setSettled] = Z.useState(false);
  Z.useEffect(() => {
    if (!available) return undefined;
    const load = () => { if (!globalThis.document.hidden) void store.load(); };
    load();
    // Not in the first moments after the start, while the workspace is still arriving.
    const timer = setTimeout(() => setSettled(true), 2500), refresh = setInterval(load, ROK_FEATURES_REFRESH);
    globalThis.addEventListener('focus', load);
    return () => { clearTimeout(timer); clearInterval(refresh); globalThis.removeEventListener('focus', load); };
  }, [available]);
  const feature = available && settled ? store.asking() : null;
  if (!feature) return null;
  rokCanvasInstallCss();
  return rokCanvasPortal(Z.createElement(RokFeatureDialog, { key: feature.id, feature }));
}

function RokFeatureDialog({ feature }) {
  const store = rokFeatureStore(), [pending, setPending] = Z.useState(false), [error, setError] = Z.useState(null);
  const root = Z.useRef(null), text = value => rokOfficeText(value.zh, value.en);
  Z.useEffect(() => {
    const before = globalThis.document.activeElement;
    root.current?.focus();
    return () => { if (before?.isConnected) before.focus?.(); };
  }, []);
  // Escape answers nothing: the question comes back at the next start.
  const onKeyDown = event => {
    if (event.key === 'Escape') { event.preventDefault(); event.stopPropagation(); if (!pending) store.later(feature.id); }
    if (event.key !== 'Tab') return;
    const buttons = [...root.current.querySelectorAll('button:not(:disabled)')], edge = event.shiftKey ? buttons[0] : buttons.at(-1);
    if (!buttons.length || globalThis.document.activeElement === edge || globalThis.document.activeElement === root.current && event.shiftKey) { event.preventDefault(); (event.shiftKey ? buttons.at(-1) : buttons[0])?.focus(); }
  };
  const choose = async enabled => {
    setPending(true); setError(null);
    try { await store.choose(feature.id, enabled); }
    catch { setError(rokOfficeText('没有保存成功，请稍后再试。', 'Couldn’t save your choice. Try again later.')); setPending(false); }
  };
  return Q.jsx('div', { className: 'rok-cv-scrim', onKeyDown, children: Q.jsxs('div', { ref: root, tabIndex: -1, style: { outline: 'none' }, className: 'rok-cv-dialog', role: 'dialog', 'aria-modal': 'true',
    'aria-labelledby': 'rok-feature-title', 'aria-describedby': 'rok-feature-body', 'data-rok-feature': feature.id, children: [
      Q.jsx('h2', { id: 'rok-feature-title', children: feature.renew ? rokOfficeText(`“${feature.title.zh}”有更新，需要你确认`, `${feature.title.en} has changed and needs your approval`)
        : rokOfficeText(`新功能：${feature.title.zh}`, `New: ${feature.title.en}`) }),
      Q.jsxs('div', { id: 'rok-feature-body', style: { display: 'grid', gap: 8 }, children: [
        Q.jsx('p', { children: text(feature.description) }),
        Q.jsx('p', { children: text(feature.uses) }),
        Q.jsx('p', { children: rokOfficeText('以后可以在「设置 → 功能」里更改。', 'You can change this later in Settings > Features.') }),
      ] }),
      error ? Q.jsx('p', { className: 'rok-cv-note rok-cv-note--error', role: 'alert', children: error }) : null,
      Q.jsxs('div', { className: 'rok-cv-dialog__actions', children: [
        Q.jsx('button', { type: 'button', className: 'rok-cv-btn rok-cv-btn--outline', disabled: pending, onClick: () => void choose(false), children: rokOfficeText('暂不使用', 'Not now') }),
        Q.jsx('button', { type: 'button', className: 'rok-cv-btn rok-cv-btn--primary', disabled: pending, onClick: () => void choose(true), children: rokOfficeText('开启', 'Turn on') }),
      ] }),
    ] }) });
}
