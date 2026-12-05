// HTML attachment preview (mac/clients/desktop/html-preview.mjs, shared by macOS, Windows and Linux).
// The original renderer frames an .html attachment at sand-html-preview://attachment/<source>; the
// replaced main process must serve it, or the preview is a white frame with no error.
import assert from 'node:assert/strict';
import { mkdtemp, open, readFile, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import path from 'node:path';
import test from 'node:test';
import { HTML_PREVIEW_CSP, createHtmlPreview, htmlContentType, htmlPreviewSource } from '../clients/desktop/html-preview.mjs';
import { PREVIEW_KEY_SCRIPT, withPreviewKeys } from '../clients/shared/html-preview-page.mjs';

const REMOTE = '/data/runtime/host-data/agents/953154b6-55ad-4e75-8b12-1d08ecfa2dc2/attachments/dc32.html';
// Same URL the original renderer builds: `${scheme}://attachment/${encodeURIComponent(source)}`.
const frameUrl = source => `sand-html-preview://attachment/${encodeURIComponent(source)}`;

function hostWith(files, calls = []) {
  return async (method, args) => {
    calls.push([method, args]);
    assert.equal(method, 'readAttachmentChunk');
    const bytes = files[args.path];
    if (!bytes) return null;
    const part = bytes.subarray(args.offset, args.offset + args.length);
    return { totalSize: bytes.length, bytesBase64: part.toString('base64'), mime: null };
  };
}

test('preview URLs from the original renderer decode to the attachment source', () => {
  assert.equal(htmlPreviewSource(frameUrl(REMOTE)), REMOTE);
  assert.equal(htmlPreviewSource(frameUrl(`file://${REMOTE}`)), `file://${REMOTE}`);
  assert.equal(htmlPreviewSource(frameUrl('C:\\Users\\a\\attachment-staging\\x.html')), 'C:\\Users\\a\\attachment-staging\\x.html');
  assert.equal(htmlPreviewSource('sand-html-preview://other/x.html'), null);
  assert.equal(htmlPreviewSource('sand-canvas://attachment/x.html'), null);
  assert.equal(htmlPreviewSource('sand-html-preview://attachment/'), null);
  assert.equal(htmlPreviewSource('sand-html-preview://attachment/%E0%A4%A'), null);
  assert.equal(htmlPreviewSource('not a url'), null);
});

test('a Host attachment (path or file URL) is served as sandboxed HTML', async () => {
  const page = Buffer.from('<!doctype html><meta charset="utf-8"><p>会议纪要</p>');
  const calls = [];
  const serve = createHtmlPreview({ getCommand: () => hostWith({ [REMOTE]: page }, calls) });
  for (const source of [REMOTE, `file://${REMOTE}`]) {
    const response = await serve({ url: frameUrl(source) });
    assert.equal(response.status, 200);
    assert.equal(response.headers.get('content-security-policy'), HTML_PREVIEW_CSP);
    assert.match(HTML_PREVIEW_CSP, /sandbox allow-scripts$/);
    assert.match(HTML_PREVIEW_CSP, /connect-src 'none'/);
    // The key script goes in ahead of the page's <meta>, so the declared charset moves to the header.
    assert.equal(response.headers.get('content-type'), 'text/html; charset=utf-8', 'the page declares its own charset');
    const served = Buffer.from(await response.arrayBuffer());
    assert.equal(response.headers.get('content-length'), String(served.length));
    assert.deepEqual(served, withPreviewKeys(page));
    assert.equal(served.length, page.length + Buffer.byteLength(PREVIEW_KEY_SCRIPT));
  }
  assert.ok(calls.every(([, args]) => args.path === REMOTE), 'file URLs use POSIX Host paths');
});

test('large pages are read in chunks; size limits and missing files give a visible notice', async () => {
  const big = Buffer.alloc(9 * 1024 * 1024, 0x61);
  const calls = [];
  const serve = createHtmlPreview({ getCommand: () => hostWith({ [REMOTE]: big, '/x/huge.html': Buffer.alloc(26 * 1024 * 1024) }, calls) });
  const ok = await serve(frameUrl(REMOTE));
  assert.equal(ok.status, 200);
  assert.equal((await ok.arrayBuffer()).byteLength, big.length + Buffer.byteLength(PREVIEW_KEY_SCRIPT));
  assert.deepEqual(calls.map(([, a]) => a.length), [0, 4 * 1024 * 1024, 4 * 1024 * 1024, 1024 * 1024]);
  const huge = await serve(frameUrl('/x/huge.html'));
  assert.equal(huge.status, 413);
  assert.match(await huge.text(), /25 MB/);
  const missing = await serve(frameUrl('/x/gone.html'));
  assert.equal(missing.status, 404);
  assert.match(await missing.text(), /不存在/);
  assert.equal(missing.headers.get('content-security-policy'), HTML_PREVIEW_CSP);
});

test('only .html/.htm attachments are served, and an offline or failing Host is reported', async () => {
  const serve = createHtmlPreview({ getCommand: () => hostWith({ '/x/a.txt': Buffer.from('x') }) });
  assert.equal((await serve(frameUrl('/x/a.txt'))).status, 404);
  assert.equal((await serve(frameUrl('https://evil.example/a.html'))).status, 404);
  const offline = createHtmlPreview({ getCommand: () => undefined });
  assert.equal((await offline(frameUrl(REMOTE))).status, 503);
  const failing = createHtmlPreview({ getCommand: () => async () => { throw new Error('boom'); } });
  const failed = await failing(frameUrl(REMOTE));
  assert.equal(failed.status, 502);
  assert.match(await failed.text(), /读取附件失败/);
  const changed = createHtmlPreview({ getCommand: () => async (m, a) => a.length === 0 ? { totalSize: 10 } : { totalSize: 11, bytesBase64: 'eA==' } });
  assert.equal((await changed(frameUrl(REMOTE))).status, 502);
});

test('a draft attachment is read from the local staging folder', async () => {
  const dir = await mkdtemp(path.join(tmpdir(), 'rokbot-html-preview-'));
  try {
    const staged = path.join(dir, '0f1e2d3c-4b5a-6978-8a9b-0c1d2e3f4a5b.html');
    await writeFile(staged, '<p>hello</p>');
    const withStaged = async (source, read) => {
      if (source !== staged) return null;
      const file = await open(source, 'r');
      try { return await read(file, (await file.stat()).size); } finally { await file.close(); }
    };
    const serve = createHtmlPreview({ getCommand: () => { throw new Error('no Host read for a draft'); }, getWithStaged: () => withStaged });
    const response = await serve(frameUrl(staged));
    assert.equal(response.status, 200);
    assert.equal(response.headers.get('content-type'), 'text/html; charset=utf-8', 'no declared charset: UTF-8');
    assert.equal(await response.text(), `${PREVIEW_KEY_SCRIPT}<p>hello</p>`);
  } finally { await rm(dir, { recursive: true, force: true }); }
});

test('the header carries the charset the page declares, UTF-8 when it declares none', () => {
  assert.equal(htmlContentType(Buffer.from('<p>x</p>')), 'text/html; charset=utf-8');
  assert.equal(htmlContentType(Buffer.from('<meta http-equiv="Content-Type" content="text/html; charset=gbk">')), 'text/html; charset=gbk');
  assert.equal(htmlContentType(Buffer.from([0xef, 0xbb, 0xbf, 0x3c])), 'text/html', 'a byte order mark decides by itself');
  assert.equal(htmlContentType(Buffer.from([0xff, 0xfe, 0x3c, 0x00])), 'text/html');
});

test('main process registers sand-html-preview and lets it past the Host-only request filter', async () => {
  const main = await readFile(new URL('../clients/desktop/main.mjs', import.meta.url), 'utf8');
  assert.match(main, /\{ scheme: HTML_PREVIEW_SCHEME, privileges: \{ standard: true, secure: true \} \}\]\);\napp\.whenReady\(\)/);
  assert.match(main, /protocol\.handle\(HTML_PREVIEW_SCHEME, htmlPreview\);/);
  assert.match(main, /`\$\{HTML_PREVIEW_SCHEME\}:`\]\.includes\(url\.protocol\)/);
  assert.match(main, /stagedAttachments = uploads\.withStaged;/);
  assert.match(main, /createHtmlPreview\(\{ getCommand: \(\) => gateway\?\.command,/);
});
