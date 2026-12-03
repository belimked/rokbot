// Preload (`node --import`) that makes plain Node behave like Electron's main process for
// `.asar` paths, so the updater's file handling can be tested without Electron.
//
// Electron wraps `fs` / `fs.promises` (lib/node/asar-fs-wrapper.ts): a path with an `.asar`
// segment is an archive, and the archive itself is its root *directory*. On the bare
// `.../app.asar` path:
//   - open / readFile / createReadStream / copyFile fail with
//     `ENOENT, <inner path> not found in <archive>` — the inner path is empty, hence two spaces;
//   - stat / lstat report a directory;
//   - access looks the (empty) inner path up and fails with ENOENT.
// The unwrapped module stays available as the builtin `original-fs`, provided here through the
// CommonJS loader so `createRequire(import.meta.url)('original-fs')` resolves like in Electron.
import fs from 'node:fs';
import Module, { syncBuiltinESMExports } from 'node:module';
import path from 'node:path';

const ASAR_SEGMENT = /\.asar(?=$|[\\/])/i;

function asarParts(target) {
  if (typeof target !== 'string' && !(target instanceof URL) && !Buffer.isBuffer(target)) return null;
  const text = target instanceof URL ? target.pathname : String(target);
  const match = ASAR_SEGMENT.exec(text);
  if (!match) return null;
  const end = match.index + match[0].length;
  return { asarPath: text.slice(0, end), filePath: text.slice(end).replace(/^[\\/]+/, '') };
}

function notFound(parts) {
  return Object.assign(new Error(`ENOENT, ${parts.filePath} not found in ${parts.asarPath}`), { code: 'ENOENT', errno: -2 });
}

// Snapshot the real implementation first: this becomes `original-fs`.
const promises = { ...fs.promises };
const original = { ...fs, promises };
const rawStreamFs = { open: fs.open, read: fs.read, close: fs.close };
const rawCreateReadStream = fs.createReadStream;
// Node's readFileSync opens through the public `fs.openSync`, which is wrapped below; Electron's
// original-fs is a separate module instance, so give the snapshot its own unwrapped version.
const { openSync: rawOpenSync, readSync: rawReadSync, closeSync: rawCloseSync, fstatSync: rawFstatSync } = fs;
original.readFileSync = (target, options) => {
  const fd = rawOpenSync(target, 'r');
  try {
    const size = rawFstatSync(fd).size;
    const buf = Buffer.alloc(size);
    let offset = 0;
    while (offset < size) {
      const n = rawReadSync(fd, buf, offset, size - offset, offset);
      if (n <= 0) break;
      offset += n;
    }
    const encoding = typeof options === 'string' ? options : options?.encoding;
    return encoding ? buf.toString(encoding, 0, offset) : buf.subarray(0, offset);
  } finally {
    rawCloseSync(fd);
  }
};
original.createReadStream = (target, options) => {
  const opts = typeof options === 'string' ? { encoding: options } : { ...(options ?? {}) };
  return rawCreateReadStream(target, { ...opts, fs: rawStreamFs });
};

const archiveDirStat = parts => original.statSync(path.dirname(parts.asarPath));

const wrapAsync = (name, onAsar) => {
  const real = fs.promises[name];
  fs.promises[name] = async function (target, ...rest) {
    const parts = asarParts(target);
    return parts ? onAsar(parts, target, ...rest) : real.call(this, target, ...rest);
  };
};
const wrapSync = (name, onAsar) => {
  const real = fs[name];
  fs[name] = function (target, ...rest) {
    const parts = asarParts(target);
    return parts ? onAsar(parts, target, ...rest) : real.call(this, target, ...rest);
  };
};
const wrapCallback = (name, onAsar) => {
  const real = fs[name];
  fs[name] = function (target, ...rest) {
    const parts = asarParts(target);
    if (!parts) return real.call(this, target, ...rest);
    const callback = rest.at(-1);
    try {
      const value = onAsar(parts, target, ...rest.slice(0, -1));
      process.nextTick(() => callback(null, value));
    } catch (err) {
      process.nextTick(() => callback(err));
    }
  };
};

const fail = parts => { throw notFound(parts); };
const dirStat = parts => {
  if (parts.filePath) throw notFound(parts);
  return archiveDirStat(parts);
};

for (const name of ['open', 'readFile', 'access']) wrapAsync(name, fail);
for (const name of ['stat', 'lstat']) wrapAsync(name, dirStat);
wrapAsync('copyFile', fail);
for (const name of ['openSync', 'readFileSync', 'accessSync', 'copyFileSync']) wrapSync(name, fail);
for (const name of ['statSync', 'lstatSync']) wrapSync(name, dirStat);
for (const name of ['open', 'readFile', 'access', 'copyFile']) wrapCallback(name, fail);
for (const name of ['stat', 'lstat']) wrapCallback(name, dirStat);
fs.createReadStream = function (target, options) {
  const parts = asarParts(target);
  if (!parts) return rawCreateReadStream.call(this, target, options);
  const opts = typeof options === 'string' ? { encoding: options } : { ...(options ?? {}) };
  return rawCreateReadStream.call(this, target, { ...opts, fs: { ...rawStreamFs, open: (p, f, m, cb) => process.nextTick(() => cb(notFound(parts))) } });
};
syncBuiltinESMExports();

const load = Module._load;
Module._load = function (request, parent, isMain) {
  if (request === 'original-fs') return original;
  return load.call(this, request, parent, isMain);
};

globalThis.__rokbotAsarShim = true;
