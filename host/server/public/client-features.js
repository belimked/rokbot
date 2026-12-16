// Computers & devices > Features: what this Host offers to the desktop clients, to
// whom, and with which words (host/server/client-features.mjs).
import { t, html, locale } from './i18n.js';
import { $, node, badge, button, dropdown, empty, errorText, toggle } from './ui.js';

const API = '/admin/api/client-features';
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
  const render = () => list.replaceChildren(...(data.features.length ? data.features.map(card) : [empty(t('没有可推送的功能'))]));

  async function load() {
    try {
      data = await api(API);
      $('#client-features-error', panel).hidden = true;
      render();
    } catch (error) { errorText('#client-features-error', error); }
  }
  return { load };
}
