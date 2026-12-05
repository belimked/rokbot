// Web client .html attachment preview route (host/server/html-preview.mjs).
import assert from 'node:assert/strict';
import { mkdir, mkdtemp, rm, symlink, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import path from 'node:path';
import test from 'node:test';
import { routeWebHtmlPreview, WEB_HTML_PREVIEW_CSP, WEB_HTML_PREVIEW_PREFIX } from '../server/html-preview.mjs';
import { PREVIEW_KEY_SCRIPT } from '../clients/shared/html-preview-page.mjs';
import { HttpError } from '../server/security.mjs';

const AGENT = '953154b6-55ad-4e75-8b12-1d08ecfa2dc2';
const OTHER = '11111111-2222-3333-4444-555555555555';
const URL_ROOT = '/data/runtime/host-data';

function fakeResponse() {
  const out = { status: 0, headers: {}, body: Buffer.alloc(0) };
  return {
    out,
    writeHead(status, headers) { out.status = status; out.headers = headers; },
    end(body) { if (body) out.body = Buffer.from(body); },
  };
}

async function fixture(t) {
  const root = await mkdtemp(path.join(tmpdir(), 'rokbot-web-preview-'));
  t.after(() => rm(root, { recursive: true, force: true }));
  const folder = path.join(root, 'agents', AGENT, 'attachments');
  await mkdir(folder, { recursive: true });
  await mkdir(path.join(root, 'agents', OTHER, 'attachments'), { recursive: true });
  await writeFile(path.join(folder, 'dc32.html'), '<!doctype html><meta charset="utf-8"><p>会议纪要</p>');
  await writeFile(path.join(folder, 'notes.txt'), 'x');
  await writeFile(path.join(root, 'model.env'), 'MODEL_API_KEY=x');
  await symlink(path.join(root, 'model.env'), path.join(folder, 'link.html'));
  await writeFile(path.join(root, 'agents', OTHER, 'attachments', 'a.html'), '<p>other</p>');
  const call = async (source, { headers = {}, signedIn = true, method = 'GET', known = [AGENT, OTHER] } = {}) => {
    const response = fakeResponse();
    const request = { method, headers: { 'sec-fetch-site': 'same-origin', 'sec-fetch-dest': 'iframe', ...headers } };
    const handled = await routeWebHtmlPreview(request, response, `${WEB_HTML_PREVIEW_PREFIX}${encodeURIComponent(source)}`, {
      root, urlRoot: URL_ROOT,
      signedIn: () => (signedIn ? { id: 'd1', userId: 'member' } : null),
      verifyAgent: async (id, device) => {
        assert.equal(device.userId, 'member');
        if (!known.includes(id)) throw new HttpError(404, 'Bot 不存在');
      },
    });
    assert.equal(handled, true);
    return response.out;
  };
  return { root, call };
}

test('a signed-in browser frame gets the attachment with the sandbox CSP and the key script', async t => {
  const { call } = await fixture(t);
  for (const source of [`${URL_ROOT}/agents/${AGENT}/attachments/dc32.html`, `file://${URL_ROOT}/agents/${AGENT}/attachments/dc32.html`]) {
    const out = await call(source);
    assert.equal(out.status, 200);
    assert.equal(out.headers['content-security-policy'], WEB_HTML_PREVIEW_CSP);
    assert.match(WEB_HTML_PREVIEW_CSP, /sandbox allow-scripts/);
    assert.match(WEB_HTML_PREVIEW_CSP, /frame-ancestors 'self'/);
    assert.equal(out.headers['content-type'], 'text/html; charset=utf-8');
    assert.equal(out.headers['cache-control'], 'private, no-store');
    assert.ok(out.body.toString().includes(PREVIEW_KEY_SCRIPT));
    assert.ok(out.body.toString().includes('会议纪要'));
  }
});

test('no sign-in, a cross-site request or a top-level navigation is refused', async t => {
  const { call } = await fixture(t);
  const source = `${URL_ROOT}/agents/${AGENT}/attachments/dc32.html`;
  assert.equal((await call(source, { signedIn: false })).status, 401);
  assert.equal((await call(source, { headers: { 'sec-fetch-site': 'cross-site' } })).status, 403);
  assert.equal((await call(source, { headers: { 'sec-fetch-dest': 'document' } })).status, 403);
  const refused = await call(source, { signedIn: false });
  assert.ok(!refused.body.toString().includes('会议纪要'));
});

test('only .html attachments of a listed Bot inside its attachments folder are served', async t => {
  const { call } = await fixture(t);
  const att = name => `${URL_ROOT}/agents/${AGENT}/attachments/${name}`;
  assert.equal((await call(att('notes.txt'))).status, 415);
  assert.equal((await call(att('link.html'))).status, 403, 'a symlink out of the folder');
  assert.equal((await call(`${URL_ROOT}/model.env.html`)).status, 403);
  assert.equal((await call(`${URL_ROOT}/agents/${AGENT}/../../model.env`)).status, 415);
  assert.equal((await call(`${URL_ROOT}/agents/${AGENT}/attachments/../../${OTHER}/attachments/a.html`)).status, 200,
    'normalised paths still land in a listed Bot');
  assert.equal((await call(`${URL_ROOT}/agents/${OTHER}/attachments/a.html`, { known: [AGENT] })).status, 404,
    'a Bot this signed-in device cannot access');
  assert.equal((await call(att('gone.html'))).status, 404);
  assert.equal((await call('https://evil.example/a.html')).status, 400);
  assert.equal((await call('/rokbot-android-staging/x.html')).status, 404);
});

test('other paths are left to the next route; HEAD has no body', async t => {
  const { call } = await fixture(t);
  const response = fakeResponse();
  assert.equal(await routeWebHtmlPreview({ method: 'GET', headers: {} }, response, '/web/', {
    root: '/nonexistent', signedIn: () => null, verifyAgent: async () => {} }), false);
  const head = await call(`${URL_ROOT}/agents/${AGENT}/attachments/dc32.html`, { method: 'HEAD' });
  assert.equal(head.status, 200);
  assert.equal(head.body.length, 0);
});
