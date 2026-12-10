/**
 * Unified "pull & mount" binder for external SVG UI assets.
 *
 * Pulling a fragment (icon / button / frame) from another SVG file must keep:
 *  - the <defs> it references (gradients, filters, masks, clipPaths…)
 *  - unique ids so two mounted panels never collide through getElementById()
 *  - the authored geometry untouched (positioning is the caller's job)
 *
 * This module is the single place that knows how to do all three.
 */

const SVG_NS = 'http://www.w3.org/2000/svg';
const XLINK_NS = 'http://www.w3.org/1999/xlink';
const URL_REF_RE = /url\(\s*['"]?#([^)'"\s]+)['"]?\s*\)/g;

/** @type {Map<string, Document>} */
const _docCache = new Map();
/** @type {Map<string, Promise<Document|null>>} */
const _docPending = new Map();

/**
 * Fetch + parse an SVG file once (cached by absolute-ish url).
 * @param {string} url
 * @returns {Promise<Document|null>}
 */
export function loadSvgDocument(url) {
  const key = String(url || '');
  if (!key) return Promise.resolve(null);
  if (_docCache.has(key)) return Promise.resolve(_docCache.get(key));
  if (_docPending.has(key)) return _docPending.get(key);
  const p = fetch(key, { cache: 'no-store' })
    .then((res) => {
      if (!res.ok) throw new Error(`SVG ${key} → HTTP ${res.status}`);
      return res.text();
    })
    .then((text) => {
      const doc = new DOMParser().parseFromString(text, 'image/svg+xml');
      if (!doc || doc.querySelector('parsererror')) throw new Error(`SVG parse failed: ${key}`);
      _docCache.set(key, doc);
      return doc;
    })
    .catch((err) => {
      console.warn('[svgMount]', err && err.message ? err.message : err);
      return null;
    })
    .finally(() => _docPending.delete(key));
  _docPending.set(key, p);
  return p;
}

/** Clear cache (tests / hot reload). */
export function resetSvgDocumentCache() {
  _docCache.clear();
  _docPending.clear();
}

function eachAttribute(node, fn) {
  const attrs = node && node.attributes;
  if (!attrs) return;
  for (let i = 0; i < attrs.length; i++) fn(attrs[i], node);
}

/**
 * Collect ids referenced by `url(#id)` / `href="#id"` inside a subtree.
 * @returns {Set<string>}
 */
export function collectIdRefs(root) {
  const out = new Set();
  if (!root) return out;
  const visit = (node) => {
    if (!node || node.nodeType !== 1) return;
    eachAttribute(node, (attr) => {
      const value = String(attr.value || '');
      if (attr.name === 'href' || attr.name === 'xlink:href') {
        if (value.charAt(0) === '#') out.add(value.slice(1));
        return;
      }
      URL_REF_RE.lastIndex = 0;
      let m;
      while ((m = URL_REF_RE.exec(value))) out.add(m[1]);
    });
    const kids = node.children || [];
    for (let i = 0; i < kids.length; i++) visit(kids[i]);
  };
  visit(root);
  return out;
}

/** Rewrite every id + every reference according to `map` (old → new). */
export function rewriteIdRefs(root, map) {
  if (!root || !map || !map.size) return root;
  const rewriteValue = (value) => {
    let next = String(value);
    next = next.replace(URL_REF_RE, (full, id) =>
      map.has(id) ? `url(#${map.get(id)})` : full
    );
    if (next.charAt(0) === '#') {
      const id = next.slice(1);
      return map.has(id) ? `#${map.get(id)}` : next;
    }
    return next;
  };
  const visit = (node) => {
    if (!node || node.nodeType !== 1) return;
    const id = node.getAttribute && node.getAttribute('id');
    if (id && map.has(id)) node.setAttribute('id', map.get(id));
    eachAttribute(node, (attr) => {
      if (attr.name === 'id') return;
      const value = String(attr.value || '');
      if (value.indexOf('#') < 0) return;
      const next = rewriteValue(value);
      if (next !== value) {
        if (attr.namespaceURI === XLINK_NS || attr.name === 'xlink:href') {
          node.setAttributeNS(XLINK_NS, 'xlink:href', next);
        } else {
          node.setAttribute(attr.name, next);
        }
      }
    });
    const kids = node.children || [];
    for (let i = 0; i < kids.length; i++) visit(kids[i]);
  };
  visit(root);
  return root;
}

/** Build old → new id map for all [id] nodes inside `root`. */
export function buildIdMap(root, prefix, suffix) {
  const map = new Map();
  if (!root) return map;
  const tag = prefix ? `${prefix}${suffix || '__'}` : '';
  const nodes = root.querySelectorAll ? root.querySelectorAll('[id]') : [];
  for (let i = 0; i < nodes.length; i++) {
    const id = nodes[i].getAttribute('id');
    if (!id) continue;
    map.set(id, tag ? `${tag}${id}` : id);
  }
  return map;
}

function findDefs(doc) {
  return doc.querySelector('defs');
}

/**
 * Pull one or more elements out of an external SVG, bringing their referenced
 * <defs> along. Duplicate ids are namespaced unless `namespace:false` is used
 * for callers whose existing markup already references the original ids.
 *
 * @param {string} url external SVG url
 * @param {string[]} ids element ids to pull
 * @param {{
 *   prefix?: string,
 *   namespace?: boolean,
 *   defsContainer?: Element|null,
 * }} [opts]
 * @returns {Promise<Element[]>} cloned nodes ready to mount
 */
export async function pullSvgNodes(url, ids, opts = {}) {
  const doc = await loadSvgDocument(url);
  if (!doc) return [];
  const list = Array.isArray(ids) ? ids : [ids];
  const namespace = opts.namespace !== false && !!opts.prefix;
  const defsContainer = opts.defsContainer || null;
  const sourceDefs = findDefs(doc);
  const out = [];
  const map = new Map();
  const collected = [];

  for (let i = 0; i < list.length; i++) {
    const src = doc.getElementById(list[i]);
    if (!src) continue;
    const clone = src.cloneNode(true);
    // Collect transitive defs references before adding to output.
    const queue = [clone];
    const seen = new Set();
    while (queue.length) {
      const node = queue.shift();
      const refs = collectIdRefs(node);
      refs.forEach((id) => {
        if (seen.has(id) || list.indexOf(id) >= 0) return;
        seen.add(id);
        const ref = doc.getElementById(id);
        if (!ref) return;
        const refClone = ref.cloneNode(true);
        collected.push(refClone);
        queue.push(refClone);
      });
    }
    out.push(clone);
  }

  // Namespacing: register ids of pulled nodes + their defs.
  if (namespace) {
    const defIds = buildIdMap({ querySelectorAll: () => collected }, opts.prefix);
    const nodeIds = new Map();
    for (let i = 0; i < out.length; i++) {
      const m = buildIdMap(out[i], opts.prefix);
      m.forEach((v, k) => nodeIds.set(k, v));
    }
    // Node ids and def ids form one namespace; defs may reference node ids too.
    defIds.forEach((v, k) => map.set(k, v));
    nodeIds.forEach((v, k) => map.set(k, v));
    for (let i = 0; i < out.length; i++) rewriteIdRefs(out[i], map);
    for (let i = 0; i < collected.length; i++) rewriteIdRefs(collected[i], map);
  }

  if (defsContainer && collected.length) {
    for (let i = 0; i < collected.length; i++) {
      const def = collected[i];
      const id = def.getAttribute && def.getAttribute('id');
      if (id && defsContainer.querySelector(`[id="${CSS.escape(id)}"]`)) continue;
      defsContainer.appendChild(def);
    }
  }
  return out;
}

/** Pull a single node. */
export async function pullSvgNode(url, id, opts = {}) {
  const nodes = await pullSvgNodes(url, [id], opts);
  return nodes[0] || null;
}

/**
 * Mount a pulled node into a container. Removes any previous node with the
 * same `data-pull-slot` so re-mounting never stacks duplicates.
 */
export function mountPulledNode(container, node, slotName) {
  if (!container || !node) return null;
  const slot = String(slotName || node.getAttribute('data-pulled-id') || 'pulled');
  const old = container.querySelector(`[data-pull-slot="${CSS.escape(slot)}"]`);
  if (old && old.parentNode) old.parentNode.removeChild(old);
  node.setAttribute('data-pull-slot', slot);
  container.appendChild(node);
  return node;
}

export { SVG_NS, XLINK_NS };