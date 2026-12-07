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
      '<header class="editor-notice-header">' +
      '<h2 id="editor-notice-title" class="editor-notice-title" hidden></h2>' +
      '</header>' +
      '<div class="editor-notice-body">' +
      '<p id="editor-notice-text"></p>' +
      '<label id="editor-notice-prompt-wrap" class="editor-notice-prompt" hidden>' +
      '<span id="editor-notice-prompt-label" class="editor-note">Value</span>' +
      '<input id="editor-notice-input" type="text" autocomplete="off" />' +
      '</label>' +
      '<div class="editor-notice-actions">' +
      '<button id="editor-notice-ok" type="button">OK</button>' +
      '<button id="editor-notice-cancel" type="button">Cancel</button>' +
      '</div></div></div>';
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
 * @param {'danger'|'warn'|'info'} [opts.variant]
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
  const variant = (opts && opts.variant) || 'info';
  const notice = ensureNoticeDom();
  const card = notice.querySelector('.editor-notice-card');
  const text = document.getElementById('editor-notice-text');
  const title = document.getElementById('editor-notice-title');
  const ok = document.getElementById('editor-notice-ok');
  const cancel = document.getElementById('editor-notice-cancel');
  const promptWrap = document.getElementById('editor-notice-prompt-wrap');
  const promptLabel = document.getElementById('editor-notice-prompt-label');
  const input = document.getElementById('editor-notice-input');

  if (card) {
    card.classList.remove('is-danger', 'is-warn', 'is-info');
    if (variant === 'danger') card.classList.add('is-danger');
    else if (variant === 'warn') card.classList.add('is-warn');
    else card.classList.add('is-info');
  }

  if (text) text.textContent = (opts && opts.message) || '';
  const header = notice.querySelector('.editor-notice-header');
  if (title) {
    const t = (opts && opts.title) || '';
    title.textContent = t || (mode === 'confirm' ? 'Confirm' : mode === 'prompt' ? 'Input' : 'Notice');
    title.hidden = false;
    title.style.display = '';
  }
  if (header) header.hidden = false;

  const defaultOk =
    mode === 'confirm'
      ? variant === 'danger'
        ? 'Delete'
        : 'Confirm'
      : 'OK';
  if (ok) {
    ok.textContent = (opts && opts.okLabel) || defaultOk;
    ok.classList.toggle('is-danger-action', variant === 'danger' && mode === 'confirm');
  }
  if (cancel) {
    cancel.textContent = (opts && opts.cancelLabel) || 'Cancel';
    // alert: OK only — never Cancel / Value
    cancel.hidden = mode === 'alert';
    cancel.style.display = mode === 'alert' ? 'none' : '';
  }

  if (promptWrap) {
    const showPrompt = mode === 'prompt';
    promptWrap.hidden = !showPrompt;
    promptWrap.style.display = showPrompt ? '' : 'none';
  }
  if (input) {
    if (mode === 'prompt') {
      if (promptLabel) {
        promptLabel.textContent = (opts && opts.promptLabel) || 'Value';
      }
      input.value =
        (opts && opts.defaultValue) != null ? String(opts.defaultValue) : '';
    } else {
      input.value = '';
    }
  }

  notice.hidden = false;
  if (mode === 'prompt' && input) {
    setTimeout(() => {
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
      if (card) card.classList.remove('is-danger', 'is-warn', 'is-info');
      if (ok) ok.classList.remove('is-danger-action');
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
        if (mode === 'alert') onOk();
        else onCancel();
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
    Object.assign({ mode: 'alert', message, okLabel: 'OK', variant: 'info' }, opts || {})
  ).then(() => true);
}

/** Confirm modal (Confirm / Cancel) → boolean. */
export function askConfirm(message, opts) {
  return showDialog(
    Object.assign(
      {
        mode: 'confirm',
        message,
        okLabel: 'Confirm',
        cancelLabel: 'Cancel',
        variant: 'info',
      },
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
        variant: 'info',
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
