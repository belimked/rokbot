// Settings > General > Features: what the Host offers to this client and this account's choice
// (stored by the app module, extensions/client-features.js).
const rokNoFeatures = { subscribe: () => () => {}, getSnapshot: () => rokNoFeatures.state, state: { features: [] } };
function RokFeatureSettings() {
  const store = globalThis.__rokFeatures ?? rokNoFeatures;
  const state = Q.useSyncExternalStore(store.subscribe, store.getSnapshot, store.getSnapshot);
  const [busy, setBusy] = Q.useState(null), [failed, setFailed] = Q.useState(null);
  Q.useEffect(() => { void store.load?.({ force: true }); }, [store]);
  if (!state.features.length) return null;
  const toggle = async feature => {
    setBusy(feature.id); setFailed(null);
    try { await store.choose(feature.id, feature.enabled !== true); }
    catch { setFailed(feature.id); }
    finally { setBusy(null); }
  };
  return $.jsx(qn, { anchorId: 'features', title: grokText('功能', 'Features'), children: state.features.map(feature => {
    const label = grokText(feature.title.zh, feature.title.en);
    const description = failed === feature.id ? grokText('无法保存设置', 'Could not save setting')
      : grokText(`${feature.description.zh}${feature.uses.zh}`, `${feature.description.en} ${feature.uses.en}`);
    return $.jsx(X, { anchorId: null, label, description, variant: 'card',
      children: $.jsx(q, { isChecked: feature.enabled === true, isDisabled: busy !== null, label, onToggle: () => void toggle(feature), size: 'md' }) }, feature.id);
  }) });
}
