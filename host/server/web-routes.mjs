// The web client's own listener (ROKBOT_WEB_PORT, 8001 by default) and origin.
//
// The uploaded/built-in bundle runs the official interface and whatever it loads. On the admin
// page's origin that code could call /admin/api with the administrator's cookie, so the web client
// gets an origin of its own: this listener serves the sign-in page, the bundle, /web/api and the
// part of the device API the web client uses, and never mounts /admin, /federation, /internal or
// /local/updates. The main listener's device API accepts bearer tokens only and redirects old
// /web links here.
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { check, cookie, HttpError, jsonBody, sendJson } from './security.mjs';
import { WEB_ACCOUNTS_COOKIE, webManifest } from './web-client.mjs';

const WEB_DEVICE_PATHS = /^(\/(local\/(account\/password|device(\/push\/test)?|profile|status|usage(\/(report|cost))?|model(\/(?:catalog|test))?|files(\/content)?|canvases(\/[0-9a-f-]{36}(\/(visibility|link))?)?|computers|connectors(\/.*)?|notification-settings(\/events)?|mobile-rpc\/.*|audio\/transcriptions|voice\/(status|session|options|preference)|suggestions(\/(settings|complete|phrases(\/(reorder|[A-Za-z0-9_-]{1,64}))?))?|tasks(\/(overview|[A-Za-z0-9_-]{1,128}(\/(mutate|nudge))?))?|proactive(\/(settings|history|[A-Za-z0-9_-]{1,128}\/trigger))?|features|run-limit|help\/(ticket|unread)|pairing-codes(\/[0-9a-f-]{36})?|apprentice-learning|experts(\/[a-f0-9]{16}\/use)?)|vnc\/(desktop|fork)\/.*|connect\/(status|attachment)|notifications(\/events)?|api\/[a-zA-Z][a-zA-Z0-9]*|events|avatars\/[^/]+))$/;
const VNC_SCRIPT = /^\/vnc\/(desktop|fork)\/__rokbot-(vnc-bridge|vnc-preload)\.js$/;
const VNC_DISPLAY = /^\/vnc\/(desktop|fork)\/__rokbot-vnc-display$/;

/** The admin-page assets the sign-in page loads, followed through their static imports. */
export function loginAssets(publicDir) {
  const names = new Set(), pending = [];
  const add = name => { if (!names.has(name)) { names.add(name); pending.push(name); } };
  for (const [, name] of readFileSync(join(publicDir, 'web-login.html'), 'utf8').matchAll(/(?:href|src)="\/([\w.-]+\.(?:css|js|svg|png))"/g)) add(name);
  while (pending.length) {
    const name = pending.pop();
    if (name.endsWith('.js'))
      for (const [, next] of readFileSync(join(publicDir, name), 'utf8').matchAll(/\b(?:from|import)\s*'\.\/([\w.-]+\.js)'/g)) add(next);
  }
  return names;
}

function redirect(response, location) {
  response.writeHead(302, { location });
  return response.end();
}

/** Redirects old /web links on the main listener to the web client's own address. */
export function webMoved(request, response, path, url, webOrigin) {
  check(['GET', 'HEAD'].includes(request.method) && ['/web', '/web/', '/web/login'].includes(path), 404, '网页版使用单独的端口');
  return redirect(response, `${webOrigin}${path}${url.search}`);
}

export function createWebRoutes({ viewers = {},
  webClient,
  auth,
  federation,
  tickets,
  limiter,
  revokeDevice,
  cleanupPairedResult,
  sendPage,
  publicDir,
  htmlPreview = null,
}) {
  const assets = loginAssets(publicDir);

  async function respond(request, response, path, url, origin, mainOrigin) {
    const method = request.method, read = method === 'GET' || method === 'HEAD';
    if (read && path === '/rokbot-icon.png') return sendPage(response, 'rokbot-icon.png', method, 'image/png');
    if (read && path === '/web/login') return sendPage(response, 'web-login.html', method);
    if (read && assets.has(path.slice(1)))
      return sendPage(response, path.slice(1), method, path.endsWith('.png') ? 'image/png' : undefined);
    if (read && path === '/web/locales-en.js') return sendPage(response, 'locales-en.js', method);
    if (read && path === '/') return redirect(response, '/web/');
    if (read && (path === '/admin' || path === '/admin/'))
      return redirect(response, `${mainOrigin}/admin`);
    // The frame of an .html attachment preview (html-preview.mjs).
    if (htmlPreview && await htmlPreview(request, response, path)) return;

    const fromPage = () => check(request.headers['x-rokbot-web'] === '1' &&
      (!request.headers.origin || request.headers.origin === origin), 403, '请从网页版登录页操作');

    if (method === 'GET' && path === '/web/api/session') {
      const signedIn = webClient.browserDevice(request), status = webClient.status();
      const user = signedIn?.device?.userId ? auth.user(signedIn.device.userId) : null;
      return sendJson(response, 200, {
        available: status.available,
        rendererVersion: status.rendererVersion,
        paired: Boolean(signedIn),
        deviceName: signedIn?.device.name ?? null,
        userId: signedIn?.device.userId ?? null,
        username: user?.username ?? null,
        role: signedIn?.device.role ?? null,
        secure: origin.startsWith('https:'),
      });
    }
    if (method === 'GET' && path === '/web/api/accounts') {
      const signedIn = webClient.browserDevice(request);
      const accounts = [];
      if (webClient.available) {
        const seenIds = new Set();
        for (const token of webClient.accountTokens(request)) {
          const device = auth.authenticate(token);
          if (device?.platform !== 'web' || seenIds.has(device.id)) continue;
          seenIds.add(device.id);
          const user = device.userId ? auth.user(device.userId) : null;
          accounts.push({
            id: device.id,
            deviceId: device.id,
            server: origin,
            active: signedIn ? device.id === signedIn.device.id : false,
            user: {
              id: user?.id ?? device.userId ?? 'default',
              username: user?.username ?? null,
              displayName: user?.displayName ?? user?.username ?? null,
              role: user?.role ?? device.role ?? 'admin',
            },
          });
        }
      }
      return sendJson(response, 200, { ok: true, accounts, activeDeviceId: signedIn?.device.id ?? null });
    }
    if (method === 'POST' && path === '/web/api/pair') {
      check(federation.role() === 'primary', 403, 'Connect to the primary Host');
      fromPage();
      check(webClient.available, 404, '网页版未启用');
      limiter.check(`pair:${request.socket.remoteAddress}`, 6);
      limiter.check('pair:global', 60);
      const { pairingKey, password, username, deviceName, clientDeviceId, keepPrevious } = await jsonBody(request);
      const keep = keepPrevious === true;
      // Omit clientDeviceId when adding another account so auth.addDevice does not revoke the previous user's device slot.
      const pairInput = { deviceName, ...(keep ? {} : { clientDeviceId }) };
      if (pairingKey !== undefined && pairingKey !== null) pairInput.pairingKey = pairingKey;
      if (password !== undefined && password !== null) pairInput.password = password;
      if (username !== undefined && username !== null) pairInput.username = username;
      const previous = webClient.browserDevice(request);
      const existingVault = webClient.accountTokens(request);
      const result = await auth.pair(pairInput, { web: true });
      // Signing in again without keepPrevious replaces this browser's earlier device instead of leaving it behind.
      if (!keep && previous && previous.device.id !== result.deviceId) await revokeDevice(previous.device.id);
      if (cleanupPairedResult) await cleanupPairedResult(result);
      const nextVault = existingVault.filter(token => {
        if (!keep && previous && token === previous.token) return false;
        const dev = auth.authenticate(token);
        return dev?.platform === 'web';
      });
      if (!nextVault.includes(result.token)) nextVault.push(result.token);
      if (keep || cookie(request, WEB_ACCOUNTS_COOKIE)) {
        response.setHeader('set-cookie', webClient.sessionCookies(result.token, nextVault, origin));
      } else {
        response.setHeader('set-cookie', webClient.sessionCookie(result.token, origin));
      }
      return sendJson(response, 201, { ok: true, deviceId: result.deviceId, userId: result.userId });
    }
    if (method === 'POST' && path === '/web/api/accounts/switch') {
      fromPage();
      check(webClient.available, 404, '网页版未启用');
      const { accountId } = await jsonBody(request);
      const targetId = typeof accountId === 'string' ? accountId.trim() : '';
      check(targetId, 400, '请选择要切换的账号');
      let matchedToken = '';
      const validVault = [];
      for (const token of webClient.accountTokens(request)) {
        const device = auth.authenticate(token);
        if (device?.platform !== 'web') continue;
        validVault.push(token);
        if (!matchedToken && device.id === targetId) matchedToken = token;
      }
      check(matchedToken, 404, '未找到已保存的账号连接');
      response.setHeader('set-cookie', webClient.sessionCookies(matchedToken, validVault, origin));
      return sendJson(response, 200, { ok: true, accountId: targetId });
    }
    if (method === 'POST' && path === '/web/api/accounts/remove') {
      fromPage();
      check(webClient.available, 404, '网页版未启用');
      const { accountId } = await jsonBody(request);
      const targetId = typeof accountId === 'string' ? accountId.trim() : '';
      check(targetId, 400, '账号 ID 无效');
      const active = webClient.browserDevice(request);
      const validEntries = [];
      for (const token of webClient.accountTokens(request)) {
        const device = auth.authenticate(token);
        if (device?.platform === 'web') validEntries.push({ token, device });
      }
      const target = validEntries.find(entry => entry.device.id === targetId);
      check(target, 404, '未找到已保存的账号连接');
      await revokeDevice(targetId);
      const remaining = validEntries.filter(entry => entry.device.id !== targetId);
      const remainingTokens = remaining.map(entry => entry.token);
      const wasActive = active?.device.id === targetId;
      const nextActiveEntry = wasActive
        ? (remaining[0] ?? null)
        : (remaining.find(entry => entry.token === active?.token) ?? null);
      response.setHeader('set-cookie', webClient.sessionCookies(nextActiveEntry?.token ?? '', remainingTokens, origin));
      return sendJson(response, 200, {
        ok: true,
        removed: true,
        wasActive,
        activeDeviceId: nextActiveEntry?.device.id ?? null,
      });
    }
    if (method === 'POST' && path === '/web/api/ticket') {
      // "Open in this browser" on the admin page: its one-time ticket instead of a pairing code.
      check(federation.role() === 'primary', 403, 'Connect to the primary Host');
      fromPage();
      check(webClient.available, 404, '网页版未启用');
      limiter.check(`web-ticket:${request.socket.remoteAddress}`, 10);
      const { deviceName, clientDeviceId, userId = 'default' } = webClient.redeemTicket((await jsonBody(request)).ticket);
      const existing = webClient.browserDevice(request);
      // A browser already signed in as the same user keeps its device; switching user replaces it.
      if (existing && (existing.device.userId ?? 'default') === (userId ?? 'default')) {
        return sendJson(response, 200, { ok: true, userId: existing.device.userId });
      }
      const existingVault = webClient.accountTokens(request);
      if (existing) await revokeDevice(existing.device.id);
      const result = await auth.addWebDevice(deviceName, { clientDeviceId, userId });
      if (cleanupPairedResult) await cleanupPairedResult(result);
      const nextVault = existingVault.filter(token => {
        if (existing && token === existing.token) return false;
        const dev = auth.authenticate(token);
        return dev?.platform === 'web';
      });
      if (!nextVault.includes(result.token)) nextVault.push(result.token);
      if (cookie(request, WEB_ACCOUNTS_COOKIE)) {
        response.setHeader('set-cookie', webClient.sessionCookies(result.token, nextVault, origin));
      } else {
        response.setHeader('set-cookie', webClient.sessionCookie(result.token, origin));
      }
      return sendJson(response, 201, { ok: true, deviceId: result.deviceId, userId: result.userId });
    }
    if (method === 'POST' && path === '/web/api/password') {
      fromPage();
      const signedIn = webClient.browserDevice(request);
      check(signedIn, 401, '请先登录网页版');
      limiter.check(`change-password:${signedIn.device.userId}`, 10);
      const { currentPassword, newPassword } = await jsonBody(request, 4096);
      await auth.changePassword(signedIn.device.userId, currentPassword, newPassword);
      return sendJson(response, 200, { ok: true });
    }
    if (method === 'POST' && path === '/web/api/logout') {
      fromPage();
      const signedIn = webClient.browserDevice(request);
      const remaining = webClient.accountTokens(request).filter(token => {
        if (signedIn && token === signedIn.token) return false;
        const device = auth.authenticate(token);
        return device?.platform === 'web' && device.id !== signedIn?.device.id;
      });
      if (signedIn) await revokeDevice(signedIn.device.id);
      response.setHeader('set-cookie', webClient.sessionCookies('', remaining, origin));
      return sendJson(response, 200, { ok: true });
    }
    if (method === 'GET' && path === '/web/manifest.webmanifest') {
      check(webClient.available, 404, '网页版未启用');
      response.writeHead(200, { 'content-type': 'application/manifest+json; charset=utf-8' });
      return response.end(JSON.stringify(webManifest(webClient)));
    }
    if (read && (path === '/web' || path === '/web/')) {
      response.writeHead(302, {
        location: `${webClient.browserDevice(request) ? '/web/renderer/index.html' : '/web/login'}${url.search}`,
      });
      return response.end();
    }
    const file = /^\/web\/((?:renderer|client)\/.+)$/.exec(path);
    if (file && read) {
      let name = null;
      try { name = decodeURIComponent(file[1]); } catch {}
      check(name && webClient.has(name), 404, '文件不存在');
      const signedIn = webClient.browserDevice(request);
      if (!signedIn && name === 'renderer/index.html') {
        response.writeHead(302, { location: `/web/login${url.search}` });
        return response.end();
      }
      check(signedIn, 401, '请先登录网页版');
      void auth.touch(signedIn.device.id).catch(() => {});
      return webClient.serve(request, response, name);
    }
    if (read && path === '/local-client/icon.png') {
      // The desktop settings pages load the program icon from here.
      check(webClient.browserDevice(request) && webClient.has('client/icon.png'), 404, '页面不存在');
      return webClient.serve(request, response, 'client/icon.png');
    }
    const displayed = VNC_DISPLAY.exec(path);
    if (displayed && read) {
      // What the viewer is looking at (issue #61): the session display resolved from the box, or an
      // explicit fallback to the image's own desktop with the reason.
      const value = tickets.validate(cookie(request, `rokbot_vnc_${displayed[1]}`), displayed[1]);
      check(value, 401, '桌面访问票据已失效，请重新打开电脑预览');
      return sendJson(response, 200, viewers[displayed[1]]?.() ?? { slot: displayed[1], source: 'unknown', fallback: true });
    }
    const script = VNC_SCRIPT.exec(path);
    if (script && read) {
      const value = tickets.validate(cookie(request, `rokbot_vnc_${script[1]}`), script[1]);
      check(value && webClient.available && auth.device(value.deviceId)?.platform === 'web', 401, '桌面访问票据已失效，请重新打开电脑预览');
      const body = await webClient.vncScript(script[2], origin);
      response.writeHead(200, {
        'content-type': 'text/javascript; charset=utf-8',
        'cross-origin-resource-policy': 'same-origin',
      });
      return response.end(method === 'HEAD' ? undefined : body);
    }
    throw new HttpError(404, '页面不存在');
  }

  /** Answers a request to the web listener; false for the device API, which index.mjs shares with the apps. */
  return async function webRoute(request, response, path, url, origin, mainOrigin) {
    if (WEB_DEVICE_PATHS.test(path) && !VNC_SCRIPT.test(path) && !VNC_DISPLAY.test(path)) return false;
    await respond(request, response, path, url, origin, mainOrigin);
    return true;
  };
}
