import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdtemp, readFile, readdir, rm, truncate, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { pathToFileURL } from 'node:url';
import { createAttachmentUploads } from '../clients/desktop/attachment-uploads.mjs';
import { CHUNK_RETRY_DELAYS_MS, attachmentByteLimit, attachmentKind, retryableChunkError, withChunkRetry } from '../clients/desktop/attachment-limits.mjs';
import { createAttachmentHandlers, createAttachmentMediaResolver } from '../clients/desktop/attachments.mjs';
import { setLocaleSource } from '../clients/desktop/i18n.mjs';

setLocaleSource(() => 'en');
const chunk = 4 * 1024 * 1024;
const unexpected = () => { throw new Error('Unexpected Host request for a local draft'); };

async function fixture(t, command = unexpected, onProgress, retryDelays) {
  const profile = await mkdtemp(path.join(tmpdir(), 'rokbot-attachment-'));
  t.after(() => rm(profile, { recursive: true, force: true }));
  const uploads = createAttachmentUploads({ profile, command, onProgress, ...(retryDelays ? { retryDelays } : {}) });
  const staging = path.join(profile, 'attachment-staging');
  const destination = path.join(profile, 'saved.txt');
  const errors = [];
  const attachments = createAttachmentHandlers({ ...uploads, command,
    chooseDestination: async () => destination, showDownloadError: async () => errors.push('download') });
  return { ...uploads.handlers, ...attachments, profile, staging, destination, errors };
}

test('picked and pasted drafts preview and save locally through both native paths and file URLs', async t => {
  const f = await fixture(t), filename = 'notes.txt';
  const sourcePath = path.join(f.profile, filename), bytes = Buffer.from('draft, not yet uploaded');
  await writeFile(sourcePath, bytes);
  for (const stage of [() => f.stageAttachmentBytes({ filename, bytes }), () => f.stageAttachmentPath({ filename, sourcePath })]) {
    const staged = await stage();
    assert.equal(staged.ok, true);
    const aliases = [staged.path, pathToFileURL(staged.path).href];
    if (process.platform === 'win32') aliases.push(staged.path.replaceAll('\\', '/'));
    for (const source of aliases) {
      assert.deepEqual(await f.readAttachmentText({ path: source }), { kind: 'text', text: bytes.toString(), bytes: bytes.length, truncated: false });
      assert.deepEqual(await f.readAttachmentBytes({ path: source, maxBytes: 1 }), { kind: 'too-large', size: bytes.length });
      assert.deepEqual(await f.readAttachmentBytes({ path: source }), { kind: 'bytes', bytes: Uint8Array.from(bytes), size: bytes.length });
      assert.equal(await f.downloadAttachment({ path: source, suggestedName: filename }), true);
      assert.deepEqual(await readFile(f.destination), bytes);
    }
    await f.discardStagedAttachment({ path: staged.path });
  }
  assert.deepEqual(f.errors, []);
  assert.deepEqual(await readdir(f.staging), []);
  assert.deepEqual(await readFile(sourcePath), bytes);
});

test('staging errors do not create a draft or change the picked file', async t => {
  const f = await fixture(t), filename = 'empty.txt';
  const sourcePath = path.join(f.profile, filename);
  await writeFile(sourcePath, '');
  assert.deepEqual(await f.stageAttachmentBytes({ filename, bytes: Buffer.alloc(0) }), { ok: false, reason: 'empty' });
  assert.deepEqual(await f.stageAttachmentPath({ filename, sourcePath }), { ok: false, reason: 'empty' });
  assert.deepEqual(await f.stageAttachmentPath({ filename, sourcePath: path.join(f.profile, 'missing') }), { ok: false, reason: 'failed' });
  assert.deepEqual(await f.stageAttachmentBytes({ filename: 'photo.png', bytes: Buffer.alloc(25 * 1024 * 1024 + 1) }), { ok: false, reason: 'too-large' });
  assert.deepEqual(await readdir(f.profile), [filename]);
});

async function sparse(dir, name, size) {
  const filename = path.join(dir, name);
  await writeFile(filename, '');
  await truncate(filename, size);
  return filename;
}

test('limits follow the Host store-sized rules: images 25 MiB, video 200 MiB, other files 250 MiB', async t => {
  const MiB = 1024 * 1024;
  for (const [name, kind, limit] of [['a.PNG', 'image', 25], ['a.heic', 'image', 25], ['a.svg', 'image', 25],
    ['a.mp4', 'video', 200], ['a.MOV', 'video', 200], ['a.webm', 'video', 200], ['a.ogv', 'video', 200],
    ['a.pdf', 'file', 250], ['a.zip', 'file', 250], ['a.mkv', 'file', 250], ['a.avi', 'file', 250], ['noext', 'file', 250], ['.png', 'file', 250]]) {
    assert.equal(attachmentKind(name), kind, name);
    assert.equal(attachmentByteLimit(name), limit * MiB, name);
  }
  const f = await fixture(t);
  const sources = await mkdtemp(path.join(tmpdir(), 'rokbot-attachment-src-'));
  t.after(() => rm(sources, { recursive: true, force: true }));
  for (const [name, size, reason] of [['big.pdf', 250 * MiB + 1, 'too-large'], ['clip.mp4', 200 * MiB + 1, 'too-large'], ['shot.jpg', 25 * MiB + 1, 'too-large']])
    assert.deepEqual(await f.stageAttachmentPath({ filename: name, sourcePath: await sparse(sources, name, size) }), { ok: false, reason }, name);
  const accepted = await f.stageAttachmentPath({ filename: 'doc.pdf', sourcePath: await sparse(sources, 'doc.pdf', 30 * MiB) });
  assert.equal(accepted.ok, true, 'a 30 MiB document is no longer refused at 25 MiB');
  await f.discardStagedAttachment({ path: accepted.path });
});

test('staged preview reads only its displayed prefix and never allocates oversized video bytes', async () => {
  const head = 6 * 1024 * 1024, sizes = { 'note.md': head + 8, 'long.mp4': 200 * 1024 * 1024 };
  const reads = [];
  const withStaged = (name, read) => read({ async read(buffer, start, length, offset) {
    reads.push({ name, length, offset }); buffer.fill(65, start, start + length); return { bytesRead: length };
  } }, sizes[name]);
  const f = createAttachmentHandlers({ command: unexpected, withStaged });
  assert.deepEqual(await f.readAttachmentBytes({ path: 'long.mp4' }), { kind: 'too-large', size: sizes['long.mp4'] });
  const media = createAttachmentMediaResolver({ command: unexpected, withStaged, nativeImage: {} });
  await assert.rejects(media({ source: 'long.mp4' }), /too large to preview/i);
  const text = await f.readAttachmentText({ path: 'note.md' });
  assert.equal(text.bytes, sizes['note.md']); assert.equal(text.text.length, head); assert.equal(text.truncated, true);
  const bytes = await f.readAttachmentBytes({ path: 'note.md' });
  assert.equal(bytes.size, sizes['note.md']); assert.equal(bytes.bytes.length, head);
  assert.deepEqual(reads, Array.from({ length: 2 }, () => ({ name: 'note.md', length: head, offset: 0 })));
});

test('slow uploads retain a deadline for each chunk and do not time out while making progress', async t => {
  let now = 0, elapsed = 70000;
  const deadlines = [];
  t.mock.method(AbortSignal, 'timeout', ms => {
    const controller = new AbortController(); deadlines.push({ end: now + ms, controller }); return controller.signal;
  });
  const f = await fixture(t, async (_method, args, signal) => {
    now += elapsed;
    for (const deadline of deadlines) if (deadline.end <= now) deadline.controller.abort();
    signal.throwIfAborted();
    return args.offset ? { committedPath: '/fixture/video' } : {};
  });
  const filename = 'slow.mp4', sourcePath = path.join(f.profile, filename);
  await writeFile(sourcePath, Buffer.alloc(chunk + 1, 3));
  const staged = await f.stageAttachmentPath({ filename, sourcePath });
  const args = { agentId: 'agent-a', paths: [staged.path], filenames: [filename] };
  assert.deepEqual(await f.commitStagedAttachments(args), ['/fixture/video']);
  elapsed = 121000;
  await assert.rejects(f.commitStagedAttachments({ ...args, agentId: 'agent-b' }), { name: 'AbortError' });
  await f.discardStagedAttachment({ path: staged.path });
});

test('the same draft has one commit across native path and URL aliases; discard forgets both', async t => {
  let calls = 0;
  const f = await fixture(t, async () => ({ committedPath: `/fixture/upload-${++calls}` }));
  const filename = 'item.txt', staged = await f.stageAttachmentBytes({ filename, bytes: Buffer.from('item') });
  const url = pathToFileURL(staged.path).href;
  const commit = source => f.commitStagedAttachments({ agentId: 'agent-a', paths: [source], filenames: [filename] });
  const [one, two] = await Promise.all([commit(url), commit(staged.path)]);
  assert.deepEqual(one, two);
  assert.equal(calls, 1);
  assert.deepEqual(await commit(url), one);
  await f.discardStagedAttachment({ path: staged.path });
  await assert.rejects(commit(url));
  assert.equal(calls, 1);
  assert.deepEqual(await readdir(f.staging), []);
});

test('invalid entries anywhere in a batch reject before uploading any of its drafts', async t => {
  let calls = 0;
  const f = await fixture(t, async () => { calls++; return { committedPath: '/fixture/item' }; });
  const filename = 'item.txt', staged = await f.stageAttachmentBytes({ filename, bytes: Buffer.from('item') });
  const paths = Array(2); paths[0] = staged.path;
  const filenames = Array(2); filenames[0] = filename;
  await assert.rejects(f.commitStagedAttachments({ agentId: 'agent-a', paths, filenames: [filename, filename] }), /Invalid attachment upload/);
  await assert.rejects(f.commitStagedAttachments({ agentId: 'agent-a', paths: [staged.path, staged.path], filenames }), /Invalid attachment upload/);
  assert.equal(calls, 0);
  await f.discardStagedAttachment({ path: staged.path });
});

test('an unacknowledged final chunk never reports completion and a retry keeps the original bytes', async t => {
  const bytes = Buffer.alloc(chunk + 23, 65), received = [], progress = [];
  let acknowledge = false;
  const f = await fixture(t, async (method, args) => {
    assert.equal(method, 'uploadAttachmentChunk');
    const part = Buffer.from(args.bytesBase64, 'base64');
    received.push({ id: args.uploadId, offset: args.offset, length: part.length });
    assert.deepEqual(part, bytes.subarray(args.offset, args.offset + part.length));
    return acknowledge && args.offset + part.length === args.totalSize ? { committedPath: '/fixture/final' } : {};
  }, value => progress.push(value.fraction));
  const filename = 'retry.bin', staged = await f.stageAttachmentBytes({ filename, bytes });
  const args = { agentId: 'agent-a', paths: [staged.path], filenames: [filename], progressKey: 'progress' };
  await assert.rejects(f.commitStagedAttachments(args));
  assert.ok(progress.every(fraction => fraction < 1), 'a failed commit must not show 100%');
  acknowledge = true;
  assert.deepEqual(await f.commitStagedAttachments(args), ['/fixture/final']);
  assert.equal(progress.at(-1), 1);
  assert.deepEqual(received.map(({ offset }) => offset), [0, chunk, 0, chunk]);
  assert.notEqual(received[0].id, received[2].id);
  await f.discardStagedAttachment({ path: staged.path });
  assert.deepEqual(await readdir(f.staging), []);
});

const httpError = (status, message = `HTTP ${status}`) => Object.assign(new Error(message), { httpStatus: status });
const NO_WAIT = [0, 0, 0];

async function stagedUpload(t, command, bytes = Buffer.alloc(chunk + 23, 7), filename = 'report.pdf') {
  const f = await fixture(t, command, undefined, NO_WAIT);
  const staged = await f.stageAttachmentBytes({ filename, bytes });
  t.after(() => f.discardStagedAttachment({ path: staged.path }));
  return { f, bytes, args: { agentId: 'agent-a', paths: [staged.path], filenames: [filename] } };
}

test('every chunk asks the Host for store-sized limits', async t => {
  const seen = [];
  const { f, args } = await stagedUpload(t, async (_method, request) => {
    seen.push(request);
    return request.offset + Buffer.from(request.bytesBase64, 'base64').length === request.totalSize ? { committedPath: '/fixture/doc' } : {};
  });
  assert.deepEqual(await f.commitStagedAttachments(args), ['/fixture/doc']);
  assert.equal(seen.length, 2);
  assert.ok(seen.every(request => request.storeSized === true), 'storeSized: true on every chunk');
});

test('a chunk that fails on the network, a timeout or a 5xx is sent again with the same bytes and offset', async t => {
  const failures = [new TypeError('fetch failed'), new DOMException('Timed out', 'TimeoutError'), httpError(503), httpError(502, 'Host 响应中断')];
  const received = [];
  const { f, bytes, args } = await stagedUpload(t, async (_method, request) => {
    const part = Buffer.from(request.bytesBase64, 'base64');
    received.push({ id: request.uploadId, offset: request.offset, part });
    if (request.offset === chunk && failures.length > 0) throw failures.shift();
    if (request.offset === 0 && received.length === 1) throw failures.shift();
    return request.offset + part.length === request.totalSize ? { committedPath: '/fixture/retried' } : {};
  });
  assert.deepEqual(await f.commitStagedAttachments(args), ['/fixture/retried']);
  assert.deepEqual(received.map(({ offset }) => offset), [0, 0, chunk, chunk, chunk, chunk]);
  assert.equal(new Set(received.map(({ id }) => id)).size, 1, 'retries stay in one upload');
  for (const { offset, part } of received) assert.deepEqual(part, bytes.subarray(offset, offset + part.length));
});

test('a chunk is retried at most three times before the upload fails', async t => {
  let calls = 0;
  const { f, args } = await stagedUpload(t, async () => { calls++; throw httpError(502); });
  await assert.rejects(f.commitStagedAttachments(args), { httpStatus: 502 });
  assert.equal(calls, 4, 'one attempt and three retries');
});

test('4xx answers and the Host\'s attachment refusals are not retried', async t => {
  for (const error of [httpError(400), httpError(401, 'unauthorized'), httpError(413), httpError(409),
    httpError(500, 'Attachment exceeds 262144000 bytes.'), httpError(500, 'Attachment chunk lies outside the upload.')]) {
    let calls = 0;
    const { f, args } = await stagedUpload(t, async () => { calls++; throw error; });
    await assert.rejects(f.commitStagedAttachments(args), error);
    assert.equal(calls, 1, error.message);
  }
});

test('retries wait 1 s, 2 s, then 4 s, and cancellation stops them at once', async t => {
  assert.deepEqual(CHUNK_RETRY_DELAYS_MS, [1000, 2000, 4000]);
  const waits = [];
  let attempts = 0;
  await assert.rejects(withChunkRetry(async () => { attempts++; throw new TypeError('fetch failed'); },
    { wait: async ms => { waits.push(ms); } }), TypeError);
  assert.deepEqual(waits, [1000, 2000, 4000]);
  assert.equal(attempts, 4);
  assert.equal(retryableChunkError(Object.assign(new Error('socket'), { code: 'ECONNRESET' })), true);
  assert.equal(retryableChunkError(new DOMException('cancelled', 'AbortError')), false);

  // Discarding the draft during a long backoff ends the commit without another attempt.
  let calls = 0;
  const failed = Promise.withResolvers();
  const f = await fixture(t, async () => { calls++; failed.resolve(); throw httpError(503); }, undefined, [60000, 60000, 60000]);
  const staged = await f.stageAttachmentBytes({ filename: 'slow.pdf', bytes: Buffer.from('slow') });
  const commit = f.commitStagedAttachments({ agentId: 'agent-a', paths: [staged.path], filenames: ['slow.pdf'] });
  const outcome = commit.then(() => 'committed', error => error.name);
  await failed.promise;
  const started = Date.now();
  await f.discardStagedAttachment({ path: staged.path });
  assert.equal(await outcome, 'AbortError');
  assert.ok(Date.now() - started < 5000, 'no wait for the backoff');
  assert.equal(calls, 1);
});

test('discard cancels an in-flight commit before removing its file, including repeated discard', async t => {
  let signal;
  const started = Promise.withResolvers(), reply = Promise.withResolvers();
  const f = await fixture(t, async (_method, _args, requestSignal) => {
    signal = requestSignal; started.resolve();
    signal.addEventListener('abort', () => reply.reject(signal.reason), { once: true });
    return reply.promise;
  });
  const filename = 'draft.txt', staged = await f.stageAttachmentBytes({ filename, bytes: Buffer.from('draft') });
  const args = { agentId: 'agent-a', paths: [staged.path], filenames: [filename] };
  const commit = f.commitStagedAttachments(args);
  const outcome = commit.then(() => 'committed', () => 'cancelled');
  await started.promise;
  const discards = [staged.path, pathToFileURL(staged.path).href].map(source => f.discardStagedAttachment({ path: source }));
  const aborted = signal.aborted;
  reply.resolve({ committedPath: '/fixture/stale' });
  await Promise.all(discards);
  assert.equal(await outcome, 'cancelled');
  assert.equal(aborted, true);
  await assert.rejects(f.commitStagedAttachments(args));
  assert.deepEqual(await readdir(f.staging), []);
});

test('a remote chunk failure preserves the destination and removes the partial download', async t => {
  const bytes = Buffer.alloc(chunk, 49);
  const f = await fixture(t, async (_method, { offset, length }) => {
    if (offset === chunk) throw new Error('fixture interruption');
    return { totalSize: chunk + 1, bytesBase64: length ? bytes.toString('base64') : '' };
  });
  await writeFile(f.destination, 'previous contents');
  assert.equal(await f.downloadAttachment({ path: 'file:///fixture/report.txt' }), false);
  assert.deepEqual(f.errors, ['download']);
  assert.equal(await readFile(f.destination, 'utf8'), 'previous contents');
  assert.deepEqual(await readdir(f.profile), [path.basename(f.destination)]);
});

test('Host video and audio attachments play from a seekable local file URL, not the image reader', async t => {
  const mediaDir = await mkdtemp(path.join(tmpdir(), 'rokbot-media-'));
  t.after(() => rm(mediaDir, { recursive: true, force: true }));
  const video = Buffer.concat([Buffer.from('000000206674797069736f6d', 'hex'), Buffer.alloc(chunk + 1234, 7)]);
  const audio = Buffer.from('ID3 fixture audio');
  const files = { '/data/agents/a/attachments/clip.mp4': [video, 'video/mp4'], '/data/agents/a/attachments/voice.mp3': [audio, 'audio/mpeg'] };
  const calls = [];
  const command = async (method, args) => {
    calls.push([method, args]);
    assert.equal(method, 'readAttachmentChunk', 'video and audio must not go through readAttachmentImage');
    const [bytes, mime] = files[args.path];
    return { totalSize: bytes.length, mime, resolvedName: path.basename(args.path),
      bytesBase64: bytes.subarray(args.offset, args.offset + Math.min(args.length, chunk)).toString('base64') };
  };
  const media = createAttachmentMediaResolver({ command, withStaged: async () => null, nativeImage: {}, mediaDir });
  const source = 'file:///data/agents/a/attachments/clip.mp4';
  const [first, second] = await Promise.all([media({ source, rendition: 'preview' }), media({ source })]);
  assert.deepEqual(first, second);
  assert.equal(first.kind, 'video');
  assert.equal(first.width, null);
  assert.match(first.src, /^file:\/\/.*\.mp4$/);
  assert.deepEqual(await readFile(new URL(first.src)), video);
  const reads = calls.filter(([, args]) => args.path.endsWith('clip.mp4'));
  assert.ok(reads.every(([, args]) => args.videoPlayback === true));
  assert.equal(reads.filter(([, args]) => args.length > 0).length, 2, 'concurrent renders share one copy');
  calls.length = 0;
  assert.deepEqual(await media({ source }), first);
  assert.deepEqual(calls.map(([, args]) => args.length), [0], 'a cached copy is reused after a size probe');

  const sound = await media({ source: 'file:///data/agents/a/attachments/voice.mp3' });
  assert.equal(sound.kind, 'audio');
  assert.deepEqual(await readFile(new URL(sound.src)), audio);
  assert.ok(calls.filter(([, args]) => args.path.endsWith('voice.mp3')).every(([, args]) => args.videoPlayback === undefined));
  assert.ok((await readdir(mediaDir)).every(name => !name.endsWith('.part')));
});

test('a Host video that changes or is missing while copying leaves no playable file behind', async t => {
  const mediaDir = await mkdtemp(path.join(tmpdir(), 'rokbot-media-'));
  t.after(() => rm(mediaDir, { recursive: true, force: true }));
  const media = createAttachmentMediaResolver({ withStaged: async () => null, nativeImage: {}, mediaDir,
    command: async (_method, { offset, length }) => ({ totalSize: offset ? chunk + 2 : chunk + 1, mime: 'video/mp4',
      bytesBase64: Buffer.alloc(Math.min(length, chunk), 1).toString('base64') }) });
  await assert.rejects(media({ source: 'file:///data/agents/a/attachments/clip.mp4' }), /changed/i);
  assert.deepEqual(await readdir(mediaDir), []);
  const missing = createAttachmentMediaResolver({ command: async () => null, withStaged: async () => null, nativeImage: {}, mediaDir });
  await assert.rejects(missing({ source: 'file:///data/agents/a/attachments/gone.webm' }), /not found/i);
});
