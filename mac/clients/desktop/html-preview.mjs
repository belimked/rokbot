// HTML attachment preview in the desktop client (macOS, Windows and Linux share this file).
// The original renderer shows an .html/.htm attachment in
//   <iframe sandbox="allow-scripts" src="sand-html-preview://attachment/<encoded source>">
// and the original main process answers that scheme. This client replaces the original main
// process, so without this handler the frame request is cancelled and the preview stays blank.
//
// The page is read from the Host with the gateway's readAttachmentChunk (or from the local
// staging folder for a draft attachment) and served with a sandbox CSP: inline styles and
// scripts only, no network, opaque origin. Failures return a short page instead of a white frame.
// Headers, charset and the key script that hands app shortcuts back to the renderer come from
// ../shared/html-preview-page.mjs, which the Host's web client route uses as well.
import { remoteAttachmentPath } from './attachments.mjs';
import {
  HTML_PREVIEW_CSP, HTML_PREVIEW_HEADERS, HTML_PREVIEW_MAX_BYTES as MAX_BYTES, HTML_PREVIEW_NAME as HTML_NAME,
  htmlContentType, previewNoticeHtml, withPreviewKeys,
} from '../shared/html-preview-page.mjs';

export { HTML_PREVIEW_CSP, htmlContentType };
export const HTML_PREVIEW_SCHEME = 'sand-html-preview';
export const HTML_PREVIEW_HOST = 'attachment';
const CHUNK_BYTES = 4 * 1024 * 1024;
const baseHeaders = { ...HTML_PREVIEW_HEADERS, 'cache-control': 'no-cache' };

/** The attachment source carried by a preview URL, or null. */
export function htmlPreviewSource(value) {
  let url;
  try { url = new URL(value); } catch { return null; }
  if (url.protocol !== `${HTML_PREVIEW_SCHEME}:` || url.hostname !== HTML_PREVIEW_HOST) return null;
  const encoded = url.pathname.replace(/^\/+/, '');
  if (!encoded) return null;
  try {
    const source = decodeURIComponent(encoded);
    return source && !source.includes('\0') ? source : null;
  } catch { return null; }
}

function notice(status, text) {
  return new Response(previewNoticeHtml(text),
    { status, headers: { ...baseHeaders, 'content-type': 'text/html; charset=utf-8', 'cache-control': 'no-store' } });
}

export function createHtmlPreview({ getCommand, getWithStaged = () => null, text = (zh, en) => zh, timeoutMs = 30000 }) {
  async function readLocal(source) {
    const withStaged = getWithStaged();
    if (typeof withStaged !== 'function') return null;
    return await withStaged(source, async (file, size) => {
      if (size > MAX_BYTES) return { tooLarge: true };
      const bytes = Buffer.alloc(size);
      for (let done = 0; done < size;) {
        const { bytesRead } = await file.read(bytes, done, size - done, done);
        if (!bytesRead) throw new Error('Staged attachment changed');
        done += bytesRead;
      }
      return { bytes };
    });
  }
  async function readRemote(command, remote) {
    const read = (offset, length) => command('readAttachmentChunk', { path: remote, offset, length }, AbortSignal.timeout(timeoutMs));
    const info = await read(0, 0);
    if (info === null || info === undefined) return null;
    const size = info.totalSize;
    if (!Number.isSafeInteger(size) || size < 0) throw new Error('Invalid attachment size');
    if (size > MAX_BYTES) return { tooLarge: true };
    const bytes = Buffer.alloc(size);
    for (let offset = 0; offset < size;) {
      const chunk = await read(offset, Math.min(CHUNK_BYTES, size - offset));
      if (chunk === null || chunk?.totalSize !== size || typeof chunk.bytesBase64 !== 'string') throw new Error('Attachment changed');
      const part = Buffer.from(chunk.bytesBase64, 'base64');
      if (part.length === 0 || offset + part.length > size) throw new Error('Incomplete attachment');
      part.copy(bytes, offset);
      offset += part.length;
    }
    return { bytes };
  }
  /** protocol.handle(`sand-html-preview`) */
  return async function serve(requestOrUrl) {
    const source = htmlPreviewSource(typeof requestOrUrl === 'string' ? requestOrUrl : requestOrUrl?.url);
    if (source === null) return notice(400, text('预览地址无效。', 'Invalid preview address.'));
    if (!HTML_NAME.test(source)) return notice(404, text('无法预览这个文件。', 'This file cannot be previewed.'));
    try {
      let result = await readLocal(source);
      if (result === null) {
        const remote = remoteAttachmentPath(source);
        if (remote === null) return notice(404, text('无法预览这个文件。', 'This file cannot be previewed.'));
        const command = getCommand();
        if (typeof command !== 'function') return notice(503, text('未连接 Host，请稍后重试。', 'Not connected to a Host. Try again later.'));
        result = await readRemote(command, remote);
      }
      if (result === null) return notice(404, text('附件不存在或已被删除。', 'The attachment no longer exists.'));
      if (result.tooLarge) return notice(413, text('附件超过 25 MB，无法预览，请下载后用浏览器打开。', 'The attachment is larger than 25 MB. Download it and open it in a browser.'));
      if (result.bytes.length === 0) return notice(404, text('附件是空文件。', 'The attachment is empty.'));
      const page = withPreviewKeys(result.bytes);
      return new Response(page, { status: 200, headers: { ...baseHeaders,
        'content-type': htmlContentType(result.bytes), 'content-length': String(page.length) } });
    } catch (error) {
      console.error('[html-preview]', error?.message ?? error);
      return notice(502, text('读取附件失败，请重试或下载后打开。', 'Could not read the attachment. Try again or download it.'));
    }
  };
}
