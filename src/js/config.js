(function(PLUGIN_ID) {
  'use strict';

  const DEFAULT_BASE_URL = 'https://api.dify.ai';
  const CHAT_MESSAGES_PATH = '/v1/chat-messages';
  const CONFIG = kintone.plugin.app.getConfig(PLUGIN_ID) || {};

  function getElement(id) {
    return document.getElementById(id);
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

  async function loadExistingApiKey(baseUrl) {
    const apiKeyEl = getElement('difyApiKey');
    if (!apiKeyEl) {
      return;
    }

    const proxyUrl = buildChatMessagesUrl(baseUrl);
    try {
      const config = await getProxyConfig(proxyUrl, 'POST');
      if (config && config.headers && typeof config.headers.Authorization === 'string') {
        apiKeyEl.value = config.headers.Authorization.replace(/^Bearer\s+/i, '');
        return;
      }
    } catch (error) {
      console.warn('既存の Dify API キー取得に失敗しました。', error);
    }
    apiKeyEl.value = '';
  }

  function setDefault() {
    const baseUrlEl = getElement('difyBaseUrl');
    const apiKeyEl = getElement('difyApiKey');
    const systemPromptEl = getElement('systemPrompt');

    if (baseUrlEl) {
      const storedBase = sanitizeBaseUrl(CONFIG.difyBaseUrl || DEFAULT_BASE_URL);
      baseUrlEl.value = storedBase;
      loadExistingApiKey(storedBase);
      baseUrlEl.addEventListener('change', function() {
        const currentRaw = baseUrlEl.value;
        const currentSanitized = sanitizeBaseUrl(currentRaw);
        loadExistingApiKey(currentSanitized);
      });
    }
    if (systemPromptEl) {
      systemPromptEl.value = CONFIG.systemPrompt || '';
    }
  }

  function validateInput(baseUrlInput, apiKey) {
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

    if (!apiKey) {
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

    const errors = validateInput(baseUrlRaw, apiKey);
    if (errors.length > 0) {
      alert(errors.join('\n'));
      return;
    }

    const proxyUrl = buildChatMessagesUrl(sanitizedBaseUrl);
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

    const config = {
      difyBaseUrl: sanitizedBaseUrl,
      systemPrompt: systemPrompt
    };

    kintone.plugin.app.setConfig(config, function() {
      alert('設定を保存しました。アプリを更新してください。');
      window.location.href = `/k/admin/app/${kintone.app.getId()}/plugin/`;
    });
  }

  setDefault();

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

})(kintone.$PLUGIN_ID);
