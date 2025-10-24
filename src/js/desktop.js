(function (PLUGIN_ID) {
  'use strict';

  const DEFAULT_BASE_URL = 'https://api.dify.ai';
  const DEFAULT_SYSTEM_PROMPT = 'あなたは kintone レコードの文脈を理解するアシスタントです。ユーザー入力に基づいて丁寧に回答してください。';
  const STREAM_CONTAINER_ID = 'dify-chat-messages-plugin-stream-container';
  const CHAT_MESSAGES_PATH = '/v1/chat-messages';
  let conversationId = null;

  function sanitizeBaseUrl(url) {
    const raw = typeof url === 'string' && url.trim().length > 0 ? url.trim() : DEFAULT_BASE_URL;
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

  function ensureReactStream(container) {
    if (!container) {
      return null;
    }

    try {
      if (typeof window === 'undefined' || !window.React || !window.ReactDOM) {
        console.warn('React/ReactDOM が読み込まれていないため、フォールバック表示を使用します');
        return createFallbackStream(container);
      }

      let existing = container.querySelector(`#${STREAM_CONTAINER_ID}`);
      if (!existing) {
        existing = document.createElement('div');
        existing.id = STREAM_CONTAINER_ID;
        container.appendChild(existing);
      }

      const controllerRef = { current: null };

      function StreamViewer(props) {
        const React = window.React;
        const _a = React.useState('');
        const text = _a[0];
        const setText = _a[1];

        React.useEffect(function () {
          if (props && typeof props.register === 'function') {
            props.register({
              reset: function () { setText(''); },
              append: function (part) {
                setText(function (prev) { return `${prev}${String(part)}`; });
              },
              setError: function (msg) {
                setText(function (prev) {
                  const prefix = prev ? `${prev}\n` : '';
                  return `${prefix}${String(msg)}`;
                });
              }
            });
          }
        }, []);

        return React.createElement('div', {
          className: 'dify-chat-messages-plugin-stream-viewer'
        }, text);
      }

      window.ReactDOM.render(
        window.React.createElement(StreamViewer, {
          register: function (ctrl) {
            controllerRef.current = ctrl;
          }
        }),
        existing
      );

      return {
        reset: function () {
          if (controllerRef.current) {
            controllerRef.current.reset();
          }
        },
        append: function (part) {
          if (controllerRef.current) {
            controllerRef.current.append(part);
          }
        },
        setError: function (msg) {
          if (controllerRef.current) {
            controllerRef.current.setError(msg);
          }
        }
      };
    } catch (error) {
      console.warn('React ストリーム UI の初期化に失敗しました:', error);
      return createFallbackStream(container);
    }
  }

  function createFallbackStream(container) {
    const fallbackId = `${STREAM_CONTAINER_ID}-fallback`;
    let element = container.querySelector(`#${fallbackId}`);
    if (!element) {
      element = document.createElement('pre');
      element.id = fallbackId;
      element.className = 'dify-chat-messages-plugin-stream-viewer';
      container.appendChild(element);
    }

    return {
      reset: function () { element.textContent = ''; },
      append: function (part) {
        const current = element.textContent || '';
        element.textContent = `${current}${String(part)}`;
      },
      setError: function (msg) {
        const prefix = element.textContent ? '\n' : '';
        element.textContent += `${prefix}${String(msg)}`;
      }
    };
  }

  function simulateStreaming(text, append) {
    const chunkSize = 50;
    let index = 0;

    function tick() {
      if (index >= text.length) {
        return;
      }
      const chunk = text.slice(index, index + chunkSize);
      append(chunk);
      index += chunkSize;
      setTimeout(tick, 35);
    }

    tick();
  }

  function buildPayload(query, systemPrompt) {
    const payload = {
      inputs: {},
      query: query,
      response_mode: 'blocking',
      conversation_id: conversationId,
      user: 'unknown-user'
    };

    if (typeof kintone !== 'undefined' && kintone.getLoginUser) {
      const loginUser = kintone.getLoginUser();
      if (loginUser && loginUser.code) {
        payload.user = loginUser.code;
      }
    }

    if (systemPrompt) {
      payload.inputs.system_prompt = systemPrompt;
    }

    return payload;
  }

  function handleError(streamUI, error) {
    let message = 'Dify の呼び出しに失敗しました。';
    if (error && typeof error === 'object') {
      if (error.status) {
        message = `${message}\nステータス: ${error.status}`;
        if (error.status === 401 || error.status === 403) {
          message = `${message}\nDify API キーが正しく設定されているか確認してください。`;
        }
      }
      if (error.body) {
        message = `${message}\n詳細: ${error.body}`;
      }
      if (error.message && !error.body) {
        message = `${message}\n${error.message}`;
      }
    }

    if (streamUI && typeof streamUI.setError === 'function') {
      streamUI.setError(message);
    } else {
      alert(message);
    }
  }

  kintone.events.on('app.record.detail.show', function (event) {
    conversationId = null;

    const config = kintone.plugin.app.getConfig(PLUGIN_ID) || {};
    const baseUrl = sanitizeBaseUrl(config.difyBaseUrl || DEFAULT_BASE_URL);
    const systemPrompt = config.systemPrompt || DEFAULT_SYSTEM_PROMPT;
    const chatMessagesUrl = buildChatMessagesUrl(baseUrl);

    const headerSpace = kintone.app.record.getHeaderMenuSpaceElement();
    if (!headerSpace) {
      console.warn('ヘッダーメニュースペースが取得できませんでした');
      return event;
    }

    const existingPanel = headerSpace.querySelector('.dify-chat-messages-plugin-panel');
    if (existingPanel) {
      existingPanel.remove();
    }

    const panel = document.createElement('div');
    panel.className = 'dify-chat-messages-plugin-panel';

    const formRow = document.createElement('div');
    formRow.className = 'dify-chat-messages-plugin-form';

    const input = document.createElement('textarea');
    input.className = 'dify-chat-messages-plugin-input';
    input.rows = 2;
    input.placeholder = 'Dify へ送信するメッセージを入力してください。';

    const button = document.createElement('button');
    button.type = 'button';
    button.className = 'dify-chat-messages-plugin-button';
    button.textContent = 'Difyへ送信';

    formRow.appendChild(input);
    formRow.appendChild(button);

    panel.appendChild(formRow);
    headerSpace.appendChild(panel);

    const streamUI = ensureReactStream(panel);

    let isRunning = false;

    function setRunningState(running) {
      isRunning = running;
      button.disabled = running;
      input.disabled = running;
      button.textContent = running ? '送信中...' : 'Difyへ送信';
    }

    function triggerSend() {
      if (isRunning) {
        return;
      }

      const query = (input.value || '').trim();
      if (!query) {
        alert('送信するメッセージを入力してください。');
        return;
      }

      if (streamUI && typeof streamUI.reset === 'function') {
        streamUI.reset();
      }

      setRunningState(true);

      const payload = buildPayload(query, systemPrompt);
      const headers = {
        'Content-Type': 'application/json'
      };

      kintone.plugin.app.proxy(
        PLUGIN_ID,
        chatMessagesUrl,
        'POST',
        headers,
        JSON.stringify(payload)
      ).then(function (resp) {
        const body = resp[0];
        const status = resp[1];
        if (status !== 200) {
          throw { status: status, body: body };
        }

        let parsed;
        try {
          parsed = JSON.parse(body);
        } catch (parseError) {
          throw { status: status, body: body, message: 'Dify からの応答を JSON として解析できませんでした。' };
        }

        if (parsed && parsed.conversation_id) {
          conversationId = parsed.conversation_id;
        }

        let answer = '';
        if (parsed && typeof parsed.answer === 'string') {
          answer = parsed.answer;
        } else if (parsed && parsed.outputs && typeof parsed.outputs.text === 'string') {
          answer = parsed.outputs.text;
        }

        if (!answer) {
          answer = 'Dify から応答が返されませんでした。';
        }

        if (streamUI && typeof streamUI.append === 'function') {
          simulateStreaming(answer, streamUI.append);
        }
      }).catch(function (error) {
        handleError(streamUI, error);
      }).finally(function () {
        setRunningState(false);
      });
    }

    button.addEventListener('click', function () {
      triggerSend();
    });

    input.addEventListener('keydown', function (event) {
      const isMac = navigator.platform ? /mac/i.test(navigator.platform) : false;
      const modifierPressed = isMac ? event.metaKey : event.ctrlKey;
      if (modifierPressed && event.key === 'Enter') {
        event.preventDefault();
        triggerSend();
      }
    });

    return event;
  });

})(kintone.$PLUGIN_ID);
