// HTML attachment preview for the web client (the web listener only).
//
// The original renderer frames an .html/.htm attachment in <iframe sandbox="allow-scripts">.
// The desktop clients answer the frame at sand-html-preview://attachment/<source>; a browser
// cannot load that scheme, so the web bundle points the frame here instead
// (web/patchers/renderer-patches.mjs):
//
//   GET /web/html-preview/attachment/<encodeURIComponent(source)>
//
// where <source> is the attachment's Host path or file: URL, exactly as the renderer has it.
//
// - Credential: the signed-in browser's cookie (HttpOnly, SameSite=Strict). A frame is a plain
//   navigation and cannot send the x-rokbot-web header, so a browser that reports the request
//   (Sec-Fetch-*) must also say it is a same-origin frame.
// - Scope: only <attachment root>/agents/<Bot ID>/attachments/<name>.html|.htm of a Bot the Host
//   lists. The resolved file must stay in that folder (no symlinks out, O_NOFOLLOW on open), be a
//   regular file and at most 25 MB.
// - Page: the same headers as the desktop clients (../clients/shared/html-preview-page.mjs): a CSP
//   with `sandbox allow-scripts` (opaque origin even if opened outside the frame), inline scripts
//   and styles only, no network; nosniff and no-referrer. frame-ancestors keeps it in the web
//   client. The key script that returns app shortcuts to the interface is inserted ahead of the page.
import { constants } from 'node:fs';
import { open, realpath } from 'node:fs/promises';
import { join, posix, relative, resolve, sep } from 'node:path';
import { fileURLToPath } from 'node:url';
import {
  HTML_PREVIEW_CSP, HTML_PREVIEW_HEADERS, HTML_PREVIEW_MAX_BYTES, HTML_PREVIEW_NAME,
  htmlContentType, previewNoticeHtml, withPreviewKeys,
} from '../clients/shared/html-preview-page.mjs';
import { validateAgentId } from './library.mjs';
import { check, HttpError } from './security.mjs';

export const WEB_HTML_PREVIEW_PREFIX = '/web/html-preview/attachment/';
const ROUTE = /^\/web\/html-preview\/attachment\/([^/]{1,4096})$/;
const ATTACHMENT = /^agents\/([a-f0-9-]{1,128})\/attachments\/([A-Za-z0-9._-]{1,255})$/i;
export const WEB_HTML_PREVIEW_CSP = `${HTML_PREVIEW_CSP}; frame-ancestors 'self'`;

/** The attachment source a preview path names, or null. */
export function webHtmlPreviewSource(path) {
  const match = ROUTE.exec(path);
  if (!match) return null;
  try {
    const source = decodeURIComponent(match[1]);
    return source && !source.includes('\0') ? source : null;
  } catch { return null; }
}

/** The POSIX path of a Host attachment source (a path or a file: URL), or null. */
function sourcePath(source) {
  if (/^file:/i.test(source)) {
    let url;
    try { url = new URL(source); } catch { return null; }
    if ((url.hostname && url.hostname !== 'localhost') || url.search || url.hash) return null;
    try { return fileURLToPath(new URL(`file://${url.pathname}`)); } catch { return null; }
  }
  return source.startsWith('/') ? source : null;
}

/**
 * Where a preview source lives under the attachment root, or an HttpError. `urlRoot` is the
 * root as the Bot's attachment paths name it; `root` is the same folder as this process sees it.
 */
export function htmlPreviewTarget(source, urlRoot) {
  const pathname = typeof source === 'string' ? sourcePath(source) : null;
  check(pathname, 400, '附件地址无效');
  check(HTML_PREVIEW_NAME.test(pathname), 415, '只能预览 .html 或 .htm 附件');
  const suffix = relative(resolve(urlRoot), posix.normalize(pathname)).split(sep).join('/');
  const match = ATTACHMENT.exec(suffix);
  check(match, 403, '附件不在允许的目录内');
  return { agentId: validateAgentId(match[1]), name: match[2], suffix };
}

/** Reads an attachment page; the folder and file are checked again after symlinks resolve. */
export async function readHtmlPreview(source, { root, urlRoot = root }) {
  const target = htmlPreviewTarget(source, urlRoot);
  const base = await realpath(root);
  const folder = join(base, 'agents', target.agentId, 'attachments');
  let filename;
  try { filename = await realpath(join(base, ...target.suffix.split('/'))); }
  catch { throw new HttpError(404, '附件不存在'); }
  check(filename === join(folder, target.name), 403, '附件不在允许的目录内');
  let file;
  try { file = await open(filename, constants.O_RDONLY | constants.O_NOFOLLOW); }
  catch { throw new HttpError(404, '附件不存在'); }
  try {
    const stat = await file.stat();
    check(stat.isFile(), 404, '附件不存在');
    check(stat.size <= HTML_PREVIEW_MAX_BYTES, 413, '附件超过 25 MB');
    // Read at most one byte past the limit, so a file that grows meanwhile is still refused.
    const bytes = Buffer.alloc(Math.min(stat.size, HTML_PREVIEW_MAX_BYTES) + 1);
    let length = 0;
    for (;;) {
      const { bytesRead } = await file.read(bytes, length, bytes.length - length, length);
      if (bytesRead === 0) break;
      length += bytesRead;
      check(length <= HTML_PREVIEW_MAX_BYTES, 413, '附件超过 25 MB');
      if (length === bytes.length) break;
    }
    return { agentId: target.agentId, bytes: bytes.subarray(0, length) };
  } finally {
    await file.close();
  }
}

const NOTICES = {
  400: ['预览地址无效。', 'Invalid preview address.'],
  401: ['请先登录网页版，再打开预览。', 'Sign in to the web client to open the preview.'],
  403: ['无法预览这个文件。', 'This file cannot be previewed.'],
  404: ['附件不存在或已被删除。', 'The attachment no longer exists.'],
  413: ['附件超过 25 MB，无法预览，请下载后用浏览器打开。', 'The attachment is larger than 25 MB. Download it and open it in a browser.'],
  415: ['无法预览这个文件。', 'This file cannot be previewed.'],
  503: ['Host 暂不可用，请稍后重试。', 'The Host is not available. Try again later.'],
};
const DRAFT = ['草稿附件发送后才能在网页版预览。', 'A draft attachment can be previewed after it is sent.'];
const STAGING_PREFIX = '/rokbot-android-staging/';

function send(response, method, status, contentType, body) {
  response.writeHead(status, {
    ...HTML_PREVIEW_HEADERS,
    'content-security-policy': WEB_HTML_PREVIEW_CSP,
    'content-type': contentType,
    'content-length': String(body.length),
    'cache-control': 'private, no-store',
    'cross-origin-resource-policy': 'same-origin',
    'x-frame-options': 'SAMEORIGIN',
    vary: 'Cookie',
  });
  response.end(method === 'HEAD' ? undefined : body);
}

/** True when a browser that reports the request context says it is anything but a same-origin frame. */
function foreignRequest(request) {
  const site = request.headers['sec-fetch-site'], dest = request.headers['sec-fetch-dest'];
  return (site !== undefined && site !== 'same-origin') || (dest !== undefined && dest !== 'iframe');
}

/**
 * Answers GET/HEAD /web/html-preview/attachment/<source>; false for any other request.
 * `signedIn(request)` returns the browser's device; `verifyAgent(id, device)` enforces Bot access
 * for that user. Failures are a short notice page in the frame instead of a blank one.
 */
export async function routeWebHtmlPreview(request, response, path, { root, urlRoot = root, signedIn, verifyAgent }) {
  if (!path.startsWith('/web/html-preview/')) return false;
  const method = request.method;
  check(method === 'GET' || method === 'HEAD', 405, '不支持的请求方法');
  const zh = /^zh\b/i.test(String(request.headers['accept-language'] ?? ''));
  const notice = (status, [cn, en]) => send(response, method, status, 'text/html; charset=utf-8',
    Buffer.from(previewNoticeHtml(zh ? cn : en)));
  try {
    check(!foreignRequest(request), 403, '只能在网页版内预览');
    const device = signedIn(request);
    check(device, 401, '请先登录网页版');
    const source = webHtmlPreviewSource(path);
    check(source, 400, '预览地址无效');
    if (sourcePath(source)?.startsWith(STAGING_PREFIX)) {
      notice(404, DRAFT);
      return true;
    }
    const target = htmlPreviewTarget(source, urlRoot);
    await verifyAgent(target.agentId, device);
    const { bytes } = await readHtmlPreview(source, { root, urlRoot });
    if (bytes.length === 0) notice(404, ['附件是空文件。', 'The attachment is empty.']);
    else send(response, method, 200, htmlContentType(bytes), withPreviewKeys(bytes));
  } catch (error) {
    const known = error instanceof HttpError && NOTICES[error.status];
    if (!known) console.error('[html-preview]', error?.message ?? error);
    notice(known ? error.status : 502, known || ['读取附件失败，请重试或下载后打开。', 'Could not read the attachment. Try again or download it.']);
  }
  return true;
}
