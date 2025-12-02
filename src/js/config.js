// where: src/js/config.js
// what: 設定画面ロジック（Difyチャットメッセージ連携）とAPIキーリセット処理
// why: Dify APIキーの安全な保存・リセットを実現し、設定整合性を保つ

(function(PLUGIN_ID) {
  'use strict';

  const DEFAULT_BASE_URL = 'https://api.dify.ai';
  const CHAT_MESSAGES_PATH = '/v1/chat-messages';
  const CONFIG = kintone.plugin.app.getConfig(PLUGIN_ID) || {};
  const storedHasSavedApiKey = CONFIG.hasSavedApiKey === 'true';
  let hasSavedApiKey = storedHasSavedApiKey;
  let apiKeyResetPending = false;

  function getElement(id) {
    return document.getElementById(id);
  }

  function updateApiKeyNote() {
    const noteEl = getElement('difyApiKeyNote');
    if (!noteEl) {
      return;
    }
    noteEl.style.display = hasSavedApiKey ? 'block' : 'none';
  }

  function sanitizeBaseUrl(url) {
    const raw = url && url.trim() ? url.trim() : DEFAULT_BASE_URL;
    try {
      const parsed = new URL(raw);
      return `${parsed.protocol}//${parsed.host}`;
    } catch (error) {
      return DEFAULT_BASE_URL;
    }
  }

  function buildChatMessagesUrl(baseUrl) {
    return `${sanitizeBaseUrl(baseUrl)}${CHAT_MESSAGES_PATH}`;
  }

  function getProxyConfig(url, method) {
    return new Promise((resolve, reject) => {
      kintone.plugin.app.getProxyConfig(
        url,
        method,
        (config) => resolve(config),
        (error) => reject(error)
      );
    });
  }

  function setProxyConfig(url, method, headers) {
    return new Promise((resolve, reject) => {
      kintone.plugin.app.setProxyConfig(
        url,
        method,
        headers,
        {},
        () => resolve(),
        (error) => reject(error)
      );
    });
  }

  async function detectSavedApiKey(baseUrl) {
    const proxyUrl = buildChatMessagesUrl(baseUrl);
    try {
      const config = await getProxyConfig(proxyUrl, 'POST');
      if (
        config &&
        config.headers &&
        typeof config.headers.Authorization === 'string' &&
        config.headers.Authorization.trim().length > 0
      ) {
        hasSavedApiKey = true;
        updateApiKeyNote();
      }
    } catch (error) {
      console.warn('既存の Dify API キー確認に失敗しました。', error);
    }
  }

  async function setDefault() {
    const baseUrlEl = getElement('difyBaseUrl');
    const apiKeyEl = getElement('difyApiKey');
    const systemPromptEl = getElement('systemPrompt');

    if (baseUrlEl) {
      const storedBase = sanitizeBaseUrl(CONFIG.difyBaseUrl || DEFAULT_BASE_URL);
      baseUrlEl.value = storedBase;
      if (!hasSavedApiKey) {
        await detectSavedApiKey(storedBase);
      }
      updateApiKeyNote();
      if (apiKeyEl) {
        apiKeyEl.value = '';
      }
      baseUrlEl.addEventListener('change', function() {
        const currentRaw = baseUrlEl.value;
        const currentSanitized = sanitizeBaseUrl(currentRaw);
        if (currentSanitized !== sanitizeBaseUrl(CONFIG.difyBaseUrl || DEFAULT_BASE_URL)) {
          hasSavedApiKey = false;
          apiKeyResetPending = false;
          updateApiKeyNote();
        }
      });
    } else {
      updateApiKeyNote();
    }
    if (systemPromptEl) {
      systemPromptEl.value = CONFIG.systemPrompt || '';
    }
  }

  function validateInput(options) {
    const {
      baseUrlInput,
      apiKey,
      hasSavedApiKey: savedFlag,
      baseUrlChanged,
      apiKeyResetPending: resetPending
    } = options;
    const errors = [];

    const candidate = baseUrlInput && baseUrlInput.trim() ? baseUrlInput.trim() : DEFAULT_BASE_URL;

    if (!candidate) {
      errors.push('Dify API ベース URL を入力してください。');
    } else {
      try {
        const parsed = new URL(candidate);
        if (!parsed.protocol || (parsed.protocol !== 'https:' && parsed.protocol !== 'http:')) {
          errors.push('Dify API ベース URL は http(s) で始まる必要があります。');
        }
        if (parsed.pathname && parsed.pathname !== '/') {
          errors.push('Dify API ベース URL にパスを含めることはできません。例: https://api.dify.ai');
        }
        if (parsed.search) {
          errors.push('Dify API ベース URL にクエリパラメーターは指定できません。');
        }
        if (parsed.hash) {
          errors.push('Dify API ベース URL にフラグメントは指定できません。');
        }
      } catch (e) {
        errors.push('Dify API ベース URL の形式が正しくありません。');
      }
    }

    const apiKeyRequired = baseUrlChanged || (!savedFlag && !resetPending);
    if (apiKeyRequired && !apiKey) {
      errors.push('Dify API キーを入力してください。');
    }

    return errors;
  }

  async function saveConfig() {
    const baseUrlEl = getElement('difyBaseUrl');
    const apiKeyEl = getElement('difyApiKey');
    const systemPromptEl = getElement('systemPrompt');

    const baseUrlRaw = baseUrlEl ? baseUrlEl.value : '';
    const sanitizedBaseUrl = sanitizeBaseUrl(baseUrlRaw);
    const apiKey = apiKeyEl ? apiKeyEl.value.trim() : '';
    const systemPrompt = systemPromptEl ? systemPromptEl.value : '';
    const baseUrlChanged = sanitizeBaseUrl(CONFIG.difyBaseUrl || DEFAULT_BASE_URL) !== sanitizedBaseUrl;

    const errors = validateInput({
      baseUrlInput: baseUrlRaw,
      apiKey,
      hasSavedApiKey,
      baseUrlChanged,
      apiKeyResetPending
    });
    if (errors.length > 0) {
      alert(errors.join('\n'));
      return;
    }

    const proxyUrl = buildChatMessagesUrl(sanitizedBaseUrl);
    const willUpdateApiKey = apiKey.length > 0;
    const willResetApiKey = apiKeyResetPending && apiKey.length === 0;

    if (willUpdateApiKey) {
      const headers = {
        Authorization: `Bearer ${apiKey}`,
        'Content-Type': 'application/json'
      };
      try {
        await setProxyConfig(proxyUrl, 'POST', headers);
      } catch (error) {
        console.error('プロキシ設定の保存に失敗しました。', error);
        alert('プロキシ設定の保存に失敗しました。ブラウザのコンソールを確認してください。');
        return;
      }
    } else if (willResetApiKey) {
      try {
        await setProxyConfig(proxyUrl, 'POST', {});
      } catch (error) {
        console.error('プロキシ設定のリセットに失敗しました。', error);
        alert('プロキシ設定のリセットに失敗しました。ブラウザのコンソールを確認してください。');
        return;
      }
    }

    const nextHasSavedApiKey = willUpdateApiKey ? true : willResetApiKey ? false : hasSavedApiKey;
    const config = {
      difyBaseUrl: sanitizedBaseUrl,
      systemPrompt: systemPrompt,
      hasSavedApiKey: nextHasSavedApiKey ? 'true' : 'false'
    };

    kintone.plugin.app.setConfig(config, function() {
      alert('設定を保存しました。アプリを更新してください。');
      window.location.href = `/k/admin/app/${kintone.app.getId()}/plugin/`;
    });
  }

  function handleResetApiKey() {
    const apiKeyEl = getElement('difyApiKey');
    if (!apiKeyEl) {
      return;
    }

    const shouldConfirm = hasSavedApiKey;
    if (shouldConfirm) {
      const message = '保存されている Dify API キーの情報を消去します。よろしいですか？';
      let confirmed = false;
      try {
        confirmed = window.confirm(message);
      } catch (error) {
        console.warn('確認ダイアログの表示に失敗しました。', error);
      }
      if (!confirmed) {
        return;
      }
    }

    hasSavedApiKey = false;
    apiKeyResetPending = true;
    apiKeyEl.value = '';
    updateApiKeyNote();
  }

  void setDefault();

  const submitBtn = getElement('plugin-submit');
  if (submitBtn) {
    submitBtn.addEventListener('click', function() {
      void saveConfig();
    });
  }

  const cancelBtn = getElement('plugin-cancel');
  if (cancelBtn) {
    cancelBtn.addEventListener('click', function() {
      window.location.href = `/k/admin/app/${kintone.app.getId()}/plugin/`;
    });
  }

  const resetBtn = getElement('difyApiKeyReset');
  if (resetBtn) {
    resetBtn.addEventListener('click', function() {
      handleResetApiKey();
    });
  }

})(kintone.$PLUGIN_ID);
