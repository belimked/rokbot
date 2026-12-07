
// Appended to the original 1.7.0 General settings module. $, Q, J, q, bt, vr,
// qn, X and rt are its JSX runtime, React, button, toggle, dialog parts, account
// card styles, section, row and Select. The dialogs reuse the original modal parts.
function GrokAccountHost() {
  const [info, setInfo] = Q.useState({ host: 'RokBot Host', state: 'connecting', role: null, accountCount: 0 });
  Q.useEffect(() => {
    let alive = true;
    const sync = status => {
      if (!alive) return;
      setInfo(prev => ({
        host: status?.profile?.hostName || prev.host || 'RokBot Host',
        state: status?.state || prev.state || 'connecting',
        role: status?.role ?? prev.role,
        accountCount: prev.accountCount,
      }));
      if (typeof window.localBot?.getLocalStatus === 'function') {
        void window.localBot.getLocalStatus().then(res => {
          if (alive && res?.role) setInfo(prev => ({ ...prev, role: res.role }));
        }).catch(() => {});
      }
      if (typeof window.localBot?.listAccounts === 'function') {
        void window.localBot.listAccounts().then(res => {
          if (alive && Array.isArray(res?.accounts)) setInfo(prev => ({ ...prev, accountCount: res.accounts.length }));
        }).catch(() => {});
      }
    };
    void window.localBot.connectionStatus().then(sync).catch(() => {});
    const release = window.localBot.onConnectionChanged(sync);
    return () => { alive = false; release?.(); };
  }, []);
  const stateLabel = info.state === 'online'
    ? grokText('已连接', 'Connected')
    : info.state === 'connecting'
      ? grokText('正在连接', 'Connecting')
      : grokText('正在重新连接', 'Reconnecting');
  const roleLabel = info.role === 'member' ? grokText('普通用户', 'Member') : grokText('管理员', 'Admin');
  return $.jsxs('span', { className: 'grok-account-summary', children: [
    $.jsx('span', { className: 'grok-host-status', 'data-online': info.state === 'online', children: stateLabel }),
    $.jsx('span', { 'aria-hidden': true, children: '·' }),
    $.jsx('span', { children: info.host }),
    info.role ? $.jsx('span', { className: 'grok-account-pill', 'data-role': info.role === 'member' ? 'member' : 'admin', children: roleLabel }) : null,
    info.accountCount > 1 ? $.jsx('span', { className: 'grok-account-pill', children: grokText(`${info.accountCount} 个账号`, `${info.accountCount} accounts`) }) : null,
  ] });
}
const grokInputClass = 'sand-9f619 sand-h8yej3 sand-dj266r sand-14z9mp sand-at24cr sand-1lziwak sand-1yrsyyn sand-2vl965 sand-10b6aqq sand-e2zdcy sand-mkeg23 sand-1y0btm7 sand-17tbahu sand-vk9egn sand-ur7f20 sand-10e981r sand-tyxrsu sand-jb2p0i sand-fc7y3v sand-1yxxptd sand-1t137rt sand-1h7ufjq';
const grokConnectionStyles = `
.grok-host-dialog{width:min(440px,calc(100vw - 32px))!important;max-width:calc(100vw - 32px)!important;height:auto!important;max-height:calc(100vh - 32px);overflow:auto}
.grok-host-dialog .grok-host-content{padding:30px;min-width:0;display:grid;gap:24px}
.grok-host-dialog header{display:grid;gap:10px;text-align:left}
.grok-host-dialog .grok-host-brand{display:flex;align-items:center;justify-content:space-between;margin-bottom:6px}
.grok-host-dialog .grok-host-brand img{display:block;width:44px;height:44px}
.grok-host-dialog .sand-dialog__title{font-size:24px;line-height:1.25;letter-spacing:-.45px;text-align:left}
.grok-host-identity{display:flex;align-items:center;gap:16px;min-width:0;padding:2px 0 4px}
.grok-host-avatar{width:64px;height:64px;border-radius:50%;flex:0 0 64px;object-fit:cover;background:color-mix(in srgb,currentColor 7%,transparent)}
.grok-host-avatar-fallback{display:grid;place-items:center;font-size:25px;font-weight:500}
.grok-host-person{min-width:0;display:grid;gap:7px}
.grok-host-person strong{font-size:21px;line-height:1.25;letter-spacing:-.4px;font-weight:550;overflow-wrap:anywhere}
.grok-host-person span{font-size:12px;opacity:.5}
.grok-host-details{padding:16px;border:1px solid color-mix(in srgb,currentColor 10%,transparent);background:color-mix(in srgb,currentColor 3%,transparent);border-radius:14px;display:grid;gap:14px;min-width:0}
.grok-host-detail{display:flex;align-items:baseline;justify-content:space-between;gap:18px;min-width:0;font-size:13px;line-height:1.5}
.grok-host-detail>span:first-child{opacity:.55;flex-shrink:0}
.grok-host-detail>span:last-child{text-align:right;overflow-wrap:anywhere;min-width:0}
.grok-host-status{display:inline-flex;align-items:center;gap:7px}
.grok-host-status:before{content:'';width:6px;height:6px;border-radius:50%;background:#b49a60;flex-shrink:0}
.grok-host-status[data-online=true]:before{background:#62ad87}
.grok-host-paired-actions{justify-content:space-between!important;margin-top:2px!important}
.grok-host-fields{display:grid;gap:20px;min-width:0}
.grok-host-fields label{display:grid;gap:8px;font-size:13px;min-width:0}
.grok-host-fields input,.grok-host-fields select{min-width:0;width:100%;height:44px;padding:10px 12px;font-size:14px}
.grok-host-error{color:var(--sand-text-error,#df6464);margin:0;font-size:13px;line-height:1.5;overflow-wrap:anywhere}
.grok-host-success{color:#62ad87;margin:0;font-size:13px;line-height:1.5;overflow-wrap:anywhere}
.grok-host-hint{opacity:.7;margin:0;font-size:12px;line-height:1.5;overflow-wrap:anywhere}
.grok-host-actions{display:flex;justify-content:flex-end;gap:8px;margin-top:0;flex-wrap:wrap}
.grok-account-summary{display:inline-flex;align-items:center;gap:6px;flex-wrap:wrap}
.grok-account-pill{display:inline-flex;align-items:center;padding:1px 7px;border-radius:999px;font-size:11px;line-height:1.4;border:1px solid color-mix(in srgb,currentColor 18%,transparent);opacity:.85}
.grok-host-summary-card{padding:16px;border:1px solid color-mix(in srgb,currentColor 10%,transparent);background:color-mix(in srgb,currentColor 3%,transparent);border-radius:14px;display:grid;gap:14px;min-width:0}
.grok-host-person-meta{display:flex;align-items:center;gap:6px;flex-wrap:wrap;font-size:12px;opacity:.75}
.grok-host-accounts-head{display:flex;align-items:center;justify-content:space-between;gap:10px;flex-wrap:wrap}
.grok-host-accounts-head>span{font-size:13px;font-weight:550;opacity:.85}
.grok-host-account-row{display:flex;align-items:center;justify-content:space-between;gap:12px;padding:8px 10px;border-radius:10px;background:color-mix(in srgb,currentColor 4%,transparent);min-width:0}
.grok-host-account-info{display:grid;gap:2px;min-width:0;flex:1}
.grok-host-account-info strong{font-size:13px;font-weight:550;overflow-wrap:anywhere}
.grok-host-account-info span{font-size:11px;opacity:.65;overflow-wrap:anywhere}
.grok-host-account-actions{display:inline-flex;align-items:center;gap:6px;flex-shrink:0}
.grok-host-mode-toggle{display:grid;grid-template-columns:1fr 1fr;gap:6px;padding:4px;border-radius:10px;border:1px solid color-mix(in srgb,currentColor 12%,transparent);background:color-mix(in srgb,currentColor 3%,transparent)}
.grok-host-mode-btn{border:0;border-radius:7px;padding:7px 10px;background:transparent;color:inherit;font-size:12px;font-weight:500;cursor:pointer;opacity:.72}
.grok-host-mode-btn[aria-pressed=true]{background:color-mix(in srgb,currentColor 12%,transparent);opacity:1;font-weight:600}
.grok-account-name{display:inline-flex;align-items:center;gap:8px;max-width:100%;width:fit-content;border:0;padding:0;background:none;color:inherit;font:inherit;text-align:left;cursor:pointer}
.grok-account-name span{overflow:hidden;text-overflow:ellipsis;white-space:nowrap}
.grok-account-name svg{width:14px;height:14px;flex:none;opacity:0;transition:opacity .12s}
.grok-account-name:hover svg,.grok-account-name:focus-visible svg{opacity:.5}
.grok-account-name:focus-visible{outline:2px solid currentColor;outline-offset:4px;border-radius:3px}
.rok-model-dialog{width:min(760px,calc(100vw - 32px))!important;max-width:calc(100vw - 32px)!important;height:auto!important;max-height:calc(100vh - 32px);overflow:auto}
.rok-model-dialog .grok-host-content{padding:24px;gap:16px}
.rok-model-settings-root{display:grid;gap:20px;min-width:0}
.rok-model-view{display:grid;gap:18px;min-width:0}
.rok-model-row{display:flex;align-items:center;justify-content:space-between;gap:12px;padding:12px 16px;min-height:48px;border-bottom:.5px solid var(--sand-border-tertiary-translucent,color-mix(in srgb,currentColor 10%,transparent));flex-wrap:wrap}
.rok-model-row:last-child{border-bottom:0}
.rok-model-row-main{display:grid;gap:4px;min-width:0;flex:1}
.rok-model-row-title{display:flex;align-items:center;gap:6px;flex-wrap:wrap;min-width:0}
.rok-model-row-main strong{font-size:13.5px;font-weight:500;color:var(--sand-text-primary,inherit);overflow-wrap:anywhere}
.rok-model-row-main span,.rok-model-row-sub{font-size:12px;color:var(--sand-text-tertiary,color-mix(in srgb,currentColor 60%,transparent));overflow-wrap:anywhere}
.rok-model-tags{display:flex;flex-wrap:wrap;gap:5px;align-items:center}
.rok-model-tag{display:inline-flex;align-items:center;gap:4px;padding:2px 8px;border-radius:var(--cursor-radius-full,999px);font-size:11px;line-height:1.45;background:var(--sand-bg-secondary,color-mix(in srgb,currentColor 7%,transparent));color:var(--sand-text-secondary,inherit);white-space:nowrap}
.rok-model-tag-ok{background:color-mix(in srgb,#22a06b 14%,transparent);color:#1f845a}
:root[data-theme*="dark"] .rok-model-tag-ok{color:#5fd39f}
.rok-model-tag-warn{background:color-mix(in srgb,#d97706 14%,transparent);color:#b45309}
:root[data-theme*="dark"] .rok-model-tag-warn{color:#f5b041}
.rok-model-form{padding:14px 16px;border-top:.5px solid var(--sand-border-tertiary-translucent,color-mix(in srgb,currentColor 10%,transparent));background:var(--sand-bg-quaternary,color-mix(in srgb,currentColor 3%,transparent));display:grid;gap:12px;min-width:0}
.rok-model-form label{display:grid;gap:6px;font-size:12.5px;font-weight:500;color:var(--sand-text-secondary,inherit);min-width:0}
.rok-model-grid2{display:grid;grid-template-columns:repeat(2,minmax(0,1fr));gap:12px}
@media (max-width:560px){.rok-model-grid2{grid-template-columns:minmax(0,1fr)}}
.rok-model-inline{display:flex;gap:8px;align-items:center;flex-wrap:wrap;min-width:0}
.rok-model-input{min-width:0;width:100%;height:34px!important;padding:6px 10px!important;font-size:13px!important;border-radius:var(--cursor-radius-lg,8px)!important;background:var(--sand-bg-elevated,transparent)!important;border:.5px solid var(--sand-border-secondary-translucent,color-mix(in srgb,currentColor 18%,transparent))!important;color:var(--sand-text-primary,inherit)!important;box-sizing:border-box}
.rok-model-inline>.rok-model-input{flex:1 1 140px}
.rok-select-wrap{display:block;min-width:0;flex:1 1 160px}
.rok-select-wrap>.sand-jp7ctv{display:block;width:100%}
.rok-select-wrap-effort{flex:0 1 136px;min-width:108px}
.rok-model-efforts{display:flex;flex-wrap:wrap;gap:6px}
.rok-model-effort-pill{display:inline-flex;align-items:center;gap:5px;padding:4px 10px;border-radius:var(--cursor-radius-full,999px);border:.5px solid var(--sand-border-secondary-translucent,color-mix(in srgb,currentColor 16%,transparent));background:var(--sand-bg-elevated,transparent);color:var(--sand-text-secondary,inherit);font:inherit;font-size:12px;cursor:pointer;user-select:none;transition:background-color .14s,border-color .14s,color .14s}
.rok-model-effort-pill:hover{background:var(--sand-bg-hover,color-mix(in srgb,currentColor 5%,transparent))}
.rok-model-effort-pill[data-checked="true"]{border-color:var(--sand-border-primary-translucent,color-mix(in srgb,currentColor 40%,transparent));background:var(--sand-bg-active,color-mix(in srgb,currentColor 10%,transparent));color:var(--sand-text-primary,inherit);font-weight:500}
.rok-model-effort-pill:focus-visible{outline:2px solid currentColor;outline-offset:1px}
.rok-model-effort-check{display:inline-flex;align-items:center;justify-content:center;width:13px;height:13px;border-radius:999px;border:1px solid var(--sand-border-primary-translucent,color-mix(in srgb,currentColor 30%,transparent));flex:none}
.rok-model-effort-pill[data-checked="true"] .rok-model-effort-check{background:var(--sand-bg-primary,#1c1c1c);border-color:var(--sand-bg-primary,#1c1c1c);color:var(--sand-text-on-primary,#fff)}
.rok-model-effort-check svg{width:8px;height:8px;stroke:currentColor;stroke-width:2.4;fill:none;stroke-linecap:round;stroke-linejoin:round;opacity:0}
.rok-model-effort-pill[data-checked="true"] .rok-model-effort-check svg{opacity:1}
.rok-model-scenario-row{display:grid;grid-template-columns:minmax(108px,140px) minmax(0,1.4fr) minmax(104px,.85fr);gap:10px;align-items:center;padding:10px 16px;min-height:48px;border-bottom:.5px solid var(--sand-border-tertiary-translucent,color-mix(in srgb,currentColor 10%,transparent))}
.rok-model-scenario-row:last-child{border-bottom:0}
@media (max-width:580px){.rok-model-scenario-row{grid-template-columns:minmax(0,1fr)}}
.rok-model-scenario-label{display:grid;gap:2px;min-width:0}
.rok-model-scenario-label strong{font-size:13.5px;font-weight:500;color:var(--sand-text-primary,inherit)}
.rok-model-scenario-label span{font-size:12px;color:var(--sand-text-tertiary,color-mix(in srgb,currentColor 58%,transparent));overflow:hidden;text-overflow:ellipsis;white-space:nowrap}
.rok-model-empty{margin:0;padding:14px 16px;font-size:13px;color:var(--sand-text-tertiary,color-mix(in srgb,currentColor 60%,transparent))}
.rok-model-footer{display:flex;align-items:center;justify-content:space-between;gap:10px;flex-wrap:wrap;padding-top:2px}
.rok-avatar-settings{display:grid;gap:12px;padding:8px 16px 12px}
.rok-avatar-settings-head{display:grid;gap:3px}
.rok-avatar-settings-head strong{font-size:14px;font-weight:500;color:var(--sand-text-primary,inherit)}
.rok-avatar-settings-head span{font-size:12.5px;color:var(--sand-text-tertiary,color-mix(in srgb,currentColor 62%,transparent));line-height:1.45}
.rok-avatar-grid{display:grid;grid-template-columns:repeat(3,minmax(0,1fr));gap:8px}
.rok-avatar-card{position:relative;display:flex;flex-direction:column;align-items:center;gap:6px;padding:12px 8px 10px;border-radius:var(--cursor-radius-xl,12px);border:1px solid var(--sand-border-tertiary-translucent,color-mix(in srgb,currentColor 10%,transparent));background:var(--sand-bg-pane,transparent);color:inherit;text-align:center;cursor:pointer;transition:border-color .14s,background-color .14s,transform .14s}
.rok-avatar-card:hover{border-color:var(--sand-border-secondary-translucent,color-mix(in srgb,currentColor 22%,transparent));background:var(--sand-bg-hover,color-mix(in srgb,currentColor 4%,transparent))}
.rok-avatar-card:focus-visible{outline:2px solid currentColor;outline-offset:2px}
.rok-avatar-card[data-selected=true]{border-color:var(--sand-border-primary-translucent,color-mix(in srgb,currentColor 42%,transparent));background:var(--sand-bg-quaternary,color-mix(in srgb,currentColor 5%,transparent))}
.rok-avatar-check{position:absolute;top:7px;right:7px;width:16px;height:16px;border-radius:999px;display:grid;place-items:center;background:var(--sand-bg-primary,currentColor);color:var(--sand-text-on-primary,Canvas);font-size:10px;line-height:1;opacity:0;transition:opacity .14s}
.rok-avatar-card[data-selected=true] .rok-avatar-check{opacity:1}
.rok-avatar-check svg{width:10px;height:10px;stroke:currentColor;stroke-width:2.2;fill:none;stroke-linecap:round;stroke-linejoin:round}
.rok-avatar-preview{width:44px;height:44px;display:grid;place-items:center;flex:none}
.rok-avatar-preview canvas{width:44px;height:44px;display:block}
.rok-avatar-title{display:inline-flex;align-items:center;justify-content:center;gap:4px;font-size:12px;font-weight:550;line-height:1.25;flex-wrap:wrap}
.rok-avatar-badge{font-size:10px;font-weight:500;padding:1px 5px;border-radius:999px;border:1px solid color-mix(in srgb,currentColor 18%,transparent);opacity:.78}
.rok-avatar-desc{font-size:11px;opacity:.62;line-height:1.3}
@media(prefers-reduced-motion:reduce){.grok-account-name svg,.rok-avatar-card,.rok-avatar-check{transition:none}}
@media(max-width:520px){.rok-avatar-grid{grid-template-columns:repeat(2,minmax(0,1fr))}}
@media(max-width:480px){.grok-host-dialog .grok-host-content,.rok-model-dialog .grok-host-content{padding:22px 18px}.grok-host-dialog .sand-dialog__title{font-size:22px}}
`;
const grokBlockComposedEnter = composing => event => {
  if (event.key === 'Enter' && (event.nativeEvent.isComposing || event.keyCode === 229)) event.preventDefault();
};
function GrokAccountName({ className, name, onCommit }) {
  const [open, setOpen] = Q.useState(false), [value, setValue] = Q.useState(name);
  const [busy, setBusy] = Q.useState(false), [error, setError] = Q.useState('');
  const input = Q.useRef(null), composing = Q.useRef(false), submitting = Q.useRef(false);
  const edit = () => { setValue(name); setError(''); setOpen(true); };
  const save = async event => {
    event.preventDefault();
    if (submitting.current || !value.trim()) return;
    submitting.current = true; setBusy(true); setError('');
    try { await onCommit(value.trim()); setOpen(false); }
    catch (failure) { setError(failure.message || grokText('保存失败，请重试。', 'Could not save. Try again.')); }
    finally { submitting.current = false; setBusy(false); }
  };
  return $.jsxs($.Fragment, { children: [
    $.jsx('style', { children: grokConnectionStyles }),
    $.jsxs('button', { type: 'button', className: `grok-account-name ${className}`, onClick: edit,
      'aria-label': grokText('修改账户名称', 'Edit account name'), children: [$.jsx('span', { children: name }),
        $.jsx('svg', { viewBox: '0 0 24 24', fill: 'none', stroke: 'currentColor', strokeWidth: 1.5, 'aria-hidden': true,
          children: $.jsx('path', { d: 'm16 3 5 5L8 21H3v-5L16 3Zm-2 2 5 5' }) })] }),
    open ? $.jsxs(bt.Root, { open: true, onOpenChange: setOpen, size: 'sm',
      className: 'grok-host-dialog', 'aria-label': grokText('修改账户名称', 'Edit account name'), initialFocus: input, children: [
      $.jsx(bt.CloseButton, {}),
      $.jsxs('form', { className: 'grok-host-content', onSubmit: save, children: [
        $.jsx('header', { children: $.jsx(bt.Title, { children: grokText('修改账户名称', 'Edit account name') }) }),
        $.jsx('div', { className: 'grok-host-fields', children:
          $.jsxs('label', { children: [grokText('账户名称', 'Account name'), $.jsx('input', { ref: input, className: grokInputClass,
            value, maxLength: 80, required: true, disabled: busy, 'aria-label': grokText('账户名称', 'Account name'),
            onChange: event => setValue(event.currentTarget.value),
            onCompositionStart: () => { composing.current = true; }, onCompositionEnd: () => { composing.current = false; },
            onKeyDown: grokBlockComposedEnter(composing) })] }) }),
        error ? $.jsx('p', { className: 'grok-host-error', role: 'alert', children: error }) : null,
        $.jsxs('div', { className: 'grok-host-actions', children: [
          $.jsx(bt.Action, { type: 'button', variant: 'secondary', onClick: () => setOpen(false), disabled: busy, children: grokText('取消', 'Cancel') }),
          $.jsx(bt.Action, { type: 'submit', variant: 'primary', disabled: busy || !value.trim(), pending: busy, children: grokText('保存', 'Save') })] })] })] }) : null,
  ] });
}
function GrokRealtimeVoiceSettings() {
  const [enabled, setEnabled] = Q.useState(false), [busy, setBusy] = Q.useState(true), [error, setError] = Q.useState('');
  Q.useEffect(() => {
    let alive = true;
    void window.localBot.getVoicePreference().then(value => { if (alive) { setEnabled(value === true); setBusy(false); } })
      .catch(() => { if (alive) setError(grokText('无法读取设置', 'Could not load setting')); });
    const release = window.localBot.onVoicePreferenceChanged(value => { if (alive) setEnabled(value === true); });
    return () => { alive = false; release(); };
  }, []);
  const toggle = async () => {
    setBusy(true); setError('');
    try { setEnabled(await window.localBot.setVoicePreference(!enabled)); }
    catch { setError(grokText('无法保存设置', 'Could not save setting')); }
    finally { setBusy(false); }
  };
  const label = grokText('实时语音（实验性）', 'Realtime voice (Experimental)');
  return $.jsx(qn, { anchorId: 'voice', title: grokText('语音', 'Voice'), children: $.jsx(X, {
    anchorId: null, label, description: error || null, variant: 'card',
    children: $.jsx(q, { isChecked: enabled, isDisabled: busy, label, onToggle: toggle, size: 'md' }),
  }) });
}

// Settings > General > Chat list: the session list arrangement of this client
// (stored by the app module, extensions/list-arrangement.js).
function rokListSettingsStore() {
  return globalThis.__rokListArrangement ?? null;
}
const rokListNoStore = { subscribe: () => () => {}, getSnapshot: () => ({ mode: 'default', collapsed: [] }) };
function RokListArrangementSettings() {
  const store = rokListSettingsStore() ?? rokListNoStore;
  const state = Q.useSyncExternalStore(store.subscribe, store.getSnapshot, store.getSnapshot);
  const label = grokText('按最后消息时间排列', 'Sort by last message');
  const description = grokText('最新消息在前，分为「待处理」「进行中」「未读」「已读」四组，与安卓端一致；关闭后恢复默认排列。',
    'Newest message first, in the four groups the Android app uses: Needs attention, In progress, Unread and Read. Turn off for the default order.');
  return $.jsx(qn, { anchorId: 'list-arrangement', title: grokText('会话列表', 'Chat list'), children: $.jsx(X, {
    anchorId: null, label, description, variant: 'card',
    children: $.jsx(q, { isChecked: state.mode === 'activity', isDisabled: store === rokListNoStore, label,
      onToggle: () => store.setMode?.(state.mode === 'activity' ? 'default' : 'activity'), size: 'md' }),
  }) });
}

const ROK_AVATAR_FALLBACK_STYLES = [
  { id: 'chassis', zh: '机甲灵偶', en: 'RokBot Chassis', descZh: '全形状兼容 + 脉冲信号灯', descEn: 'Shape-aware + pulse beacon', defaultColor: 'cyan', previewShape: 'blob' },
  { id: 'antenna', zh: '双天线波波', en: 'Twin Antenna', descZh: '弹性双天线 + 玻璃面罩', descEn: 'Spring antennas + glass visor', defaultColor: 'violet', previewShape: 'cloud' },
  { id: 'visor', zh: '赛博护目镜', en: 'Cyber Visor', descZh: '极客切角框 + 扫描灯带', descEn: 'Cyber visor + scanner LED', defaultColor: 'orange', previewShape: 'hex' },
  { id: 'pixel', zh: '像素精灵', en: 'Pixel Sprite', descZh: '点阵 LED 屏 + 节奏灯条', descEn: 'LED matrix + status bar', defaultColor: 'green', previewShape: 'star' },
  { id: 'orb', zh: '流体光球', en: 'Fluid Orb', descZh: '呼吸微动 + 轨道卫星', descEn: 'Breathing shape + orbiting dot', defaultColor: 'magenta', previewShape: 'heart' },
  { id: 'official', zh: '官方原版', en: 'Official', descZh: '保留官方动态流体球', descEn: 'Original dynamic fluid orb', defaultColor: 'blue', previewShape: 'blob' },
];
const rokAvatarNoStore = { subscribe: () => () => {}, getSnapshot: () => ({ style: 'chassis' }) };

function RokAvatarPreviewCanvas({ styleId, shape, color, active }) {
  const ref = Q.useRef(null);
  Q.useEffect(() => {
    if (styleId === 'official') return undefined;
    const canvas = ref.current;
    const drawApi = globalThis.__rokAvatarDraw;
    if (!canvas || !drawApi) return undefined;
    let raf = 0;
    let lastDraw = 0;
    let blinkAt = (globalThis.performance?.now?.() ?? 0) / 1000 + 1.0 + Math.random() * 2.0;
    const render = nowMs => {
      const dpr = Math.min(globalThis.window?.devicePixelRatio || 1, 2);
      const size = 44;
      const px = Math.round(size * dpr);
      if (canvas.width !== px || canvas.height !== px) {
        canvas.width = px;
        canvas.height = px;
      }
      const ctx = canvas.getContext?.('2d');
      if (!ctx) return;
      const t = nowMs / 1000;
      let blink = 0;
      if (t >= blinkAt) {
        const dt = t - blinkAt;
        if (dt < 0.16) blink = Math.sin((dt / 0.16) * Math.PI);
        else blinkAt = t + 2.6 + Math.random() * 2.2;
      }
      const isLight = drawApi.isLight();
      const pal = drawApi.palette(color, null, isLight);
      ctx.save();
      ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
      ctx.clearRect(0, 0, size, size);
      drawApi.draw(ctx, styleId, shape || 'blob', size, t, { x: 0, y: 0 }, blink, { angle: 0, bounce: 0 }, active ? 'thinking' : 'idle', pal, isLight, null, active);
      ctx.restore();
      lastDraw = nowMs;
    };
    const tick = nowMs => {
      raf = 0;
      if (globalThis.document?.hidden) return;
      if (nowMs - lastDraw >= 32) render(nowMs);
      raf = globalThis.requestAnimationFrame?.(tick) ?? 0;
    };
    render(globalThis.performance?.now?.() ?? 0);
    const reduced = Boolean(globalThis.window?.matchMedia?.('(prefers-reduced-motion: reduce)')?.matches);
    if (!reduced) raf = globalThis.requestAnimationFrame?.(tick) ?? 0;
    const onVis = () => {
      if (!globalThis.document?.hidden && !reduced && !raf) raf = globalThis.requestAnimationFrame?.(tick) ?? 0;
    };
    globalThis.document?.addEventListener?.('visibilitychange', onVis);
    return () => {
      if (raf) globalThis.cancelAnimationFrame?.(raf);
      globalThis.document?.removeEventListener?.('visibilitychange', onVis);
    };
  }, [styleId, shape, color, active]);

  if (styleId === 'official') {
    return $.jsxs('svg', {
      width: 44, height: 44, viewBox: '0 0 44 44', 'aria-hidden': true,
      children: [
        $.jsx('defs', { children: $.jsxs('linearGradient', { id: 'rok-official-orb-grad', x1: '0', y1: '0', x2: '0', y2: '1', children: [
          $.jsx('stop', { offset: '0%', stopColor: '#60a5fa' }),
          $.jsx('stop', { offset: '55%', stopColor: '#3b82f6' }),
          $.jsx('stop', { offset: '100%', stopColor: '#1d4ed8' }),
        ] }) }),
        $.jsx('path', { d: 'M22 6C30.8 6 37 11.4 37.8 20.4C38.6 29.8 31.6 38 21.8 38C12 38 5.6 30.8 6.3 21.2C7 11.8 13.2 6 22 6Z', fill: 'url(#rok-official-orb-grad)' }),
        $.jsx('rect', { x: 14.5, y: 15.8, width: 4.5, height: 9.8, rx: 2.25, fill: '#ffffff' }),
        $.jsx('rect', { x: 24.5, y: 15.8, width: 4.5, height: 9.8, rx: 2.25, fill: '#ffffff' }),
      ],
    });
  }
  return $.jsx('canvas', { ref, width: 88, height: 88 });
}

function RokAvatarStyleSettings() {
  const store = globalThis.__rokAvatarStyle ?? rokAvatarNoStore;
  const state = Q.useSyncExternalStore(store.subscribe, store.getSnapshot, store.getSnapshot);
  const styles = globalThis.__rokAvatarDraw?.styles ?? ROK_AVATAR_FALLBACK_STYLES;
  const title = grokText('Bot 动态图标', 'Bot avatar style');
  const subtitle = grokText('风格选择', 'Icon style');
  const description = grokText('每个主题均完整保留全部 26 种 Bot 形状与各自配色（快速添加与外观编辑同步），也可随时切回官方原版。',
    'Every theme renders all 26 Bot shapes and colors across Quick-Add and appearance settings, or switch back to the official orb.');
  return $.jsxs($.Fragment, { children: [
    $.jsx('style', { children: grokConnectionStyles }),
    $.jsx(qn, {
      anchorId: 'avatar-style',
      title,
      children: $.jsxs('div', {
        className: 'rok-avatar-settings',
        children: [
          $.jsxs('div', {
            className: 'rok-avatar-settings-head',
            children: [
              $.jsx('strong', { children: subtitle }),
              $.jsx('span', { children: description }),
            ],
          }),
          $.jsx('div', {
            className: 'rok-avatar-grid',
            role: 'radiogroup',
            'aria-label': title,
            children: styles.map(item => {
              const selected = state.style === item.id;
              const name = grokText(item.zh, item.en);
              const desc = grokText(item.descZh, item.descEn);
              return $.jsxs('button', {
                type: 'button',
                role: 'radio',
                'aria-checked': selected,
                'aria-label': name,
                'data-selected': selected,
                'data-rok-avatar-option': item.id,
                disabled: store === rokAvatarNoStore,
                className: 'rok-avatar-card',
                onClick: () => store.setStyle?.(item.id),
                children: [
                  $.jsx('span', {
                    className: 'rok-avatar-check',
                    'aria-hidden': true,
                    children: $.jsx('svg', { viewBox: '0 0 12 12', children: $.jsx('path', { d: 'M2.5 6.2 5 8.7 9.6 3.5' }) }),
                  }),
                  $.jsx('span', {
                    className: 'rok-avatar-preview',
                    children: $.jsx(RokAvatarPreviewCanvas, { styleId: item.id, shape: item.previewShape, color: item.defaultColor, active: selected }),
                  }),
                  $.jsxs('span', {
                    className: 'rok-avatar-title',
                    children: [
                      $.jsx('span', { children: name }),
                      item.id === 'chassis' ? $.jsx('span', { className: 'rok-avatar-badge', children: grokText('默认', 'Default') }) : null,
                    ],
                  }),
                  $.jsx('span', { className: 'rok-avatar-desc', children: desc }),
                ],
              }, item.id);
            }),
          }),
        ],
      }),
    }),
  ] });
}

const ROK_EMPTY_SELECT = '__rok_empty__';
function RokOfficialSelect({
  value,
  options,
  onChange,
  disabled = false,
  ariaLabel,
  placeholder,
  variant = 'secondary',
  size = 'md',
  placement = 'bottom-start',
  hug = false,
  matchAnchorWidth = true,
  className = '',
}) {
  const mappedOptions = (options ?? []).map(opt => ({
    value: opt.value === '' ? ROK_EMPTY_SELECT : opt.value,
    label: opt.label,
    ...(opt.description !== undefined ? { description: opt.description } : {}),
    ...(opt.disabled !== undefined ? { disabled: opt.disabled } : {}),
  }));
  const mappedValue = value === '' ? ROK_EMPTY_SELECT : value;
  return $.jsx('div', {
    className: `rok-select-wrap${className ? ` ${className}` : ''}`,
    children: $.jsx(rt, {
      'aria-label': ariaLabel,
      disabled,
      options: mappedOptions,
      value: mappedValue,
      placeholder,
      variant,
      size,
      placement,
      hug,
      matchAnchorWidth,
      onValueChange: next => {
        if (next === null || next === undefined) return;
        onChange(next === ROK_EMPTY_SELECT ? '' : String(next));
      },
    }),
  });
}

const ROK_MODEL_FORMATS = [
  ['openai', 'OpenAI Chat Completions'],
  ['openai-responses', 'OpenAI Responses'],
  ['anthropic', 'Anthropic Messages'],
];
const ROK_DEFAULT_URLS = {
  openai: 'https://api.openai.com/v1',
  'openai-responses': 'https://api.openai.com/v1',
  anthropic: 'https://api.anthropic.com',
};
const ROK_EFFORTS = ['none', 'minimal', 'low', 'medium', 'high', 'xhigh', 'max'];
const ROK_SCENARIOS = [
  ['suggestions', '输入建议', 'Suggestions'],
  ['summarization', '对话摘要', 'Summarization'],
  ['memoryExtraction', '记忆提取', 'Memory extraction'],
  ['autoReview', '自动审查', 'Auto review'],
  ['subagent', '子代理', 'Subagent'],
  ['automation', '定时任务', 'Automation'],
  ['proactive', '任务进度与主动提醒', 'Proactive & progress'],
];
const ROK_SCENARIO_KEYS = ROK_SCENARIOS.map(item => item[0]);
const ROK_BINARY_TOKEN_LABELS = new Map([
  [1048576, '1M'],
  [2097152, '2M'],
  [524288, '512K'],
  [262144, '256K'],
  [131072, '128K'],
  [65536, '64K'],
  [32768, '32K'],
  [16384, '16K'],
]);
const ROK_ID_RE = /^[A-Za-z0-9][A-Za-z0-9_-]{0,63}$/;
const ROK_AGENT_ID_RE = /^[A-Za-z0-9][A-Za-z0-9_-]{0,127}$/;

function rokEmptyRouting() {
  return { version: 1, providers: [], profiles: [], defaultRoute: null, botRoutes: {}, scenarioRoutes: {}, adaptiveRouting: null };
}
function rokUid(prefix) {
  return `${prefix}_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 7)}`;
}
function rokParseTokenCount(value) {
  const source = String(value ?? '').trim();
  if (!source) return 0;
  const match = source.match(/^(\d+(?:\.\d*)?|\.\d+)\s*([km]?)$/i);
  if (!match) return NaN;
  const precision = { '': 0, k: 3, m: 6 }[match[2].toLowerCase()];
  const [whole, decimals = ''] = match[1].split('.');
  const fraction = decimals.replace(/0+$/, '');
  if (fraction.length > precision) return NaN;
  const number = Number((whole || '0') + fraction.padEnd(precision, '0'));
  return Number.isSafeInteger(number) && number <= 100_000_000 ? number : NaN;
}
function rokFormatTokenCount(value) {
  if (!value) return '';
  const binaryLabel = ROK_BINARY_TOKEN_LABELS.get(value);
  if (binaryLabel) return binaryLabel;
  if (value >= 1_000_000) return `${(value / 1_000_000).toFixed(2).replace(/\.?0+$/, '')}M`;
  if (value >= 1_000) return `${(value / 1_000).toFixed(1).replace(/\.?0+$/, '')}K`;
  return String(value);
}
function rokNormalizeApiError(resOrErr, fallback) {
  const status = resOrErr?.status ?? resOrErr?.httpStatus ?? null;
  const message = resOrErr?.error ?? resOrErr?.message ?? fallback;
  return { status, message: String(message || fallback) };
}
function rokEffortFor(profile, value) {
  return profile?.efforts?.includes(value) ? value : 'default';
}
function rokNormalizeRoute(route, profiles) {
  const byId = new Map(profiles.map(p => [p.id, p]));
  const primary = byId.get(route?.profileId) ?? profiles[0];
  if (!primary) return null;
  const seen = new Set([primary.id]);
  const fallbacks = [];
  for (const item of route?.fallbacks ?? []) {
    const p = byId.get(item?.profileId);
    if (!p || seen.has(p.id)) continue;
    seen.add(p.id);
    fallbacks.push({ profileId: p.id, effort: rokEffortFor(p, item.effort) });
  }
  return { profileId: primary.id, effort: rokEffortFor(primary, route?.effort), fallbacks };
}
function rokNormalizeScenarioRoutes(rawScenarioRoutes, profiles) {
  const byId = new Map(profiles.map(p => [p.id, p]));
  const scenarioRoutes = {};
  for (const [scenario, entry] of Object.entries(rawScenarioRoutes ?? {})) {
    if (!ROK_SCENARIO_KEYS.includes(scenario)) continue;
    const p = byId.get(entry?.profileId);
    if (!p) continue;
    scenarioRoutes[scenario] = { profileId: p.id, effort: rokEffortFor(p, entry?.effort) };
  }
  return scenarioRoutes;
}
function rokNormalizeAdaptiveRouting(raw, profiles, defaultRoute) {
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) return null;
  if (!raw.tiers || typeof raw.tiers !== 'object' || Array.isArray(raw.tiers)) return null;
  const byId = new Map(profiles.map(p => [p.id, p]));
  const fallbackProfileId = defaultRoute?.profileId ?? profiles[0]?.id;
  if (!fallbackProfileId) return null;
  const tiers = {};
  for (const tier of ['simple', 'medium', 'complex']) {
    const entry = raw.tiers[tier];
    const p = byId.get(entry?.profileId) ?? byId.get(fallbackProfileId);
    if (!p) return null;
    const rawEffort = entry?.effort ?? 'auto';
    const effort = rawEffort === 'auto' ? 'auto' : rokEffortFor(p, rawEffort);
    tiers[tier] = { profileId: p.id, effort };
  }
  return {
    enabled: raw.enabled === true,
    classifierModel: typeof raw.classifierModel === 'string' && raw.classifierModel.trim() ? raw.classifierModel.trim() : 'jev-latest',
    tiers,
  };
}
function rokUnwrapRouting(raw) {
  const cfg = raw?.config ?? raw ?? {};
  const providers = (cfg.providers ?? []).map(p => ({ ...p }));
  const profiles = (cfg.profiles ?? []).map(p => ({ ...p, efforts: [...(p.efforts ?? [])] }));
  const defaultRoute = cfg.defaultRoute ? rokNormalizeRoute(cfg.defaultRoute, profiles) : null;
  const botRoutes = {};
  for (const [agentId, route] of Object.entries(cfg.botRoutes ?? {})) {
    const normalized = rokNormalizeRoute(route, profiles);
    if (normalized) botRoutes[agentId] = normalized;
  }
  const scenarioRoutes = rokNormalizeScenarioRoutes(cfg.scenarioRoutes, profiles);
  const adaptiveRouting = cfg.adaptiveRouting && typeof cfg.adaptiveRouting === 'object'
    ? JSON.parse(JSON.stringify(cfg.adaptiveRouting))
    : null;
  return { version: 1, providers, profiles, defaultRoute, botRoutes, scenarioRoutes, adaptiveRouting };
}
function rokReloadText(reload) {
  if (!reload?.status || reload.status === 'none') return '';
  if (reload.status === 'waiting' || reload.status === 'pending') {
    if (reload.forceRequestedAt) {
      return grokText('已请求强制应用，正在等待 Host 重启…', 'Force apply requested. Waiting for Host to restart…');
    }
    const running = Number.isInteger(reload.runningTurns) && reload.runningTurns > 0 ? reload.runningTurns : 0;
    if (running > 0) {
      return grokText(
        `已保存。当前有 ${running} 个会话在运行，空闲后自动应用。`,
        `Saved. ${running} ${running === 1 ? 'session is' : 'sessions are'} currently running; changes will apply automatically once idle.`,
      );
    }
    return grokText('已保存，正在等待 Host 应用配置…', 'Saved. Waiting for Host to apply configuration…');
  }
  if (reload.status === 'applied') {
    return grokText('配置已应用到 Host。', 'Configuration applied to Host.');
  }
  if (reload.status === 'error') {
    return reload.error || reload.message || grokText('Host 应用配置失败，请检查服务日志。', 'Host failed to apply configuration.');
  }
  return '';
}

function rokNormalizeAgentList(raw) {
  const list = Array.isArray(raw) ? raw : (Array.isArray(raw?.agents) ? raw.agents : (Array.isArray(raw?.items) ? raw.items : []));
  const out = [];
  const seen = new Set();
  for (const item of list) {
    const id = String(item?.id ?? item?.agentId ?? '').trim();
    if (!id || seen.has(id)) continue;
    seen.add(id);
    const name = String(item?.name ?? item?.title ?? item?.displayName ?? '').trim();
    out.push({ id, name: name || id });
  }
  return out;
}

function RokModelConfigView({ active = true, embedded = false, focusAgentId = '', focusAgentName = '', onSaved, onClose }) {
  const [loading, setLoading] = Q.useState(true);
  const [busy, setBusy] = Q.useState(false);
  const [config, setConfig] = Q.useState(rokEmptyRouting);
  const [agents, setAgents] = Q.useState([]);
  const [pendingKeys, setPendingKeys] = Q.useState({});
  const [legacyRouting, setLegacyRouting] = Q.useState(false);
  const [canConfigure, setCanConfigure] = Q.useState(true);
  const [userRole, setUserRole] = Q.useState('admin');
  const [authStatus, setAuthStatus] = Q.useState(null);
  const [reload, setReload] = Q.useState(null);
  const [error, setError] = Q.useState('');
  const [notice, setNotice] = Q.useState('');
  const [providerForm, setProviderForm] = Q.useState(null);
  const [profileForm, setProfileForm] = Q.useState(null);
  const [botForm, setBotForm] = Q.useState(null);
  const [catalogBusy, setCatalogBusy] = Q.useState(false);
  const [testBusyId, setTestBusyId] = Q.useState('');
  const [testResult, setTestResult] = Q.useState(null);
  const [forceBusy, setForceBusy] = Q.useState(false);

  const aliveRef = Q.useRef(Boolean(active));
  const openRef = Q.useRef(Boolean(active));
  openRef.current = Boolean(active);
  const pollTokenRef = Q.useRef(0);
  const openSessionRef = Q.useRef(0);
  const pollTimerRef = Q.useRef(null);
  const onSavedRef = Q.useRef(onSaved);
  onSavedRef.current = onSaved;
  const lastFocusAgentRef = Q.useRef('');

  const stopPolling = Q.useCallback(() => {
    pollTokenRef.current += 1;
    if (pollTimerRef.current !== null) {
      clearTimeout(pollTimerRef.current);
      pollTimerRef.current = null;
    }
  }, []);

  const schedulePoll = Q.useCallback((attempt = 0) => {
    stopPolling();
    if (!aliveRef.current || !openRef.current || attempt >= 60) return;
    const myToken = pollTokenRef.current;
    pollTimerRef.current = setTimeout(async () => {
      pollTimerRef.current = null;
      if (!aliveRef.current || !openRef.current || pollTokenRef.current !== myToken) return;
      const getModelConfig = globalThis.window?.localBot?.getModelConfig;
      if (typeof getModelConfig !== 'function') return;
      try {
        const res = await getModelConfig();
        if (!aliveRef.current || !openRef.current || pollTokenRef.current !== myToken) return;
        if (!res || res.ok === false) {
          const err = rokNormalizeApiError(res, grokText('无法读取配置状态', 'Failed to refresh status'));
          setError(err.message);
          return;
        }
        const nextReload = res.reload ?? null;
        setReload(nextReload);
        if (nextReload?.status === 'applied') {
          setNotice(rokReloadText(nextReload));
          setError('');
          onSavedRef.current?.();
          globalThis.window?.dispatchEvent?.(new Event('rokbot-local:model-config-updated'));
        } else if (nextReload?.status === 'error') {
          setError(rokReloadText(nextReload));
          setNotice('');
        } else if (nextReload?.status === 'waiting' || nextReload?.status === 'pending') {
          setNotice(rokReloadText(nextReload));
          schedulePoll(attempt + 1);
        }
      } catch (failure) {
        if (!aliveRef.current || !openRef.current || pollTokenRef.current !== myToken) return;
        const err = rokNormalizeApiError(failure, grokText('轮询配置状态失败', 'Failed to poll reload status'));
        setError(err.message);
      }
    }, 2000);
  }, [stopPolling]);

  const load = Q.useCallback(async () => {
    stopPolling();
    const myToken = pollTokenRef.current;
    if (!aliveRef.current || !openRef.current) return;
    const api = globalThis.window?.localBot;
    if (!api?.getModelConfig) {
      setLoading(false);
      setCanConfigure(false);
      setError(grokText('当前客户端版本不支持 App 内模型配置。', 'In-app model configuration is unavailable in this client.'));
      return;
    }
    setLoading(true);
    setError('');
    setNotice('');
    try {
      const statusRes = typeof api.getLocalStatus === 'function' ? await api.getLocalStatus().catch(() => null) : null;
      if (!aliveRef.current || !openRef.current || pollTokenRef.current !== myToken) return;
      const isMember = statusRes?.role === 'member' || statusRes?.hostConfigReadOnly === true;
      setUserRole(isMember ? 'member' : 'admin');
      if (isMember) {
        setCanConfigure(false);
        setAuthStatus(403);
        setError('');
        setLoading(false);
        return;
      }
      if (statusRes && statusRes.ok !== false && statusRes.canConfigureModel === false) {
        setCanConfigure(false);
        setAuthStatus(403);
      }
      const [res, agentsRes] = await Promise.all([
        api.getModelConfig(),
        typeof api.listAgents === 'function' ? api.listAgents().catch(() => null) : Promise.resolve(null),
      ]);
      if (!aliveRef.current || !openRef.current || pollTokenRef.current !== myToken) return;
      if (agentsRes && agentsRes.ok !== false) {
        setAgents(rokNormalizeAgentList(agentsRes));
      }
      if (!res || res.ok === false) {
        const err = rokNormalizeApiError(res, grokText('读取模型配置失败', 'Could not load model configuration'));
        setAuthStatus(err.status);
        if (err.status === 401) {
          setCanConfigure(false);
          setError(grokText('设备凭证已失效，请重新配对后再试。', 'Device credentials expired. Please pair again.'));
        } else if (err.status === 403) {
          setCanConfigure(false);
          setError(err.message || grokText('当前设备无权修改模型配置，请使用管理员密码配对或在 Host 管理后台配置。', 'This device is not authorized to configure models. Pair with the admin password or use Host Admin.'));
        } else {
          setError(err.message);
        }
        setLoading(false);
        return;
      }
      const allowed = res.canConfigureModel !== false && statusRes?.canConfigureModel !== false;
      setCanConfigure(allowed);
      setAuthStatus(allowed ? null : 403);
      setLegacyRouting(res.routingMigrated === true);
      setConfig(rokUnwrapRouting(res));
      setPendingKeys({});
      const nextReload = res.reload ?? null;
      setReload(nextReload);
      if (nextReload?.status === 'waiting' || nextReload?.status === 'pending') {
        setLoading(false);
        setNotice(rokReloadText(nextReload));
        schedulePoll(0);
      } else if (nextReload?.status === 'error') {
        setError(rokReloadText(nextReload));
      }
    } catch (failure) {
      if (!aliveRef.current || !openRef.current || pollTokenRef.current !== myToken) return;
      const err = rokNormalizeApiError(failure, grokText('读取模型配置失败', 'Could not load model configuration'));
      setAuthStatus(err.status);
      if (err.status === 401) {
        setCanConfigure(false);
        setError(grokText('设备凭证已失效，请重新配对后再试。', 'Device credentials expired. Please pair again.'));
      } else if (err.status === 403) {
        setCanConfigure(false);
        setError(err.message || grokText('当前设备无权修改模型配置。', 'This device is not authorized to configure models.'));
      } else {
        setError(err.message);
      }
    } finally {
      if (aliveRef.current && openRef.current && pollTokenRef.current === myToken) setLoading(false);
    }
  }, [schedulePoll, stopPolling]);

  Q.useEffect(() => {
    openSessionRef.current += 1;
    aliveRef.current = Boolean(active);
    stopPolling();
    setBusy(false);
    setForceBusy(false);
    setCatalogBusy(false);
    setTestBusyId('');
    if (active) {
      setProviderForm(null);
      setProfileForm(null);
      setBotForm(null);
      setTestResult(null);
      lastFocusAgentRef.current = '';
      void load();
    }
    return () => {
      aliveRef.current = false;
      openSessionRef.current += 1;
      stopPolling();
    };
  }, [active, load, stopPolling]);

  Q.useEffect(() => {
    if (!focusAgentId) {
      lastFocusAgentRef.current = '';
      return;
    }
    if (loading || !canConfigure || !config.profiles.length || lastFocusAgentRef.current === focusAgentId) return;
    lastFocusAgentRef.current = focusAgentId;
    const current = config.botRoutes[focusAgentId] ?? null;
    const base = rokNormalizeRoute(current ?? config.defaultRoute ?? { profileId: config.profiles[0].id, effort: 'default', fallbacks: [] }, config.profiles);
    setBotForm({
      isNew: !current,
      agentId: focusAgentId,
      profileId: base?.profileId ?? config.profiles[0].id,
      effort: base?.effort ?? 'default',
      fallbacks: base?.fallbacks ?? [],
    });
  }, [focusAgentId, loading, canConfigure, config.profiles, config.botRoutes, config.defaultRoute]);

  if (!active) return null;

  const providerHasKey = provider => Boolean(pendingKeys[provider.id] || provider.hasApiKey);
  const serializedProvider = provider => ({
    id: provider.id,
    name: provider.name,
    apiFormat: provider.apiFormat,
    baseUrl: provider.baseUrl,
    apiKey: pendingKeys[provider.id] ?? '',
  });
  const providerById = id => config.providers.find(p => p.id === id);
  const profileById = id => config.profiles.find(p => p.id === id);
  const agentNameById = new Map(agents.map(a => [a.id, a.name]));
  if (focusAgentId && focusAgentName && !agentNameById.has(focusAgentId)) {
    agentNameById.set(focusAgentId, focusAgentName);
  }
  const botDisplayName = agentId => agentNameById.get(agentId) || agentId;

  const buildPayload = ({ requireComplete = true, includeLegacy = legacyRouting, overrideProfile } = {}) => {
    const providers = config.providers;
    const profiles = overrideProfile
      ? [...config.profiles.filter(p => p.id !== overrideProfile.id), overrideProfile]
      : config.profiles;
    if (requireComplete) {
      if (!providers.length) throw new Error(grokText('请先添加至少一个模型服务。', 'Add at least one model provider first.'));
      if (!profiles.length) throw new Error(grokText('请先添加至少一个模型档案。', 'Add at least one model profile first.'));
      if (!config.defaultRoute) throw new Error(grokText('请设置默认路由。', 'Configure the default route.'));
    }
    for (const provider of providers) {
      if (!providerHasKey(provider)) {
        throw new Error(grokText(`请填写“${provider.name}”的 API Key。`, `API Key is required for ${provider.name}.`));
      }
    }
    const defaultRoute = rokNormalizeRoute(config.defaultRoute ?? (profiles[0] ? { profileId: profiles[0].id, effort: 'default', fallbacks: [] } : null), profiles);
    const botRoutes = {};
    for (const [agentId, route] of Object.entries(config.botRoutes)) {
      const normalized = rokNormalizeRoute(route, profiles);
      if (normalized) botRoutes[agentId] = normalized;
    }
    const scenarioRoutes = rokNormalizeScenarioRoutes(config.scenarioRoutes, profiles);
    const adaptiveRouting = rokNormalizeAdaptiveRouting(config.adaptiveRouting, profiles, defaultRoute);
    return {
      version: 1,
      ...(includeLegacy ? { migrateLegacyRouting: true } : {}),
      providers: providers.map(serializedProvider),
      profiles: profiles.map(profile => ({
        id: profile.id,
        name: profile.name,
        providerId: profile.providerId,
        model: profile.model,
        efforts: [...(profile.efforts ?? [])],
        contextWindowTokens: profile.contextWindowTokens ?? 0,
        summaryThresholdTokens: profile.summaryThresholdTokens ?? 0,
      })),
      defaultRoute,
      botRoutes,
      ...(Object.keys(scenarioRoutes).length ? { scenarioRoutes } : {}),
      ...(adaptiveRouting ? { adaptiveRouting } : {}),
    };
  };

  const openNewProvider = existing => {
    setError('');
    setProviderForm(existing ? {
      isNew: false,
      id: existing.id,
      name: existing.name,
      apiFormat: existing.apiFormat,
      baseUrl: existing.baseUrl,
      apiKey: pendingKeys[existing.id] ?? '',
      hasApiKey: Boolean(existing.hasApiKey),
    } : {
      isNew: true,
      id: rokUid('provider'),
      name: '',
      apiFormat: 'openai',
      baseUrl: ROK_DEFAULT_URLS.openai,
      apiKey: '',
      hasApiKey: false,
    });
  };

  const commitProviderForm = event => {
    event?.preventDefault?.();
    if (!providerForm) return;
    const id = providerForm.id.trim();
    const name = providerForm.name.trim();
    const baseUrl = providerForm.baseUrl.trim().replace(/\/$/, '');
    const apiKey = providerForm.apiKey.trim();
    if (!ROK_ID_RE.test(id)) { setError(grokText('服务 ID 无效。', 'Invalid provider ID.')); return; }
    if (!name) { setError(grokText('请填写服务名称。', 'Provider name is required.')); return; }
    try {
      const parsed = new URL(baseUrl);
      if (!['http:', 'https:'].includes(parsed.protocol) || parsed.username || parsed.password || parsed.search || parsed.hash) {
        throw new Error('invalid');
      }
    } catch {
      setError(grokText('请填写有效的 http(s) Base URL。', 'Enter a valid http(s) Base URL.'));
      return;
    }
    const existingHasKey = Boolean(providerForm.hasApiKey || pendingKeys[id]);
    if (!apiKey && !existingHasKey) {
      setError(grokText('新建模型服务必须填写 API Key。', 'API Key is required for a new provider.'));
      return;
    }
    setError('');
    if (apiKey) setPendingKeys(prev => ({ ...prev, [id]: apiKey }));
    const nextProvider = {
      id,
      name,
      apiFormat: providerForm.apiFormat,
      baseUrl,
      hasApiKey: existingHasKey || Boolean(apiKey),
    };
    setConfig(prev => ({
      ...prev,
      providers: [...prev.providers.filter(p => p.id !== id), nextProvider],
    }));
    setProviderForm(null);
  };

  const deleteProvider = id => {
    if (config.profiles.some(p => p.providerId === id)) {
      setError(grokText('请先移除或修改引用此服务的模型档案。', 'Remove or reassign profiles using this provider first.'));
      return;
    }
    setError('');
    setPendingKeys(prev => {
      const next = { ...prev };
      delete next[id];
      return next;
    });
    setConfig(prev => ({ ...prev, providers: prev.providers.filter(p => p.id !== id) }));
  };

  const openNewProfile = existing => {
    if (!config.providers.length) {
      setError(grokText('请先添加至少一个模型服务。', 'Add a provider first.'));
      return;
    }
    setError('');
    setProfileForm(existing ? {
      isNew: false,
      id: existing.id,
      name: existing.name,
      providerId: existing.providerId,
      model: existing.model,
      efforts: [...(existing.efforts ?? [])],
      contextWindowTokensText: rokFormatTokenCount(existing.contextWindowTokens),
      summaryThresholdTokensText: rokFormatTokenCount(existing.summaryThresholdTokens),
      catalogModels: [],
      catalogMessage: '',
    } : {
      isNew: true,
      id: rokUid('profile'),
      name: '',
      providerId: config.providers[0].id,
      model: '',
      efforts: [],
      contextWindowTokensText: '',
      summaryThresholdTokensText: '',
      catalogModels: [],
      catalogMessage: '',
    });
  };

  const fetchCatalog = async () => {
    if (!profileForm || !aliveRef.current || !openRef.current) return;
    const provider = providerById(profileForm.providerId);
    if (!provider) { setError(grokText('请先选择模型服务。', 'Select a provider first.')); return; }
    const mySession = openSessionRef.current;
    setCatalogBusy(true);
    setError('');
    try {
      const res = await window.localBot.fetchModelCatalog({ provider: serializedProvider(provider) });
      if (!aliveRef.current || !openRef.current || openSessionRef.current !== mySession) return;
      if (!res || res.ok === false) {
        const err = rokNormalizeApiError(res, grokText('同步模型列表失败', 'Failed to fetch model catalog'));
        if (err.status === 401 || err.status === 403) setCanConfigure(false);
        setError(err.message);
        return;
      }
      const models = Array.isArray(res.models) ? res.models : [];
      setProfileForm(prev => {
        if (!prev) return prev;
        const matched = models.find(m => m.id === prev.model);
        return {
          ...prev,
          catalogModels: models,
          catalogMessage: grokText(`已同步 ${models.length} 个模型`, `Fetched ${models.length} models`),
          ...(matched?.efforts ? { efforts: [...matched.efforts] } : {}),
          ...(matched && !prev.contextWindowTokensText && matched.contextWindowTokens > 0
            ? { contextWindowTokensText: rokFormatTokenCount(matched.contextWindowTokens), summaryThresholdTokensText: rokFormatTokenCount(matched.summaryThresholdTokens ?? 0) }
            : {}),
        };
      });
    } catch (failure) {
      if (!aliveRef.current || !openRef.current || openSessionRef.current !== mySession) return;
      const err = rokNormalizeApiError(failure, grokText('同步模型列表失败', 'Failed to fetch model catalog'));
      if (err.status === 401 || err.status === 403) setCanConfigure(false);
      setError(err.message);
    } finally {
      if (aliveRef.current && openRef.current && openSessionRef.current === mySession) setCatalogBusy(false);
    }
  };

  const commitProfileForm = event => {
    event?.preventDefault?.();
    if (!profileForm) return;
    const name = profileForm.name.trim();
    const model = profileForm.model.trim();
    const contextWindowTokens = rokParseTokenCount(profileForm.contextWindowTokensText);
    const summaryThresholdTokens = rokParseTokenCount(profileForm.summaryThresholdTokensText);
    if (!name) { setError(grokText('请填写档案名称。', 'Profile name is required.')); return; }
    if (!model) { setError(grokText('请填写模型 ID。', 'Model ID is required.')); return; }
    if (!Number.isFinite(contextWindowTokens) || !Number.isFinite(summaryThresholdTokens)) {
      setError(grokText('请输入 0–100M 的整数 Token 数（如 1M、400K）。', 'Enter integer tokens 0–100M (e.g. 1M, 400K).'));
      return;
    }
    if (summaryThresholdTokens > 0 && (!contextWindowTokens || summaryThresholdTokens >= contextWindowTokens)) {
      setError(grokText('摘要阈值必须小于上下文容量。', 'Summary threshold must be less than context window.'));
      return;
    }
    setError('');
    const nextProfile = {
      id: profileForm.id,
      name,
      providerId: profileForm.providerId,
      model,
      efforts: ROK_EFFORTS.filter(level => profileForm.efforts.includes(level)),
      contextWindowTokens,
      summaryThresholdTokens,
    };
    setConfig(prev => {
      const profiles = [...prev.profiles.filter(p => p.id !== nextProfile.id), nextProfile];
      const defaultRoute = prev.defaultRoute
        ? rokNormalizeRoute(prev.defaultRoute, profiles)
        : { profileId: nextProfile.id, effort: 'default', fallbacks: [] };
      const botRoutes = {};
      for (const [agentId, route] of Object.entries(prev.botRoutes)) {
        const normalized = rokNormalizeRoute(route, profiles);
        if (normalized) botRoutes[agentId] = normalized;
      }
      const scenarioRoutes = rokNormalizeScenarioRoutes(prev.scenarioRoutes, profiles);
      return { ...prev, profiles, defaultRoute, botRoutes, scenarioRoutes };
    });
    setProfileForm(null);
  };

  const deleteProfile = id => {
    const usedInDefault = config.defaultRoute?.profileId === id || config.defaultRoute?.fallbacks?.some(f => f.profileId === id);
    const usedBots = Object.entries(config.botRoutes)
      .filter(([, r]) => r.profileId === id || r.fallbacks?.some(f => f.profileId === id))
      .map(([agentId]) => agentId);
    const usedScenarios = Object.entries(config.scenarioRoutes ?? {})
      .filter(([, r]) => r?.profileId === id)
      .map(([scenario]) => scenario);
    if (usedInDefault || usedBots.length || usedScenarios.length) {
      setError(grokText('请先从默认路由、场景路由或 Bot 路由中移除此模型档案。', 'Remove this profile from default, scenario, or bot routes first.'));
      return;
    }
    setError('');
    setConfig(prev => ({ ...prev, profiles: prev.profiles.filter(p => p.id !== id) }));
  };

  const setScenarioRoute = (scenario, profileId, effort) => {
    setConfig(prev => {
      const next = { ...(prev.scenarioRoutes ?? {}) };
      if (!profileId) {
        delete next[scenario];
      } else {
        const profile = profileById(profileId);
        next[scenario] = { profileId, effort: rokEffortFor(profile, effort) };
      }
      return { ...prev, scenarioRoutes: next };
    });
  };

  const runProfileTest = async (profile, { forceMigrate = false } = {}) => {
    if (!aliveRef.current || !openRef.current) return;
    const mySession = openSessionRef.current;
    setTestBusyId(profile.id);
    setTestResult(null);
    setError('');
    try {
      const payload = buildPayload({ requireComplete: false, includeLegacy: legacyRouting || forceMigrate, overrideProfile: profile });
      const res = await window.localBot.testModelConfig({ ...payload, profileId: profile.id });
      if (!aliveRef.current || !openRef.current || openSessionRef.current !== mySession) return;
      if (!res || res.ok === false) {
        const err = rokNormalizeApiError(res, grokText('模型测试失败', 'Model test failed'));
        if (err.status === 409 && !forceMigrate) {
          setLegacyRouting(true);
          await runProfileTest(profile, { forceMigrate: true });
          return;
        }
        if (err.status === 401 || err.status === 403) setCanConfigure(false);
        setTestResult({ ok: false, message: err.message });
        return;
      }
      const msg = res.message || grokText(
        `连接成功：${res.model ?? profile.model}（${res.latencyMs ?? 0} ms）— ${res.reply ?? 'OK'}`,
        `Connected: ${res.model ?? profile.model} (${res.latencyMs ?? 0} ms) — ${res.reply ?? 'OK'}`,
      );
      setTestResult({ ok: true, message: msg });
    } catch (failure) {
      if (!aliveRef.current || !openRef.current || openSessionRef.current !== mySession) return;
      const err = rokNormalizeApiError(failure, grokText('模型测试失败', 'Model test failed'));
      if (err.status === 409 && !forceMigrate) {
        setLegacyRouting(true);
        await runProfileTest(profile, { forceMigrate: true });
        return;
      }
      if (err.status === 401 || err.status === 403) setCanConfigure(false);
      setTestResult({ ok: false, message: err.message });
    } finally {
      if (aliveRef.current && openRef.current && openSessionRef.current === mySession) setTestBusyId('');
    }
  };

  const openBotRouteForm = existingAgentId => {
    if (!config.profiles.length) {
      setError(grokText('请先创建模型档案。', 'Create a model profile first.'));
      return;
    }
    setError('');
    const current = existingAgentId ? config.botRoutes[existingAgentId] : null;
    const base = rokNormalizeRoute(current ?? config.defaultRoute ?? { profileId: config.profiles[0].id, effort: 'default', fallbacks: [] }, config.profiles);
    setBotForm({
      isNew: !existingAgentId,
      agentId: existingAgentId ?? '',
      profileId: base?.profileId ?? config.profiles[0].id,
      effort: base?.effort ?? 'default',
      fallbacks: base?.fallbacks ?? [],
    });
  };

  const commitBotForm = event => {
    event?.preventDefault?.();
    if (!botForm) return;
    const agentId = botForm.agentId.trim();
    if (!ROK_AGENT_ID_RE.test(agentId)) {
      setError(grokText('Bot ID 格式无效。', 'Invalid Bot ID.'));
      return;
    }
    const route = rokNormalizeRoute({ profileId: botForm.profileId, effort: botForm.effort, fallbacks: botForm.fallbacks }, config.profiles);
    if (!route) return;
    setError('');
    setConfig(prev => ({
      ...prev,
      botRoutes: { ...prev.botRoutes, [agentId]: route },
    }));
    setBotForm(null);
  };

  const removeBotRoute = agentId => {
    setConfig(prev => {
      const next = { ...prev.botRoutes };
      delete next[agentId];
      return { ...prev, botRoutes: next };
    });
  };

  const saveAll = async ({ forceMigrate = false } = {}) => {
    if (!aliveRef.current || !openRef.current) return;
    stopPolling();
    const mySession = openSessionRef.current;
    setError('');
    setNotice('');
    let payload;
    try {
      payload = buildPayload({ requireComplete: true, includeLegacy: legacyRouting || forceMigrate });
    } catch (validationError) {
      setError(validationError.message);
      return;
    }
    setBusy(true);
    try {
      const res = await window.localBot.updateModelConfig(payload);
      if (!aliveRef.current || !openRef.current || openSessionRef.current !== mySession) return;
      if (!res || res.ok === false) {
        const err = rokNormalizeApiError(res, grokText('保存模型配置失败', 'Failed to save model configuration'));
        if (err.status === 409 && !forceMigrate) {
          setLegacyRouting(true);
          setBusy(false);
          await saveAll({ forceMigrate: true });
          return;
        }
        if (err.status === 401 || err.status === 403) setCanConfigure(false);
        setError(err.message);
        return;
      }
      setLegacyRouting(res.routingMigrated === true);
      setConfig(rokUnwrapRouting(res));
      setPendingKeys({});
      const nextReload = res.reload ?? { status: 'applied' };
      setReload(nextReload);
      if (nextReload.status === 'waiting' || nextReload.status === 'pending') {
        setNotice(rokReloadText(nextReload));
        schedulePoll(0);
      } else if (nextReload.status === 'error') {
        setError(rokReloadText(nextReload));
      } else {
        setNotice(rokReloadText(nextReload) || grokText('配置已保存并应用。', 'Configuration saved and applied.'));
        onSavedRef.current?.();
        globalThis.window?.dispatchEvent?.(new Event('rokbot-local:model-config-updated'));
      }
    } catch (failure) {
      if (!aliveRef.current || !openRef.current || openSessionRef.current !== mySession) return;
      const err = rokNormalizeApiError(failure, grokText('保存模型配置失败', 'Failed to save model configuration'));
      if (err.status === 409 && !forceMigrate) {
        setLegacyRouting(true);
        setBusy(false);
        await saveAll({ forceMigrate: true });
        return;
      }
      if (err.status === 401 || err.status === 403) setCanConfigure(false);
      setError(err.message);
    } finally {
      if (aliveRef.current && openRef.current && openSessionRef.current === mySession) setBusy(false);
    }
  };

  const forceApplyReload = async () => {
    if (!aliveRef.current || !openRef.current || forceBusy || busy) return;
    const forceFn = globalThis.window?.localBot?.forceReloadModel;
    if (typeof forceFn !== 'function') {
      setError(grokText('当前客户端版本不支持强制应用配置。', 'Force apply is unavailable in this client version.'));
      return;
    }
    const confirmMsg = grokText(
      '这会中断当前正在运行的任务并重启 Host，被中断的会话会自动恢复。确定立即应用吗？',
      'This will interrupt currently running tasks and restart the Host. Interrupted sessions will resume automatically. Apply now?',
    );
    const confirmFn = globalThis.window?.confirm ?? globalThis.confirm;
    if (typeof confirmFn === 'function' && !confirmFn(confirmMsg)) return;
    const mySession = openSessionRef.current;
    setForceBusy(true);
    setError('');
    try {
      const res = await forceFn();
      if (!aliveRef.current || !openRef.current || openSessionRef.current !== mySession) return;
      if (!res || res.ok === false) {
        const err = rokNormalizeApiError(res, grokText('强制应用配置失败', 'Failed to force apply configuration'));
        setError(err.message);
        if (err.status === 409) schedulePoll(0);
        return;
      }
      const nextReload = res.reload ?? { ...(reload ?? {}), status: 'waiting', forceRequestedAt: new Date().toISOString() };
      setReload(nextReload);
      setNotice(rokReloadText(nextReload));
      schedulePoll(0);
    } catch (failure) {
      if (!aliveRef.current || !openRef.current || openSessionRef.current !== mySession) return;
      const err = rokNormalizeApiError(failure, grokText('强制应用配置失败', 'Failed to force apply configuration'));
      setError(err.message);
    } finally {
      if (aliveRef.current && openRef.current && openSessionRef.current === mySession) setForceBusy(false);
    }
  };

  const defaultProfile = config.defaultRoute ? profileById(config.defaultRoute.profileId) : null;
  const availableDefaultFallbacks = config.defaultRoute
    ? config.profiles.filter(p => p.id !== config.defaultRoute.profileId && !config.defaultRoute.fallbacks.some(f => f.profileId === p.id))
    : [];
  const scenarioOverrideCount = Object.keys(config.scenarioRoutes ?? {}).length;
  const botOverrideCount = Object.keys(config.botRoutes ?? {}).length;

  const content = $.jsxs('div', {
    className: embedded ? 'rok-model-view' : 'grok-host-content rok-model-view',
    children: [
      $.jsx('style', { children: grokConnectionStyles }),
      !embedded ? $.jsxs('header', {
        children: [
          $.jsx(bt.Title, { children: grokText('对话模型配置', 'Model configuration') }),
          legacyRouting ? $.jsx('p', {
            className: 'grok-host-hint',
            role: 'status',
            children: grokText('检测到旧版模型配置，保存后将迁移为多服务路由配置。', 'Legacy model config detected; saving will migrate it to multi-provider routing.'),
          }) : null,
        ],
      }) : (legacyRouting ? $.jsx('p', {
        className: 'grok-host-hint',
        role: 'status',
        children: grokText('检测到旧版模型配置，保存后将迁移为多服务路由配置。', 'Legacy model config detected; saving will migrate it to multi-provider routing.'),
      }) : null),
      loading ? $.jsx('p', { className: 'rok-model-empty', role: 'status', children: grokText('正在读取模型配置…', 'Loading model configuration…') }) : userRole === 'member' ? $.jsx(qn, {
        anchorId: embedded ? 'model' : 'outside-settings',
        title: grokText('模型配置', 'Models'),
        flushCard: true,
        children: $.jsxs('div', {
          className: 'rok-model-row',
          'data-inherited-readonly': 'true',
          children: [
            $.jsxs('div', {
              className: 'rok-model-row-main',
              children: [
                $.jsx('strong', { children: grokText('只读继承自上级 Host 配置', 'Read-only inherited Host configuration') }),
                $.jsx('span', {
                  role: 'status',
                  children: grokText(
                    '当前账号为普通用户，对话模型、MCP 连接器与系统级策略由 Host 管理员统一维护并自动继承；你可以继续管理自己的 Bot、侧边栏置顶/分组、资料库与个人密码。',
                    'Member accounts inherit Host-level chat models, connectors, and policies as read-only. You can still manage your own Bots, pinned sidebar items, library, and account password.',
                  ),
                }),
              ],
            }),
          ],
        }),
      }) : $.jsxs($.Fragment, {
        children: [
          !canConfigure ? $.jsx(qn, {
            anchorId: 'outside-settings',
            flushCard: true,
            children: $.jsxs('div', {
              className: 'rok-model-row',
              children: [
                $.jsx('p', {
                  className: 'grok-host-error',
                  role: 'alert',
                  children: error || (authStatus === 401
                    ? grokText('设备凭证已失效，请重新配对后再试。', 'Device credentials expired. Please pair again.')
                    : grokText('当前设备无权修改模型配置，请使用管理员密码配对或在 Host 管理后台配置。', 'This device cannot modify model settings. Pair with the admin password or open Host Admin.')),
                }),
                $.jsx(J, {
                  type: 'button',
                  size: 'sm',
                  variant: 'secondary',
                  style: vr.actionWeakBorder,
                  onClick: () => globalThis.window?.localBot?.openManagement?.(),
                  children: grokText('打开管理后台', 'Open Host Admin'),
                }),
              ],
            }),
          }) : null,

          $.jsx(qn, {
            anchorId: embedded ? 'model' : 'outside-settings',
            title: grokText('当前路由', 'Current route'),
            flushCard: true,
            children: $.jsxs('div', {
              className: 'rok-model-row',
              children: [
                $.jsxs('div', {
                  className: 'rok-model-row-main',
                  children: [
                    $.jsx('strong', {
                      children: defaultProfile
                        ? `${grokText('当前默认：', 'Default: ')}${defaultProfile.name} · ${defaultProfile.model}`
                        : grokText('尚未配置默认模型路由', 'No default model route configured'),
                    }),
                    $.jsxs('div', {
                      className: 'rok-model-tags',
                      children: [
                        $.jsx('span', { className: 'rok-model-tag', children: `${grokText('服务', 'Providers')} ${config.providers.length}` }),
                        $.jsx('span', { className: 'rok-model-tag', children: `${grokText('档案', 'Profiles')} ${config.profiles.length}` }),
                        $.jsx('span', { className: 'rok-model-tag', children: `${grokText('场景覆盖', 'Scenarios')} ${scenarioOverrideCount}` }),
                        $.jsx('span', { className: 'rok-model-tag', children: `${grokText('Bot 覆盖', 'Bot overrides')} ${botOverrideCount}` }),
                      ],
                    }),
                  ],
                }),
                $.jsx(J, {
                  type: 'button',
                  size: 'sm',
                  variant: 'secondary',
                  style: vr.actionWeakBorder,
                  disabled: busy || loading,
                  onClick: () => void load(),
                  children: grokText('刷新', 'Refresh'),
                }),
              ],
            }),
          }),

          // Providers Section
          $.jsxs(qn, {
            anchorId: 'outside-settings',
            title: grokText('模型服务', 'Providers'),
            titleAccessory: $.jsx(J, {
              type: 'button',
              size: 'sm',
              variant: 'secondary',
              style: vr.actionWeakBorder,
              disabled: !canConfigure || busy,
              onClick: () => openNewProvider(null),
              children: grokText('添加服务', 'Add provider'),
            }),
            footer: grokText('管理 API 接口地址与密钥', 'Manage API endpoints and keys'),
            flushCard: true,
            children: [
              !config.providers.length ? $.jsx('p', {
                className: 'rok-model-empty',
                children: grokText('尚未添加模型服务。', 'No providers configured yet.'),
              }) : config.providers.map(provider => {
                const hasKey = providerHasKey(provider);
                return $.jsxs('div', {
                  className: 'rok-model-row',
                  children: [
                    $.jsxs('div', {
                      className: 'rok-model-row-main',
                      children: [
                        $.jsxs('div', {
                          className: 'rok-model-row-title',
                          children: [
                            $.jsx('strong', { children: provider.name }),
                            $.jsx('span', { className: 'rok-model-tag', children: provider.apiFormat }),
                            $.jsx('span', {
                              className: `rok-model-tag ${hasKey ? 'rok-model-tag-ok' : 'rok-model-tag-warn'}`,
                              children: hasKey ? grokText('已配置 Key', 'Key saved') : grokText('缺少 Key', 'Key required'),
                            }),
                          ],
                        }),
                        $.jsx('span', { children: provider.baseUrl }),
                      ],
                    }),
                    $.jsxs('div', {
                      className: 'rok-model-inline',
                      children: [
                        $.jsx(J, {
                          type: 'button',
                          size: 'sm',
                          variant: 'secondary',
                          style: vr.actionWeakBorder,
                          disabled: !canConfigure || busy,
                          onClick: () => openNewProvider(provider),
                          children: grokText('编辑', 'Edit'),
                        }),
                        $.jsx(J, {
                          type: 'button',
                          size: 'sm',
                          variant: 'secondary',
                          sentiment: 'danger',
                          style: vr.actionWeakBorder,
                          disabled: !canConfigure || busy,
                          onClick: () => deleteProvider(provider.id),
                          children: grokText('删除', 'Delete'),
                        }),
                      ],
                    }),
                  ],
                }, provider.id);
              }),
              providerForm ? $.jsxs('form', {
                className: 'rok-model-form',
                onSubmit: commitProviderForm,
                children: [
                  $.jsxs('div', {
                    className: 'rok-model-grid2',
                    children: [
                      $.jsxs('label', {
                        children: [
                          grokText('服务名称', 'Provider name'),
                          $.jsx('input', {
                            className: `${grokInputClass} rok-model-input`,
                            value: providerForm.name,
                            required: true,
                            placeholder: 'OpenAI / Anthropic / DeepSeek',
                            onChange: e => setProviderForm(prev => prev && ({ ...prev, name: e.currentTarget.value })),
                          }),
                        ],
                      }),
                      $.jsxs('label', {
                        children: [
                          grokText('接口格式', 'API format'),
                          $.jsx(RokOfficialSelect, {
                            ariaLabel: grokText('接口格式', 'API format'),
                            value: providerForm.apiFormat,
                            options: ROK_MODEL_FORMATS.map(([val, label]) => ({ value: val, label })),
                            onChange: nextFmt => {
                              setProviderForm(prev => {
                                if (!prev) return prev;
                                const prevDefault = ROK_DEFAULT_URLS[prev.apiFormat];
                                const nextUrl = (!prev.baseUrl || prev.baseUrl === prevDefault) ? (ROK_DEFAULT_URLS[nextFmt] ?? '') : prev.baseUrl;
                                return { ...prev, apiFormat: nextFmt, baseUrl: nextUrl };
                              });
                            },
                          }),
                        ],
                      }),
                    ],
                  }),
                  $.jsxs('div', {
                    className: 'rok-model-grid2',
                    children: [
                      $.jsxs('label', {
                        children: [
                          'Base URL',
                          $.jsx('input', {
                            className: `${grokInputClass} rok-model-input`,
                            type: 'url',
                            value: providerForm.baseUrl,
                            required: true,
                            onChange: e => setProviderForm(prev => prev && ({ ...prev, baseUrl: e.currentTarget.value })),
                          }),
                        ],
                      }),
                      $.jsxs('label', {
                        children: [
                          'API Key',
                          $.jsx('input', {
                            className: `${grokInputClass} rok-model-input`,
                            type: 'password',
                            value: providerForm.apiKey,
                            placeholder: providerForm.hasApiKey
                              ? grokText('已保存，留空保留', 'Saved — leave blank to keep')
                              : grokText('输入 API Key', 'Enter API Key'),
                            onChange: e => setProviderForm(prev => prev && ({ ...prev, apiKey: e.currentTarget.value })),
                          }),
                        ],
                      }),
                    ],
                  }),
                  $.jsxs('div', {
                    className: 'grok-host-actions',
                    children: [
                      $.jsx(J, { type: 'button', size: 'sm', variant: 'secondary', style: vr.actionWeakBorder, onClick: () => setProviderForm(null), children: grokText('取消', 'Cancel') }),
                      $.jsx(J, { type: 'submit', size: 'sm', variant: 'primary', children: grokText('确认服务', 'Apply provider') }),
                    ],
                  }),
                ],
              }) : null,
            ],
          }),

          // Profiles Section
          $.jsxs(qn, {
            anchorId: 'outside-settings',
            title: grokText('模型档案', 'Model profiles'),
            titleAccessory: $.jsx(J, {
              type: 'button',
              size: 'sm',
              variant: 'secondary',
              style: vr.actionWeakBorder,
              disabled: !canConfigure || busy || !config.providers.length,
              onClick: () => openNewProfile(null),
              children: grokText('添加档案', 'Add profile'),
            }),
            footer: grokText('配置模型 ID、思考强度档位与上下文容量', 'Configure model IDs, effort levels, and context limits'),
            flushCard: true,
            children: [
              !config.profiles.length ? $.jsx('p', {
                className: 'rok-model-empty',
                children: grokText('尚未添加模型档案。', 'No model profiles configured yet.'),
              }) : config.profiles.map(profile => {
                const provider = providerById(profile.providerId);
                const winText = profile.contextWindowTokens ? rokFormatTokenCount(profile.contextWindowTokens) : '';
                const isDefault = config.defaultRoute?.profileId === profile.id;
                return $.jsxs('div', {
                  className: 'rok-model-row',
                  children: [
                    $.jsxs('div', {
                      className: 'rok-model-row-main',
                      children: [
                        $.jsxs('div', {
                          className: 'rok-model-row-title',
                          children: [
                            $.jsx('strong', { children: `${profile.name} · ${profile.model}` }),
                            isDefault ? $.jsx('span', { className: 'rok-model-tag rok-model-tag-ok', children: grokText('默认', 'Default') }) : null,
                          ],
                        }),
                        $.jsxs('div', {
                          className: 'rok-model-tags',
                          children: [
                            $.jsx('span', { className: 'rok-model-tag', children: provider?.name ?? profile.providerId }),
                            profile.efforts?.length ? $.jsx('span', { className: 'rok-model-tag', children: profile.efforts.join(' / ') }) : null,
                            winText ? $.jsx('span', { className: 'rok-model-tag', children: `${grokText('上下文', 'Context')} ${winText}` }) : null,
                          ],
                        }),
                      ],
                    }),
                    $.jsxs('div', {
                      className: 'rok-model-inline',
                      children: [
                        $.jsx(J, {
                          type: 'button',
                          size: 'sm',
                          variant: 'secondary',
                          style: vr.actionWeakBorder,
                          disabled: !canConfigure || busy || Boolean(testBusyId),
                          onClick: () => void runProfileTest(profile),
                          children: testBusyId === profile.id ? grokText('测试中…', 'Testing…') : grokText('测试连接', 'Test'),
                        }),
                        $.jsx(J, {
                          type: 'button',
                          size: 'sm',
                          variant: 'secondary',
                          style: vr.actionWeakBorder,
                          disabled: !canConfigure || busy,
                          onClick: () => openNewProfile(profile),
                          children: grokText('编辑', 'Edit'),
                        }),
                        $.jsx(J, {
                          type: 'button',
                          size: 'sm',
                          variant: 'secondary',
                          sentiment: 'danger',
                          style: vr.actionWeakBorder,
                          disabled: !canConfigure || busy,
                          onClick: () => deleteProfile(profile.id),
                          children: grokText('删除', 'Delete'),
                        }),
                      ],
                    }),
                  ],
                }, profile.id);
              }),
              testResult ? $.jsx('p', {
                className: testResult.ok ? 'grok-host-success' : 'grok-host-error',
                style: { padding: '0 16px 12px' },
                role: testResult.ok ? 'status' : 'alert',
                children: testResult.message,
              }) : null,
              profileForm ? $.jsxs('form', {
                className: 'rok-model-form',
                onSubmit: commitProfileForm,
                children: [
                  $.jsxs('div', {
                    className: 'rok-model-grid2',
                    children: [
                      $.jsxs('label', {
                        children: [
                          grokText('档案名称', 'Profile name'),
                          $.jsx('input', {
                            className: `${grokInputClass} rok-model-input`,
                            value: profileForm.name,
                            required: true,
                            placeholder: 'GPT-5 / Claude Sonnet',
                            onChange: e => setProfileForm(prev => prev && ({ ...prev, name: e.currentTarget.value })),
                          }),
                        ],
                      }),
                      $.jsxs('label', {
                        children: [
                          grokText('模型服务', 'Provider'),
                          $.jsx(RokOfficialSelect, {
                            ariaLabel: grokText('模型服务', 'Provider'),
                            value: profileForm.providerId,
                            options: config.providers.map(p => ({ value: p.id, label: p.name })),
                            onChange: nextId => setProfileForm(prev => prev && ({ ...prev, providerId: nextId, catalogModels: [], catalogMessage: '' })),
                          }),
                        ],
                      }),
                    ],
                  }),
                  $.jsxs('label', {
                    children: [
                      grokText('模型 ID', 'Model ID'),
                      $.jsxs('div', {
                        className: 'rok-model-inline',
                        children: [
                          $.jsx('input', {
                            className: `${grokInputClass} rok-model-input`,
                            value: profileForm.model,
                            required: true,
                            placeholder: 'gpt-4o / claude-sonnet-4-5',
                            onChange: e => setProfileForm(prev => prev && ({ ...prev, model: e.currentTarget.value })),
                          }),
                          $.jsx(J, {
                            type: 'button',
                            size: 'sm',
                            variant: 'secondary',
                            style: vr.actionWeakBorder,
                            disabled: catalogBusy || !canConfigure,
                            onClick: () => void fetchCatalog(),
                            children: catalogBusy ? grokText('同步中…', 'Fetching…') : grokText('同步模型', 'Fetch catalog'),
                          }),
                        ],
                      }),
                    ],
                  }),
                  profileForm.catalogModels.length > 0 ? $.jsxs('label', {
                    children: [
                      grokText('从同步列表选择', 'Select from catalog'),
                      $.jsx(RokOfficialSelect, {
                        ariaLabel: grokText('从同步列表选择', 'Select from catalog'),
                        value: profileForm.catalogModels.some(m => m.id === profileForm.model) ? profileForm.model : '',
                        options: [
                          { value: '', label: grokText('选择模型…', 'Choose model…') },
                          ...profileForm.catalogModels.map(m => ({ value: m.id, label: m.id })),
                        ],
                        onChange: modelId => {
                          if (!modelId) return;
                          const entry = profileForm.catalogModels.find(m => m.id === modelId);
                          setProfileForm(prev => prev && ({
                            ...prev,
                            model: modelId,
                            ...(entry?.efforts ? { efforts: [...entry.efforts] } : {}),
                            ...(entry?.contextWindowTokens > 0
                              ? { contextWindowTokensText: rokFormatTokenCount(entry.contextWindowTokens), summaryThresholdTokensText: rokFormatTokenCount(entry.summaryThresholdTokens ?? 0) }
                              : {}),
                          }));
                        },
                      }),
                    ],
                  }) : null,
                  profileForm.catalogMessage ? $.jsx('p', { className: 'grok-host-hint', role: 'status', children: profileForm.catalogMessage }) : null,
                  $.jsx('div', {
                    className: 'rok-model-efforts',
                    role: 'group',
                    'aria-label': grokText('思考强度', 'Effort levels'),
                    children: ROK_EFFORTS.map(level => {
                      const checked = profileForm.efforts.includes(level);
                      return $.jsxs('button', {
                        type: 'button',
                        role: 'checkbox',
                        'aria-checked': checked ? 'true' : 'false',
                        'data-checked': checked ? 'true' : 'false',
                        className: 'rok-model-effort-pill',
                        onClick: () => {
                          setProfileForm(prev => {
                            if (!prev) return prev;
                            const next = checked
                              ? prev.efforts.filter(l => l !== level)
                              : ROK_EFFORTS.filter(l => l === level || prev.efforts.includes(l));
                            return { ...prev, efforts: next };
                          });
                        },
                        children: [
                          $.jsx('span', {
                            className: 'rok-model-effort-check',
                            'aria-hidden': true,
                            children: $.jsx('svg', { viewBox: '0 0 12 12', children: $.jsx('path', { d: 'M2.2 6.2 4.8 8.8 9.8 3.2' }) }),
                          }),
                          level,
                        ],
                      }, level);
                    }),
                  }),
                  $.jsxs('div', {
                    className: 'rok-model-grid2',
                    children: [
                      $.jsx('input', {
                        className: `${grokInputClass} rok-model-input`,
                        placeholder: grokText('上下文容量 (如 1M, 200K)', 'Context window (e.g. 1M)'),
                        value: profileForm.contextWindowTokensText,
                        onChange: e => setProfileForm(prev => prev && ({ ...prev, contextWindowTokensText: e.currentTarget.value })),
                      }),
                      $.jsx('input', {
                        className: `${grokInputClass} rok-model-input`,
                        placeholder: grokText('摘要阈值 (如 400K)', 'Summary threshold (e.g. 400K)'),
                        value: profileForm.summaryThresholdTokensText,
                        onChange: e => setProfileForm(prev => prev && ({ ...prev, summaryThresholdTokensText: e.currentTarget.value })),
                      }),
                    ],
                  }),
                  $.jsxs('div', {
                    className: 'grok-host-actions',
                    children: [
                      $.jsx(J, { type: 'button', size: 'sm', variant: 'secondary', style: vr.actionWeakBorder, onClick: () => setProfileForm(null), children: grokText('取消', 'Cancel') }),
                      $.jsx(J, { type: 'submit', size: 'sm', variant: 'primary', children: grokText('确认档案', 'Apply profile') }),
                    ],
                  }),
                ],
              }) : null,
            ],
          }),

          // Default Route Section
          $.jsx(qn, {
            anchorId: 'outside-settings',
            title: grokText('默认路由', 'Default route'),
            titleAccessory: $.jsx(J, {
              type: 'button',
              size: 'sm',
              variant: 'secondary',
              style: vr.actionWeakBorder,
              disabled: !canConfigure || busy || !config.profiles.length || !config.defaultRoute || !availableDefaultFallbacks.length,
              onClick: () => {
                const nextFb = availableDefaultFallbacks[0];
                if (!nextFb) return;
                setConfig(prev => ({
                  ...prev,
                  defaultRoute: prev.defaultRoute
                    ? { ...prev.defaultRoute, fallbacks: [...prev.defaultRoute.fallbacks, { profileId: nextFb.id, effort: 'default' }] }
                    : null,
                }));
              },
              children: grokText('添加备用', 'Add fallback'),
            }),
            footer: grokText('未单独配置的场景和 Bot 将使用此模型与备用链', 'Default model and fallback chain for uncustomized Bots and scenarios'),
            flushCard: true,
            children: !config.profiles.length || !config.defaultRoute ? $.jsx('p', {
              className: 'rok-model-empty',
              children: grokText('请先添加模型档案后设置默认路由。', 'Add a profile to configure the default route.'),
            }) : $.jsxs($.Fragment, {
              children: [
                $.jsxs('div', {
                  className: 'rok-model-row',
                  children: [
                    $.jsx(RokOfficialSelect, {
                      ariaLabel: grokText('默认主模型', 'Default primary profile'),
                      disabled: !canConfigure || busy,
                      value: config.defaultRoute.profileId,
                      options: config.profiles.map(p => ({ value: p.id, label: `${p.name} (${p.model})` })),
                      onChange: nextProfileId => {
                        const nextP = profileById(nextProfileId);
                        setConfig(prev => ({
                          ...prev,
                          defaultRoute: {
                            profileId: nextProfileId,
                            effort: rokEffortFor(nextP, prev.defaultRoute?.effort),
                            fallbacks: (prev.defaultRoute?.fallbacks ?? []).filter(f => f.profileId !== nextProfileId),
                          },
                        }));
                      },
                    }),
                    $.jsx(RokOfficialSelect, {
                      className: 'rok-select-wrap-effort',
                      ariaLabel: grokText('默认思考强度', 'Default effort'),
                      disabled: !canConfigure || busy,
                      value: config.defaultRoute.effort,
                      placement: 'bottom-end',
                      options: [
                        { value: 'default', label: grokText('模型默认', 'Default') },
                        ...(defaultProfile?.efforts ?? []).map(level => ({ value: level, label: level })),
                      ],
                      onChange: effort => setConfig(prev => ({
                        ...prev,
                        defaultRoute: prev.defaultRoute ? { ...prev.defaultRoute, effort } : null,
                      })),
                    }),
                  ],
                }),
                config.defaultRoute.fallbacks.map((fb, idx) => {
                  const fbProfile = profileById(fb.profileId);
                  return $.jsxs('div', {
                    className: 'rok-model-row',
                    children: [
                      $.jsx('span', { className: 'rok-model-tag', children: `#${idx + 1}` }),
                      $.jsx(RokOfficialSelect, {
                        ariaLabel: `${grokText('备用模型', 'Fallback profile')} #${idx + 1}`,
                        disabled: !canConfigure || busy,
                        value: fb.profileId,
                        options: config.profiles
                          .filter(p => p.id !== config.defaultRoute.profileId && (p.id === fb.profileId || !config.defaultRoute.fallbacks.some((other, oi) => oi !== idx && other.profileId === p.id)))
                          .map(p => ({ value: p.id, label: `${p.name} (${p.model})` })),
                        onChange: pid => {
                          const nextP = profileById(pid);
                          setConfig(prev => {
                            if (!prev.defaultRoute) return prev;
                            const nextFallbacks = [...prev.defaultRoute.fallbacks];
                            nextFallbacks[idx] = { profileId: pid, effort: rokEffortFor(nextP, fb.effort) };
                            return { ...prev, defaultRoute: { ...prev.defaultRoute, fallbacks: nextFallbacks } };
                          });
                        },
                      }),
                      $.jsx(RokOfficialSelect, {
                        className: 'rok-select-wrap-effort',
                        ariaLabel: `${grokText('备用思考强度', 'Fallback effort')} #${idx + 1}`,
                        disabled: !canConfigure || busy,
                        value: fb.effort,
                        placement: 'bottom-end',
                        options: [
                          { value: 'default', label: grokText('模型默认', 'Default') },
                          ...(fbProfile?.efforts ?? []).map(level => ({ value: level, label: level })),
                        ],
                        onChange: effort => setConfig(prev => {
                          if (!prev.defaultRoute) return prev;
                          const nextFallbacks = [...prev.defaultRoute.fallbacks];
                          nextFallbacks[idx] = { ...fb, effort };
                          return { ...prev, defaultRoute: { ...prev.defaultRoute, fallbacks: nextFallbacks } };
                        }),
                      }),
                      $.jsx(J, {
                        type: 'button',
                        size: 'sm',
                        variant: 'secondary',
                        sentiment: 'danger',
                        style: vr.actionWeakBorder,
                        disabled: !canConfigure || busy,
                        onClick: () => setConfig(prev => {
                          if (!prev.defaultRoute) return prev;
                          return { ...prev, defaultRoute: { ...prev.defaultRoute, fallbacks: prev.defaultRoute.fallbacks.filter((_, i) => i !== idx) } };
                        }),
                        children: grokText('移除', 'Remove'),
                      }),
                    ],
                  }, `${fb.profileId}-${idx}`);
                }),
              ],
            }),
          }),

          // Scenario Routes Section
          $.jsx(qn, {
            anchorId: 'outside-settings',
            title: grokText('场景路由', 'Scenario routes'),
            footer: grokText('为输入建议、摘要、子代理、定时任务或主动提醒单独指定模型', 'Optionally route specific system scenarios to dedicated profiles'),
            flushCard: true,
            children: !config.profiles.length ? $.jsx('p', {
              className: 'rok-model-empty',
              children: grokText('请先添加模型档案后配置场景路由。', 'Add a profile to configure scenario routes.'),
            }) : ROK_SCENARIOS.map(([key, zhLabel, enLabel]) => {
              const entry = config.scenarioRoutes?.[key] ?? null;
              const scProfile = entry ? profileById(entry.profileId) : null;
              const scenarioTitle = grokText(zhLabel, enLabel);
              return $.jsxs('div', {
                className: 'rok-model-scenario-row',
                'data-scenario': key,
                children: [
                  $.jsxs('div', {
                    className: 'rok-model-scenario-label',
                    children: [
                      $.jsx('strong', { children: scenarioTitle }),
                      $.jsx('span', { children: entry ? (scProfile?.name ?? entry.profileId) : grokText('跟随默认', 'Follow default') }),
                    ],
                  }),
                  $.jsx(RokOfficialSelect, {
                    ariaLabel: `${scenarioTitle} ${grokText('模型档案', 'profile')}`,
                    disabled: !canConfigure || busy,
                    value: entry?.profileId ?? '',
                    options: [
                      { value: '', label: grokText('跟随默认路由', 'Follow default route') },
                      ...config.profiles.map(p => ({ value: p.id, label: `${p.name} (${p.model})` })),
                    ],
                    onChange: pid => {
                      if (!pid) {
                        setScenarioRoute(key, '', 'default');
                        return;
                      }
                      const nextP = profileById(pid);
                      setScenarioRoute(key, pid, rokEffortFor(nextP, entry?.effort));
                    },
                  }),
                  $.jsx(RokOfficialSelect, {
                    className: 'rok-select-wrap-effort',
                    ariaLabel: `${scenarioTitle} ${grokText('思考强度', 'effort')}`,
                    disabled: !canConfigure || busy || !entry,
                    value: entry?.effort ?? 'default',
                    placement: 'bottom-end',
                    options: [
                      { value: 'default', label: grokText('模型默认', 'Default') },
                      ...(scProfile?.efforts ?? []).map(level => ({ value: level, label: level })),
                    ],
                    onChange: effort => {
                      if (!entry) return;
                      setScenarioRoute(key, entry.profileId, effort);
                    },
                  }),
                ],
              }, key);
            }),
          }),

          // Bot Routes Section
          $.jsxs(qn, {
            anchorId: 'outside-settings',
            title: grokText('Bot 路由覆盖', 'Bot route overrides'),
            titleAccessory: $.jsx(J, {
              type: 'button',
              size: 'sm',
              variant: 'secondary',
              style: vr.actionWeakBorder,
              disabled: !canConfigure || busy || !config.profiles.length,
              onClick: () => openBotRouteForm(null),
              children: grokText('添加 Bot 路由', 'Add bot route'),
            }),
            footer: grokText('为指定 Bot 覆盖默认模型与思考强度', 'Override default model and effort per Bot'),
            flushCard: true,
            children: [
              Object.keys(config.botRoutes).length === 0 ? $.jsx('p', {
                className: 'rok-model-empty',
                children: grokText('所有 Bot 当前均使用默认路由。', 'All Bots currently use the default route.'),
              }) : Object.entries(config.botRoutes).map(([agentId, route]) => {
                const p = profileById(route.profileId);
                const label = botDisplayName(agentId);
                return $.jsxs('div', {
                  className: 'rok-model-row',
                  children: [
                    $.jsxs('div', {
                      className: 'rok-model-row-main',
                      children: [
                        $.jsxs('div', {
                          className: 'rok-model-row-title',
                          children: [
                            $.jsx('strong', { children: label }),
                            label !== agentId ? $.jsx('span', { className: 'rok-model-tag', children: agentId }) : null,
                          ],
                        }),
                        $.jsxs('div', {
                          className: 'rok-model-tags',
                          children: [
                            $.jsx('span', { className: 'rok-model-tag', children: `${p?.name ?? route.profileId}${p?.model ? ` · ${p.model}` : ''}` }),
                            $.jsx('span', { className: 'rok-model-tag', children: route.effort === 'default' ? grokText('模型默认', 'default') : route.effort }),
                          ],
                        }),
                      ],
                    }),
                    $.jsxs('div', {
                      className: 'rok-model-inline',
                      children: [
                        $.jsx(J, {
                          type: 'button',
                          size: 'sm',
                          variant: 'secondary',
                          style: vr.actionWeakBorder,
                          disabled: !canConfigure || busy,
                          onClick: () => openBotRouteForm(agentId),
                          children: grokText('编辑', 'Edit'),
                        }),
                        $.jsx(J, {
                          type: 'button',
                          size: 'sm',
                          variant: 'secondary',
                          sentiment: 'danger',
                          style: vr.actionWeakBorder,
                          disabled: !canConfigure || busy,
                          onClick: () => removeBotRoute(agentId),
                          children: grokText('移除', 'Remove'),
                        }),
                      ],
                    }),
                  ],
                }, agentId);
              }),
              botForm ? $.jsxs('form', {
                className: 'rok-model-form',
                onSubmit: commitBotForm,
                children: [
                  agents.length > 0 && botForm.isNew ? $.jsxs('label', {
                    children: [
                      grokText('选择 Bot', 'Select Bot'),
                      $.jsx(RokOfficialSelect, {
                        ariaLabel: grokText('选择 Bot', 'Select Bot'),
                        value: agents.some(a => a.id === botForm.agentId) ? botForm.agentId : '',
                        options: [
                          { value: '', label: grokText('从 Bot 列表选择或手动输入 ID…', 'Choose a Bot or enter ID below…') },
                          ...agents.map(a => ({ value: a.id, label: a.name !== a.id ? `${a.name} (${a.id})` : a.id })),
                        ],
                        onChange: id => {
                          if (id) setBotForm(prev => prev && ({ ...prev, agentId: id }));
                        },
                      }),
                    ],
                  }) : null,
                  $.jsxs('label', {
                    children: [
                      botForm.agentId && botDisplayName(botForm.agentId) !== botForm.agentId
                        ? `${grokText('目标 Bot', 'Target Bot')}: ${botDisplayName(botForm.agentId)} (${botForm.agentId})`
                        : 'Bot ID',
                      $.jsx('input', {
                        className: `${grokInputClass} rok-model-input`,
                        value: botForm.agentId,
                        disabled: !botForm.isNew,
                        required: true,
                        placeholder: 'bot-alpha',
                        onChange: e => setBotForm(prev => prev && ({ ...prev, agentId: e.currentTarget.value })),
                      }),
                    ],
                  }),
                  $.jsxs('div', {
                    className: 'rok-model-grid2',
                    children: [
                      $.jsxs('label', {
                        children: [
                          grokText('指定模型档案', 'Profile'),
                          $.jsx(RokOfficialSelect, {
                            ariaLabel: grokText('指定模型档案', 'Profile'),
                            value: botForm.profileId,
                            options: config.profiles.map(p => ({ value: p.id, label: `${p.name} (${p.model})` })),
                            onChange: pid => {
                              const nextP = profileById(pid);
                              setBotForm(prev => prev && ({ ...prev, profileId: pid, effort: rokEffortFor(nextP, prev.effort) }));
                            },
                          }),
                        ],
                      }),
                      $.jsxs('label', {
                        children: [
                          grokText('思考强度', 'Effort'),
                          $.jsx(RokOfficialSelect, {
                            ariaLabel: grokText('思考强度', 'Effort'),
                            value: botForm.effort,
                            options: [
                              { value: 'default', label: grokText('模型默认', 'Default') },
                              ...(profileById(botForm.profileId)?.efforts ?? []).map(level => ({ value: level, label: level })),
                            ],
                            onChange: effort => setBotForm(prev => prev && ({ ...prev, effort })),
                          }),
                        ],
                      }),
                    ],
                  }),
                  $.jsxs('div', {
                    className: 'grok-host-actions',
                    children: [
                      $.jsx(J, { type: 'button', size: 'sm', variant: 'secondary', style: vr.actionWeakBorder, onClick: () => setBotForm(null), children: grokText('取消', 'Cancel') }),
                      $.jsx(J, { type: 'submit', size: 'sm', variant: 'primary', children: grokText('确认路由', 'Apply route') }),
                    ],
                  }),
                ],
              }) : null,
            ],
          }),

          notice ? $.jsx('p', { className: 'grok-host-success', role: 'status', children: notice }) : null,
          error && canConfigure ? $.jsx('p', { className: 'grok-host-error', role: 'alert', children: error }) : null,
          reload?.status === 'waiting' || reload?.status === 'pending'
            ? $.jsxs('div', {
                className: 'rok-model-inline',
                style: { alignItems: 'center', justifyContent: 'space-between', flexWrap: 'wrap', gap: '8px' },
                children: [
                  $.jsx('p', { className: 'grok-host-hint', role: 'status', style: { margin: 0 }, children: grokText('正在轮询 Host 重载状态…', 'Polling Host reload status…') }),
                  reload?.status === 'waiting' && reload?.forceable === true
                    ? $.jsx(J, {
                        type: 'button',
                        size: 'sm',
                        variant: 'secondary',
                        sentiment: 'danger',
                        style: vr.actionWeakBorder,
                        'data-rokbot-force-reload': 'true',
                        disabled: forceBusy || busy || Boolean(reload?.forceRequestedAt),
                        onClick: () => void forceApplyReload(),
                        children: forceBusy || reload?.forceRequestedAt
                          ? grokText('正在强制应用…', 'Force applying…')
                          : grokText('立即强制应用', 'Force apply now'),
                      })
                    : null,
                ],
              })
            : null,

          $.jsxs('div', {
            className: 'rok-model-footer',
            children: [
              $.jsx('span', {
                className: 'grok-host-hint',
                children: grokText('修改后点击“保存配置”同步至 Host。', 'Click Save configuration to apply changes on Host.'),
              }),
              $.jsxs('div', {
                className: 'grok-host-actions',
                children: [
                  !embedded ? $.jsx(J, {
                    type: 'button',
                    size: 'md',
                    variant: 'secondary',
                    style: vr.actionWeakBorder,
                    onClick: () => onClose?.(),
                    children: grokText('关闭', 'Close'),
                  }) : null,
                  $.jsx(J, {
                    type: 'button',
                    size: 'md',
                    variant: 'primary',
                    pending: busy,
                    disabled: !canConfigure || busy || !config.providers.length || !config.profiles.length,
                    onClick: () => void saveAll(),
                    children: busy ? grokText('保存中…', 'Saving…') : grokText('保存配置', 'Save configuration'),
                  }),
                ],
              }),
            ],
          }),
        ],
      }),
    ],
  });

  if (embedded) return content;
  return $.jsxs(bt.Root, {
    open: true,
    onOpenChange: value => onClose?.(value),
    size: 'lg',
    className: 'grok-host-dialog rok-model-dialog',
    'aria-label': grokText('模型配置', 'Model configuration'),
    children: [
      $.jsx(bt.CloseButton, {}),
      content,
    ],
  });
}

function RokModelConfigModal({ open, onOpenChange, onSaved }) {
  return RokModelConfigView({
    active: Boolean(open),
    embedded: false,
    onSaved,
    onClose: () => onOpenChange(false),
  });
}

function rokConsumePendingModelTarget() {
  const win = globalThis.window;
  if (!win || !win.__rokbotPendingModelTarget) return { agentId: '', agentName: '' };
  const target = win.__rokbotPendingModelTarget;
  delete win.__rokbotPendingModelTarget;
  return {
    agentId: typeof target?.agentId === 'string' ? target.agentId : '',
    agentName: typeof target?.agentName === 'string' ? target.agentName : '',
  };
}

function RokModelSettings() {
  const [focusTarget, setFocusTarget] = Q.useState(rokConsumePendingModelTarget);
  const sectionRef = Q.useRef(null);

  Q.useEffect(() => {
    const onFocusRequest = event => {
      const detail = event?.detail;
      if (detail && typeof detail.agentId === 'string') {
        setFocusTarget({
          agentId: detail.agentId,
          agentName: typeof detail.agentName === 'string' ? detail.agentName : '',
        });
      }
      sectionRef.current?.scrollIntoView?.({ block: 'start', behavior: 'smooth' });
    };
    globalThis.window?.addEventListener?.('rokbot-local:model-focus-request', onFocusRequest);
    return () => {
      globalThis.window?.removeEventListener?.('rokbot-local:model-focus-request', onFocusRequest);
    };
  }, []);

  return $.jsx('div', {
    ref: sectionRef,
    'data-rokbot-section': 'model',
    className: 'rok-model-settings-root',
    children: $.jsx(RokModelConfigView, {
      active: true,
      embedded: true,
      focusAgentId: focusTarget.agentId,
      focusAgentName: focusTarget.agentName,
    }),
  });
}

// Settings > General > Usage: the Host's usage report (GET /local/usage/report) as the usage
// dashboard; an older Host gets the original summary (GET /local/usage): today, the last 7 and
// 30 days with cards, tokens per hour or day stacked by model, the share per model and a table. The charts come from rok-usage-charts.js (the admin page's usage-charts.js)
// as a tree that becomes JSX here; counts are short (rok-usage-format.js) with the exact number
// on hover and on a long press (or Enter) on touch screens.
const rokUsageStyles = `
.rok-usage-periods{display:inline-flex;gap:4px;padding:2px;border-radius:999px;background:color-mix(in srgb,currentColor 6%,transparent)}
.rok-usage-periods button{border:0;background:none;color:inherit;font:inherit;font-size:12px;line-height:18px;padding:3px 10px;border-radius:999px;cursor:pointer;opacity:.65}
.rok-usage-periods button[aria-checked=true]{background:var(--sand-bg-elevated,#fff);opacity:1;box-shadow:0 1px 2px #0000001f}
.rok-usage-periods button:focus-visible{outline:2px solid currentColor;outline-offset:1px}
.rok-usage-count{cursor:help;-webkit-touch-callout:none;user-select:none;border-radius:3px}
.rok-usage-count:focus-visible{outline:2px solid currentColor;outline-offset:1px}
.rok-usage-host{min-width:0}
.rok-usage-legacy-head{display:flex;justify-content:flex-end;margin-bottom:10px}
`;
function RokUsageCount({ value, wrap }) {
  const locale = grokText('zh-CN', 'en'), [exact, setExact] = Q.useState(false), timer = Q.useRef(null);
  const short = rokFormatCount(value, locale), full = rokFormatExactCount(value, locale);
  const shown = exact ? full : short;
  const flip = () => setExact(current => !current);
  const stop = () => { clearTimeout(timer.current); timer.current = null; };
  Q.useEffect(() => stop, []);
  return $.jsx('span', {
    className: 'rok-usage-count', title: full, 'data-exact': full, tabIndex: 0,
    onPointerDown: event => { if (event.pointerType !== 'mouse') { stop(); timer.current = setTimeout(() => { timer.current = null; flip(); }, 450); } },
    onPointerUp: stop, onPointerLeave: stop, onPointerCancel: stop,
    onContextMenu: event => { if (event.nativeEvent?.pointerType !== 'mouse') event.preventDefault(); },
    onKeyDown: event => { if (event.key === 'Enter' || event.key === ' ') { event.preventDefault(); flip(); } },
    children: wrap ? wrap(shown) : shown,
  });
}
// One rok-usage-charts.js tree node as JSX; { count } nodes become RokUsageCount.
function rokUsageJsx(node, key) {
  if (typeof node === 'string' || typeof node === 'number') return node;
  if ('count' in node) {
    const value = node.count;
    return $.jsx(RokUsageCount, { value, wrap: node.unit === 'requests' ? text => rokWithRequestUnit(text, value, grokText('zh-CN', 'en')) : undefined }, key);
  }
  const props = {};
  for (const [name, value] of Object.entries(node.attrs)) props[name === 'class' ? 'className' : name === 'tabindex' ? 'tabIndex' : name] = value;
  props.children = node.children.map((child, index) => rokUsageJsx(child, index));
  return $.jsx(node.tag, props, key);
}
function RokUsageCharts({ usage, period }) {
  const box = Q.useRef(null), tips = Q.useRef([]), [width, setWidth] = Q.useState(0), locale = grokText('zh-CN', 'en');
  Q.useEffect(() => {
    const element = box.current;
    if (!element || typeof ResizeObserver !== 'function') return undefined;
    const observer = new ResizeObserver(() => setWidth(element.clientWidth));
    observer.observe(element); setWidth(element.clientWidth);
    const detach = rokAttachUsageTooltip(element, () => tips.current, locale);
    return () => { observer.disconnect(); detach(); };
  }, []);
  const view = rokUsageView(usage, period, { locale, width: width || 600 });
  tips.current = view.tips;
  return $.jsx('div', { className: 'rok-usage-host', ref: box, children: view.tree ? rokUsageJsx(view.tree, 'view') : null });
}
const ROK_USAGE_PERIODS = [['today', '今天', 'Today'], ['7d', '近 7 天', '7 days'], ['30d', '近 30 天', '30 days']];
// The original summary (GET /local/usage) for a Host without the usage report.
function RokLegacyUsage({ api }) {
  const [usage, setUsage] = Q.useState(null), [failed, setFailed] = Q.useState(false), [period, setPeriod] = Q.useState('today');
  Q.useEffect(() => {
    let alive = true;
    const load = () => api.getUsage({ timeZone: Intl.DateTimeFormat().resolvedOptions().timeZone })
      .then(value => { if (!alive) return; if (value?.ok === false || !Array.isArray(value?.periods)) setFailed(true); else { setUsage(value); setFailed(false); } })
      .catch(() => { if (alive) setFailed(true); });
    void load();
    const release = typeof api.onConnectionChanged === 'function' ? api.onConnectionChanged(() => void load()) : () => {};
    return () => { alive = false; try { release?.(); } catch {} };
  }, []);
  const current = usage?.periods?.find(item => item.id === period) ?? usage?.periods?.[0] ?? null;
  const tabs = $.jsx('div', { className: 'rok-usage-periods', role: 'radiogroup', 'aria-label': grokText('时间段', 'Period'),
    children: ROK_USAGE_PERIODS.filter(([id]) => !usage || usage.periods.some(item => item.id === id)).map(([id, zh, en]) => $.jsx('button', {
      type: 'button', role: 'radio', 'aria-checked': (current?.id ?? period) === id ? 'true' : 'false', onClick: () => setPeriod(id), children: grokText(zh, en),
    }, id)) });
  return $.jsxs($.Fragment, { children: [
    $.jsx('div', { className: 'rok-usage-legacy-head', children: tabs }),
    current ? $.jsx(RokUsageCharts, { usage, period: current.id }) : $.jsx(X, { anchorId: null, variant: 'card',
      label: failed ? grokText('无法读取用量', 'Could not load usage') : grokText('正在读取…', 'Loading…'), description: null }),
  ] });
}
// The usage dashboard (rok-usage-dashboard.js, the admin page's usage-dashboard.js) owns its
// element: ranges, filters, trend, breakdowns, requests and CSV export through getUsage({ report }).
function rokConsumePendingUsageFilter() {
  const win = globalThis.window;
  if (!win || !win.__rokbotPendingUsageFilter) return null;
  const pending = win.__rokbotPendingUsageFilter;
  delete win.__rokbotPendingUsageFilter;
  return pending && typeof pending === 'object' ? pending : null;
}

function RokUsageDashboard({ api, onUnsupported }) {
  const box = Q.useRef(null);
  Q.useEffect(() => {
    const element = box.current;
    if (!element) return undefined;
    const pending = rokConsumePendingUsageFilter();
    const initialFilters = pending?.agentId ? { agentId: pending.agentId } : undefined;
    const request = async query => {
      const { timeZone, filters = {}, exportCsv, ...rest } = query;
      const value = await api.getUsage({ timeZone, report: { ...rest, ...filters, ...(exportCsv ? { export: 'csv' } : {}) } });
      if (value?.ok === false) throw Object.assign(new Error(value.error || value.message || grokText('无法读取用量', 'Could not load usage')), { status: value.status });
      return value;
    };
    const dashboard = rokMountUsageDashboard(element, {
      load: request,
      exportCsv: request,
      locale: grokText('zh-CN', 'en'),
      initialFilters,
      onUnsupported,
    });
    if (pending) dashboard?.setFilterState?.(pending);
    const onFilterRequest = event => {
      const detail = event?.detail;
      if (detail && typeof detail === 'object') dashboard?.setFilterState?.(detail);
    };
    globalThis.window?.addEventListener?.('rokbot-local:usage-filter-request', onFilterRequest);
    const release = typeof api.onConnectionChanged === 'function' ? api.onConnectionChanged(() => void dashboard.refresh()) : () => {};
    return () => {
      globalThis.window?.removeEventListener?.('rokbot-local:usage-filter-request', onFilterRequest);
      try { release?.(); } catch {}
      dashboard.destroy();
    };
  }, []);
  return $.jsx('div', { className: 'rok-usage-host', ref: box });
}
function RokUsageSettings() {
  const api = globalThis.window?.localBot, [legacy, setLegacy] = Q.useState(false);
  if (typeof api?.getUsage !== 'function') return null;
  return $.jsx('div', {
    'data-rokbot-section': 'usage',
    children: $.jsxs($.Fragment, {
      children: [
        $.jsx('style', { children: rokUsageStyles + ROK_USAGE_CHART_CSS + ROK_USAGE_DASHBOARD_CSS }),
        $.jsx(qn, { anchorId: 'usage', title: grokText('用量', 'Usage'), children: [legacy
          ? $.jsx(RokLegacyUsage, { api }, 'legacy')
          : $.jsx(RokUsageDashboard, { api, onUnsupported: () => setLegacy(true) }, 'dashboard')] }),
      ],
    }),
  });
}

function GrokHostConnection() {
  const [open, setOpen] = Q.useState(false), [server, setServer] = Q.useState(''), [key, setKey] = Q.useState('');
  const [username, setUsername] = Q.useState(''), [password, setPassword] = Q.useState('');
  const [authMode, setAuthMode] = Q.useState('password');
  const [editing, setEditing] = Q.useState(false), [addingAccount, setAddingAccount] = Q.useState(false), [tailcat, setTailcat] = Q.useState(false);
  const [changingPassword, setChangingPassword] = Q.useState(false);
  const [currentPassword, setCurrentPassword] = Q.useState(''), [newPassword, setNewPassword] = Q.useState(''), [confirmPassword, setConfirmPassword] = Q.useState('');
  const [notice, setNotice] = Q.useState('');
  const [localRole, setLocalRole] = Q.useState(null);
  const [accounts, setAccounts] = Q.useState([]);
  const [busy, setBusy] = Q.useState(false), [error, setError] = Q.useState(''), [status, setStatus] = Q.useState(null);
  const input = Q.useRef(null), submitting = Q.useRef(false), composing = Q.useRef(false), editingRef = Q.useRef(false), addingRef = Q.useRef(false);
  editingRef.current = editing;
  addingRef.current = addingAccount;
  const applyStatus = value => {
    setStatus(value);
    if (value?.role) setLocalRole(value.role);
    if (!editingRef.current && !addingRef.current && !submitting.current) { setTailcat(value.tailcat === true); if (value.server) setServer(value.server); }
  };
  const refresh = () => {
    const reqs = [window.localBot.connectionStatus().then(applyStatus).catch(failure => setError(failure?.message || grokText('无法读取连接状态。', 'Could not load connection status.')))];
    if (typeof window.localBot.getLocalStatus === 'function') {
      reqs.push(window.localBot.getLocalStatus().then(res => { if (res?.role) setLocalRole(res.role); }).catch(() => {}));
    }
    if (typeof window.localBot.listAccounts === 'function') {
      reqs.push(window.localBot.listAccounts().then(res => { if (Array.isArray(res?.accounts)) setAccounts(res.accounts); }).catch(() => {}));
    }
    return Promise.all(reqs);
  };
  const request = () => {
    window.__grokLocalConnectionRequested = false;
    setError(''); setNotice(''); setKey(''); setUsername(''); setPassword('');
    setAuthMode('password'); setEditing(false); setAddingAccount(false); setChangingPassword(false);
    setCurrentPassword(''); setNewPassword(''); setConfirmPassword('');
    setOpen(true); void refresh();
  };
  Q.useEffect(() => {
    void refresh();
    return window.localBot.onConnectionChanged(applyStatus);
  }, []);
  Q.useEffect(() => {
    if (!open) return;
    const timer = setInterval(refresh, 5000);
    return () => clearInterval(timer);
  }, [open]);
  Q.useEffect(() => {
    // Opening the settings and the nested dialog in one commit hides the dialog from accessibility.
    const pending = window.__grokLocalConnectionRequested ? setTimeout(request, 0) : null;
    window.addEventListener('grokbot-local:connect-request', request);
    return () => { clearTimeout(pending); window.removeEventListener('grokbot-local:connect-request', request); };
  }, []);
  const connect = async event => {
    event.preventDefault();
    if (submitting.current || !server.trim()) return;
    if (!editing && (authMode === 'password' ? !password : !key.trim())) return;
    submitting.current = true; setBusy(true); setError('');
    try {
      const result = await window.localBot.pair({
        server, mode: authMode, username, password, key, tailcat, edit: editing, keepPrevious: addingAccount,
      });
      if (!result?.ok) throw new Error(result?.error || grokText('连接失败，请检查登录信息后重试。', 'Could not connect. Check your credentials and try again.'));
      setKey(''); setUsername(''); setPassword(''); setEditing(false); setAddingAccount(false); setOpen(false);
    }
    catch (failure) { setError(failure?.message || grokText('操作失败，请重试。', 'Something went wrong. Try again.')); }
    finally { submitting.current = false; setBusy(false); }
  };
  const disconnect = async () => {
    if (submitting.current) return;
    submitting.current = true; setBusy(true); setError(''); setNotice('');
    try { await window.localBot.disconnect(); setStatus({ paired: false }); setKey(''); setPassword(''); }
    catch (failure) { setError(failure?.message || grokText('操作失败，请重试。', 'Something went wrong. Try again.')); }
    finally { submitting.current = false; setBusy(false); }
  };
  const submitPasswordChange = async event => {
    event.preventDefault();
    if (submitting.current || !currentPassword || !newPassword) return;
    if (newPassword !== confirmPassword) { setError(grokText('两次输入的新密码不一致。', 'New passwords do not match.')); return; }
    submitting.current = true; setBusy(true); setError(''); setNotice('');
    try {
      await window.localBot.changePassword({ currentPassword, newPassword });
      setCurrentPassword(''); setNewPassword(''); setConfirmPassword('');
      setChangingPassword(false);
      setNotice(grokText('密码已更新，下次登录请使用新密码。', 'Password updated. Use your new password next time you sign in.'));
    } catch (failure) {
      setError(failure?.message || grokText('修改密码失败，请重试。', 'Could not update password. Try again.'));
    } finally {
      submitting.current = false; setBusy(false);
    }
  };
  Q.useEffect(() => { if (open && status && (!status.paired || addingAccount)) input.current?.focus(); }, [open, status?.paired, addingAccount]);
  const retainFocus = event => {
    if (event.key !== 'Tab') return;
    const fields = [...event.currentTarget.querySelectorAll('button:not([disabled]), input:not([disabled]), select:not([disabled])')].filter(element => element.tabIndex >= 0 && element.getClientRects().length);
    if (!fields.length) return;
    event.preventDefault(); event.stopPropagation();
    const current = fields.indexOf(document.activeElement);
    fields[(current + (event.shiftKey ? -1 : 1) + fields.length) % fields.length].focus();
  };
  const field = (label, value, onChange, type, placeholder, ref, options = {}) => $.jsxs('label', { children: [label,
    $.jsx('input', { className: grokInputClass, 'aria-label': label, type, value, placeholder, ref,
      required: options.required !== false,
      autoComplete: options.autoComplete ?? 'off', spellCheck: false, disabled: busy,
      maxLength: options.maxLength ?? (options.code ? 6 : undefined),
      pattern: options.code ? '[A-Za-z0-9]{6}' : undefined,
      autoCapitalize: options.code ? 'characters' : 'off',
      onChange: event => onChange(event.currentTarget.value),
      onCompositionStart: () => { composing.current = true; }, onCompositionEnd: () => { composing.current = false; },
      onKeyDown: grokBlockComposedEnter(composing) })] });
  const paired = Boolean(status?.paired), person = status?.profile;
  const activeAccount = accounts.find(acc => acc.active) ?? null;
  const effectiveRole = localRole ?? activeAccount?.user?.role ?? status?.role ?? 'admin';
  const accountDisplayName = activeAccount?.user?.displayName || person?.displayName || activeAccount?.user?.username || grokText('本地账户', 'Local account');
  const accountUsername = activeAccount?.user?.username || status?.username || status?.user?.username || '';
  const hasAccountsApi = typeof window.localBot?.listAccounts === 'function';
  const title = paired ? grokText('账户与连接', 'Account & connection') : grokText('连接你的 RokBot', 'Connect your RokBot');
  const stateLabel = status?.state === 'online' ? grokText('已连接', 'Connected') : status?.state === 'connecting' ? grokText('正在连接', 'Connecting') : grokText('正在重新连接', 'Reconnecting');
  const formInvalid = !server.trim() || (!editing && (authMode === 'password' ? !password : !key.trim()));
  return $.jsxs($.Fragment, { children: [
    $.jsx(J, { onClick: request, size: 'md', style: vr.actionWeakBorder, variant: 'secondary', children: grokText('账户与连接', 'Account & connection') }),
    open ? $.jsxs(bt.Root, { 'aria-label': title, open: true, onOpenChange: setOpen, size: 'sm',
      className: 'grok-host-dialog', initialFocus: input, onKeyDown: retainFocus, children: [
      $.jsx('style', { children: grokConnectionStyles }), $.jsx(bt.CloseButton, {}),
      !status ? $.jsx('div', { className: 'grok-host-content', role: 'status', children: error || grokText('正在读取连接…', 'Loading connection…') }) : paired && changingPassword ?
      $.jsxs('form', { className: 'grok-host-content', onSubmit: submitPasswordChange, children: [
        $.jsx('header', { children: $.jsx(bt.Title, { children: grokText('修改密码', 'Change password') }) }),
        $.jsxs('div', { className: 'grok-host-fields', children: [
          $.jsxs('label', { children: [grokText('当前密码', 'Current password'), $.jsx('input', { className: grokInputClass, type: 'password', value: currentPassword, maxLength: 128, required: true, disabled: busy, autoComplete: 'current-password', onChange: event => setCurrentPassword(event.currentTarget.value), onCompositionStart: () => { composing.current = true; }, onCompositionEnd: () => { composing.current = false; }, onKeyDown: grokBlockComposedEnter(composing) })] }),
          $.jsxs('label', { children: [grokText('新密码', 'New password'), $.jsx('input', { className: grokInputClass, type: 'password', value: newPassword, minLength: 8, maxLength: 128, required: true, disabled: busy, autoComplete: 'new-password', placeholder: grokText('至少 8 位', 'At least 8 characters'), onChange: event => setNewPassword(event.currentTarget.value), onCompositionStart: () => { composing.current = true; }, onCompositionEnd: () => { composing.current = false; }, onKeyDown: grokBlockComposedEnter(composing) })] }),
          $.jsxs('label', { children: [grokText('确认新密码', 'Confirm new password'), $.jsx('input', { className: grokInputClass, type: 'password', value: confirmPassword, minLength: 8, maxLength: 128, required: true, disabled: busy, autoComplete: 'new-password', onChange: event => setConfirmPassword(event.currentTarget.value), onCompositionStart: () => { composing.current = true; }, onCompositionEnd: () => { composing.current = false; }, onKeyDown: grokBlockComposedEnter(composing) })] }),
          error ? $.jsx('p', { className: 'grok-host-error', role: 'alert', children: error }) : null] }),
        $.jsxs('div', { className: 'grok-host-actions', children: [
          $.jsx(bt.Action, { type: 'button', onClick: () => { setChangingPassword(false); setError(''); }, disabled: busy, variant: 'secondary', children: grokText('取消', 'Cancel') }),
          $.jsx(bt.Action, { type: 'submit', disabled: busy || !currentPassword || newPassword.length < 8 || !confirmPassword, pending: busy, variant: 'primary', children: busy ? grokText('正在保存…', 'Saving…') : grokText('保存密码', 'Save password') })] })] }) : paired && !editing && !addingAccount ?
      $.jsxs('section', { className: 'grok-host-content', children: [
        $.jsx('header', { children: $.jsx(bt.Title, { children: title }) }),
        $.jsxs('div', { className: 'grok-host-summary-card', children: [
          $.jsxs('div', { className: 'grok-host-identity', children: [
            person?.avatarDataUrl ? $.jsx('img', { className: 'grok-host-avatar', src: person.avatarDataUrl, alt: '' }) :
              $.jsx('span', { className: 'grok-host-avatar grok-host-avatar-fallback', 'aria-hidden': true, children: Array.from(accountDisplayName || 'R')[0] }),
            $.jsxs('div', { className: 'grok-host-person', children: [
              $.jsx('strong', { children: accountDisplayName }),
              $.jsxs('div', { className: 'grok-host-person-meta', children: [
                accountUsername ? $.jsx('span', { children: `@${accountUsername}` }) : null,
                $.jsx('span', { className: 'grok-account-pill', 'data-role': effectiveRole === 'member' ? 'member' : 'admin', children: effectiveRole === 'member' ? grokText('普通用户', 'Member') : grokText('管理员', 'Admin') }),
              ] })] })] }),
          $.jsxs('div', { className: 'grok-host-details', style: { padding: 0, border: 0, background: 'transparent' }, children: [
            $.jsxs('div', { className: 'grok-host-detail', children: [$.jsx('span', { children: 'Host' }), $.jsx('span', { children: person?.hostName || 'RokBot Host' })] }),
            $.jsxs('div', { className: 'grok-host-detail', children: [$.jsx('span', { children: grokText('连接状态', 'Status') }),
              $.jsx('span', { className: 'grok-host-status', 'data-online': status.state === 'online', role: 'status', children: stateLabel })] }),
            $.jsxs('div', { className: 'grok-host-detail', children: [$.jsx('span', { children: grokText('连接方式', 'Connection') }),
              $.jsx('span', { children: status.tailcat ? 'Tailcat' + (status.transportPath === 'relay' ? ' · ' + grokText('中继', 'Relay') : status.transportPath === 'direct' ? ' · ' + grokText('直连', 'Direct') : '') : grokText('直接连接', 'Direct') })] }),
            $.jsxs('div', { className: 'grok-host-detail', children: [$.jsx('span', { children: grokText('配置权限', 'Config scope') }),
              $.jsx('span', { 'data-role': effectiveRole === 'member' ? 'member' : 'admin', children: effectiveRole === 'member'
                ? grokText('普通用户 · 只读继承 Host 配置', 'Member · Inherited Host config (read-only)')
                : grokText('管理员 · 可编辑全部配置', 'Admin · Full configuration access') })] })] }),
        ] }),
        hasAccountsApi ? $.jsxs('div', { className: 'grok-host-details', children: [
          $.jsxs('div', { className: 'grok-host-accounts-head', children: [
            $.jsx('span', { children: grokText('多账号管理', 'Accounts') }),
            $.jsx(J, { type: 'button', size: 'sm', variant: 'secondary', style: vr.actionWeakBorder, disabled: busy, onClick: () => {
              setError(''); setNotice(''); setUsername(''); setPassword(''); setKey('');
              setAuthMode('password'); setEditing(false);
              if (status?.server) setServer(status.server);
              setTailcat(status?.tailcat === true);
              setAddingAccount(true);
            }, children: grokText('登录其他账号', 'Sign in another account') }),
          ] }),
          ...accounts.map(acc => {
            const label = acc.user?.displayName || acc.user?.username || acc.deviceId;
            const roleText = acc.user?.role === 'member' ? grokText('普通用户', 'Member') : acc.user?.role === 'admin' ? grokText('管理员', 'Admin') : '';
            const meta = [acc.user?.username ? `@${acc.user.username}` : '', acc.server || '', roleText].filter(Boolean).join(' · ');
            return $.jsxs('div', { className: 'grok-host-account-row', children: [
              $.jsxs('div', { className: 'grok-host-account-info', children: [
                $.jsx('strong', { children: label }),
                meta ? $.jsx('span', { children: meta }) : null,
              ] }),
              $.jsx('div', { className: 'grok-host-account-actions', children: acc.active
                ? $.jsx('span', { className: 'grok-account-pill', children: grokText('当前', 'Active') })
                : $.jsxs($.Fragment, { children: [
                    $.jsx(J, { type: 'button', size: 'sm', variant: 'secondary', style: vr.actionWeakBorder, disabled: busy, onClick: async () => {
                      setBusy(true); setError('');
                      try {
                        const res = await window.localBot.switchAccount(acc.id);
                        if (!res?.ok) throw new Error(res?.error || grokText('切换账号失败', 'Could not switch account'));
                        setOpen(false);
                      } catch (failure) { setError(failure?.message || grokText('切换账号失败', 'Could not switch account')); }
                      finally { setBusy(false); }
                    }, children: grokText('切换', 'Switch') }),
                    typeof window.localBot?.removeAccount === 'function' ? $.jsx(J, { type: 'button', size: 'sm', variant: 'secondary', sentiment: 'danger', style: vr.actionWeakBorder, disabled: busy, onClick: async () => {
                      setBusy(true); setError('');
                      try {
                        const res = await window.localBot.removeAccount(acc.id);
                        if (res?.ok === false) throw new Error(res?.error || grokText('移除账号失败', 'Could not remove account'));
                        await refresh();
                      } catch (failure) { setError(failure?.message || grokText('移除账号失败', 'Could not remove account')); }
                      finally { setBusy(false); }
                    }, children: grokText('移除', 'Remove') }) : null,
                  ] }) }),
            ] }, acc.id);
          }),
        ] }) : null,
        notice ? $.jsx('p', { className: 'grok-host-success', role: 'status', children: notice }) : null,
        error ? $.jsx('p', { className: 'grok-host-error', role: 'alert', children: error }) : null,
        $.jsxs('div', { className: 'grok-host-actions grok-host-paired-actions', children: [
          $.jsx(bt.Action, { type: 'button', onClick: disconnect, disabled: busy, pending: busy, variant: 'secondary', children: busy ? grokText('正在退出…', 'Disconnecting…') : grokText('退出连接', 'Disconnect') }),
          typeof window.localBot?.changePassword === 'function' ? $.jsx(bt.Action, { type: 'button', onClick: () => { setError(''); setNotice(''); setChangingPassword(true); }, variant: 'secondary', children: grokText('修改密码', 'Change password') }) : null,
          $.jsx(bt.Action, { type: 'button', onClick: () => { setError(''); setNotice(''); setEditing(true); }, variant: 'secondary', children: grokText('编辑连接', 'Edit connection') }),
          $.jsx(bt.Action, { type: 'button', onClick: () => setOpen(false), variant: 'primary', children: grokText('完成', 'Done') })] })] }) :
      $.jsxs('form', { className: 'grok-host-content', onSubmit: connect, children: [
        $.jsxs('header', { children: [
          $.jsx('div', { className: 'grok-host-brand', children: $.jsx('img', {
            src: new URL('../../../local-client/icon.png', import.meta.url).href,
            alt: 'RokBot',
            onError: event => { event.currentTarget.style.display = 'none'; },
          }) }),
          $.jsx(bt.Title, { children: editing ? grokText('编辑连接', 'Edit connection') : addingAccount ? grokText('登录其他账号', 'Sign in another account') : grokText('连接你的 RokBot', 'Connect your RokBot') })] }),
        $.jsxs('div', { className: 'grok-host-fields', children: [
          $.jsxs('div', { className: 'grok-host-detail', children: [$.jsx('span', { children: 'Tailcat' }), $.jsx(q, { isChecked: tailcat, isDisabled: busy, label: 'Tailcat', onToggle: () => setTailcat(!tailcat), size: 'md' })] }),
          field(tailcat ? grokText('连接链接', 'Connection link') : grokText('Host 地址', 'Host address'), server, setServer, 'url', tailcat ? 'tailcat://connect/…' : 'https://bot.example.com', input),
          !editing ? $.jsxs($.Fragment, { children: [
            $.jsxs('div', { className: 'grok-host-mode-toggle', role: 'group', 'aria-label': grokText('登录方式', 'Sign-in method'), children: [
              $.jsx('button', { type: 'button', className: 'grok-host-mode-btn', 'aria-pressed': authMode === 'password', disabled: busy, onClick: () => { setAuthMode('password'); setError(''); }, children: grokText('账号密码登录', 'Account & password') }),
              $.jsx('button', { type: 'button', className: 'grok-host-mode-btn', 'aria-pressed': authMode === 'code', disabled: busy, onClick: () => { setAuthMode('code'); setError(''); }, children: grokText('配对码登录', 'Pairing code') }),
            ] }),
            authMode === 'password' ? $.jsxs($.Fragment, { children: [
              field(grokText('用户名', 'Username'), username, setUsername, 'text', grokText('普通用户必填，主管理员可留空', 'Username (optional for primary admin)'), null, { required: false, maxLength: 64, autoComplete: 'username' }),
              field(grokText('密码', 'Password'), password, setPassword, 'password', grokText('输入账号密码', 'Password'), null, { maxLength: 128, autoComplete: 'current-password' }),
            ] }) : field(grokText('配对码', 'Pairing code'), key, value => setKey(value.toUpperCase()), 'text', grokText('输入新的配对码', 'Pairing code'), null, { code: true }),
          ] }) : null,
          error ? $.jsx('p', { className: 'grok-host-error', role: 'alert', children: error }) : null] }),
        $.jsxs('div', { className: 'grok-host-actions', children: [
          $.jsx(bt.Action, { type: 'button', onClick: () => {
            if (addingAccount) { setAddingAccount(false); setError(''); setPassword(''); setKey(''); }
            else if (editing) { setEditing(false); setError(''); }
            else setOpen(false);
          }, variant: 'secondary', children: addingAccount ? grokText('返回', 'Back') : grokText('取消', 'Cancel') }),
          $.jsx(bt.Action, { type: 'submit', disabled: busy || formInvalid, pending: busy,
            variant: 'primary', children: busy ? grokText('正在连接…', 'Connecting…') : editing ? grokText('保存', 'Save') : addingAccount ? grokText('登录并添加', 'Sign in & add') : grokText('连接', 'Connect') })] })] })] }) : null,
  ] });
}
export { RokModelConfigModal, RokUsageSettings };
