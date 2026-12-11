/**
 * App-level cache for theme catalog SVG text.
 *
 * The same catalog (e.g. Unit_Catalog.svg, ~230KB) is requested by the
 * menu skin preload, the Loading theme-art step and weaponBtnArt's arm
 * pose read. Without this cache each caller re-downloads the file with
 * `cache: 'no-cache'` on every session entry. Texts are immutable per
 * URL within a page session; pass { force: true } to refetch (theme
 * switch / editor reload).
 */

import { readSvgText } from './readSvgText.js';

const _cache = new Map();

/**
 * @param {string} url
 * @param {{force?: boolean, source?: string}} [opts]
 * @returns {Promise<string>} SVG text (may be '' on empty body)
 */
export function fetchSvgTextCached(url, opts = {}) {
  const key = String(url || '');
  if (!key) return Promise.reject(new Error('fetchSvgTextCached: empty url'));
  if (!opts.force && _cache.has(key)) return _cache.get(key);

  const p = (async () => {
    const res = await fetch(key, { cache: 'no-cache' });
    if (!res.ok) {
      throw new Error(`${opts.source || key} request failed (${res.status})`);
    }
    return readSvgText(res, opts.source || key);
  })();
  // Failed fetches must not poison the cache — next caller may retry.
  p.catch(() => {
    if (_cache.get(key) === p) _cache.delete(key);
  });
  _cache.set(key, p);
  return p;
}

/** Drop cached texts (call after a theme switch if URLs overlap). */
export function clearSvgTextCache() {
  _cache.clear();
}
