// Loaded by Electron preload and served as a plain script by the Android bridge.
(() => {
  if (window !== window.top) return;
  const layers = 'dialog[open], [role="dialog"]:not([aria-modal="false"]), [role="alertdialog"]';
  window.addEventListener('keydown', event => {
    const field = event.target;
    if (event.key !== 'Escape' || event.isComposing || event.repeat || !field?.matches?.('input[role="combobox"][aria-autocomplete]') || field.value !== '') return;
    const layer = field.closest(layers), close = layer?.querySelector('button.sand-plugins-dialog__close');
    if (!close || close.closest(layers) !== layer || close.disabled || !close.getClientRects().length) return;
    event.preventDefault(); event.stopImmediatePropagation(); close.click();
  }, true);
  function guard(event) {
    if (event.key !== 'Enter' || !(event.ctrlKey || event.metaKey) || event.altKey || event.shiftKey || event.isComposing) return;
    const visible = el => el.isConnected && !el.closest('[inert],[aria-hidden="true"]') && el.getClientRects().length > 0;
    const layer = event.composedPath().find(el => el.nodeType === 1 && el.matches(layers) && visible(el));
    if (layer) {
      // Let handlers on the control and dialog run; do not bubble to the background chat.
      const contain = e => { if (e === event) e.stopPropagation(); };
      layer.addEventListener(event.type, contain);
      setTimeout(() => layer.removeEventListener(event.type, contain), 0);
    } else if ([...document.querySelectorAll(layers)].some(visible)) {
      event.preventDefault(); event.stopImmediatePropagation();
    }
  }
  window.addEventListener('keydown', guard, true);
  window.addEventListener('keyup', guard, true);
  // An .html attachment preview keeps the keyboard inside its sandboxed frame. The page's key
  // script (clients/shared/html-preview-page.mjs) reports an Escape the page did not handle
  // itself; it closes the viewer as an Escape outside the frame would. Only a preview frame of
  // this document is listened to: sand-html-preview:// in the apps, the Host route on the web.
  const previewFrame = source => {
    for (const frame of document.querySelectorAll('iframe')) {
      if (frame.contentWindow !== source) continue;
      let url;
      try { url = new URL(frame.src, location.href); } catch { return null; }
      const preview = url.protocol === 'sand-html-preview:' ||
        (url.origin === location.origin && url.pathname.startsWith('/web/html-preview/'));
      return preview ? frame : null;
    }
    return null;
  };
  window.addEventListener('message', event => {
    const data = event.data;
    if (!data || typeof data !== 'object' || data.type !== 'rokbot-html-preview-escape' || !event.source) return;
    const frame = previewFrame(event.source);
    if (!frame) return;
    frame.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', code: 'Escape', keyCode: 27, which: 27,
      bubbles: true, cancelable: true, composed: true }));
  });
})();
