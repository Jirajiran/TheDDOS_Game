/**
 * Load ACTIVE_THEME catalog SVGs and bake unit / block / vehicle art.
 * Call from match Loading B or editor Create confirm — not from menu boot.
 */

import {
  ACTIVE_THEME,
  UNIT_TEMPLATE_FILE,
  loadThemesManifest,
  setActiveTheme,
} from '../assets/closedCatalog.js';
import {
  getUnitVisualSvgText,
  initUnitVisualFromSvgText,
  isUnitVisualReady,
} from '../view/unitVisual.js';
import { preloadBlockArt } from '../view/blockArt.js';
import { preloadVehicleArt } from '../view/vehicleArt.js';
import { preloadEquipArtCache } from '../view/cosmetics.js';
import { loadUiThemeCatalog } from '../ui/themeLoader.js';
import { fetchSvgTextCached } from '../assets/svgTextCache.js';

/**
 * @param {{
 *   themeId?: string,
 *   force?: boolean,
 *   onProgress?: (pct: number, label: string) => void,
 * }} [opts]
 */
export async function ensureThemeArtReady(opts = {}) {
  const report = opts.onProgress || (() => {});
  await loadThemesManifest();
  if (opts.themeId) setActiveTheme(opts.themeId);

  report(10, 'Theme catalogs…');
  const url = UNIT_TEMPLATE_FILE();
  // Cached per session: the menu preload and weaponBtnArt pose read share
  // this text instead of re-downloading the catalog on every match entry.
  let text;
  try {
    text = await fetchSvgTextCached(url, {
      force: !!opts.force,
      source: `Theme unit catalog: ${url}`,
    });
  } catch (err) {
    throw new Error(`Theme unit catalog missing: ${url} (${err.message})`);
  }
  if (text.indexOf('<svg') < 0) {
    throw new Error('Theme unit catalog is not SVG: ' + url);
  }

  // Reuse only when the baked source IS this theme catalog. A legacy
  // Unit_Template.svg bake (menu preload) must never satisfy Theme art —
  // the parts-based bake expects Unit_Catalog group ids (Asset_Body_*).
  if (!opts.force && isUnitVisualReady() && getUnitVisualSvgText() === text) {
    report(100, 'Theme art ready');
    return { ok: true, reused: true };
  }

  report(40, 'Baking unit visuals…');
  const visualOk = await initUnitVisualFromSvgText(text, (label, done, total) => {
    const pct = 40 + Math.round(((done || 0) / Math.max(1, total || 1)) * 40);
    report(pct, label || 'Unit visuals…');
  });
  if (!visualOk) {
    throw new Error('Theme unit visual bake returned empty');
  }

  report(85, 'Block / vehicle / equip…');
  await Promise.all([
    preloadBlockArt(),
    preloadVehicleArt(),
    preloadEquipArtCache(),
  ]);

  report(95, 'UI theme swatches…');
  await loadUiThemeCatalog({ themeId: ACTIVE_THEME, force: !!opts.force });

  report(100, 'Theme art ready');
  return { ok: true, reused: false, themeId: ACTIVE_THEME };
}
