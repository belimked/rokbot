// Adding a Bot from the office (office.js), appended after it: name, position, duties, avatar and
// outfit in one dialog with a live preview. "+" in the list opens it too while the office is on;
// otherwise, and in the Web client, "+" does what it always did. The Bot is created with the
// official call, then walks in through the lift and takes its place.
const ROK_OFFICE_SHAPES = [['blob', '圆形', 'Round'], ['squircle', '方形', 'Square'], ['hex', '六边形', 'Hexagon'], ['star', '星形', 'Star'], ['cloud', '云朵', 'Cloud'], ['teardrop', '水滴', 'Drop']];
// The client's own avatar colors, so the Bot looks alike in the list, the chat and the office.
const ROK_OFFICE_TINTS = [['blue', '蓝色', 'Blue'], ['cyan', '青色', 'Cyan'], ['green', '绿色', 'Green'], ['lemon', '柠檬黄', 'Lemon'], ['yellow', '黄色', 'Yellow'], ['orange', '橙色', 'Orange'],
  ['red', '红色', 'Red'], ['magenta', '粉色', 'Pink'], ['violet', '紫色', 'Violet'], ['brown', '棕色', 'Brown'], ['gray', '灰色', 'Gray'], ['black', '黑色', 'Black']];
const ROK_OFFICE_NAME_MAX = 60, ROK_OFFICE_TITLE_MAX = 120, ROK_OFFICE_DUTIES_MAX = 2000;

/** "+" of the list: the office's dialog while the office is on, otherwise the official flow. */
function rokCreateBot(official) {
  if (rokOfficeAvailable() && rokFeatureStore().shows('office')) rokOfficeStore().create();
  else official();
}

/** A new Bot starts in a look the office does not have yet, as far as possible. */
function rokOfficeNewLook(agents, seed) {
  const least = list => {
    const count = id => agents.filter(agent => agent.isGroup !== true && (agent.avatarColor === id || agent.avatarShape === id)).length;
    const low = Math.min(...list.map(([id]) => count(id))), free = list.filter(([id]) => count(id) === low);
    return free[rokOfficeHash(seed) % free.length][0];
  };
  // Gray and black are for those who choose them.
  return { avatarShape: least(ROK_OFFICE_SHAPES), avatarColor: least(ROK_OFFICE_TINTS.slice(0, 9)) };
}

/** What createAgent gets; the name is the only thing asked for. */
function rokOfficeNewBot(draft) {
  return { name: draft.name.trim(), title: draft.title.trim(), description: draft.duties.trim(), avatarShape: draft.avatarShape, avatarColor: draft.avatarColor };
}

const ROK_OFFICE_CREATE_CSS = `
.rok-of__veil{position:absolute;inset:0;z-index:5;display:grid;place-items:center;padding:60px 20px 20px;background:rgba(18,16,28,.46)}
.rok-of__new{display:flex;width:100%;max-width:760px;max-height:100%;border-radius:22px;background:var(--of-card);overflow:hidden;-webkit-app-region:no-drag}
.rok-of__new aside{flex:none;width:232px;display:flex;flex-direction:column;align-items:center;justify-content:center;gap:2px;padding:20px;text-align:center}
.rok-of__new aside canvas{width:176px;height:208px;image-rendering:pixelated}
.rok-of__new aside b{max-width:100%;font-size:17px;line-height:24px;font-weight:600;overflow-wrap:anywhere}
.rok-of__new aside span{max-width:100%;font-size:13px;line-height:19px;overflow-wrap:anywhere}
.rok-of__new form{flex:1;min-width:0;display:flex;flex-direction:column}
.rok-of__new header{flex:none;display:flex;align-items:center;justify-content:space-between;padding:14px 14px 6px 24px}
.rok-of__new h2{margin:0;font-size:19px;line-height:26px;font-weight:600}
.rok-of__new header button{border:0;background:none}
.rok-of__new header button:hover{background:var(--of-field)}
.rok-of__fields{flex:1;min-height:0;overflow:auto;display:flex;flex-direction:column;gap:18px;padding:6px 24px 18px}
.rok-of__fields h3{margin:0 0 8px;font-size:13px;font-weight:600}
.rok-of__fields label{display:block;font-size:13px;font-weight:600}
.rok-of__fields input,.rok-of__fields textarea{display:block;width:100%;margin-top:6px;padding:9px 12px;border:1px solid var(--of-line);border-radius:12px;background:var(--of-bg);color:inherit;font:inherit;font-size:14px;font-weight:400;line-height:20px;-webkit-user-select:text;user-select:text}
.rok-of__fields textarea{min-height:82px;resize:vertical}
.rok-of__fields input:focus-visible,.rok-of__fields textarea:focus-visible{outline:2px solid #1668d8;outline-offset:0}
.rok-of__fields input::placeholder,.rok-of__fields textarea::placeholder{color:var(--of-mut)}
.rok-of__fields small{display:block;margin-top:6px;font-size:12px;font-weight:400;color:var(--of-mut)}
.rok-of__shapes,.rok-of__tints{display:flex;flex-wrap:wrap;gap:8px}
.rok-of__shapes button{position:relative;width:52px;height:52px;padding:0;border:0;border-radius:14px;background:var(--of-field);overflow:hidden}
.rok-of__shapes canvas{position:absolute;left:-18px;top:-22px;width:88px;height:104px;image-rendering:pixelated}
.rok-of__tints{margin-top:12px}
.rok-of__tints button{width:28px;height:28px;padding:0;border:0;border-radius:50%}
.rok-of__shapes button[aria-checked="true"],.rok-of__tints button[aria-checked="true"]{box-shadow:0 0 0 2px var(--of-card),0 0 0 4px var(--of-ink)}
.rok-of__new footer{flex:none;display:flex;align-items:center;justify-content:flex-end;gap:8px;padding:12px 20px 16px;border-top:1px solid var(--of-line)}
.rok-of__new footer .rok-of__note{flex:1;padding:0 4px}
.rok-of__new footer button{height:40px;padding:0 18px;border:0;border-radius:20px;background:var(--of-field)}
.rok-of__new footer button[type="submit"]{background:var(--of-btn);color:var(--of-on);font-weight:600}
.rok-of--small .rok-of__new aside{display:none}
`;

function rokOfficeInstallCreateCss() {
  const doc = globalThis.document;
  if (!doc || doc.getElementById('rok-office-create-css')) return;
  const style = doc.createElement('style');
  style.id = 'rok-office-create-css';
  style.textContent = ROK_OFFICE_CREATE_CSS;
  (doc.head ?? doc.documentElement).appendChild(style);
}

/** The Bot as the office draws it. */
function RokOfficeFace({ engine, look }) {
  const face = Z.useRef(null), key = `new|${look.theme ?? ''}|${look.color}|${look.shape}|${look.wear.hat}|${look.wear.kind}|${look.wear.cloth}|${look.wear.prop ?? ''}|${look.wear.glasses ?? ''}`;
  Z.useEffect(() => { if (engine && face.current) engine.PixelOffice.portrait(face.current, { ...look, sk: key }); }, [engine, key]);
  return rokOfficeEl('canvas', { ref: face, width: 44, height: 52, 'aria-hidden': true });
}

function RokOfficeCreate({ agents, engine, theme, dressed = false, closet = false }) {
  const store = rokOfficeStore(), client = wf(), { createAgent } = t_(client);
  rokOfficeInstallCreateCss();
  // One id per dialog: trying again after a lost answer never adds the Bot twice.
  const [nonce] = Z.useState(() => globalThis.crypto.randomUUID());
  const [draft, setDraft] = Z.useState(() => ({ name: '', title: '', duties: '', hat: null, cloth: null, ...rokOfficeNewLook(agents, nonce) }));
  const [pending, setPending] = Z.useState(false), [error, setError] = Z.useState('');
  const dialog = Z.useRef(null), name = Z.useRef(null);
  Z.useEffect(() => { name.current?.focus(); }, []);
  const change = patch => { setDraft(previous => ({ ...previous, ...patch })); setError(''); };

  // Until chosen, the outfit follows what is typed, by the rules of everyone else in the office.
  const agent = { id: nonce, ...rokOfficeNewBot(draft) };
  const outfit = { ...(draft.hat === null ? {} : { hat: draft.hat }), ...(draft.cloth === null ? {} : { cloth: draft.cloth }) };
  const look = { ...rokOfficeLook(agent, outfit), theme };
  const close = () => { if (!pending) store.cancelCreate(); };
  const submit = async event => {
    event.preventDefault();
    if (pending) return;
    if (!agent.name) { setError(rokOfficeText('请先给它起个名字。', 'Give it a name first.')); name.current?.focus(); return; }
    setPending(true); setError('');
    try {
      const { agent: created } = await createAgent({ clientNonce: nonce, ...rokOfficeNewBot(draft) }, { isKickstartRequested: true });
      // The chat shows that the greeting is on its way.
      void Promise.resolve(client.launcher?.kickstartAwaitingFirstMessage?.(created.id)).catch(() => {});
      if (closet) store.wardrobe(created.id);
      store.created(created.id, dressed ? {} : { hat: look.wear.hat, ...(draft.cloth !== null || !ROK_OFFICE_JOBS.includes(rokOfficeJob(agent)) ? { cloth: look.wear.kind } : {}) });
    } catch (failure) {
      console.warn('[rokbot] office:', failure);
      setPending(false); setError(rokOfficeText('没能添加，请检查连接后重试。', 'Could not add it. Check the connection and try again.'));
    }
  };
  const onKeyDown = event => {
    if (event.key === 'Escape' && !event.nativeEvent.isComposing) { event.preventDefault(); event.stopPropagation(); close(); return; }
    if (event.key !== 'Tab') return;
    const items = [...dialog.current.querySelectorAll('button:not(:disabled),input,textarea')], edge = event.shiftKey ? items[0] : items.at(-1);
    if (globalThis.document.activeElement === edge) { event.preventDefault(); (event.shiftKey ? items.at(-1) : items[0]).focus(); }
  };
  const chips = (label, list, current, choose) => rokOfficeEl('div', { role: 'radiogroup', 'aria-label': label }, rokOfficeEl('h3', null, label),
    rokOfficeEl('div', { className: 'rok-of__chips' }, list.map(([id, zh, en]) => rokOfficeEl('button', { key: id || 'none', type: 'button', role: 'radio', 'aria-checked': id === current, 'aria-pressed': id === current, onClick: () => choose(id) }, rokOfficeText(zh, en)))));

  return rokOfficeEl('div', { className: 'rok-of__veil', onMouseDown: event => { if (event.target === event.currentTarget) close(); } },
    rokOfficeEl('div', { ref: dialog, className: 'rok-of__new', role: 'dialog', 'aria-modal': true, 'aria-labelledby': 'rok-of-new-title', onKeyDown },
      dressed ? null : rokOfficeEl('aside', { style: { background: `${look.color}2b` } }, rokOfficeEl(RokOfficeFace, { engine, look }),
        rokOfficeEl('b', null, agent.name || rokOfficeText('新学徒', 'New apprentice')), agent.title ? rokOfficeEl('span', null, agent.title) : null),
      rokOfficeEl('form', { onSubmit: event => void submit(event), noValidate: true },
        rokOfficeEl('header', null, rokOfficeEl('h2', { id: 'rok-of-new-title' }, rokOfficeText('招一个学徒', 'Take on an apprentice')),
          rokOfficeEl('button', { type: 'button', className: 'rok-of__round', disabled: pending, 'aria-label': rokOfficeText('取消', 'Cancel'), onClick: close }, rokOfficeIcon(ROK_OFFICE_ICONS.close))),
        rokOfficeEl('div', { className: 'rok-of__fields' },
          rokOfficeEl('label', null, rokOfficeText('名字', 'Name'),
            rokOfficeEl('input', { ref: name, value: draft.name, maxLength: ROK_OFFICE_NAME_MAX, required: true, autoComplete: 'off', placeholder: rokOfficeText('例如：小林', 'For example, Robin'), onChange: event => change({ name: event.target.value }) })),
          rokOfficeEl('label', null, rokOfficeText('岗位', 'Position'),
            rokOfficeEl('input', { value: draft.title, maxLength: ROK_OFFICE_TITLE_MAX, autoComplete: 'off', placeholder: rokOfficeText('例如：外贸跟单', 'For example, order coordinator'), onChange: event => change({ title: event.target.value }) })),
          rokOfficeEl('label', null, rokOfficeText('职责', 'Duties'),
            rokOfficeEl('textarea', { value: draft.duties, maxLength: ROK_OFFICE_DUTIES_MAX, rows: 3, onChange: event => change({ duties: event.target.value }) }),
            rokOfficeEl('small', null, rokOfficeText('可以先不填，添加后它会和你一起定。', 'You can leave this empty. It will work them out with you.'))),
          rokOfficeEl('div', null, rokOfficeEl('h3', null, dressed ? rokOfficeText('聊天列表里的头像', 'Avatar in the chat list') : rokOfficeText('形象', 'Looks')),
            rokOfficeEl('div', { className: 'rok-of__shapes', role: 'radiogroup', 'aria-label': rokOfficeText('头的形状', 'Head') }, ROK_OFFICE_SHAPES.map(([id, zh, en]) =>
              rokOfficeEl('button', { key: id, type: 'button', role: 'radio', 'aria-checked': id === draft.avatarShape, 'aria-label': rokOfficeText(zh, en), title: rokOfficeText(zh, en), onClick: () => change({ avatarShape: id }) },
                rokOfficeEl(RokOfficeFace, { engine, look: { ...look, shape: ROK_OFFICE_HEADS[id] ?? 'round', wear: { ...look.wear, hat: '' } } })))),
            rokOfficeEl('div', { className: 'rok-of__tints', role: 'radiogroup', 'aria-label': rokOfficeText('颜色', 'Color') }, ROK_OFFICE_TINTS.map(([id, zh, en]) =>
              rokOfficeEl('button', { key: id, type: 'button', role: 'radio', 'aria-checked': id === draft.avatarColor, 'aria-label': rokOfficeText(zh, en), title: rokOfficeText(zh, en), style: { background: ROK_OFFICE_COLORS[id] }, onClick: () => change({ avatarColor: id }) })))),
          closet ? rokOfficeEl('small', null, rokOfficeText('添加以后，接着给它选在办公室里的样子。', 'Next you choose how it looks in the office.')) : null,
          dressed ? null : chips(rokOfficeText('帽子', 'Hat'), ROK_OFFICE_HATS, look.wear.hat, hat => change({ hat })),
          dressed ? null : chips(rokOfficeText('衣服', 'Clothes'), ROK_OFFICE_CLOTHES, look.wear.kind, cloth => change({ cloth }))),
        rokOfficeEl('footer', null,
          error ? rokOfficeEl('span', { className: 'rok-of__note', role: 'alert', 'data-error': '' }, error) : null,
          rokOfficeEl('button', { type: 'button', disabled: pending, onClick: close }, rokOfficeText('取消', 'Cancel')),
          rokOfficeEl('button', { type: 'submit', disabled: pending }, pending ? rokOfficeText('正在添加…', 'Adding…') : rokOfficeText('添加', 'Add'))))));
}
