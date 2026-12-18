// Computers & devices > Features: what this Host offers to the desktop clients, to
// whom, and with which words (host/server/client-features.mjs); which entries the clients show; and
// which Bots users may take a copy of (host/server/experts.mjs).
import { t, html, locale } from './i18n.js';
import { $, node, badge, button, dropdown, empty, errorText, toggle } from './ui.js';

const API = '/admin/api/client-features', EXPERTS = '/admin/api/experts';
// The switches of the interface: [key, title, what a user sees when it is on].
const ENTRIES = [
  ['experts', '请一个专家', '「＋」里多一项，用户可以请下面选中的专家'],
  ['apps', '连接应用', '左下角的入口和它打开的面板'],
  ['manageApps', '管理已安装的应用', '用户可以查看、增删自己用的应用和技能'],
  ['groups', '群组', '名单上方的建群按钮'],
  ['cost', '本月已花', '左下角头像上方一行「本月已花 ¥…」，点开是费用明细；Host 数据目录里有 usage-prices.json 才显示'],
  ['fullSettings', '完整设置页', '所有用户都看到完整的设置页；关着时只有管理员看到，其他人只看到几项常用设置'],
  ['fullProfile', '完整名片页', '所有用户点对话顶部的名字都看到完整的详情页（模型、用量、快捷操作等）；关着时只有管理员看到，其他人只看到名字和「我会做的事」'],
];
const words = value => value?.[String(locale).startsWith('zh') ? 'zh' : 'en'] ?? '';

export function createClientFeaturesPage({ api, toast, act }) {
  const panel = $('[data-panel=client-features]');
  panel.innerHTML = html(`
    <header class="page-header"><h1>功能推送</h1></header>
    <p id="client-features-error" class="error" role="alert" hidden></p>
    <section class="section">
      <div class="section-head"><h2 class="section-title">推送给客户端的功能</h2>
        <p class="section-hint">macOS 和 Windows 客户端（1.7.7 起）会询问用户是否开启，选择跟随账号，以后可在客户端的「设置」里更改。已经在用这个功能的人保持开启，不再询问。</p></div>
      <div id="client-features-list"></div>
    </section>
    <section class="section">
      <div class="section-head"><h2 class="section-title">界面入口</h2>
        <p class="section-hint">决定所有用户的客户端显示哪些入口。这里只管显示，不是权限；连不上本机时客户端按默认值显示。</p></div>
      <form id="client-interface-form" class="card form-card"></form>
    </section>
    <section class="section">
      <div class="section-head"><h2 class="section-title">可以请的专家</h2>
        <p class="section-hint">选中的会出现在用户的「请一个专家」里。用户请走的是一份副本：带上它的岗位职责、记忆、自己写的技能和例程（例程先停用），不带对话记录、凭据和文件。记忆里如果有不该给别人看的内容，请先清理再选。</p></div>
      <p id="client-experts-error" class="error" role="alert" hidden></p>
      <form id="client-experts-form" class="card form-card"></form>
    </section>`);
  const list = $('#client-features-list', panel);
  let data = null;

  function row(title, hint, control) {
    const element = node('div', 'row'), copy = node('span', 'row-copy'), slot = node('span', 'row-control');
    copy.append(node('span', 'row-title', title));
    if (hint) copy.append(node('span', 'row-hint', hint));
    slot.append(control); element.append(copy, slot);
    return element;
  }

  function card(feature) {
    const { settings } = feature, form = node('form', 'card form-card'), name = words(feature.title);
    const published = toggle(settings.published, `${t('推送')} ${name}`);
    const audience = dropdown({ label: t('推送给') });
    audience.replaceChildren(new Option(t('全部用户'), 'all'), new Option(t('指定用户'), 'users'));
    audience.value = settings.audience;
    const title = node('input'), description = node('textarea'), people = node('div', 'feature-users');
    Object.assign(title, { type: 'text', maxLength: 40, value: settings.title, placeholder: name });
    title.setAttribute('aria-label', t('显示名称'));
    Object.assign(description, { maxLength: 300, rows: 2, value: settings.description, placeholder: words(feature.description) });
    description.setAttribute('aria-label', t('说明'));
    people.append(...data.users.map(user => {
      const label = node('label', 'feature-user'), box = node('input');
      Object.assign(box, { type: 'checkbox', value: user.id, checked: settings.users.includes(user.id) });
      label.append(box, node('span', '', user.name));
      return label;
    }));
    const showPeople = () => { people.hidden = audience.value !== 'users'; };
    audience.addEventListener('change', showPeople); showPeople();
    const head = row(name, words(feature.uses), published);
    $('.row-title', head).append(' ', badge(`${t('已开启')} ${feature.on}`, feature.on ? 'success' : ''), ' ', badge(`${t('不使用')} ${feature.off}`));
    const save = button(t('保存'), { variant: 'primary', type: 'submit' }), actions = node('div', 'actions');
    actions.append(save);
    form.append(head, row(t('推送给'), t('取消推送后，客户端不再显示这个功能'), audience), people,
      row(t('显示名称'), t('留空使用默认名称'), title), row(t('说明'), t('显示在询问用户的对话框里，留空使用默认说明'), description), actions);
    form.addEventListener('submit', event => {
      event.preventDefault();
      void act(save, async () => {
        data = await api(`${API}/${encodeURIComponent(feature.id)}`, { method: 'PUT', body: { published: published.checked, audience: audience.value,
          users: [...people.querySelectorAll('input:checked')].map(box => box.value), title: title.value, description: description.value } });
        toast(t('已保存'));
        render();
      });
    });
    return form;
  }
  function renderInterface() {
    const form = $('#client-interface-form', panel), current = data.interface;
    if (!current) { form.closest('section').hidden = true; return; }
    const switches = ENTRIES.map(([key, title, hint]) => [key, toggle(current.show[key], t(title)), t(title), t(hint)]);
    const jobs = node('textarea'), contact = node('input');
    Object.assign(jobs, { rows: 4, value: current.jobs.join('\n'), placeholder: data.interfaceDefaults.jobs.join('\n') });
    jobs.setAttribute('aria-label', t('岗位示例'));
    Object.assign(contact, { type: 'text', maxLength: 60, value: current.contact, placeholder: t('例如：行政部小王，分机 8001') });
    contact.setAttribute('aria-label', t('出问题时找谁'));
    const save = button(t('保存'), { variant: 'primary', type: 'submit' }), actions = node('div', 'actions');
    actions.append(save);
    form.replaceChildren(...switches.map(([, input, title, hint]) => row(title, hint, input)),
      row(t('岗位示例'), t('新学徒问「想让我做什么工作」时给用户点选，一行一个，最多 6 个，每个不超过 12 个字'), jobs),
      row(t('出问题时找谁'), t('学徒用不了时显示给用户，留空只写「请联系管理员」'), contact), actions);
    form.onsubmit = event => {
      event.preventDefault();
      void act(save, async () => {
        data = { ...data, ...await api(`${API}/interface`, { method: 'PUT', body: { show: Object.fromEntries(switches.map(([key, input]) => [key, input.checked])),
          jobs: jobs.value.split('\n').map(job => job.trim()).filter(Boolean), contact: contact.value } }) };
        toast(t('已保存'));
        renderInterface();
      });
    };
  }

  function renderExperts(experts) {
    const form = $('#client-experts-form', panel), chosen = new Map(experts.items.map(item => [item.agentId, item]));
    if (!experts.agents.length) { form.replaceChildren(empty(t('这台 Host 上还没有可以选的'))); return; }
    const rows = experts.agents.map(agent => {
      const item = chosen.get(agent.id), on = toggle(Boolean(item?.enabled), `${t('可以请')} ${agent.name}`);
      const name = node('input'), summary = node('input'), fields = node('div', 'expert-fields');
      Object.assign(name, { type: 'text', maxLength: experts.limits.name, value: item?.name ?? '', placeholder: agent.title || agent.name });
      name.setAttribute('aria-label', t('用户看到的名字'));
      Object.assign(summary, { type: 'text', maxLength: experts.limits.summary, value: item?.summary ?? '', placeholder: t('它能帮你做什么，例如：帮你做海报、主图和详情页') });
      summary.setAttribute('aria-label', t('它能帮你做什么'));
      fields.append(name, summary);
      const show = () => { fields.hidden = !on.checked; name.required = summary.required = on.checked; };
      on.addEventListener('change', show); show();
      return { agent, on, name, summary, elements: [row(agent.name, agent.title, on), fields] };
    });
    const save = button(t('保存'), { variant: 'primary', type: 'submit' }), actions = node('div', 'actions');
    actions.append(save);
    form.replaceChildren(...rows.flatMap(item => item.elements), actions);
    form.onsubmit = event => {
      event.preventDefault();
      void act(save, async () => {
        const next = await api(EXPERTS, { method: 'PUT', body: { items: rows.map(item => ({ agentId: item.agent.id, name: item.name.value, summary: item.summary.value, enabled: item.on.checked })) } });
        $('#client-experts-error', panel).hidden = true;
        toast(t('已保存'));
        renderExperts(next);
      });
    };
  }

  const render = () => list.replaceChildren(...(data.features.length ? data.features.map(card) : [empty(t('没有可推送的功能'))]));

  async function load() {
    try {
      data = await api(API);
      $('#client-features-error', panel).hidden = true;
      render();
      renderInterface();
    } catch (error) { errorText('#client-features-error', error); }
    // The list of Bots comes from the running Host; the rest of the page does not wait for it.
    try { renderExperts(await api(EXPERTS)); $('#client-experts-error', panel).hidden = true; }
    catch (error) { errorText('#client-experts-error', error); }
  }
  return { load };
}
