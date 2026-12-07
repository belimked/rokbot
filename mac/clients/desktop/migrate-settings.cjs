// Loaded by the desktop preload (macOS, Windows, Linux). Adds a "Migrate from Grok Bot" entry
// to the General settings panel; the button opens the migration window in the main process.
// Styling reuses the input-suggestions settings classes so both sections look alike.
(() => {
  if (typeof document === 'undefined' || typeof window === 'undefined' || window !== window.top) return;
  let ipcRenderer;
  try { ({ ipcRenderer } = require('electron')); } catch { return; }
  if (!ipcRenderer || typeof ipcRenderer.send !== 'function') return;
  const isZh = () => {
    let lang = '';
    try { lang = document.documentElement?.lang || ipcRenderer.sendSync('rokbot-local:locale') || navigator.language || ''; } catch {}
    return String(lang).toLowerCase().startsWith('zh');
  };
  const tr = (zh, en) => (isZh() ? zh : en);

  function isGeneralPane(panel) {
    if (!panel) return false;
    if (panel.classList?.contains('rokbot-sug-page-open')
      || panel.classList?.contains('rokbot-about-page-open')
      || panel.classList?.contains('rokbot-proactive-page-open')) {
      return false;
    }
    const activeNav = panel.closest('.sand-settings-layout')?.querySelector(
      '.sand-settings-nav__item[aria-selected="true"], .sand-settings-nav__item[aria-current="page"], .sand-settings-nav__item[data-active="true"]');
    const label = (activeNav?.textContent || '').trim().toLowerCase();
    if (label && !label.includes('general') && !label.includes('通用') && !label.includes('常规')) return false;
    if (panel.querySelector('#sand-setting-theme, #sand-setting-language, [data-rokbot-suggestions-settings], [data-rokbot-migrate-settings]')) return true;
    const title = (panel.querySelector('.sand-settings-pane-header h2, h2')?.textContent || '').trim().toLowerCase();
    return title === 'general' || title === '通用' || title === '常规' || title === '';
  }

  function findOfficialPane(panel) {
    if (!panel) return null;
    for (const child of panel.children || []) {
      if (child.classList?.contains('rokbot-sug-page')
        || child.classList?.contains('rokbot-about-page')
        || child.classList?.contains('rokbot-proactive-page')) continue;
      if (child.classList?.contains('sand-settings-panel__body')) {
        return child.querySelector?.('.sand-settings-pane') || child;
      }
    }
    return null;
  }

  function extractLook(officialPane) {
    if (!officialPane) return {};
    const sections = [...(officialPane.querySelectorAll?.('section') || [])];
    const officialSection = sections.find(
      sec => !sec.hasAttribute?.('data-rokbot-migrate-settings') && !sec.closest?.('[data-rokbot-migrate-settings]'),
    ) || null;
    return {
      section: officialSection?.getAttribute?.('class') ?? '',
      title: officialSection?.children?.length >= 2 ? officialSection.children[0] : null,
      card: officialSection?.children?.length >= 2 ? officialSection.children[1].getAttribute?.('class') : '',
    };
  }

  function build(panel) {
    const officialPane = findOfficialPane(panel);
    const look = extractLook(officialPane);
    const section = document.createElement('section');
    section.id = 'sand-setting-migrate';
    section.className = `${look.section || ''} rokbot-sug-settings__section rokbot-migrate-settings`.trim();
    section.setAttribute('data-setting-anchor', 'migrate');
    section.setAttribute('data-rokbot-migrate-settings', '1');
    section.setAttribute('data-rokbot-migrate-locale', isZh() ? 'zh' : 'en');
    const headingText = tr('迁移', 'Migration');
    let heading;
    if (look.title && typeof look.title.cloneNode === 'function') {
      heading = look.title.cloneNode(true);
      heading.querySelectorAll?.('button, input, a, svg').forEach(el => el.remove?.());
      const leaves = [...(heading.querySelectorAll?.('*') || [])].filter(
        el => (el.children?.length || 0) === 0 && String(el.textContent || '').trim(),
      );
      if (leaves.length) {
        leaves[0].textContent = headingText;
        leaves.slice(1).forEach(el => el.remove?.());
      } else {
        heading.textContent = headingText;
      }
      heading.classList?.add('rokbot-sug-settings__title-row');
    } else {
      heading = document.createElement('h3');
      heading.className = 'rokbot-sug-settings__heading';
      heading.textContent = headingText;
    }
    const card = document.createElement('div');
    card.className = 'rokbot-sug-settings__card';
    if (look.card) {
      card.classList.add('rokbot-sug-settings__card--official', ...String(look.card).split(/\s+/).filter(Boolean));
    }
    const row = document.createElement('div');
    row.className = 'rokbot-sug-settings__row';
    row.style.borderBottom = '0';
    const copy = document.createElement('div');
    copy.className = 'rokbot-sug-settings__copy';
    const title = document.createElement('div');
    title.className = 'rokbot-sug-settings__label';
    title.textContent = tr('从 Grok Bot 迁移', 'Migrate from Grok Bot');
    const desc = document.createElement('div');
    desc.className = 'rokbot-sug-settings__desc';
    desc.textContent = tr('一键读取本机 Grok Bot 数据，或复制迁移 prompt 让 Grok Bot 导出记忆、技能和例程。',
      'Read the local Grok Bot data, or copy a migration prompt so Grok Bot exports memories, skills and routines.');
    copy.append(title, desc);
    const open = document.createElement('button');
    open.type = 'button';
    open.className = 'rokbot-sug-settings__add-btn';
    open.textContent = tr('打开迁移向导', 'Open');
    open.addEventListener('click', () => ipcRenderer.send('rokbot-local:migrate-open'));
    row.append(copy, open);
    card.append(row);
    section.append(heading, card);
    return section;
  }

  function ensureMounted() {
    const panel = document.querySelector('.sand-settings-panel');
    const existing = document.querySelector('[data-rokbot-migrate-settings]');
    if (!panel || !isGeneralPane(panel)) { existing?.remove(); return; }
    const pane = findOfficialPane(panel);
    if (!pane) { existing?.remove(); return; }
    const currentLocale = isZh() ? 'zh' : 'en';
    if (existing && pane.contains(existing) && existing.getAttribute('data-rokbot-migrate-locale') === currentLocale) return;
    existing?.remove();
    pane.appendChild(build(panel));
  }
  function start() {
    new MutationObserver(mutations => {
      if (mutations.every(m => m.target instanceof Element && (
        m.target.closest('[data-rokbot-migrate-settings]')
        || m.target.closest('.rokbot-settings-nav-host')
        || m.target.closest('[data-rokbot-about-settings]')
        || m.target.closest('[data-rokbot-about-page]')
        || m.target.closest('[data-rokbot-about-nav]')
        || m.target.closest('[data-rokbot-proactive-page]')
        || m.target.closest('[data-rokbot-proactive-nav]')
        || m.target.closest('[data-rokbot-settings-pane]')
        || m.target.closest('[data-rokbot-suggestions-page]')
        || m.target.closest('[data-rokbot-suggestions-nav]')
      ))) return;
      ensureMounted();
    }).observe(document.documentElement, {
      childList: true,
      subtree: true,
      attributes: true,
      attributeFilter: ['aria-selected', 'aria-current', 'data-active', 'class'],
    });
    ipcRenderer.on?.('rokbot-local:locale', () => ensureMounted());
    ensureMounted();
  }
  if (document.readyState === 'loading') window.addEventListener('DOMContentLoaded', start, { once: true });
  else start();
})();
