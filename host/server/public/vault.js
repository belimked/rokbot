import { t, html, locale } from './i18n.js';
import { $, node, dialog, confirmAction } from './ui.js';

const API = '/admin/api/vault';
const formatDate = value => new Date(value).toLocaleString(locale);
const botList = value => value.trim() === '*' ? '*' : value.split(/[\s,，]+/).filter(Boolean);

export function createVaultPage({ api, act, toast }) {
  const panel = $('[data-panel=vault]');
  panel.innerHTML = html(`<header class="page-header"><h1>凭证保险箱</h1><div class="page-actions">
      <button type="button" class="btn" id="vault-refresh">刷新</button><button type="button" class="btn btn-primary" id="vault-add" disabled>新增凭证</button>
    </div></header>
    <section class="section"><div class="section-head"><h2 class="section-title">凭证保险箱</h2>
    <p class="section-hint">值仅可写入或替换，保存后不能读取。请勿在名称和用途里填写凭证。</p>
    <p class="section-hint">卡片凭证可能通过过渡开关同步到共享执行环境；此时 Bot 列表并不能隔离执行环境里的值。</p></div>
    <p id="vault-error" class="error" role="alert" hidden></p><div id="vault-entries" class="card"></div></section>
    <section class="section"><div class="section-head"><h2 class="section-title">近期审计记录</h2></div><div id="vault-audit" class="card"></div></section>
    <dialog id="vault-edit" class="dialog" aria-labelledby="vault-edit-title"><form id="vault-form">
      <div class="dialog-head"><h2 id="vault-edit-title"></h2></div><div class="dialog-body">
      <label class="field">名称<input id="vault-name" maxlength="64" required autocomplete="off" spellcheck="false"></label>
      <label class="field" id="vault-type-field">类型<input id="vault-type" maxlength="32" autocomplete="off" placeholder="generic"></label>
      <label class="field" id="vault-purpose-field">用途说明<input id="vault-purpose" maxlength="240" autocomplete="off"></label>
      <label class="field">允许使用的 Bot<input id="vault-bots" autocomplete="off" spellcheck="false" aria-describedby="vault-bots-hint"></label>
      <p class="hint" id="vault-bots-hint">输入以逗号分隔的 Bot ID，* 表示全部，留空表示不授权。</p>
      <label class="field">新凭证值<input id="vault-value" type="password" autocomplete="new-password" maxlength="4096"></label>
      <p class="hint" id="vault-update-hint" hidden>留空仅修改 Bot 授权。</p></div>
      <div class="dialog-foot"><button type="button" class="btn" data-close>取消</button><button id="vault-save" type="submit" class="btn btn-primary">保存</button></div></form></dialog>`);
  const form = $('#vault-form', panel), editor = dialog($('#vault-edit', panel)), add = $('#vault-add', panel);
  const entries = $('#vault-entries', panel), audit = $('#vault-audit', panel), error = $('#vault-error', panel);
  const secret = $('#vault-value', panel), name = $('#vault-name', panel), bots = $('#vault-bots', panel);
  const type = $('#vault-type', panel), purpose = $('#vault-purpose', panel);
  let editing;

  function open(entry) {
    form.reset(); editing = entry?.id;
    $('#vault-edit-title', panel).textContent = t(editing ? '更换凭证或修改授权' : '新增凭证');
    name.value = entry?.name ?? ''; name.readOnly = Boolean(editing);
    bots.value = entry?.allowedBots === '*' ? '*' : (entry?.allowedBots ?? []).join(', ');
    $('#vault-type-field', panel).hidden = $('#vault-purpose-field', panel).hidden = Boolean(editing);
    secret.required = !editing;
    $('#vault-update-hint', panel).hidden = !editing;
    editor.showModal();
  }
  editor.addEventListener('close', () => { secret.value = ''; editing = undefined; });
  add.onclick = () => open();
  $('#vault-refresh', panel).onclick = () => load();
  form.onsubmit = event => {
    event.preventDefault();
    const id = editing;
    const body = { allowedBots: botList(bots.value), ...(secret.value ? { value: secret.value } : {}),
      ...(!id ? { name: name.value.trim(), type: type.value.trim() || 'generic', purpose: purpose.value.trim() } : {}) };
    secret.value = '';
    return act($('#vault-save', panel), async () => {
      try { await api(id ? `${API}/${id}` : API, { method: id ? 'PATCH' : 'POST', body }); }
      finally { delete body.value; }
      editor.close(); toast(t('已保存')); await load();
    });
  };

  function rowFor(entry) {
    const row = node('div', 'row');
    const copy = node('div', 'row-copy');
    copy.append(node('span', 'row-title', entry.name), node('span', 'row-hint',
      [entry.type, entry.purpose, entry.fingerprint, formatDate(entry.updatedAt)].filter(Boolean).join(' · ')),
    node('span', 'row-hint', t('允许使用的 Bot：{0}', entry.allowedBots === '*' ? '*' : entry.allowedBots.join(', ') || '—')));
    const edit = node('button', 'btn', t('更换或授权')); edit.type = 'button'; edit.onclick = () => open(entry);
    const remove = node('button', 'btn', t('删除')); remove.type = 'button';
    remove.onclick = () => act(remove, async () => {
      if (!await confirmAction({ title: t('删除凭证 {0}？', entry.name), action: t('删除'), danger: true })) return;
      await api(`${API}/${entry.id}`, { method: 'DELETE' }); await load();
    });
    const actions = node('div', 'actions'); actions.append(edit, remove); row.append(copy, actions); return row;
  }

  async function load() {
    error.hidden = true; add.disabled = true;
    try {
      const data = await api(API);
      entries.replaceChildren(...(data.entries.length ? data.entries.map(rowFor) : [node('p', 'row hint', t('还没有凭证'))]));
      audit.replaceChildren(...(data.audit.length ? data.audit.slice(0, 30).map(row => node('p', 'row hint',
        [formatDate(row.time), row.operation, row.name, row.botId].filter(Boolean).join(' · '))) : [node('p', 'row hint', t('还没有审计记录'))]));
      add.disabled = false;
    } catch (failure) { entries.replaceChildren(); audit.replaceChildren(); error.textContent = failure.message; error.hidden = false; }
  }
  return { load, status: (_state, active) => { if (!active && editor.open) editor.close(); },
    reset: () => { form.reset(); entries.replaceChildren(); audit.replaceChildren(); } };
}
