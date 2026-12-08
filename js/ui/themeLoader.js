/**
 * UI_Catalog.svg Theme Loader — reads Theme_* swatches into CSS variables.
 * Blueprint Phase 4: embed as hidden sprite, map fills via getComputedStyle.
 *
 * AI Immutability: do not regenerate UI_Catalog.svg after designer edits.
 */

import {
  ACTIVE_THEME,
  getThemeAssetPath,
  normalizeThemeId,
} from '../assets/closedCatalog.js';
import { readSvgText } from '../assets/readSvgText.js';
import { pixelizeSvgIcons } from '../view/artPool.js';

/** Swatch id → CSS custom property (without --). */
export const THEME_SWATCH_MAP = Object.freeze({
  Theme_TopBar: 'theme-topbar-bg',
  Theme_Panel: 'theme-panel-bg',
  Theme_Tray: 'theme-tray-bg',
  Theme_Btn__Normal: 'theme-btn-bg',
  Theme_Btn__Hover: 'theme-btn-hover-bg',
  Theme_Btn__Press: 'theme-btn-press-bg',
  Theme_Btn__Selected: 'theme-btn-selected-bg',
  Theme_Text_Primary: 'theme-text-primary',
  Theme_Text_Secondary: 'theme-text-secondary',
  Theme_Accent: 'theme-accent-color',
  Theme_Danger: 'theme-danger-color',
  Theme_Success: 'theme-success-bg',
  Theme_Border: 'theme-border-color',
});

const HOST_ID = 'ui-catalog-host';
const SPRITE_ID = 'ui-catalog-sprite';

let _loadedTheme = '';
let _lastVars = null;

export function UI_CATALOG_FILE(themeId) {
  return getThemeAssetPath(themeId || ACTIVE_THEME, 'UI_Catalog.svg');
}

function ensureHost() {
  let host = document.getElementById(HOST_ID);
  if (!host) {
    host = document.createElement('div');
    host.id = HOST_ID;
    host.setAttribute('aria-hidden', 'true');
    host.hidden = true;
    host.style.cssText =
      'position:absolute;width:0;height:0;overflow:hidden;pointer-events:none;';
    document.body.appendChild(host);
  }
  return host;
}

function firstPaintedShape(group) {
  if (!group) return null;
  const rect = group.querySelector('rect');
  if (rect) return rect;
  const path = group.querySelector('path');
  if (path) return path;
  const circle = group.querySelector('circle');
  if (circle) return circle;
  return group;
}

function colorFromComputed(el) {
  if (!el) return null;
  const cs = window.getComputedStyle(el);
  const fill = cs.fill;
  if (fill && fill !== 'none' && fill !== 'rgba(0, 0, 0, 0)') return fill;
  // SVG presentation attributes sometimes not reflected until layout; try attr.
  const attr = el.getAttribute('fill');
  if (attr && attr !== 'none') return attr;
  const stroke = cs.stroke;
  if (stroke && stroke !== 'none' && stroke !== 'rgba(0, 0, 0, 0)') return stroke;
  return null;
}

function strokeFromComputed(el) {
  if (!el) return null;
  const cs = window.getComputedStyle(el);
  const stroke = cs.stroke;
  if (stroke && stroke !== 'none' && stroke !== 'rgba(0, 0, 0, 0)') return stroke;
  const attr = el.getAttribute('stroke');
  if (attr && attr !== 'none') return attr;
  return null;
}

/**
 * Apply CSS variables from an in-DOM SVG sprite root.
 * @param {Element} svgRoot
 * @param {HTMLElement} [target=document.documentElement]
 * @returns {Record<string,string>}
 */
export function applyThemeSwatchesFromSvg(svgRoot, target) {
  const root = target || document.documentElement;
  const vars = Object.create(null);
  if (!svgRoot) return vars;

  const ids = Object.keys(THEME_SWATCH_MAP);
  for (let i = 0; i < ids.length; i++) {
    const id = ids[i];
    const cssName = THEME_SWATCH_MAP[id];
    const group = svgRoot.getElementById
      ? svgRoot.getElementById(id)
      : svgRoot.querySelector('#' + CSS.escape(id));
    if (!group) continue;
    const shape = firstPaintedShape(group);
    const fill = colorFromComputed(shape);
    if (fill) {
      root.style.setProperty('--' + cssName, fill);
      vars[cssName] = fill;
    }
    // Border swatch: prefer stroke when present.
    if (id === 'Theme_Border') {
      const stroke = strokeFromComputed(shape);
      if (stroke) {
        root.style.setProperty('--theme-border-color', stroke);
        vars['theme-border-color'] = stroke;
      }
    }
    // Capture optional opacity / radius for advanced skins.
    if (shape) {
      const cs = window.getComputedStyle(shape);
      const op = cs.fillOpacity;
      if (op && op !== '1') {
        root.style.setProperty('--' + cssName + '-opacity', op);
      }
      const rx = shape.getAttribute('rx');
      if (rx) root.style.setProperty('--theme-radius', rx + 'px');
    }
  }
  _lastVars = vars;
  return vars;
}

/**
 * Fetch UI_Catalog.svg for theme, inject hidden sprite, apply CSS variables.
 * @param {{ themeId?: string, force?: boolean }} [opts]
 * @returns {Promise<{ ok: boolean, themeId: string, vars: object, error?: string }>}
 */
export async function loadUiThemeCatalog(opts) {
  const themeId = normalizeThemeId((opts && opts.themeId) || ACTIVE_THEME);
  const force = !!(opts && opts.force);
  if (!force && _loadedTheme === themeId && document.getElementById(SPRITE_ID)) {
    return { ok: true, themeId, vars: _lastVars || {} };
  }

  const url = UI_CATALOG_FILE(themeId);
  let text = '';
  try {
    const res = await fetch(url, { cache: 'no-cache' });
    if (!res.ok) throw new Error(url + ' → ' + res.status);
    const svgText = await readSvgText(res, url);
    text = await pixelizeSvgIcons(svgText, url);
  } catch (err) {
    const msg = err && err.message ? err.message : String(err);
    console.warn('[themeLoader] UI_Catalog missing:', msg);
    return { ok: false, themeId, vars: {}, error: msg };
  }

  const host = ensureHost();
  host.innerHTML = '';
  const wrap = document.createElement('div');
  wrap.id = SPRITE_ID;
  wrap.innerHTML = text;
  host.appendChild(wrap);

  const svg = wrap.querySelector('svg');
  if (!svg) {
    return { ok: false, themeId, vars: {}, error: 'no <svg> in UI_Catalog' };
  }
  // Force layout so getComputedStyle resolves presentation attributes.
  void svg.getBoundingClientRect();
  const vars = applyThemeSwatchesFromSvg(svg);
  _loadedTheme = themeId;
  document.documentElement.dataset.uiTheme = themeId;
  return { ok: true, themeId, vars };
}

/** Re-read swatches from the already-injected sprite (after designer edits + hard reload). */
export function refreshThemeSwatches() {
  const sprite = document.getElementById(SPRITE_ID);
  const svg = sprite && sprite.querySelector('svg');
  if (!svg) return {};
  return applyThemeSwatchesFromSvg(svg);
}

export function getLastThemeVars() {
  return _lastVars;
}

/**
 * Resolve a UI_Icon_* / UI_Btn_* node from the injected sprite (for <use> or clone).
 * @param {string} id
 * @returns {Element|null}
 */
export function getUiCatalogNode(id) {
  const sprite = document.getElementById(SPRITE_ID);
  if (!sprite || !id) return null;
  const svg = sprite.querySelector('svg');
  if (!svg) return null;
  return svg.getElementById
    ? svg.getElementById(id)
    : svg.querySelector('#' + CSS.escape(id));
}
