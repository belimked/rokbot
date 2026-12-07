import { createHash } from 'node:crypto';
import { createRequire } from 'node:module';
import { fileKind } from './model-common.mjs';

export const OMITTED_IMAGE_NOTE =
  '[Earlier image omitted from context to reduce request size; ask or re-read the file if needed.]';

const DEFAULT_KEEP_MIN = 2;
const DEFAULT_PRUNE_BATCH = 2;
const DEFAULT_STALE_TURNS = 3;
const DEFAULT_TOOL_KEEP_MIN = 1;
const DEFAULT_TOOL_PRUNE_BATCH = 2;
const DEFAULT_TOOL_STALE_TURNS = 2;
const DEFAULT_MAX_DIM = 1024;
const DEFAULT_JPEG_QUALITY = 72;
const MIN_COMPRESS_BYTES = 48 * 1024;
const DEFAULT_MAX_IMAGE_BYTES = 160 * 1024;
const DEFAULT_CURRENT_MAX_DIM = 2048;
const DEFAULT_CURRENT_JPEG_QUALITY = 88;
const DEFAULT_CURRENT_MAX_IMAGE_BYTES = Math.round(3.5 * 1024 * 1024); // ~4.89 MB base64 < 5 MB API cap
const MAX_CACHE_ENTRIES = 256;
const IMAGE_MAX_EDGE = 2048;
const IMAGE_TILE_PIXELS = 512;
const IMAGE_TOKENS_PER_TILE = 170;
const IMAGE_BASE_TOKENS = 85;
const IMAGE_PIXELS_PER_TOKEN = 750;
const MIN_IMAGE_TOKENS = 1024;

const require = createRequire(import.meta.url);
const imageCache = new Map();
let cachedCanvasModule;

function envValue(suffix) {
  return process.env[`ROKBOT_${suffix}`] ?? process.env[`GROKBOT_${suffix}`];
}

function positiveInt(value, fallback, maximum = 1_000_000) {
  if (value === undefined || value === null || value === '') return fallback;
  const parsed = Number(value);
  return Number.isSafeInteger(parsed) && parsed > 0 && parsed <= maximum ? parsed : fallback;
}

function nonNegativeInt(value, fallback, maximum = 1_000_000) {
  if (value === undefined || value === null || value === '') return fallback;
  const parsed = Number(value);
  return Number.isSafeInteger(parsed) && parsed >= 0 && parsed <= maximum ? parsed : fallback;
}

function clampQuality(value, fallback = DEFAULT_JPEG_QUALITY) {
  const parsed = positiveInt(value, fallback, 100);
  return Math.min(100, Math.max(1, parsed));
}

function loadCanvas() {
  if (cachedCanvasModule !== undefined) return cachedCanvasModule;
  try {
    cachedCanvasModule = require('@napi-rs/canvas');
  } catch {
    cachedCanvasModule = null;
  }
  return cachedCanvasModule;
}

function cacheGet(key) {
  if (!imageCache.has(key)) return undefined;
  const value = imageCache.get(key);
  imageCache.delete(key);
  imageCache.set(key, value);
  return value;
}

function cacheSet(key, value) {
  if (imageCache.has(key)) imageCache.delete(key);
  else if (imageCache.size >= MAX_CACHE_ENTRIES) {
    const oldest = imageCache.keys().next().value;
    imageCache.delete(oldest);
  }
  imageCache.set(key, value);
}

export function resetImageCache() {
  imageCache.clear();
}

function toBuffer(bytes) {
  if (!bytes) return null;
  if (Buffer.isBuffer(bytes)) return bytes;
  if (bytes instanceof ArrayBuffer) return Buffer.from(bytes);
  if (ArrayBuffer.isView(bytes)) return Buffer.from(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  return null;
}

function validDims(width, height) {
  return Number.isSafeInteger(width) && Number.isSafeInteger(height) && width > 0 && height > 0
    ? { width, height }
    : null;
}

/**
 * Parse pixel dimensions from PNG, JPEG, GIF, or WebP headers without decoding pixels.
 */
export function readImageDimensions(input) {
  const bytes = toBuffer(input);
  if (!bytes || bytes.length < 10) return null;

  // PNG: 8-byte signature + IHDR chunk (width at 16, height at 20).
  if (
    bytes.length >= 24 &&
    bytes[0] === 0x89 && bytes[1] === 0x50 && bytes[2] === 0x4e && bytes[3] === 0x47 &&
    bytes[4] === 0x0d && bytes[5] === 0x0a && bytes[6] === 0x1a && bytes[7] === 0x0a &&
    bytes.toString('ascii', 12, 16) === 'IHDR'
  ) {
    return validDims(bytes.readUInt32BE(16), bytes.readUInt32BE(20));
  }

  // GIF: GIF87a / GIF89a logical screen descriptor.
  const gifSig = bytes.toString('ascii', 0, 6);
  if (gifSig === 'GIF87a' || gifSig === 'GIF89a') {
    return validDims(bytes.readUInt16LE(6), bytes.readUInt16LE(8));
  }

  // WebP: RIFF....WEBP (VP8X, VP8, VP8L).
  if (bytes.length >= 25 && bytes.toString('ascii', 0, 4) === 'RIFF' && bytes.toString('ascii', 8, 12) === 'WEBP') {
    const chunk = bytes.toString('ascii', 12, 16);
    if (chunk === 'VP8X' && bytes.length >= 30) {
      return validDims(1 + bytes.readUIntLE(24, 3), 1 + bytes.readUIntLE(27, 3));
    }
    if (chunk === 'VP8 ' && bytes.length >= 30 && bytes[23] === 0x9d && bytes[24] === 0x01 && bytes[25] === 0x2a) {
      return validDims(bytes.readUInt16LE(26) & 0x3fff, bytes.readUInt16LE(28) & 0x3fff);
    }
    if (chunk === 'VP8L' && bytes[20] === 0x2f) {
      const bits = bytes.readUInt32LE(21);
      return validDims((bits & 0x3fff) + 1, ((bits >> 14) & 0x3fff) + 1);
    }
    return null;
  }

  // JPEG: scan markers for SOF0..SOF3, SOF5..SOF7, SOF9..SOF11, SOF13..SOF15.
  if (bytes[0] === 0xff && bytes[1] === 0xd8) {
    let offset = 2;
    while (offset + 1 < bytes.length) {
      while (offset < bytes.length && bytes[offset] !== 0xff) offset++;
      while (offset < bytes.length && bytes[offset] === 0xff) offset++;
      if (offset >= bytes.length) break;
      const marker = bytes[offset];
      offset++;
      if (marker === 0x00 || marker === 0x01 || (marker >= 0xd0 && marker <= 0xd8)) continue;
      if (marker === 0xd9 || marker === 0xda) break;
      if (offset + 2 > bytes.length) break;
      const segmentLen = bytes.readUInt16BE(offset);
      if (segmentLen < 2 || offset + segmentLen > bytes.length) break;
      const isSof = (marker >= 0xc0 && marker <= 0xc3) ||
        (marker >= 0xc5 && marker <= 0xc7) ||
        (marker >= 0xc9 && marker <= 0xcb) ||
        (marker >= 0xcd && marker <= 0xcf);
      if (isSof && segmentLen >= 7) {
        return validDims(bytes.readUInt16BE(offset + 5), bytes.readUInt16BE(offset + 3));
      }
      offset += segmentLen;
    }
  }

  return null;
}

/**
 * Conservative vision-tile token estimate modeled on Rakazo's pi-image-context policy.
 */
export function estimateImageTokens(bytesOrDims) {
  const dims = bytesOrDims && typeof bytesOrDims === 'object' && 'width' in bytesOrDims && 'height' in bytesOrDims
    ? validDims(bytesOrDims.width, bytesOrDims.height)
    : readImageDimensions(bytesOrDims);
  if (!dims) return MIN_IMAGE_TOKENS;
  const { width, height } = dims;
  if (!Number.isSafeInteger(width * height)) return MIN_IMAGE_TOKENS;
  const scale = Math.min(1, IMAGE_MAX_EDGE / Math.max(width, height));
  const scaledWidth = Math.ceil(width * scale);
  const scaledHeight = Math.ceil(height * scale);
  const tiles = Math.ceil(scaledWidth / IMAGE_TILE_PIXELS) * Math.ceil(scaledHeight / IMAGE_TILE_PIXELS);
  return Math.max(
    MIN_IMAGE_TOKENS,
    IMAGE_BASE_TOKENS + tiles * IMAGE_TOKENS_PER_TILE,
    Math.ceil((scaledWidth * scaledHeight) / IMAGE_PIXELS_PER_TOKEN),
  );
}

function collectImageLocations(messages) {
  const locations = [];
  for (let msgIndex = 0; msgIndex < messages.length; msgIndex++) {
    const message = messages[msgIndex];
    if (!message || !Array.isArray(message.content)) continue;
    if (message.role === 'user') {
      for (let partIndex = 0; partIndex < message.content.length; partIndex++) {
        const part = message.content[partIndex];
        if (part?.type === 'image' || (part?.type === 'file' && fileKind(part) === 'image')) {
          locations.push({ msgIndex, partIndex, expIndex: -1 });
        }
      }
    } else if (message.role === 'tool') {
      for (let partIndex = 0; partIndex < message.content.length; partIndex++) {
        const part = message.content[partIndex];
        if (part?.type === 'tool-result' && Array.isArray(part.experimental_content)) {
          for (let expIndex = 0; expIndex < part.experimental_content.length; expIndex++) {
            if (part.experimental_content[expIndex]?.type === 'image') {
              locations.push({ msgIndex, partIndex, expIndex });
            }
          }
        }
      }
    }
  }
  return locations;
}

function cloneWithOmittedImages(messages, evictedLocations) {
  const byMessage = new Map();
  for (const location of evictedLocations) {
    let entries = byMessage.get(location.msgIndex);
    if (!entries) {
      entries = [];
      byMessage.set(location.msgIndex, entries);
    }
    entries.push(location);
  }
  return messages.map((message, msgIndex) => {
    const entries = byMessage.get(msgIndex);
    if (!entries) return message;
    const content = [...message.content];
    const expByPart = new Map();
    for (const entry of entries) {
      if (entry.expIndex === -1) {
        content[entry.partIndex] = { type: 'text', text: OMITTED_IMAGE_NOTE };
      } else {
        let indices = expByPart.get(entry.partIndex);
        if (!indices) {
          indices = [];
          expByPart.set(entry.partIndex, indices);
        }
        indices.push(entry.expIndex);
      }
    }
    for (const [partIndex, indices] of expByPart) {
      const part = content[partIndex];
      const experimentalContent = [...part.experimental_content];
      for (const expIndex of indices) {
        experimentalContent[expIndex] = { type: 'text', text: OMITTED_IMAGE_NOTE };
      }
      content[partIndex] = { ...part, experimental_content: experimentalContent };
    }
    return { ...message, content };
  });
}

function selectEvictionsForGroup(groupLocations, messages, lastAssistantIndex, assistantPrefix, { minKeep, batchSize, staleTurns }) {
  if (!groupLocations.length) return [];

  let staleEvictCount = 0;
  if (staleTurns > 0) {
    const historicalLocations = groupLocations.filter(location => location.msgIndex < lastAssistantIndex);
    for (let i = historicalLocations.length - 1; i >= 0; i--) {
      const startMsg = historicalLocations[i].msgIndex;
      const endMsg = i + 1 < historicalLocations.length
        ? historicalLocations[i + 1].msgIndex
        : messages.length;
      const assistantGap = endMsg > startMsg + 1
        ? assistantPrefix[endMsg] - assistantPrefix[startMsg + 1]
        : 0;
      if (assistantGap >= staleTurns) {
        staleEvictCount = i + 1;
        break;
      }
    }
  }

  const remaining = groupLocations.slice(staleEvictCount);
  let batchEvictCount = 0;
  if (remaining.length > minKeep + batchSize) {
    const rawEvict = Math.floor((remaining.length - minKeep) / batchSize) * batchSize;
    if (rawEvict > 0) {
      let protectedCount = 0;
      for (const location of remaining) {
        if (location.msgIndex > lastAssistantIndex) protectedCount++;
      }
      batchEvictCount = Math.min(rawEvict, remaining.length - protectedCount);
    }
  }

  const evictCount = staleEvictCount + batchEvictCount;
  return evictCount > 0 ? groupLocations.slice(0, evictCount) : [];
}

function findLastAssistantIndex(messages) {
  for (let i = messages.length - 1; i >= 0; i--) {
    if (messages[i]?.role === 'assistant') return i;
  }
  return -1;
}

function findCurrentUserTurnStart(messages) {
  let start = -1;
  for (let i = messages.length - 1; i >= 0; i--) {
    if (messages[i]?.role === 'user') {
      start = i;
      break;
    }
  }
  if (start === -1) return -1;
  while (start > 0 && messages[start - 1]?.role === 'user') {
    start--;
  }
  return start;
}

/**
 * Evict older images in fixed batches (or atomically after enough image-free assistant turns)
 * so prompt prefixes stay identical across turns, preserving KV prompt caching.
 * Tool screenshots and user-uploaded images use independent retention budgets.
 */
export function pruneHistoricalImages(messages, options = {}) {
  if (!Array.isArray(messages) || !messages.length) return messages;
  const minKeep = positiveInt(options.minKeep, DEFAULT_KEEP_MIN);
  const batchSize = positiveInt(options.batchSize, DEFAULT_PRUNE_BATCH);
  const staleTurns = nonNegativeInt(options.staleTurns, DEFAULT_STALE_TURNS);
  const toolKeepMin = positiveInt(options.toolKeepMin, DEFAULT_TOOL_KEEP_MIN);
  const toolBatchSize = positiveInt(options.toolBatchSize, DEFAULT_TOOL_PRUNE_BATCH);
  const toolStaleTurns = nonNegativeInt(options.toolStaleTurns, DEFAULT_TOOL_STALE_TURNS);
  const locations = collectImageLocations(messages);
  if (!locations.length) return messages;

  const lastAssistantIndex = findLastAssistantIndex(messages);

  const assistantPrefix = new Array(messages.length + 1).fill(0);
  for (let i = 0; i < messages.length; i++) {
    assistantPrefix[i + 1] = assistantPrefix[i] + (messages[i]?.role === 'assistant' ? 1 : 0);
  }

  const userLocations = [];
  const toolLocations = [];
  for (const location of locations) {
    if (location.expIndex === -1) userLocations.push(location);
    else toolLocations.push(location);
  }

  const evicted = [
    ...selectEvictionsForGroup(userLocations, messages, lastAssistantIndex, assistantPrefix, {
      minKeep,
      batchSize,
      staleTurns,
    }),
    ...selectEvictionsForGroup(toolLocations, messages, lastAssistantIndex, assistantPrefix, {
      minKeep: toolKeepMin,
      batchSize: toolBatchSize,
      staleTurns: toolStaleTurns,
    }),
  ];
  if (!evicted.length) return messages;

  return cloneWithOmittedImages(messages, evicted);
}

export function extractImagePayload(part) {
  if (!part || typeof part !== 'object') return null;
  const key = part.image !== undefined ? 'image' : part.data !== undefined ? 'data' : part.url !== undefined ? 'url' : null;
  if (!key) return null;
  const value = part[key];
  const rawMime = typeof part.mimeType === 'string' && part.mimeType.trim() ? part.mimeType.trim().toLowerCase() : 'image/png';
  const fallbackMime = rawMime === 'image/jpg' ? 'image/jpeg' : rawMime;

  if (value instanceof URL) return null;
  if (typeof value === 'string') {
    if (/^https?:\/\//i.test(value)) return null;
    const match = /^data:([^;,]+)?(?:;[^,]*)?;base64,(.*)$/is.exec(value);
    if (match) {
      const bytes = Buffer.from(match[2], 'base64');
      return bytes.length ? { key, isDataUrl: true, mimeType: (match[1] || fallbackMime).toLowerCase(), bytes } : null;
    }
    if (/^[a-z][\w+.-]*:/i.test(value)) return null;
    if (!value.trim()) return null;
    const bytes = Buffer.from(value, 'base64');
    return bytes.length ? { key, isDataUrl: false, mimeType: fallbackMime, bytes } : null;
  }
  if (value instanceof ArrayBuffer) {
    const bytes = Buffer.from(value);
    return bytes.length ? { key, isDataUrl: false, mimeType: fallbackMime, bytes } : null;
  }
  if (ArrayBuffer.isView(value)) {
    const bytes = Buffer.from(value.buffer, value.byteOffset, value.byteLength);
    return bytes.length ? { key, isDataUrl: false, mimeType: fallbackMime, bytes } : null;
  }
  return null;
}

function applyCompressedPayload(part, payload, compressed) {
  const encoded = payload.isDataUrl || payload.key === 'url'
    ? `data:${compressed.mimeType};base64,${compressed.base64}`
    : compressed.base64;
  return { ...part, [payload.key]: encoded, mimeType: compressed.mimeType };
}

async function encodeJpegWithCanvas(bytes, { mimeType, maxDimension, jpegQuality, maxImageBytes, preferLosslessPng = false }) {
  const canvas = loadCanvas();
  if (!canvas) return null;
  const img = await canvas.loadImage(bytes);
  if (!img?.width || !img?.height) return null;

  const renderSurface = (dim) => {
    const scale = Math.min(1, dim / Math.max(img.width, img.height));
    const width = Math.max(1, Math.round(img.width * scale));
    const height = Math.max(1, Math.round(img.height * scale));
    const surface = canvas.createCanvas(width, height);
    const ctx = surface.getContext('2d');
    ctx.fillStyle = '#ffffff';
    ctx.fillRect(0, 0, width, height);
    ctx.drawImage(img, 0, 0, width, height);
    return { surface, width, height };
  };

  const renderJpeg = async (dim, quality) => {
    const { surface, width, height } = renderSurface(dim);
    const buffer = typeof surface.encode === 'function'
      ? await surface.encode('jpeg', quality)
      : surface.toBuffer('image/jpeg', quality);
    return { buffer: Buffer.isBuffer(buffer) ? buffer : Buffer.from(buffer), width, height };
  };

  const steps = [
    [maxDimension, jpegQuality],
    [Math.max(1, Math.round(maxDimension * 0.875)), Math.max(1, jpegQuality - 7)],
    [Math.max(1, Math.round(maxDimension * 0.75)), Math.max(1, jpegQuality - 14)],
    [Math.max(1, Math.round(maxDimension * 0.625)), Math.max(1, jpegQuality - 22)],
  ];
  let smallest = null;
  let prevDim;
  let prevQuality;
  for (const [dim, quality] of steps) {
    if (dim === prevDim && quality === prevQuality) continue;
    prevDim = dim;
    prevQuality = quality;
    const candidate = await renderJpeg(dim, quality);
    if (!smallest || candidate.buffer.length < smallest.buffer.length) {
      smallest = candidate;
    }
    if (candidate.buffer.length <= maxImageBytes) break;
  }

  let outBytes = smallest.buffer;
  let outMime = 'image/jpeg';
  const wasDownscaled = smallest.width < img.width || smallest.height < img.height;
  if (mimeType === 'image/png' && wasDownscaled && smallest.buffer.length <= maxImageBytes) {
    const { surface } = renderSurface(Math.max(smallest.width, smallest.height));
    const pngRaw = typeof surface.encode === 'function'
      ? await surface.encode('png')
      : surface.toBuffer('image/png');
    const pngBuffer = Buffer.isBuffer(pngRaw) ? pngRaw : Buffer.from(pngRaw);
    const keepPng = preferLosslessPng
      ? pngBuffer.length > 0 && pngBuffer.length <= maxImageBytes
      : pngBuffer.length > 0 && pngBuffer.length < smallest.buffer.length;
    if (keepPng) {
      outBytes = pngBuffer;
      outMime = 'image/png';
    }
  }

  return {
    bytes: outBytes,
    mimeType: outMime,
    origWidth: img.width,
    origHeight: img.height,
    width: smallest.width,
    height: smallest.height,
  };
}

async function compressCached(payload, { maxDimension, jpegQuality, maxImageBytes, minCompressBytes, compressImage, preferLosslessPng = false }) {
  const dims = readImageDimensions(payload.bytes);
  const needsResize = dims !== null && Math.max(dims.width, dims.height) > maxDimension;
  if (payload.bytes.length <= minCompressBytes && !needsResize) return null;
  const digest = createHash('sha256').update(payload.bytes).digest('hex');
  const key = `${digest}:${payload.mimeType}:${maxDimension}:${jpegQuality}:${maxImageBytes}:${preferLosslessPng ? 'png' : 'auto'}`;
  const cached = cacheGet(key);
  if (cached !== undefined) return cached;

  try {
    const result = await compressImage(payload.bytes, {
      mimeType: payload.mimeType,
      maxDimension,
      jpegQuality,
      maxImageBytes,
      preferLosslessPng,
    });
    const outBytes = result?.bytes
      ? (Buffer.isBuffer(result.bytes) ? result.bytes : Buffer.from(result.bytes))
      : null;
    const wasDownscaled = Boolean(
      result?.origWidth && result?.width &&
      (result.width < result.origWidth || result.height < result.origHeight),
    );
    const acceptable = Boolean(
      outBytes && outBytes.length > 0 &&
      (outBytes.length < payload.bytes.length || (wasDownscaled && outBytes.length <= maxImageBytes)),
    );
    if (!acceptable) {
      cacheSet(key, null);
      return null;
    }
    const entry = {
      base64: outBytes.toString('base64'),
      mimeType: result.mimeType || 'image/jpeg',
      bytes: outBytes.length,
    };
    cacheSet(key, entry);
    const dimsText = result.origWidth && result.width
      ? `, ${result.origWidth}x${result.origHeight}->${result.width}x${result.height}`
      : '';
    console.info(
      `[image-context] compressed ${Math.round(payload.bytes.length / 1024)}KB->${Math.round(outBytes.length / 1024)}KB (${payload.mimeType}->${entry.mimeType}${dimsText})`
    );
    return entry;
  } catch (error) {
    console.warn(`[image-context] compression failed: ${error?.message ?? error}`);
    cacheSet(key, null);
    return null;
  }
}

/**
 * Bound historical images in context and downscale/re-encode oversized or high-resolution inline images
 * in earlier conversation turns (1024px / 160KB / q72).
 * Current-turn images only apply an API safety guardrail (2048px / 3.5MB / q88, preserving lossless PNG
 * when within cap) unless `compressCurrentTurn: true` or `ROKBOT_IMAGE_COMPRESS_CURRENT=1` is set.
 */
export async function optimizeMessageImages(messages, options = {}) {
  if (!Array.isArray(messages) || !messages.length) return messages;
  const disabled = options.enabled === false || (options.enabled !== true && envValue('IMAGE_OPTIMIZE') === '0');
  if (disabled) return messages;

  const compressCurrentTurn =
    options.compressCurrentTurn === true ||
    (options.compressCurrentTurn !== false && envValue('IMAGE_COMPRESS_CURRENT') === '1');
  const minKeep = positiveInt(options.minKeep ?? envValue('IMAGE_KEEP_MIN'), DEFAULT_KEEP_MIN);
  const batchSize = positiveInt(options.batchSize ?? envValue('IMAGE_PRUNE_BATCH'), DEFAULT_PRUNE_BATCH);
  const staleTurns = nonNegativeInt(options.staleTurns ?? envValue('IMAGE_STALE_TURNS'), DEFAULT_STALE_TURNS);
  const toolKeepMin = positiveInt(options.toolKeepMin ?? envValue('IMAGE_TOOL_KEEP_MIN'), DEFAULT_TOOL_KEEP_MIN);
  const toolBatchSize = positiveInt(options.toolBatchSize ?? envValue('IMAGE_TOOL_PRUNE_BATCH'), DEFAULT_TOOL_PRUNE_BATCH);
  const toolStaleTurns = nonNegativeInt(options.toolStaleTurns ?? envValue('IMAGE_TOOL_STALE_TURNS'), DEFAULT_TOOL_STALE_TURNS);
  const maxDimension = positiveInt(options.maxDimension ?? envValue('IMAGE_MAX_DIM'), DEFAULT_MAX_DIM, 16384);
  const jpegQuality = clampQuality(options.jpegQuality ?? envValue('IMAGE_JPEG_QUALITY'), DEFAULT_JPEG_QUALITY);
  const minCompressBytes = positiveInt(options.minCompressBytes, MIN_COMPRESS_BYTES, 100_000_000);
  const maxImageBytes = positiveInt(options.maxImageBytes ?? envValue('IMAGE_MAX_BYTES'), DEFAULT_MAX_IMAGE_BYTES, 100_000_000);
  const compressImage = options.compressImage ?? encodeJpegWithCanvas;
  const signal = options.signal;
  const startIndex = nonNegativeInt(options.startIndex, 0, messages.length);

  const pruned = options.prune === false
    ? messages
    : pruneHistoricalImages(messages, {
        minKeep,
        batchSize,
        staleTurns,
        toolKeepMin,
        toolBatchSize,
        toolStaleTurns,
      });
  const lastAssistantIndex = compressCurrentTurn ? pruned.length : findLastAssistantIndex(pruned);
  const currentUserTurnStart = compressCurrentTurn ? pruned.length : findCurrentUserTurnStart(pruned);
  const compressOptions = { maxDimension, jpegQuality, maxImageBytes, minCompressBytes, compressImage };
  const currentMaxDimension = positiveInt(
    options.currentMaxDimension ?? envValue('IMAGE_CURRENT_MAX_DIM'),
    DEFAULT_CURRENT_MAX_DIM,
    16384,
  );
  const currentJpegQuality = clampQuality(
    options.currentJpegQuality ?? envValue('IMAGE_CURRENT_JPEG_QUALITY'),
    DEFAULT_CURRENT_JPEG_QUALITY,
  );
  const currentMaxImageBytes = positiveInt(
    options.currentMaxImageBytes ?? envValue('IMAGE_CURRENT_MAX_BYTES'),
    DEFAULT_CURRENT_MAX_IMAGE_BYTES,
    100_000_000,
  );
  const currentCompressOptions = {
    maxDimension: currentMaxDimension,
    jpegQuality: currentJpegQuality,
    minCompressBytes: currentMaxImageBytes,
    maxImageBytes: currentMaxImageBytes,
    compressImage,
    preferLosslessPng: true,
  };

  let anyMessageChanged = false;
  const output = new Array(pruned.length);
  for (let i = 0; i < pruned.length; i++) {
    const message = pruned[i];
    if (i < startIndex || !message || !Array.isArray(message.content) || (message.role !== 'user' && message.role !== 'tool')) {
      output[i] = message;
      continue;
    }

    let contentChanged = false;
    const nextContent = [...message.content];

    if (message.role === 'user') {
      const isCurrentUserTurn = !compressCurrentTurn && currentUserTurnStart !== -1 && i >= currentUserTurnStart;
      const activeUserOptions = isCurrentUserTurn ? currentCompressOptions : compressOptions;
      for (let j = 0; j < nextContent.length; j++) {
        const part = nextContent[j];
        if (!(part?.type === 'image' || (part?.type === 'file' && fileKind(part) === 'image'))) continue;
        const payload = extractImagePayload(part);
        if (!payload) continue;
        signal?.throwIfAborted();
        const compressed = await compressCached(payload, activeUserOptions);
        if (compressed) {
          nextContent[j] = applyCompressedPayload(part, payload, compressed);
          contentChanged = true;
        }
      }
    } else {
      const isCurrentToolTurn = !compressCurrentTurn && i > lastAssistantIndex;
      const activeToolOptions = isCurrentToolTurn ? currentCompressOptions : compressOptions;
      for (let j = 0; j < nextContent.length; j++) {
        const part = nextContent[j];
        if (part?.type !== 'tool-result' || !Array.isArray(part.experimental_content)) continue;
        let expChanged = false;
        const nextExp = [...part.experimental_content];
        for (let k = 0; k < nextExp.length; k++) {
          const item = nextExp[k];
          if (item?.type !== 'image') continue;
          const payload = extractImagePayload(item);
          if (!payload) continue;
          signal?.throwIfAborted();
          const compressed = await compressCached(payload, activeToolOptions);
          if (compressed) {
            nextExp[k] = applyCompressedPayload(item, payload, compressed);
            expChanged = true;
          }
        }
        if (expChanged) {
          nextContent[j] = { ...part, experimental_content: nextExp };
          contentChanged = true;
        }
      }
    }

    if (contentChanged) {
      output[i] = { ...message, content: nextContent };
      anyMessageChanged = true;
    } else {
      output[i] = message;
    }
  }

  return anyMessageChanged ? output : pruned;
}
