import assert from 'node:assert/strict';
import cp from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import test from 'node:test';
import { fileURLToPath } from 'node:url';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const SRC = path.join(ROOT, 'companion/src/main/java/dev/rokbot/nativeapp');
const read = name => fs.readFileSync(path.join(SRC, name), 'utf8');

test('Companion share uploads use store-sized limits and retry one chunk at a time', () => {
  const api = read('HostApiClient.java');
  assert.match(api, /REGULAR_FILE_LIMIT = 250L \* 1024 \* 1024/);
  assert.match(api, /IMAGE_FILE_LIMIT = 25L \* 1024 \* 1024/);
  assert.match(api, /VIDEO_FILE_LIMIT = 200L \* 1024 \* 1024/);
  assert.match(api, /CHUNK_RETRY_DELAYS_MS = \{1000L, 2000L, 4000L\}/);
  assert.match(api, /chunk\.put\("storeSized", true\)/, 'chunk uploads ask for store-sized limits');
  // The chunk JSON (bytes, offset) is built once, then the same object is resent by the retry loop.
  const upload = api.slice(api.indexOf('public static String uploadAttachmentChunked'), api.indexOf('public static String fetchAttachmentDataUrl'));
  assert.ok(upload.indexOf('chunk.put("bytesBase64", b64)') < upload.indexOf('postChunkWithRetry('));
  assert.match(upload, /postChunkWithRetry\(\s*\(\) -> requireJsonObject\(authedPost\(context, "\/api\/uploadAttachmentChunk", chunk, 120000\)\),\s*CHUNK_RETRY_DELAYS_MS\)/);
  assert.match(api, /while \(offset < READ_ALL_LIMIT\)/, 'whole-file reads stay capped at 25 MiB');

  const share = read('ShareTargetActivity.java');
  assert.doesNotMatch(share, /128L \* 1024L \* 1024L/, 'the unknown-size spool follows the per-kind limit');
  assert.match(share, /long maxBytes = HostApiClient\.attachmentByteLimit\(fname\);/);
});

test('Companion upload policy (JVM): limits by kind, retryable errors, 3 retries, no retry for 4xx', () => {
  const sdkRoot = [process.env.ANDROID_HOME, process.env.ANDROID_SDK_ROOT]
    .find(d => d && fs.existsSync(path.join(d, 'platforms/android-36/android.jar')));
  const javacBin = [process.env.JAVA_HOME && path.join(process.env.JAVA_HOME, 'bin/javac'), 'javac'].filter(Boolean)
    .find(bin => { try { return cp.spawnSync(bin, ['--release', '17', '-version']).status === 0; } catch { return false; } });
  assert.ok(sdkRoot && javacBin, 'Android SDK and JDK 17+ required for JVM verification');
  const javaBin = javacBin.endsWith('javac') ? javacBin.slice(0, -1) : 'java';
  const androidJar = path.join(sdkRoot, 'platforms/android-36/android.jar');

  const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'rokbot-upload-jvm-'));
  try {
    const out = path.join(tmp, 'classes');
    fs.mkdirSync(out, { recursive: true });
    const files = [];
    const walk = dir => {
      for (const ent of fs.readdirSync(dir, { withFileTypes: true })) {
        const full = path.join(dir, ent.name);
        if (ent.isDirectory()) walk(full);
        else if (ent.name.endsWith('.java')) files.push(full);
      }
    };
    walk(path.join(ROOT, 'companion/compile-stubs/src/main/java'));
    walk(path.join(ROOT, 'companion/src/main/java'));
    const harnessDir = path.join(tmp, 'src/dev/rokbot/nativeapp');
    fs.mkdirSync(harnessDir, { recursive: true });
    const harness = path.join(harnessDir, 'UploadPolicyHarness.java');
    fs.writeFileSync(harness, `package dev.rokbot.nativeapp;

import java.io.IOException;
import java.util.concurrent.atomic.AtomicInteger;

public class UploadPolicyHarness {
    static void check(boolean c, String m) { if (!c) throw new AssertionError(m); }
    static final long MiB = 1024L * 1024L;
    static final long[] NO_WAIT = {0L, 0L, 0L};

    interface Failure { Exception make(); }

    static int attempts(Failure failure, int failTimes, boolean expectSuccess) throws Exception {
        AtomicInteger calls = new AtomicInteger();
        try {
            HostApiClient.postChunkWithRetry(() -> {
                if (calls.incrementAndGet() <= failTimes) throw failure.make();
                return null;
            }, NO_WAIT);
            check(expectSuccess, "expected failure after " + calls.get() + " attempts");
        } catch (AssertionError e) {
            throw e;
        } catch (Exception e) {
            check(!expectSuccess, "unexpected failure: " + e);
        }
        return calls.get();
    }

    public static void main(String[] a) throws Exception {
        check(HostApiClient.attachmentByteLimit("report.pdf") == 250 * MiB, "documents 250 MiB");
        check(HostApiClient.attachmentByteLimit("archive.ZIP") == 250 * MiB, "archives 250 MiB");
        check(HostApiClient.attachmentByteLimit("movie.mkv") == 250 * MiB, "mkv is a regular file for the Host");
        check(HostApiClient.attachmentByteLimit("noext") == 250 * MiB, "no extension 250 MiB");
        check(HostApiClient.attachmentByteLimit("photo.JPG") == 25 * MiB, "images 25 MiB");
        check(HostApiClient.attachmentByteLimit("photo.heic") == 25 * MiB, "heic 25 MiB");
        check(HostApiClient.attachmentByteLimit("clip.mp4") == 200 * MiB, "video 200 MiB");
        check(HostApiClient.attachmentByteLimit("clip.MOV") == 200 * MiB, "mov 200 MiB");
        check(HostApiClient.attachmentByteLimit(".png") == 250 * MiB, "dot file has no extension");

        check(HostApiClient.isRetryableChunkError(new IOException("Connection reset")), "network error");
        check(HostApiClient.isRetryableChunkError(new java.net.SocketTimeoutException("Read timed out")), "timeout");
        check(HostApiClient.isRetryableChunkError(new HostApiClient.ApiException(502, "Host \u54cd\u5e94\u4e2d\u65ad")), "502");
        check(HostApiClient.isRetryableChunkError(new HostApiClient.ApiException(503, "busy")), "503");
        check(!HostApiClient.isRetryableChunkError(new HostApiClient.ApiException(400, "bad")), "400");
        check(!HostApiClient.isRetryableChunkError(new HostApiClient.ApiException(413, "too large")), "413");
        check(!HostApiClient.isRetryableChunkError(new HostApiClient.ApiException(401, "unauthorized")), "401");
        check(!HostApiClient.isRetryableChunkError(new HostApiClient.ApiException(500, "Attachment exceeds 262144000 bytes.")), "Host refusal");
        check(!HostApiClient.isRetryableChunkError(new java.io.InterruptedIOException("cancelled")), "interrupted");
        check(!HostApiClient.isRetryableChunkError(new IllegalStateException("bug")), "programming error");

        check(attempts(() -> new IOException("reset"), 2, true) == 3, "succeeds on the third attempt");
        check(attempts(() -> new HostApiClient.ApiException(503, "busy"), 3, true) == 4, "succeeds after three retries");
        check(attempts(() -> new HostApiClient.ApiException(502, "down"), 99, false) == 4, "gives up after three retries");
        check(attempts(() -> new HostApiClient.ApiException(413, "too large"), 99, false) == 1, "4xx is not retried");
        check(attempts(() -> new HostApiClient.ApiException(500, "Attachment exceeds 1 bytes."), 99, false) == 1, "refusal is not retried");

        long[] delays = HostApiClient.CHUNK_RETRY_DELAYS_MS;
        check(delays.length == 3 && delays[0] == 1000L && delays[1] == 2000L && delays[2] == 4000L, "1 s, 2 s, 4 s");

        // Interrupting the upload thread ends a backoff at once.
        Thread.currentThread().interrupt();
        AtomicInteger calls = new AtomicInteger();
        long started = System.nanoTime();
        try {
            HostApiClient.postChunkWithRetry(() -> { calls.incrementAndGet(); return null; }, new long[] {60000L});
            check(false, "an interrupted upload must not send");
        } catch (InterruptedException expected) {
            Thread.interrupted();
        }
        check(calls.get() == 0, "no request after interruption");
        Thread worker = new Thread(() -> {
            try {
                HostApiClient.postChunkWithRetry(() -> { calls.incrementAndGet(); throw new IOException("reset"); }, new long[] {60000L});
            } catch (Exception ignored) {}
        });
        worker.start();
        while (calls.get() == 0) Thread.sleep(5);
        worker.interrupt();
        worker.join(5000);
        check(!worker.isAlive() && calls.get() == 1, "interrupt during backoff stops without another attempt");
        check(System.nanoTime() - started < 5_000_000_000L, "no wait for the backoff");
        System.out.println("UPLOAD_POLICY_OK");
    }
}
`);
    cp.execFileSync(javacBin, ['--release', '17', '-encoding', 'UTF-8', '-cp', androidJar, '-d', out, ...files, harness], { stdio: 'pipe' });
    const res = cp.execFileSync(javaBin, ['-cp', `${out}:${androidJar}`, 'dev.rokbot.nativeapp.UploadPolicyHarness'], { encoding: 'utf8' });
    assert.ok(res.includes('UPLOAD_POLICY_OK'), res);
  } finally {
    fs.rmSync(tmp, { recursive: true, force: true });
  }
});
