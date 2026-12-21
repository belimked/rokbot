import { createRequire } from 'node:module';
import { mkdir, writeFile, rename, readFile } from 'node:fs/promises';
import { provisionResources } from './host-resources.mjs';
import { resolve, join } from 'node:path';
import { loadModelConfig } from './config.mjs';
import { createExtensionStarter } from './host-extensions.mjs';
import { installHostNetworkBoundary } from './host-network.mjs';
import { loadRecoveredHostCore } from './recovered-host-core.mjs';
import { prepareHostReliability } from './reliability/prepare.mjs';
import { withLibraryCleanup } from './host-library-files.mjs';
import { installDefaultMachineRouting, observeHostComputers } from './host-computers.mjs';
import { loadExecutionNode, connectExecutionNode } from '../server/execution-node.mjs';
import { writePrivate } from '../server/storage.mjs';
import { loadBoxRegistry } from './box-registry.mjs';
import { createBotBoxRouter } from './box-router.mjs';
import { computerSandBoxBindings, createSandBoxForConnection } from './remote-box.mjs';
import { decorateLocalSharingApi } from './sharing-import.mjs';
import { decorateLocalMigrationApi } from './migrate-import.mjs';
import { installLocalPromptPolicy } from './prompt-runtime.mjs';
import { modelIdentityDirective } from './model-identity.mjs';
import { summarizeAgent } from './host-summarize.mjs';
import { installModelRejectionGuard } from './model-rejection-guard.mjs';
import { preserveGatewayReplyFields } from './local-harness-bridge.mjs';
import { createListArrangement, withListArrangement, subscribeWithListArrangement, transcriptTailReader, rosterRefresher } from './list-arrangement.mjs';
import { subscribeVoiceCallStream, withLocalVoiceCall } from './local-voice-call.mjs';
import { apprenticeLearningItems, askForDuties, finishApprenticeLearning, installLocalOnboarding, withLocalOnboarding } from './local-onboarding.mjs';
import { rememberLearned } from './learning-memory.mjs';
import { expertRecipe } from './expert-recipe.mjs';
import { withSearchAnswer } from './search-answer.mjs';
import { installVaultHostBoundaries, legacyVaultBoxPolicy, protectHostLog, vaultCardClient } from './vault-host.mjs';

const stateDir = process.env.ROKBOT_STATE_DIR ?? process.env.GROKBOT_STATE_DIR ?? '/research/state';
const originalDir = process.env.ROKBOT_ORIGINAL_HOST ?? process.env.GROKBOT_ORIGINAL_HOST ?? '/research/original-host';
const dataDir = process.env.ROKBOT_DATA_DIR ?? process.env.GROKBOT_DATA_DIR ?? stateDir;
let canInjectForBot = () => false;
installVaultHostBoundaries(dataDir, botId => canInjectForBot(botId));
installModelRejectionGuard();
Object.assign(process.env, {
  SAND_DATA_ROOT: join(stateDir, 'host-data'),
  SAND_BACKEND_URL: 'http://127.0.0.1:9',
  SAND_DISABLE_TELEMETRY: '1', SAND_DISABLE_ANALYTICS: '1',
  SAND_BOX_AUTO_UPDATE: '0', SAND_BOX_STORE_SYNC: '0', SAND_BOX_STORE_COPY_IN: '0',
  SAND_HOST_IN_BOX: '1', SAND_PACKAGED: '1',
});

await mkdir(process.env.SAND_DATA_ROOT, { recursive: true });
await provisionResources(stateDir, originalDir);
const revision = (await readFile(join(originalDir, 'version'), 'utf8')).trim();
const executionTransport = await connectExecutionNode(await loadExecutionNode(dataDir), dataDir);
const executionNode = executionTransport.config;
const boxRegistry = await loadBoxRegistry(dataDir, {
  agentsRootDir: join(process.env.SAND_DATA_ROOT, 'agents'),
  env: process.env,
});
canInjectForBot = legacyVaultBoxPolicy({ dataDir, hostDataDir: process.env.SAND_DATA_ROOT, boxRegistry });
if (executionNode?.enabled) {
  process.env.ROKBOT_EXECUTION_URL = executionNode.url;
  process.env.ROKBOT_BOX_HOST = new URL(executionNode.url).hostname;
  process.env.ROKBOT_BOX_TOKEN = executionNode.token;
  if (executionNode.edgeCookie) process.env.ROKBOT_EXECUTION_COOKIE = executionNode.edgeCookie;
  else delete process.env.ROKBOT_EXECUTION_COOKIE;
} else {
  const defaultResolved = boxRegistry.resolveConnectionForBot(null);
  if (defaultResolved.mode === 'box' && defaultResolved.connection) {
    const conn = defaultResolved.connection;
    if (conn.executionUrl) {
      process.env.ROKBOT_EXECUTION_URL = conn.executionUrl;
      process.env.ROKBOT_BOX_HOST = conn.host;
      if (conn.token) process.env.ROKBOT_BOX_TOKEN = conn.token;
      if (conn.edgeCookie) process.env.ROKBOT_EXECUTION_COOKIE = conn.edgeCookie;
      else delete process.env.ROKBOT_EXECUTION_COOKIE;
    } else if (conn.host) {
      process.env.ROKBOT_BOX_HOST = conn.host;
      if (conn.execPort) process.env.ROKBOT_BOX_EXEC_PORT = String(conn.execPort);
      if (conn.token) process.env.ROKBOT_BOX_TOKEN = conn.token;
    }
  }
}
const model = await loadModelConfig();
const tokenFile = process.env.ROKBOT_INTERNAL_HOST_TOKEN_FILE ?? process.env.GROKBOT_INTERNAL_HOST_TOKEN_FILE;
const internalToken = tokenFile
  ? (await readFile(tokenFile, 'utf8')).trim() : undefined;
if (internalToken !== undefined && !/^[A-Za-z0-9_-]{32,256}$/.test(internalToken)) throw new Error('Invalid internal Host token');
const boxHost = process.env.ROKBOT_BOX_HOST ?? process.env.GROKBOT_BOX_HOST;
const allowedHosts = [...new Set([...(boxHost ? [boxHost] : []), ...boxRegistry.allowedHosts()])];
const notificationUrl = process.env.ROKBOT_NOTIFICATION_URL ?? process.env.GROKBOT_NOTIFICATION_URL;
if (notificationUrl) allowedHosts.push(new URL(notificationUrl).hostname);
if (model.policy.mode === 'adaptive' || model.modelRouting?.adaptiveRouting?.enabled) allowedHosts.push('api.typesafe.ai');
const executionCookie = executionNode?.enabled && executionNode.edgeCookie
  ? { origin: new URL(executionNode.url).origin, cookie: executionNode.edgeCookie }
  : null;
const networkBoundary = installHostNetworkBoundary(model.modelBaseUrls ?? model.baseUrl, {
  additionalHosts: allowedHosts,
  executionCookie,
  executionCookies: boxRegistry.executionCookies(),
});
const require = createRequire(import.meta.url);
const recovered = (process.env.ROKBOT_RECOVERED_CORE ?? process.env.GROKBOT_RECOVERED_CORE) === '1';
let libraryPath = resolve(stateDir, 'host-library.cjs'), repaired;
if (recovered) {
  repaired = await prepareHostReliability(stateDir);
  libraryPath = repaired.libraryPath;
}
const library = require(libraryPath);
const core = recovered ? await loadRecoveredHostCore(library, repaired.directory) : { mode: 'bundled' };
if (recovered) core.reliability = repaired.status;
const computerOriginal = typeof library.getComputerRecoveryBindings === 'function' ? library.getComputerRecoveryBindings() : {};
const computerBindings = computerSandBoxBindings(core.computer, library, computerOriginal);
const boxRouter = createBotBoxRouter({
  registry: boxRegistry,
  FeatureUnsupportedError: computerOriginal.SandBoxFeatureUnsupportedError ?? library.SandBoxFeatureUnsupportedError,
  createSandBoxForConnection: (conn) => {
    if (conn.host) networkBoundary.addAllowedHost(conn.host);
    if (conn.executionUrl && conn.edgeCookie) networkBoundary.setExecutionCookie(conn.executionUrl, conn.edgeCookie);
    return createSandBoxForConnection(conn, computerBindings, computerOriginal, process.env);
  },
});
installLocalOnboarding(library);
library.activateHostLocale();
const prompts = await installLocalPromptPolicy(dataDir, library, { revision, modelIdentity: modelIdentityDirective(model) });
const host = new library.SandHost({
  environment: library.readSandHostEnvironment(process.env),
  startExtensions: createExtensionStarter(library, model, {
    boxRouter, vaultCard: vaultCardClient({ internalToken, recovered, canInjectForBot }),
  }),
});
protectHostLog(host);
let gateway, computers;
let stopping = false;
async function saveHostStatus(status) {
  const destination = join(stateDir, 'host-status.json');
  const temporary = `${destination}.${process.pid}.tmp`;
  await writeFile(temporary, JSON.stringify(status, null, 2) + '\n', { mode: 0o600 });
  await rename(temporary, destination);
}
function countRunningTurns(targetHost) {
  const lifecycle = targetHost?.transcript?.runLifecycle;
  if (lifecycle) {
    if (typeof lifecycle.runningAgentIds === 'function') {
      try {
        const size = lifecycle.runningAgentIds()?.size;
        if (Number.isInteger(size) && size >= 0) return size;
      } catch {}
    }
    if (lifecycle.inFlightRunCounts && typeof lifecycle.inFlightRunCounts.values === 'function') {
      try {
        let count = 0;
        for (const value of lifecycle.inFlightRunCounts.values()) {
          if (Number.isFinite(value) && value > 0) count++;
        }
        return count;
      } catch {}
    }
  }
  const agents = targetHost?.transcript?.listAgentsSync?.();
  if (Array.isArray(agents)) {
    return agents.filter(item => item?.isRunning === true).length;
  }
  return null;
}
async function hasPendingForceReload(dir) {
  try {
    const [reqRaw, forceRaw] = await Promise.all([
      readFile(join(dir, 'model-reload-request.json'), 'utf8'),
      readFile(join(dir, 'model-reload-force.json'), 'utf8'),
    ]);
    const req = JSON.parse(reqRaw);
    const force = JSON.parse(forceRaw);
    return Boolean(
      req && typeof req === 'object' && !Array.isArray(req) &&
      force && typeof force === 'object' && !Array.isArray(force) &&
      typeof req.revision === 'string' && req.revision.length > 0 &&
      force.revision === req.revision,
    );
  } catch {
    return false;
  }
}
async function stop(signal) {
  if (stopping) return;
  stopping = true;
  console.log(`[local-host] stopping (${signal})`);
  computers?.close();
  const deadline = setTimeout(() => process.exit(1), 10_000);
  deadline.unref();
  // Persist in-flight turns/background work (and their last progress) before dispose aborts them,
  // so the next start can tell each bot what was interrupted.
  try {
    host.transcript?.rokbotBackgroundRecovery?.beginShutdown(signal);
  } catch (error) {
    console.warn('[local-host] could not record in-flight work:', error?.message ?? error);
  }
  try {
    host.transcript?.rokbotAutoCompaction?.dispose?.();
  } catch {}
  try {
    host.transcript?.rokbotProactive?.dispose?.();
  } catch {}
  try {
    host.transcript?.rokbotTaskProgress?.dispose?.();
  } catch {}
  await gateway?.close();
  await host.dispose();
  await executionTransport.close();
  await prompts.close();
  await saveHostStatus({
    ready: false, stoppedAt: new Date().toISOString(), pid: process.pid,
  });
  clearTimeout(deadline);
  process.exit(0);
}
process.once('SIGTERM', () => void stop('SIGTERM'));
process.once('SIGINT', () => void stop('SIGINT'));

try {
  await host.start();
  try {
    await host.getApi().setHostSettings({
      featureFlagOverrides: { sand_multi_machine_local_exec: true },
    });
  } catch (error) {
    console.warn('[local-host] failed to enable multi-machine local-exec routing:', error?.message ?? error);
  }
  const localExecBridge = host.getLocalExecBridge();
  const defaultMachineId = installDefaultMachineRouting(localExecBridge, process.env.ROKBOT_DEFAULT_MACHINE_ID ?? process.env.GROKBOT_DEFAULT_MACHINE_ID);
  if (defaultMachineId) {
    console.log(`[local-host] default local-exec machine: ${defaultMachineId}`);
  }
  computers = observeHostComputers(localExecBridge, {
    getPermissions: async () => {
      const settings = await host.getApi().getHostSettings();
      return {
        defaultPermission: settings?.localToolPermission,
        byMachineId: settings?.localToolPermissionByMachineId,
        ceiling: settings?.localToolPermissionCeiling,
      };
    },
  });
  const localApplicationRpc = args => {
    if (args?.action === 'rokbot.manual-summary') return summarizeAgent(host, library, args.agentId);
    if (args?.action === 'rokbot.auto-compaction-status') {
      return host.transcript?.rokbotAutoCompaction?.getStatus?.() ?? { enabled: false, agents: {} };
    }
    if (args?.action === 'rokbot.box-resolve') {
      boxRegistry.reloadSync();
      return boxRegistry.resolveForBot(args.agentId);
    }
    if (args?.action === 'rokbot.box-exec') {
      return boxRouter.execForBot(args.agentId, args.command, {
        cwd: args.cwd,
        timeoutMs: args.timeoutMs,
        requireBox: args.requireBox === true,
        capability: args.capability,
      });
    }
    if (args?.action === 'rokbot.box-desktop') {
      return boxRouter.requestDesktopForBot(args.agentId, { capability: args.capability });
    }
    if (args?.action === 'rokbot.task-progress.get') {
      return host.transcript?.rokbotTaskProgress?.getSnapshot?.(args.agentId) ?? null;
    }
    if (args?.action === 'rokbot.task-progress.list') {
      return { items: host.transcript?.rokbotTaskProgress?.getOverview?.(args.agentIds) ?? [] };
    }
    if (args?.action === 'rokbot.task-progress.mutate') {
      return host.transcript?.rokbotTaskProgress?.mutateTask?.(args.agentId, args.payload) ?? { ok: false, reason: 'unavailable' };
    }
    if (args?.action === 'rokbot.task-progress.nudge') {
      return host.transcript?.rokbotTaskProgress?.nudge?.(args.agentId, args.payload) ?? { ok: false, reason: 'unavailable' };
    }
    if (args?.action === 'rokbot.learning.remember') return rememberLearned(host, args);
    if (args?.action === 'rokbot.learning.ask-duties') return askForDuties(host, args);
    if (args?.action === 'rokbot.apprentice.list') return apprenticeLearningItems(host, args);
    if (args?.action === 'rokbot.apprentice.finish') return finishApprenticeLearning(host, args, { library });
    if (args?.action === 'rokbot.experts.recipe') return expertRecipe(host, args);
    if (args?.action === 'rokbot.run-limit.status') return host.transcript?.rokbotRunLimit?.status?.() ?? null;
    if (args?.action === 'rokbot.run-limit.reload') {
      host.transcript?.rokbotRunLimit?.reload?.();
      return { ok: true };
    }
    if (args?.action === 'rokbot.proactive.overview') {
      return { items: host.transcript?.rokbotProactive?.getOverview?.(args.agentIds) ?? [] };
    }
    if (args?.action === 'rokbot.proactive.history') {
      return { items: host.transcript?.rokbotProactive?.getHistory?.(args) ?? [] };
    }
    if (args?.action === 'rokbot.proactive.trigger') {
      return host.transcript?.rokbotProactive?.triggerNow?.(args.agentId, args.payload) ?? { ok: false, reason: 'unavailable' };
    }
    if (args?.action === 'rokbot.proactive.reload') {
      host.transcript?.rokbotProactive?.reloadSettings?.();
      return { ok: true };
    }
    return host.requireHostExtensions().api('mcp').applicationRpc(args);
  };
  // Session list fields (last message time, pending cards, task progress summary) for every client.
  const listArrangement = createListArrangement({
    readTail: transcriptTailReader(host),
    readTaskSummary: id => host.transcript?.rokbotTaskProgress?.getSummary?.(id) ?? null,
  });
  if (host.transcript?.rokbotRunLimit) host.transcript.rokbotPendingOf = agent => listArrangement.decorateNow(agent)?.pendingAction ?? null;
  const getHostHealth = () => {
    const base = host.getHealth();
    const searchIndex = host.hostExtensions?.api('content-search')?.getHealth?.();
    const autoCompaction = host.transcript?.rokbotAutoCompaction?.getStatus?.();
    const runningTurns = Number.isInteger(base?.runningTurns) && base.runningTurns >= 0
      ? base.runningTurns
      : countRunningTurns(host);
    return {
      ...base,
      ...(Number.isInteger(runningTurns) && runningTurns >= 0 ? { runningTurns } : {}),
      ...(searchIndex ? { searchIndex } : {}),
      ...(autoCompaction ? { autoCompaction } : {}),
    };
  };
  const hostApi = withListArrangement(withLocalVoiceCall(preserveGatewayReplyFields(withLocalOnboarding(withLibraryCleanup(host.getApi(), host, library), host, { library })), host), listArrangement);
  const baseSetHostSettings = hostApi.setHostSettings?.bind(hostApi);
  if (typeof baseSetHostSettings === 'function') {
    hostApi.setHostSettings = async (args, ...rest) => {
      const result = await baseSetHostSettings(args, ...rest);
      if (args && (args.localToolPermission !== undefined || args.localToolPermissionByMachineId !== undefined || args.localToolPermissionCeiling !== undefined)) {
        computers?.refresh?.();
      }
      return result;
    };
  }
  const subscribeGateway = listener => {
    const unsubHost = host.subscribe(listener);
    const unsubProgress = host.transcript?.rokbotTaskProgress?.subscribe?.(listener);
    const unsubVoice = subscribeVoiceCallStream(listener);
    return () => {
      try { unsubVoice?.(); } catch {}
      try { unsubProgress?.(); } catch {}
      return unsubHost();
    };
  };
  gateway = await library.startGatewayServer({
    api: decorateLocalMigrationApi({ api: decorateLocalSharingApi({ api: withSearchAnswer({ ...hostApi, localApplicationRpc }), host }), host }),
    subscribe: subscribeWithListArrangement(subscribeGateway, listArrangement, rosterRefresher(host)),
    getHealth: getHostHealth, startedAt: host.startedAt,
    host: process.env.ROKBOT_HOST_BIND ?? process.env.GROKBOT_HOST_BIND ?? '0.0.0.0', port: Number(process.env.ROKBOT_HOST_PORT ?? process.env.GROKBOT_HOST_PORT ?? 1340),
    ...(internalToken ? { authToken: internalToken } : {}),
    onDesktopContact: () => host.noteDesktopContact(),
    prepareForUpgrade: async () => {
      if (internalToken) {
        // Freeze new turns in the same synchronous step as the idle check.
        // When a force-reload request matches the pending revision, freeze new turns immediately
        // even while existing turns are still running so they can drain within the grace window.
        const forceRequested = await hasPendingForceReload(dataDir);
        if (!forceRequested && !host.transcript.isForcedUpgradePauseActive() && host.getHealth().isBusy)
          return { quiescing: false, runningTurns: 1 };
        const paused = await host.transcript.pauseTurnsForUpgrade();
        if (!paused.quiescing || paused.runningTurns > 0) return paused;
      }
      return host.prepareForUpgrade();
    },
    localExec: computers.bridge, webauthn: host.getWebAuthnBridge(),
    sseGzipDisabled: host.environment?.gatewaySseGzipDisabled ?? false,
    onCommandError: report => host.reportGatewayCommandError(report),
    onCommandComplete: report => host.reportGatewayCommandSuccess(report),
  });
  const searchIndex = host.hostExtensions?.api('content-search')?.getHealth?.();
  const status = { ready: true, revision, model: model.model, pid: process.pid,
    port: gateway.port, dataRoot: process.env.SAND_DATA_ROOT, identity: 'local-workspace',
    officialAccount: false, officialBackend: false, telemetry: false, updates: false, core,
    ...(searchIndex ? { searchIndex } : {}) };
  await saveHostStatus(status);
  await writePrivate(join(dataDir, 'execution-active.json'), JSON.stringify({
    revision: executionNode?.revision ?? '', pid: process.pid,
    config: executionNode ?? { enabled: false }, appliedAt: new Date().toISOString(),
  }));
  console.log(`[local-host] ready ${JSON.stringify({ revision: status.revision, model: status.model,
    pid: status.pid, port: status.port, core: core.mode, dataRoot: status.dataRoot })}`);
} catch (error) {
  console.error('[local-host] startup failed:', error);
  process.exitCode = 1;
  await host.dispose().catch(() => {});
  await executionTransport.close();
  await prompts.close();
  process.exit(1);
}
