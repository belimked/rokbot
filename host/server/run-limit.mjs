// Host Admin > Tasks & interaction: how many Bots work at the same time (host/runtime/run-limit.mjs).
import { join } from 'node:path';
import { DEFAULT_RUN_LIMIT, MAX_RUN_LIMIT, normalizeRunLimit } from '../runtime/run-limit.mjs';
import { check, jsonBody, sendJson } from './security.mjs';
import { readJson, writePrivate } from './storage.mjs';

export function createRunLimitApi({ dataDir, hostCall }) {
  const path = join(dataDir, 'run-limit.json');
  const rpc = action => hostCall('localApplicationRpc', { action });
  const view = async () => {
    const live = await rpc('rokbot.run-limit.status').catch(() => null);
    return { ok: true, ...normalizeRunLimit(await readJson(path, null)), default: DEFAULT_RUN_LIMIT, max: MAX_RUN_LIMIT,
      running: live?.running ?? null, paused: live?.paused ?? 0, queue: Array.isArray(live?.queue) ? live.queue : [] };
  };
  /** <prefix>/run-limit (GET, PUT); the caller authorizes. */
  handle.room = async () => ({ room: roomOf(normalizeRunLimit(await readJson(path, null)), await rpc('rokbot.run-limit.status').catch(() => null)) });
  return handle;
  async function handle({ request, response, path: url, prefix }) {
    if (url !== `${prefix}/run-limit`) return false;
    if (request.method === 'GET') return sendJson(response, 200, await view());
    if (request.method !== 'PUT') return false;
    const body = await jsonBody(request, 4096), limit = Number(body?.limit);
    check(Number.isInteger(limit) && limit >= 1 && limit <= MAX_RUN_LIMIT, 400, `同时执行的任务数必须是 1–${MAX_RUN_LIMIT} 的整数`);
    await writePrivate(path, JSON.stringify({ version: 1, enabled: body.enabled !== false, limit }));
    await rpc('rokbot.run-limit.reload').catch(() => {});
    return sendJson(response, 200, await view());
  }
}

/**
 * What users are told instead of numbers: 'free' when a task given now starts at once, 'queue' when
 * it waits for another to finish, 'unknown' when the runtime did not answer.
 */
export function roomOf(settings, live) {
  if (!settings.enabled) return 'free';
  if (!live || !Number.isFinite(live.running)) return 'unknown';
  return live.running < settings.limit && !(Array.isArray(live.queue) && live.queue.length) ? 'free' : 'queue';
}
