#!/usr/bin/env node
import { Applications } from './applications.mjs';
import { applicationsAdmin } from './applications-api.mjs';
import { autoApproveAdmin } from './auto-approve-api.mjs';
import { backupAdmin, createConfigBackup } from './config-backup.mjs';
import { collectHostDiagnostics, diagnosticsAdmin } from './diagnostics.mjs';
import { taskControlMethods } from './federation-tasks.mjs';
import http from "node:http";
import { readdirSync } from "node:fs";
import { mkdir, readFile, rm } from "node:fs/promises";
import { extname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { Auth, handleConnectPair, isAdminPairedDevice, memberConsoleClosed } from "./auth.mjs";
import { createSelfPairing } from "./device-self-pairing.mjs";
import { DeviceModelSettings, Models } from "./models.mjs";
import { createAutoApproveStore } from "../runtime/auto-approve-rules.mjs";
import { isConfiguredModelRouting, publicModelRouting } from "../runtime/model-routing.mjs";
import { UpdatesManager } from "./updates.mjs";
import { Speech } from "./speech.mjs";
import { VoiceConfig, MAX_VOICE_TEXT, callVoicePreference } from './voice-config.mjs';
import { VoiceSynthesis } from './voice-synthesis.mjs';
import { listFishVoices } from './voice-catalog.mjs';
import { Voice } from './voice.mjs';
import { VoiceCallAudioCache } from './voice-call-audio.mjs';
import { AudioSpeech, SPEECH_RPC_PATH } from './audio-speech.mjs';
import { AvatarImage, AVATAR_IMAGE_LOCAL_PATH, AVATAR_IMAGE_RPC_PATH } from './avatar-image.mjs';
import { HarnessSettings } from './harness-settings.mjs';
import { AutoCompactionSettings } from './auto-compaction-settings.mjs';
import { Skills } from './skills.mjs';
import { ExecutionNode, TenantBoxManager } from './execution-node.mjs';
import { TailcatNetwork, tailcatAdmin } from './tailcat.mjs';
import { Plugins } from './plugins.mjs';
import { Webhooks } from './webhooks.mjs';
import {
  AutomationWebhooks,
  hasWebhookTrigger,
  resolveAutomationWebhookCredential,
  resolveWebhookOrigin,
} from './automation-webhooks.mjs';
import { Sharing } from './sharing.mjs';
import { Migration } from './migrate.mjs';
import { migrateAdmin, migrateDevice, migrateInbox } from './migrate-api.mjs';
import { rewriteSharingUrls } from './sharing-api.mjs';
import { Federation } from './federation.mjs';
import { federationInternal } from './federation-api.mjs';
import { DesktopCapabilities } from './desktop-capabilities.mjs';
import { DesktopBrowserProviders } from './desktop-browser.mjs';
import { MediaSettings } from './media-settings.mjs';
import { WebSettings } from './web-settings.mjs';
import { MediaServices } from '../runtime/media-services.mjs';
import { WebServices } from '../runtime/web-services.mjs';
import { mediaInternal } from './media-internal.mjs';
import { provisionTeachSkill } from '../runtime/host-teach.mjs';
import { PromptSettings } from './prompt-settings.mjs';
import { internalHostClient, internalHostEvents } from './internal-host.mjs';
import { Vault } from './vault.mjs';
import { vaultAdmin, redactVaultMessage } from './vault-api.mjs';
import { startVaultExport } from './vault-export.mjs';
import { redactFields } from '../runtime/vault-redaction.mjs';
import { mobileAppIntentMethods, mobileAppIntentRpc } from './mobile-app-intents.mjs';
import { clientCompatMethods, handleClientCompatRpc } from './client-compat-api.mjs';
import { UserProfilePhoto, PROFILE_RPC_PATHS } from './user-profile-photo.mjs';
import { requestLanguage, sendAppError } from './app-error.mjs';
import { adminExtensions } from './admin-extensions.mjs';
import { recentRouting, removeRoutingForAgents } from '../runtime/routing-log.mjs';
import { removeUsageForAgents, usageSummary, USAGE_PERIODS } from "../runtime/usage-ledger.mjs";
import { removeAgentsFromSearchIndex } from '../runtime/content-search.mjs';
import { usageCost, usageExport, usageReport, UsageReportError } from "../runtime/usage-report.mjs";
import { Profile } from "./profile.mjs";
import { Library, validateAgentId } from "./library.mjs";
import { deleteAgentsWithLibrary } from "./host-api.mjs";
import { Notifications } from "./notifications.mjs";
import { NotificationSettings } from './notification-settings.mjs';
import { PushService } from "./push-service.mjs";
import { Connectors, connectorApiMethods, mobileConnectorMethods } from "./connectors.mjs";
import {
  attachmentDataUrl,
  UPLOAD_ATTACHMENT_JSON_LIMIT,
  uploadAttachmentViaChunks,
  validateAttachmentFilename,
} from "./attachments.mjs";
import { DeviceConnections, proxyHttp, proxyWebSocket } from "./proxy.mjs";
import { LocalExecProxy } from "./local-exec-proxy.mjs";
import { handleUpdateProxy, normalizeSelfOrigins } from "./update-proxy.mjs";
import { VncTickets, vncPath, normalizeVncUpgradeUrl, vncUpgradeRejectionLog, NATIVE_APP_VNC_PLATFORMS, BRIDGE_VNC_RETRY, VNC_RETRY_HEADER, VNC_RETRY_ASK, VNC_RETRY_QUERY, windowToken } from "./vnc.mjs";
import { selectionTokenFor, socketPath, withDisplayQuery } from "../runtime/box-desktop-display.mjs";
import { WebClient, rawBody } from "./web-client.mjs";
import { createWebRoutes, webMoved } from "./web-routes.mjs";
import { routeWebHtmlPreview } from "./html-preview.mjs";
import {
  adminMutation,
  bearer,
  check,
  cookie,
  equal,
  hash,
  HttpError,
  jsonBody,
  originFor,
  PAGE_POLICY,
  parseJsonBody,
  RateLimit,
  securityHeaders,
  sendJson,
  verifyPassword,
} from "./security.mjs";
import {
  BOX_QUOTA_PRESETS,
  DEFAULT_USER_PERMISSIONS,
  PRIMARY_USER_ID,
  TenantStore,
  VALID_OWNER_AGENT_ID_RE,
  validateBoxConfig,
  validateTenantBoxSettings,
  validateUserPolicy,
} from "./tenants.mjs";
import {
  agentIdsInAttachmentPath,
  agentRefsByKeyName,
  agentRefsIn,
  attachmentPathMethods,
  deviceRpcPolicy,
  USER_SCOPED_HOST_SETTINGS_KEYS,
} from "./device-rpc-policy.mjs";
import { scopeEventFrame, scopeHostSettingsForUser } from "./event-frame-filter.mjs";
import { readJson } from "./storage.mjs";
import { CanvasLinkOrigins, CanvasStore, configuredCanvasOrigin } from "./canvas-store.mjs";
import { routeCanvas } from "./canvas-http.mjs";
import { routeCanvasApi } from "./canvas-api.mjs";
import { createSpeedTest } from "./speedtest.mjs";
import { SuggestionsService, SuggestionsSettings } from "./suggestions.mjs";
import { createTasksProactiveApi } from "./tasks-proactive-api.mjs";
import { createRunLimitApi } from "./run-limit.mjs";
import { LearningService } from "./learning.mjs";
import { ClientFeatures } from "./client-features.mjs";
import { Experts } from "./experts.mjs";
import { helpCenterConfig, helpCenterUnread, helpWindowUrl, searchHelpCenter } from "./help-center.mjs";
import { HelpCases } from "./help-cases.mjs";
import { SystemAssistants } from "./system-assistant.mjs";
import { JobDescriptions } from "./job-descriptions.mjs";
import { ApprenticeLearning } from "./apprentice-learning.mjs";
import { SkillLearning } from "./skill-learning.mjs";

const publicDir = fileURLToPath(new URL("./public/", import.meta.url));
const assetTypes = { ".html": "text/html", ".js": "text/javascript", ".css": "text/css", ".svg": "image/svg+xml" };
const pages = new Map([["/", "index.html"], ["/admin", "index.html"], ["/admin/", "index.html"], ["/connectors/result", "connector-result.html"]]);
// The pages that are the console itself (the connector result page is shown to every device's browser).
const consolePages = new Set(["/", "/admin", "/admin/"]);

function escapeHtmlText(value) {
  return String(value ?? "")
    .replaceAll("&", "&amp;")
    .replaceAll("<", "&lt;")
    .replaceAll(">", "&gt;")
    .replaceAll('"', "&quot;")
    .replaceAll("'", "&#39;");
}

function sendMemberConsolePage(request, response, webLoginUrl) {
  const isEn = requestLanguage(request.headers?.["accept-language"]) === "en";
  const safeWebUrl = escapeHtmlText(webLoginUrl);
  const title = isEn ? "Admin Console Unavailable · RokBot" : "管理后台仅供管理员使用 · RokBot";
  const heading = isEn ? "This page is for Host administrators only" : "管理后台仅供管理员使用";
  const body = isEn
    ? "Member accounts cannot sign in to the Host admin console. Sign in with your username and password in the RokBot desktop app, mobile app, or web client instead."
    : "普通用户不能登录 Host 管理后台。请使用桌面端、移动端或网页版客户端，凭你的用户名和密码登录。";
  const webCta = isEn ? "Open Web Client Sign-in" : "前往网页版客户端登录";
  const adminCta = isEn ? "Switch to Administrator Sign-in" : "返回管理员登录";
  const html = `<!doctype html><html lang="${isEn ? "en" : "zh-CN"}"><head><meta charset="utf-8" /><meta name="viewport" content="width=device-width,initial-scale=1" /><title>${title}</title><style>body{margin:0;min-height:100vh;display:grid;place-items:center;padding:24px;background:#111318;color:#eef2f7;font:15px/1.6 system-ui,-apple-system,sans-serif}.card{max-width:440px;width:100%;padding:28px;border:1px solid #262b36;border-radius:16px;background:#181b22}h1{margin:0 0 12px;font-size:20px;line-height:1.35}p{margin:0 0 20px;color:#b8c1d1}.actions{display:flex;flex-wrap:wrap;gap:10px}.btn{display:inline-flex;align-items:center;justify-content:center;padding:10px 16px;border-radius:999px;text-decoration:none;font-weight:600;font-size:14px}.primary{background:#eef2f7;color:#111318}.secondary{border:1px solid #353c4a;color:#eef2f7}</style></head><body><main class="card"><h1>${heading}</h1><p>${body}</p><div class="actions"><a class="btn primary" href="${safeWebUrl}">${webCta}</a><a class="btn secondary" href="/admin">${adminCta}</a></div></main></body></html>`;
  const payload = Buffer.from(html);
  response.writeHead(403, {
    "content-type": "text/html; charset=utf-8",
    "content-length": payload.length,
    "cache-control": "no-store",
    "x-rokbot-error": "member-console-closed",
  });
  return response.end(payload);
}
// Admin assets are served from a fixed listing taken at startup.
const publicAssets = new Set(readdirSync(publicDir).filter((name) => [".js", ".css", ".svg"].includes(extname(name))));
const adminCookie = "rokbot_admin";
// Preference reads of the mobile Auto-review switch (PrReviewPreferencesService.fetchPreferences).
const localPreferenceRpcPaths = new Set([
  "/aiserver.v1.DashboardService/GetTeamAdminSettingsOrEmptyIfNotInTeam",
  "/aiserver.v1.BackgroundComposerService/GetBackgroundComposerUserSettings",
]);
const VIRTUAL_COMPUTER_RPCS = new Set(["getForeverBoxStatus", "ensureForeverBox", "handBackForeverBox"]);
/**
 * Whether the box's desktop is on, read the way the runtime reads it (remoteBoxDesktopOptions):
 * 0, false, off or no turn it off. The release compose files default it to 0.
 */
export function remoteDesktopOn(env = process.env) {
  return !['0', 'false', 'off', 'no'].includes(String(env.ROKBOT_REMOTE_BOX_DESKTOP ?? '').trim().toLowerCase());
}
const BOT_CREATE_RPCS = new Set(["createAgent", "createGroup", "duplicateAgent", "createAgentFromTemplate"]);
const AUTOMATION_RPCS = new Set([
  "createAgentAutomation",
  "updateAgentAutomation",
  "deleteAgentAutomation",
  "setAgentAutomationEnabled",
  "runAgentAutomationNow",
  "rerunAutomationFromCard",
  "acceptAutomationSuggestion",
  "getAutomationWebhookCredential",
  "runAutomationWebhook",
]);
const VOICE_RPCS = new Set([
  "transcribeAudio",
  "previewVoice",
  "recordVoiceCall",
  "setVoiceCallPresence",
  "getVoiceCall",
  "nudgeVoiceCall",
  "readVoiceCallSentMessages",
]);
const bootAt = new Date().toISOString();
function endpoint(value) {
  const url = new URL(value);
  if (
    !["http:", "https:"].includes(url.protocol) ||
    url.username ||
    url.password ||
    url.pathname !== "/" ||
    url.search ||
    url.hash
  )
    throw new Error(
      "Server endpoint must be an HTTP(S) origin without credentials",
    );
  return url;
}
/**
 * Issue #61: a direct loopback request is the Host's own process (it resolves what the request carries),
 * so it is the one place a request can name a viewer target without going through the session probe.
 * Browsers always send Host/Origin and arrive through the listening socket, never as loopback peers.
 */
function isLoopbackPeer(request) {
  const address = request.socket?.remoteAddress;
  if (address === undefined) return request.headers.host === undefined;
  return address === '127.0.0.1' || address === '::1' || address === '::ffff:127.0.0.1';
}
function configuredTarget(request, configured) {
  // Everything except the Host itself keeps the configured desktop: the viewer target is resolved
  // from the running session, and a client must not be able to point the proxy at another port.
  const requested = request.headers['x-rokbot-vnc-target'];
  if (typeof requested !== 'string' || !isLoopbackPeer(request) || request.headers.host !== undefined) return configured;
  try {
    const url = new URL(requested);
    return ['http:', 'https:'].includes(url.protocol) ? url : configured;
  } catch {
    return configured;
  }
}
/**
 * A ticket that names a window always marks the target with it: proxies reuse one `URL`, so the window
 * cannot ride on the object, and a Host-restarted fresh ticket (#158) has already lost its display.
 */
function configuredWindow(target, slot, window) {
  if (!window) return target;
  const marked = new URL(target.href);
  marked.searchParams.set('token', String(window));
  return marked;
}
function isDirectLoopback(request) {
  if (
    request.headers["x-forwarded-host"] ||
    request.headers["x-forwarded-for"] ||
    request.headers["forwarded"] ||
    request.headers["x-forwarded-proto"] === "https"
  ) {
    return false;
  }
  const host = String(request.headers.host ?? "").trim().toLowerCase();
  return /^(?:127\.0\.0\.1|localhost|\[::1\])(?::\d{1,5})?$/.test(host);
}

const BOX_UNAVAILABLE_STATUSES = new Set(['disabled', 'stopped', 'unavailable']);

/**
 * Rewrite `getForeverBoxStatus` / `ensureForeverBox` reply `vncUrl`/`forkVncUrl` and attach
 * `boxState` using the Bot's box resolution from `boxRouter`.
 */
export function rewriteBoxDesktopForReply(value, requestedAgentId, boxRouter) {
  if (!value || typeof value !== 'object' || Array.isArray(value)) return value;
  const agentId =
    (typeof value.agentId === 'string' && value.agentId.trim()) ||
    (typeof requestedAgentId === 'string' && requestedAgentId.trim()) ||
    null;
  if (!agentId) {
    return {
      ...value,
      boxState: {
        state: value?.state ?? null,
        resolved: false,
        reason: 'no-agent-id',
      },
    };
  }
  try {
    const inspected = boxRouter?.inspectBot?.(agentId);
    if (!inspected || typeof inspected !== 'object') {
      return {
        ...value,
        boxState: {
          resolved: false,
          reason: 'resolve-failed',
        },
      };
    }
    const box = inspected.box ?? null;
    const boxId = box?.id ?? null;
    const boxName = box?.name ?? null;
    const next = { ...value };
    const isUsableBox =
      inspected.mode === 'box' &&
      inspected.available === true &&
      box?.enabled !== false &&
      !BOX_UNAVAILABLE_STATUSES.has(box?.status);
    if (isUsableBox) {
      let desktop = null;
      let desktopThrew = false;
      try {
        desktop = boxRouter?.desktopUrlForBot?.(agentId) ?? null;
      } catch (err) {
        desktopThrew = true;
        const errName = err && typeof err === 'object' && err.name ? String(err.name) : 'Error';
        const errMessage =
          err && typeof err === 'object' && 'message' in err ? String(err.message) : String(err);
        console.warn(`[vnc] box desktop rewrite failed for ${agentId}: ${errName}: ${errMessage}`);
      }
      if (desktopThrew) {
        return {
          ...value,
          boxState: {
            resolved: false,
            reason: 'resolve-failed',
          },
        };
      }
      if (!desktop) {
        const conn = inspected.connection ?? null;
        const host = conn?.host ? String(conn.host) : 'none';
        const executionUrl = conn?.executionUrl ? 'present' : 'absent';
        console.warn(
          `[vnc] box desktop unresolved for ${agentId}: mode=${inspected.mode} available=${inspected.available} status=${box?.status ?? 'unknown'} host=${host} executionUrl=${executionUrl}`,
        );
        // The box runs, but its desktop address could not be computed: leaving the deployment-wide
        // `vncUrl` in place would show a viewer that looks connected to the wrong computer, so it is
        // cleared and the state says "running, no address yet" rather than "running".
        return {
          ...value,
          vncUrl: null,
          forkVncUrl: null,
          boxState: {
            state: 'starting',
            resolved: false,
            boxId,
            boxName,
            source: 'registry',
            reason: 'desktop-unresolved',
          },
        };
      }
      const withOriginalDisplayPath = (targetUrl, originalUrl) => {
        try {
          const dest = new URL(targetUrl);
          if (dest.searchParams.has('path')) return dest.href;
          const orig = new URL(originalUrl);
          const rawPath = orig.searchParams.get('path');
          if (!rawPath) return dest.href;
          const socket = new URL(rawPath, 'http://vnc.invalid/');
          if (socket.origin !== 'http://vnc.invalid' || socket.pathname !== '/websockify') {
            return dest.href;
          }
          const display = windowToken(socket.searchParams.get('token'));
          if (!display) return dest.href;
          dest.searchParams.set('path', `websockify?token=${display}`);
          return dest.href;
        } catch {
          return targetUrl;
        }
      };
      if (typeof value.vncUrl === 'string' && value.vncUrl) {
        next.vncUrl = withOriginalDisplayPath(desktop, value.vncUrl);
      }
      // A fork desktop is a window of the same box, so it follows the same address.
      if (typeof value.forkVncUrl === 'string' && value.forkVncUrl) {
        next.forkVncUrl = withOriginalDisplayPath(desktop, value.forkVncUrl);
      }
      next.boxState = {
        state: 'running',
        resolved: true,
        boxId,
        boxName,
        source: 'registry',
      };
      return next;
    }
    if (inspected.mode === 'unavailable' || inspected.mode === 'box') {
      next.vncUrl = null;
      next.forkVncUrl = null;
      next.boxState = {
        state: 'absent',
        resolved: true,
        boxId,
        boxName,
        reason: inspected.reason ?? null,
        code: inspected.code ?? null,
      };
      return next;
    }
    if (inspected.mode === 'none') {
      next.vncUrl = null;
      next.forkVncUrl = null;
      next.boxState = {
        state: 'absent',
        resolved: true,
        boxId: null,
        boxName: null,
        reason: inspected.reason ?? null,
        ...(inspected.code !== undefined ? { code: inspected.code } : {}),
      };
      return next;
    }
    return {
      ...value,
      boxState: {
        resolved: false,
        reason: 'resolve-failed',
      },
    };
  } catch {
    return {
      ...value,
      boxState: {
        resolved: false,
        reason: 'resolve-failed',
      },
    };
  }
}

export async function createSelfHostServer(options = {}) {
  // Primary ROKBOT_* env vars with GROKBOT_* fallback for smooth .env migration.
  const dataDir = resolve(
    options.dataDir ?? process.env.ROKBOT_DATA_DIR ?? process.env.GROKBOT_DATA_DIR ?? "/data",
  );
  const vault = new Vault(dataDir, { keyFile: options.vaultKeyFile });
  await mkdir(dataDir, { recursive: true, mode: 0o700 });
  // Auto-approve rules (#85): read here and by the Host extension (host/runtime/auto-approve-rules.mjs)
  // from the same file, auto-approve-rules.json; default mode off. A missing file is the initial state.
  const autoApproveStore = createAutoApproveStore({ dataDir,
    log: message => console.warn(`[auto-approve] ${message}`) });
  void autoApproveStore.loadForAdmin().catch(error => console.warn(`[auto-approve] ${error.message}`));
  const hostUrl = endpoint(
    options.hostUrl ??
      process.env.ROKBOT_INTERNAL_HOST_URL ??
      process.env.GROKBOT_INTERNAL_HOST_URL ??
      "http://127.0.0.1:1340",
  );
  const publicUrl = options.publicUrl ?? process.env.ROKBOT_PUBLIC_URL ?? process.env.GROKBOT_PUBLIC_URL;
  const webPublicUrl = options.webPublicUrl ?? process.env.ROKBOT_WEB_PUBLIC_URL ?? process.env.GROKBOT_WEB_PUBLIC_URL;
  const canonical = publicUrl ? endpoint(publicUrl).origin : null;
  const webCanonical = webPublicUrl ? endpoint(webPublicUrl).origin : null;
  if (webCanonical && canonical && webCanonical === canonical) {
    throw new Error("ROKBOT_WEB_PUBLIC_URL must differ from ROKBOT_PUBLIC_URL");
  }
  const configuredPort = (primary, legacy) => {
    const raw = process.env[primary] ?? process.env[legacy];
    if (raw === undefined || raw === "") return null;
    const port = Number(raw);
    return Number.isInteger(port) && port >= 1 && port <= 65535 ? port : null;
  };
  const publicPorts = {
    main: options.publicPort ?? configuredPort("ROKBOT_PUBLIC_PORT", "GROKBOT_PUBLIC_PORT"),
    web: options.webPublicPort ?? configuredPort("ROKBOT_WEB_PUBLIC_PORT", "GROKBOT_WEB_PUBLIC_PORT"),
  };
  const requestOrigin = (request, web = false) =>
    originFor(request, network.isIngress(request) || isDirectLoopback(request) ? "" : (web ? webCanonical : canonical));
  const clientOriginFor = (request, web = false) => {
    if (network.isIngress(request) || isDirectLoopback(request)) {
      return originFor(request, "");
    }
    const proxied = Boolean(
      request.headers["x-forwarded-host"] ||
      request.headers["x-forwarded-for"] ||
      request.headers["forwarded"] ||
      request.headers["x-forwarded-proto"] === "https",
    );
    if (!proxied) {
      const reqOrigin = originFor(request, "");
      const configured = web ? webCanonical : canonical;
      try {
        if (!configured || new URL(reqOrigin).host !== new URL(configured).host) {
          return reqOrigin;
        }
      } catch {
        return reqOrigin;
      }
    }
    return requestOrigin(request, web);
  };
  const updatesOriginFor = clientOriginFor;
  const webhookOrigin = (request, origin) =>
    resolveWebhookOrigin({ canonical, requestOrigin: origin, isIngress: network.isIngress(request) });
  const hostDataDir = resolve(
    options.hostDataDir ??
      process.env.ROKBOT_HOST_DATA_DIR ??
      process.env.GROKBOT_HOST_DATA_DIR ??
      join(dataDir, "host-data"),
  );
  const attachmentUrlRoot =
    options.attachmentUrlRoot ??
    process.env.ROKBOT_ATTACHMENT_URL_ROOT ??
    process.env.GROKBOT_ATTACHMENT_URL_ROOT ??
    hostDataDir;
  const tokenFile =
    options.tokenFile ?? process.env.ROKBOT_INTERNAL_HOST_TOKEN_FILE ?? process.env.GROKBOT_INTERNAL_HOST_TOKEN_FILE;
  const internalToken =
    options.internalToken ??
    (tokenFile ? (await readFile(tokenFile, "utf8")).trim() : null);
  if (internalToken && !/^[A-Za-z0-9_-]{32,256}$/.test(internalToken))
    throw new Error("Invalid internal Host credential");
  // The desktop viewer must name the box's token instance (6081), not the image's own noVNC (6080):
  // 6080 is pinned to :1 and has no token plugin, so it ignores `?token=N` and always shows the empty
  // :1 desktop - the cause of issue #61. 6081 picks the display its token names (`?token=N` ->
  // localhost:5900 + N). The default therefore is 6081, the same box endpoint both slots use; the
  // fork slot keeps its own variable for older deployments, but its default no longer differs.
  const targets = {
    desktop: endpoint(
      options.vncUrl ?? process.env.ROKBOT_VNC_URL ?? process.env.GROKBOT_VNC_URL ?? "http://127.0.0.1:6081",
    ),
    fork: endpoint(
      options.forkVncUrl ??
        process.env.ROKBOT_FORK_VNC_URL ??
        process.env.GROKBOT_FORK_VNC_URL ??
        "http://127.0.0.1:6081",
    ),
  };
  if (targets.desktop.port === '6080' || targets.fork.port === '6080')
    console.warn(
      "[vnc] the viewer target names the image's fixed :1 noVNC on port 6080, which ignores the display token; " +
        "point ROKBOT_VNC_URL (and ROKBOT_FORK_VNC_URL) at the token instance http://box:6081",
    );
  // The configured targets above are the box's shared noVNC (6081). The session the agent draws on
  // is resolved per request by executionNode.viewerTarget(); a request only falls back to the
  // configured target when that resolution fails, and the state says it is a fallback.
  // The viewer page (GET/HEAD) is what the Host checks a display with; its own probe uses POST, so a
  // page request is never resolved again for recursion. The socket (upgrade) is not a page either.
  const desktopPage = (request, path, slot) => ['GET', 'HEAD'].includes(request.method)
    && request.headers.upgrade === undefined
    && new RegExp(`^/vnc/\${slot}/vnc(?:_lite|_auto)?\.html$`).test(path);
  // The box's shared websockify only accepts an Origin that is its own page: its socket upgrade from
  // the same display selection (the tamper test the image's bridge logs as "Origin not allowed"), or
  // the page fetched from the Host's proxy address. proxy.mjs drops the browser's Origin on the way
  // upstream, so the Host names the one these slots need (issue #61).
  const viewerOrigin = (access, request) => {
    if (request.headers.upgrade?.toLowerCase() === 'websocket') {
      // noVNC's origin for the socket is the page it came from. An Origin is a bare scheme://host:port:
      // the box bridge (box-websockify.py `origin_authority`) refuses one with a query, so the display
      // token travels only in the socket path.
      return new URL(access.target).origin;
    }
    const raw = String(request.headers.origin ?? '');
    // The page's own requests carry the Host's proxy address; the upstream meets it as that address.
    return String(request.headers.host) === new URL(access.target).host && /^https?:\/\//i.test(raw)
      ? raw.replace(/\/+$/, '') : new URL(access.target).origin;
  };
  /**
   * The viewer page and the noVNC assets keep the request's own path and query; the upstream reconnects
   * to the same origin, which already selects the display. Only the WebSocket upgrade names the display
   * itself (the `path=` socket of the page), so the session's token is added there (issue #61).
   */
  const upstreamPath = (access, request) => request.headers.upgrade?.toLowerCase() === 'websocket'
    ? withDisplayQuery(socketPath(access.path), access.displayQuery ?? '')
    : access.path;
  const viewerTargetFor = async (request, slot, window = null) => {
    const configured = configuredTarget(request, targets[slot]);
    // Serving noVNC's page is how the Host checks a resolved display; asking again would recurse.
    if (desktopPage(request, request.url?.split('?')[0] ?? '', slot)) return configuredWindow(configured, slot, window);
    try {
      // A socket names the window its page was opened on; the Host checks that window before it
      // forwards to another display (issue #175: the box's fork token can be missing).
      const resolved = window
        ? await executionNode.viewerTargetForWindow(slot, window)
        : await executionNode.viewerTarget(slot);
      if (!resolved) return configured;
      // The origin is validated on its own; the display selection is carried as a query beside it.
      const target = endpoint(resolved.target);
      const query = String(resolved.query ?? '').replace(/^\?/, '');
      if (!query) return configuredWindow(target, slot, window);
      target.search = `?${query}`;
      return target;
    } catch (error) {
      console.warn(`[vnc] ${slot} viewer target could not be resolved: ${error?.message ?? error}`);
      return configuredWindow(configured, slot, window);
    }
  };
  const auth = await new Auth(dataDir, options.authOptions).load();
  const tenants = await new TenantStore(dataDir, {
    hostDataDir,
    ...(options.boxImage ? { defaultBoxImage: options.boxImage } : {}),
  }).load();
  const webClient = await new WebClient(dataDir, { auth }).load();
  const models = new Models(dataDir, {
    filename: options.modelFile ?? process.env.ROKBOT_MODEL_ENV ?? process.env.GROKBOT_MODEL_ENV,
    onModelSaved: options.onModelSaved,
    onModelForceReload: options.onModelForceReload ?? options.onModelSaved,
    getReloadStatus: options.getReloadStatus,
    getRunningTurns: options.getRunningTurns ?? readCoreRunningTurns,
    ...(options.forceGraceMs !== undefined ? { forceGraceMs: options.forceGraceMs } : {}),
    fetchImpl: options.modelFetch,
    autoSync: options.modelAutoSync !== false,
  });
  const modelSettings = await new DeviceModelSettings(dataDir).load();
  const updates = await new UpdatesManager(dataDir, {
    updateDir: options.updateDir,
    maxUploadBytes: options.maxUploadBytes,
    maxDeltaBytes: options.maxDeltaBytes,
  }).load();
  const library = await new Library(dataDir).load();
  // Canvases are written by the bot runtime; this service only reads and serves them.
  const canvasStore = new CanvasStore(dataDir), canvasLinks = new CanvasLinkOrigins(dataDir);
  const speech = await new Speech(dataDir).load();
  const voiceConfig = await new VoiceConfig(dataDir, { speech }).load();
  const synthesis = new VoiceSynthesis(voiceConfig);
  const audioSpeech = new AudioSpeech({ synthesis, env: options.speechEnv ?? process.env });
  const mediaSettings = await new MediaSettings(dataDir).load(), webSettings = await new WebSettings(dataDir).load();
  const mediaServices = await new MediaServices(dataDir).load(), webServices = new WebServices(dataDir);
  const avatarImage = new AvatarImage({ media: mediaServices,
    // A Host without a default image model says so in the pane's own "rejected" style (readable reason).
    isServiceConfigured: () => mediaServices.available('image').catch(() => true) });
  const harness = await new HarnessSettings(dataDir).load();
  const autoCompactionSettings = await new AutoCompactionSettings(dataDir).load();
  const prompts = await new PromptSettings(dataDir).load();
  const skills = await new Skills(dataDir, { hostDataDir }).load();
  await provisionTeachSkill(skills);
  const network = await new TailcatNetwork(dataDir, options.tailcatOptions).load();
  const tenantBoxes =
    options.tenantBoxes ??
    new TenantBoxManager({
      tenants,
      ...(options.boxImage ? { boxImage: options.boxImage } : {}),
      ...(options.boxDocker ? { docker: options.boxDocker } : {}),
      ...(options.boxManagerUrl ? { managerUrl: options.boxManagerUrl } : {}),
      ...(options.boxManagerToken ? { managerToken: options.boxManagerToken } : {}),
      ...(options.boxManagerFetch ? { fetchImpl: options.boxManagerFetch } : {}),
    });
  // A built-in box has no execution node (issue #92): the viewer's display is resolved against the
  // shared noVNC named by ROKBOT_VNC_URL, the same origin the desktop slot already forwards to.
  const executionNode = await new ExecutionNode(dataDir, { network,
    tenantBoxes,
    hostDataDir,
    boxViewerOrigin: targets.desktop.origin,
    builtinBox: /^(1|true|yes|on)$/i.test(String(process.env.ROKBOT_BOX_BUILTIN ?? '')),
    instaboxFactory: options.instaboxFactory ?? null }).load();
  /**
   * The box desktop address for the Bot a `getForeverBoxStatus` reply is about.
   *
   * Upstream builds that reply's `vncUrl` from the deployment-wide ROKBOT_BOX_HOST, so every Bot got the
   * same desktop no matter which box it was bound to. Rewrite it here, before the ticket is attached,
   * with the address of the box this Bot actually runs on. The reply is left untouched whenever the
   * Bot's box cannot name a better desktop (no box, no desktop, or a local box reached in-process).
   */
  const boxDesktopForReply = (value, requestedAgentId) =>
    rewriteBoxDesktopForReply(value, requestedAgentId, executionNode.boxRouter);
  const profile = await new Profile(dataDir).load();
  const userProfilePhoto = new UserProfilePhoto({ profile, origin: request => requestOrigin(request) });
  // OAuth callbacks always return to the deployment domain, never to an ad-hoc request host.
  const deployOriginForOAuth = () => (canonical ? new URL(canonical).origin : null);
  const connectors = await new Connectors(dataDir, {
    deployOrigin: deployOriginForOAuth,
    actorActive: actor => actor?.kind === "device" ? Boolean(auth.device(actor.id)) :
      actor?.kind === "admin" && auth.store.value.sessions.some(item => item.hash === actor.hash && item.expiresAt > Date.now()),
  }).load();
  const federation = await new Federation(dataDir, { profile, network, hostCall: internalHostClient(hostUrl, internalToken) }).load();
  const push = await new PushService(dataDir, auth, {
    ...options.pushOptions,
    enabled: () => federation.role() === "primary",
    canDeliver: (dev, item) =>
      !item?.agentId ||
      item.agentId === "system" ||
      tenants.canAccessAgent(dev.userId ?? PRIMARY_USER_ID, item.agentId),
  }).load();
  const plugins = await new Plugins(dataDir, { connectors, skills, hostCall: internalHostClient(hostUrl, internalToken) }).load();
  const applications = await new Applications({ connectors, plugins, hostCall: internalHostClient(hostUrl, internalToken) }).load();
  const webhooks = await new Webhooks(dataDir).load();
  const automationWebhooks = await new AutomationWebhooks(dataDir).load();
  const sharing = await new Sharing(dataDir, { skills, plugins, profile, publicUrl: canonical,
    hostCall: internalHostClient(hostUrl, internalToken) }).load();
  const migration = await new Migration(dataDir, { skills, library, hostCall: internalHostClient(hostUrl, internalToken) }).load();
  // A Bot's reply also prepares the input suggestions of that chat (SuggestionsService.prefetch).
  let suggestionsForReplies = null;
  const notifications = await new Notifications(dataDir, { onPublish: item => {
    try { suggestionsForReplies?.onAgentNotification(item); } catch {}
    return push.enqueue(item);
  } }).load();
  const notificationSettings = await new NotificationSettings(dataDir).load();
  // 「添加新设备」: a signed-in device makes a pairing code for its own account (device-self-pairing.mjs).
  const selfPairing = await createSelfPairing({ auth, dataDir, ...(options.selfPairingLimit ? { limit: options.selfPairingLimit } : {}) });
  const tickets = new VncTickets(auth, options.ticketOptions);
  const connections = new DeviceConnections();
  federation.onRoleChange = () => connections.close();
  function userPermissionsFor(found) {
    // The Host's desktop is off (ROKBOT_REMOTE_BOX_DESKTOP=0, the release default): nobody has a
    // screen to look at, so every account answers as one whose computer permission is off.
    const desktop = remoteDesktopOn() ? {} : { virtualComputer: false };
    if (found?.role === "admin") {
      return { ...DEFAULT_USER_PERMISSIONS, allowModelSwitch: true, ...desktop };
    }
    return { ...tenants.policyForUser(found?.userId ?? PRIMARY_USER_ID).permissions, ...desktop };
  }
  function revokeUserVncTickets(targetId) {
    for (const dev of auth.devices({ userId: targetId })) {
      tickets.revoke(dev.id);
    }
  }
  const voiceCallAudio = new VoiceCallAudioCache(dataDir);
  const voice = new Voice({ config: voiceConfig, speech, synthesis, auth, connections,
    audioCache: voiceCallAudio,
    hostCall: internalHostClient(hostUrl, internalToken),
    hostEvents: internalHostEvents(hostUrl, internalToken),
    canUseVoice: (dev) => userPermissionsFor(dev).voice !== false });
  const modelContextSyncIntervalMs = options.modelContextSyncIntervalMs ?? 6 * 60 * 60_000;
  const modelContextSyncTimer = options.modelAutoSync !== false && modelContextSyncIntervalMs > 0
    ? setInterval(() => {
      void models.getSyncSettings().then(syncSettings => {
        if (syncSettings.autoSync) return models.syncAllProviders({ onlyAuto: true });
      }).catch(error => console.warn(`[models] periodic context sync failed: ${error.message}`));
    }, modelContextSyncIntervalMs)
    : null;
  modelContextSyncTimer?.unref();
  const desktopCapabilities = new DesktopCapabilities({ authenticate: device, connections, internalToken, enabled: () => harness.current().macComputer });
  const browserProviders = new DesktopBrowserProviders({ authenticate: device, connections, hostUrl, internalToken, enabled: key => harness.current()[key] });
  const localExecProxy = new LocalExecProxy({ authenticate: device, connections, hostUrl, internalToken });
  let executionRevision = executionNode.active()?.revision;
  const limiter = options.rateLimit ?? new RateLimit();
  const speedTest = createSpeedTest({ limiter });
  const suggestionsSettings = await new SuggestionsSettings(dataDir).load();
  const suggestions = await new SuggestionsService({
    models,
    settings: suggestionsSettings,
    hostCall: internalHostClient(hostUrl, internalToken),
    dataDir,
    fetchImpl: options.suggestionsFetch,
    ...options.suggestionsOptions,
  }).load();
  suggestionsForReplies = suggestions;
  const configBackup = createConfigBackup({
    profile,
    harness,
    notificationSettings,
    autoCompactionSettings,
    suggestionsSettings,
    prompts,
    skills,
    plugins,
    connectors,
    webhooks,
  });
  const canAccessAgent = (userId, agentId) => tenants.canAccessAgent(userId ?? PRIMARY_USER_ID, agentId);
  const runLimitApi = createRunLimitApi({ dataDir, hostCall: internalHostClient(hostUrl, internalToken) });
  const tasksProactiveApi = createTasksProactiveApi({
    dataDir,
    hostCall: internalHostClient(hostUrl, internalToken),
    canAccessAgent,
    listAccessibleAgentIds: async (uid) => {
      const status = await hostStatus({ userId: uid });
      return status.connected ? status.agents.map((item) => item.id) : [];
    },
    limiter,
  });
  // One 「系统助手」 per enabled account while the help center is configured (system-assistant.mjs).
  const helpCenter = () => helpCenterConfig(options.helpEnv ?? process.env);
  const systemAssistants = await new SystemAssistants({ dataDir, hostCall: internalHostClient(hostUrl, internalToken),
    enabled: () => helpCenter().enabled,
    users: () => auth.users(),
    assign: (agentId, found) => tenants.assignAgentOwner(agentId, found.id ?? PRIMARY_USER_ID, found.tenantId),
    release: (agentId) => tenants.removeAgents([agentId]),
    ...options.systemAssistantOptions }).load();
  if (options.systemAssistantOptions?.start !== false) systemAssistants.start();
  // Conversation context and daily failure cases for the help center (help-cases.mjs); read only.
  const helpCases = new HelpCases({ dataDir, hostDataDir, env: options.helpEnv ?? process.env, config: helpCenter,
    users: () => auth.users(), listAgents: () => internalHostClient(hostUrl, internalToken)('listAgents', {}),
    canAccessAgent: (userId, agentId) => tenants.canAccessAgent(userId, agentId),
    redactor: () => vault.redactor(), isSystemAssistant: (agentId) => systemAssistants.has(agentId),
    hostVersion: async () => (await readHostVersion()) ?? '', ...options.helpCasesOptions });
  if (options.helpCasesOptions?.start !== false) await helpCases.start();
  // The system assistant is not one of the Bots an account adds, so it does not count toward the limit.
  const ownBotCount = (uid) => [...tenants.agentIdsForUser(uid)].filter((id) => !systemAssistants.has(id)).length;
  // A new apprentice learns its job first (apprentice-learning.mjs), then joins regular learning.
  let apprentices = null;
  const learning = await new LearningService({
    dataDir,
    connectors,
    models,
    hostCall: internalHostClient(hostUrl, internalToken),
    // The system assistant answers from the help center, not the knowledge base.
    ownsAgent: (agentId) => tenants.canAccessAgent(PRIMARY_USER_ID, agentId) && !systemAssistants.has(agentId),
    skipAgent: (agentId) => apprentices?.isLearning(agentId) === true,
    ...options.learningOptions,
  }).load();
  learning.start();
  const clientFeatures = await new ClientFeatures({ dataDir, desktop: remoteDesktopOn,
    fixedBots: (uid) => [systemAssistants.agentFor(uid ?? PRIMARY_USER_ID)].filter(Boolean),
    canAccess: canAccessAgent,
    users: () => auth.users().map((user) => ({ id: user.id, name: user.displayName || user.username || user.id })) }).load();
  const jobDescriptions = await new JobDescriptions({ dataDir, connectors, applications, ...options.jobDescriptionOptions }).load();
  jobDescriptions.start();
  // The GitHub token (optional) stays in this process: the runtime and the Bots' boxes are started
  // from this environment later, so it is taken out of it here.
  const githubToken = options.githubToken ?? process.env.ROKBOT_GITHUB_TOKEN ?? "";
  delete process.env.ROKBOT_GITHUB_TOKEN;
  const skillLearning = await new SkillLearning({ dataDir, hostCall: internalHostClient(hostUrl, internalToken),
    complete: (agentId, messages, opts) => learning.complete(agentId, messages, opts), token: githubToken, ...options.skillLearningOptions }).load();
  apprentices = new ApprenticeLearning({ hostCall: internalHostClient(hostUrl, internalToken), jobDescriptions, learning, skills: skillLearning,
    ...options.apprenticeOptions });
  if (options.apprenticeOptions?.start !== false) apprentices.start();
  // A copy of an expert is a new Bot of the account that asked: the same permission and the same
  // limit as "New Bot", and the owner is on record before the Bot exists.
  const experts = await new Experts({ dataDir, hostCall: internalHostClient(hostUrl, internalToken),
    allow: (found) => {
      const perms = userPermissionsFor(found);
      check(perms.createBots !== false, 403, "管理员已关闭该账号添加成员的权限");
      if (typeof perms.maxBots === "number" && found.role !== "admin")
        check(ownBotCount(found.userId ?? PRIMARY_USER_ID) < perms.maxBots, 403, `已达到管理员设置的数量上限（${perms.maxBots} 个）`);
    },
    assign: (agentId, found) => tenants.assignAgentOwner(agentId, found.userId ?? PRIMARY_USER_ID, found.tenantId),
    release: (agentId) => tenants.removeAgents([agentId]),
    excluded: (agentId) => systemAssistants.has(agentId) }).load();
  const usageFilterFor = (userId, isAdmin) =>
    isAdmin || !userId ? null : (row) => Boolean(row?.agentId && canAccessAgent(userId, row.agentId));
  // ?timeZone= (default: the Host's) and an optional ?period=today|7d|30d to return one period.
  const usage = (url, { userId = null, isAdmin = true } = {}) => {
    const timeZone = url.searchParams.get('timeZone') || process.env.TZ || 'UTC', period = url.searchParams.get('period') || undefined;
    try { new Intl.DateTimeFormat('en', { timeZone }).format(); }
    catch { throw new HttpError(400, 'Invalid time zone'); }
    if (period && !USAGE_PERIODS.some(item => item.id === period)) throw new HttpError(400, 'Invalid period');
    return usageSummary(join(dataDir, 'usage'), timeZone, new Date(), { period, rowFilter: usageFilterFor(userId, isAdmin) });
  };
  // The usage report (host/runtime/usage-report.mjs): ?timeZone=&range=today|7d|30d|all|custom
  // (&from=&to= local dates), filters ?model=&provider=&profile=&kind=&agent=&status=, a page of
  // requests ?offset=&limit=, or ?export=csv for every request as { filename, csv, count }.
  // Bot and model profile names are looked up here; the ledger keeps only their ids.
  const usageHostCall = internalHostClient(hostUrl, internalToken);
  let usageNamesCache = null;
  const usageNames = async (userId = null, isAdmin = true) => {
    if (!usageNamesCache || Date.now() - usageNamesCache.at >= 30000) {
      const [agents, config] = await Promise.all([
        usageHostCall('listAgents', {}, { signal: AbortSignal.timeout(4000) }).catch(() => null),
        models.publicConfig().catch(() => null),
      ]);
      const names = {
        agents: new Map((Array.isArray(agents) ? agents : []).filter(item => item?.id).map(item => [item.id, String(item.name ?? '').slice(0, 120) || item.id])),
        profiles: new Map((config?.profiles ?? []).filter(item => item?.id).map(item => [item.id, item.name || item.model || item.id])),
        providers: new Map((config?.providers ?? []).filter(item => item?.id).map(item => [item.id, item.name || item.id])),
      };
      // A failed bot lookup is retried on the next request instead of caching empty names.
      if (Array.isArray(agents)) usageNamesCache = { at: Date.now(), names };
      if (!Array.isArray(agents) && !usageNamesCache) {
        if (isAdmin || !userId) return names;
        return { ...names, agents: new Map() };
      }
    }
    const cached = usageNamesCache.names;
    if (isAdmin || !userId) return cached;
    return {
      ...cached,
      agents: new Map([...cached.agents.entries()].filter(([id]) => canAccessAgent(userId, id))),
    };
  };
  // Optional prices per model, per million tokens: { "model": { "input": 2, "output": 8, "cached": 0.5 } }.
  const usagePrices = async () => {
    try {
      const value = JSON.parse(await readFile(join(dataDir, 'usage-prices.json'), 'utf8'));
      return value && typeof value === 'object' && !Array.isArray(value) ? value : null;
    } catch { return null; }
  };
  const usageReportFor = async (url, { userId = null, isAdmin = true } = {}) => {
    const query = url.searchParams, timeZone = query.get('timeZone') || process.env.TZ || 'UTC';
    try { new Intl.DateTimeFormat('en', { timeZone }).format(); }
    catch { throw new HttpError(400, 'Invalid time zone'); }
    const filters = Object.fromEntries(['model', 'provider', 'profile', 'kind', 'agent', 'status']
      .map(key => [key, query.get(key) || undefined]).filter(([, value]) => value));
    if (!isAdmin && userId && filters.agent && !canAccessAgent(userId, filters.agent)) {
      throw new HttpError(404, 'Bot 不存在');
    }
    const options = { timeZone, range: query.get('range') || '7d', from: query.get('from') || undefined, to: query.get('to') || undefined,
      filters, offset: Number(query.get('offset') ?? 0), limit: Number(query.get('limit') ?? 50),
      names: await usageNames(userId, isAdmin), prices: await usagePrices(), rowFilter: usageFilterFor(userId, isAdmin) };
    try {
      return query.get('export') === 'csv' ? await usageExport(join(dataDir, 'usage'), options) : await usageReport(join(dataDir, 'usage'), options);
    } catch (error) {
      if (error instanceof UsageReportError) throw new HttpError(400, error.message);
      throw error;
    }
  };
  // Money only (GET /local/usage/cost, host/runtime/usage-report.mjs usageCost()): what the clients
  // show to people who should not see tokens or models. Priced like the report.
  const usageCostFor = async (url, { userId = null, isAdmin = true } = {}) => {
    const timeZone = url.searchParams.get('timeZone') || process.env.TZ || 'UTC';
    try { new Intl.DateTimeFormat('en', { timeZone }).format(); }
    catch { throw new HttpError(400, 'Invalid time zone'); }
    return usageCost(join(dataDir, 'usage'), { timeZone, names: await usageNames(userId, isAdmin), prices: await usagePrices(),
      rowFilter: usageFilterFor(userId, isAdmin) });
  };
  const sockets = new Set();
  function device(request, web = false) {
    check(federation.role() === 'primary', 403, 'Connect to the primary Host');
    // The web listener signs browsers in with an HttpOnly cookie; the main listener accepts bearer tokens only.
    const token = web ? webClient.deviceToken(request, request.rokbotOrigin) : bearer(request);
    const found = auth.authenticate(token);
    check(found && (found.platform === "web") === web, 401, "设备凭证无效，请重新配对");
    void auth.touch(found.id).catch(() => {});
    canvasLinks.observe(request.rokbotOrigin, web);
    return found;
  }
  function resolveDefaultMachineId() {
    const raw = process.env.ROKBOT_DEFAULT_MACHINE_ID ?? process.env.GROKBOT_DEFAULT_MACHINE_ID ?? "";
    return raw.trim() || null;
  }
  async function readHostVersion() {
    if (options.hostVersion) return options.hostVersion;
    const stateDir = resolve(process.env.ROKBOT_STATE_DIR ?? process.env.GROKBOT_STATE_DIR ?? join(dataDir, "runtime"));
    const status = await readJson(join(stateDir, "host-status.json"), null).catch(() => null);
    if (typeof status?.revision === "string" && status.revision.trim()) return status.revision.trim();
    const originalDir = resolve(process.env.ROKBOT_ORIGINAL_HOST ?? process.env.GROKBOT_ORIGINAL_HOST ?? "/research/original-host");
    const versionText = await readFile(join(originalDir, "version"), "utf8").catch(() => "");
    if (versionText.trim()) return versionText.trim();
    const manifest = await readJson(fileURLToPath(new URL("../recipes/host/manifest.json", import.meta.url)), null).catch(() => null);
    if (typeof manifest?.archive?.version === "string" && manifest.archive.version.trim()) return manifest.archive.version.trim();
    return null;
  }
  function canDeviceConfigureModel(found) {
    if (found?.role === "member") return false;
    const policy = modelSettings.current();
    return Boolean(policy.envAllowed && policy.allowDeviceModelConfig && (isAdminPairedDevice(found) || policy.allowGuestModelConfig));
  }
  async function authorizeDeviceModel(request, found) {
    check(found?.role !== "member", 403, "普通用户跟随管理员的模型配置，不可修改");
    const policy = modelSettings.current();
    check(policy.envAllowed && policy.allowDeviceModelConfig, 403, "Host 已禁用客户端模型配置");
    if (isAdminPairedDevice(found) || policy.allowGuestModelConfig) return;
    const stepUp = request.headers["x-rokbot-admin-password"];
    if (typeof stepUp === "string" && stepUp.length > 0) {
      limiter.check(`local-model-pw:${request.socket.remoteAddress}`, 5);
      limiter.check(`local-model-pw:device:${found.id}`, 5);
      check(auth.initialized && await verifyPassword(stepUp, auth.store.value.admin), 403, "管理员密码不正确，无权修改模型配置");
      return;
    }
    throw new HttpError(403, "当前设备无权配置模型，请使用管理员密码配对或提供管理密码");
  }
  // The Host console belongs to administrators. Members use the apps, their paired devices and the
  // web client; signing in here mints them no session (Auth.login), so a member session can only be
  // one a store kept from before that rule. It is dropped together with its cookie.
  async function consoleSession(request, response, origin) {
    const token = cookie(request, adminCookie);
    const info = auth.sessionInfo(token);
    if (!info || info.role === "admin") return info;
    await auth.logout(token);
    session(response, "", origin);
    throw memberConsoleClosed();
  }
  function requireAdmin(actor) {
    check(actor?.role === "admin", 403, "仅管理员可执行此操作，普通用户跟随上级配置");
  }
  function withInheritedMeta(response, value, isAdmin) {
    if (isAdmin) return value;
    response.setHeader("x-rokbot-inherited-readonly", "1");
    return { ...value, readOnly: true, inheritedFrom: "host-admin" };
  }
  function filterModelForUser(modelConfig, userId, isAdmin) {
    if (isAdmin || !modelConfig || typeof modelConfig !== "object") return modelConfig;
    const botRoutes = {};
    if (modelConfig.botRoutes && typeof modelConfig.botRoutes === "object") {
      for (const [aid, route] of Object.entries(modelConfig.botRoutes)) {
        if (canAccessAgent(userId, aid)) botRoutes[aid] = route;
      }
    }
    return { ...modelConfig, botRoutes };
  }
  function session(response, token, origin) {
    response.setHeader(
      "set-cookie",
      `${adminCookie}=${token}; Path=/; HttpOnly; SameSite=Strict; Max-Age=${token ? Math.floor(auth.sessionMs / 1000) : 0}${origin.startsWith("https:") ? "; Secure" : ""}`,
    );
  }
  async function vncAccess(request, url, path, origin, web = false) {
    check(federation.role() === 'primary', 403, 'Connect to the primary Host');
    const route = vncPath(
      path,
      request.headers.upgrade?.toLowerCase() === "websocket",
    );
    check(route, 404, "桌面资源不存在");
    let found, ticket, ticketDisplay = null, nativeAppTicket = false, ticketValue = null;
    // A socket the Host's own noVNC bridge sends after it answered a page whose ticket is gone (issue
    // #175): the Host minted the retry, it names the window the page shows, and the signed-in web cookie
    // still decides who is viewing. It only fills in a socket whose own ticket is not in force.
    const retryHeader = request.headers[VNC_RETRY_HEADER];
    const bridgeMember = web && request.headers.upgrade?.toLowerCase() === "websocket" && BRIDGE_VNC_RETRY.test(retryHeader ?? "");
    const findBridgeRetry = () => (bridgeMember ? tickets.takeRetry(retryHeader, route.slot) : null);
    if (!web && request.headers.authorization !== undefined) {
      found = device(request, false);
      ticket = tickets.issue(found.id, route.slot);
    } else {
      ticket =
        url.searchParams.get("ticket") ??
        cookie(request, `rokbot_vnc_${route.slot}`);
      let value = tickets.validate(ticket, route.slot);
      // The bridge's retry stands in for a ticket the Host no longer has, but only once the page's own
      // ticket is gone; a ticket in force is served exactly as before.
      let bridgeRetry = null;
      if (!value && web && bridgeMember) bridgeRetry = findBridgeRetry();
      if (!value && web && !bridgeRetry) {
        // The signed-in browser reconnecting with a ticket that is gone (the Host restarted, or it lay
        // unused past its lifetime) gets a new one instead of a 401 on every retry: its cookie already
        // proves who it is. The window it asked for is the one its page was opened on.
        const signedIn = webClient.browserDevice(request);
        if (signedIn) {
          ticket = tickets.issue(signedIn.device.id, route.slot, windowToken(url.searchParams.get("token")));
          value = tickets.validate(ticket, route.slot);
        }
      }
      if (found) {
        // Nothing more to do: the bridge's retry already named the viewer.
      } else if (bridgeRetry) {
        const signedIn = webClient.browserDevice(request);
        check(signedIn, 401, "桌面访问票据已失效，请重新打开电脑预览");
        found = { id: signedIn.device.id };
        ticketDisplay = bridgeRetry.display ?? windowToken(url.searchParams.get("token"));
      } else {
        check(value, 401, "桌面访问票据已失效，请重新打开电脑预览");
        found = { id: value.deviceId };
        ticketDisplay = value.display ?? null;
        ticketValue = value;
      }
      // The official apps' embedded viewers (iOS, and the Android "Bot computer" screen with its
      // take-over button) load noVNC as inline HTML, so their socket carries `Origin: null`. Accept that
      // only for a native app's ticket passed in the socket URL itself.
      nativeAppTicket =
        !web &&
        request.headers.upgrade?.toLowerCase() === "websocket" &&
        url.searchParams.get("ticket") === ticket &&
        NATIVE_APP_VNC_PLATFORMS.has(auth.device(value.deviceId)?.platform);
    }
    check(
      !request.headers.origin || request.headers.origin === origin ||
        (request.headers.origin === "null" && nativeAppTicket),
      403,
      "桌面请求来源不匹配",
    );
    const vncDevice = auth.device(found.id);
    check(vncDevice, 401, "桌面访问票据已失效，请重新打开电脑预览");
    check(userPermissionsFor(vncDevice).virtualComputer !== false, 403, "管理员已关闭该账号的虚拟电脑权限");
    const ticketBotId = ticketValue?.botId ?? null;
    url.searchParams.delete("ticket");
    // The display selection is the Host's decision, so the request cannot pick another display itself.
    for (const name of ['token', 'password'])
      url.searchParams.delete(name);
    let execution;
    try {
      execution = executionNode.vnc(route.slot, `${route.path}${url.search}`, { botId: ticketBotId });
    } catch (error) {
      if (error?.code === 'E_NO_BOX') throw new HttpError(403, error.message);
      if (error?.code === 'E_BOX_UNAVAILABLE') throw new HttpError(503, error.message);
      throw error;
    }
    const activeRevision = executionNode.active()?.revision;
    if (activeRevision !== executionRevision) {
      executionRevision = activeRevision; connections.close();
    }
    let upstream;
    let displayQuery = '';
    if (execution?.isRemoteBox) {
      upstream = execution.target;
      displayQuery = ticketDisplay ? `token=${ticketDisplay}` : '';
    } else if (execution?.isBotLocalBox) {
      upstream = execution.target;
      const ticketToken = ticketDisplay && selectionTokenFor(upstream.href, Number(ticketDisplay));
      if (ticketToken) {
        upstream = new URL(upstream.href);
        upstream.search = `?token=${ticketToken}`;
      }
      displayQuery = ticketToken ? `token=${ticketToken}` : '';
    } else {
      // The window this ticket was issued for is checked before any other display is forwarded to (issue
      // #175: the box writes a fork window's token after its websockify starts, so the one it named may
      // not be answerable yet).
      upstream = await viewerTargetFor(request, route.slot, ticketDisplay);
      // The window the box named in the vncUrl this ticket was issued for wins: a box holds one display per
      // fork window, and a resolved or discovered display (the newest one, #92) need not be the bot's. The
      // Host's own resolution only fills in a ticket that names no window. The shared noVNC (6081) refuses
      // a socket without a token ("Token not present").
      // A ticket whose window is not answerable yet (#175) has no resolved display to attach to: the socket
      // is not forwarded, so the page reconnects with a ticket the Host knows.
      if (upstream?.state?.source === 'pending') {
        return { refused: upstream.state.reason, ticketCookie: `rokbot_vnc_${route.slot}=${ticket}; Path=/vnc/${route.slot}/; HttpOnly; SameSite=Strict; Max-Age=${Math.floor(tickets.ttlMs / 1000)}${origin.startsWith("https:") ? "; Secure" : ""}` };
      }
      const ticketToken = ticketDisplay && selectionTokenFor(upstream.href, Number(ticketDisplay));
      if (ticketToken) {
        upstream = new URL(upstream.href);
        upstream.search = `?token=${ticketToken}`;
      }
      if (upstream?.state?.source === 'pending') {
        // The box has not answered the window this viewer is attached to yet. Nothing is forwarded, so the
        // Host does not send the socket to a display the box would answer "Token 'N' not found" for; the
        // open socket is closed and noVNC reconnects in a few seconds, now with a ticket the Host knows.
        return { refused: upstream.state.reason, ticketCookie: `rokbot_vnc_${route.slot}=${ticket}; Path=/vnc/${route.slot}/; HttpOnly; SameSite=Strict; Max-Age=${Math.floor(tickets.ttlMs / 1000)}${origin.startsWith("https:") ? "; Secure" : ""}` };
      }
      displayQuery = new URLSearchParams(upstream.search).get('token') ? upstream.search.replace(/^\?/, '') : '';
    }
    const { isRemoteBox: _isRemoteBox, isBotLocalBox: _isBotLocalBox, ...executionProps } = execution ?? {};
    return {
      target: upstream,
      path: `${route.path}${url.search}`,
      displayQuery,
      ...executionProps,
      deviceId: found.id,
      ticketCookie: `rokbot_vnc_${route.slot}=${ticket}; Path=/vnc/${route.slot}/; HttpOnly; SameSite=Strict; Max-Age=${Math.floor(tickets.ttlMs / 1000)}${origin.startsWith("https:") ? "; Secure" : ""}`,
    };
  }
  async function revokeDevice(id) {
    await auth.revoke(id);
    await push.revoke(id);
    tickets.revoke(id);
    connections.revoke(id);
  }
  async function cleanupPairedResult(result) {
    if (result.reused) {
      tickets.revoke(result.deviceId);
      connections.revoke(result.deviceId);
    }
    for (const dupId of result.revokedDuplicateIds ?? []) {
      await revokeDevice(dupId);
    }
  }
  async function sendPage(response, asset, method = "GET", type) {
    const bytes = await readFile(join(publicDir, asset));
    if (!type) response.setHeader("content-security-policy", PAGE_POLICY);
    response.writeHead(200, {
      "content-type": type ?? `${assetTypes[extname(asset)]}; charset=utf-8`,
      "content-length": bytes.length,
      ...(type ? { "cache-control": "public, max-age=86400" } : {}),
    });
    return response.end(method === "HEAD" ? undefined : bytes);
  }
  // Issue #61: what "Bot 的电脑" is actually looking at, for the web viewer and the admin status.
  const vncViewers = {
    desktop: () => executionNode?.viewerState?.('desktop') ?? { slot: 'desktop', source: 'unknown', fallback: true },
    fork: () => executionNode?.viewerState?.('fork') ?? { slot: 'fork', source: 'unknown', fallback: true },
  };
  const webRoute = createWebRoutes({
    viewers: vncViewers,
    webClient,
    auth,
    federation,
    tickets,
    limiter,
    revokeDevice,
    cleanupPairedResult,
    sendPage,
    publicDir,
    // The web client's .html attachment frames; the apps answer sand-html-preview:// themselves.
    htmlPreview: (request, response, path) => routeWebHtmlPreview(request, response, path, {
      root: hostDataDir,
      urlRoot: attachmentUrlRoot,
      signedIn: request => {
        const signedIn = federation.role() === 'primary' ? webClient.browserDevice(request) : null;
        if (signedIn) void auth.touch(signedIn.device.id).catch(() => {});
        return signedIn?.device;
      },
      verifyAgent: (id, dev) => verifyAgent(id, { userId: dev.userId ?? PRIMARY_USER_ID }),
    }),
  });
  /** The other listener's origin: configured, or the same host name with that listener's public port. */
  function peerOrigin(origin, web) {
    const configured = web ? webCanonical : canonical;
    if (configured) return configured;
    const url = new URL(origin);
    url.port = String(publicPorts[web ? "web" : "main"] ?? (web ? webServer : server).address()?.port ?? "");
    return url.origin;
  }
  const webStatus = origin => ({ ...webClient.status(), url: `${peerOrigin(origin, true)}/web/` });
  async function hostStatus({ includeProfile = false, userId = null } = {}) {
    try {
      const result = await fetch(new URL("/api/listAgents", hostUrl), {
        method: "POST",
        headers: {
          "content-type": "application/json",
          ...(internalToken
            ? { authorization: `Bearer ${internalToken}` }
            : {}),
        },
        body: "{}",
        signal: AbortSignal.timeout(1800),
        redirect: "error",
      });
      if (!result.ok) {
        await result.body?.cancel();
        return { connected: false, agents: [] };
      }
      const agents = await result.json();
      if (!Array.isArray(agents)) return { connected: false, agents: [] };
      const scoped = userId
        ? agents.filter((item) => item?.id && canAccessAgent(userId, item.id))
        : agents;
      return {
        connected: true,
        busy: scoped.some((item) => item.isRunning),
        agents: scoped
          .filter((item) => !item.isHiddenFromSidebar)
          .map((item) => ({
            id: item.id,
            name: item.name,
            // Voice selection reads these local fields only for an authenticated
            // voice-session request. Regular admin status responses omit them.
            ...(includeProfile ? {
              title: typeof item.title === 'string' ? item.title.slice(0, 500) : '',
              description: typeof item.description === 'string' ? item.description.slice(0, 4000) : '',
            } : {}),
            isRunning: Boolean(item.isRunning),
            isGroup: Boolean(item.isGroup),
          })),
      };
    } catch {
      return { connected: false, agents: [] };
    }
  }
  async function readCoreRunningTurns() {
    try {
      const result = await fetch(new URL('/health', hostUrl), {
        method: 'GET',
        headers: internalToken ? { authorization: `Bearer ${internalToken}` } : {},
        redirect: 'error',
        signal: AbortSignal.timeout(800),
      });
      if (!result.ok) {
        await result.body?.cancel().catch(() => {});
        return null;
      }
      const health = await result.json().catch(() => null);
      if (Number.isInteger(health?.runningTurns) && health.runningTurns >= 0) {
        return health.runningTurns;
      }
      if (health?.ok && health.isBusy === false) return 0;
      if (health?.ok && health.isBusy === true) {
        const status = await hostStatus();
        if (status.connected) {
          const running = status.agents.filter(item => item.isRunning).length;
          if (running > 0) return running;
        }
      }
      return null;
    } catch {
      return null;
    }
  }
  async function verifyAgent(agentId, { includeProfile = false, userId = null } = {}) {
    validateAgentId(agentId);
    if (userId) check(canAccessAgent(userId, agentId), 404, "Bot 不存在");
    const status = await hostStatus({ includeProfile, userId });
    check(status.connected, 503, "Host 暂不可用，无法读取 Bot 资料库");
    const agent = status.agents.find((item) => item.id === agentId);
    check(agent, 404, "Bot 不存在");
    return agent;
  }
  async function revokeUserDevices(deviceIds) {
    for (const did of deviceIds ?? []) {
      await push.revoke(did);
      tickets.revoke(did);
      connections.revoke(did);
    }
  }
  async function adminRoutes(request, response, path, origin, url) {
    const method = request.method;
    if (method !== "GET") adminMutation(request, origin);
    if (method === "GET" && path === "/admin/api/session") {
      const info = await consoleSession(request, response, origin);
      return sendJson(response, 200, {
        initialized: auth.initialized,
        authenticated: Boolean(info),
        publicUrl: origin,
        webLoginUrl: `${peerOrigin(origin, true)}/web/login`,
        webClientAvailable: webClient.available,
        user: info ? {
          id: info.userId,
          tenantId: info.tenantId,
          username: info.username,
          displayName: info.displayName,
          role: info.role,
        } : null,
      });
    }
    if (
      method === "POST" &&
      ["/admin/api/setup", "/admin/api/login"].includes(path)
    ) {
      limiter.check(`admin:${request.socket.remoteAddress}`, 5);
      const body = await jsonBody(request);
      const previousToken = cookie(request, adminCookie);
      let token;
      if (path.endsWith("/setup")) {
        token = await auth.setup(body.setupKey, body.password);
        await tenants.ensureUserWorkspace(PRIMARY_USER_ID, tenants.defaultTenantId);
      } else {
        // A member's correct password is answered with the reason and no session (Auth.login).
        token = await auth.login(body.password, { username: body.username, adminOnly: true });
        if (previousToken) await auth.logout(previousToken);
      }
      session(response, token, origin);
      return sendJson(response, 200, { ok: true });
    }
    const actor = await consoleSession(request, response, origin);
    check(actor, 401, "请登录管理页面");
    const isAdmin = actor.role === "admin";
    const userId = actor.userId;
    if (path === '/admin/api/vault' || path.startsWith('/admin/api/vault/')) {
      check(isAdmin, 403, '仅管理员可管理凭证保险箱');
      return vaultAdmin(request, response, path, vault);
    }
    const tenantBoxOpts = () => ({
      defaultImage: tenantBoxes.boxImage,
      ...(tenantBoxes.managerUrl ? { envManagerUrl: tenantBoxes.managerUrl } : {}),
    });

    if (path === "/admin/api/invites") {
      requireAdmin(actor);
      if (method === "GET") {
        return sendJson(response, 200, { invites: auth.listInvites() });
      }
      if (method === "POST") {
        const body = await jsonBody(request, 8192, { allowEmpty: true });
        const { invite, token } = await auth.createInvite({
          role: body?.role ?? "member",
          expiresHours: body?.expiresHours ?? 72,
          boxPreset: body?.boxPreset ?? "standard",
          note: typeof body?.note === "string" ? body.note : "",
          createdBy: userId,
        });
        return sendJson(response, 201, {
          invite,
          token,
          url: `${origin}/invite/${token}`,
        });
      }
      throw new HttpError(405, "Method not allowed");
    }
    const inviteItemMatch = /^\/admin\/api\/invites\/([a-f0-9-]{36})$/i.exec(path);
    if (inviteItemMatch) {
      requireAdmin(actor);
      if (method === "DELETE") {
        return sendJson(response, 200, await auth.revokeInvite(inviteItemMatch[1]));
      }
      throw new HttpError(405, "Method not allowed");
    }
    if (path === "/admin/api/tenant-settings") {
      requireAdmin(actor);
      if (method === "GET") {
        const tenantBox = tenants.tenantBoxSettings(tenantBoxOpts());
        return sendJson(response, 200, {
          tenantBox,
          boxImage: tenantBoxes.boxImage,
          boxPresets: Object.values(BOX_QUOTA_PRESETS),
          summary: tenantBoxes.summary(),
          boxRuntime: await tenantBoxes.probeAvailability(),
        });
      }
      if (method === "PUT") {
        const body = await jsonBody(request);
        const input =
          body &&
          typeof body === "object" &&
          !Array.isArray(body) &&
          Object.hasOwn(body, "tenantBox") &&
          Object.keys(body).length === 1
            ? body.tenantBox
            : body;
        const opts = tenantBoxOpts();
        const prev = tenants.tenantBoxSettings(opts);
        validateTenantBoxSettings(input, prev, opts);
        const saved = await tenants.setTenantBoxSettings(input, opts);
        const transition = await tenantBoxes.applySettings(saved, prev);
        return sendJson(response, 200, {
          tenantBox: saved,
          transition,
          boxImage: tenantBoxes.boxImage,
          boxPresets: Object.values(BOX_QUOTA_PRESETS),
          summary: tenantBoxes.summary(),
          boxRuntime: await tenantBoxes.probeAvailability({ force: true }),
        });
      }
      throw new HttpError(405, "Method not allowed");
    }
    if (path === "/admin/api/users") {
      requireAdmin(actor);
      if (method === "GET") {
        const tenantBox = tenants.tenantBoxSettings(tenantBoxOpts());
        const currentModels = await models.currentOrEmpty();
        const publicRouting = publicModelRouting(currentModels.routing);
        const usersWithBox = auth.users().map((u) => ({
          ...u,
          box: tenantBoxes.statusForUser(u.id),
          policy: tenants.policyForUser(u.id),
        }));
        return sendJson(response, 200, {
          users: usersWithBox,
          tenantBox,
          boxMode: tenantBox.mode,
          boxSummary: tenantBoxes.summary(),
          boxImage: tenantBoxes.boxImage,
          boxPresets: Object.values(BOX_QUOTA_PRESETS),
          boxRuntime: await tenantBoxes.probeAvailability(),
          modelProfiles: publicRouting.profiles,
          defaultModelProfileId: currentModels.routing?.defaultRoute?.profileId ?? null,
          desktop: remoteDesktopOn(),
        });
      }
      if (method === "POST") {
        const body = await jsonBody(request);
        if (body?.box !== undefined) validateBoxConfig(body.box);
        if (body?.policy !== undefined) validateUserPolicy(body.policy);
        const created = await auth.createUser(body);
        try {
          await tenants.ensureUserWorkspace(created.id, created.tenantId);
          if (body?.box !== undefined) {
            await tenants.setBoxConfigForUser(created.id, body.box);
          }
          if (body?.policy !== undefined) {
            await tenants.setPolicyForUser(created.id, body.policy);
          }
        } catch (error) {
          // No account without its workspace: it could sign in and its Bots would have no owner's folder.
          await auth.deleteUser(created.id).catch(() => {});
          throw error;
        }
        void systemAssistants.reconcile();
        return sendJson(response, 201, {
          user: {
            ...created,
            box: tenantBoxes.statusForUser(created.id),
            policy: tenants.policyForUser(created.id),
          },
        });
      }
      throw new HttpError(405, "Method not allowed");
    }
    const userPolicyMatch = /^\/admin\/api\/users\/([a-z0-9][a-z0-9_-]{1,62})\/policy$/.exec(path);
    if (userPolicyMatch) {
      requireAdmin(actor);
      const targetId = userPolicyMatch[1];
      check(auth.user(targetId), 404, "用户不存在");
      if (method === "GET") {
        return sendJson(response, 200, { policy: tenants.policyForUser(targetId) });
      }
      if (method === "PUT" || method === "PATCH") {
        const body = await jsonBody(request);
        const input =
          body &&
          typeof body === "object" &&
          !Array.isArray(body) &&
          Object.hasOwn(body, "policy") &&
          Object.keys(body).length === 1
            ? body.policy
            : body;
        const saved = await tenants.setPolicyForUser(targetId, input);
        if (saved.permissions?.virtualComputer === false) {
          revokeUserVncTickets(targetId);
        }
        return sendJson(response, 200, { policy: saved });
      }
      throw new HttpError(405, "Method not allowed");
    }
    const userBoxMatch = /^\/admin\/api\/users\/([a-z0-9][a-z0-9_-]{1,62})\/box(?:\/(start|stop))?$/.exec(path);
    if (userBoxMatch) {
      requireAdmin(actor);
      const targetId = userBoxMatch[1];
      const action = userBoxMatch[2] || "";
      check(auth.user(targetId), 404, "用户不存在");
      if (!action && method === "GET") {
        return sendJson(response, 200, {
          box: tenantBoxes.statusForUser(targetId),
          boxImage: tenantBoxes.boxImage,
          boxPresets: Object.values(BOX_QUOTA_PRESETS),
          boxRuntime: await tenantBoxes.probeAvailability(),
        });
      }
      if (!action && (method === "PUT" || method === "PATCH")) {
        const body = await jsonBody(request);
        await tenants.setBoxConfigForUser(targetId, body);
        return sendJson(response, 200, { box: tenantBoxes.statusForUser(targetId) });
      }
      if (action === "start" && method === "POST") {
        const box = await tenantBoxes.ensureBox(targetId);
        return sendJson(response, box.state === "queued" ? 202 : 200, { box });
      }
      if (action === "stop" && method === "POST") {
        return sendJson(response, 200, { box: await tenantBoxes.stopBox(targetId, { removeNetwork: true }) });
      }
      throw new HttpError(405, "Method not allowed");
    }
    const purgeUserBotData = async (targetId, { keepAccount = false } = {}) => {
      const ownedAgentIds = [...tenants.agentIdsForUser(targetId)];
      let coreDeleted = true;
      if (ownedAgentIds.length > 0) {
        coreDeleted = false;
        try {
          await internalHostClient(hostUrl, internalToken)(
            "deleteAgents",
            { ids: ownedAgentIds },
            { signal: AbortSignal.timeout(10_000) },
          );
          coreDeleted = true;
        } catch (error) {
          console.warn(
            `[tenants] core deleteAgents failed for ${keepAccount ? "cleared" : "deleted"} user ${targetId}: ${error?.message ?? error}`,
          );
        }
        if (!coreDeleted) {
          for (const aid of ownedAgentIds) {
            if (VALID_OWNER_AGENT_ID_RE.test(aid)) {
              await rm(join(hostDataDir, "agents", aid), { recursive: true, force: true }).catch(() => {});
            }
          }
        }
        removeAgentsFromSearchIndex(hostDataDir, ownedAgentIds);
        await canvasStore.removeAgents(ownedAgentIds);
        await webhooks.removeAgents(ownedAgentIds);
        await automationWebhooks.removeAgents(ownedAgentIds);
        await notifications.removeAgents(ownedAgentIds);
        await suggestions.removeAgents(ownedAgentIds);
        await models.removeBotRoutes(ownedAgentIds);
        await removeUsageForAgents(join(dataDir, "usage"), ownedAgentIds);
        await removeRoutingForAgents(join(dataDir, "routing"), ownedAgentIds);
        usageNamesCache = null;
        // A Bot without an ownership record is the primary user's. While the core may still list
        // these, their records stay so they are never handed over to the primary account.
        if (coreDeleted) await tenants.removeAgents(ownedAgentIds);
      }
      await library.removeUser(targetId);
      if (keepAccount) {
        const memDir = tenants.userMemoryDir(targetId);
        await rm(memDir, { recursive: true, force: true }).catch(() => {});
        await mkdir(join(memDir, "log"), { recursive: true, mode: 0o700 });
        await tenantBoxes.stopBox(targetId, { removeNetwork: false, userOnly: true }).catch(() => {});
      }
      return {
        ok: true,
        deletedAgents: coreDeleted ? ownedAgentIds.length : 0,
        pendingAgents: coreDeleted ? 0 : ownedAgentIds.length,
      };
    };

    const userClearDataMatch = /^\/admin\/api\/users\/([a-z0-9][a-z0-9_-]{1,62})\/clear-data$/.exec(path);
    if (userClearDataMatch) {
      requireAdmin(actor);
      if (method !== "POST") throw new HttpError(405, "Method not allowed");
      const targetId = userClearDataMatch[1];
      check(auth.user(targetId), 404, "用户不存在");
      await systemAssistants.forget(targetId);
      const purged = await purgeUserBotData(targetId, { keepAccount: true });
      void systemAssistants.reconcile();
      return sendJson(response, 200, { ...purged, accountPreserved: true });
    }
    const userItemMatch = /^\/admin\/api\/users\/([a-z0-9][a-z0-9_-]{1,62})$/.exec(path);
    if (userItemMatch) {
      requireAdmin(actor);
      const targetId = userItemMatch[1];
      if (method === "PATCH") {
        const body = await jsonBody(request);
        if (body?.box !== undefined) validateBoxConfig(body.box);
        let validatedPolicy = null;
        if (body?.policy !== undefined) {
          check(auth.user(targetId), 404, "用户不存在");
          validatedPolicy = validateUserPolicy(body.policy, tenants.policyForUser(targetId));
        }
        const result = await auth.updateUser(targetId, body, { actorId: userId, actorSessionHash: actor.hash });
        if (body?.box !== undefined) {
          await tenants.setBoxConfigForUser(targetId, body.box);
        }
        let savedPolicy = null;
        if (body?.policy !== undefined) {
          savedPolicy = await tenants.setPolicyForUser(targetId, validatedPolicy);
          if (savedPolicy.permissions?.virtualComputer === false) {
            revokeUserVncTickets(targetId);
          }
        }
        if (result.user?.disabled || body?.role !== undefined || body?.password) {
          webClient.revokeUserTickets(targetId);
        }
        await revokeUserDevices(result.revokedDeviceIds);
        // An account enabled again gets its system assistant back if it lost it.
        if (body?.disabled === false) void systemAssistants.reconcile();
        return sendJson(response, 200, {
          user: {
            ...result.user,
            box: tenantBoxes.statusForUser(targetId),
            policy: savedPolicy ?? tenants.policyForUser(targetId),
          },
        });
      }
      if (method === "DELETE") {
        const result = await auth.deleteUser(targetId, { actorId: userId });
        webClient.revokeUserTickets(targetId);
        await revokeUserDevices(result.revokedDeviceIds);
        await tenantBoxes.stopBox(targetId, { removeNetwork: true, userOnly: true }).catch(() => {});
        await systemAssistants.forget(targetId);
        const purged = await purgeUserBotData(targetId, { keepAccount: false });
        await suggestionsSettings.removeUser(targetId);
        await profile.removeUser(targetId);
        await tenants.removeUserWorkspace(targetId);
        return sendJson(response, 200, purged);
      }
      throw new HttpError(405, "Method not allowed");
    }

    if (method === 'GET' && path === '/admin/api/voice') return sendJson(response, 200, withInheritedMeta(response, voiceConfig.publicConfig(), isAdmin));
    if (method === 'PUT' && path === '/admin/api/voice') { requireAdmin(actor); return sendJson(response, 200, await voiceConfig.save(await jsonBody(request, 512 * 1024))); }
    if (method === 'POST' && path === '/admin/api/voice/voices') {
      requireAdmin(actor);
      limiter.check(`voice-catalog:${request.socket.remoteAddress}`, 30);
      const input = await jsonBody(request);
      return sendJson(response, 200, await listFishVoices(voiceConfig.resolveCatalogConfig(input.tts), input));
    }
    if (method === 'POST' && path === '/admin/api/voice/test') {
      requireAdmin(actor);
      limiter.check(`voice-test:${request.socket.remoteAddress}`, 30);
      const body = await jsonBody(request, 8192);
      const text = body?.text;
      check(typeof text === 'string' && text.length <= 300, 400, '试听文字最多 300 字');
      check(text.trim().length > 0, 400, '请输入试听文字');
      const override = ['voice', 'referenceId', 'provider', 'speed'].some(key => body[key] !== undefined)
        ? { voice: body.voice, referenceId: body.referenceId, provider: body.provider, speed: body.speed }
        : undefined;
      const abort = new AbortController(); response.on('close', () => abort.abort());
      const { wav, sampleRate } = await synthesis.synthesizeWav(text, { signal: abort.signal, override });
      response.writeHead(200, {
        'content-type': 'audio/wav',
        'content-length': wav.length,
        'x-audio-sample-rate': String(sampleRate),
        'cache-control': 'no-store',
      });
      return response.end(wav);
    }
    // Auto-approve rules, the approval audit log and "always allow" grants are Host-wide policy.
    if (path === '/admin/api/auto-approve' || path.startsWith('/admin/api/auto-approve/')) {
      requireAdmin(actor);
      return autoApproveAdmin(request, response, path, autoApproveStore);
    }
    if (path === '/admin/api/migrate' || path.startsWith('/admin/api/migrate/')) {
      requireAdmin(actor);
      if (await migrateAdmin(request, response, path, migration, { url, baseUrl: canonical ?? origin })) return;
    }
    if (path === '/admin/api/network' || path.startsWith('/admin/api/network/')) {
      requireAdmin(actor);
      if (await tailcatAdmin(request, response, path, network)) return;
    }
    if (path === '/admin/api/apps' || path.startsWith('/admin/api/apps/')) {
      requireAdmin(actor);
      if (await applicationsAdmin(request, response, path, applications, webhookOrigin(request, origin), { kind: 'admin', hash: actor.hash, userId })) return;
    }
    if (await adminExtensions(request, response, path, { harness, skills, executionNode, plugins, webhooks, verifyAgent, sharing, federation, mediaSettings, webSettings, webServices, prompts, isAdmin, userId, canAccessAgent })) return;
    // Host diagnostics and the redacted config backup are admin-only, same as every other
    // console surface: a member reaching them is a refusal, not a read-only view.
    if (path === '/admin/api/diagnostics') {
      requireAdmin(actor);
      if (await diagnosticsAdmin(request, response, path, async () => collectHostDiagnostics({
        dataDir,
        stateDir: resolve(process.env.ROKBOT_STATE_DIR ?? process.env.GROKBOT_STATE_DIR ?? join(dataDir, 'runtime')),
        startedAt: bootAt,
        hostVersion: await readHostVersion(),
        hostStatus,
        skills,
        applications,
      }))) return;
    }
    if (path === '/admin/api/backup' || path.startsWith('/admin/api/backup/')) {
      requireAdmin(actor);
      if (await backupAdmin(request, response, path, configBackup)) return;
    }
    if (method === 'GET' && path === '/admin/api/speech')
      return sendJson(response, 200, withInheritedMeta(response, speech.publicConfig(), isAdmin));
    if (method === 'PUT' && path === '/admin/api/speech') {
      requireAdmin(actor);
      return sendJson(response, 200, await speech.save(await jsonBody(request)));
    }
    if (method === 'POST' && path === '/admin/api/speech/test') {
      requireAdmin(actor);
      limiter.check(`speech-test:${request.socket.remoteAddress}`, 10);
      return speech.route(request, response);
    }
    if (path === "/admin/api/connectors" || path.startsWith("/admin/api/connectors/")) {
      requireAdmin(actor);
      return sendJson(response, 200, await connectors.route("admin", method, path,
        method === "GET" ? {} : await jsonBody(request, 512 * 1024), webhookOrigin(request, origin),
        { kind: "admin", hash: actor.hash, userId }));
    }
    if (method === "GET" && path === "/admin/api/profile")
      return sendJson(response, 200, await profile.currentAsync(userId, actor.displayName));
    if (method === "PUT" && path === "/admin/api/profile")
      return sendJson(
        response,
        200,
        await profile.save(await jsonBody(request, 3 * 1024 * 1024), { allowHostName: isAdmin, userId }),
      );
    if (method === "POST" && path === "/admin/api/logout") {
      await auth.logout(cookie(request, adminCookie));
      session(response, "", origin);
      return sendJson(response, 200, { ok: true });
    }
    if (method === "GET" && path === "/admin/api/vnc/viewer") {
      requireAdmin(actor);
      // Refresh first so the answer is current (a few ms: one /proc read and one noVNC HEAD).
      await executionNode.viewerTarget('desktop').catch(() => {});
      return sendJson(response, 200, { desktop: vncViewers.desktop(), fork: vncViewers.fork() });
    }
    if (method === "GET" && path === "/admin/api/status") {
      const [model, host] = await Promise.all([
        models.publicConfig(),
        hostStatus({ userId }),
      ]);
      const userNotifications = notifications.list(null, {
        filter: (item) => item.agentId === "system" || canAccessAgent(userId, item.agentId),
      });
      return sendJson(response, 200, {
        startedAt: bootAt,
        publicUrl: origin,
        user: {
          id: actor.userId,
          tenantId: actor.tenantId,
          username: actor.username,
          displayName: actor.displayName,
          role: actor.role,
        },
        hostConfigReadOnly: !isAdmin,
        model: {
          ...filterModelForUser(model, userId, isAdmin),
          devicePolicy: modelSettings.current(),
          ...(!isAdmin ? { readOnly: true, inheritedFrom: "host-admin" } : {}),
        },
        host: { ...host, waitingForExecutionNode: !host.connected &&
          (process.env.ROKBOT_REQUIRE_EXECUTION_NODE ?? process.env.GROKBOT_REQUIRE_EXECUTION_NODE) === '1' && !executionNode.store.value.config.enabled },
        devices: push.devices({ userId }),
        pairingKeys: auth.pairingKeys({ userId }),
        webClient: webStatus(origin),
        notifications: {
          ...notificationSettings.current(),
          ...(!isAdmin ? { readOnly: true, inheritedFrom: "host-admin" } : {}),
          count: userNotifications.length,
          onlineSubscribers: notifications.clients.size,
          providers: [
            { id: "sse", name: "在线客户端", status: "ready" },
            { id: "bark", name: "Bark", status: "ready" },
            { id: "apns", name: "Apple APNs", status: push.config.publicConfig().ready ? "ready" : "unconfigured" },
            { id: "unifiedpush", name: "UnifiedPush", status: "ready" },
            { id: "ntfy", name: "ntfy", status: "ready" },
            { id: "webhook", name: "Webhook", status: "ready" },
            { id: "fcm", name: "Firebase FCM", status: push.config.publicConfig().fcm?.ready ? "ready" : "unconfigured" },
          ],
        },
      });
    }
    if (method === "GET" && path === "/admin/api/model/routing-log") {
      const items = await recentRouting(join(dataDir, 'routing'));
      return sendJson(response, 200, {
        items: isAdmin ? items : items.filter((item) => !item?.agentId || canAccessAgent(userId, item.agentId)),
      });
    }
    if (method === "GET" && path === "/admin/api/model") {
      const config = filterModelForUser(await models.publicConfig(), userId, isAdmin);
      return sendJson(response, 200, withInheritedMeta(response, { ...config, devicePolicy: modelSettings.current() }, isAdmin));
    }
    if (method === "GET" && path === "/admin/api/model/policy")
      return sendJson(response, 200, withInheritedMeta(response, modelSettings.current(), isAdmin));
    if (method === "PUT" && path === "/admin/api/model/policy") {
      requireAdmin(actor);
      return sendJson(response, 200, await modelSettings.save(await jsonBody(request)));
    }
    if (method === "GET" && path === "/admin/api/usage")
      return sendJson(response, 200, await usage(new URL(request.url, origin), { userId, isAdmin }));
    if (method === "GET" && path === "/admin/api/usage/report")
      return sendJson(response, 200, await usageReportFor(new URL(request.url, origin), { userId, isAdmin }));
    if (method === "PUT" && path === "/admin/api/model") {
      requireAdmin(actor);
      return sendJson(
        response,
        200,
        { ...(await models.save(await jsonBody(request))), devicePolicy: modelSettings.current() },
      );
    }
    if (method === "POST" && path === "/admin/api/model/catalog") {
      requireAdmin(actor);
      limiter.check(`model-catalog:${request.socket.remoteAddress}`, 30);
      return sendJson(response, 200, await models.catalog(await jsonBody(request)));
    }
    if (method === "POST" && path === "/admin/api/model/resolve") {
      requireAdmin(actor);
      limiter.check(`model-resolve:${request.socket.remoteAddress}`, 30);
      return sendJson(response, 200, await models.resolve(await jsonBody(request)));
    }
    if (method === "POST" && path === "/admin/api/model/sync-contexts") {
      requireAdmin(actor);
      limiter.check(`model-sync-contexts:${request.socket.remoteAddress}`, 12);
      const syncResult = await models.syncAllProviders({ force: true, clearObserved: true });
      return sendJson(response, 200, { ...(await models.publicConfig()), devicePolicy: modelSettings.current(), syncResult });
    }
    if (method === "PUT" && path === "/admin/api/model/sync-settings") {
      requireAdmin(actor);
      return sendJson(response, 200, { ...(await models.saveSyncSettings(await jsonBody(request))), devicePolicy: modelSettings.current() });
    }
    if (method === "POST" && path === "/admin/api/model/observed/clear") {
      requireAdmin(actor);
      return sendJson(response, 200, { ...(await models.clearObserved(await jsonBody(request, 64 * 1024, { allowEmpty: true }))), devicePolicy: modelSettings.current() });
    }
    if (method === "POST" && path === "/admin/api/model/classify") {
      requireAdmin(actor);
      limiter.check(`classifier-test:${request.socket.remoteAddress}`, 10);
      return sendJson(response, 200, await models.classify(await jsonBody(request)));
    }
    if (method === "POST" && path === "/admin/api/model/test") {
      requireAdmin(actor);
      limiter.check(`model-test:${request.socket.remoteAddress}`, 5);
      return sendJson(
        response,
        200,
        await models.test(await jsonBody(request)),
      );
    }
    const summarize = /^\/admin\/api\/agents\/([a-f0-9-]{1,128})\/summarize$/.exec(path);
    if (method === 'POST' && summarize) {
      const agent = await verifyAgent(summarize[1], { userId });
      check(!agent.isRunning, 409, 'Bot 正在运行，请在任务结束后再压缩');
      limiter.check(`manual-summary:${summarize[1]}`, 4, 10 * 60_000);
      const result = await internalHostClient(hostUrl, internalToken)('localApplicationRpc', {
        action: 'rokbot.manual-summary', agentId: summarize[1],
      });
      return sendJson(response, 200, { ...result, message: '上下文已压缩' });
    }
    if (path === '/admin/api/auto-compaction') {
      if (method === 'GET') {
        const status = await internalHostClient(hostUrl, internalToken)('localApplicationRpc', {
          action: 'rokbot.auto-compaction-status',
        }, { signal: AbortSignal.timeout(2500) }).catch(() => null);
        return sendJson(response, 200, withInheritedMeta(response, { settings: autoCompactionSettings.current(), status }, isAdmin));
      }
      if (method === 'PUT') {
        requireAdmin(actor);
        return sendJson(response, 200, { settings: await autoCompactionSettings.save(await jsonBody(request)) });
      }
    }
    if (path === '/admin/api/learning' || path.startsWith('/admin/api/learning/')) {
      requireAdmin(actor);
      const handled = await learning.handle({ request, response, path, prefix: '/admin/api' });
      if (handled !== false) return handled;
    }
    if (path === '/admin/api/client-features' || path.startsWith('/admin/api/client-features/')) {
      requireAdmin(actor);
      const handled = await clientFeatures.handleAdmin({ request, response, path });
      if (handled !== false) return handled;
    }
    if (path === '/admin/api/experts') {
      requireAdmin(actor);
      const handled = await experts.handleAdmin({ request, response, path });
      if (handled !== false) return handled;
    }
    if (path === '/admin/api/skill-learning') {
      requireAdmin(actor);
      const handled = await skillLearning.handle({ request, response, path, prefix: '/admin/api' });
      if (handled !== false) return handled;
    }
    if (path === '/admin/api/job-descriptions' || path.startsWith('/admin/api/job-descriptions/')) {
      requireAdmin(actor);
      const handled = await jobDescriptions.handle({ request, response, path, prefix: '/admin/api' });
      if (handled !== false) return handled;
    }
    if (path === '/admin/api/run-limit') {
      requireAdmin(actor);
      const handled = await runLimitApi({ request, response, path, prefix: '/admin/api' });
      if (handled !== false) return handled;
    }
    if (path.startsWith('/admin/api/tasks') || path.startsWith('/admin/api/proactive')) {
      if (method !== 'GET') requireAdmin(actor);
      const handled = await tasksProactiveApi.handleTasksAndProactive({
        request,
        response,
        path,
        prefix: '/admin/api',
        userId,
        rateKey: `admin:${userId}`,
        url,
      });
      if (handled !== false) return handled;
    }
    if (method === "POST" && path === "/admin/api/pairing-keys") {
      const body = await jsonBody(request, 8192, { allowEmpty: true });
      const targetUserId = typeof body?.userId === "string" && body.userId.trim() ? body.userId.trim() : userId;
      if (targetUserId !== userId) requireAdmin(actor);
      return sendJson(response, 201, await auth.createPairing({ userId: targetUserId, createdBy: userId }));
    }
    if (path === "/admin/api/self-pairing") {
      const handled = await selfPairing.handleAdmin({ request, response, path, actor, requireAdmin, body: () => jsonBody(request, 4096) });
      if (handled !== false) return handled;
    }
    if (path === "/admin/api/web-client") {
      if (method !== "GET") requireAdmin(actor);
      if (method === "PUT") {
        check(String(request.headers["content-type"] ?? "").split(";")[0].trim() === "application/zip", 415, "请上传 ZIP 格式的网页版界面包");
        await webClient.install(await rawBody(request));
      }
      else if (method === "PATCH") await webClient.setEnabled((await jsonBody(request)).enabled);
      else if (method === "DELETE") await webClient.remove();
      if (["GET", "PUT", "PATCH", "DELETE"].includes(method)) return sendJson(response, 200, withInheritedMeta(response, webStatus(origin), isAdmin));
    }
    if (method === "POST" && path === "/admin/api/web-client/open") {
      // Opens the web client in the user's own browser without a pairing code: its sign-in
      // page exchanges the ticket for a cookie of the web client's origin. The fragment stays out of logs.
      check(webClient.available, 409, "请先上传并启用网页版");
      const { deviceName, clientDeviceId } = await jsonBody(request);
      const ticket = webClient.issueTicket(
        typeof deviceName === "string" && deviceName.trim() ? deviceName : "网页版",
        { clientDeviceId, userId },
      );
      return sendJson(response, 201, { ok: true, url: `${peerOrigin(origin, true)}/web/login#ticket=${ticket}` });
    }
    if (method === "POST" && path === "/admin/api/devices/deduplicate") {
      return sendJson(response, 200, { ok: true, ...(await push.deduplicateDevices({ revokeDevice, userId })) });
    }
    const ensureDeviceOwner = (deviceId) => {
      const dev = auth.device(deviceId);
      check(dev && (dev.userId ?? PRIMARY_USER_ID) === userId, 404, "设备不存在");
      return dev;
    };
    const deviceName = /^\/admin\/api\/devices\/([a-f0-9-]{36})$/.exec(path);
    if (method === "PATCH" && deviceName) {
      ensureDeviceOwner(deviceName[1]);
      const body = await jsonBody(request);
      return sendJson(response, 200, await push.rename(deviceName[1], body.name));
    }
    const revoke = /^\/admin\/api\/devices\/([a-f0-9-]{36})\/revoke$/.exec(
      path,
    );
    if (method === "POST" && revoke) {
      ensureDeviceOwner(revoke[1]);
      await revokeDevice(revoke[1]);
      return sendJson(response, 200, { ok: true });
    }
    if (path === '/admin/api/notification-settings' && ['GET', 'PUT'].includes(method)) {
      if (method === 'PUT') {
        requireAdmin(actor);
        return sendJson(response, 200, await notificationSettings.save(await jsonBody(request)));
      }
      return sendJson(response, 200, withInheritedMeta(response, notificationSettings.current(), isAdmin));
    }
    const userSuggestionsSettings = await suggestionsSettings.forUser(userId);
    if (path === '/admin/api/suggestions/settings' && ['GET', 'PUT'].includes(method))
      return sendJson(response, 200, method === 'GET' ? userSuggestionsSettings.current() : await userSuggestionsSettings.updateSettings(await jsonBody(request, 64 * 1024)));
    if (path === '/admin/api/suggestions/habits' && method === 'GET')
      return sendJson(response, 200, suggestions.habitsSummary({ settings: userSuggestionsSettings, agentFilter: isAdmin ? null : (id => canAccessAgent(userId, id)) }));
    if ((path === '/admin/api/suggestions/habits' && method === 'DELETE') || (path === '/admin/api/suggestions/habits/clear' && method === 'POST')) {
      requireAdmin(actor);
      return sendJson(response, 200, await suggestions.clearHabits());
    }
    if (path === '/admin/api/suggestions/phrases' && method === 'GET')
      return sendJson(response, 200, userSuggestionsSettings.listPhrases());
    if (path === '/admin/api/suggestions/phrases' && method === 'POST')
      return sendJson(response, 201, await userSuggestionsSettings.addPhrase(await jsonBody(request, 16 * 1024)));
    if (path === '/admin/api/suggestions/phrases/reorder' && ['PUT', 'POST'].includes(method))
      return sendJson(response, 200, await userSuggestionsSettings.reorderPhrases(await jsonBody(request, 32 * 1024)));
    const adminPhraseMatch = /^\/admin\/api\/suggestions\/phrases\/([A-Za-z0-9_-]{1,64})$/.exec(path);
    if (adminPhraseMatch && ['PUT', 'PATCH'].includes(method))
      return sendJson(response, 200, await userSuggestionsSettings.updatePhrase(adminPhraseMatch[1], await jsonBody(request, 16 * 1024)));
    if (adminPhraseMatch && method === 'DELETE')
      return sendJson(response, 200, await userSuggestionsSettings.deletePhrase(adminPhraseMatch[1]));
    if (path === "/admin/api/push" && ["GET", "PUT"].includes(method)) {
      if (method === "PUT") {
        requireAdmin(actor);
        return sendJson(response, 200, await push.config.save(await jsonBody(request)));
      }
      return sendJson(response, 200, withInheritedMeta(response, push.config.publicConfig(), isAdmin));
    }
    const devicePush = /^\/admin\/api\/devices\/([A-Za-z0-9-]+)\/push(\/test)?$/.exec(path);
    if (devicePush && method === "PUT" && !devicePush[2]) {
      ensureDeviceOwner(devicePush[1]);
      const body = await jsonBody(request);
      return sendJson(response, 200, body.provider
        ? await push.register(devicePush[1], { push: body })
        : await push.setEnabled(devicePush[1], body.enabled));
    }
    if (devicePush && method === "POST" && devicePush[2]) {
      ensureDeviceOwner(devicePush[1]);
      limiter.check(`push-test:${devicePush[1]}`, 10);
      const body = await jsonBody(request); await verifyAgent(body.agentId, { userId });
      return sendJson(response, 200, await push.test(devicePush[1], body.agentId));
    }
    if (method === "POST" && path === "/admin/api/notifications/test") {
      const body = await jsonBody(request);
      if (body.agentId && body.agentId !== "system") {
        await verifyAgent(body.agentId, { userId });
      } else {
        requireAdmin(actor);
      }
      const { item } = await notifications.publish({
        type: "test",
        agentId: body.agentId,
        title: "RokBot 通知测试",
        body: "通知已从你的 Host 发送。点击后返回对应会话。",
      });
      return sendJson(response, 201, item);
    }
    if (method === "GET" && path === "/admin/api/notifications")
      return sendJson(response, 200, {
        items: notifications
          .list(null, {
            filter: (item) => item.agentId === "system" || canAccessAgent(userId, item.agentId),
          })
          .slice(-100)
          .reverse(),
      });
    if (path === "/admin/api/updates" || path.startsWith("/admin/api/updates/")) {
      requireAdmin(actor);
    }
    if (method === "GET" && path === "/admin/api/updates")
      return sendJson(response, 200, updates.adminOverview(origin));
    if (method === "GET" && path === "/admin/api/updates/signing-key")
      return sendJson(response, 200, updates.signingKeySummary());
    if (["PATCH", "PUT"].includes(method) && path === "/admin/api/updates/settings")
      return sendJson(response, 200, await updates.setSettings(await jsonBody(request)));
    if (method === "POST" && path === "/admin/api/updates/upload")
      return sendJson(response, 201, await updates.handleUpload(request, url));
    if (method === "POST" && path === "/admin/api/updates/publish") {
      const published = await updates.publish(await jsonBody(request), origin);
      if (published?.release?.platform === "android") {
        const versionLabel = String(
          published.release.versionName || published.release.version || "new version",
        );
        const releaseKey = String(
          published.release.id || published.release.versionCode || Date.now(),
        ).replace(/[^A-Za-z0-9_.:-]/g, "_");
        const versionCode = Number.isInteger(published.release.versionCode)
          ? published.release.versionCode
          : undefined;
        await notifications.publish({
          id: `update-android-${releaseKey}`.slice(0, 160),
          type: "update",
          agentId: "system",
          targetPlatform: "android",
          version: versionLabel.slice(0, 64),
          ...(versionCode && versionCode > 0 ? { versionCode } : {}),
          title: "有新版本可用",
          body: `RokBot ${versionLabel} 已发布，可在后台自动准备更新。`,
          deepLink: "rokbot-local://updates/android",
        }).catch(() => {});
      }
      return sendJson(response, 201, published);
    }
    const deleteUpdate = /^\/admin\/api\/updates\/([^/]+)\/([A-Za-z0-9_-]{1,128})$/.exec(path);
    if (method === "DELETE" && deleteUpdate)
      return sendJson(response, 200, await updates.remove(decodeURIComponent(deleteUpdate[1]), decodeURIComponent(deleteUpdate[2])));
    throw new HttpError(404, "接口不存在");
  }
  const updateSelfOrigins = process.env.ROKBOT_UPDATE_SELF_ORIGINS ?? process.env.GROKBOT_UPDATE_SELF_ORIGINS ?? "";
  // Shared by the /local/updates/* routes and the update proxy's self-target short-circuit.
  // Callers must have authenticated the device already.
  function matchLocalUpdate(request, path) {
    const localUpdateFeed = /^\/local\/updates\/([A-Za-z0-9._-]+)\.json$/i.exec(path);
    const legacyNestedUpdateFeed = /^\/local\/updates\/(?:macos|windows|linux|darwin-arm64|darwin-x64|win32-x64|linux-x64|linux-arm64)\.json\/([A-Za-z0-9._-]+)\.json$/i.exec(path);
    const updateFeedMatch = localUpdateFeed ?? legacyNestedUpdateFeed;
    if (request.method === "GET" && updateFeedMatch) return { feed: `${updateFeedMatch[1]}.json` };
    const localUpdateFile = /^\/local\/updates\/files\/([^/]+)\/([^/]+)$/.exec(path);
    if (localUpdateFile) return { platform: decodeURIComponent(localUpdateFile[1]), filename: localUpdateFile[2] };
    return null;
  }
  async function serveLocalUpdate(request, response, path, manifestOrigin) {
    const match = matchLocalUpdate(request, path);
    if (!match) return false;
    if (match.feed) {
      sendJson(response, 200, updates.manifestFor(match.feed, manifestOrigin));
      return true;
    }
    await updates.serveFile(request, response, match.platform, match.filename);
    return true;
  }
  async function handle(request, response, web = false) {
    securityHeaders(response);
    check(
      request.url?.startsWith("/") && !request.url.startsWith("//"),
      400,
      "请求地址无效",
    );
    const path = request.url.split("?")[0];
    const origin = requestOrigin(request, web);
    const mainOrigin = web ? peerOrigin(origin, false) : origin;
    delete request.headers['x-rokbot-tailcat-ingress'];
    delete request.headers['x-grokbot-tailcat-ingress'];
    request.rokbotOrigin = origin;
    const url = new URL(request.url, origin);
    // In-app canvas links need a device credential; public links only need the canvas public.
    // On the web listener a frame is a plain navigation (no x-rokbot-web header), so the
    // signed-in browser's session cookie (HttpOnly, SameSite=Strict) is the credential there.
    if (await routeCanvas(request, response, path, url, {
      store: canvasStore,
      authorize: () => {
        if (federation.role() !== 'primary') return false;
        if (web) return Boolean(webClient.browserDevice(request)?.device);
        try { device(request, false); return true; } catch { return false; }
      },
      authorizeMeta: (_req, meta) => {
        if (!meta?.agentId) return true;
        const dev = web ? webClient.browserDevice(request)?.device : (() => { try { return device(request, false); } catch { return null; } })();
        return Boolean(dev && canAccessAgent(dev.userId, meta.agentId));
      },
    })) return;
    if (web) {
      check(origin !== mainOrigin, 403, "网页版需要与管理页不同的地址");
      if (await webRoute(request, response, path, url, origin, mainOrigin)) return;
    } else {
      if (path.startsWith("/admin/api/"))
        return adminRoutes(request, response, path, origin, url);
      if (path === "/web" || path.startsWith("/web/"))
        return webMoved(request, response, path, url, peerOrigin(origin, true));
    }
    if (!web && request.method === 'POST' && path === '/internal/vault/card') {
      check(['127.0.0.1', '::1', '::ffff:127.0.0.1'].includes(request.socket.remoteAddress) &&
        internalToken && equal(bearer(request), internalToken), 401, 'Invalid internal credential');
      const { id } = vault.saveCard(await jsonBody(request, 32 * 1024));
      return sendJson(response, 200, { id });
    }
    // The system assistant's search_help tool (host/runtime/system-assistant.mjs): the runtime may not
    // reach other hosts, so the Host service asks the help center for it, for that Bot only.
    if (!web && request.method === 'POST' && path === '/internal/help/search') {
      check(['127.0.0.1', '::1', '::ffff:127.0.0.1'].includes(request.socket.remoteAddress) &&
        internalToken && equal(bearer(request), internalToken), 401, 'Invalid internal credential');
      const body = await jsonBody(request, 16 * 1024);
      check(systemAssistants.has(body?.agentId), 403, '只有系统助手可以查帮助知识库');
      const items = await searchHelpCenter(helpCenter(), { query: body?.query, limit: body?.limit,
        userId: tenants.ownerOf(body.agentId) ?? undefined });
      return sendJson(response, 200, { items });
    }
    if (await mediaInternal(request, response, path, { internalToken, mediaServices, webServices })) return;
    if (!web && await migrateInbox(request, response, path, migration, { limiter })) return;
    if (request.method === 'POST' && ['/federation/v1/pair', '/federation/v1/sync', '/federation/v1/revoke'].includes(path)) {
      limiter.check(`federation:${request.socket.remoteAddress}`, 120);
      const envelope = await jsonBody(request, 512 * 1024);
      return sendJson(response, 200, path.endsWith('/pair') ? await federation.receivePair(envelope) : path.endsWith('/revoke') ? await federation.receiveRevocation(envelope) : await federation.receiveSync(envelope));
    }
    if (request.method === 'POST' && path.startsWith('/internal/federation/')) {
      check(internalToken && equal(bearer(request), internalToken), 401, 'Invalid internal credential');
      return sendJson(response, 200, await federationInternal(federation, path.slice('/internal/federation/'.length), await jsonBody(request)));
    }
    const hook = /^\/hooks\/v1\/([a-f0-9-]{36})$/.exec(path);
    if (hook && request.method === 'POST') {
      const result = await webhooks.receive(request, hook[1], path);
      return sendJson(response, result.duplicate ? 200 : 202, result);
    }
    const automationHook = /^\/automations\/webhook\/([a-f0-9-]{36})$/.exec(path);
    if (automationHook && request.method === 'POST') {
      const result = await automationWebhooks.receive(request, automationHook[1], {
        verifyAutomation: async (agentId, localId) => {
          let list;
          try {
            list = await internalHostClient(hostUrl, internalToken)('getAgentAutomations', { id: agentId });
          } catch (error) {
            if (error instanceof HttpError && error.status < 500) return { exists: false, enabled: false };
            throw new HttpError(503, 'Host temporarily unavailable');
          }
          const item = Array.isArray(list) ? list.find(candidate => candidate.id === localId) : null;
          if (!item || !hasWebhookTrigger(item.trigger)) return { exists: false, enabled: false };
          return { exists: true, enabled: Boolean(item.isEnabled), name: item.name, createdAt: item.createdAt };
        },
      });
      return sendJson(response, 202, result);
    }
    if (request.method === 'POST' && path.startsWith('/internal/webhooks/')) {
      check(internalToken && equal(bearer(request), internalToken), 401, 'Invalid internal credential');
      const body = await jsonBody(request);
      if (path === '/internal/webhooks/claim') {
        return sendJson(response, 200, await webhooks.claim(body.worker, { holding: body.holding, busyAgents: body.busyAgents }));
      }
      if (path === '/internal/webhooks/finish') return sendJson(response, 200, await webhooks.finish(body));
      throw new HttpError(404, 'Unknown webhook operation');
    }
    if (request.method === 'POST' && path.startsWith('/internal/automation-webhooks/')) {
      check(internalToken && equal(bearer(request), internalToken), 401, 'Invalid internal credential');
      const body = await jsonBody(request);
      if (path === '/internal/automation-webhooks/credential') {
        check(typeof body?.agentId === 'string' && typeof body?.localId === 'string', 400, 'Invalid request');
        return sendJson(response, 200, await automationWebhooks.ensureCredential({
          agentId: body.agentId, localId: body.localId, createdAt: body.createdAt,
        }));
      }
      if (path === '/internal/automation-webhooks/claim') {
        return sendJson(response, 200, await automationWebhooks.claim(body.worker, { holding: body.holding, busyAgents: body.busyAgents }));
      }
      if (path === '/internal/automation-webhooks/finish') return sendJson(response, 200, await automationWebhooks.finish(body));
      throw new HttpError(404, 'Unknown automation webhook operation');
    }
    if (request.method === 'POST' && path.startsWith('/internal/sharing/')) {
      check(internalToken && equal(bearer(request), internalToken), 401, 'Invalid internal credential');
      return sendJson(response, 200, await sharing.internal(path.slice('/internal/sharing/'.length), await jsonBody(request, 21 * 1024 * 1024)));
    }
    if (request.method === "GET" && ["/health", "/healthz"].includes(path))
      return sendJson(response, 200, {
        ok: true,
        initialized: auth.initialized,
      });
    const publicInvitePage = /^\/invite\/([A-Za-z0-9_-]{32,256})\/?$/.exec(path);
    if (publicInvitePage && ["GET", "HEAD"].includes(request.method)) {
      return sendPage(response, "invite.html", request.method);
    }
    const publicInviteApi = /^\/api\/public\/invites\/([A-Za-z0-9_-]{32,256})(?:\/(accept))?$/.exec(path);
    if (publicInviteApi) {
      const inviteToken = publicInviteApi[1];
      const action = publicInviteApi[2] || "";
      if (!action && request.method === "GET") {
        limiter.check(`invite-inspect:${request.socket.remoteAddress}`, 30);
        const invite = auth.inspectInvite(inviteToken);
        return sendJson(response, 200, {
          ok: true,
          hostName: profile.current().hostName,
          role: invite.role,
          boxPreset: invite.boxPreset,
          expiresAt: invite.expiresAt,
          note: invite.note,
          webLoginUrl: `${peerOrigin(origin, true)}/web/login`,
        });
      }
      if (action === "accept" && request.method === "POST") {
        limiter.check(`invite-accept:${request.socket.remoteAddress}`, 10);
        const body = await jsonBody(request, 8192);
        const { user: created, boxPreset } = await auth.acceptInvite(inviteToken, body);
        try {
          await tenants.ensureUserWorkspace(created.id, created.tenantId);
          await tenants.setBoxConfigForUser(created.id, { preset: boxPreset });
        } catch (error) {
          await auth.deleteUser(created.id).catch(() => {});
          throw error;
        }
        void systemAssistants.reconcile();
        return sendJson(response, 201, {
          ok: true,
          user: { ...created, box: tenantBoxes.statusForUser(created.id) },
          webLoginUrl: `${peerOrigin(origin, true)}/web/login`,
        });
      }
      throw new HttpError(405, "Method not allowed");
    }
    if (request.method === "POST" && path === "/connect/pair") {
      return handleConnectPair({
        request,
        response,
        origin,
        auth,
        federation,
        limiter,
        legacyBundleIdFor: id => push.bundleIdOf(id),
        onPaired: cleanupPairedResult,
        getTailcatLink: () => network.listener?.status?.link ?? null,
      });
    }
    if (request.method === 'GET' && ['/local/notification-settings', '/local/notification-settings/events'].includes(path)) {
      const found = device(request); connections.track(found.id, response);
      return path.endsWith('/events') ? notificationSettings.subscribe(response) : sendJson(response, 200, notificationSettings.current());
    }
    if (request.method === "POST" && path === "/internal/notifications") {
      check(
        internalToken && equal(bearer(request), internalToken),
        401,
        "内部凭证无效",
      );
      if (federation.role() === 'member') { await jsonBody(request); return sendJson(response, 200, { delegated: true }); }
      const result = await notifications.publish(await jsonBody(request));
      return sendJson(response, result.created ? 201 : 200, result.item);
    }
    if (request.method === 'POST' && path === '/internal/audio/transcriptions') {
      check(internalToken && equal(bearer(request), internalToken), 401, '内部凭证无效');
      return speech.route(request, response);
    }
    if (request.method === 'POST' && path === '/local/audio/transcriptions') {
      const found = device(request, web);
      check(userPermissionsFor(found).voice !== false, 403, '管理员已关闭该账号的语音权限');
      limiter.check(`speech:${found.id}`, 30);
      connections.track(found.id, response);
      return speech.route(request, response);
    }
    if (path === '/local/audio/speech' || path === SPEECH_RPC_PATH) {
      // Voice-memo playback. The RPC path also answers clients whose interceptor forwards
      // /aiserver.v1.AiService/TextToSpeech unchanged; it always replies in the RPC JSON shape.
      const found = device(request, web);
      check(userPermissionsFor(found).voice !== false, 403, '管理员已关闭该账号的语音权限');
      limiter.check(`speech-synthesis:${found.id}`, 30);
      connections.track(found.id, response);
      return audioSpeech.route(request, response, { json: path === SPEECH_RPC_PATH,
        authorizeAgent: agentId => canAccessAgent(found.userId, agentId),
        resolveAgent: agentId => verifyAgent(agentId, { includeProfile: true, userId: found.userId }) });
    }
    if (path === AVATAR_IMAGE_LOCAL_PATH || path === AVATAR_IMAGE_RPC_PATH) {
      // Bot avatar page > Generate. The RPC path also answers clients whose interceptor forwards
      // /aiserver.v1.AiService/RunGenerateImage unchanged (before this route it was a silent 404).
      const found = device(request, web);
      limiter.check(`avatar-image:${found.id}`, 10);
      connections.track(found.id, response);
      return avatarImage.route(request, response);
    }
    if (request.method === 'POST' && path === '/local/voice/session') {
      const found = device(request, web);
      check(userPermissionsFor(found).voice !== false, 403, '管理员已关闭该账号的语音权限');
      limiter.check(`voice-session:${found.id}`, 10);
      const { agentId, audioProcessing, voice: preference } = await jsonBody(request, 2048);
      const voicePreference = callVoicePreference(preference);
      return sendJson(response, 200, voice.issue(found.id, await verifyAgent(agentId, { includeProfile: true, userId: found.userId }), origin, audioProcessing, voicePreference));
    }
    // Call settings (the gear in the call bar): the voices the administrator listed for the
    // current provider and the speed range. IDs and names only; provider voice IDs stay here.
    if (request.method === 'GET' && path === '/local/voice/options') {
      const found = device(request, web);
      check(userPermissionsFor(found).voice !== false, 403, '管理员已关闭该账号的语音权限');
      return sendJson(response, 200, voiceConfig.callOptions());
    }
    if (request.method === 'PUT' && path === '/local/voice/preference') {
      const found = device(request, web);
      check(userPermissionsFor(found).voice !== false, 403, '管理员已关闭该账号的语音权限');
      limiter.check(`voice-preference:${found.id}`, 60);
      const { agentId, voice: preference } = await jsonBody(request, 2048);
      check(typeof agentId === 'string' && agentId.length > 0 && agentId.length <= 256, 400, 'Invalid voice Bot');
      return sendJson(response, 200, voice.updatePreference(found.id, agentId, callVoicePreference(preference) ?? null));
    }
    if (request.method === 'POST' && path === '/local/voice/replay') {
      const found = device(request, web);
      check(userPermissionsFor(found).voice !== false, 403, '管理员已关闭该账号的语音权限');
      limiter.check(`voice-replay:${found.id}`, 60);
      connections.track(found.id, response);
      const { agentId, speaker, text, voice: preference } = await jsonBody(request, 64 * 1024);
      check(speaker === 'assistant' || speaker === 'user', 400, 'Invalid voice speaker');
      check(typeof text === 'string' && text.trim().length > 0 && text.length <= MAX_VOICE_TEXT, 400, 'Voice text is required');
      check(typeof agentId === 'string' && agentId.trim().length > 0 && agentId.length <= 256, 400, 'Invalid voice Bot');
      const agent = await verifyAgent(agentId.trim(), { includeProfile: true, userId: found.userId });
      const normalizedText = text.trim();
      const cached = await voiceCallAudio.get({ agentId: agent.id, speaker, text: normalizedText });
      if (cached) {
        return sendJson(response, 200, { audioBase64: cached.toString('base64'), mimeType: 'audio/wav', cache: 'hit' });
      }
      check(speaker === 'assistant', 404, '该条用户原声缓存已过期或未保存');
      const abort = new AbortController();
      response.on('close', () => { if (!response.writableFinished) abort.abort(); });
      const { wav } = await synthesis.synthesizeWav(normalizedText, {
        agent,
        preference: callVoicePreference(preference),
        signal: abort.signal,
      });
      await voiceCallAudio.put({ agentId: agent.id, speaker, text: normalizedText }, wav).catch(() => {});
      return sendJson(response, 200, { audioBase64: wav.toString('base64'), mimeType: 'audio/wav', cache: 'miss' });
    }
    if (request.method === 'GET' && path === '/local/voice/status') {
      const found = device(request, web);
      check(userPermissionsFor(found).voice !== false, 403, '管理员已关闭该账号的语音权限');
      return sendJson(response, 200, { enabled: voiceConfig.publicConfig().enabled && speech.publicConfig().enabled });
    }
    if (request.method === "POST" && path.startsWith("/internal/connectors/")) {
      check(internalToken && equal(bearer(request), internalToken), 401, "内部凭证无效");
      return sendJson(response, 200, await connectors.internal(path.slice("/internal/connectors/".length), await jsonBody(request, 512 * 1024)));
    }
    if (request.method === "GET" && path === "/connectors/oauth/callback") {
      let result;
      try { result = await connectors.oauth.complete(url.searchParams); }
      catch {
        response.writeHead(303, { location: "/connectors/result?status=error" });
        return response.end();
      }
      // Absolute redirect to the deployment domain set by the browser round-trip.
      const back = new URL(result.returnTo === "admin"
        ? `/admin?view=connectors&authorization=${result.ok ? "success" : "error"}`
        : `/connectors/result?status=${result.ok ? "success" : "error"}`, canonical ? canonical : url.origin).href;
      response.writeHead(303, { location: back });
      return response.end();
    }
    if (path === "/local/connectors" || path.startsWith("/local/connectors/")) {
      const found = device(request, web);
      if (request.method !== "GET") {
        check(found.role !== "member", 403, "仅管理员可修改上级后台配置");
      }
      return sendJson(response, 200, await connectors.route("local", request.method, path,
        request.method === "GET" ? {} : await jsonBody(request, 512 * 1024), webhookOrigin(request, mainOrigin),
        { kind: "device", id: found.id }));
    }
    if (path.startsWith('/local/app-intents/')) {
      const found = device(request, web), intentMethod = path.slice('/local/app-intents/'.length);
      check(request.method === 'POST' && mobileAppIntentMethods.has(intentMethod), 404, 'App Intent method not found');
      limiter.check(`app-intents:${found.id}`, 120);
      const intentArgs = await jsonBody(request, intentMethod === 'UpdateGrokBotAgent' ? 4 * 1024 * 1024 : 512 * 1024, { allowEmpty: true });
      if (intentMethod === 'UpdateGrokBotAgent') systemAssistants.guardRpc('updateAgent', { id: typeof intentArgs?.id === 'string' ? intentArgs.id.trim() : '', profile: intentArgs });
      return sendJson(response, 200, await mobileAppIntentRpc(internalHostClient(hostUrl, internalToken), intentMethod,
        intentArgs, { canAccessAgent: (id) => canAccessAgent(found.userId, id) }));
    }
    if (PROFILE_RPC_PATHS.includes(path)) {
      // Account avatar (avatar page Done + every screen's round avatar): these two RPCs used to 404,
      // which made the phone drop the save without a word (see user-profile-photo.mjs).
      const found = device(request, web);
      limiter.check(`profile-photo:${found.id}`, 20);
      connections.track(found.id, response);
      request.rokbotUserId = found.userId;
      return userProfilePhoto.route(request, response);
    }
    if (localPreferenceRpcPaths.has(path)) {
      // The 1.26 mobile app checks team and cloud-agent review preferences before it shows the
      // Auto-review switch. A self-hosted Host has neither, which `{}` says (as desktop and iOS do).
      device(request, web);
      check(request.method === "POST", 405, "不支持的请求方法");
      await jsonBody(request, 64 * 1024, { allowEmpty: true });
      return sendJson(response, 200, {});
    }
    if (path.startsWith("/local/mobile-rpc/")) {
      const found = device(request, web), method = path.slice("/local/mobile-rpc/".length);
      check(request.method === "POST" && mobileConnectorMethods.has(method), 404, "连接应用接口不存在");
      const readOnlyMobileMethods = new Set([
        "ListMarketplaces", "GetPluginDetails", "ListMarketplacePlugins", "ListPrivateMarketplacePlugins",
        "GetEffectiveUserPlugins", "GetAvailableMcpServers", "ListSandMcpTools", "CheckHttpMcpStatus",
        "GetGrokBotMcpToolPermissions", "ListPublicGrokBotMarketplaceListings", "GetTeamPluginPopularity",
      ]);
      if (!readOnlyMobileMethods.has(method)) {
        check(found.role !== "member", 403, "仅管理员可修改上级后台配置");
      }
      return sendJson(response, 200, await connectors.mobile(method,
        // The original client omits the body for parameterless RPC methods.
        await jsonBody(request, 512 * 1024, { allowEmpty: true }), webhookOrigin(request, mainOrigin), { kind: "device", id: found.id },
        { statusOnly: found.role === "member" }));
    }
    if (path.startsWith("/vnc/")) {
      check(["GET", "HEAD"].includes(request.method), 405, "不支持的请求方法");
      const access = await vncAccess(request, url, path, clientOriginFor(request, web), web);
      connections.track(access.deviceId, response);
      // The web client's computer view gains the bridge (web-routes.mjs serves its scripts).
      const page = web && request.method === "GET" && /^\/vnc\/(desktop|fork)\/vnc(_lite|_auto)?\.html$/.test(path);
      // What the shared websockify should see as Origin (and which display): the Host's decision.
      const headers = { ...request.headers, origin: viewerOrigin(access, request) };
      delete headers.authorization;
      const forwarded = { ...access, headers, path: upstreamPath(access, request), refused: "电脑画面服务未接受这个查看请求，请重新打开电脑预览" };
      return proxyHttp(request, response, page && webClient.available
        ? { ...forwarded, transformHtml: html => WebClient.injectVncBridge(html, path.slice(0, path.lastIndexOf("/"))) }
        : forwarded);
    }
    if (await desktopCapabilities.route(request, response, path)) return;
    if (await browserProviders.route(request, response, path)) return;
    if (await localExecProxy.route(request, response, path)) return;
    if (request.method === "GET" && path === "/connect/status") {
      const hasCredential = web ? Boolean(cookie(request, "rokbot_web")) : request.headers.authorization !== undefined;
      const summary = await models.statusSummary();
      if (!hasCredential) {
        return sendJson(response, 200, {
          ok: true,
          brand: "RokBot",
          initialized: auth.initialized,
          needsModel: summary.needsModel,
          configured: summary.configured,
          connected: false,
          hostName: profile.current().hostName,
        });
      }
      const found = device(request, web);
      const tcLink = network.listener?.status?.link ?? null;
      return sendJson(response, 200, {
        ok: true,
        brand: "RokBot",
        initialized: auth.initialized,
        needsModel: summary.needsModel,
        configured: summary.configured,
        connected: true,
        deviceId: found.id,
        deviceName: found.name,
        platform: found.platform,
        userId: found.userId,
        role: found.role,
        tailcat: {
          enabled: Boolean(network.store.value.enabled),
          ready: Boolean(tcLink),
          link: tcLink,
        },
      });
    }
    if (request.method === "GET" && path === "/local/status") {
      const found = device(request, web);
      const [summary, reload, hostVersion] = await Promise.all([
        models.statusSummary(),
        models.localReloadStatus({ isAdmin: found.role === "admin" && canDeviceConfigureModel(found) }),
        readHostVersion(),
      ]);
      const policy = tenants.policyForUser(found.userId ?? PRIMARY_USER_ID);
      return sendJson(response, 200, {
        ok: true,
        brand: "RokBot",
        initialized: auth.initialized,
        configured: summary.configured,
        needsModel: summary.needsModel,
        canConfigureModel: canDeviceConfigureModel(found),
        pairedWith: found.pairedWith ?? null,
        userId: found.userId,
        role: found.role,
        isAdmin: found.role === "admin",
        hostConfigReadOnly: found.role !== "admin",
        permissions: userPermissionsFor(found),
        modelPolicy: policy.model,
        hostVersion,
        defaultMachineId: resolveDefaultMachineId(),
        deviceId: found.id,
        deviceName: found.name,
        platform: found.platform,
        hostName: profile.current(found.userId).hostName,
        reload,
      });
    }
    if (request.method === "GET" && path === "/local/model") {
      const found = device(request, web);
      await authorizeDeviceModel(request, found);
      const current = await models.currentOrEmpty();
      const configured = isConfiguredModelRouting(current.routing);
      return sendJson(response, 200, {
        ok: true,
        config: publicModelRouting(current.routing),
        hasJevApiKey: Boolean(current.jevApiKey),
        configured,
        needsModel: !configured,
        routingMigrated: current.routingMigrated,
        ...(current.corruptConfig ? { corruptConfig: true } : {}),
        reload: await models.localReloadStatus({ isAdmin: found.role === "admin" }),
        canConfigureModel: true,
      });
    }
    if (request.method === "PUT" && path === "/local/model") {
      const found = device(request, web);
      await authorizeDeviceModel(request, found);
      const saved = await models.save(await jsonBody(request));
      const current = await models.currentOrEmpty();
      return sendJson(response, 200, {
        ok: true,
        config: publicModelRouting(current.routing),
        hasJevApiKey: saved.hasJevApiKey,
        configured: saved.configured,
        needsModel: !saved.configured,
        reload: await models.localReloadStatus({ isAdmin: found.role === "admin" }),
        canConfigureModel: true,
      });
    }
    if (request.method === "POST" && path === "/local/model/catalog") {
      const found = device(request, web);
      await authorizeDeviceModel(request, found);
      limiter.check(`local-model-catalog:${found.id}`, 30);
      return sendJson(response, 200, { ok: true, ...(await models.catalog(await jsonBody(request))) });
    }
    if (request.method === "POST" && path === "/local/model/test") {
      const found = device(request, web);
      await authorizeDeviceModel(request, found);
      limiter.check(`local-model-test:${found.id}`, 10);
      return sendJson(response, 200, await models.test(await jsonBody(request)));
    }
    if (request.method === "POST" && path === "/local/model/reload/force") {
      const found = device(request, web);
      check(found.role === "admin", 403, "仅管理员可强制应用模型配置");
      await authorizeDeviceModel(request, found);
      limiter.check(`local-model-force:${found.id}`, 5);
      if (request.headers["content-type"]) {
        await jsonBody(request, 4096, { allowEmpty: true });
      }
      const reload = await models.requestForceReload({
        requestedBy: { deviceId: found.id, userId: found.userId ?? null },
      });
      return sendJson(response, 202, { ok: true, reload });
    }
    if (["GET", "PUT"].includes(request.method) && path === "/local/suggestions/settings") {
      const found = device(request, web);
      limiter.check(`suggestions-settings:${found.id}`, 60);
      const userSuggestionsSettings = await suggestionsSettings.forUser(found.userId);
      return sendJson(
        response,
        200,
        request.method === "GET"
          ? userSuggestionsSettings.current()
          : await userSuggestionsSettings.updateSettings(await jsonBody(request, 64 * 1024)),
      );
    }
    if (path === "/local/suggestions/phrases" && request.method === "GET") {
      const found = device(request, web);
      const userSuggestionsSettings = await suggestionsSettings.forUser(found.userId);
      return sendJson(response, 200, userSuggestionsSettings.listPhrases());
    }
    if (path === "/local/suggestions/phrases" && request.method === "POST") {
      const found = device(request, web);
      limiter.check(`suggestions-phrases:${found.id}`, 60);
      const userSuggestionsSettings = await suggestionsSettings.forUser(found.userId);
      return sendJson(response, 201, await userSuggestionsSettings.addPhrase(await jsonBody(request, 16 * 1024)));
    }
    if (path === "/local/suggestions/phrases/reorder" && ["PUT", "POST"].includes(request.method)) {
      const found = device(request, web);
      limiter.check(`suggestions-phrases:${found.id}`, 60);
      const userSuggestionsSettings = await suggestionsSettings.forUser(found.userId);
      return sendJson(response, 200, await userSuggestionsSettings.reorderPhrases(await jsonBody(request, 32 * 1024)));
    }
    const localPhraseMatch = /^\/local\/suggestions\/phrases\/([A-Za-z0-9_-]{1,64})$/.exec(path);
    if (localPhraseMatch && ["PUT", "PATCH"].includes(request.method)) {
      const found = device(request, web);
      limiter.check(`suggestions-phrases:${found.id}`, 60);
      const userSuggestionsSettings = await suggestionsSettings.forUser(found.userId);
      return sendJson(response, 200, await userSuggestionsSettings.updatePhrase(localPhraseMatch[1], await jsonBody(request, 16 * 1024)));
    }
    if (localPhraseMatch && request.method === "DELETE") {
      const found = device(request, web);
      limiter.check(`suggestions-phrases:${found.id}`, 60);
      const userSuggestionsSettings = await suggestionsSettings.forUser(found.userId);
      return sendJson(response, 200, await userSuggestionsSettings.deletePhrase(localPhraseMatch[1]));
    }
    if (request.method === "POST" && path === "/local/suggestions/feedback") {
      // A tapped suggestion or a dismissed strip: kept on this Host to rank this Bot's suggestions.
      const found = device(request, web);
      limiter.check(`suggestions-feedback:${found.id}`, 240);
      const body = await jsonBody(request, 16 * 1024, { allowEmpty: true });
      const rawAgentId = typeof body?.agentId === "string" ? body.agentId.trim() : "";
      check(/^[A-Za-z0-9_-]{1,128}$/.test(rawAgentId), 400, "Bot ID 无效");
      check(canAccessAgent(found.userId, rawAgentId), 404, "Bot 不存在");
      const userSuggestionsSettings = await suggestionsSettings.forUser(found.userId);
      const redact = vault.redactor();
      return sendJson(response, 200, await suggestions.feedback({
        agentId: rawAgentId,
        action: typeof body?.action === "string" ? body.action : "",
        text: typeof body?.text === "string" ? redact(body.text, { detect: true }) : "",
        shown: Array.isArray(body?.shown) ? redactFields(body.shown, redact, { detect: true }) : [],
        settings: userSuggestionsSettings,
      }));
    }
    if (path === "/local/suggestions/habits" && request.method === "GET") {
      const found = device(request, web);
      const userSuggestionsSettings = await suggestionsSettings.forUser(found.userId);
      return sendJson(response, 200, suggestions.habitsSummary({
        settings: userSuggestionsSettings,
        agentFilter: found.role === "admin" ? null : (id) => canAccessAgent(found.userId, id),
      }));
    }
    if ((path === "/local/suggestions/habits" && request.method === "DELETE")
      || (path === "/local/suggestions/habits/clear" && request.method === "POST")) {
      const found = device(request, web);
      check(found.role === "admin", 403, "仅管理员可清空全局输入习惯");
      limiter.check(`suggestions-habits:${found.id}`, 20);
      return sendJson(response, 200, await suggestions.clearHabits());
    }
    if (request.method === "POST" && path === "/local/suggestions/complete") {
      const found = device(request, web);
      limiter.check(`suggestions-complete:${found.id}`, 240);
      const body = await jsonBody(request, 32 * 1024, { allowEmpty: true });
      const rawAgentId = typeof body?.agentId === "string" ? body.agentId.trim() : "";
      if (rawAgentId) {
        check(/^[A-Za-z0-9_-]{1,128}$/.test(rawAgentId), 400, "Bot ID 无效");
        check(canAccessAgent(found.userId, rawAgentId), 404, "Bot 不存在");
      }
      check(body?.text === undefined || typeof body.text === "string", 400, "补全内容无效");
      const userSuggestionsSettings = await suggestionsSettings.forUser(found.userId);
      // A newer keystroke closes this request on the client: stop the model call too.
      const abort = new AbortController();
      const cancel = () => { if (!response.writableEnded) abort.abort(new Error("Completion request cancelled")); };
      request.once("aborted", cancel);
      response.once("close", cancel);
      const redact = vault.redactor();
      const result = await suggestions.complete({
        agentId: rawAgentId,
        lastEntryId: typeof body?.lastEntryId === "string" ? body.lastEntryId.slice(0, 128) : "",
        locale: typeof body?.locale === "string" ? body.locale.slice(0, 32) : "",
        text: typeof body?.text === "string" ? redact(body.text, { detect: true }).slice(0, 4000) : "",
        recentMessages: Array.isArray(body?.recentMessages) ? redactFields(body.recentMessages.slice(-8), redact, { detect: true }) : undefined,
        signal: abort.signal,
        settings: userSuggestionsSettings,
      });
      if (abort.signal.aborted || response.destroyed) return;
      return sendJson(response, 200, result);
    }
    if (request.method === "POST" && path === "/local/suggestions") {
      const found = device(request, web);
      limiter.check(`suggestions:${found.id}`, 60);
      const body = await jsonBody(request, 32 * 1024, { allowEmpty: true });
      const rawAgentId = typeof body?.agentId === "string" ? body.agentId.trim() : "";
      if (rawAgentId) {
        check(/^[A-Za-z0-9_-]{1,128}$/.test(rawAgentId), 400, "Bot ID 无效");
        check(canAccessAgent(found.userId, rawAgentId), 404, "Bot 不存在");
      }
      const agentId = rawAgentId;
      const lastEntryId = typeof body?.lastEntryId === "string" ? body.lastEntryId.slice(0, 128) : "";
      const locale = typeof body?.locale === "string" ? body.locale.slice(0, 32) : "";
      const recentMessages = Array.isArray(body?.recentMessages) ? body.recentMessages.slice(-8) : undefined;
      // Echoed back so a client can drop a late answer to an older request.
      const requestId = typeof body?.requestId === "string" && /^[A-Za-z0-9_.:-]{1,64}$/.test(body.requestId) ? body.requestId : "";
      const userSuggestionsSettings = await suggestionsSettings.forUser(found.userId);
      if (body?.prefetch === true) {
        // Entering a chat: generate in the background; the request on focus hits the cache.
        const accepted = suggestions.prefetch({ agentId, locale });
        return sendJson(response, 202, { accepted, agentId, requestId });
      }
      return sendJson(response, 200, { ...await suggestions.generate({
        agentId,
        lastEntryId,
        locale,
        recentMessages,
        // The composer's reply quotes (what the next message replies to): context only.
        quotes: Array.isArray(body?.quotes) ? body.quotes.slice(0, 3) : undefined,
        force: body?.force === true,
        settings: userSuggestionsSettings,
      }), requestId });
    }
    if (path.startsWith("/local/tasks") || path.startsWith("/local/proactive")) {
      const found = device(request, web);
      const handled = await tasksProactiveApi.handleTasksAndProactive({
        request,
        response,
        path,
        prefix: "/local",
        userId: found.userId,
        rateKey: found.id,
        url,
      });
      if (handled !== false) return handled;
    }
    if (["GET", "PUT"].includes(request.method) && path === "/local/device") {
      const found = device(request, web);
      return sendJson(
        response,
        200,
        request.method === "GET"
          ? push.get(found.id)
          : await push.register(found.id, await jsonBody(request), {
              onSuperseded: ids => {
                for (const id of ids) {
                  tickets.revoke(id);
                  connections.revoke(id);
                }
              },
            }),
      );
    }
    if (await handleUpdateProxy(request, response, path, url, {
      device,
      connections,
      selfOrigins: normalizeSelfOrigins([canonical, webCanonical, updateSelfOrigins, origin]),
      // Proxy already authenticated the device; serve the manifest/file in-process with the
      // same logic as the routes below, keeping URLs on the origin the client asked for.
      serveSelf: (req, res, selfPath, selfOrigin) => serveLocalUpdate(req, res, selfPath, selfOrigin),
    })) return;
    if (matchLocalUpdate(request, path)) {
      device(request);
      await serveLocalUpdate(request, response, path, updatesOriginFor(request, web));
      return;
    }
    const iosPlist = /^\/updates\/ios\/([^/]+)\/manifest\.plist$/.exec(path);
    if (iosPlist) {
      return updates.serveIosManifestPlist(request, response, decodeURIComponent(iosPlist[1]), origin);
    }
    const iosAltStore = /^\/updates\/ios\/([^/]+)\/altstore\.json$/.exec(path);
    if (iosAltStore) {
      return updates.serveIosAltStoreJson(request, response, decodeURIComponent(iosAltStore[1]), origin);
    }
    const iosFile = /^\/updates\/ios\/([^/]+)\/([^/]+)$/.exec(path);
    if (iosFile) {
      return updates.serveIosTokenArtifact(request, response, decodeURIComponent(iosFile[1]), iosFile[2]);
    }
    if (request.method === "POST" && path === "/local/device/push/test") {
      const found = device(request);
      limiter.check(`local-push-test:${found.id}`, 10);
      const body = await jsonBody(request);
      if (body.agentId) await verifyAgent(body.agentId, { userId: found.userId });
      return sendJson(response, 200, await push.test(found.id, body.agentId || "rokbot-test", { bypassForeground: body.bypassForeground !== false }));
    }
    if (path === "/local/device/revoke") {
      const found = device(request);
      check(request.method === "POST", 405, "不支持的请求方法");
      await revokeDevice(found.id);
      return sendJson(response, 200, { ok: true, deviceId: found.id });
    }
    if (request.method === "POST" && path === "/local/account/password") {
      const found = device(request, web);
      limiter.check(`change-password:${found.userId}`, 10);
      const { currentPassword, newPassword } = await jsonBody(request, 4096);
      await auth.changePassword(found.userId, currentPassword, newPassword);
      return sendJson(response, 200, { ok: true });
    }
    if (request.method === "GET" && path === "/local/computers") {
      device(request);
      const status = options.computers?.() ?? { available: false, computers: [] }, computers = new Map(status.computers.map(item => [item.id, item]));
      for (const item of desktopCapabilities.list()) {
        const previous = computers.get(item.machineId);
        computers.set(item.machineId, { ...previous, id: item.machineId, label: item.label, connected: true, platform: item.platform ?? 'darwin',
          capabilities: [...new Set([...(previous?.capabilities ?? []), 'gui'])],
          ...(previous?.localToolPermission ? { localToolPermission: previous.localToolPermission } : {}) });
      }
      return sendJson(response, 200, { available: status.available || computers.size > 0, computers: [...computers.values()] });
    }
    if (path.startsWith("/local/speedtest/")) {
      const found = device(request);
      if (await speedTest.handle(request, response, path, url, found.id)) return;
    }
    if (path === "/local/features" || path.startsWith("/local/features/")) {
      // The Web client reads the interface switches from the same list.
      const found = device(request, web);
      // Trying on clothes asks for many small parts.
      const parts = path.startsWith("/local/features/office/parts/");
      limiter.check(`${parts ? "office-parts" : "features"}:${found.id}`, parts ? 900 : 120);
      const handled = await clientFeatures.handleDevice({ request, response, path, userId: found.userId });
      if (handled !== false) return handled;
    }
    if (path === "/local/experts" || path.startsWith("/local/experts/")) {
      const found = device(request, web);
      limiter.check(`experts:${found.id}`, 60);
      const handled = await experts.handleDevice({ request, response, path, user: found });
      if (handled !== false) return handled;
    }
    if (path === "/local/pairing-codes" || path.startsWith("/local/pairing-codes/")) {
      const found = device(request, web);
      const handled = await selfPairing.handleDevice({ request, response, path, found, limiter,
        addresses: () => ({ serverUrl: mainOrigin, webUrl: webClient.available ? `${peerOrigin(origin, true)}/web/` : null }) });
      if (handled !== false) return handled;
    }
    if (request.method === "GET" && (path === "/local/help/ticket" || path === "/local/help/unread")) {
      // 「我要反馈/吐槽」: a signed address of the help center's feedback window, and the number of
      // replies there the user has not read. 404 while the help center is not set up: the clients
      // then leave the entry out.
      const found = device(request, web);
      const ticket = path === "/local/help/ticket";
      limiter.check(`help:${found.id}`, ticket ? 30 : 120);
      const config = helpCenter();
      check(config.enabled && config.publicUrl, 404, "帮助中心未配置");
      if (!ticket) return sendJson(response, 200, { unread: await helpCenterUnread(config, found.userId) });
      const user = auth.user(found.userId);
      const url = helpWindowUrl(config, { userId: found.userId, name: user?.displayName || user?.username || "", role: user?.role });
      response.setHeader("cache-control", "no-store");
      return sendJson(response, 200, { url });
    }
    if (request.method === "GET" && path === "/local/apprentice-learning") {
      // Which of the caller's Bots are still learning their job: the clients' badge, card and office label.
      const found = device(request, web);
      limiter.check(`apprentice-learning:${found.id}`, 120);
      const items = Object.fromEntries(Object.entries(await apprentices.items()).filter(([id]) => canAccessAgent(found.userId, id)));
      response.setHeader("cache-control", "no-store");
      return sendJson(response, 200, { items });
    }
    if (request.method === "GET" && path === "/local/run-limit") {
      const found = device(request, web);
      limiter.check(`run-limit:${found.id}`, 120);
      return sendJson(response, 200, await runLimitApi.room());
    }
    if (request.method === "GET" && path === "/local/usage") {
      const found = device(request, web);
      return sendJson(response, 200, await usage(url, { userId: found.userId, isAdmin: found.role === "admin" }));
    }
    if (request.method === "GET" && path === "/local/usage/cost") {
      const found = device(request, web);
      return sendJson(response, 200, await usageCostFor(url, { userId: found.userId, isAdmin: found.role === "admin" }));
    }
    if (request.method === "GET" && path === "/local/usage/report") {
      const found = device(request, web);
      return sendJson(response, 200, await usageReportFor(url, { userId: found.userId, isAdmin: found.role === "admin" }));
    }
    if (["GET", "PUT"].includes(request.method) && path === "/local/profile") {
      const found = device(request, web);
      connections.track(found.id, response);
      if (request.method === "GET") return sendJson(response, 200, await profile.currentAsync(found.userId, auth.user(found.userId)?.displayName));
      const input = await jsonBody(request, 3 * 1024 * 1024);
      const before = await profile.currentAsync(found.userId, auth.user(found.userId)?.displayName);
      // Bump avatarVersion only for a real avatar change: desktop/Web PUT the whole profile every
      // time, so a version that moved anyway would invalidate every screen's avatar cache.
      const version = input.avatarDataUrl === (before.avatarDataUrl ?? null)
        ? undefined : (Number.isInteger(before.avatarVersion) && before.avatarVersion >= 0 ? before.avatarVersion : 0) + 1;
      // Desktop and Web PUT the whole profile back when they edit the name, so an unchanged avatar
      // keeps its version; only a real change makes every screen refetch.
      const avatarVersion = version === undefined ? (before.avatarVersion ?? 0) : version;
      const value = await profile.save(input, { userId: found.userId, extra: { avatarVersion } });
      return sendJson(response, 200, value);
    }
    if (request.method === "GET" && path === "/local/profile/avatar") {
      // Image URL behind GetGrokBotUserProfile's selfie.imageUrl (the same avatar profile.current() has).
      const found = device(request, web);
      connections.track(found.id, response);
      return userProfilePhoto.serveAvatar(response, { userId: found.userId });
    }
    if (request.method === "GET" && path === "/local/files/content") {
      const found = device(request, web);
      connections.track(found.id, response);
      const agentId = url.searchParams.get("agentId");
      await verifyAgent(agentId, { userId: found.userId });
      const userLib = await library.forUser(found.userId);
      const file = await userLib.content({
        agentId,
        name: url.searchParams.get("name"),
      });
      if (response.destroyed) return;
      const encodedName = encodeURIComponent(file.name.toWellFormed()).replace(
        /[!'()*]/g,
        (character) => `%${character.charCodeAt(0).toString(16).toUpperCase()}`,
      );
      response.writeHead(200, {
        "content-type": file.contentType,
        "content-length": file.bytes.length,
        "content-disposition": `attachment; filename="download"; filename*=UTF-8''${encodedName}`,
        "content-security-policy": "default-src 'none'; sandbox",
      });
      return response.end(file.bytes);
    }
    if (await routeCanvasApi(request, response, path, url, { store: canvasStore, origin,
      device: req => device(req, web), publicOrigin: async () => configuredCanvasOrigin() ?? mainOrigin,
      authorizeAgent: (agentId, dev) => canAccessAgent(dev.userId, agentId),
      authorizeShare: (dev) => userPermissionsFor(dev).sharing !== false })) return;
    if (
      path === "/local/files" &&
      ["GET", "POST", "DELETE"].includes(request.method)
    ) {
      const found = device(request, web);
      connections.track(found.id, response);
      const body =
        request.method === "GET"
          ? { agentId: url.searchParams.get("agentId") }
          : await jsonBody(request, 29 * 1024 * 1024);
      await verifyAgent(body.agentId, { userId: found.userId });
      const userLib = await library.forUser(found.userId);
      if (request.method === "GET")
        return sendJson(response, 200, await userLib.list(body.agentId));
      if (request.method === "POST")
        return sendJson(response, 200, await userLib.upload(body));
      await userLib.remove(body);
      return sendJson(response, 200, { ok: true });
    }
    if (request.method === "POST" && path === "/connect/attachment") {
      const found = device(request, web);
      connections.track(found.id, response);
      const body = await jsonBody(request);
      return sendJson(
        response,
        200,
        await attachmentDataUrl(body.url, hostDataDir, attachmentUrlRoot, {
          authorizeAgent: (agentId) => canAccessAgent(found.userId, agentId),
        }),
      );
    }
    if (
      request.method === "GET" &&
      ["/notifications/events", "/notifications"].includes(path)
    ) {
      const found = device(request, web);
      connections.track(found.id, response);
      const filter = (item) => item?.agentId === "system" || canAccessAgent(found.userId, item?.agentId);
      if (path.endsWith("/events")) {
        if (["ios", "android"].includes(found.platform) && request.headers["x-rokbot-foreground"] === "1")
          push.trackForegroundStream(found.id, response);
        return notifications.subscribe(request, response, { filter });
      }
      return sendJson(response, 200, {
        items: notifications.list(url.searchParams.get("after"), { filter }),
      });
    }
    if (path === '/local/migrate' || path.startsWith('/local/migrate/')) {
      const found = device(request, web);
      check(found.role === "admin", 403, "仅管理员可执行迁移操作");
      connections.track(found.id, response);
      if (await migrateDevice(request, response, path, migration, { url, baseUrl: canonical ?? mainOrigin })) return;
    }
    if (request.method === "GET" && path.startsWith("/avatars/")) {
      const found = device(request, web);
      connections.track(found.id, response);
      let rawId = "";
      try {
        rawId = decodeURIComponent(path.slice("/avatars/".length));
      } catch {
        throw new HttpError(400, "Bot ID 无效");
      }
      check(
        rawId.length > 0 &&
          rawId.length <= 256 &&
          rawId === rawId.trim() &&
          !rawId.includes("/") &&
          !rawId.includes("\\") &&
          !rawId.includes("\0") &&
          rawId !== "." &&
          rawId !== "..",
        400,
        "Bot ID 无效",
      );
      check(canAccessAgent(found.userId, rawId), 404, "Bot 不存在");
      return proxyHttp(request, response, {
        target: hostUrl,
        path: `/avatars/${encodeURIComponent(rawId)}${url.search}`,
        token: internalToken,
      });
    }
    if (
      (request.method === "POST" &&
        /^\/api\/[a-zA-Z][a-zA-Z0-9]*$/.test(path)) ||
      (request.method === "GET" && path === "/events")
    ) {
      const found = device(request, web);
      const userId = found.userId;
      const callerId = userId ?? PRIMARY_USER_ID;
      connections.track(found.id, response);
      check(!['/api/importLocalSharedBot', '/api/localApplicationRpc', '/api/importLocalMigrationBot', '/api/importLocalMigrationUserMemory'].includes(path), 403, 'Administrator operation');

      if (request.method === "GET" && path === "/events") {
        const vncOrigin = clientOriginFor(request, web);
        return proxyHttp(request, response, {
          target: hostUrl,
          path: `${path}${url.search}`,
          token: internalToken,
          rewrite: (value) => {
            if (value?.channel === "forever-box" && userPermissionsFor(found).virtualComputer === false) {
              return null;
            }
            const subIsPrimary = (userId ?? PRIMARY_USER_ID) === tenants.primaryUserId;
            const scoped = scopeEventFrame(value, {
              canAccess: (id) => canAccessAgent(userId, id),
              isPrimary: subIsPrimary,
              userOverrides: subIsPrimary ? null : tenants.userHostSettings(userId ?? PRIMARY_USER_ID),
            });
            if (scoped === null) return null;
            return rewriteSharingUrls(tickets.rewrite(redactFields(scoped, vault.redactor()), found.id, vncOrigin), mainOrigin);
          },
        });
      }

      const rpcMethod = path.slice("/api/".length);
      const rpcPolicy = deviceRpcPolicy(rpcMethod);
      check(rpcPolicy.access !== "device-denied", 403, '该操作会返回凭证明文，设备不能调用');
      if (found.role !== "admin") {
        check(rpcPolicy.access !== "unknown", 404, "接口不存在");
        check(rpcPolicy.access !== "admin", 403, "仅管理员可修改上级后台配置");
        check(rpcPolicy.access !== "host-only", 403, "仅管理员可执行此操作");
      }

      const readJsonRaw = async (limit) => {
        check(
          String(request.headers["content-type"] ?? "").split(";")[0].trim() === "application/json",
          415,
          "请发送 JSON 格式",
        );
        let size = 0;
        const chunks = [];
        for await (const chunk of request) {
          size += chunk.length;
          check(size <= limit, 413, "请求内容过大");
          chunks.push(chunk);
        }
        const raw = Buffer.concat(chunks);
        return { raw, input: parseJsonBody(raw, { allowEmpty: true }) };
      };

      const bodyLimit =
        rpcMethod === "uploadAttachment" || rpcMethod === "uploadAttachmentChunk"
          ? UPLOAD_ATTACHMENT_JSON_LIMIT
          : 36 * 1024 * 1024;
      const { raw, input } = await readJsonRaw(bodyLimit);

      const assertOwnedAgents = (ids) => {
        for (const aid of ids) {
          check(typeof aid === "string" && VALID_OWNER_AGENT_ID_RE.test(aid), 400, "Bot ID 无效");
          check(canAccessAgent(userId, aid), 404, "Bot 不存在");
        }
      };

      // Ownership is decided here, once, from the keys the core reads for this method; the
      // branches below answer the call and add nothing to that decision.
      assertOwnedAgents(
        rpcPolicy.access === "unknown" ? agentRefsByKeyName(rpcMethod, input) : agentRefsIn(input, rpcPolicy.agentPaths),
      );
      // Nobody deletes a system assistant or changes its fixed profile, an administrator included.
      systemAssistants.guardRpc(rpcMethod, input);
      if (VIRTUAL_COMPUTER_RPCS.has(rpcMethod)) {
        check(userPermissionsFor(found).virtualComputer !== false, 403, "管理员已关闭该账号的虚拟电脑权限");
      }
      if (BOT_CREATE_RPCS.has(rpcMethod)) {
        const perms = userPermissionsFor(found);
        check(perms.createBots !== false, 403, "管理员已关闭该账号创建 Bot 的权限");
        if (typeof perms.maxBots === "number" && found.role !== "admin") {
          check(
            ownBotCount(callerId) < perms.maxBots,
            403,
            `已达到管理员设置的 Bot 数量上限（${perms.maxBots} 个）`,
          );
        }
      }
      if (AUTOMATION_RPCS.has(rpcMethod)) {
        check(userPermissionsFor(found).automations !== false, 403, "管理员已关闭该账号的自动化任务权限");
      }
      if (VOICE_RPCS.has(rpcMethod)) {
        check(userPermissionsFor(found).voice !== false, 403, "管理员已关闭该账号的语音权限");
      }
      if (rpcMethod === "recordVoiceCall" && voice?.hasRecentCall?.(found.id, input?.record?.agentId)) {
        return sendJson(response, 200, {});
      }
      if (rpcMethod === "setHostSettings" && found.role !== "admin") {
        check(input && typeof input === "object" && !Array.isArray(input), 400, "配置格式无效");
        const keys = Object.keys(input);
        check(
          keys.length > 0 && keys.every((k) => USER_SCOPED_HOST_SETTINGS_KEYS.has(k)),
          403,
          "普通用户仅可修改个人配置，Host 级配置只读",
        );
        const saved = await tenants.saveUserHostSettings(callerId, input, USER_SCOPED_HOST_SETTINGS_KEYS);
        const hostBase = await internalHostClient(hostUrl, internalToken)("getHostSettings", {}).catch(() => ({}));
        const merged = scopeHostSettingsForUser(
          hostBase && typeof hostBase === "object" ? hostBase : {},
          (id) => canAccessAgent(userId, id),
          { isPrimary: false, userOverrides: saved },
        );
        return sendJson(response, 200, merged);
      }
      if (attachmentPathMethods.has(rpcMethod) && input?.path !== undefined) {
        const named = agentIdsInAttachmentPath(input.path);
        check(named !== null, 400, "附件地址无效");
        for (const aid of named) {
          // A name that cannot be a Bot id is some other folder under an "agents" directory.
          if (VALID_OWNER_AGENT_ID_RE.test(aid)) check(canAccessAgent(userId, aid), 404, "附件不存在");
        }
      }

      if (taskControlMethods.has(rpcMethod)) {
        const remote = await federation.control(rpcMethod, input);
        return sendJson(response, 200, remote ? { accepted: true } : await internalHostClient(hostUrl, internalToken)(rpcMethod, input));
      }

      if (connectorApiMethods.has(rpcMethod)) {
        const readOnlyConnectorMethods = new Set([
          "getMcpState", "getMcpCatalog", "getEffectiveMcpPlugins", "getMcpPluginLogo", "listMcpServerTools",
        ]);
        if (!readOnlyConnectorMethods.has(rpcMethod)) {
          check(found.role === "admin", 403, "仅管理员可修改上级后台配置");
        }
        return sendJson(response, 200, await connectors.original(rpcMethod, input, webhookOrigin(request, mainOrigin), { kind: "device", id: found.id }));
      }

      if (clientCompatMethods.has(rpcMethod)) {
        return sendJson(
          response,
          200,
          await handleClientCompatRpc(rpcMethod, input, internalHostClient(hostUrl, internalToken), {
            canAccessAgent: (id) => canAccessAgent(userId, id),
          }),
        );
      }

      if (path === "/api/deleteAgents") {
        const userLib = await library.forUser(userId);
        return deleteAgentsWithLibrary(request, response, {
          hostUrl,
          internalToken,
          library: userLib,
          automationWebhooks,
          body: input,
          authorizeAgent: (id) => canAccessAgent(userId, id),
          onDeleted: async (ids) => {
            await canvasStore.removeAgents(ids);
            await webhooks.removeAgents(ids);
            await notifications.removeAgents(ids);
            await suggestions.removeAgents(ids);
            await models.removeBotRoutes(ids);
            usageNamesCache = null;
            await tenants.removeAgents(ids);
          },
        });
      }

      if (path === '/api/getAutomationWebhookCredential') {
        return sendJson(response, 200, await resolveAutomationWebhookCredential({
          automationWebhooks,
          agentId: input?.id,
          localId: input?.automationId,
          verifyAgent: (agentId) => verifyAgent(agentId, { userId }),
          hostCall: internalHostClient(hostUrl, internalToken),
          origin: webhookOrigin(request, mainOrigin),
        }));
      }

      if (path === "/api/uploadAttachment") {
        validateAgentId(input?.agentId);
        validateAttachmentFilename(input?.filename);
        check(canAccessAgent(userId, input.agentId), 404, "Bot 不存在");
        const result = await uploadAttachmentViaChunks(
          input,
          internalHostClient(hostUrl, internalToken),
        );
        return sendJson(
          response,
          200,
          rewriteSharingUrls(tickets.rewrite(result, found.id, clientOriginFor(request, web)), mainOrigin),
        );
      }

      if (path === "/api/uploadAttachmentChunk") {
        validateAgentId(input?.agentId);
        validateAttachmentFilename(input?.filename);
        check(canAccessAgent(userId, input.agentId), 404, "Bot 不存在");
      }

      if (["createAgent", "createGroup", "duplicateAgent", "createAgentFromTemplate"].includes(rpcMethod)) {
        const created = await internalHostClient(hostUrl, internalToken)(rpcMethod, input);
        const createdId = created?.id ?? created?.agent?.id ?? created?.agentId;
        if (typeof createdId === "string" && VALID_OWNER_AGENT_ID_RE.test(createdId)) {
          // The core answers a repeated clientNonce with the Bot the first call created, which may
          // be another user's: never hand that Bot or its ownership to this caller.
          const owner = tenants.ownerOf(createdId);
          check(owner === null || owner === callerId, 409, "Bot 创建请求重复");
          if (owner === null) {
            try {
              await tenants.assignAgentOwner(createdId, callerId, found.tenantId);
            } catch (error) {
              // A Bot without a record is the primary user's. One made for anyone else must not
              // stay that way: it is taken back out of the core and the caller is told it failed.
              if (callerId !== tenants.primaryUserId) {
                await internalHostClient(hostUrl, internalToken)("deleteAgents", { ids: [createdId] }).catch(() => {});
              }
              throw error;
            }
          }
        }
        // An apprentice taken on with a position starts learning now rather than on the next scan.
        if (rpcMethod === "createAgent") apprentices.poke();
        return sendJson(response, 200, rewriteSharingUrls(tickets.rewrite(created, found.id, clientOriginFor(request, web)), mainOrigin));
      }

      const canSee = (id) => canAccessAgent(userId, id);
      // Replies that list Bots of every user of this Host, narrowed to the caller's.
      const scopeReply = (value) => {
        if (rpcMethod === "listAgents") {
          if (Array.isArray(value)) return value.filter((item) => item?.id && canSee(item.id));
          if (Array.isArray(value?.agents)) {
            return { ...value, agents: value.agents.filter((item) => item?.id && canSee(item.id)) };
          }
          return value;
        }
        if (rpcMethod === "listAllAutomations" && Array.isArray(value)) {
          return value.filter((item) => typeof item?.agentId === "string" && canSee(item.agentId));
        }
        if (rpcMethod === "getHostSettings") {
          const isPrimary = callerId === tenants.primaryUserId;
          return scopeHostSettingsForUser(value, canSee, {
            isPrimary,
            userOverrides: isPrimary ? null : tenants.userHostSettings(callerId),
          });
        }
        if (rpcMethod === "countAgents" && typeof value === "number") {
          return callerId === tenants.primaryUserId
            ? Math.max(0, value - tenants.agentCountOwnedByOthers(callerId))
            : tenants.agentIdsForUser(callerId).size;
        }
        // The Bot computer's address must be the desktop of the box that Bot runs on, not the
        // deployment-wide one upstream builds it from.
        if (rpcMethod === "getForeverBoxStatus" || rpcMethod === "ensureForeverBox") {
          return boxDesktopForReply(value, input?.id ?? input?.agentId);
        }
        return value;
      };

      const vncOrigin = clientOriginFor(request, web);
      const rpcBotId = typeof input?.id === "string" && input.id
        ? input.id
        : (typeof input?.agentId === "string" && input.agentId ? input.agentId : null);

      return proxyHttp(request, response, {
        target: hostUrl,
        path: `${path}${url.search}`,
        token: internalToken,
        body: redactVaultMessage(input, path, vault, raw),
        rewrite: (value) => rewriteSharingUrls(tickets.rewrite(
          redactFields(scopeReply(value), vault.redactor()), found.id, vncOrigin, { botId: rpcBotId }), mainOrigin),
        // Every listAgents caller renders the picker/notifications from id/name/title only and draws
        // an initial when avatarDataUrl is null (group-create.cjs); the full inline avatars are ~500KB
        // each and time out at 25+ bots. Ask the Host for the slim shape (~90KB) instead; a full image
        // is still available by id through /avatars/:id.
        ...(path === "/api/listAgents" ? { extraHeaders: { "x-sand-slim-avatars": "1" } } : {}),
      });
    }
    if (["GET", "HEAD"].includes(request.method) && path === "/rokbot-icon.png") {
      return sendPage(response, "rokbot-icon.png", request.method, "image/png");
    }
    if (consolePages.has(path)) {
      try {
        await consoleSession(request, response, origin);
      } catch (error) {
        if (
          error?.appCode === "member-console-closed" &&
          /\btext\/html\b/i.test(String(request.headers.accept ?? ""))
        ) {
          return sendMemberConsolePage(request, response, `${peerOrigin(origin, true)}/web/login`);
        }
        throw error;
      }
    }
    const asset = pages.get(path) ?? (publicAssets.has(path.slice(1)) ? path.slice(1) : null);
    if (asset && ["GET", "HEAD"].includes(request.method)) return sendPage(response, asset, request.method);
    throw new HttpError(404, "页面不存在");
  }
  /** One listener: the main one for the admin page and the apps, or the web client's (web-routes.mjs). */
  function listener(web) {
    const target = http.createServer((request, response) => {
      handle(request, response, web).catch((error) => {
        if (!error.status)
          console.error(`[selfhost] request failed: ${error.code ?? error.name}`);
        if (response.headersSent) return response.destroy();
        if (error?.appCode === "member-console-closed" && !error.webLoginUrl) {
          error.webLoginUrl = `${peerOrigin(requestOrigin(request, web), true)}/web/login`;
        }
        // A failure the phone can reach answers in its own copy (`x-rokbot-error`); other callers keep
        // the plain { error } body they already read.
        const language = String(request.headers?.['accept-language'] ?? '').trim();
        if (/^en\b/i.test(language)) {
          sendAppError(request, response, error);
          return;
        }
        sendJson(response, error.status ?? 500, {
          error: error.status ? error.message : "服务处理失败，请检查服务日志",
          ...(error?.appCode ? { code: error.appCode } : {}),
          ...(error?.webLoginUrl ? { webLoginUrl: error.webLoginUrl } : {}),
        });
      });
    });
    target.requestTimeout = 600_000;
    target.headersTimeout = 30_000;
    target.on("connection", (socket) => {
      sockets.add(socket);
      socket.once("close", () => sockets.delete(socket));
    });
    target.on("upgrade", async (request, socket, head) => {
      try {
        request.url = normalizeVncUpgradeUrl(request.url);
        check(
          request.url?.startsWith("/") && !request.url.startsWith("//"),
          400,
          "Invalid URL",
        );
        check(
          request.headers.upgrade?.toLowerCase() === "websocket",
          400,
          "Invalid upgrade",
        );
        const origin = requestOrigin(request, web);
        delete request.headers['x-rokbot-tailcat-ingress'];
        delete request.headers['x-grokbot-tailcat-ingress'];
        request.rokbotOrigin = origin;
        const url = new URL(request.url, origin);
        check(federation.role() === 'primary', 403, 'Connect to the primary Host');
        if (url.pathname === '/local/voice/realtime') return voice.upgrade(request, socket, head);
        // The Host's own noVNC bridge (web viewer) puts the retry it was handed in the socket's query;
        // the Host moves it to a header before anything else looks at the request (issue #175).
        let bridgeAsk = false;
        if (web && url.searchParams.get(VNC_RETRY_QUERY) === '1') {
          url.searchParams.delete(VNC_RETRY_QUERY);
          request.url = `${url.pathname}${url.search}`;
          request.headers[VNC_RETRY_HEADER] = VNC_RETRY_ASK;
          // A page whose ticket is still in force is served normally; only a page whose ticket the Host
          // has forgotten is answered here (the bridge then reconnects with the retry it was given).
          bridgeAsk = Boolean(webClient.browserDevice(request)) && !tickets.validate(
            url.searchParams.get('ticket') ?? cookie(request, `rokbot_vnc_${vncPath(url.pathname, true)?.slot}`), vncPath(url.pathname, true)?.slot);
          if (!bridgeAsk) delete request.headers[VNC_RETRY_HEADER];
        }
        const vncOrigin = clientOriginFor(request, web);
        const access = await vncAccess(request, url, url.pathname, vncOrigin, web);
        if (bridgeAsk) {
          // The bridge asked for a retry for its page: the same Host GET served the page, so this says
          // what that page's next socket carries, and closing this one makes noVNC reconnect with it.
          // The retry names the window the page shows, never a device.
          const slot = vncPath(url.pathname, true)?.slot;
          const retry = tickets.issueRetry(slot, windowToken(url.searchParams.get('token')));
          socket.end(`HTTP/1.1 204 No Content\r\nretry: ${retry}\r\nConnection: close\r\nContent-Length: 0\r\n\r\n`);
          return;
        }
        connections.track(access.deviceId, socket);
        // The shared websockify upgrades only its own page's Origin; the same display meets it here.
        proxyWebSocket(request, socket, head, { ...access, path: upstreamPath(access, request), origin: viewerOrigin(access, request) });
      } catch (error) {
        console.warn(vncUpgradeRejectionLog(request, error));
        socket.end(
          `HTTP/1.1 ${error.status ?? 500} Rejected\r\nConnection: close\r\n\r\n`,
        );
      }
    });
    return target;
  }
  const server = listener(false), webServer = listener(true);
  const exportSocket = options.vaultExportSocket ?? (process.env.ROKBOT_VAULT_EXPORT === '1'
    ? join(dataDir, 'vault', 'export', 'redact.sock') : null);
  let closeVaultExport;
  return {
    server,
    webServer,
    auth,
    systemAssistants,
    helpCases,
    apprentices,
    tenants,
    models,
    modelSettings,
    updates,
    speech,
    voice, voiceConfig, synthesis,
    mediaSettings, webSettings, mediaServices,
    harness,
    prompts,
    skills,
    executionNode,
    tenantBoxes,
    boxRegistry: executionNode.boxRegistry,
    boxRouter: executionNode.boxRouter,
    plugins, applications,
    webhooks,
    automationWebhooks,
    sharing,
    federation,
    network,
    desktopCapabilities,
    notifications,
    notificationSettings,
    push,
    connectors,
    tickets,
    library,
    profile,
    webClient,
    suggestions,
    suggestionsSettings,
    dataDir,
    async start(
      port = Number(process.env.ROKBOT_PORT ?? process.env.GROKBOT_PORT ?? 8000),
      bind = process.env.ROKBOT_BIND ?? process.env.GROKBOT_BIND ?? "0.0.0.0",
      webPort = port === 0 ? 0 : Number(process.env.ROKBOT_WEB_PORT ?? process.env.GROKBOT_WEB_PORT ?? 8001),
    ) {
      await new Promise((resolve, reject) => {
        server.once("error", reject);
        server.listen(port, bind, resolve);
      });
      try {
        await new Promise((resolve, reject) => {
          webServer.once("error", reject);
          webServer.listen(webPort, bind, resolve);
        });
        if (exportSocket) closeVaultExport = await startVaultExport(exportSocket, vault);
      } catch (error) {
        for (const target of [server, webServer])
          if (target.listening) await new Promise(resolve => target.close(resolve));
        throw error;
      }
      federation.start();
      tenantBoxes.startIdleSweeper();
      void network.start(`127.0.0.1:${server.address().port}`).catch(() => {});
      if (options.modelAutoSync !== false) {
        void models.getSyncSettings().then(syncSettings => {
          if (syncSettings.autoSync) return models.syncAllProviders({ onlyAuto: true });
        }).catch(error => console.warn(`[models] startup context sync failed: ${error.message}`));
      }
      return server.address();
    },
    async close() {
      await closeVaultExport?.();
      tenantBoxes.stopIdleSweeper();
      await federation.close();
      await network.close();
      desktopCapabilities.close(); browserProviders.close(); localExecProxy.close();
      learning.stop();
      jobDescriptions.stop();
      apprentices.stop();
      systemAssistants.stop();
      await helpCases.stop();
      if (modelContextSyncTimer) clearInterval(modelContextSyncTimer);
      await models.close();
      await voice.close(); await synthesis.close(); await voiceConfig.close();
      await speech.close();
      notifications.close();
      suggestions.close();
      notificationSettings.close();
      await push.close();
      await connectors.close();
      connections.close();
      for (const socket of sockets) socket.destroy();
      for (const target of [server, webServer])
        if (target.listening) await new Promise((resolve) => target.close(resolve));
      await Promise.all([
        canvasLinks.pending,
        auth.store.tail,
        tenants.store.tail,
        models.tail,
        modelSettings.store.tail,
        updates.store.tail,
        notifications.store.tail,
        notificationSettings.store.tail,
        suggestionsSettings.flush(),
        library.flush(),
        profile.flush(),
        harness.store.tail,
        autoCompactionSettings.store.tail,
        prompts.store.tail,
        skills.store.tail,
        executionNode.store.tail,
        executionNode.boxRegistry.store.tail,
        plugins.store.tail, plugins.operations,
        webhooks.store.tail,
        automationWebhooks.store.tail,
        sharing.store.tail,
        mediaSettings.store.tail, webSettings.store.tail, mediaServices.store.tail,
        webClient.store.tail, webClient.installing,
      ]);
    },
  };
}
if (
  process.argv[1] &&
  resolve(process.argv[1]) === fileURLToPath(import.meta.url)
) {
  try {
    const app = await createSelfHostServer();
    const address = await app.start();
    console.log(
      JSON.stringify({
        service: "rokbot-selfhost",
        port: address.port,
        initialized: app.auth.initialized,
        ...(app.auth.initialized
          ? {}
          : { setupKeyFile: join(app.dataDir, "setup-key") }),
      }),
    );
    for (const signal of ["SIGINT", "SIGTERM"])
      process.once(signal, async () => {
        await app.close();
        process.exit(0);
      });
  } catch (error) {
    console.error(`[selfhost] startup failed: ${error.message}`);
    process.exitCode = 1;
  }
}
