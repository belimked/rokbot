// The worker side of transcript-reader.mjs: one read, one answer, then the thread ends.
import { parentPort, workerData } from 'node:worker_threads';
import { readConversationsSync } from './transcript-reader.mjs';

try {
  parentPort.postMessage({ ok: true, value: readConversationsSync(workerData) });
} catch (error) {
  // Only the kind of failure goes back: never a path's contents.
  parentPort.postMessage({ ok: false, error: String(error?.code ?? error?.name ?? 'read failed').slice(0, 80) });
}
