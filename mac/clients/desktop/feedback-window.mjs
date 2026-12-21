// "Feedback" (我要反馈/吐槽): the help center's own page in a small window of its own. The page is
// a web page of another site, so it gets nothing of this app: no preload, no Node, no shared
// cookies (a session of its own) and no permissions; links to other sites open in the browser.

export const FEEDBACK_PARTITION = 'rokbot-feedback';
export const FEEDBACK_SIZE = Object.freeze({ width: 420, height: 680, minWidth: 360, minHeight: 480 });

export function createFeedbackWindow({ BrowserWindow, session, openExternal = () => {}, title = () => '我要反馈/吐槽', icon = () => null, background = () => '#ffffff' }) {
  let win = null, origin = '';
  let guarded = false;

  function guardSession() {
    if (guarded) return;
    guarded = true;
    const own = session?.fromPartition?.(FEEDBACK_PARTITION);
    own?.setPermissionRequestHandler?.((contents, permission, decide) => decide(false));
    own?.setPermissionCheckHandler?.(() => false);
  }
  const sameSite = value => { try { return new URL(value).origin === origin; } catch { return false; } };
  const external = value => { try { const url = new URL(value); if (url.protocol === 'https:' || url.protocol === 'http:') openExternal(url.href); } catch {} };

  async function open(address) {
    const url = new URL(address);
    origin = url.origin;
    if (win && !win.isDestroyed()) {
      await win.loadURL(url.href);
      if (win.isMinimized?.()) win.restore();
      win.show(); win.focus();
      return win;
    }
    guardSession();
    const windowIcon = icon();
    win = new BrowserWindow({ ...FEEDBACK_SIZE, title: title(), backgroundColor: background(), show: true,
      ...(windowIcon ? { icon: windowIcon } : {}),
      webPreferences: { partition: FEEDBACK_PARTITION, nodeIntegration: false, contextIsolation: true, sandbox: true,
        webviewTag: false, spellcheck: false, safeDialogs: true } });
    win.setMenuBarVisibility?.(false);
    // Keep the window's own title rather than the page's.
    win.on('page-title-updated', event => event.preventDefault());
    win.webContents.setWindowOpenHandler(({ url: next }) => {
      external(next);
      return { action: 'deny' };
    });
    win.webContents.on('will-navigate', (event, next) => {
      if (sameSite(next)) return;
      event.preventDefault();
      external(next);
    });
    win.webContents.on('will-attach-webview', event => event.preventDefault());
    win.on('closed', () => { win = null; });
    await win.loadURL(url.href);
    return win;
  }

  return { open, get window() { return win; } };
}
