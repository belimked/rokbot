// Choosing how a Bot looks in the rendered office (office.js), appended after office-create.js. The
// page with the clothes is the Host's (host/server/client-features/office/closet.js) in a sandboxed
// frame like the office itself; the title, closing and saving are here. A look is kept on the Host:
// everyone who sees the Bot sees the same person.
const ROK_CLOSET_PART = /^[a-z][a-z0-9_]{0,59}$/;

/** Whether this Host has a closet and this client can reach it; its version, or null. */
function rokOfficeClosetVersion() {
  const item = rokFeatureStore().getSnapshot().features.find(feature => feature.id === 'office');
  return item?.enabled === true && item.closet && typeof globalThis.window?.localBot?.officeDress === 'function' ? item.closet : null;
}

/** { id: version } as the Host tells it. */
function rokOfficeWorn(reply) {
  return Object.fromEntries(Object.entries(reply?.looks && typeof reply.looks === 'object' ? reply.looks : {}).filter(([id, version]) => id.length <= 100 && typeof version === 'string' && /^[a-z0-9]{1,64}$/.test(version)).slice(0, 500));
}

/** Keeps the scene dressed: what changed on the Host is fetched and handed on. Returns { id: version }. */
function RokUseOfficeWorn(active, send, turn) {
  const [worn, setWorn] = Z.useState({}), sent = Z.useRef({});
  Z.useEffect(() => {
    if (!active) return undefined;
    const api = globalThis.window.localBot;
    let alive = true, loading = false;
    const load = async () => {
      if (loading) return;
      loading = true;
      try {
        const now = rokOfficeWorn(await api.officeLooks());
        if (!alive) return;
        setWorn(previous => (JSON.stringify(previous) === JSON.stringify(now) ? previous : now));
        const gone = Object.keys(sent.current).filter(id => !Object.hasOwn(now, id));
        for (const id of gone) delete sent.current[id];
        if (gone.length) send(Object.fromEntries(gone.map(id => [id, null])));
        for (const [id, version] of Object.entries(now)) {
          if (sent.current[id] === version) continue;
          // One Bot whose look cannot be read keeps the look it was given; the next round tries again.
          const item = await api.officeLook(id).catch(() => null);
          if (!alive) return;
          if (!item) continue;
          sent.current[id] = version;
          send({ [id]: { version, walk: item.walk, sit: item.sit, face: item.face } });
        }
      } catch (error) { console.warn('[rokbot] office looks:', error); } finally { loading = false; }
    };
    void load();
    const timer = setInterval(() => { if (!globalThis.document.hidden) void load(); }, 60000);
    return () => { alive = false; clearInterval(timer); };
  }, [active, turn]);
  return worn;
}

const ROK_OFFICE_CLOSET_CSS = `
.rok-of__closet{position:relative;display:flex;flex-direction:column;width:100%;max-width:1160px;height:100%;max-height:760px;border-radius:22px;background:#fff;color:#201a16;overflow:hidden;-webkit-app-region:no-drag}
.rok-of__closet header{flex:none;display:flex;align-items:center;gap:12px;padding:12px 14px 12px 24px;border-bottom:1px solid #eee7da}
.rok-of__closet h2{flex:1;min-width:0;margin:0;font-size:18px;line-height:26px;font-weight:600;overflow:hidden;text-overflow:ellipsis;white-space:nowrap}
.rok-of__closet h2 small{margin-left:10px;font-size:13px;font-weight:400;color:#6f6458}
.rok-of__closet header button{flex:none;height:40px;min-width:40px;border:0;border-radius:20px;background:none;color:inherit}
.rok-of__closet header button:hover{background:#f6f1e7}
.rok-of__closet iframe{flex:1;min-height:0;width:100%;border:0}
.rok-of__closet p{position:absolute;inset:66px 0 0;display:grid;place-items:center;margin:0;color:#6f6458;pointer-events:none}
`;

function RokOfficeCloset({ agent, worn }) {
  const store = rokOfficeStore(), api = globalThis.window.localBot, name = N_(agent), frame = Z.useRef(null), close = Z.useRef(null);
  const [version] = Z.useState(rokOfficeClosetVersion), [state, setState] = Z.useState('loading');
  const doc = globalThis.document;
  if (!doc.getElementById('rok-office-closet-css')) { const style = doc.createElement('style'); style.id = 'rok-office-closet-css'; style.textContent = ROK_OFFICE_CLOSET_CSS; (doc.head ?? doc.documentElement).appendChild(style); }
  rokOfficeInstallCreateCss();
  Z.useEffect(() => {
    const page = frame.current;
    let alive = true, saving = false;
    const post = message => { if (alive) page.contentWindow?.postMessage({ rokbotCloset: 1, ...message }, '*'); };
    const timer = setTimeout(() => { if (alive) setState(current => (current === 'loading' ? 'failed' : current)); }, 20000);
    const receive = async event => {
      const message = event.data;
      if (event.source !== page.contentWindow || message?.rokbotCloset !== 1) return;
      if (message.type === 'ready') {
        const saved = worn ? await api.officeLook(agent.id).catch(() => null) : null;
        if (!alive) return;
        setState('ready'); post({ type: 'open', look: saved?.look ?? null, seed: rokOfficeHash(agent.id) }); page.focus();
      }
      if (message.type === 'part' && ROK_CLOSET_PART.test(String(message.name))) {
        const bytes = await api.officePart(message.name).catch(() => null);
        post({ type: 'part', name: message.name, bytes });
      }
      if (message.type === 'save' && !saving) {
        saving = true;
        try { await api.officeDress(agent.id, message.value); if (alive) store.dressed(); }
        catch (error) { console.warn('[rokbot] office look:', error); post({ type: 'saved', ok: false }); }
        finally { saving = false; }
      }
      if (message.type === 'close') store.wardrobe(null);
      if (message.type === 'error') { console.warn('[rokbot] closet:', String(message.message).slice(0, 300)); setState(current => (current === 'ready' ? current : 'failed')); }
    };
    globalThis.addEventListener('message', receive);
    page.src = api.featureFrameUrl({ id: 'office-closet', version });
    close.current?.focus();
    return () => { alive = false; clearTimeout(timer); globalThis.removeEventListener('message', receive); };
  }, []);
  const onKeyDown = event => { if (event.key === 'Escape') { event.preventDefault(); event.stopPropagation(); store.wardrobe(null); } };
  return rokOfficeEl('div', { className: 'rok-of__veil' },
    rokOfficeEl('div', { className: 'rok-of__closet', role: 'dialog', 'aria-modal': true, 'aria-labelledby': 'rok-of-closet-title', onKeyDown },
      rokOfficeEl('header', null, rokOfficeEl('h2', { id: 'rok-of-closet-title' }, rokOfficeText(`给${name}选个样子`, `Choose how ${name} looks`), rokOfficeEl('small', null, rokOfficeText('以后随时可以改', 'You can change it any time'))),
        rokOfficeEl('button', { ref: close, type: 'button', 'aria-label': rokOfficeText('关闭', 'Close'), onClick: () => store.wardrobe(null) }, rokOfficeIcon(ROK_OFFICE_ICONS.close))),
      rokOfficeEl('iframe', { ref: frame, sandbox: 'allow-scripts', referrerPolicy: 'no-referrer', title: rokOfficeText('选样子', 'Looks') }),
      state === 'ready' ? null : rokOfficeEl('p', { role: state === 'failed' ? 'alert' : 'status' }, state === 'failed' ? rokOfficeText('没能打开，请关闭后重试。', 'Could not open it. Close it and try again.') : rokOfficeText('正在打开…', 'Opening…'))));
}
