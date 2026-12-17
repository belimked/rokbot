// Loaded by the desktop preload (macOS, Windows, Linux). Installs the "apprentice" interface
// (apprentice-ux.cjs) on the official renderer; what it needs of the Host goes through the main
// process on one channel (rokbot-local:ux, ux-bridge.mjs).
(() => {
  if (typeof document === 'undefined' || typeof window === 'undefined' || window !== window.top) return;
  let ipcRenderer;
  try { ({ ipcRenderer } = require('electron')); } catch { return; }
  if (!ipcRenderer || typeof ipcRenderer.invoke !== 'function') return;
  const ux = require('./apprentice-ux.cjs');

  let locale = '';
  try { locale = ipcRenderer.sendSync('rokbot-local:locale') || ''; } catch {}
  let viewingAgentId = '';
  try { viewingAgentId = ipcRenderer.sendSync('rokbot-local:viewing-agent-get') || ''; } catch {}
  ipcRenderer.on?.('rokbot-local:viewing-agent', (_event, id) => { if (typeof id === 'string') viewingAgentId = id; });

  const start = () => ux.installApprenticeUx({
    document,
    window,
    locale,
    call: (action, payload) => ipcRenderer.invoke('rokbot-local:ux', { ...payload, action }),
    getViewingAgentId: () => viewingAgentId,
    onProgress: callback => {
      const listener = () => callback();
      ipcRenderer.on('rokbot-local:task-progress', listener);
      return () => ipcRenderer.removeListener('rokbot-local:task-progress', listener);
    },
    openSettings: () => ipcRenderer.send?.('rokbot-local:open-settings'),
  });

  if (document.readyState === 'loading') window.addEventListener('DOMContentLoaded', start, { once: true });
  else start();
})();
