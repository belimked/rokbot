import test from 'node:test';
import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { readFile, readdir } from 'node:fs/promises';
import { gunzipSync } from 'node:zlib';
import { applyByteRecipe } from '../../mac/patchers/desktop/release-recipes.mjs';
import vm from 'node:vm';
import { buildRecipe } from '../tools/desktop-recipes/build.mjs';
import { SPEC } from '../tools/desktop-recipes/spec.mjs';

const desktop = new URL('../patchers/desktop/', import.meta.url);
const extensions = new URL('../tools/desktop-recipes/extensions/', import.meta.url);
const sha = bytes => createHash('sha256').update(bytes).digest('hex');
const manifest = JSON.parse(await readFile(new URL('recipes/manifest.json', desktop), 'utf8'));
const committed = await Promise.all(manifest.files.map(async entry => {
  const bytes = await readFile(new URL(`recipes/${entry.recipe}`, desktop));
  return { entry, bytes, recipe: JSON.parse(gunzipSync(bytes)) };
}));
const addedBytes = recipe => Buffer.concat(recipe.ops.filter(op => op[0] === 'add').map(op => Buffer.from(op[1], 'base64')));

test('the committed Windows recipes are the spec entries in path order', async () => {
  const sorted = [...SPEC].sort((a, b) => a.path < b.path ? -1 : a.path > b.path ? 1 : 0);
  assert.equal(manifest.schema, 'grokbot-desktop-recipes/v1');
  assert.deepEqual(manifest.files.map(entry => [entry.path, entry.source]), sorted.map(entry => [entry.path, entry.source]));
  for (const [index, { entry, bytes, recipe }] of committed.entries()) {
    assert.equal(entry.recipe, `${String(index).padStart(3, '0')}.gbp.gz`);
    assert.equal(entry.newFile, entry.source !== entry.path, entry.path);
    assert.equal(sha(bytes), entry.sha256, entry.recipe);
    assert.equal(recipe.schema, 'grokbot-bytepatch/v1');
    assert.equal(recipe.targetBytes, entry.targetBytes, entry.recipe);
    assert.equal(addedBytes(recipe).length, entry.addedBytes, entry.recipe);
    if (entry.source === null) assert.equal(recipe.sourceSha256, sha(Buffer.alloc(0)));
  }
  const names = (await readdir(new URL('recipes/', desktop))).sort();
  assert.deepEqual(names, [...manifest.files.map(entry => entry.recipe), 'manifest.json'].sort());

  const byPath = new Map(committed.map(item => [item.entry.path, addedBytes(item.recipe).toString('utf8')]));
  const eager = [...byPath.entries()].find(([p]) => p.includes('index.eager-app-'))?.[1] ?? '';
  const general = [...byPath.entries()].find(([p]) => p.includes('chunk-general-pane-'))?.[1] ?? '';
  const updateView = [...byPath.entries()].find(([p]) => p.includes('chunk-view-BwAtZhGc'))?.[1] ?? '';
  assert.match(eager, /RokNeedsModelBanner/);
  assert.match(eager, /RokModelConfigHost/);
  assert.match(general, /RokModelSettings/);
  assert.match(general, /RokModelConfigModal/);
  assert.match(updateView, /GrokLocalVersion/);
  assert.doesNotMatch(updateView, /'1\.3\.0'/);
  assert.match(updateView, /currentVersion/);
});

test('every extension source is carried verbatim by a recipe', async () => {
  const names = await readdir(extensions);
  assert.ok(names.length > 0);
  for (const name of names) {
    const source = await readFile(new URL(name, extensions));
    const carriers = committed.filter(({ recipe }) => addedBytes(recipe).includes(source));
    assert.equal(carriers.length, 1, `${name} is not in exactly one recipe; rerun windows/tools/desktop-recipes/build.mjs`);
  }
});

test('a replacement copies the original bytes it shares at either end', () => {
  const source = Buffer.from('let a=1;function f(){return old(x)}export{f};');
  const { recipe, target, added } = buildRecipe({ path: 'fixture.js', edits: [
    { replace: 'return old(x)', text: 'return new(x)' }, { prepend: 'P;' }, { append: ';Z' },
    { insertAfter: 'let a=1;', text: '/*i*/' }] }, source);
  assert.equal(target.toString(), 'P;let a=1;/*i*/function f(){return new(x)}export{f};;Z');
  assert.equal(added, 'P;'.length + '/*i*/'.length + 'new'.length + ';Z'.length);
  assert.deepEqual(applyByteRecipe(source, recipe), target);
  assert.equal(recipe.sourceSha256, sha(source));
  assert.equal(recipe.targetSha256, sha(target));
});

test('a missing or repeated anchor and overlapping edits are refused', () => {
  const source = Buffer.from('abcd abcd efgh');
  assert.throws(() => buildRecipe({ path: 'x', edits: [{ replace: 'abcd', text: '' }] }, source), /not unique/);
  assert.throws(() => buildRecipe({ path: 'x', edits: [{ insertBefore: 'zzz', text: '' }] }, source), /not found/);
  assert.throws(() => buildRecipe({ path: 'x', edits: [{ replace: 'efg', text: '1' }, { replace: 'fgh', text: '2' }] }, source),
    /overlapping/);
});

test('the About page shows the running version, not a hard-coded 1.3.0', async () => {
  const source = await readFile(new URL('update-view.js', extensions), 'utf8');
  assert.doesNotMatch(source, /['"`]1\.3\.\d+['"`]/);
  // Evaluate the extension against stand-ins for the chunk's JSX runtime and update hook.
  const render = node => {
    if (node == null || typeof node !== 'object') return node == null ? '' : String(node);
    if (typeof node.type === 'function') return render(node.type(node.props));
    const kids = node.props?.children;
    return (Array.isArray(kids) ? kids : [kids]).map(render).join('');
  };
  const run = hookStatus => {
    const jsx = (type, props) => ({ type, props });
    const ctx = vm.createContext({
      URL, grokText: (zh, en) => en,
      x: { jsx, jsxs: jsx }, h: 'section', oe: 'row', te: 'button', t: 'text', re: { sm: {} },
      c: () => ({ inline: ({ value, loading }) => (hookStatus === undefined ? loading : value(hookStatus)) }),
    });
    vm.runInContext(`${source.replace(/import\.meta\.url/g, '"file:///app/dist/renderer/assets/chunk.js"')}\nglobalThis.GrokLocalVersion = GrokLocalVersion;`, ctx);
    return props => render(ctx.GrokLocalVersion(props));
  };
  assert.match(run({ currentVersion: '1.3.2' })({}), /RokBot1\.3\.2Local/);
  assert.match(run({ currentVersion: '9.9.9' })({ status: { currentVersion: '1.3.2', state: { type: 'idle' } } }), /RokBot1\.3\.2Local/);
  assert.match(run(undefined)({}), /RokBotLocal/);
});
