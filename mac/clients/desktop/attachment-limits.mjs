// Chat attachment limits and chunk retry, shared by the desktop main process
// (attachment-uploads.mjs) and the Web client (web/client/services.js).
//
// Uploads are sent with `storeSized: true`, so the original Host applies its
// store-sized limits: 25 MiB for images, 250 MiB for other files, 1 GiB for
// video. The interface already shows these. We keep video at 200 MiB: no
// configured model can watch video, and bigger files only fill the Host disk.
// Images and videos are classified by extension, the same way the Host does it.

export const ATTACHMENT_CHUNK_BYTES = 4 * 1024 * 1024;
export const IMAGE_ATTACHMENT_LIMIT = 25 * 1024 * 1024;
export const VIDEO_ATTACHMENT_LIMIT = 200 * 1024 * 1024;
export const FILE_ATTACHMENT_LIMIT = 250 * 1024 * 1024;
export const MAX_ATTACHMENT_BYTES = Math.max(IMAGE_ATTACHMENT_LIMIT, VIDEO_ATTACHMENT_LIMIT, FILE_ATTACHMENT_LIMIT);

const IMAGE_EXTENSIONS = new Set(['.avif', '.bmp', '.gif', '.ico', '.jpeg', '.jpg', '.png', '.svg', '.webp', '.heic', '.heif']);
const VIDEO_EXTENSIONS = new Set(['.m4v', '.mov', '.mp4', '.ogv', '.webm']);

function extensionOf(name) {
  const base = String(name).slice(Math.max(String(name).lastIndexOf('/'), String(name).lastIndexOf('\\')) + 1);
  const dot = base.lastIndexOf('.');
  return dot <= 0 ? '' : base.slice(dot).toLowerCase();
}

/** 'video', 'image' or 'file', by extension, as the Host classifies store-sized uploads. */
export function attachmentKind(name) {
  const extension = extensionOf(name);
  return VIDEO_EXTENSIONS.has(extension) ? 'video' : IMAGE_EXTENSIONS.has(extension) ? 'image' : 'file';
}

export function attachmentByteLimit(name) {
  const kind = attachmentKind(name);
  return kind === 'video' ? VIDEO_ATTACHMENT_LIMIT : kind === 'image' ? IMAGE_ATTACHMENT_LIMIT : FILE_ATTACHMENT_LIMIT;
}

export const attachmentSizeFailure = (size, name) => size === 0 ? 'empty' : size > attachmentByteLimit(name) ? 'too-large' : null;

// A failed chunk is sent again, unchanged and at the same offset: the Host
// writes each chunk at its offset, so a repeated chunk is idempotent.
export const CHUNK_RETRY_DELAYS_MS = Object.freeze([1000, 2000, 4000]);
const NETWORK_CODES = new Set(['ECONNRESET', 'ECONNREFUSED', 'ECONNABORTED', 'EPIPE', 'ETIMEDOUT', 'EHOSTUNREACH',
  'ENETUNREACH', 'ENETDOWN', 'EAI_AGAIN', 'UND_ERR_SOCKET', 'UND_ERR_CONNECT_TIMEOUT', 'UND_ERR_HEADERS_TIMEOUT',
  'UND_ERR_BODY_TIMEOUT', 'UND_ERR_CLOSED']);
// The original Host answers its own attachment refusals (too large, empty,
// malformed, chunk outside the upload, Bot not open) with HTTP 500. Sending
// the same chunk again cannot change the answer.
const HOST_ATTACHMENT_REFUSAL = /\battachment\b|not open on this host|\bENOENT\b/i;

/** True for network errors, timeouts and 5xx answers; false for refusals, 4xx and cancellation. */
export function retryableChunkError(error) {
  if (!error || typeof error !== 'object') return false;
  const status = Number.isInteger(error.httpStatus) ? error.httpStatus : Number.isInteger(error.status) ? error.status : null;
  if (status !== null) return status >= 500 && status <= 599 && !HOST_ATTACHMENT_REFUSAL.test(String(error.message ?? ''));
  if (error.name === 'TimeoutError') return true;
  if (error.name === 'AbortError') return false;
  if (NETWORK_CODES.has(error.code) || NETWORK_CODES.has(error.cause?.code)) return true;
  // fetch() reports a dropped connection as TypeError; a body cut short fails to parse.
  return error instanceof TypeError || error.name === 'TypeError' || error.name === 'SyntaxError';
}

function cancelled(signal) {
  return signal.reason ?? Object.assign(new Error('The operation was aborted.'), { name: 'AbortError' });
}

/** Waits `ms`, or rejects as soon as `signal` aborts. */
export function abortableDelay(ms, signal) {
  return new Promise((resolve, reject) => {
    if (signal?.aborted) { reject(cancelled(signal)); return; }
    const onAbort = () => { clearTimeout(timer); reject(cancelled(signal)); };
    const timer = setTimeout(() => { signal?.removeEventListener('abort', onAbort); resolve(); }, ms);
    signal?.addEventListener('abort', onAbort, { once: true });
  });
}

/**
 * Runs `attempt` (one chunk request) and repeats it after each delay while it
 * fails with a retryable error: at most `delays.length` retries. Cancellation
 * stops at once, including during a wait.
 */
export async function withChunkRetry(attempt, { cancel, delays = CHUNK_RETRY_DELAYS_MS, wait = abortableDelay } = {}) {
  for (let retry = 0; ; retry++) {
    if (cancel?.aborted) throw cancelled(cancel);
    try {
      return await attempt(retry);
    } catch (error) {
      if (cancel?.aborted) throw cancelled(cancel);
      if (retry >= delays.length || !retryableChunkError(error)) throw error;
      await wait(delays[retry], cancel);
    }
  }
}
