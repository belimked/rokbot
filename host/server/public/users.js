import { t, html } from './i18n.js';
import { $, all, node, item, badge, button, menu, confirmAction, dialog, copyText } from './ui.js';
import { icon } from './icons.js';

export function createUsersPage({ api, toast, busy, refresh }) {
  const panel = $('[data-panel=users]');
  panel.innerHTML = html(`<section id="users-section" class="section" hidden>
      <div class="section-head">
        <h2 class="section-title">用户与权限</h2>
        <div class="section-actions"><button id="user-invite-btn" class="btn btn-sm" type="button">生成邀请链接</button><button id="user-add-btn" class="btn btn-primary btn-sm" type="button">添加用户</button></div>
      </div>
      <p class="hint">管理员可管理所有后台配置与用户；普通用户拥有独立的 Bot 与记忆空间，跟随上级后台配置且不能登录本后台，可使用邀请链接自助建号，或直接用账号密码在客户端与网页版登录。</p>
      <div id="tenant-box-mode-card" class="card" hidden>
        <div class="row">
          <span class="row-copy">
            <span class="row-title"><span id="tenant-box-mode-title">Box 分配模式</span> <span id="tenant-box-mode-badge" class="badge"></span></span>
            <span id="tenant-box-mode-summary" class="row-hint"></span>
          </span>
          <button id="tenant-box-mode-btn" class="btn btn-sm" type="button">配置 Box 模式</button>
        </div>
      </div>
      <div id="user-box-runtime-hint" class="hint" hidden></div>
      <div id="user-list" class="card"></div>
    </section>
    <section id="user-invite-panel" class="section" hidden>
      <div class="section-head"><h2 class="section-title">邀请链接</h2></div>
      <div class="card">
        <div class="row">
          <span class="row-copy"><span id="user-invite-url" class="pairing-value" data-private></span><span id="user-invite-meta" class="row-hint"></span></span>
          <button id="user-invite-copy" class="btn" type="button">复制链接</button>
        </div>
      </div>
    </section>
    <section id="user-invites-section" class="section" hidden>
      <div class="section-head"><h2 class="section-title">有效邀请列表</h2></div>
      <div id="user-invite-list" class="card"></div>
    </section>
    <section id="user-pairing-panel" class="section" hidden>
      <div class="section-head"><h2 class="section-title">用户专属配对码</h2></div>
      <div class="card">
        <div class="row">
          <span class="row-copy"><span id="user-pairing-value" class="pairing-value" data-private></span><span id="user-pairing-meta" class="row-hint"></span></span>
          <button id="user-pairing-copy" class="btn" type="button">复制</button>
        </div>
      </div>
    </section>
    <dialog id="user-create-dialog" class="dialog"><form id="user-create-form">
      <div class="dialog-head"><h2>添加用户</h2><button type="button" data-close class="icon-btn" aria-label="关闭">${icon('close')}</button></div>
      <div class="dialog-body">
        <label class="field">用户名<input name="username" required minlength="2" maxlength="32" pattern="[A-Za-z0-9._-]{2,32}" autocomplete="off" placeholder="例如 alice" data-private /></label>
        <label class="field">显示名称<input name="displayName" maxlength="80" autocomplete="off" placeholder="例如 Alice" data-private /></label>
        <label class="field">登录密码<input name="password" type="password" required minlength="8" maxlength="128" autocomplete="new-password" placeholder="至少 8 个字符" /></label>
        <label class="field">角色权限<select name="role"><option value="member">普通用户（跟随上级配置）</option><option value="admin">管理员</option></select></label>
        <label class="field">执行容器配额（按需拉起）<select name="boxPreset"><option value="standard">2核 4G（默认）</option><option value="high">4核 8G</option></select></label>
        <label class="field">默认模型配置<select name="modelProfileId"><option value="">跟随 Host 默认模型</option></select></label>
        <p class="hint">每用户独立容器与独立 Docker 网络，镜像跟随 Host 统一版本且空闲自动停止。</p>
      </div>
      <div class="dialog-foot"><button type="button" class="btn" data-close>取消</button><button type="submit" class="btn btn-primary">创建用户</button></div>
    </form></dialog>
    <dialog id="user-box-dialog" class="dialog"><form id="user-box-form">
      <div class="dialog-head"><h2 id="user-box-title">用户 Box 配置</h2><button type="button" data-close class="icon-btn" aria-label="关闭">${icon('close')}</button></div>
      <div class="dialog-body">
        <p id="user-box-summary" class="hint"></p>
        <label class="field">统一镜像（由 Host 锁定）<input name="image" readonly /></label>
        <label class="field">CPU / 内存配额<select name="preset"><option value="standard">2核 4G（默认）</option><option value="high">4核 8G</option></select></label>
        <label class="field">空闲自动停止（分钟）<input name="idleStopMinutes" type="number" min="5" max="1440" value="30" required /></label>
        <label class="field"><input name="enabled" type="checkbox" checked /> 允许按需拉起独立 Box</label>
      </div>
      <div class="dialog-foot">
        <button id="user-box-start-btn" type="button" class="btn" hidden>启动容器</button>
        <button id="user-box-stop-btn" type="button" class="btn" hidden>停止容器</button>
        <button type="button" class="btn" data-close>取消</button>
        <button type="submit" class="btn btn-primary">保存配额</button>
      </div>
    </form></dialog>
    <dialog id="tenant-box-mode-dialog" class="dialog"><form id="tenant-box-mode-form">
      <div class="dialog-head"><h2>配置多租户 Box 分配模式</h2><button type="button" data-close class="icon-btn" aria-label="关闭">${icon('close')}</button></div>
      <div class="dialog-body">
        <label class="field">分配模式<select name="mode">
          <option value="shared">共享模式（穷鬼版 · 多用户共用一个容器）</option>
          <option value="per-user">每用户独立模式（默认 · 独立容器与网络）</option>
          <option value="advanced">进阶模式（外部管理 / 池上限排队 / 用户覆盖）</option>
        </select></label>
        <div data-box-mode-panel="shared" hidden>
          <p class="hint">所有用户共用同一个执行容器（rokbot-tenant-box-shared），通过独立非 root UID 与 0700 权限目录（/data/users/&lt;userId&gt;）隔离文件系统。</p>
          <label class="field">共享镜像<input name="sharedImage" autocomplete="off" placeholder="例如 rokbot-box:latest" /></label>
          <label class="field">CPU 核心上限<input name="sharedCpuLimit" type="number" min="0.5" max="64" step="0.5" value="4" required /></label>
          <label class="field">内存上限（MiB）<input name="sharedMemoryMb" type="number" min="512" max="131072" step="256" value="8192" required /></label>
          <label class="field">空闲自动停止（分钟）<input name="sharedIdleStopMinutes" type="number" min="5" max="1440" value="60" required /></label>
        </div>
        <div data-box-mode-panel="per-user" hidden>
          <p class="hint">每个用户按需拉起独立容器与独立 Docker bridge 网络，空闲后自动回收。</p>
          <label class="field">默认规格预设<select name="perUserDefaultPreset"><option value="standard">2核 4G（standard）</option><option value="high">4核 8G（high）</option></select></label>
          <label class="field">同时运行容器上限<input name="perUserMaxRunning" type="number" min="1" max="256" value="8" required /></label>
        </div>
        <div data-box-mode-panel="advanced" hidden>
          <p class="hint">支持本地 Docker 池或外部 Box 管理服务（ROKBOT_BOX_MANAGER_URL），超出容器上限时自动进入排队；支持针对单用户覆盖规格或指定独立主机。</p>
          <label class="field">执行提供方<select name="advancedProvider"><option value="local-docker">本地 Docker 池（local-docker）</option><option value="external">外部管理服务（external）</option></select></label>
          <label class="field" id="advanced-external-url-field">外部服务地址（externalUrl）<input name="advancedExternalUrl" type="url" autocomplete="off" placeholder="https://box-manager.internal:9100" /></label>
          <label class="field">默认规格预设<select name="advancedDefaultPreset"><option value="standard">2核 4G（standard）</option><option value="high">4核 8G（high）</option></select></label>
          <label class="field">并发容器池上限（maxContainers）<input name="advancedMaxContainers" type="number" min="1" max="256" value="8" required /></label>
          <label class="field">用户覆盖映射（JSON，可选）<textarea name="advancedOverrides" rows="4" placeholder='{"u_alice": "high", "u_bob": {"preset": "high", "dedicatedHost": "http://10.0.0.8:9100"}}'></textarea></label>
        </div>
      </div>
      <div class="dialog-foot">
        <button type="button" class="btn" data-close>取消</button>
        <button type="submit" class="btn btn-primary">保存并立即生效</button>
      </div>
    </form></dialog>
    <dialog id="user-invite-dialog" class="dialog"><form id="user-invite-form">
      <div class="dialog-head"><h2>生成邀请链接</h2><button type="button" data-close class="icon-btn" aria-label="关闭">${icon('close')}</button></div>
      <div class="dialog-body">
        <label class="field">角色权限<select name="role"><option value="member">普通用户（跟随上级配置）</option><option value="admin">管理员</option></select></label>
        <label class="field">执行容器配额（按需拉起）<select name="boxPreset"><option value="standard">2核 4G（默认）</option><option value="high">4核 8G</option></select></label>
        <label class="field">有效期（小时）<input name="expiresHours" type="number" min="1" max="720" value="72" required /></label>
        <label class="field">备注（可选）<input name="note" maxlength="120" autocomplete="off" placeholder="例如 研发部新成员" /></label>
      </div>
      <div class="dialog-foot"><button type="button" class="btn" data-close>取消</button><button type="submit" class="btn btn-primary">生成链接</button></div>
    </form></dialog>
    <dialog id="user-password-dialog" class="dialog"><form id="user-password-form">
      <div class="dialog-head"><h2 id="user-password-title">重置密码</h2><button type="button" data-close class="icon-btn" aria-label="关闭">${icon('close')}</button></div>
      <div class="dialog-body">
        <label class="field">新密码<input name="password" type="password" required minlength="8" maxlength="128" autocomplete="new-password" placeholder="至少 8 个字符" /></label>
      </div>
      <div class="dialog-foot"><button type="button" class="btn" data-close>取消</button><button type="submit" class="btn btn-primary">保存</button></div>
    </form></dialog>
    <dialog id="user-policy-dialog" class="dialog"><form id="user-policy-form">
      <div class="dialog-head"><h2 id="user-policy-title">模型与权限</h2><button type="button" data-close class="icon-btn" aria-label="关闭">${icon('close')}</button></div>
      <div class="dialog-body">
        <p id="user-policy-summary" class="hint"></p>
        <h3 class="section-title">模型配置</h3>
        <label class="field">默认模型配置<select name="modelProfileId"><option value="">跟随 Host 默认模型</option></select></label>
        <label class="field">推理强度<select name="modelEffort"><option value="default">默认</option></select></label>
        <label class="check"><input name="allowModelSwitch" type="checkbox" /><span>允许在对话中为自己的 Bot 切换模型</span></label>
        <div class="field">
          <span>可用模型白名单</span>
          <span class="hint">不勾选表示不限制（可使用全部模型）。</span>
          <div id="user-policy-allowed-profiles" class="check-list"></div>
        </div>
        <h3 class="section-title">功能权限</h3>
        <p id="user-policy-admin-hint" class="hint" hidden>管理员账号默认拥有全部功能权限，无需单独限制。</p>
        <label class="check"><input name="virtualComputer" type="checkbox" checked /><span>允许连接虚拟电脑（查看与接管屏幕）</span></label>
        <p id="user-policy-desktop-off" class="hint" hidden>本机已关闭 Bot 桌面（ROKBOT_REMOTE_BOX_DESKTOP=0），所有账号都看不到电脑画面。在 .env 里设为 1 并重建 Host 才能打开。</p>
        <label class="check"><input name="createBots" type="checkbox" checked /><span>允许创建与复制 Bot / 群聊</span></label>
        <label class="field">Bot 数量上限（留空不限制）<input name="maxBots" type="number" min="1" max="200" placeholder="不限制" /></label>
        <label class="check"><input name="automations" type="checkbox" checked /><span>允许创建与管理例行任务</span></label>
        <label class="check"><input name="voice" type="checkbox" checked /><span>允许使用语音通话与语音输入</span></label>
        <label class="check"><input name="sharing" type="checkbox" checked /><span>允许生成画布公开分享链接</span></label>
      </div>
      <div class="dialog-foot">
        <button type="button" class="btn" data-close>取消</button>
        <button type="submit" class="btn btn-primary">保存配置</button>
      </div>
    </form></dialog>`);

  const section = $('#users-section'), list = $('#user-list');
  const invitesSection = $('#user-invites-section'), inviteList = $('#user-invite-list');
  const createDialog = dialog($('#user-create-dialog')), createForm = $('#user-create-form');
  const inviteDialog = dialog($('#user-invite-dialog')), inviteForm = $('#user-invite-form');
  const boxDialog = dialog($('#user-box-dialog')), boxForm = $('#user-box-form'),
    boxStartBtn = $('#user-box-start-btn'), boxStopBtn = $('#user-box-stop-btn');
  const modeDialog = dialog($('#tenant-box-mode-dialog')), modeForm = $('#tenant-box-mode-form');
  const passwordDialog = dialog($('#user-password-dialog')), passwordForm = $('#user-password-form');
  const policyDialog = dialog($('#user-policy-dialog')), policyForm = $('#user-policy-form'),
    allowedProfilesList = $('#user-policy-allowed-profiles'), policyAdminHint = $('#user-policy-admin-hint');
  let users = [], invites = [], currentUser = null, loaded = false, editingUser = null,
    hostBoxImage = '', boxRuntime = null, tenantBox = null, boxSummary = null,
    modelProfiles = [], defaultModelProfileId = null, desktopOn = true;

  const effortLabels = { default: '默认', none: '无', minimal: '极低', low: '轻度', medium: '中度', high: '高度', xhigh: '超高', max: '最高' };

  function profileLabel(profile) {
    if (!profile) return '';
    if (profile.name && profile.model && profile.name !== profile.model) return `${profile.name} (${profile.model})`;
    return profile.name || profile.model || profile.id || '';
  }

  function profileEfforts(profile) {
    if (!profile) return [];
    if (Array.isArray(profile.effectiveEfforts?.efforts) && profile.effectiveEfforts.efforts.length) {
      return profile.effectiveEfforts.efforts;
    }
    return Array.isArray(profile.efforts) ? profile.efforts : [];
  }

  function defaultModelLabel() {
    const fallback = defaultModelProfileId ? modelProfiles.find(p => p.id === defaultModelProfileId) : null;
    return fallback
      ? t('跟随 Host 默认模型（{0}）', fallback.name || fallback.model || fallback.id)
      : t('跟随 Host 默认模型');
  }

  function populateModelProfileSelect(select, selectedId) {
    if (!select) return;
    const value = selectedId || '';
    const options = [
      new Option(defaultModelLabel(), ''),
      ...modelProfiles.map(profile => new Option(profileLabel(profile), profile.id)),
    ];
    if (value && !modelProfiles.some(profile => profile.id === value)) {
      options.push(new Option(t('未知配置 ({0})', value), value));
    }
    select.replaceChildren(...options);
    select.value = options.some(option => option.value === value) ? value : '';
  }

  function populateEffortSelect(select, profileId, selectedEffort) {
    if (!select) return;
    const profile = modelProfiles.find(p => p.id === profileId) || null;
    const efforts = profileEfforts(profile);
    const options = [
      new Option(t('默认'), 'default'),
      ...efforts.map(level => new Option(t(effortLabels[level] ?? level), level)),
    ];
    select.replaceChildren(...options);
    select.value = selectedEffort && efforts.includes(selectedEffort) ? selectedEffort : 'default';
  }

  function renderAllowedProfiles(allowedProfileIds) {
    if (!allowedProfilesList) return;
    if (modelProfiles.length === 0) {
      allowedProfilesList.replaceChildren(node('span', 'hint', t('暂无可用模型配置')));
      return;
    }
    const allowedSet = new Set(Array.isArray(allowedProfileIds) ? allowedProfileIds : []);
    allowedProfilesList.replaceChildren(...modelProfiles.map(profile => {
      const row = node('label', 'check');
      const checkbox = document.createElement('input');
      checkbox.type = 'checkbox';
      checkbox.name = 'allowedProfileId';
      checkbox.value = profile.id;
      checkbox.checked = allowedSet.has(profile.id);
      row.append(checkbox, node('span', '', profileLabel(profile)));
      return row;
    }));
  }

  policyForm.elements.modelProfileId.addEventListener('change', () => {
    populateEffortSelect(
      policyForm.elements.modelEffort,
      policyForm.elements.modelProfileId.value,
      policyForm.elements.modelEffort.value,
    );
  });

  function syncModeDialogPanels() {
    const selected = modeForm.elements.mode.value || 'per-user';
    for (const panelEl of all('[data-box-mode-panel]', modeDialog)) {
      panelEl.hidden = panelEl.dataset.boxModePanel !== selected;
    }
    const advProvider = modeForm.elements.advancedProvider.value || 'local-docker';
    const extField = $('#advanced-external-url-field');
    if (extField) extField.hidden = advProvider !== 'external';
  }

  modeForm.elements.mode.addEventListener('change', syncModeDialogPanels);
  modeForm.elements.advancedProvider.addEventListener('change', syncModeDialogPanels);

  $('#tenant-box-mode-btn').onclick = () => {
    const cfg = tenantBox || {
      mode: 'per-user',
      shared: { image: hostBoxImage || 'rokbot-box:latest', cpuLimit: 4, memoryMb: 8192, idleStopMinutes: 60 },
      perUser: { defaultPreset: 'standard', maxRunning: 8 },
      advanced: { provider: 'local-docker', externalUrl: '', pool: { maxContainers: 8, defaultPreset: 'standard' }, perUserOverrides: {} },
    };
    modeForm.elements.mode.value = cfg.mode || 'per-user';
    modeForm.elements.sharedImage.value = cfg.shared?.image || hostBoxImage || '';
    modeForm.elements.sharedCpuLimit.value = String(cfg.shared?.cpuLimit ?? 4);
    modeForm.elements.sharedMemoryMb.value = String(cfg.shared?.memoryMb ?? 8192);
    modeForm.elements.sharedIdleStopMinutes.value = String(cfg.shared?.idleStopMinutes ?? 60);
    modeForm.elements.perUserDefaultPreset.value = cfg.perUser?.defaultPreset || 'standard';
    modeForm.elements.perUserMaxRunning.value = String(cfg.perUser?.maxRunning ?? 8);
    modeForm.elements.advancedProvider.value = cfg.advanced?.provider || 'local-docker';
    modeForm.elements.advancedExternalUrl.value = cfg.advanced?.externalUrl || '';
    modeForm.elements.advancedDefaultPreset.value = cfg.advanced?.pool?.defaultPreset || 'standard';
    modeForm.elements.advancedMaxContainers.value = String(cfg.advanced?.pool?.maxContainers ?? 8);
    const overrides = cfg.advanced?.perUserOverrides || {};
    modeForm.elements.advancedOverrides.value = Object.keys(overrides).length > 0
      ? JSON.stringify(overrides, null, 2)
      : '';
    syncModeDialogPanels();
    modeDialog.showModal();
  };

  modeForm.onsubmit = async event => {
    event.preventDefault();
    const nextMode = modeForm.elements.mode.value;
    const prevMode = tenantBox?.mode || 'per-user';
    const nextProvider = modeForm.elements.advancedProvider.value;
    const prevProvider = tenantBox?.advanced?.provider || 'local-docker';

    let overrides = {};
    const rawOverrides = modeForm.elements.advancedOverrides.value.trim();
    if (rawOverrides) {
      try {
        overrides = JSON.parse(rawOverrides);
      } catch {
        toast(t('用户覆盖映射必须是有效的 JSON 对象'), true);
        return;
      }
    }

    const payload = {
      mode: nextMode,
      shared: {
        image: modeForm.elements.sharedImage.value.trim() || hostBoxImage || null,
        cpuLimit: Number(modeForm.elements.sharedCpuLimit.value),
        memoryMb: Number(modeForm.elements.sharedMemoryMb.value),
        idleStopMinutes: Number(modeForm.elements.sharedIdleStopMinutes.value),
      },
      perUser: {
        defaultPreset: modeForm.elements.perUserDefaultPreset.value,
        maxRunning: Number(modeForm.elements.perUserMaxRunning.value),
      },
      advanced: {
        provider: nextProvider,
        externalUrl: modeForm.elements.advancedExternalUrl.value.trim() || null,
        pool: {
          maxContainers: Number(modeForm.elements.advancedMaxContainers.value),
          defaultPreset: modeForm.elements.advancedDefaultPreset.value,
        },
        perUserOverrides: overrides,
      },
    };

    if (nextMode !== prevMode || (nextMode === 'advanced' && nextProvider !== prevProvider)) {
      let impact;
      if (nextMode === 'shared') {
        impact = t('切换到共享模式（穷鬼版）将立即停掉所有正在运行的每用户容器并清理其独立网络，之后所有用户共用一个共享容器并在 /data/users/<userId> 下隔离目录。无需重启 Host，立即生效。');
      } else if (prevMode === 'shared') {
        impact = t('从共享模式切换将立即停掉现有共享容器并清理共享网络，之后按需为用户启动独立容器。无需重启 Host，立即生效。');
      } else {
        impact = t('切换分配模式或执行提供方后将立即生效，若执行提供方变化会停止旧提供方下的活跃容器并清空排队。无需重启 Host。');
      }
      if (!(await confirmAction({
        title: t('确认切换 Box 分配模式？'),
        message: impact,
        action: t('确认切换'),
        danger: nextMode === 'shared' || prevMode === 'shared',
      }))) return;
    }

    busy($('[type=submit]', modeDialog), async () => {
      try {
        const res = await api('/admin/api/tenant-settings', {
          method: 'PUT',
          body: payload,
        });
        modeDialog.close();
        const stoppedCount = res.transition?.stoppedContainers?.length ?? 0;
        toast(
          stoppedCount > 0
            ? t('Box 分配模式已更新并立即生效（已清理 {0} 个旧容器）', stoppedCount)
            : t('Box 分配模式已更新并立即生效'),
        );
        await load();
      } catch (error) { toast(error.message, true); }
    });
  };

  $('#user-add-btn').onclick = () => {
    createForm.reset();
    populateModelProfileSelect(createForm.elements.modelProfileId, '');
    createDialog.showModal();
  };

  $('#user-invite-btn').onclick = () => {
    inviteForm.reset();
    inviteDialog.showModal();
  };

  $('#user-invite-copy').onclick = () => {
    const url = $('#user-invite-url').textContent;
    if (url) copyText(url).then(() => toast(t('邀请链接已复制'))).catch(() => toast(t('浏览器未允许复制，请选择文字后复制'), true));
  };

  $('#user-pairing-copy').onclick = () => {
    const code = $('#user-pairing-value').textContent;
    if (code) copyText(code).then(() => toast(t('已复制'))).catch(() => toast(t('浏览器未允许复制，请选择文字后复制'), true));
  };

  createForm.onsubmit = event => {
    event.preventDefault();
    busy($('[type=submit]', createDialog), async () => {
      try {
        const selectedProfileId = createForm.elements.modelProfileId?.value || '';
        const body = {
          username: createForm.elements.username.value.trim(),
          displayName: createForm.elements.displayName.value.trim(),
          password: createForm.elements.password.value,
          role: createForm.elements.role.value,
          box: { preset: createForm.elements.boxPreset?.value || 'standard' },
        };
        if (selectedProfileId) {
          body.policy = { model: { profileId: selectedProfileId } };
        }
        await api('/admin/api/users', {
          method: 'POST',
          body,
        });
        createDialog.close();
        toast(t('用户已创建'));
        await load();
      } catch (error) { toast(error.message, true); }
    });
  };

  inviteForm.onsubmit = event => {
    event.preventDefault();
    busy($('[type=submit]', inviteDialog), async () => {
      try {
        const res = await api('/admin/api/invites', {
          method: 'POST',
          body: {
            role: inviteForm.elements.role.value,
            boxPreset: inviteForm.elements.boxPreset.value,
            expiresHours: Number(inviteForm.elements.expiresHours.value),
            note: inviteForm.elements.note.value.trim(),
          },
        });
        inviteDialog.close();
        $('#user-invite-url').textContent = res.url;
        $('#user-invite-meta').textContent = t('单次有效，过期时间：{0}', new Date(res.invite.expiresAt).toLocaleString());
        $('#user-invite-panel').hidden = false;
        toast(t('邀请链接已生成'));
        await load();
      } catch (error) { toast(error.message, true); }
    });
  };

  boxForm.onsubmit = event => {
    event.preventDefault();
    if (!editingUser) return;
    busy($('[type=submit]', boxDialog), async () => {
      try {
        await api(`/admin/api/users/${editingUser.id}/box`, {
          method: 'PUT',
          body: {
            preset: boxForm.elements.preset.value,
            idleStopMinutes: Number(boxForm.elements.idleStopMinutes.value),
            enabled: boxForm.elements.enabled.checked,
          },
        });
        boxDialog.close();
        toast(t('Box 配额已更新'));
        await load();
      } catch (error) { toast(error.message, true); }
    });
  };

  async function runBoxAction(control, user, action, onSuccess) {
    if (!user || control.disabled) return;
    const prevLabel = control.innerHTML;
    control.disabled = true;
    control.textContent = action === 'start' ? t('启动中…') : t('停止中…');
    try {
      const res = await api(`/admin/api/users/${user.id}/box/${action}`, { method: 'POST', body: {} });
      if (action === 'start') {
        if (res.box?.state === 'queued') {
          toast(t('容器池已满，“{0}”已进入排队（第 {1} 位）', user.username, res.box.queue?.position ?? 1));
        } else {
          const target = res.box?.endpoint
            || (res.box?.port ? t('端口 {0}', res.box.port) : '')
            || res.box?.containerName
            || '-';
          toast(t('“{0}”的 Box 已启动（{1}）', user.username, target));
        }
      } else {
        toast(t('已停止“{0}”的 Box 并清理网络', user.username));
      }
      onSuccess?.();
      await load();
    } catch (error) {
      toast(
        t(action === 'start' ? '启动“{0}”的 Box 失败：{1}' : '停止“{0}”的 Box 失败：{1}', user.username, error.message),
        true,
      );
      await load();
    } finally {
      control.disabled = false;
      control.innerHTML = prevLabel;
    }
  }

  boxStartBtn.onclick = () => {
    if (!editingUser) return;
    void runBoxAction(boxStartBtn, editingUser, 'start', () => boxDialog.close());
  };

  boxStopBtn.onclick = () => {
    if (!editingUser) return;
    void runBoxAction(boxStopBtn, editingUser, 'stop', () => boxDialog.close());
  };

  passwordForm.onsubmit = event => {
    event.preventDefault();
    if (!editingUser) return;
    busy($('[type=submit]', passwordDialog), async () => {
      try {
        await api(`/admin/api/users/${editingUser.id}`, {
          method: 'PATCH',
          body: { password: passwordForm.elements.password.value },
        });
        passwordDialog.close();
        toast(t('密码已更新'));
      } catch (error) { toast(error.message, true); }
    });
  };

  policyForm.onsubmit = event => {
    event.preventDefault();
    if (!editingUser) return;
    const isAdminUser = editingUser.role === 'admin';
    const rawMaxBots = policyForm.elements.maxBots.value.trim();
    const maxBots = rawMaxBots ? Number(rawMaxBots) : null;
    if (!isAdminUser && rawMaxBots && (!Number.isInteger(maxBots) || maxBots < 1 || maxBots > 200)) {
      toast(t('Bot 数量上限必须为 1 到 200 之间的整数'), true);
      return;
    }
    const allowedProfileIds = all('input[name="allowedProfileId"]:checked', policyForm).map(el => el.value);
    const body = {
      model: {
        profileId: policyForm.elements.modelProfileId.value || null,
        effort: policyForm.elements.modelEffort.value || 'default',
        allowedProfileIds,
      },
      permissions: isAdminUser
        ? {
            allowModelSwitch: true,
            virtualComputer: true,
            createBots: true,
            maxBots: null,
            automations: true,
            voice: true,
            sharing: true,
          }
        : {
            allowModelSwitch: Boolean(policyForm.elements.allowModelSwitch.checked),
            // With the Host's desktop off the box is shown off; the account's own choice is kept.
            virtualComputer: desktopOn ? Boolean(policyForm.elements.virtualComputer.checked) : editingUser?.policy?.permissions?.virtualComputer !== false,
            createBots: Boolean(policyForm.elements.createBots.checked),
            maxBots,
            automations: Boolean(policyForm.elements.automations.checked),
            voice: Boolean(policyForm.elements.voice.checked),
            sharing: Boolean(policyForm.elements.sharing.checked),
          },
    };
    busy($('[type=submit]', policyDialog), async () => {
      try {
        await api(`/admin/api/users/${editingUser.id}/policy`, {
          method: 'PUT',
          body,
        });
        policyDialog.close();
        toast(t('模型与权限已更新并立即生效'));
        await load();
      } catch (error) { toast(error.message, true); }
    });
  };

  function openPolicyDialog(user) {
    editingUser = user;
    const isAdminUser = user.role === 'admin';
    const policy = user.policy || {};
    const model = policy.model || {};
    const perms = policy.permissions || {};

    $('#user-policy-title').textContent = t('“{0}”的模型与权限', user.username);
    $('#user-policy-summary').textContent = t(
      '账号：{0} · 角色：{1}',
      user.displayName ? `${user.displayName} (@${user.username})` : `@${user.username}`,
      isAdminUser ? t('管理员') : t('普通用户'),
    );

    const profileId = model.profileId || '';
    populateModelProfileSelect(policyForm.elements.modelProfileId, profileId);
    populateEffortSelect(policyForm.elements.modelEffort, profileId, model.effort || 'default');
    renderAllowedProfiles(model.allowedProfileIds);

    if (policyAdminHint) policyAdminHint.hidden = !isAdminUser;

    const allowModelSwitchEl = policyForm.elements.allowModelSwitch;
    const virtualComputerEl = policyForm.elements.virtualComputer;
    const createBotsEl = policyForm.elements.createBots;
    const maxBotsEl = policyForm.elements.maxBots;
    const automationsEl = policyForm.elements.automations;
    const voiceEl = policyForm.elements.voice;
    const sharingEl = policyForm.elements.sharing;

    if (isAdminUser) {
      allowModelSwitchEl.checked = true;
      virtualComputerEl.checked = true;
      createBotsEl.checked = true;
      maxBotsEl.value = '';
      automationsEl.checked = true;
      voiceEl.checked = true;
      sharingEl.checked = true;
    } else {
      allowModelSwitchEl.checked = Boolean(perms.allowModelSwitch ?? model.allowModelSwitch);
      virtualComputerEl.checked = perms.virtualComputer !== false;
      createBotsEl.checked = perms.createBots !== false;
      maxBotsEl.value = perms.maxBots != null ? String(perms.maxBots) : '';
      automationsEl.checked = perms.automations !== false;
      voiceEl.checked = perms.voice !== false;
      sharingEl.checked = perms.sharing !== false;
    }

    for (const input of [allowModelSwitchEl, virtualComputerEl, createBotsEl, maxBotsEl, automationsEl, voiceEl, sharingEl]) {
      input.disabled = isAdminUser;
    }
    // The Host's desktop is off: the switch would change nothing, so it shows as off and says why.
    const desktopOffHint = $('#user-policy-desktop-off');
    if (desktopOffHint) desktopOffHint.hidden = desktopOn;
    if (!desktopOn) { virtualComputerEl.checked = false; virtualComputerEl.disabled = true; }

    policyDialog.showModal();
  }

  function openBoxDialog(user) {
    editingUser = user;
    const b = user.box || {};
    $('#user-box-title').textContent = t('“{0}”的 Box 配置', user.username);
    const detail = [
      t('模式：{0}', modeLabel(b.effectiveMode, b)),
      t('容器：{0}', b.containerName || '-'),
      b.shared ? t('隔离目录：{0} (UID {1})', b.workdir || '-', b.isolation?.uid ?? '-') : t('独立网络：{0}', b.networkName || '-'),
      t('状态：{0}', boxStateText(b)),
      b.dedicatedHost ? t('独立主机：{0}', b.dedicatedHost) : '',
      b.endpoint ? t('地址：{0}', b.endpoint) : (b.port ? t('端口：{0}', b.port) : ''),
      b.state === 'error' && b.error ? t('错误：{0}', b.error) : '',
    ].filter(Boolean).join(' · ');
    $('#user-box-summary').textContent = detail;
    boxForm.elements.image.value = b.image || hostBoxImage || '';
    boxForm.elements.preset.value = b.quota?.preset === 'high' ? 'high' : 'standard';
    boxForm.elements.idleStopMinutes.value = String(b.quota?.idleStopMinutes ?? 30);
    boxForm.elements.enabled.checked = b.quota?.enabled !== false;
    boxStartBtn.hidden = b.state === 'running' || b.state === 'queued' || b.quota?.enabled === false;
    boxStopBtn.hidden = b.state !== 'running' && b.state !== 'queued';
    boxDialog.showModal();
  }

  function openPasswordDialog(user) {
    editingUser = user;
    passwordForm.reset();
    $('#user-password-title').textContent = t('重置“{0}”密码', user.username);
    passwordDialog.showModal();
  }

  function modeLabel(mode, box) {
    if (mode === 'shared') return t('共享模式（穷鬼版）');
    if (mode === 'advanced') {
      if (box?.provider === 'dedicated-host') return t('进阶模式 · 独立主机');
      if (box?.provider === 'external') return t('进阶模式 · 外部管理');
      return t('进阶模式 · 本地池');
    }
    return t('每用户独立模式');
  }

  function boxStateText(box) {
    if (!box) return t('Box 未启动');
    if (box.state === 'running') return t('Box 运行中');
    if (box.state === 'starting') return t('Box 启动中');
    if (box.state === 'queued') return t('排队中 #{0}', box.queue?.position ?? 1);
    if (box.state === 'error') return t('Box 异常');
    if (box.quota?.enabled === false) return t('Box 已禁用');
    return t('Box 未启动');
  }

  function render() {
    const isAdmin = currentUser?.role === 'admin';
    section.hidden = !isAdmin;
    if (!isAdmin) {
      $('#user-pairing-panel').hidden = true;
      return;
    }
    const modeCard = $('#tenant-box-mode-card');
    if (modeCard) {
      modeCard.hidden = !tenantBox;
      if (tenantBox) {
        const modeBadge = $('#tenant-box-mode-badge');
        const modeSummary = $('#tenant-box-mode-summary');
        const m = tenantBox.mode || 'per-user';
        modeBadge.textContent = modeLabel(m);
        modeBadge.dataset.tone = m === 'shared' ? '' : 'accent';
        if (m === 'shared') {
          const s = tenantBox.shared || {};
          const activeCount = boxSummary?.shared?.activeUsers?.length ?? 0;
          modeSummary.textContent = t(
            '单容器共用（{0} · {1}核 {2}MiB · 活跃用户 {3} 人 · {4} 分钟空闲回收）',
            boxSummary?.shared?.containerName || 'rokbot-tenant-box-shared',
            s.cpuLimit ?? 4,
            s.memoryMb ?? 8192,
            activeCount,
            s.idleStopMinutes ?? 60,
          );
        } else if (m === 'advanced') {
          const a = tenantBox.advanced || {};
          const running = boxSummary?.runningCount ?? 0;
          const maxC = a.pool?.maxContainers ?? 8;
          const queued = boxSummary?.queuedCount ?? 0;
          const overridesCount = Object.keys(a.perUserOverrides || {}).length;
          modeSummary.textContent = t(
            '提供方：{0} · 运行中 {1}/{2} · 排队 {3} · 用户覆盖 {4} 项',
            a.provider === 'external' ? t('外部服务 ({0})', a.externalUrl || '-') : t('本地 Docker 池'),
            running,
            maxC,
            queued,
            overridesCount,
          );
        } else {
          const p = tenantBox.perUser || {};
          const running = boxSummary?.runningCount ?? 0;
          modeSummary.textContent = t(
            '默认规格：{0} · 运行中 {1}/{2}',
            p.defaultPreset === 'high' ? '4核 8G' : '2核 4G',
            running,
            p.maxRunning ?? 8,
          );
        }
      }
    }

    const runtimeHint = $('#user-box-runtime-hint');
    if (runtimeHint) {
      if (boxRuntime && boxRuntime.available === false) {
        const isExpectedContainerDefault =
          boxRuntime.reasonCode === 'docker-cli-missing' && boxRuntime.expectedInContainer === true;
        if (isExpectedContainerDefault) {
          const wasOpen = Boolean(runtimeHint.querySelector('details')?.open);
          runtimeHint.classList.remove('is-warn');
          runtimeHint.classList.add('is-neutral');
          runtimeHint.dataset.tone = 'neutral';
          runtimeHint.innerHTML = html(`<div class="runtime-hint-title">默认部署下 Host 不直接管理 Box</div>
            <div class="runtime-hint-summary">标准容器部署默认未内置 Docker CLI，也未挂载宿主机 Docker socket，这是正常的安全默认状态。内置执行环境仍可正常使用；如需按需启停每用户独立 Box，可展开查看开启方式。</div>
            <details class="disclosure runtime-hint-details">
              <summary>查看如何开启每用户 Box 管理</summary>
              <ol class="runtime-hint-steps">
                <li>容器内直连 Docker（请先评估安全风险）：使用 --with-docker-cli（WITH_DOCKER_CLI=1）构建 Host 镜像，并在 host/release/docker-compose.images.yml 中取消注释 group_add 与 /var/run/docker.sock 挂载。注意挂载 docker.sock 等同授予宿主机 Docker 控制权。</li>
                <li>外部 Box 管理服务（推荐）：在 .env 中配置 ROKBOT_BOX_MANAGER_URL（及可选 ROKBOT_BOX_MANAGER_TOKEN），由宿主机侧或独立服务代为启停 Box。</li>
                <li>宿主机源码模式：直接在已安装 Docker CLI 且可访问 Docker 守护进程的宿主机上运行 Host。</li>
              </ol>
            </details>`);
          const detailsEl = runtimeHint.querySelector('details');
          if (detailsEl) detailsEl.open = wasOpen;
        } else {
          runtimeHint.classList.remove('is-neutral');
          runtimeHint.classList.add('is-warn');
          runtimeHint.dataset.tone = 'warn';
          runtimeHint.replaceChildren(
            document.createTextNode(
              t(boxRuntime.message || '当前 Host 无法直接启停每用户独立 Box，请检查 Docker 配置或外部 Box 管理服务。'),
            ),
          );
        }
        runtimeHint.hidden = false;
      } else {
        runtimeHint.replaceChildren();
        runtimeHint.classList.remove('is-warn', 'is-neutral');
        delete runtimeHint.dataset.tone;
        runtimeHint.hidden = true;
      }
    }

    const rows = users.map(user => {
      const badges = [
        badge(user.role === 'admin' ? t('管理员') : t('普通用户'), user.role === 'admin' ? 'accent' : ''),
      ];
      if (user.isPrimary) badges.push(badge(t('主账号')));
      if (user.disabled) badges.push(badge(t('已禁用'), 'warn'));
      const assignedProfileId = user.policy?.model?.profileId;
      if (assignedProfileId) {
        const assignedProfile = modelProfiles.find(p => p.id === assignedProfileId);
        const modelLabel = assignedProfile
          ? (assignedProfile.name || assignedProfile.model || assignedProfileId)
          : assignedProfileId;
        badges.push(badge(t('模型 · {0}', modelLabel)));
      }
      const box = user.box;
      if (box) {
        const boxStateLabel = boxStateText(box);
        const tone = box.state === 'running'
          ? 'accent'
          : (box.state === 'error' || box.state === 'queued' || box.quota?.enabled === false) ? 'warn' : '';
        badges.push(badge(`${boxStateLabel} · ${box.quota?.label || `${box.quota?.cpus ?? 2}核`}`, tone));
        badges.push(badge(modeLabel(box.effectiveMode, box)));
      }

      const actions = [];
      if (!user.disabled) {
        const pairBtn = button(t('生成配对码'), { size: 'sm' });
        pairBtn.onclick = () => busy(pairBtn, async () => {
          try {
            const res = await api('/admin/api/pairing-keys', { method: 'POST', body: { userId: user.id } });
            $('#user-pairing-value').textContent = res.pairingKey;
            $('#user-pairing-meta').textContent = t('已为“{0}”生成配对码，5 分钟内有效', user.username);
            $('#user-pairing-panel').hidden = false;
            toast(t('配对码已生成'));
          } catch (error) { toast(error.message, true); }
        });
        actions.push(pairBtn);
      }

      if (box) {
        if (box.state === 'running' || box.state === 'queued') {
          const stopBoxBtn = button(box.state === 'queued' ? t('取消排队') : t('停止 Box'), { size: 'sm' });
          stopBoxBtn.onclick = () => void runBoxAction(stopBoxBtn, user, 'stop');
          actions.push(stopBoxBtn);
        } else {
          const startBoxBtn = button(t('启动 Box'), { size: 'sm' });
          if (box.quota?.enabled === false) {
            startBoxBtn.disabled = true;
            startBoxBtn.title = t('当前用户的 Box 已被禁用，请在 Box 配置中开启');
          }
          startBoxBtn.onclick = () => void runBoxAction(startBoxBtn, user, 'start');
          actions.push(startBoxBtn);
        }
      }

      // The server refuses a role change or a disable of the signed-in account, like a delete.
      const canManageAccount = !user.isPrimary && user.id !== currentUser?.id;
      const nextRole = user.role === 'admin' ? 'member' : 'admin';
      const moreEntries = [
        { label: t('模型与权限'), run: () => openPolicyDialog(user) },
        { label: t('Box 配置'), run: () => openBoxDialog(user) },
        { label: t('改密'), run: () => openPasswordDialog(user) },
        canManageAccount && {
          label: nextRole === 'admin' ? t('设为管理员') : t('设为普通用户'),
          run: trigger => busy(trigger, async () => {
            try {
              await api(`/admin/api/users/${user.id}`, { method: 'PATCH', body: { role: nextRole } });
              await load();
              await refresh();
            } catch (error) { toast(error.message, true); }
          }),
        },
        canManageAccount && {
          label: user.disabled ? t('启用') : t('禁用'),
          run: trigger => busy(trigger, async () => {
            try {
              await api(`/admin/api/users/${user.id}`, { method: 'PATCH', body: { disabled: !user.disabled } });
              await load();
            } catch (error) { toast(error.message, true); }
          }),
        },
        {
          label: t('清 Bot 数据'),
          danger: true,
          run: async trigger => {
            if (!(await confirmAction({
              title: t('清理用户“{0}”的 Bot 数据？', user.username),
              message: t('将永久删除该用户名下的所有 Bot、对话记录、记忆、资料库与画布，但会保留该用户的账号与登录凭证。'),
              action: t('清理数据'),
            }))) return;
            busy(trigger, async () => {
              try {
                const res = await api(`/admin/api/users/${user.id}/clear-data`, { method: 'POST', body: {} });
                toast(t('已清理该用户名下 {0} 个 Bot 及相关数据（账号已保留）', res.deletedAgents ?? 0));
                await load();
              } catch (error) { toast(error.message, true); }
            });
          },
        },
        canManageAccount && {
          label: t('删除'),
          danger: true,
          run: async trigger => {
            if (!(await confirmAction({
              title: t('删除用户“{0}”？', user.username),
              message: t('该用户的账号、会话与设备将被立即撤销，名下全部 Bot 数据（Bot、对话、记忆与资料库）将被永久删除且无法恢复，同时会立即停止其独立 Box 容器并清理对应的独立 Docker 网络（{0}）。如只想清空数据请使用「清 Bot 数据」。', user.box?.networkName || '-'),
              action: t('永久删除'),
            }))) return;
            busy(trigger, async () => {
              try {
                await api(`/admin/api/users/${user.id}`, { method: 'DELETE' });
                toast(t('用户已删除，名下 Bot 数据、独立 Box 及网络已清理'));
                await load();
              } catch (error) { toast(error.message, true); }
            });
          },
        },
      ];
      actions.push(menu(t('{0} 的更多操作', user.username), moreEntries));

      const meta = [user.createdAt ? t('创建于 {0}', new Date(user.createdAt).toLocaleDateString()) : ''];
      if (user.role !== 'admin') {
        const perms = user.policy?.permissions || {};
        const modelPolicy = user.policy?.model || {};
        const permParts = [];
        if (perms.virtualComputer === false) permParts.push(t('禁止虚拟电脑'));
        if (perms.createBots === false) permParts.push(t('禁止建 Bot'));
        if (perms.maxBots != null) permParts.push(t('Bot 上限 {0}', perms.maxBots));
        if (perms.automations === false) permParts.push(t('禁止例行任务'));
        if (perms.voice === false) permParts.push(t('禁止语音'));
        if (perms.sharing === false) permParts.push(t('禁止分享'));
        if (perms.allowModelSwitch === true || modelPolicy.allowModelSwitch === true) permParts.push(t('允许切模型'));
        if (permParts.length > 0) {
          meta.push(t('权限：{0}', permParts.join(' · ')));
        }
      }
      if (box) {
        const boxMeta = box.shared
          ? [
              t('共享容器 {0}', box.containerName || '-'),
              t('隔离目录 {0} (UID {1})', box.workdir || '-', box.isolation?.uid ?? '-'),
              t('镜像 {0}', box.image || hostBoxImage || '-'),
            ]
          : [
              t('容器 {0}', box.containerName || '-'),
              t('独立网络 {0}', box.networkName || '-'),
              t('统一镜像 {0}', box.image || hostBoxImage || '-'),
            ];
        if (box.dedicatedHost) {
          boxMeta.push(t('独立主机 {0}', box.dedicatedHost));
        }
        if (box.state === 'queued' && box.queue) {
          boxMeta.push(t('排队位置第 {0}/{1} 位', box.queue.position, box.queue.totalQueued));
        }
        if (box.state === 'running') {
          if (box.endpoint) boxMeta.push(t('地址 {0}', box.endpoint));
          else if (box.port) boxMeta.push(t('端口 {0}', box.port));
          if (box.startedAt) boxMeta.push(t('启动于 {0}', new Date(box.startedAt).toLocaleTimeString()));
        }
        meta.push(boxMeta.join(' · '));
        if (box.state === 'error' && box.error) {
          meta.push(t('最近错误：{0}', box.error));
        }
      }
      return item({
        icon: 'shield',
        title: `${user.displayName || user.username} (@${user.username})`,
        badges,
        meta,
        actions,
      });
    });
    list.replaceChildren(...rows);
    const activeInvites = invites.filter(inv => inv.status === 'active');
    invitesSection.hidden = activeInvites.length === 0;
    if (activeInvites.length > 0) {
      inviteList.replaceChildren(...activeInvites.map(inv => {
        const revokeBtn = button(t('撤销'), { size: 'sm', variant: 'danger' });
        revokeBtn.onclick = () => busy(revokeBtn, async () => {
          try {
            await api(`/admin/api/invites/${inv.id}`, { method: 'DELETE' });
            toast(t('邀请已撤销'));
            await load();
          } catch (error) { toast(error.message, true); }
        });
        return item({
          icon: 'link',
          title: inv.note || (inv.role === 'admin' ? t('管理员邀请') : t('普通用户邀请')),
          badges: [
            badge(inv.role === 'admin' ? t('管理员') : t('普通用户'), inv.role === 'admin' ? 'accent' : ''),
            badge(inv.boxPreset === 'high' ? '4核 8G' : '2核 4G'),
          ],
          meta: [t('有效期至 {0}', new Date(inv.expiresAt).toLocaleString())],
          actions: [revokeBtn],
        });
      }));
    }
  }

  async function load() {
    if (currentUser?.role !== 'admin') {
      section.hidden = true;
      invitesSection.hidden = true;
      return;
    }
    try {
      const [res, invRes] = await Promise.all([
        api('/admin/api/users'),
        api('/admin/api/invites').catch(() => ({ invites: [] })),
      ]);
      users = res.users ?? [];
      invites = invRes.invites ?? [];
      hostBoxImage = res.boxImage || '';
      boxRuntime = res.boxRuntime ?? null;
      tenantBox = res.tenantBox ?? null;
      boxSummary = res.boxSummary ?? null;
      modelProfiles = res.modelProfiles ?? [];
      defaultModelProfileId = res.defaultModelProfileId ?? null;
      desktopOn = res.desktop !== false;
      loaded = true;
      render();
    } catch (error) {
      toast(error.message, true);
    }
  }

  return {
    load,
    status(state) {
      currentUser = state?.user ?? null;
      if (currentUser?.role === 'admin') {
        section.hidden = false;
        if (!loaded) load();
      } else {
        section.hidden = true;
        invitesSection.hidden = true;
        $('#user-pairing-panel').hidden = true;
        $('#user-invite-panel').hidden = true;
      }
    },
    reset() {
      users = [];
      invites = [];
      currentUser = null;
      loaded = false;
      boxRuntime = null;
      tenantBox = null;
      boxSummary = null;
      modelProfiles = [];
      defaultModelProfileId = null;
      section.hidden = true;
      invitesSection.hidden = true;
      const modeCard = $('#tenant-box-mode-card');
      if (modeCard) modeCard.hidden = true;
      const runtimeHint = $('#user-box-runtime-hint');
      if (runtimeHint) {
        runtimeHint.replaceChildren();
        runtimeHint.classList.remove('is-warn', 'is-neutral');
        delete runtimeHint.dataset.tone;
        runtimeHint.hidden = true;
      }
      $('#user-pairing-panel').hidden = true;
      $('#user-invite-panel').hidden = true;
    },
  };
}
