/**
 * Shared lineless pixel-art pool.
 * Static/weapon = single entry. Unit gameplay = per-layer entries
 * (body / assetBottom / assetTop / arm1 / arm2) so arm matrices still animate.
 */

export const ART_POOL_PIXEL = 64;
export const ART_POOL_CELL = 64;
export const ART_POOL_MAX_EDGE = 1024;
const ART_POOL_PALETTE_STEP = 16;
const ART_POOL_ALPHA_CUT = 140;

/** @type {Map<string, ArtPoolEntry>|null} */
let gameplayPool = null;

/**
 * @typedef {{
 *   cellSize: number,
 *   frameW: number,
 *   frameH: number,
 *   anchorX: number,
 *   anchorY: number,
 *   pixelArt: boolean,
 *   pixels?: Uint8ClampedArray,
 *   dataUrl: string,
 *   image?: HTMLImageElement|null,
 *   footW?: number,
 *   footH?: number,
 *   pivots?: {x:number,y:number}[],
 *   sizeSide?: number,
 *   kind?: string,
 * }} ArtPoolEntry
 */

export function artPoolKeyLayer(kind, groupId) {
  return 'layer:' + kind + '::' + (groupId || '');
}

export function artPoolKeyWeapon(groupName) {
  return 'w:' + (groupName || '');
}

export function artPoolKeyUnitComposite(groupId, spec) {
  const hold = (spec && spec.hold) || '-';
  const gun = (spec && spec.group) || '-';
  return 'u:' + (groupId || '') + '|' + hold + '|' + gun;
}

/** Shared structure composite key (Settings / Trail / Tools / map / gameplay). */
export function artPoolKeyStructure(artId, weaponGroup, footW, footH) {
  const fw = Math.max(1, footW != null ? footW | 0 : 1);
  const fh = Math.max(1, footH != null ? footH | 0 : 1);
  return (
    's4:' +
    (artId || '-') +
    '|' +
    (weaponGroup || '-') +
    '|' +
    fw +
    'x' +
    fh
  );
}

/** Shared vehicle composite key. */
export function artPoolKeyVehicle(artId, skinId, weaponGroup) {
  return 'v4:' + (artId || '') + '|' + (skinId || '-') + '|' + (weaponGroup || '-');
}

export function getGameplayArtPool() {
  return gameplayPool;
}

export function setGameplayArtPool(pool) {
  gameplayPool = pool || null;
  return gameplayPool;
}

/** Copy entries into the gameplay pool (same sprites Settings baked). */
export function mergeIntoGameplayArtPool(fromMap) {
  if (!fromMap || typeof fromMap.forEach !== 'function') return getGameplayArtPool();
  const pool = gameplayPool || setGameplayArtPool(new Map());
  fromMap.forEach((entry, key) => {
    if (entry && key) pool.set(key, entry);
  });
  return pool;
}

/**
 * Draw a pool entry into a world/footprint rect (center-anchored).
 * footW/footH on the entry: one SizeView cell maps to destW/footW.
 */
export function drawArtPoolEntry(ctx, entry, x, y, destW, destH, opts) {
  if (!ctx || !entry) return false;
  const img = entry.image;
  const fw = entry.frameW | 0;
  const fh = entry.frameH | 0;
  if ((!img || !img.width) && !entry.dataUrl) return false;
  const cell = entry.cellSize || ART_POOL_PIXEL;
  const footW = Math.max(1, entry.footW != null ? entry.footW | 0 : 1);
  const footH = Math.max(1, entry.footH != null ? entry.footH | 0 : 1);
  // Uniform scale from authored cells (footW/footH = SizeView cells, clamped
  // whole cells at bake): width axis decides, height follows — never squeezed
  // per-axis to fill the dest rect.
  const cellWorld =
    destW > 0 ? destW / footW : destH > 0 ? destH / footH : cell;
  const scale = cellWorld / cell;
  const drawW = fw * scale;
  const drawH = fh * scale;
  const cx = x + destW / 2;
  const cy = y + destH / 2;
  const rot = opts && typeof opts.rotation === 'number' ? opts.rotation : 0;
  ctx.save();
  ctx.translate(cx, cy);
  if (rot) ctx.rotate(rot);
  ctx.imageSmoothingEnabled = false;
  if (img && img.width > 0) {
    ctx.drawImage(img, -drawW / 2, -drawH / 2, drawW, drawH);
  } else {
    ctx.restore();
    return false;
  }
  ctx.restore();
  return true;
}

/**
 * Draw a gimmick sidecar entry (light / barrel) exactly over its main entry.
 * kind 'light' → Hard Light blend; kind 'barrel' → world offset (recoilPx is
 * pre-rotated by the caller into world dx/dy via opts.dx/dy). Missing part or
 * missing image is fine — draws nothing.
 */
export function drawArtPoolGimmick(ctx, entry, x, y, destW, destH, opts) {
  if (!ctx || !entry || !entry.image || !entry.image.width) return false;
  const o = opts || {};
  // Fully transparent light draws nothing — skip the hard-light composite
  // entirely (daytime alpha is 0; the blend setup alone is the costly part).
  if (o.kind === 'light' && typeof o.alpha === 'number' && o.alpha <= 0) return false;
  ctx.save();
  if (o.kind === 'light') ctx.globalCompositeOperation = 'hard-light';
  // Light intensity (time-of-day): scales the whole hard-light composite.
  if (typeof o.alpha === 'number' && o.alpha >= 0 && o.alpha < 1) {
    ctx.globalAlpha = o.alpha;
  }
  const dx = typeof o.dx === 'number' ? o.dx : 0;
  const dy = typeof o.dy === 'number' ? o.dy : 0;
  drawArtPoolEntry(ctx, entry, x + dx, y + dy, destW, destH, { rotation: o.rotation || 0 });
  ctx.restore();
  return true;
}

/** Hard alpha + bucketed RGB → lineless low-bit look. */
/**
 * @param {ImageData} imageData
 * @param {object} [opts] keepAlpha (light sidecars): skip the binary alpha
 *   cut/force-255 so authored gradient falloff survives the bake (RGB still
 *   buckets to the shared palette). Normal art keeps hard alpha.
 */
export function pixelizeImageData(imageData, opts) {
  const data = imageData.data;
  const step = ART_POOL_PALETTE_STEP;
  const keepAlpha = !!(opts && opts.keepAlpha);
  for (let i = 0; i < data.length; i += 4) {
    const a = data[i + 3];
    // keepAlpha (light): authored falloff must survive whole — no binary cut
    // (a cut here would just move the hard edge to the 55% contour).
    if (keepAlpha && a === 0) {
      data[i] = 0;
      data[i + 1] = 0;
      data[i + 2] = 0;
      continue;
    }
    if (!keepAlpha && a < ART_POOL_ALPHA_CUT) {
      data[i] = 0;
      data[i + 1] = 0;
      data[i + 2] = 0;
      data[i + 3] = 0;
      continue;
    }
    data[i] = Math.min(255, Math.round(data[i] / step) * step);
    data[i + 1] = Math.min(255, Math.round(data[i + 1] / step) * step);
    data[i + 2] = Math.min(255, Math.round(data[i + 2] / step) * step);
    if (!keepAlpha) data[i + 3] = 255;
  }
  return imageData;
}

/** Nearest downsample then pixelize. */
export function downsampleToPixelArt(srcCanvas, destW, destH, opts) {
  const out = document.createElement('canvas');
  out.width = destW;
  out.height = destH;
  const octx = out.getContext('2d', { willReadFrequently: true });
  octx.imageSmoothingEnabled = false;
  octx.drawImage(srcCanvas, 0, 0, srcCanvas.width, srcCanvas.height, 0, 0, destW, destH);
  const img = octx.getImageData(0, 0, destW, destH);
  pixelizeImageData(img, opts);
  octx.putImageData(img, 0, 0);
  return out;
}

function boundedPixelSize(destW, destH) {
  const rawWidth = Number(destW);
  const rawHeight = Number(destH);
  let width = Number.isFinite(rawWidth) ? Math.max(1, Math.ceil(rawWidth)) : 1;
  let height = Number.isFinite(rawHeight) ? Math.max(1, Math.ceil(rawHeight)) : 1;
  const scale = Math.min(1, ART_POOL_MAX_EDGE / Math.max(width, height));
  if (scale < 1) {
    width = Math.max(1, Math.floor(width * scale));
    height = Math.max(1, Math.floor(height * scale));
  }
  return { width, height };
}

/** Map SVG viewBox units to the shared pixel density: 64 pixels per cell. */
export function pixelFrameForBounds(width, height, sourceUnitsPerCell = ART_POOL_CELL) {
  const unitsPerCell =
    Number.isFinite(sourceUnitsPerCell) && sourceUnitsPerCell > 0
      ? sourceUnitsPerCell
      : ART_POOL_CELL;
  const scale = ART_POOL_PIXEL / unitsPerCell;
  const sourceWidth = Number(width);
  const sourceHeight = Number(height);
  return boundedPixelSize(
    (Number.isFinite(sourceWidth) ? Math.max(1, sourceWidth) : 1) * scale,
    (Number.isFinite(sourceHeight) ? Math.max(1, sourceHeight) : 1) * scale
  );
}

/**
 * Replace SVG icon and mobile-control art groups with shared-pipeline pixel
 * rasters while retaining their ids and transforms for existing references.
 */
export async function pixelizeSvgIcons(svgMarkup, source = 'SVG UI icons') {
  const parser = new DOMParser();
  const doc = parser.parseFromString(String(svgMarkup || ''), 'image/svg+xml');
  const root = doc.documentElement;
  if (!root || root.localName !== 'svg' || doc.querySelector('parsererror')) {
    throw new Error(`Could not parse ${source}`);
  }

  const icons = Array.from(root.querySelectorAll('g[id], symbol[id]')).filter(
    (node) =>
      node.childElementCount > 0 &&
      /^(?:UI_Icon_|Ui_IconUi_|Icon_|ControPanelArea|ControHandle)/.test(
        node.getAttribute('id') || ''
      )
  );
  if (!icons.length) return svgMarkup;

  const defs = root.querySelector('defs');
  const styles = Array.from(root.querySelectorAll('style'));
  const serializer = new XMLSerializer();
  for (let i = 0; i < icons.length; i++) {
    const icon = icons[i];
    if (!icon.isConnected || icon.querySelector('image[data-pixel-art-icon]')) continue;

    const probe = doc.createElementNS(root.namespaceURI, 'svg');
    probe.setAttribute('width', '1280');
    probe.setAttribute('height', '720');
    probe.style.position = 'fixed';
    probe.style.left = '-10000px';
    probe.style.top = '-10000px';
    probe.style.visibility = 'hidden';
    if (defs) probe.appendChild(defs.cloneNode(true));
    for (let s = 0; s < styles.length; s++) {
      probe.appendChild(styles[s].cloneNode(true));
    }

    const probeIcon = icon.cloneNode(true);
    probeIcon.removeAttribute('id');
    probeIcon.removeAttribute('transform');
    probe.appendChild(probeIcon);
    document.body.appendChild(probe);
    let bounds;
    try {
      const box = probeIcon.getBBox();
      bounds = { x: box.x, y: box.y, width: box.width, height: box.height };
    } catch (error) {
      console.warn(`[artPool] Could not measure icon in ${source}:`, error);
    } finally {
      probe.remove();
    }
    if (
      !bounds ||
      !Number.isFinite(bounds.x) ||
      !Number.isFinite(bounds.y) ||
      !(bounds.width > 0) ||
      !(bounds.height > 0)
    ) {
      console.warn(`[artPool] Skipping icon without measurable bounds in ${source}`);
      continue;
    }

    const frame = pixelFrameForBounds(
      bounds.width,
      bounds.height,
      Math.max(bounds.width, bounds.height)
    );
    const raster = doc.createElementNS(root.namespaceURI, 'svg');
    raster.setAttribute('xmlns', root.namespaceURI);
    raster.setAttribute('viewBox', `${bounds.x} ${bounds.y} ${bounds.width} ${bounds.height}`);
    raster.setAttribute('width', String(frame.width));
    raster.setAttribute('height', String(frame.height));
    if (defs) raster.appendChild(defs.cloneNode(true));
    for (let s = 0; s < styles.length; s++) {
      raster.appendChild(styles[s].cloneNode(true));
    }
    const rasterIcon = icon.cloneNode(true);
    rasterIcon.removeAttribute('id');
    rasterIcon.removeAttribute('transform');
    raster.appendChild(rasterIcon);

    const entry = await rasterMarkupToEntry(
      serializer.serializeToString(raster),
      frame.width,
      frame.height
    );
    if (!entry || !entry.dataUrl) {
      console.warn(`[artPool] Could not pixelize icon in ${source}`);
      continue;
    }

    while (icon.firstChild) icon.removeChild(icon.firstChild);
    const image = doc.createElementNS(root.namespaceURI, 'image');
    image.setAttribute('data-pixel-art-icon', '1');
    image.setAttribute('x', String(bounds.x));
    image.setAttribute('y', String(bounds.y));
    image.setAttribute('width', String(bounds.width));
    image.setAttribute('height', String(bounds.height));
    image.setAttribute('preserveAspectRatio', 'none');
    image.setAttribute('image-rendering', 'pixelated');
    image.setAttribute('href', entry.dataUrl);
    image.setAttributeNS('http://www.w3.org/1999/xlink', 'xlink:href', entry.dataUrl);
    icon.appendChild(image);
  }
  return serializer.serializeToString(root);
}

function loadImageFromUrl(url, decoding) {
  return new Promise((resolve, reject) => {
    const img = new Image();
    img.decoding = decoding || 'async';
    img.onload = () => resolve(img);
    img.onerror = () => reject(new Error('artPool image load failed'));
    img.src = url;
  });
}

/**
 * Raster an SVG markup string → pixel-art entry (fixed dest size).
 * Used by gameplay layers that keep LOCAL_VB / ARM_VB mapping.
 * @returns {Promise<ArtPoolEntry|null>}
 */
export async function rasterMarkupToEntry(markup, destW, destH, opts) {
  if (!markup) return null;
  const { width: w, height: h } = boundedPixelSize(destW, destH);
  let url = '';
  try {
    url = URL.createObjectURL(
      new Blob([markup], { type: 'image/svg+xml;charset=utf-8' })
    );
    const img = await loadImageFromUrl(url, 'async');
    const hi = document.createElement('canvas');
    const hiW = w * 2;
    const hiH = h * 2;
    hi.width = hiW;
    hi.height = hiH;
    const hctx = hi.getContext('2d');
    if (!hctx) throw new Error('Could not create SVG raster canvas');
    hctx.imageSmoothingEnabled = false;
    hctx.clearRect(0, 0, hiW, hiH);
    hctx.drawImage(img, 0, 0, hiW, hiH);
    const canvas = downsampleToPixelArt(hi, w, h, opts);
    const ctx = canvas.getContext('2d', { willReadFrequently: true });
    if (!ctx) throw new Error('Could not create pixel-art canvas');
    const imageData = ctx.getImageData(0, 0, w, h);
    const dataUrl = canvas.toDataURL('image/png');
    const outImg = await loadImageFromUrl(dataUrl, 'async').catch((error) => {
      console.warn('[artPool] Could not decode pixel-art PNG:', error);
      return null;
    });
    // RAM: a baked entry held 3 copies of the same sprite (raw RGBA
    // `pixels`, base64 `dataUrl`, decoded `image` bitmap) for every art
    // group in every catalog — hundreds of MB at first match load.
    // Gameplay draw uses ONLY `image` (see drawArtPoolEntry), so by
    // default drop the raw pixels and the base64 string once decode
    // succeeded. opts.keepFat (editor path only — poolSpriteImage reads
    // .pixels rect-by-rect, mountPoolPreview reads .dataUrl) retains both.
    // Decode failure keeps dataUrl so ensureEntryImage can retry later.
    const keepFat = !!(opts && opts.keepFat);
    return {
      cellSize: ART_POOL_PIXEL,
      frameW: w,
      frameH: h,
      anchorX: w / 2,
      anchorY: h / 2,
      pixelArt: true,
      pixels: keepFat ? imageData.data.slice() : undefined,
      dataUrl: keepFat || !outImg ? dataUrl : '',
      image: outImg,
    };
  } catch (error) {
    console.warn('[artPool] Could not rasterize SVG as pixel art:', error);
    return null;
  } finally {
    if (url) URL.revokeObjectURL(url);
  }
}

/**
 * Raster mounted SVG element / Blob path used by Editor composite frames.
 * @param {string} xmlSvg full SVG document string
 * @param {number} framePx destination square size
 * @returns {Promise<ArtPoolEntry|null>}
 */
export async function rasterSvgXmlToEntry(xmlSvg, framePx, opts) {
  const px = Math.max(ART_POOL_PIXEL, framePx | 0);
  // Editor-only entry point: poolSpriteImage/mountPoolPreview read the fat
  // fields (pixels rects, dataUrl <img>), so retain them here — gameplay
  // entries bake through rasterMarkupToEntry directly and stay lean.
  const merged = Object.assign({}, opts, { keepFat: true });
  return rasterMarkupToEntry(
    '<?xml version="1.0" encoding="UTF-8"?>' + xmlSvg,
    px,
    px,
    merged
  );
}

export function yieldPaint() {
  return new Promise((resolve) => {
    if (typeof requestAnimationFrame === 'function') requestAnimationFrame(() => resolve());
    else setTimeout(resolve, 0);
  });
}

/**
 * Ensure entry.image is loaded (for canvas drawImage).
 * @param {ArtPoolEntry|null|undefined} entry
 * @returns {Promise<HTMLImageElement|null>}
 */
export async function ensureEntryImage(entry) {
  if (!entry) return null;
  if (entry.image && entry.image.complete) return entry.image;
  if (!entry.dataUrl) return null;
  const img = await loadImageFromUrl(entry.dataUrl, 'async').catch(() => null);
  entry.image = img;
  return img;
}
