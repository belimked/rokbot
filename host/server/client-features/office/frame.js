// --- The office scene in its sandboxed frame -----------------------------------------------------
// Follows scene.js, and world.js where the Host has the rendered office, in one module
// (client-features.mjs). The client (extensions/office.js) keeps every control, name and click on
// its own page above this frame; here is only the drawing.
//   client -> frame  { rokbotScene: 1, type: 'places', seq, bots, groups, style }
//                    { rokbotScene: 1, type: 'draw', options }
//                    { rokbotScene: 1, type: 'worn', worn: { id: { version, walk, sit, face } | null } }
//   frame -> client  ready { rooms, styles, gathers, only, dressed }, places { seq, places, hidden, tags, hide }, frame { positions },
//                   face { id, width, height, data }, error { message }
const say = message => window.parent.postMessage({ rokbotScene: 1, ...message }, '*');
const fail = error => say({ type: 'error', message: String(error?.message ?? error).slice(0, 300) });
// The rendered office and its artwork (office-pack.json of the Host); null leaves the drawn styles.
const world = (() => {
  const text = document.getElementById('office-pack')?.textContent;
  return text ? JSON.parse(text) : null;
})();
const rendered = style => world !== null && style === world.pack.id;
const worn = new Map(), faces = new Map(); // what was chosen for a Bot; the portrait last sent for it
/** Portraits for the client's dialog, once per look. */
function sendFaces() {
  for (const { id, look } of people) {
    const own = worn.get(id), key = own ? own.version : look, source = own?.face ?? world.pack.looks[look]?.face;
    if (!source || faces.get(id) === key) continue;
    faces.set(id, key);
    OfficeWorld.read(source).then(({ width, height, data }) => { if (faces.get(id) === key) say({ type: 'face', id, width, height, data }); }, () => faces.delete(id));
  }
}
let running = null, engine = '', people = [], shown = '', at = 0;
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
    if (type === 'places' && rendered(style)) {
      const { nav, looks } = world.pack, goals = OfficeWorld.plan(nav, bots, { fixed: world.assistants }), given = OfficeWorld.looks(bots, Object.keys(looks), world.assistants);
      people = bots.map(bot => ({ id: bot.id, name: String(bot.name ?? '').slice(0, 14), look: given.get(bot.id), goal: goals.get(bot.id) }));
      if (engine === 'world') running.set({ people });
      sendFaces();
      say({ type: 'places', seq, places: [...OfficeWorld.places(nav, goals)].map(([id, place]) => [id, place.room, place.spot]), hidden: [], tags: {}, hide: [] });
    } else if (type === 'places') {
      const { places, hidden, tags = {}, hide = [] } = officePlaces(bots, { groups, style });
      say({ type: 'places', seq, places: [...places].map(([id, place]) => [id, place.room, place.spot]), hidden, tags, hide });
    }
    if (type === 'worn' && world) {
      for (const [id, item] of Object.entries(event.data.worn ?? {})) if (item?.walk && item.sit) worn.set(id, item); else worn.delete(id);
      if (engine === 'world') running.set({ worn });
      sendFaces();
    }
    if (type === 'draw') {
      const wanted = rendered(options.style) ? 'world' : 'drawn', canvas = document.getElementById('scene');
      if (running && engine !== wanted) { running.stop(); running = null; }
      engine = wanted;
      if (running) running.set({ ...options, onFrame });
      else if (wanted === 'world') running = OfficeWorld.mount(canvas, world.pack, { ...options, people, worn, bossName: world.boss, onFrame, onFail: fail });
      else running = PixelOffice.mount(canvas, { ...options, onFrame });
    }
  } catch (error) { fail(error); }
});
// The first style is what everyone sees who has not picked one.
const styles = world ? [[world.pack.id, ...world.pack.title], ...OFFICE_SCENE.styles] : OFFICE_SCENE.styles;
// `only`: the rooms of a style that does not have all of them. Older clients list every room and find the others empty.
say({ type: 'ready', rooms: OFFICE_SCENE.rooms, styles, gathers: OFFICE_SCENE.gathers === true, ...(world ? { only: { [world.pack.id]: [OfficeWorld.ROOM] }, dressed: [world.pack.id] } : {}) });
