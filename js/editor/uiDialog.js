/**
 * In-app alert / confirm / prompt / toast for the map editor.
 * Replaces browser window.alert / confirm / prompt for desktop-ready UX.
 */

let toastTimer = 0;

function ensureNoticeDom() {
  let notice = document.getElementById('editor-notice');
  if (!notice) {
    notice = document.createElement('div');
    notice.id = 'editor-notice';
    notice.className = 'editor-notice';
    notice.hidden = true;
    notice.innerHTML =
      '<div class="editor-card editor-notice-card">' +
      '<h2 id="editor-notice-title" class="editor-notice-title" hidden></h2>' +
      '<p id="editor-notice-text"></p>' +
      '<label id="editor-notice-prompt-wrap" class="editor-notice-prompt" hidden>' +
      '<span id="editor-notice-prompt-label" class="editor-note">Value</span>' +
      '<input id="editor-notice-input" type="text" autocomplete="off" />' +
      '</label>' +
      '<div class="editor-notice-actions">' +
      '<button id="editor-notice-ok" type="button">OK</button>' +
      '<button id="editor-notice-cancel" type="button">Cancel</button>' +
      '</div></div>';
    document.body.appendChild(notice);
  }
  return notice;
}

function ensureToastDom() {
  let toast = document.getElementById('editor-toast');
  if (!toast) {
    toast = document.createElement('div');
    toast.id = 'editor-toast';
    toast.className = 'editor-toast';
    toast.hidden = true;
    document.body.appendChild(toast);
  }
  return toast;
}

/**
 * @param {object} opts
 * @param {string} opts.message
 * @param {'alert'|'confirm'|'prompt'} [opts.mode]
 * @param {string} [opts.title]
 * @param {string} [opts.okLabel]
 * @param {string} [opts.cancelLabel]
 * @param {string} [opts.defaultValue]
 * @param {string} [opts.promptLabel]
 * @returns {Promise<boolean|string|null>}
 *   alert → true; confirm → boolean; prompt → string|null (null = cancel)
 */
export function showDialog(opts) {
  const mode = (opts && opts.mode) || 'alert';
  const notice = ensureNoticeDom();
  const text = document.getElementById('editor-notice-text');
  const title = document.getElementById('editor-notice-title');
  const ok = document.getElementById('editor-notice-ok');
  const cancel = document.getElementById('editor-notice-cancel');
  const promptWrap = document.getElementById('editor-notice-prompt-wrap');
  const promptLabel = document.getElementById('editor-notice-prompt-label');
  const input = document.getElementById('editor-notice-input');

  if (text) text.textContent = (opts && opts.message) || '';
  if (title) {
    const t = (opts && opts.title) || '';
    title.textContent = t;
    title.hidden = !t;
  }
  if (ok) ok.textContent = (opts && opts.okLabel) || 'OK';
  if (cancel) {
    cancel.textContent = (opts && opts.cancelLabel) || 'Cancel';
    cancel.hidden = mode === 'alert';
  }
  if (promptWrap) promptWrap.hidden = mode !== 'prompt';
  if (mode === 'prompt' && input) {
    if (promptLabel) {
      promptLabel.textContent = (opts && opts.promptLabel) || 'Value';
    }
    input.value = (opts && opts.defaultValue) != null ? String(opts.defaultValue) : '';
  }

  notice.hidden = false;
  if (mode === 'prompt' && input) {
    queueTimeout(() => {
      try {
        input.focus();
        input.select();
      } catch (_) {}
    }, 0);
  } else if (ok) {
    setTimeout(() => {
      try {
        ok.focus();
      } catch (_) {}
    }, 0);
  }

  return new Promise((resolve) => {
    const finish = (value) => {
      notice.hidden = true;
      ok.removeEventListener('click', onOk);
      cancel.removeEventListener('click', onCancel);
      notice.removeEventListener('keydown', onKey);
      if (input) input.removeEventListener('keydown', onInputKey);
      resolve(value);
    };
    const onOk = () => {
      if (mode === 'prompt') finish(input ? input.value : '');
      else finish(true);
    };
    const onCancel = () => {
      if (mode === 'prompt') finish(null);
      else finish(false);
    };
    const onKey = (e) => {
      if (e.key === 'Escape') {
        e.preventDefault();
        onCancel();
      }
    };
    const onInputKey = (e) => {
      if (e.key === 'Enter') {
        e.preventDefault();
        onOk();
      }
    };
    ok.addEventListener('click', onOk);
    cancel.addEventListener('click', onCancel);
    notice.addEventListener('keydown', onKey);
    if (mode === 'prompt' && input) input.addEventListener('keydown', onInputKey);
  });
}

/** Info-only modal (OK). */
export function askAlert(message, opts) {
  return showDialog(
    Object.assign({ mode: 'alert', message, okLabel: 'OK' }, opts || {})
  ).then(() => true);
}

/** Confirm modal (OK / Cancel) → boolean. */
export function askConfirm(message, opts) {
  return showDialog(
    Object.assign(
      { mode: 'confirm', message, okLabel: 'OK', cancelLabel: 'Cancel' },
      opts || {}
    )
  ).then((v) => !!v);
}

/** Prompt modal → string or null if cancelled. */
export function askPrompt(message, defaultValue, opts) {
  return showDialog(
    Object.assign(
      {
        mode: 'prompt',
        message,
        defaultValue: defaultValue != null ? defaultValue : '',
        okLabel: 'OK',
        cancelLabel: 'Cancel',
      },
      opts || {}
    )
  );
}

/** Non-blocking toast (auto-hides). */
export function showToast(message, ms) {
  const toast = ensureToastDom();
  toast.textContent = message || '';
  toast.hidden = false;
  if (toastTimer) clearTimeout(toastTimer);
  toastTimer = setTimeout(() => {
    toast.hidden = true;
    toastTimer = 0;
  }, typeof ms === 'number' ? ms : 2200);
}
