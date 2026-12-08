import { readSvgText } from '../assets/readSvgText.js';

const SVG_NS = 'http://www.w3.org/2000/svg';
const teamTextTemplates = new WeakMap();

export async function mountLoadingArtwork(host, source) {
  if (!host) throw new Error(`Missing loading artwork host for ${source}`);

  const response = await fetch(source);
  if (!response.ok) {
    throw new Error(`Could not load loading artwork ${source}: HTTP ${response.status}`);
  }

  const markup = await readSvgText(response, source);
  const parsed = new DOMParser().parseFromString(markup, 'image/svg+xml');
  const svg = parsed.documentElement;
  if (
    svg.localName !== 'svg' ||
    svg.namespaceURI !== SVG_NS ||
    parsed.querySelector('parsererror')
  ) {
    throw new Error(`Invalid SVG loading artwork: ${source}`);
  }

  const mounted = document.importNode(svg, true);
  mounted.setAttribute('class', 'loading-artwork');
  mounted.setAttribute('preserveAspectRatio', 'xMidYMid meet');
  mounted.setAttribute('aria-hidden', 'true');
  host.replaceChildren(mounted);
  return mounted;
}

export function updateMainLoadingArtwork(svg, progress, label) {
  if (!svg) return;
  const pct = Math.max(0, Math.min(100, Number(progress) || 0));
  const fill = svg.querySelector('#fillProgress');
  const track = svg.querySelector('#LoadingBar > rect');
  if (fill && track) {
    const width = Number(track.getAttribute('width')) || 0;
    fill.setAttribute('width', String((width * pct) / 100));
  }

  const status = svg.querySelector('#loadingStatus');
  if (status) status.textContent = `Loading ${Math.round(pct)}%`;
  const tip = svg.querySelector('#tipText');
  if (tip && label) tip.textContent = String(label);
}

function updateTeamList(svg, selector, title, labels, maxRows = 6) {
  const text = svg.querySelector(`${selector} text`);
  if (!text) return;

  let template = teamTextTemplates.get(text);
  if (!template) {
    const spans = Array.from(text.querySelectorAll('tspan'));
    if (!spans.length) return;
    const row = spans[1] || spans[0];
    const rowY = Number(row.getAttribute('y')) || 76.05;
    template = {
      title: spans[0].cloneNode(false),
      row: row.cloneNode(false),
      rowY,
      step:
        spans.length > 2
          ? Number(spans[2].getAttribute('y')) - rowY
          : 44.95,
    };
    teamTextTemplates.set(text, template);
  }

  const titleSpan = template.title.cloneNode(false);
  titleSpan.textContent = title;
  const rows = labels.slice(0, maxRows).map((label, index) => {
    const row = template.row.cloneNode(false);
    row.setAttribute('y', String(template.rowY + template.step * index));
    row.textContent = String(label);
    return row;
  });
  text.replaceChildren(titleSpan, ...rows);
  fitTextToWidth(titleSpan, 258.4);
  rows.forEach((row) => fitTextToWidth(row, 258.4));
}

function fitTextToWidth(span, maxWidth) {
  span.removeAttribute('textLength');
  span.removeAttribute('lengthAdjust');
  const width = span.getComputedTextLength();
  if (width > maxWidth) {
    span.setAttribute('textLength', String(maxWidth));
    span.setAttribute('lengthAdjust', 'spacingAndGlyphs');
  }
}

function setGameplayProgress(svg, progress) {
  const bar = svg.querySelector('#Fill_LoadingBar');
  if (!bar) return;

  const clipId = 'gameplay-loading-progress-clip';
  let clipPath = svg.querySelector(`#${clipId}`);
  if (!clipPath) {
    const defs = svg.querySelector('defs');
    if (!defs) return;
    clipPath = document.createElementNS(SVG_NS, 'clipPath');
    clipPath.id = clipId;
    clipPath.setAttribute('clipPathUnits', 'userSpaceOnUse');
    const rect = document.createElementNS(SVG_NS, 'rect');
    rect.setAttribute('x', '-309.9');
    rect.setAttribute('y', '-20.5');
    rect.setAttribute('height', '40.95');
    clipPath.appendChild(rect);
    defs.appendChild(clipPath);
  }

  const pct = Math.max(0, Math.min(100, Number(progress) || 0));
  const rect = clipPath.querySelector('rect');
  if (rect) rect.setAttribute('width', String((619.85 * pct) / 100));
  bar.setAttribute('clip-path', `url(#${clipId})`);
}

export function updateGameplayLoadingArtwork(svg, data) {
  if (!svg || !data) return;
  setGameplayProgress(svg, data.progress);

  const mapName = svg.querySelector('#NameMap tspan');
  if (mapName) {
    mapName.textContent = String(data.mapName || '');
    fitTextToWidth(mapName, 798);
  }
  const modeLabel = svg.querySelector('#ModeTyle tspan');
  if (modeLabel) {
    modeLabel.textContent = String(data.modeLabel || '');
    fitTextToWidth(modeLabel, 240);
  }

  updateTeamList(
    svg,
    '#ListNamePlayer',
    'Player Team',
    data.players || [],
    data.maxPlayerRows || 6
  );
  updateTeamList(
    svg,
    '#ListNameEnemy',
    'Enemy Team',
    data.enemies || [],
    data.maxEnemyRows || 6
  );
}
