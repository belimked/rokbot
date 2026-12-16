// Quick toggle in the list header, left of Search: the official round header button (Wf) with
// its selected state, the official tooltip (Ym) and the header button style (B5.newButton).
// It reads and writes the same store as Settings > General > Chat list.
// Draws a bell glyph on the 16 px grid of the official icons with their ~1.3 px stroke;
// the bell body fills in while the arrangement is on.
const ROK_LIST_TOGGLE_CLASS = 'rokbot-list-mode-toggle';
const ROK_LIST_ICON_CLASS = 'sand-kit-icon sand-3nfvp2 sand-6s0dn4 sand-l56j7k sand-2lah0s sand-1heor9g sand-w4jnvo sand-1qx5ct2';

function rokListToggleText(isOn, text) {
  const say = typeof text === 'function' ? text : (zh, en) => en;
  return {
    label: say('按最后消息时间排列', 'Sort by last message'),
    tooltip: isOn ? say('恢复默认排序', 'Back to the default order') : say('按最后消息时间排列', 'Sort by last message'),
  };
}

function RokBellGlyph({ isOn }) {
  const line = (width = 1.3, fill = 'none') => ({ fill, stroke: 'currentColor', strokeWidth: width, strokeLinecap: 'round', strokeLinejoin: 'round' });
  const parts = [
    // Bell body: outlined while off, filled while on.
    Q.jsx('path', { d: 'M8 2.2a3.8 3.8 0 0 0-3.8 3.8v2.5c0 .9-.4 1.8-1.1 2.4l-.4.4h10.6l-.4-.4c-.7-.6-1.1-1.5-1.1-2.4V6A3.8 3.8 0 0 0 8 2.2Z', ...line(1.3, isOn ? 'currentColor' : 'none') }, 'body'),
    // Bell clapper.
    Q.jsx('path', { d: 'M6.4 13.1a1.7 1.7 0 0 0 3.2 0', ...line(1.3) }, 'clapper'),
  ];
  return Q.jsx('span', {
    'aria-hidden': true, className: ROK_LIST_ICON_CLASS, 'data-size': 'lg', 'data-rokbot-icon': 'bell',
    children: Q.jsx('svg', { width: 16, height: 16, viewBox: '0 0 16 16', focusable: 'false', 'aria-hidden': true, children: parts }),
  });
}

function RokListModeButton() {
  const state = RokUseListArrangement();
  const store = rokListStore();
  const isOn = state.mode === 'activity';
  const { label, tooltip } = rokListToggleText(isOn, grokText);
  return Q.jsx(Ym, { content: tooltip, children: Q.jsx(Wf, {
    'aria-label': label, 'aria-pressed': isOn, isSelected: isOn, className: ROK_LIST_TOGGLE_CLASS,
    'data-rokbot-list-mode': state.mode, glyph: Q.jsx(RokBellGlyph, { isOn }), onClick: () => store.toggle(),
    style: B5.newButton,
  }) });
}
