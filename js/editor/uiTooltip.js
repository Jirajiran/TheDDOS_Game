/**
 * Floating editor tooltip — never clipped by overflow:auto/hidden panels.
 * Tactical Red border, fixed to viewport, clamped inside window bounds.
 */

const POPOVER_ID = 'editor-tooltip-popover';
const SHOW_DELAY_MS = 120;
const MAX_WIDTH_PX = 260;
const Z_INDEX = 9999;

let popover = null;
let showTimer = 0;
let activeTrigger = null;

function ensurePopover() {
  if (popover && popover.isConnected) return popover;
  popover = document.getElementById(POPOVER_ID);
  if (!popover) {
    popover = document.createElement('div');
    popover.id = POPOVER_ID;
    popover.className = 'editor-tooltip-popover';
    popover.setAttribute('role', 'tooltip');
    popover.hidden = true;
    document.body.appendChild(popover);
  }
  return popover;
}

function clamp(n, lo, hi) {
  return Math.max(lo, Math.min(hi, n));
}

function positionNear(trigger, tip) {
  const rect = trigger.getBoundingClientRect();
  const tipRect = tip.getBoundingClientRect();
  const pad = 8;
  let left = rect.left + rect.width / 2 - tipRect.width / 2;
  let top = rect.bottom + 6;
  if (top + tipRect.height > window.innerHeight - pad) {
    top = rect.top - tipRect.height - 6;
  }
  left = clamp(left, pad, window.innerWidth - tipRect.width - pad);
  top = clamp(top, pad, window.innerHeight - tipRect.height - pad);
  tip.style.left = Math.round(left) + 'px';
  tip.style.top = Math.round(top) + 'px';
}

function hideTooltip() {
  if (showTimer) {
    clearTimeout(showTimer);
    showTimer = 0;
  }
  activeTrigger = null;
  const tip = ensurePopover();
  tip.hidden = true;
  tip.textContent = '';
}

function showTooltip(trigger, text) {
  const msg = text && String(text).trim() ? String(text).trim() : '';
  if (!msg || !trigger) {
    hideTooltip();
    return;
  }
  activeTrigger = trigger;
  const tip = ensurePopover();
  tip.textContent = msg;
  tip.hidden = false;
  tip.style.left = '0px';
  tip.style.top = '0px';
  // Measure then clamp.
  positionNear(trigger, tip);
}

/**
 * Attach floating tooltip to an element (label, ? badge, control).
 * @param {HTMLElement} el
 * @param {string|(() => string)} textOrFn
 */
export function attachTooltip(el, textOrFn) {
  if (!el) return el;
  const resolve = () =>
    typeof textOrFn === 'function' ? String(textOrFn() || '') : String(textOrFn || '');
  el.setAttribute('data-tooltip', '1');
  const onEnter = () => {
    const msg = resolve();
    if (!msg) return;
    if (showTimer) clearTimeout(showTimer);
    showTimer = setTimeout(() => showTooltip(el, msg), SHOW_DELAY_MS);
  };
  const onLeave = () => hideTooltip();
  el.addEventListener('mouseenter', onEnter);
  el.addEventListener('focusin', onEnter);
  el.addEventListener('mouseleave', onLeave);
  el.addEventListener('blur', onLeave, true);
  return el;
}

/** Create a compact `?` help badge with floating tooltip. */
export function makeHelpBadge(textOrFn) {
  const badge = document.createElement('button');
  badge.type = 'button';
  badge.className = 'editor-help-badge';
  badge.textContent = '?';
  badge.setAttribute('aria-label', 'Help');
  attachTooltip(badge, textOrFn);
  return badge;
}

let delegated = false;

/** One-time document delegation for [data-tooltip-text] triggers. */
export function installTooltipDelegation(root) {
  if (delegated) return;
  delegated = true;
  const host = root || document;
  host.addEventListener('mouseenter', (event) => {
    const t = event.target;
    if (!t || !t.closest) return;
    const el = t.closest('[data-tooltip-text]');
    if (!el) return;
    const msg = el.getAttribute('data-tooltip-text') || '';
    if (!msg) return;
    if (showTimer) clearTimeout(showTimer);
    showTimer = setTimeout(() => showTooltip(el, msg), SHOW_DELAY_MS);
  }, true);
  host.addEventListener('mouseleave', (event) => {
    const t = event.target;
    if (!t || !t.closest) return;
    if (t.closest('[data-tooltip-text]') || t.closest('[data-tooltip]')) hideTooltip();
  }, true);
  host.addEventListener(
    'scroll',
    () => {
      if (activeTrigger) hideTooltip();
    },
    true
  );
  window.addEventListener('keydown', (event) => {
    if (event.key === 'Escape') hideTooltip();
  });
  window.addEventListener('resize', () => {
    if (activeTrigger) hideTooltip();
  });
  // Hide immediately when opening selects / custom dropdowns so tip never covers menus.
  host.addEventListener(
    'pointerdown',
    (event) => {
      const t = event.target;
      if (!t || !t.closest) return;
      if (
        t.closest('select') ||
        t.closest('.editor-catalog-picker') ||
        t.closest('.editor-catalog-menu') ||
        t.closest('[data-dropdown]')
      ) {
        hideTooltip();
      }
    },
    true
  );
  host.addEventListener(
    'change',
    (event) => {
      const t = event.target;
      if (t && (t.tagName === 'SELECT' || (t.closest && t.closest('.editor-catalog-picker')))) {
        hideTooltip();
      }
    },
    true
  );
  ensurePopover();
}

export function hideEditorTooltip() {
  hideTooltip();
}

// Ensure styles exist even if CSS load order drifts (inline vars kept minimal).
void MAX_WIDTH_PX;
void Z_INDEX;
