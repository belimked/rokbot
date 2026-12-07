/**
 * Per-bot execution box router, no-box execution adapter, and unavailable-box guard.
 *
 * Replaces the single global process.env execution channel with per-bot resolution backed by
 * `BoxRegistry`. Guarantees:
 * - A bot bound to `executionBoxId: 'none'` runs shell commands on the local Host without a box,
 *   and fails explicitly with `E_NO_BOX` for desktop, browser, VNC, or remote-box-only operations
 *   (NEVER silently falling back to the default box).
 * - A bot bound to a specific box ID whose box was deleted, disabled, or marked unavailable fails
 *   explicitly with `E_BOX_UNAVAILABLE` naming that box and its status (NEVER silently switching
 *   to another box).
 * - Each box connection carries its own endpoint, auth token, and optional edgeCookie without
 *   mutating `process.env`.
 */
import { execFile } from 'node:child_process';
import {
  BOX_PROVIDER_CODES,
  BoxProviderError,
  redactBoxSecrets,
} from './box-provider.mjs';

function makeBoxError(code, message, { status, boxId, boxName, boxStatus, capability, FeatureUnsupportedError } = {}) {
  const err = FeatureUnsupportedError
    ? new FeatureUnsupportedError(code, message)
    : new BoxProviderError(code, message, { status });
  err.code = code;
  if (err.errorKind === undefined) err.errorKind = code;
  if (status !== undefined) err.status = status;
  if (boxId !== undefined) err.boxId = boxId;
  if (boxName !== undefined) err.boxName = boxName;
  if (boxStatus !== undefined) err.boxStatus = boxStatus;
  if (capability !== undefined) err.capability = capability;
  return err;
}

export function createNoBoxError(botId, capability = 'box execution', { FeatureUnsupportedError } = {}) {
  return makeBoxError(
    BOX_PROVIDER_CODES.NO_BOX,
    `Bot "${botId}" is configured in no-box mode (executionBoxId="none") and cannot use ${capability}. Bind a box to this bot first.`,
    { status: 400, capability, FeatureUnsupportedError },
  );
}

export function createBoxUnavailableError({ botId, boxId, boxName, boxStatus, reason, FeatureUnsupportedError } = {}) {
  const label = boxName ? `"${boxName}" (${boxId})` : `"${boxId ?? 'default'}"`;
  const msg = reason || `Bound box ${label} for bot "${botId}" is unavailable (status: ${boxStatus ?? 'unknown'}). Refusing to fall back to another box.`;
  return makeBoxError(BOX_PROVIDER_CODES.BOX_UNAVAILABLE, msg, {
    status: 503,
    boxId,
    boxName,
    boxStatus,
    FeatureUnsupportedError,
  });
}

/** Execute a command locally on the Host machine (used when executionBoxId === 'none'). */
export function execLocalCommand(command, { cwd = process.cwd(), timeoutMs = 30_000, env = process.env } = {}) {
  return new Promise((resolveExec, rejectExec) => {
    if (typeof command !== 'string' || !command.trim()) {
      return rejectExec(new BoxProviderError(BOX_PROVIDER_CODES.INVALID_CONFIG, 'Command must be a non-empty string', { status: 400 }));
    }
    const shell = process.platform === 'win32' ? 'cmd.exe' : '/bin/sh';
    const args = process.platform === 'win32' ? ['/d', '/s', '/c', command] : ['-c', command];
    execFile(shell, args, { cwd, timeout: timeoutMs, maxBuffer: 4 * 1024 * 1024, env }, (error, stdout, stderr) => {
      if (error && typeof error.code !== 'number') {
        if (error.killed) {
          return rejectExec(new BoxProviderError(BOX_PROVIDER_CODES.TIMEOUT, `Local command timed out after ${timeoutMs}ms`, { status: 504 }));
        }
        return rejectExec(new BoxProviderError(BOX_PROVIDER_CODES.REMOTE_EXIT, error.message, { status: 500, cause: error }));
      }
      resolveExec({
        exitCode: error ? Number(error.code ?? 1) : 0,
        stdout: String(stdout ?? ''),
        stderr: String(stderr ?? ''),
        mode: 'local-host',
        boxId: null,
      });
    });
  });
}

function parseControlExecFrames(rawText) {
  const lines = String(rawText ?? '').split('\n').map(line => line.trim()).filter(Boolean);
  let stdout = '';
  let stderr = '';
  let exitCode = 0;
  let parsedAny = false;
  for (const line of lines) {
    let frame;
    try { frame = JSON.parse(line); } catch { continue; }
    parsedAny = true;
    const ev = frame?.event;
    if (ev?.case === 'stdout') {
      stdout += Buffer.from(ev.value?.data ?? '', ev.value?.encoding ?? 'base64').toString('utf8');
    } else if (ev?.case === 'stderr') {
      stderr += Buffer.from(ev.value?.data ?? '', ev.value?.encoding ?? 'base64').toString('utf8');
    } else if (ev?.case === 'exit') {
      exitCode = Number(ev.value?.exitCode ?? ev.value?.code ?? 0);
    } else if (typeof frame?.stdout === 'string' || typeof frame?.exitCode === 'number') {
      stdout += String(frame.stdout ?? '');
      stderr += String(frame.stderr ?? '');
      if (typeof frame.exitCode === 'number') exitCode = frame.exitCode;
    }
  }
  return { parsedAny, stdout, stderr, exitCode };
}

function encodeConnectJsonEnvelope(payloadObj) {
  const jsonBytes = Buffer.from(JSON.stringify(payloadObj), 'utf8');
  const envelope = Buffer.allocUnsafe(5 + jsonBytes.length);
  envelope[0] = 0;
  envelope.writeUInt32BE(jsonBytes.length, 1);
  jsonBytes.copy(envelope, 5);
  return envelope;
}

function parseConnectJsonEnvelopes(buffer) {
  let offset = 0;
  let stdout = '';
  let stderr = '';
  let exitCode = 0;
  let sawResult = false;
  while (offset + 5 <= buffer.length) {
    const flags = buffer[offset];
    const len = buffer.readUInt32BE(offset + 1);
    offset += 5;
    if (offset + len > buffer.length) break;
    const slice = buffer.subarray(offset, offset + len).toString('utf8');
    offset += len;
    let msg;
    try { msg = JSON.parse(slice); } catch { continue; }
    if (flags & 0x02) {
      if (msg?.error) {
        throw new Error(msg.error.message || `Connect Exec error (${msg.error.code || 'unknown'})`);
      }
      continue;
    }
    const clientMsg = msg?.execClientMessage ?? msg?.element?.value ?? msg;
    const shellResult = clientMsg?.shellResult ?? clientMsg?.shellStreamResult ?? clientMsg?.result;
    if (shellResult) {
      sawResult = true;
      if (shellResult.spawnError) {
        stderr += String(shellResult.spawnError.error ?? 'spawnError');
        exitCode = 1;
      } else if (shellResult.failure) {
        if (typeof shellResult.failure.stdout === 'string') stdout += shellResult.failure.stdout;
        if (typeof shellResult.failure.stderr === 'string') stderr += shellResult.failure.stderr;
        exitCode = Number(shellResult.failure.exitCode ?? 1);
      } else {
        const success = shellResult.success ?? shellResult.value ?? shellResult;
        if (typeof success.stdout === 'string') stdout += success.stdout;
        if (typeof success.stderr === 'string') stderr += success.stderr;
        if (typeof success.exitCode === 'number') exitCode = success.exitCode;
      }
    }
    const streamEv = clientMsg?.shellStreamEvent ?? clientMsg?.event;
    if (streamEv) {
      sawResult = true;
      if (streamEv.stdout?.data !== undefined) {
        stdout += typeof streamEv.stdout.data === 'string'
          ? Buffer.from(streamEv.stdout.data, 'base64').toString('utf8')
          : '';
      } else if (streamEv.case === 'stdout') {
        stdout += Buffer.from(streamEv.value?.data ?? '', streamEv.value?.encoding ?? 'base64').toString('utf8');
      }
      if (streamEv.stderr?.data !== undefined) {
        stderr += typeof streamEv.stderr.data === 'string'
          ? Buffer.from(streamEv.stderr.data, 'base64').toString('utf8')
          : '';
      } else if (streamEv.case === 'stderr') {
        stderr += Buffer.from(streamEv.value?.data ?? '', streamEv.value?.encoding ?? 'base64').toString('utf8');
      }
      if (streamEv.exit?.code !== undefined) exitCode = Number(streamEv.exit.code);
      if (streamEv.exitCode !== undefined) exitCode = Number(streamEv.exitCode);
    }
  }
  return { sawResult, stdout, stderr, exitCode };
}

/**
 * Execute a shell command against a specific box connection (local direct exec-daemon OR remote
 * execution gateway with optional edgeCookie) without relying on `process.env`.
 */
export async function execViaBoxConnection(connection, command, {
  cwd = '/workspace',
  timeoutMs = 15_000,
  fetchImpl = globalThis.fetch,
} = {}) {
  if (!connection) {
    throw new BoxProviderError(BOX_PROVIDER_CODES.BOX_UNAVAILABLE, 'Missing box connection', { status: 503 });
  }
  const secrets = [connection.token, connection.edgeCookie].filter(Boolean);
  const baseUrl = connection.executionUrl
    ? `${String(connection.executionUrl).replace(/\/+$/, '')}/exec`
    : `http://${connection.host}:${connection.execPort ?? 1337}`;
  const authHeaders = {
    ...(connection.token ? { authorization: `Bearer ${connection.token}` } : {}),
    ...(connection.edgeCookie ? { cookie: connection.edgeCookie } : {}),
  };

  // 1. Primary path: ControlService/Exec JSON stream (matches ExecutionNode.probeViewerSession & mocks).
  const controlUrl = `${baseUrl}/agent.v1.ControlService/Exec`;
  try {
    const response = await fetchImpl(controlUrl, {
      method: 'POST',
      headers: { ...authHeaders, 'content-type': 'application/json' },
      body: JSON.stringify([{
        id: 1,
        shellStreamArgs: {
          command,
          workingDirectory: cwd,
          stdio: [{ case: 'stdoutPipe' }, { case: 'stderrPipe' }],
        },
      }]),
      signal: AbortSignal.timeout(timeoutMs),
      redirect: 'error',
    });
    if (response.ok) {
      const text = await response.text();
      const parsed = parseControlExecFrames(text);
      if (parsed.parsedAny) {
        return {
          exitCode: parsed.exitCode,
          stdout: parsed.stdout,
          stderr: parsed.stderr,
          mode: connection.kind,
          boxId: connection.boxId,
        };
      }
    } else if (response.status !== 404 && response.status !== 415 && response.status !== 405) {
      const detail = redactBoxSecrets(await response.text().catch(() => ''), secrets).slice(0, 200);
      throw new BoxProviderError(
        BOX_PROVIDER_CODES.BOX_UNAVAILABLE,
        `Box "${connection.name ?? connection.boxId}" (${connection.boxId}) exec returned HTTP ${response.status}${detail ? `: ${detail}` : ''}`,
        { status: 502 },
      );
    }

    // 2. Fallback: Connect streaming ExecService/Exec (`application/connect+json`), used by real exec-daemon.
    const execServiceUrl = `${baseUrl}/agent.v1.ExecService/Exec`;
    const firstWord = String(command ?? '').trim().split(/\s+/)[0] || 'sh';
    const connectBody = encodeConnectJsonEnvelope({
      id: 1,
      shellArgs: {
        command,
        workingDirectory: cwd,
        toolCallId: 'rokbot-box-exec',
        timeout: timeoutMs,
        skipApproval: true,
        parsingResult: {
          parsingFailed: false,
          executableCommands: [{ name: firstWord, args: [], fullText: command }],
          hasRedirects: false,
          hasCommandSubstitution: false,
        },
      },
    });
    const connectRes = await fetchImpl(execServiceUrl, {
      method: 'POST',
      headers: {
        ...authHeaders,
        'content-type': 'application/connect+json',
        'connect-protocol-version': '1',
      },
      body: connectBody,
      signal: AbortSignal.timeout(timeoutMs),
      redirect: 'error',
    });
    if (!connectRes.ok) {
      const detail = redactBoxSecrets(await connectRes.text().catch(() => ''), secrets).slice(0, 200);
      throw new BoxProviderError(
        BOX_PROVIDER_CODES.BOX_UNAVAILABLE,
        `Box "${connection.name ?? connection.boxId}" (${connection.boxId}) exec returned HTTP ${connectRes.status}${detail ? `: ${detail}` : ''}`,
        { status: 502 },
      );
    }
    const rawBuf = Buffer.from(await connectRes.arrayBuffer());
    const parsedConnect = parseConnectJsonEnvelopes(rawBuf);
    return {
      exitCode: parsedConnect.exitCode,
      stdout: parsedConnect.stdout,
      stderr: parsedConnect.stderr,
      mode: connection.kind,
      boxId: connection.boxId,
    };
  } catch (error) {
    if (error instanceof BoxProviderError) throw error;
    throw new BoxProviderError(
      BOX_PROVIDER_CODES.BOX_UNAVAILABLE,
      redactBoxSecrets(
        `Box "${connection.name ?? connection.boxId}" (${connection.boxId}) is unreachable: ${error?.message ?? error}`,
        secrets,
      ),
      { status: 503, cause: error },
    );
  }
}

/**
 * SandBox adapter for bots in `executionBoxId === 'none'` (no-box) mode.
 * Local non-box execution works on the Host; any desktop, browser, VNC, or remote-box-only
 * capability fails explicitly with `E_NO_BOX` instead of silently falling back to a default box.
 */
export function createNoBoxSandBox({ botId, FeatureUnsupportedError } = {}) {
  const refuse = capability => {
    throw createNoBoxError(botId, capability, { FeatureUnsupportedError });
  };
  return {
    isNoBox: true,
    hasDesktop: false,
    botId,
    describe() { return { backend: 'none', botId, hasDesktop: false }; },
    async isAvailable() { return false; },
    async runState() { return 'absent'; },
    async ensureReady() { refuse('box execution'); },
    async ensureWindow() { refuse('box desktop window'); },
    async screenshot() { refuse('desktop screenshot'); },
    async computerUse() { refuse('desktop computer use'); },
    async openBrowser() { refuse('box browser'); },
    async vncUrl() { refuse('box desktop VNC'); },
    async downloadFile() { refuse('box file download'); },
    async uploadFile() { refuse('box file upload'); },
    async openDownloadStream() { refuse('box file download'); },
    async uploadFileStream() { refuse('box file upload'); },
    async applyEnvironment() {},
    async hibernate() {},
    async listBoxes() { return []; },
    async execLocal(command, options) {
      return await execLocalCommand(command, options);
    },
  };
}

/**
 * SandBox guard for bots whose explicitly bound box was deleted, disabled, or marked unavailable.
 * Every operation fails explicitly with `E_BOX_UNAVAILABLE` naming the box and its status.
 */
export function createUnavailableBoxSandBox({ botId, boxId, boxName, boxStatus, reason, FeatureUnsupportedError } = {}) {
  const fail = () => {
    throw createBoxUnavailableError({ botId, boxId, boxName, boxStatus, reason, FeatureUnsupportedError });
  };
  return {
    isUnavailable: true,
    hasDesktop: false,
    botId,
    boxId,
    boxName,
    boxStatus,
    describe() { return { backend: 'unavailable', botId, boxId, boxName, status: boxStatus }; },
    async isAvailable() { return false; },
    async runState() { return 'absent'; },
    async ensureReady() { fail(); },
    async ensureWindow() { fail(); },
    async screenshot() { fail(); },
    async computerUse() { fail(); },
    async openBrowser() { fail(); },
    async vncUrl() { fail(); },
    async downloadFile() { fail(); },
    async uploadFile() { fail(); },
    async openDownloadStream() { fail(); },
    async uploadFileStream() { fail(); },
    async applyEnvironment() {},
    async hibernate() {},
    async listBoxes() { return []; },
  };
}

/**
 * Per-bot execution box router backed by `BoxRegistry`.
 */
export class BotBoxRouter {
  constructor({
    registry,
    defaultBox = null,
    createSandBoxForConnection = null,
    FeatureUnsupportedError = null,
    fetchImpl = globalThis.fetch,
    network = null,
    autoReload = true,
  }) {
    this.registry = registry;
    this.defaultBox = defaultBox;
    this.createSandBoxForConnection = createSandBoxForConnection;
    this.FeatureUnsupportedError = FeatureUnsupportedError;
    this.fetch = fetchImpl;
    this.network = network;
    this.autoReload = autoReload;
    this.sandboxCache = new Map();
  }

  _refreshRegistrySync() {
    if (this.autoReload && typeof this.registry?.reloadSync === 'function') {
      try { this.registry.reloadSync(); } catch {}
    }
  }

  async _refreshRegistry() {
    if (this.autoReload && typeof this.registry?.reload === 'function') {
      try { await this.registry.reload(); } catch {}
    }
  }

  /** Synchronously inspect a bot's current box binding and resolution state. */
  inspectBot(botId) {
    this._refreshRegistrySync();
    return this.registry.resolveConnectionForBot(botId);
  }

  /**
   * Resolve the concrete SandBox object for `botId` without mutating global env.
   * Returns `{ mode, botId, boxId, binding, available, hasDesktop, remoteBox, resolution }`.
   */
  resolveSandBoxForBot(botId) {
    const resolved = this.inspectBot(botId);

    if (resolved.mode === 'none') {
      // Explicit `executionBoxId: 'none'` -> NEVER fall back to defaultBox!
      if (resolved.binding === 'none') {
        const noBox = createNoBoxSandBox({ botId, FeatureUnsupportedError: this.FeatureUnsupportedError });
        return {
          mode: 'none',
          botId,
          boxId: null,
          binding: 'none',
          available: false,
          hasDesktop: false,
          remoteBox: noBox,
          resolution: resolved,
        };
      }
      // Unbound default when no boxes are registered in BoxRegistry: keep legacy defaultBox if present.
      if (this.defaultBox) {
        return {
          mode: 'box',
          botId,
          boxId: 'legacy-default',
          binding: 'default',
          available: true,
          hasDesktop: true,
          remoteBox: this.defaultBox,
          resolution: resolved,
        };
      }
      const noBox = createNoBoxSandBox({ botId, FeatureUnsupportedError: this.FeatureUnsupportedError });
      return {
        mode: 'none',
        botId,
        boxId: null,
        binding: 'default',
        available: false,
        hasDesktop: false,
        remoteBox: noBox,
        resolution: resolved,
      };
    }

    if (resolved.mode === 'unavailable') {
      const guard = createUnavailableBoxSandBox({
        botId,
        boxId: resolved.box?.id ?? resolved.binding,
        boxName: resolved.box?.name ?? null,
        boxStatus: resolved.box?.status ?? 'not_found',
        reason: resolved.reason,
        FeatureUnsupportedError: this.FeatureUnsupportedError,
      });
      return {
        mode: 'unavailable',
        botId,
        boxId: resolved.box?.id ?? resolved.binding,
        binding: resolved.binding,
        available: false,
        hasDesktop: false,
        remoteBox: guard,
        resolution: resolved,
      };
    }

    // mode === 'box': construct or reuse the cached SandBox for this exact box entry.
    const conn = resolved.connection;
    const cacheKey = JSON.stringify([
      conn.boxId,
      conn.kind,
      conn.host,
      conn.execPort,
      conn.executionUrl,
      conn.token,
      conn.edgeCookie,
      conn.hasDesktop,
    ]);
    let box = this.sandboxCache.get(cacheKey);
    if (!box) {
      if (typeof this.createSandBoxForConnection === 'function') {
        box = this.createSandBoxForConnection(conn, resolved.entry);
      } else if (this.defaultBox && resolved.entry?.synthetic) {
        box = this.defaultBox;
      } else {
        box = this._createDirectBoxAdapter(conn);
      }
      this.sandboxCache.set(cacheKey, box);
    }

    // The built-in box's desktop is the kernel's own box (forever-box, `defaultBox`): it seats every
    // Bot in a window of its own and reports that window to the Bot computer viewer. A SandBox built
    // from the connection drives the primary display only, so a Bot worked on another screen than
    // the one its viewer showed (its own window stayed empty). The connection's SandBox still carries
    // the streamed file transfers the kernel's box does not have (`transferBox`).
    const sharedDesktop = resolved.entry?.synthetic && this.defaultBox ? this.defaultBox : null;
    return {
      mode: 'box',
      botId,
      boxId: conn.boxId,
      binding: resolved.binding,
      available: true,
      hasDesktop: conn.hasDesktop !== false,
      remoteBox: sharedDesktop ?? box,
      ...(sharedDesktop ? { transferBox: box } : {}),
      connection: conn,
      resolution: resolved,
    };
  }

  _createDirectBoxAdapter(conn) {
    const fetchImpl = this.fetch;
    return {
      boxId: conn.boxId,
      kind: conn.kind,
      host: conn.host,
      authToken: conn.token,
      executionUrl: conn.executionUrl,
      edgeCookie: conn.edgeCookie,
      hasDesktop: conn.hasDesktop !== false,
      describe() {
        return { backend: conn.kind, boxId: conn.boxId, host: conn.host, executionUrl: conn.executionUrl };
      },
      primaryEndpoint() {
        return {
          host: conn.host,
          port: conn.execPort ?? 1337,
          authToken: conn.token || 'local',
          executionUrl: conn.executionUrl,
          headers: conn.edgeCookie ? { cookie: conn.edgeCookie } : {},
        };
      },
      async isAvailable() { return true; },
      async runState() { return 'running'; },
      async execCommand(command, options = {}) {
        return await execViaBoxConnection(conn, command, { ...options, fetchImpl });
      },
    };
  }

  /**
   * Create a live per-bot SandBox proxy that re-checks `BoxRegistry` on every operation so
   * binding updates, box disablement, or box removal take effect immediately without restart.
   * While the Bot is on the legacy default box (the kernel's own), the proxy stands in for that box
   * completely: the kernel asks it for the Bot's window (`getAgentWindowIndex`), its window count,
   * its MCP host and the like, and a proxy without them put the Bot on the primary display.
   */
  createBotSandBoxProxy(botId) {
    const router = this;
    const current = () => router.resolveSandBoxForBot(botId);
    const transferBoxFor = (method) => {
      const state = current();
      return typeof state.remoteBox?.[method] === 'function' || !state.transferBox ? state.remoteBox : state.transferBox;
    };
    const own = {
      botId,
      get isNoBox() { return current().mode === 'none'; },
      get isUnavailable() { return current().mode === 'unavailable'; },
      get hasDesktop() { return current().hasDesktop; },
      describe() { return current().remoteBox.describe?.() ?? { backend: current().mode, botId }; },
      primaryEndpoint() { return current().remoteBox.primaryEndpoint?.(); },
      getTerminalsFolder() { return current().remoteBox.getTerminalsFolder?.(); },
      getShellKeepAwakeCapMs() { return current().remoteBox.getShellKeepAwakeCapMs?.(); },
      async isAvailable() { return current().available && Boolean(await current().remoteBox.isAvailable?.()); },
      async runState(ctx, id) { return await current().remoteBox.runState?.(ctx, id ?? botId); },
      async ensureReady(ctx, id) { return await current().remoteBox.ensureReady(ctx, id ?? botId); },
      async ensureWindow(ctx, id, idx, opts) { return await current().remoteBox.ensureWindow(ctx, id ?? botId, idx, opts); },
      async downloadFile(ctx, id, path, opts) { return await current().remoteBox.downloadFile(ctx, id ?? botId, path, opts); },
      async uploadFile(ctx, id, path, data) { return await current().remoteBox.uploadFile(ctx, id ?? botId, path, data); },
      async openDownloadStream(ctx, id, path, opts) { return await transferBoxFor('openDownloadStream').openDownloadStream(ctx, id ?? botId, path, opts); },
      async uploadFileStream(ctx, id, path, chunks, opts) { return await transferBoxFor('uploadFileStream').uploadFileStream(ctx, id ?? botId, path, chunks, opts); },
      async applyEnvironment(ctx, update) { return await current().remoteBox.applyEnvironment?.(ctx, update); },
      async hibernate(ctx, id) { return await current().remoteBox.hibernate?.(ctx, id ?? botId); },
      async screenshot(ctx, opts) {
        const state = current();
        if (state.mode === 'none') throw createNoBoxError(botId, 'desktop screenshot', { FeatureUnsupportedError: router.FeatureUnsupportedError });
        if (state.mode === 'unavailable') throw createBoxUnavailableError({ botId, boxId: state.boxId, reason: state.resolution.reason, FeatureUnsupportedError: router.FeatureUnsupportedError });
        if (typeof state.remoteBox.screenshot === 'function') return await state.remoteBox.screenshot(ctx, opts);
        return { ok: true, boxId: state.boxId };
      },
      async execCommand(command, opts) { return await router.execForBot(botId, command, opts); },
    };
    const defaultBoxNow = () => {
      const box = current().remoteBox;
      return box && box === router.defaultBox ? box : null;
    };
    return new Proxy(own, {
      get(target, key, receiver) {
        if (Reflect.has(target, key)) return Reflect.get(target, key, receiver);
        const box = defaultBoxNow();
        const value = box?.[key];
        return typeof value === 'function' ? value.bind(box) : value;
      },
      has(target, key) {
        if (Reflect.has(target, key)) return true;
        const box = defaultBoxNow();
        return box !== null && key in box;
      },
    });
  }

  /**
   * The noVNC page a Bot's own computer should open, resolved from its box binding.
   *
   * Upstream builds the status `vncUrl` from the deployment-wide `ROKBOT_BOX_HOST`, so every Bot used to
   * point at the same desktop. This answers the per-Bot question instead; the Host rewrites `vncUrl`
   * with it before a client ever sees the address. Returns null when there is nothing better than the
   * address the caller already has (no box, no desktop, or a box reachable only in-process).
   */
  desktopUrlForBot(botId, { slot = 'desktop', path = '/vnc.html' } = {}) {
    if (typeof botId !== 'string' || !botId) return null;
    let resolved;
    try {
      resolved = this.inspectBot(botId);
    } catch {
      return null;
    }
    if (resolved?.mode !== 'box' || !resolved.connection) return null;
    const conn = resolved.connection;
    if (conn.hasDesktop === false) return null;
    // A remote box is reached through its execution URL; a local one through its VNC port on the
    // container network the Host shares with it.
    if (conn.executionUrl) return `${String(conn.executionUrl).replace(/\/+$/, '')}/vnc/${slot}${path}`;
    if (!conn.host) return null;
    return `http://${conn.host}:${conn.vncPort ?? 6081}${path}`;
  }

  /**
   * Execute a command for `botId` on its bound box, or on the local Host if `executionBoxId === 'none'`.
   * Fails explicitly with `E_BOX_UNAVAILABLE` if the bound box is disabled/removed/unreachable.
   */
  async execForBot(botId, command, options = {}) {
    await this._refreshRegistry();
    const resolved = this.registry.resolveConnectionForBot(botId);

    if (resolved.mode === 'none') {
      if (options.requireBox === true) {
        throw createNoBoxError(botId, options.capability ?? 'box execution', {
          FeatureUnsupportedError: this.FeatureUnsupportedError,
        });
      }
      return await execLocalCommand(command, options);
    }

    if (resolved.mode === 'unavailable') {
      throw createBoxUnavailableError({
        botId,
        boxId: resolved.box?.id ?? resolved.binding,
        boxName: resolved.box?.name ?? null,
        boxStatus: resolved.box?.status ?? 'not_found',
        reason: resolved.reason,
        FeatureUnsupportedError: this.FeatureUnsupportedError,
      });
    }

    const conn = { ...resolved.connection };
    if (conn.executionUrl && this.network && conn.executionUrl.startsWith('tailcat:')) {
      conn.executionUrl = await this.network.resolve(conn.executionUrl);
    }
    // Allow custom pluggable provider backends that implement `exec()` directly (without a standard
    // execution gateway URL) to handle execution transparently.
    if (!conn.executionUrl && conn.kind !== 'local') {
      const provider = await this.registry.createProvider(conn.boxId);
      if (typeof provider?.exec === 'function') {
        const out = await provider.exec(command, {
          cwd: options.cwd,
          timeoutSeconds: options.timeoutMs ? Math.ceil(options.timeoutMs / 1000) : undefined,
        });
        return { ...out, mode: conn.kind, boxId: conn.boxId };
      }
    }
    return await execViaBoxConnection(conn, command, { ...options, fetchImpl: this.fetch });
  }

  /**
   * Request desktop/browser/VNC capability for `botId`.
   * - `none` mode -> throws `E_NO_BOX`
   * - unavailable/removed box -> throws `E_BOX_UNAVAILABLE`
   * - valid box with desktop -> returns redacted desktop metadata + internal VNC target info
   */
  async requestDesktopForBot(botId, { capability = 'desktop', slot = 'desktop', path = '/vnc.html' } = {}) {
    await this._refreshRegistry();
    const resolved = this.registry.resolveConnectionForBot(botId);

    if (resolved.mode === 'none') {
      throw createNoBoxError(botId, capability, { FeatureUnsupportedError: this.FeatureUnsupportedError });
    }
    if (resolved.mode === 'unavailable') {
      throw createBoxUnavailableError({
        botId,
        boxId: resolved.box?.id ?? resolved.binding,
        boxName: resolved.box?.name ?? null,
        boxStatus: resolved.box?.status ?? 'not_found',
        reason: resolved.reason,
        FeatureUnsupportedError: this.FeatureUnsupportedError,
      });
    }

    const conn = resolved.connection;
    if (conn.hasDesktop === false) {
      throw makeBoxError(
        BOX_PROVIDER_CODES.UNSUPPORTED,
        `Box "${conn.name}" (${conn.boxId}) does not have desktop enabled`,
        { status: 400, boxId: conn.boxId, capability, FeatureUnsupportedError: this.FeatureUnsupportedError },
      );
    }
    const vncUrl = conn.executionUrl
      ? `${conn.executionUrl.replace(/\/+$/, '')}/vnc/${slot}${path}`
      : `http://${conn.host}:${conn.vncPort ?? 6081}${path}`;
    return {
      ok: true,
      botId,
      boxId: conn.boxId,
      boxName: conn.name,
      kind: conn.kind,
      desktopAvailable: true,
      vncUrl: redactBoxSecrets(vncUrl, [conn.token, conn.edgeCookie]),
    };
  }
}

export function createBotBoxRouter(options) {
  return new BotBoxRouter(options);
}
