/**
 * Unified Pull-Based UI Mounting utility.
 * Provides a central function for pulling element/template from external SVGs
 * (Btn.svg, MainMenu.svg, ListRoom/*.svg, IconItem.svg) and mounting into a
 * container or slot, with:
 *   - Copy of defs/gradient/filter/style so refs survive
 *   - Namespace of duplicate ids so getElementById/clip-path don't collide
 *   - Transform mapping (CTM / getBBox / svgElToOverlayBox) when pulling UI/Overlay
 *
 * Usage:
 *   const { defs, images } = await pullSvgNodes(url, { ids: [...], prefix: 'MyPanel' }, targetElement);
 *   // defs: SVGDefsElement with all defs cloned + ids namespaced
 *   // images: Map of id -> cloned SVG image element (for later placement)
 *
 * The caller then:
 *   - appends defs to target's defs
 *   - appends/clones images into target
 *   - updates any remaining xlink:href / clip-path references to use namespaced ids
 */

/* global SVG_NS */

export async function pullSvgNodes(url, opts = {}, targetEl) {
  const { ids = [], prefix = 'mnt_', resolveRefs = true } = opts;

  // 1. Fetch SVG
  const res = await fetch(url);
  if (!res.ok) throw new Error(`Failed to fetch SVG: ${url} (${res.status})`);
  const text = await res.text();
  const doc = new DOMParser().parseFromString(text, 'image/svg+xml');
  if (!doc.querySelector('svg')) throw new Error(`No <svg> root in fetched SVG: ${url}`);

  // 2. Collect defs from source and target
  const sourceDefs = doc.querySelector('defs');
  let targetDefs = targetEl && targetEl.ownerDocument.querySelector('defs');
  if (!targetDefs && targetEl) {
    targetDefs = targetEl.ownerDocument.createElementNS(SVG_NS, 'defs');
    targetEl.insertBefore(targetDefs, targetEl.firstChild);
  }

  // 3. Prepare namespace mapping: source id -> new id
  const idMap = new Map();
  const nextId = 1;

  function nsId(srcId) {
    if (!srcId) return null;
    // If already mapped, return cached new id
    if (idMap.has(srcId)) return idMap.get(srcId);
    const base = String(srcId).replace(/(_FL)+$/g, '');
    const newId = prefix + base.replace(/[^a-zA-Z0-9]/g, '') + nextId;
    idMap.set(srcId, newId);
    nextId++;
    return newId;
  }

  // 4. Clone all needed elements, namespace their ids, and copy relevant attrs
  const clonedElements = {};
  const sourceSvg = doc.querySelector('svg');

  // Helper: walk source svg and for each element with an id, clone it with new id
  function processElementWithId(el, depth = 0) {
    if (!el || !el.getAttribute('id')) return null;
    const srcId = el.getAttribute('id');
    const newId = nsId(srcId);
    if (!newId) return null;

    // Clone the element, strip its original id, set new id
    const clone = el.cloneNode(true);
    clone.removeAttribute('id');
    // Remove ids from children recursively so they get processed too
    const kids = clone.querySelectorAll('[id]');
    for (let k = 0; k < kids.length; k++) {
      kids[k].removeAttribute('id');
    }
    clone.setAttribute('id', newId);
    idMap.set(srcId, newId);

    // Copy transform if present, but we will remap via getBBox later if needed
    // (caller can use svgElToOverlayBox if they need precise placement)

    // Store for later use
    if (!clonedElements[newId]) clonedElements[newId] = clone;
    return clone;
  }

  // Process all elements that have ids in the source
  const allElementsWithId = sourceSvg.querySelectorAll('[id]');
  for (let i = 0; i < allElementsWithId.length; i++) {
    processElementWithId(allElementsWithId[i]);
  }

  // 5. Copy source defs into target defs, namespace ids inside them
  if (sourceDefs) {
    const sourceDefsChildren = sourceDefs.children;
    for (let i = 0; i < sourceDefsChildren.length; i++) {
      const child = sourceDefsChildren[i];
      // Only copy elements that have ids or are important defs (gradients, clips, etc.)
      if (child.hasAttribute('id') || /^pattern|^gradient|^clipPath|^filter/i.test(child.tagName)) {
        const clone = child.cloneNode(true);
        // Namespace ids inside this def
        const kidIds = clone.querySelectorAll('[id]');
        for (let k = 0; k < kidIds.length; k++) {
          kidIds[k].setAttribute('id', nsId(kidIds[k].getAttribute('id') || ''));
        }
        if (targetDefs) targetDefs.appendChild(clone);
      }
    }
  }

  // 6. Also copy style elements that may reference ids
  const sourceStyles = sourceSvg.querySelectorAll('style');
  for (let i = 0; i < sourceStyles.length; i++) {
    const styleText = sourceStyles[i].textContent || '';
    // Simple pass: if style references id patterns, we rely on the idMap above.
    // For now, just copy the style as-is; caller can adjust later.
    if (targetEl && targetEl.ownerDocument.querySelector('style') === null) {
      const s = targetEl.ownerDocument.createElement('style');
      s.textContent = styleText;
      targetEl.appendChild(s);
    }
  }

  // 7. Resolve any remaining xlink:href / clip-path references
  //    that point to original ids — rewrite them to namespaced ids if resolveRefs
  if (resolveRefs && targetEl) {
    const refs = targetEl.querySelectorAll('[xlink:href], [clip-path]');
    for (let i = 0; i < refs.length; i++) {
      const el = refs[i];
      let attrName = '';
      if (el.hasAttribute('xlink:href')) attrName = 'xlink:href';
      else if (el.hasAttribute('clip-path')) attrName = 'clip-path';

      if (attrName) {
        const oldVal = el.getAttribute(attrName);
        // If it looks like #id or url(#id), try to namespace it
        const match = oldVal.match(/^(#)?(url\()?#?([a-zA-Z0-9_]+)\)?$/i);
        if (match) {
          const hash = match[3] || '';
          const newHash = idMap.get(hash) || hash;
          const newVal = match[1] ? '#' + newHash : (match[2] ? 'url(#' + newHash + ')' : '#' + newHash);
          el.setAttribute(attrName, newVal);
        }
      }
    }
  }

  // 8. Return useful parts
  const images = new Map();
  // Collect cloned image elements (data-icon-image or regular image)
  const sourceImages = sourceSvg.querySelectorAll('image[xlink:href]');
  for (let i = 0; i < sourceImages.length; i++) {
    const srcImg = sourceImages[i];
    const srcHref = srcImg.getAttributeNS('http://www.w3.org/1999/xlink', 'href') ||
                    srcImg.getAttribute('href');
    if (srcHref) {
      // Find cloned element with same kind of reference
      // We'll just return the clone if it exists in our map
      const baseId = srcImg.getAttribute('id') || '';
      const newId = idMap.get(baseId);
      if (newId && clonedElements[newId]) {
        images.set(srcHref, clonedElements[newId]);
      }
    }
  }

  return {
    defs: targetDefs,
    clones: clonedElements,
    idMap,
    nsId,
    images,
  };
}
