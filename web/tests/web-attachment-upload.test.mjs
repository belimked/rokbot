import assert from 'node:assert/strict';
import { cp, mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import path from 'node:path';
import test from 'node:test';
import { fileURLToPath, pathToFileURL } from 'node:url';

const repo = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../..');
const CHUNK = 4 * 1024 * 1024;
const MiB = 1024 * 1024;
const NO_WAIT = [0, 0, 0];

/** web/client as the bundle lays it out: the shared desktop helpers under ./desktop. */
async function loadWebServices(t) {
  const stage = await mkdtemp(path.join(tmpdir(), 'rokbot-web-upload-'));
  t.after(() => rm(stage, { recursive: true, force: true }));
  await cp(path.join(repo, 'web/client'), path.join(stage, 'client'), { recursive: true });
  await cp(path.join(repo, 'mac/clients/desktop'), path.join(stage, 'client/desktop'), { recursive: true });
  return await import(pathToFileURL(path.join(stage, 'client/services.js')).href);
}

/** A picked file that records which ranges are read and refuses to be read whole. */
class PickedFile extends Blob {
  constructor(parts, reads, fakeSize) {
    super(parts);
    this.reads = reads;
    this.fakeSize = fakeSize;
  }
  get size() { return this.fakeSize ?? super.size; }
  slice(start, end, type) { this.reads?.push([start, end]); return super.slice(start, end, type); }
  arrayBuffer() { throw new Error('a picked file is never read whole'); }
}

const httpError = (status, message = `HTTP ${status}`) => Object.assign(new Error(message), { httpStatus: status });

async function setup(t, command, retryDelays = NO_WAIT) {
  const { createAttachments, createStaging } = await loadWebServices(t);
  const staging = createStaging();
  const attachments = createAttachments({ command, staging, onProgress: () => {}, retryDelays });
  return { staging, attachments };
}

async function pick(staging, attachments, file, filename) {
  const sourcePath = staging.pathForFile(file);
  assert.match(sourcePath, /^\/rokbot-web-picked\//);
  const staged = await attachments.stageAttachmentPath({ filename, sourcePath });
  assert.equal(staged.ok, true);
  return staged.path;
}

test('a picked file is staged by placeholder path and uploaded in Blob.slice() chunks with storeSized', async t => {
  const bytes = Buffer.alloc(CHUNK + 99, 5);
  const seen = [];
  const { staging, attachments } = await setup(t, async (method, args) => {
    assert.equal(method, 'uploadAttachmentChunk');
    const part = Buffer.from(args.bytesBase64, 'base64');
    assert.deepEqual(part, bytes.subarray(args.offset, args.offset + part.length));
    seen.push(args);
    return args.offset + part.length === args.totalSize ? { committedPath: '/fixture/doc.pdf' } : {};
  });
  const reads = [];
  const file = new PickedFile([bytes], reads);
  const draft = await pick(staging, attachments, file, 'doc.pdf');
  assert.deepEqual(await attachments.commitStagedAttachments({ agentId: 'agent-a', paths: [draft], filenames: ['doc.pdf'] }), ['/fixture/doc.pdf']);
  assert.deepEqual(seen.map(args => [args.offset, args.totalSize, args.storeSized]), [[0, bytes.length, true], [CHUNK, bytes.length, true]]);
  assert.deepEqual(reads, [[0, CHUNK], [CHUNK, bytes.length]], 'one slice per chunk');

  // Previews read only their prefix.
  reads.length = 0;
  const text = await attachments.readAttachmentText({ path: draft });
  assert.equal(text.bytes, bytes.length);
  assert.equal(text.truncated, false);
  assert.deepEqual(reads, [[0, bytes.length]], "the text preview reads its 6 MiB prefix (here the whole small file)");
});

test('placeholders are single-use, only name Blobs, and unknown paths are refused', async t => {
  const { staging, attachments } = await setup(t, async () => { throw new Error('unexpected upload'); });
  assert.equal(staging.pathForFile('not a file'), '');
  assert.equal(staging.pathForFile(null), '');
  const file = new Blob(['hello']);
  const sourcePath = staging.pathForFile(file);
  assert.equal(staging.pathForFile(file), sourcePath, 'the same File keeps its placeholder until staged');
  assert.equal((await attachments.stageAttachmentPath({ filename: 'a.txt', sourcePath })).ok, true);
  assert.deepEqual(await attachments.stageAttachmentPath({ filename: 'a.txt', sourcePath }), { ok: false, reason: 'failed' });
  assert.deepEqual(await attachments.stageAttachmentPath({ filename: 'a.txt', sourcePath: '/etc/passwd' }), { ok: false, reason: 'failed' });
  assert.deepEqual(await attachments.stageAttachmentPath({ filename: '../a.txt', sourcePath: staging.pathForFile(new Blob(['x'])) }), { ok: false, reason: 'failed' });
});

test('Web limits: images 25 MiB, video 200 MiB, other files 250 MiB', async t => {
  const { staging, attachments } = await setup(t, async () => ({}));
  const stage = (filename, size) => attachments.stageAttachmentPath({ filename, sourcePath: staging.pathForFile(new PickedFile([], null, size)) });
  assert.equal((await stage('doc.pdf', 30 * MiB)).ok, true);
  assert.equal((await stage('doc.pdf', 250 * MiB)).ok, true);
  assert.deepEqual(await stage('doc.pdf', 250 * MiB + 1), { ok: false, reason: 'too-large' });
  assert.equal((await stage('movie.mkv', 210 * MiB)).ok, true, 'the Host counts .mkv as a regular file');
  assert.deepEqual(await stage('clip.mp4', 200 * MiB + 1), { ok: false, reason: 'too-large' });
  assert.deepEqual(await stage('photo.jpg', 25 * MiB + 1), { ok: false, reason: 'too-large' });
  assert.deepEqual(await stage('empty.txt', 0), { ok: false, reason: 'empty' });
  // Pasted bytes still work and follow the same limits.
  assert.equal((await attachments.stageAttachmentBytes({ filename: 'note.txt', bytes: new Uint8Array([1, 2]) })).ok, true);
  assert.deepEqual(await attachments.stageAttachmentBytes({ filename: 'shot.png', bytes: new Uint8Array(25 * MiB + 1) }), { ok: false, reason: 'too-large' });
});

test('Web retries a failed chunk with the same bytes and offset, at most three times', async t => {
  const bytes = Buffer.alloc(CHUNK + 7, 9);
  const failures = [new TypeError('Failed to fetch'), new DOMException('Timed out', 'TimeoutError'), httpError(504)];
  const received = [];
  const { staging, attachments } = await setup(t, async (_method, args) => {
    const part = Buffer.from(args.bytesBase64, 'base64');
    received.push([args.uploadId, args.offset, part]);
    if (args.offset === CHUNK && failures.length) throw failures.shift();
    return args.offset + part.length === args.totalSize ? { committedPath: '/fixture/ok' } : {};
  });
  const draft = await pick(staging, attachments, new PickedFile([bytes], []), 'data.csv');
  const commit = { agentId: 'agent-a', paths: [draft], filenames: ['data.csv'] };
  assert.deepEqual(await attachments.commitStagedAttachments(commit), ['/fixture/ok']);
  assert.deepEqual(received.map(([, offset]) => offset), [0, CHUNK, CHUNK, CHUNK, CHUNK]);
  assert.equal(new Set(received.map(([id]) => id)).size, 1);
  for (const [, offset, part] of received) assert.deepEqual(part, bytes.subarray(offset, offset + part.length));

  let calls = 0;
  const failing = await setup(t, async () => { calls++; throw httpError(503); });
  const other = await pick(failing.staging, failing.attachments, new Blob(['abc']), 'a.txt');
  await assert.rejects(failing.attachments.commitStagedAttachments({ agentId: 'agent-a', paths: [other], filenames: ['a.txt'] }), { httpStatus: 503 });
  assert.equal(calls, 4, 'one attempt and three retries');
});

test('Web does not retry 4xx or the Host\'s attachment refusals, and cancellation stops a backoff', async t => {
  for (const error of [httpError(400), httpError(403), httpError(413), httpError(500, 'Attachment exceeds 262144000 bytes.')]) {
    let calls = 0;
    const { staging, attachments } = await setup(t, async () => { calls++; throw error; });
    const draft = await pick(staging, attachments, new Blob(['abc']), 'a.txt');
    await assert.rejects(attachments.commitStagedAttachments({ agentId: 'agent-a', paths: [draft], filenames: ['a.txt'] }), error);
    assert.equal(calls, 1, error.message);
  }

  let calls = 0;
  const failed = Promise.withResolvers();
  const { staging, attachments } = await setup(t, async () => { calls++; failed.resolve(); throw httpError(502); }, [60000, 60000, 60000]);
  const draft = await pick(staging, attachments, new Blob(['abc']), 'a.txt');
  const outcome = attachments.commitStagedAttachments({ agentId: 'agent-a', paths: [draft], filenames: ['a.txt'] })
    .then(() => 'committed', error => error.name);
  await failed.promise;
  const started = Date.now();
  await attachments.discardStagedAttachment({ path: draft });
  assert.equal(await outcome, 'AbortError');
  assert.ok(Date.now() - started < 5000);
  assert.equal(calls, 1);
});
