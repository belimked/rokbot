// File-system calls that must see an .asar file as a plain file.
//
// Inside Electron (main process, and ELECTRON_RUN_AS_NODE) `fs` and `fs.promises` are wrapped so
// that any path with an `.asar` segment is treated as an archive *directory*: open/readFile/
// createReadStream on `.../app.asar` itself fail with "ENOENT,  not found in .../app.asar" (empty
// inner path), stat reports a directory and access looks inside the archive. The updater, however,
// needs the archive bytes: hashing, ASAR header integrity, delta base/target, copy and cleanup.
//
// Electron ships the unwrapped module as the builtin `original-fs`. We load it per call site
// instead of flipping the global `process.noAsar`, which would also stop the main process from
// loading its own modules out of app.asar while an async update step is in flight. Plain Node has
// no `original-fs` and no asar wrapping, so it falls back to `node:fs`.
import * as nodeFs from 'node:fs';
import { createRequire } from 'node:module';
import path from 'node:path';

function loadOriginalFs() {
  try {
    const original = createRequire(import.meta.url)('original-fs');
    if (original && typeof original.openSync === 'function' && original.promises) return original;
  } catch {}
  return nodeFs;
}

const defaultFs = loadOriginalFs();
let impl = defaultFs;

/** Which implementation is active: 'original-fs' inside Electron, 'node:fs' otherwise. */
export function rawFsSource() {
  return impl === nodeFs ? 'node:fs' : impl === defaultFs ? 'original-fs' : 'injected';
}

/** Tests only: swap the implementation (an object shaped like `node:fs`). Returns the previous one. */
export function setRawFsForTesting(fsLike) {
  const previous = impl;
  impl = fsLike ?? defaultFs;
  return previous;
}

const p = () => impl.promises;

export const constants = nodeFs.constants;

export const open = (...args) => p().open(...args);
export const stat = (...args) => p().stat(...args);
export const lstat = (...args) => p().lstat(...args);
export const access = (...args) => p().access(...args);
export const readFile = (...args) => p().readFile(...args);
export const writeFile = (...args) => p().writeFile(...args);
export const rename = (...args) => p().rename(...args);
export const copyFile = (...args) => p().copyFile(...args);
export const mkdir = (...args) => p().mkdir(...args);
export const createReadStream = (...args) => impl.createReadStream(...args);
export const statSync = (...args) => impl.statSync(...args);
export const readFileSync = (...args) => impl.readFileSync(...args);

function ignorable(err, force) {
  return force && err?.code === 'ENOENT';
}

// fs.rm is implemented on top of the (possibly wrapped) lstat/readdir in some Node versions, which
// would walk into an .asar as if it were a directory. Walk with the raw primitives instead.
export async function rm(target, { recursive = false, force = false } = {}) {
  let st;
  try {
    st = await p().lstat(target);
  } catch (err) {
    if (ignorable(err, force)) return;
    throw err;
  }
  if (!st.isDirectory()) {
    try {
      await p().unlink(target);
    } catch (err) {
      if (!ignorable(err, force)) throw err;
    }
    return;
  }
  if (!recursive) {
    throw Object.assign(new Error(`Path is a directory: ${target}`), { code: 'ERR_FS_EISDIR' });
  }
  for (const name of await p().readdir(target)) {
    await rm(path.join(target, name), { recursive, force });
  }
  try {
    await p().rmdir(target);
  } catch (err) {
    if (!ignorable(err, force)) throw err;
  }
}

export function rmSync(target, { recursive = false, force = false } = {}) {
  let st;
  try {
    st = impl.lstatSync(target);
  } catch (err) {
    if (ignorable(err, force)) return;
    throw err;
  }
  if (!st.isDirectory()) {
    try {
      impl.unlinkSync(target);
    } catch (err) {
      if (!ignorable(err, force)) throw err;
    }
    return;
  }
  if (!recursive) {
    throw Object.assign(new Error(`Path is a directory: ${target}`), { code: 'ERR_FS_EISDIR' });
  }
  for (const name of impl.readdirSync(target)) {
    rmSync(path.join(target, name), { recursive, force });
  }
  try {
    impl.rmdirSync(target);
  } catch (err) {
    if (!ignorable(err, force)) throw err;
  }
}
