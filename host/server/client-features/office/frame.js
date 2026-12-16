// --- The office scene in its sandboxed frame -----------------------------------------------------
// Follows scene.js in one module (client-features.mjs). The client (extensions/office.js) keeps
// every control, name and click on its own page above this frame; here is only the drawing.
//   client -> frame  { rokbotScene: 1, type: 'places', seq, bots, groups, style }
//                    { rokbotScene: 1, type: 'draw', options }
//   frame -> client  ready { rooms, styles, gathers }, places { seq, places, hidden, tags, hide }, frame { positions }, error { message }
const say = message => window.parent.postMessage({ rokbotScene: 1, ...message }, '*');
const fail = error => say({ type: 'error', message: String(error?.message ?? error).slice(0, 300) });
let running = null, shown = '', at = 0;
// Positions go out when they change, and once a second so the client knows the scene is alive.
const onFrame = positions => {
  const text = JSON.stringify(positions), now = performance.now();
  if (text === shown && now - at < 1000) return;
  shown = text; at = now;
  say({ type: 'frame', positions });
};
addEventListener('error', event => fail(event.error ?? event.message));
addEventListener('unhandledrejection', event => fail(event.reason));
addEventListener('message', event => {
  if (event.source !== window.parent || event.data?.rokbotScene !== 1) return;
  const { type, seq, bots, groups, style, options } = event.data;
  try {
    if (type === 'places') {
      const { places, hidden, tags = {}, hide = [] } = officePlaces(bots, { groups, style });
      say({ type: 'places', seq, places: [...places].map(([id, place]) => [id, place.room, place.spot]), hidden, tags, hide });
    }
    if (type === 'draw') {
      if (running) running.set({ ...options, onFrame }); else running = PixelOffice.mount(document.getElementById('scene'), { ...options, onFrame });
    }
  } catch (error) { fail(error); }
});
say({ type: 'ready', rooms: OFFICE_SCENE.rooms, styles: OFFICE_SCENE.styles, gathers: OFFICE_SCENE.gathers === true });
