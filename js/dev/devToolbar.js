/**
 * Dev Screen Switcher Toolbar — floating preview switcher for the Zaemit
 * Visual Editor / local dev. One click jumps the real game to that screen
 * via app.devShowScreen(kind) (js/app.js) so the editor can restyle the
 * live layout. Mounts ONLY on local/dev contexts (see isDevToolbarEnabled).
 */
import { isSkipLoadEnabled } from '../session/skipLoad.js';
import { mountLayoutGizmoToggle } from './layoutGizmo.js';

export const DEV_SCREEN_KINDS = [
  ['loading', 'Loading'],
  ['menu', 'Menu'],
  ['hub', 'Hub HUD'],
  ['craft', 'Crafting'],
  ['upgrade', 'Upgrade'],
  ['gen', 'Generator'],
];

export function isDevToolbarEnabled() {
  try {
    const q = new URLSearchParams(location.search);
    if (q.get('dev') === '0' || q.get('toolbar') === '0') return false;
    if (q.get('dev') === '1' || q.get('toolbar') === '1') return true;
    if (/(^|[#&])dev(=1)?(&|$)/.test(location.hash)) return true;
    if (localStorage.getItem('dev_toolbar') === '1') return true;
    // Shell phase: Zaemit webview / file preview (non-http origin) — the
    // debug bridge must appear there too; it is the only way to surface
    // stacked panels while editing. (?dev=0 / ?toolbar=0 above still wins.)
    if (!/^https?:$/.test(location.protocol)) return true;
    const h = location.hostname;
    if (
      location.protocol === 'file:' ||
      h === 'localhost' ||
      h === '127.0.0.1' ||
      h === '::1' ||
      h.endsWith('.local')
    ) {
      return true;
    }
    return isSkipLoadEnabled(); // ?skip=1 / ?dev=1 editor flow
  } catch {
    return false;
  }
}

const CSS = `
.dev-toolbar{position:fixed;top:10px;right:10px;z-index:99999;width:168px;
 font:11px/1.4 ui-monospace,SFMono-Regular,Menlo,monospace;color:#c8f5ee;
 background:rgba(6,14,18,.92);border:1px solid #2dd4bf;box-shadow:0 0 0 1px #0b2b26,0 8px 24px rgba(0,0,0,.5)}
.dev-toolbar__head{display:flex;align-items:center;justify-content:space-between;
 padding:5px 8px;background:#0b2b26;color:#5ff2d8;letter-spacing:.12em;font-weight:700}
.dev-toolbar__toggle{background:none;border:1px solid #2dd4bf;color:#5ff2d8;
 width:20px;height:18px;line-height:1;cursor:pointer;padding:0}
.dev-toolbar__body{display:grid;grid-template-columns:1fr 1fr;gap:4px;padding:6px}
.dev-toolbar__btn{background:#0e2230;color:#c8f5ee;border:1px solid #1f4d5a;
 padding:6px 2px;cursor:pointer;font:inherit}
.dev-toolbar__btn:hover{border-color:#2dd4bf;color:#fff}
.dev-toolbar__btn.is-active{background:#2dd4bf;color:#04211c;font-weight:700}
.dev-toolbar__status{grid-column:1/-1;color:#7fb5ad;min-height:14px;text-align:center}
.dev-toolbar.is-collapsed .dev-toolbar__body{display:none}
`;

function fallbackShow(kind) {
  // App not created yet (still importing) — plain DOM screen toggle.
  const show = (id) => {
    const el = document.getElementById(id);
    if (el) {
      el.hidden = false;
      el.classList.add('is-active');
    }
  };
  const hide = (id) => {
    const el = document.getElementById(id);
    if (el) {
      el.hidden = true;
      el.classList.remove('is-active');
    }
  };
  if (kind === 'loading') {
    hide('screen-menu');
    hide('screen-playing');
    show('screen-loading');
  } else if (kind === 'menu') {
    hide('screen-loading');
    hide('screen-playing');
    show('screen-menu');
  }
}

function fallbackShowPanel(kind) {
  // Shell phase: no playable match (empty pack/sim) — surface the authored
  // panel directly in the DOM so it can be pointed at in the editor.
  const byId = (id) => document.getElementById(id);
  const show = (id) => { const e = byId(id); if (e) e.hidden = false; };
  const hide = (id) => { const e = byId(id); if (e) e.hidden = true; };
  const modals = ['hud-modal-craft', 'hud-modal-gen', 'hud-modal-upgrade', 'hud-modal-settings', 'hud-modal-end'];
  const open = (id) => modals.forEach((m) => { const e = byId(m); if (e) e.hidden = m !== id; });
  if (kind === 'hub') {
    show('screen-playing'); hide('screen-menu'); hide('screen-loading'); open('');
  } else if (kind === 'craft') {
    show('screen-playing'); hide('screen-menu'); open('hud-modal-craft');
  } else if (kind === 'gen') {
    show('screen-playing'); hide('screen-menu'); open('hud-modal-gen');
  } else if (kind === 'upgrade') {
    show('screen-playing'); hide('screen-menu'); open('hud-modal-upgrade');
  }
}

/**
 * @param {() => object|null} [getApp] defaults to window.__theDdos (set in main.js)
 * @returns {HTMLElement|null} toolbar element, or null when disabled/already mounted
 */
export function mountDevToolbar(getApp) {
  if (!isDevToolbarEnabled()) return null;
  if (document.getElementById('dev-toolbar')) return null;

  const style = document.createElement('style');
  style.textContent = CSS;
  document.head.appendChild(style);

  const root = document.createElement('div');
  root.id = 'dev-toolbar';
  root.className = 'dev-toolbar';
  root.setAttribute('data-dev-toolbar', '');

  const head = document.createElement('div');
  head.className = 'dev-toolbar__head';
  const title = document.createElement('span');
  title.textContent = 'DEV · SCREEN';
  const toggle = document.createElement('button');
  toggle.type = 'button';
  toggle.className = 'dev-toolbar__toggle';
  toggle.textContent = '–';
  toggle.title = 'Collapse';
  head.appendChild(title);
  head.appendChild(toggle);

  const body = document.createElement('div');
  body.className = 'dev-toolbar__body';
  const status = document.createElement('div');
  status.className = 'dev-toolbar__status';

  const buttons = new Map();
  for (const [kind, label] of DEV_SCREEN_KINDS) {
    const btn = document.createElement('button');
    btn.type = 'button';
    btn.className = 'dev-toolbar__btn';
    btn.dataset.kind = kind;
    btn.textContent = label;
    btn.addEventListener('click', async () => {
      for (const b of buttons.values()) b.classList.remove('is-active');
      btn.classList.add('is-active');
      const app = (getApp && getApp()) || window.__theDdos;
      if (app && typeof app.devShowScreen === 'function') {
        status.textContent = '→ ' + kind + '…';
        try {
          const ok = await app.devShowScreen(kind);
          if (ok === false) {
            fallbackShowPanel(kind);
            status.textContent = 'shell preview (DOM) — ' + kind;
          } else {
            status.textContent = '✓ ' + kind;
          }
        } catch (err) {
          status.textContent = 'error: ' + (err && err.message ? err.message : err);
        }
      } else {
        fallbackShow(kind);
        fallbackShowPanel(kind);
        status.textContent = 'app not ready — DOM preview';
      }
    });
    buttons.set(kind, btn);
    body.appendChild(btn);
  }
  // Layout gizmo toggle (move arrows + resize corners, child detach).
  mountLayoutGizmoToggle(body);
  body.appendChild(status);
  toggle.addEventListener('click', () => {
    root.classList.toggle('is-collapsed');
    toggle.textContent = root.classList.contains('is-collapsed') ? '+' : '–';
  });

  root.appendChild(head);
  root.appendChild(body);
  document.body.appendChild(root);
  return root;
}
