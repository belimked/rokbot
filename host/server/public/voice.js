import { $, all, badge, button, node, item, empty, iconButton, dialog as wireDialog } from './ui.js';
import { icon } from './icons.js';
import { t, html, locale } from './i18n.js';
import { clientId } from './ids.js';

export function createVoiceEditor({ api, toast, busy }) {
  const form = $('#voice-form'), fields = form.elements, buttonEl = form.querySelector('[type=submit]');
  const error = $('#voice-error'), preview = $('#voice-preview'), player = $('#voice-audio');
  const previewNow = $('#voice-preview-now'), previewLabel = $('#voice-preview-label'), previewStop = $('#voice-preview-stop');
  const previewHint = $('#voice-preview-hint'), stateLabel = $('#voice-state'), actionsBar = $('.voice-actions', form);
  let loaded = false, saved, audioUrl, dirty = false, catalogPage = 0, asrConfigured = false;
  const library = $('#voice-library'), libraryLoad = $('#voice-library-load'), libraryNext = $('#voice-library-next');
  const candidatesRoot = $('#voice-candidates');
  let candidates = [];
  const catalogNames = new Map(); // 「读取音色」搜索结果：音色 ID → 名称
  const previewState = { key: null, label: '', loading: false, playing: false, sampleRate: null, abort: null, runId: 0 };

  $('#voice-library-language').value = locale.startsWith('zh') ? 'zh' : 'en';
  $('#voice-preview-text').value = t('你好，我们可以开始语音聊天了。');

  function errorText(value) {
    const messages = {
      'Voice chat is not configured': '请启用语音通话', 'Voice endpoint is required': '请输入接口地址',
      'Invalid voice endpoint': '语音接口地址无效',
      'Fish Audio API key is required': '请输入 Fish Audio API Key',
      'Choose a Fish voice or enter a reference ID': '请选择音色或填写音色 ID',
      'Could not load voice library': '无法读取音色，可手动填写音色 ID',
      'A Fish speech key with the same service origin is required': '请先保存同服务的 Fish 识别密钥',
      'Speech API key reuse requires Fish Audio': '仅 Fish Audio 支持复用识别服务 API Key',
      'Voice model is required': '请输入语音模型', 'Voice is required': '请输入音色',
      'Voice speed must be 0.5–2': '语速必须在 0.5 到 2 之间',
      'Invalid voice latency': '语音延迟配置无效',
      'Voice timeout must be 1000–120000 ms': '语音超时必须在 1000 到 120000 毫秒之间',
      'Unknown voice provider': '不支持的语音合成服务',
      'Invalid voice selection': '自动选音色配置无效',
      'Invalid automatic voice selection value': '自动选音色开关值无效',
      'Too many voice candidates': '候选音色数量过多',
      'Invalid voice candidate': '候选音色格式无效',
      'Invalid voice candidate ID': '候选音色 ID 无效或重复',
      'Invalid voice candidate name': '请输入有效的候选音色名称',
      'Voice candidate does not match its provider': '候选音色与所选合成服务不匹配',
      'Invalid voice candidate keywords': '候选音色关键词无效或过多',
      'Invalid voice candidate languages': '候选音色语言代码无效（请填写如 zh、en）',
      'Voice service API credit is insufficient': '语音服务额度不足',
      'Voice service rejected the API key': '语音服务拒绝了 API Key',
      'Voice synthesis timed out': '语音合成超时', 'Could not reach the voice service': '无法连接语音服务',
      'Voice synthesis is busy; try again': '语音合成繁忙，请稍后重试',
      'Voice service did not return playable audio': '语音服务未返回可播放音频',
      'Voice service returned invalid WAV audio': '语音服务返回的 WAV 音频无效',
    };
    return t(messages[value] ?? value);
  }

  function currentDefaultVoice() {
    return (fields.provider.value === 'fish' ? fields.referenceId.value : fields.voice.value).trim();
  }

  function isServiceDirty() {
    if (!loaded || !saved) return false;
    const savedKeySource = saved.tts?.apiKeySource || 'own';
    const currentKeySource = fields.provider.value === 'fish' && fields.reuseKey.checked ? 'speech' : 'own';
    return (
      fields.enabled.checked !== Boolean(saved.enabled) ||
      fields.provider.value !== (saved.tts?.provider || 'fish') ||
      fields.endpoint.value.trim() !== (saved.tts?.endpoint || '') ||
      fields.model.value.trim() !== (saved.tts?.model || '') ||
      currentKeySource !== savedKeySource ||
      fields.apiKey.value.trim().length > 0 ||
      fields.clearApiKey.checked
    );
  }

  function canPreview() {
    return Boolean(loaded && saved?.enabled && !isServiceDirty());
  }

  function updateGuide() {
    const s1 = $('#voice-guide-1-status'), s2 = $('#voice-guide-2-status'), s3 = $('#voice-guide-3-status');
    if (s1) {
      s1.textContent = t(asrConfigured ? '已启用' : '未启用');
      s1.dataset.tone = asrConfigured ? 'success' : 'warn';
    }
    if (s2) {
      if (!loaded) { s2.textContent = t('读取中'); s2.dataset.tone = ''; }
      else if (dirty || isServiceDirty()) { s2.textContent = t('待保存'); s2.dataset.tone = 'warn'; }
      else if (saved?.enabled) { s2.textContent = t('已保存'); s2.dataset.tone = 'success'; }
      else { s2.textContent = t('未启用'); s2.dataset.tone = ''; }
    }
    if (s3) {
      const ready = canPreview();
      s3.textContent = t(ready ? '可试听' : '待启用');
      s3.dataset.tone = ready ? 'success' : '';
    }
    if (stateLabel) {
      stateLabel.textContent = !loaded ? '' : dirty ? t('有未保存的修改') : saved?.enabled ? t('语音通话已启用') : t('语音通话已停用');
    }
    actionsBar?.classList.toggle('is-dirty', dirty);
    const asrStatus = $('#voice-asr-status');
    if (asrStatus) asrStatus.textContent = asrConfigured ? t('使用上方识别服务') : t('请先启用识别服务');
  }

  function setButtonIconLabel(btn, iconName, text) {
    btn.innerHTML = icon(iconName);
    btn.append(text);
  }

  function syncPreviewUi() {
    const ready = canPreview();
    const defaultActive = previewState.key === 'default' && (previewState.loading || previewState.playing);
    preview.disabled = defaultActive ? false : !ready || !currentDefaultVoice();
    preview.textContent = defaultActive
      ? t(previewState.loading ? '生成中…' : '停止试听')
      : t('试听默认音色');

    const active = previewState.loading || previewState.playing;
    const hasAudio = Boolean(audioUrl);
    previewNow.hidden = !active && !hasAudio;
    if (active || hasAudio) {
      previewNow.dataset.tone = active ? 'accent' : '';
      previewLabel.dataset.tone = active ? 'accent' : '';
      if (previewState.loading) {
        previewLabel.textContent = t('正在合成：{0}', previewState.label);
      } else {
        const prefix = active ? '正在试听' : '上次试听';
        if (previewState.sampleRate) {
          const khz = new Intl.NumberFormat(locale, { maximumFractionDigits: 1 }).format(previewState.sampleRate / 1000);
          previewLabel.textContent = t(`${prefix}：{0}（{1} kHz）`, previewState.label, khz);
        } else {
          previewLabel.textContent = t(`${prefix}：{0}`, previewState.label);
        }
      }
    }

    if (!loaded) previewHint.hidden = true;
    else if (!saved?.enabled) {
      previewHint.textContent = t('请先开启「启用语音通话」，填写服务与默认音色并点击「保存」，即可试听。');
      previewHint.hidden = false;
    } else if (isServiceDirty()) {
      previewHint.textContent = t('合成服务连接设置已修改，请先点击底部「保存」后再试听。');
      previewHint.hidden = false;
    } else if (!currentDefaultVoice()) {
      previewHint.textContent = t('请先填写默认音色，或直接点击下方候选音色的播放按钮试听。');
      previewHint.hidden = false;
    } else {
      previewHint.hidden = true;
    }

    for (const row of all('[data-candidate-id]', candidatesRoot)) {
      const id = row.dataset.candidateId;
      const entry = candidates.find(item => item.id === id);
      const isThis = previewState.key === `candidate:${id}` && active;
      row.classList.toggle('is-playing', isThis);
      const btn = $('[data-candidate-preview]', row);
      if (btn && entry) {
        const providerOk = entry.provider === saved?.tts?.provider;
        setButtonIconLabel(btn, isThis ? 'stop' : 'play', t(isThis ? (previewState.loading ? '生成中…' : '停止') : '试听'));
        btn.disabled = isThis ? false : !ready || !providerOk;
        btn.title = !ready ? t('请先启用并保存合成服务') : !providerOk ? t('候选音色与当前已保存的合成服务不匹配') : t('试听此音色');
      }
    }

    const dialogBtn = $('#candidate-dialog-preview');
    if (dialogBtn) {
      const dialog = dialogBtn.closest('dialog');
      const dialogForm = $('form', dialog);
      const dProvider = dialogForm.elements.provider.value;
      const dVoice = (dProvider === 'fish' ? dialogForm.elements.referenceId.value : dialogForm.elements.voice.value).trim();
      const isThis = previewState.key === 'dialog' && active;
      const providerOk = dProvider === saved?.tts?.provider;
      setButtonIconLabel(dialogBtn, isThis ? 'stop' : 'play', t(isThis ? (previewState.loading ? '生成中…' : '停止') : '试听'));
      dialogBtn.disabled = isThis ? false : !ready || !providerOk || !dVoice;
    }
  }

  function controls() {
    const fish = fields.provider.value === 'fish';
    $('#voice-reference-row').hidden = !fish; $('#voice-name-row').hidden = fish;
    $('#voice-library-row').hidden = !fish;
    fields.referenceId.required = fish && fields.enabled.checked;
    $('#voice-reuse-row').hidden = !fish;
    $('#voice-key-row').hidden = fish && fields.reuseKey.checked;
    $('#voice-clear-row').hidden = $('#voice-key-row').hidden || !saved?.tts?.hasApiKey;
    $('#voice-candidate-add').disabled = !loaded;
    buttonEl.disabled = !loaded;
    updateGuide();
    syncPreviewUi();
  }

  function render(value) {
    saved = value; loaded = true; dirty = false; form.reset();
    asrConfigured = Boolean(value.asr?.configured);
    $('#voice-preview-text').value = t('你好，我们可以开始语音聊天了。');
    fields.enabled.checked = Boolean(value.enabled);
    for (const name of ['provider', 'endpoint', 'model', 'referenceId', 'voice']) fields[name].value = value.tts?.[name] ?? '';
    fields.speed.value = String(value.tts?.speed ?? 1);
    fields.reuseKey.checked = value.tts?.apiKeySource === 'speech';
    fields.selectionEnabled.checked = value.selection?.enabled !== false;
    candidates = structuredClone(value.selection?.candidates ?? []);
    fields.apiKey.placeholder = t(value.tts?.hasApiKey ? '已保存，留空保留' : '输入 API Key');
    error.hidden = true; renderCandidates(); controls();
  }

  function candidateVoice(entry) { return entry.provider === 'fish' ? entry.referenceId : entry.voice; }
  function candidateMeta(entry) {
    const details = [entry.provider === 'fish' ? 'Fish Audio' : t('OpenAI 兼容')];
    if (entry.languages?.length) details.push(entry.languages.join(', '));
    if (entry.keywords?.length) details.push(t('关键词：{0}', entry.keywords.join('、')));
    return details.join(' · ');
  }

  function renderCandidates() {
    candidatesRoot.replaceChildren();
    if (!candidates.length) {
      candidatesRoot.append(empty(t('还没有候选音色'), t('添加候选音色后，Host 会按 Bot 的名称、标题和说明匹配；没有匹配时使用默认音色。')));
      syncPreviewUi();
      return;
    }
    const activeProvider = fields.provider.value;
    const defaultVoice = currentDefaultVoice();
    for (const entry of candidates) {
      const voiceVal = candidateVoice(entry);
      const isProviderMatch = entry.provider === activeProvider;
      const isDefault = isProviderMatch && Boolean(defaultVoice) && voiceVal === defaultVoice;
      const badges = [node('span', 'badge', voiceVal)];
      if (isDefault) badges.push(badge(t('默认'), 'accent'));
      if (!isProviderMatch) badges.push(badge(t('服务不匹配'), 'warn'));

      const previewBtn = button(t('试听'), {
        size: 'sm',
        iconName: 'play',
        onClick: () => void startPreview({
          key: `candidate:${entry.id}`,
          label: entry.name,
          provider: entry.provider,
          voice: entry.voice,
          referenceId: entry.referenceId,
        }),
      });
      previewBtn.classList.add('voice-preview-btn');
      previewBtn.dataset.candidatePreview = entry.id;

      const actions = [previewBtn];
      if (isProviderMatch && !isDefault) {
        actions.push(button(t('设为默认'), {
          size: 'sm',
          onClick: () => {
            if (activeProvider === 'fish') fields.referenceId.value = entry.referenceId;
            else fields.voice.value = entry.voice;
            dirty = true;
            renderCandidates();
            controls();
            toast(t('已将「{0}」设为默认音色，请记得保存', entry.name));
          },
        }));
      }
      actions.push(
        iconButton('edit', t('编辑'), () => showCandidate(entry)),
        iconButton('close', t('删除'), () => {
          if (previewState.key === `candidate:${entry.id}`) stopPreview();
          candidates = candidates.filter(candidate => candidate.id !== entry.id);
          dirty = true;
          renderCandidates();
          controls();
        }),
      );

      const row = item({ icon: 'voice', title: entry.name, badges, meta: [candidateMeta(entry)], actions });
      row.dataset.candidateId = entry.id;
      candidatesRoot.append(row);
    }
    syncPreviewUi();
  }

  function showCandidate(entry) {
    const current = entry ? structuredClone(entry) : { id: clientId('voice'), name: '', provider: fields.provider.value,
      referenceId: '', voice: '', keywords: [], languages: [] };
    if (!entry) {
      // 新建候选音色时默认带上当前默认音色 ID；该 ID 来自「读取音色」搜索结果时一并带上名称。
      const fish = fields.provider.value === 'fish';
      const defaultVoice = (fish ? fields.referenceId.value : fields.voice.value).trim();
      if (fish) current.referenceId = defaultVoice; else current.voice = defaultVoice;
      const searched = fish ? catalogNames.get(defaultVoice) : undefined;
      if (searched) current.name = searched;
    }
    const dialog = document.createElement('dialog'); dialog.className = 'dialog';
    const providerOptions = '<option value="fish">Fish Audio</option><option value="openai">OpenAI 兼容</option>';
    dialog.innerHTML = html(`<form><div class="dialog-head"><h2>${entry ? '编辑候选音色' : '添加候选音色'}</h2><button type="button" data-close class="icon-btn" aria-label="关闭">${iconButton('close', t('关闭')).innerHTML}</button></div>
      <div class="dialog-body"><label class="field">名称<input name="name" maxlength="120" required /></label>
      <label class="field">合成服务<select name="provider">${providerOptions}</select></label>
      <label id="candidate-reference" class="field">音色 ID<input name="referenceId" maxlength="200" /></label>
      <label id="candidate-voice" class="field">音色<input name="voice" maxlength="200" /></label>
      <label class="field">关键词<input name="keywords" maxlength="1000" placeholder="用逗号或顿号分隔，例如：研究、分析、research" /></label>
      <label class="field">语言（可选）<input name="languages" maxlength="160" placeholder="用逗号或顿号分隔，例如：zh、en" /></label>
      <p class="hint">仅按 Bot 的名称、标题和说明匹配；关键词不命中时保留默认音色。</p>
      <p class="error" data-candidate-error role="alert" hidden></p></div>
      <div class="dialog-foot"><button id="candidate-dialog-preview" type="button" class="btn dialog-foot-start">${icon('play')}试听</button><button type="button" data-close class="btn">取消</button><button type="submit" class="btn btn-primary">保存</button></div></form>`);
    $('[data-panel=speech]').append(dialog);
    const candidateForm = $('form', dialog), candidateFields = candidateForm.elements;
    const candidateError = $('[data-candidate-error]', dialog);
    for (const name of ['name', 'provider', 'referenceId', 'voice']) candidateFields[name].value = current[name] ?? '';
    candidateFields.keywords.value = (current.keywords ?? []).join(', '); candidateFields.languages.value = (current.languages ?? []).join(', ');
    const showProviderFields = () => {
      $('#candidate-reference', dialog).hidden = candidateFields.provider.value !== 'fish';
      $('#candidate-voice', dialog).hidden = candidateFields.provider.value === 'fish';
      syncPreviewUi();
    };
    candidateFields.provider.onchange = showProviderFields; showProviderFields();
    candidateForm.addEventListener('input', () => { candidateError.hidden = true; syncPreviewUi(); });
    $('#candidate-dialog-preview', dialog).addEventListener('click', () => {
      const provider = candidateFields.provider.value;
      void startPreview({
        key: 'dialog',
        label: candidateFields.name.value.trim() || t('候选音色'),
        provider,
        voice: candidateFields.voice.value.trim(),
        referenceId: candidateFields.referenceId.value.trim(),
        errorTarget: candidateError,
      });
    });
    wireDialog(dialog);
    dialog.addEventListener('close', () => {
      if (previewState.key === 'dialog') stopPreview();
      dialog.remove();
    }, { once: true });
    candidateForm.onsubmit = event => {
      event.preventDefault();
      candidateError.hidden = true;
      const split = value => value.split(/[,，、;；]/).map(item => item.trim()).filter(Boolean);
      const provider = candidateFields.provider.value;
      const next = { id: current.id, name: candidateFields.name.value.trim(), provider,
        referenceId: provider === 'fish' ? candidateFields.referenceId.value.trim() : '',
        voice: provider === 'openai' ? candidateFields.voice.value.trim() : '',
        keywords: split(candidateFields.keywords.value), languages: split(candidateFields.languages.value) };
      if (!next.name || !next.keywords.length || (next.provider === 'fish' ? !next.referenceId : !next.voice)) {
        candidateError.textContent = t('请填写名称、至少一个关键词，以及对应服务的音色。'); candidateError.hidden = false; return;
      }
      candidates = [...candidates.filter(candidate => candidate.id !== next.id), next]; dirty = true; renderCandidates(); controls(); dialog.close();
    };
    dialog.showModal(); candidateFields.name.focus();
  }

  function clearAudio() { player.pause(); player.removeAttribute('src'); player.hidden = true; if (audioUrl) URL.revokeObjectURL(audioUrl); audioUrl = null; }

  function stopPreview() {
    previewState.runId++;
    previewState.abort?.abort();
    previewState.abort = null;
    previewState.key = null;
    previewState.label = '';
    previewState.loading = false;
    previewState.playing = false;
    previewState.sampleRate = null;
    clearAudio();
    syncPreviewUi();
  }

  async function wavSampleRate(blob) {
    if (!blob || blob.size < 28) return null;
    const buffer = await blob.slice(0, 28).arrayBuffer();
    const bytes = new Uint8Array(buffer);
    if (String.fromCharCode(...bytes.subarray(0, 4)) !== 'RIFF' || String.fromCharCode(...bytes.subarray(8, 12)) !== 'WAVE') return null;
    const rate = new DataView(buffer).getUint32(24, true);
    return rate >= 8000 && rate <= 192_000 ? rate : null;
  }

  async function startPreview({ key, label, provider, voice, referenceId, errorTarget = error }) {
    if (previewState.key === key && (previewState.loading || previewState.playing)) {
      stopPreview();
      return;
    }
    const text = $('#voice-preview-text').value.trim();
    if (!text) {
      errorTarget.textContent = t('请输入试听文字');
      errorTarget.hidden = false;
      $('#voice-preview-text').focus();
      return;
    }
    stopPreview();
    const runId = ++previewState.runId;
    const abort = new AbortController();
    previewState.key = key;
    previewState.label = label;
    previewState.loading = true;
    previewState.playing = false;
    previewState.sampleRate = null;
    previewState.abort = abort;
    error.hidden = true;
    if (errorTarget !== error) errorTarget.hidden = true;
    syncPreviewUi();
    try {
      const body = { text, provider, speed: Number(fields.speed.value) || 1 };
      if (provider === 'fish') body.referenceId = referenceId;
      else body.voice = voice;
      const audio = await api('/admin/api/voice/test', { method: 'POST', binary: true, signal: abort.signal, body });
      if (runId !== previewState.runId) return;
      const sampleRate = await wavSampleRate(audio).catch(() => null);
      if (runId !== previewState.runId) return;
      audioUrl = URL.createObjectURL(audio);
      player.src = audioUrl;
      player.hidden = false;
      previewState.loading = false;
      previewState.playing = true;
      previewState.sampleRate = sampleRate;
      syncPreviewUi();
      await player.play().catch(() => {});
    } catch (e) {
      if (runId !== previewState.runId || e.name === 'AbortError') return;
      stopPreview();
      errorTarget.textContent = errorText(e.message);
      errorTarget.hidden = false;
      errorTarget.scrollIntoView?.({ block: 'nearest' });
    }
  }

  player.addEventListener('ended', () => {
    if (!previewState.loading && previewState.playing) {
      previewState.playing = false;
      syncPreviewUi();
    }
  });
  player.addEventListener('pause', () => {
    if (!previewState.loading && previewState.playing) {
      previewState.playing = false;
      syncPreviewUi();
    }
  });
  player.addEventListener('play', () => {
    if (previewState.key && !previewState.loading && !previewState.playing) {
      previewState.playing = true;
      syncPreviewUi();
    }
  });
  previewStop.addEventListener('click', stopPreview);

  async function load() {
    if (loaded) return;
    try { render(await api('/admin/api/voice')); }
    catch (e) { error.textContent = errorText(e.message); error.hidden = false; }
  }

  fields.provider.addEventListener('change', () => {
    fields.endpoint.value = fields.provider.value === 'fish' ? 'https://api.fish.audio/v1/tts' : '';
    fields.model.value = ''; fields.voice.value = ''; fields.referenceId.value = ''; fields.apiKey.value = '';
    fields.reuseKey.checked = false; renderCandidates(); controls();
  });
  fields.reuseKey.addEventListener('change', controls);
  const dirtyInput = event => {
    if (['voice-preview-text', 'voice-library-search', 'voice-library-language', 'voice-library'].includes(event.target.id)) return;
    dirty = true;
    if (['referenceId', 'voice'].includes(event.target.name)) renderCandidates();
    controls();
  };
  form.addEventListener('input', dirtyInput);
  form.addEventListener('change', dirtyInput);

  async function loadVoices(page) {
    error.hidden = true;
    try {
      const data = await api('/admin/api/voice/voices', { method: 'POST', body: {
        page, language: $('#voice-library-language').value, title: $('#voice-library-search').value.trim(),
        tts: { endpoint: fields.endpoint.value.trim(), apiKey: fields.apiKey.value.trim(),
          apiKeySource: fields.reuseKey.checked ? 'speech' : 'own', clearApiKey: fields.clearApiKey.checked },
      } });
      catalogPage = data.page;
      for (const voice of data.voices) catalogNames.set(voice.id, voice.name);
      library.replaceChildren(new Option(t('选择音色'), ''), ...data.voices.map(voice => new Option(voice.name, voice.id)));
      library.value = fields.referenceId.value;
      $('#voice-library-results').hidden = false; libraryNext.hidden = !data.hasMore;
    } catch (e) { error.textContent = errorText(e.message); error.hidden = false; }
  }
  libraryLoad.addEventListener('click', () => void busy(libraryLoad, () => loadVoices(1)));
  libraryNext.addEventListener('click', () => void busy(libraryNext, () => loadVoices(catalogPage + 1)));
  library.addEventListener('change', () => {
    if (!library.value) return;
    fields.referenceId.value = library.value; dirty = true; renderCandidates(); controls();
  });
  $('#voice-candidate-add').addEventListener('click', () => showCandidate());

  form.addEventListener('submit', event => {
    event.preventDefault();
    void busy(buttonEl, async () => {
      try {
        const tts = Object.fromEntries(['provider', 'endpoint', 'model', 'referenceId', 'voice', 'apiKey'].map(name => [name, fields[name].value.trim()]));
        Object.assign(tts, { speed: Number(fields.speed.value), apiKeySource: fields.provider.value === 'fish' && fields.reuseKey.checked ? 'speech' : 'own', clearApiKey: fields.clearApiKey.checked });
        render(await api('/admin/api/voice', { method: 'PUT', body: { enabled: fields.enabled.checked, tts,
          selection: { enabled: fields.selectionEnabled.checked, candidates } } }));
        toast(t('配置已保存')); stopPreview();
      } catch (e) { error.textContent = errorText(e.message); error.hidden = false; }
    });
  });

  preview.addEventListener('click', () => {
    const provider = fields.provider.value;
    void startPreview({
      key: 'default',
      label: t('默认音色'),
      provider,
      voice: fields.voice.value.trim(),
      referenceId: fields.referenceId.value.trim(),
    });
  });

  return {
    load,
    setAsrConfigured(value) { asrConfigured = Boolean(value); updateGuide(); },
    reset() {
      loaded = false; saved = undefined; dirty = false; asrConfigured = false; candidates = []; catalogNames.clear();
      stopPreview(); form.reset(); candidatesRoot.replaceChildren(); controls();
    },
  };
}
