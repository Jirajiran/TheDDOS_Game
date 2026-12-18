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
  buildGameplayLayerArtPool,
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
 *   manifest?: { skins?: string[], blockArtIds?: string[], vehicleBases?: string[] }|null,
 * }} [opts]
 * `manifest` (lazy bake): warm ONLY the art the match declares. Omitted =
 * bake every catalog group (editor/menu browsing keeps the old behavior).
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
  // With a manifest, reuse also requires the declared skins to be warmed:
  // an earlier lazy bake for a DIFFERENT match must not skip this one's set
  // (on-demand fallback would still cover it, but warming here keeps the
  // first frame complete, and is a cache-hit no-op when already baked).
  const manifest = opts.manifest || null;
  if (!opts.force && isUnitVisualReady() && getUnitVisualSvgText() === text) {
    if (manifest && manifest.skins && manifest.skins.length) {
      await buildGameplayLayerArtPool(null, manifest.skins);
      await Promise.all([
        preloadBlockArt(manifest.blockArtIds),
        preloadVehicleArt(manifest.vehicleBases),
        preloadEquipArtCache(manifest.weaponIds),
      ]);
    }
    report(100, 'Theme art ready');
    return { ok: true, reused: true };
  }

  report(40, 'Baking unit visuals…');
  const visualOk = await initUnitVisualFromSvgText(
    text,
    (label, done, total) => {
      const pct = 40 + Math.round(((done || 0) / Math.max(1, total || 1)) * 40);
      report(pct, label || 'Unit visuals…');
    },
    manifest ? manifest.skins : undefined
  );
  if (!visualOk) {
    throw new Error('Theme unit visual bake returned empty');
  }

  report(85, 'Block / vehicle / equip…');
  await Promise.all([
    preloadBlockArt(manifest ? manifest.blockArtIds : undefined),
    preloadVehicleArt(manifest ? manifest.vehicleBases : undefined),
    preloadEquipArtCache(manifest ? manifest.weaponIds : undefined),
  ]);

  report(95, 'UI theme swatches…');
  await loadUiThemeCatalog({ themeId: ACTIVE_THEME, force: !!opts.force });

  report(100, 'Theme art ready');
  return { ok: true, reused: false, themeId: ACTIVE_THEME };
}
