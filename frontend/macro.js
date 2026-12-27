// Macro Regime page: verdict first, then evidence, then detail.
// Data comes from /api/v1/macro (FRED and Federal Reserve Board). Nothing is stored in the browser.
import { bindHelpTooltips, compact, dateLabel, empty, heading, helpTooltip, icon, notice, number, numeric, pending, safe, signed } from './ui.js';

const POLL_MS = 3000;
const RANGES = [['5', '5Y'], ['10', '10Y'], ['20', '20Y'], ['all', 'All']];
const QUADRANT_ORDER = ['goldilocks', 'overheat', 'stagflation', 'slowdown'];
const QUADRANT_TEXT = {
  goldilocks: { label: 'Goldilocks', axes: 'Growth up · Inflation down' },
  overheat: { label: 'Overheat', axes: 'Growth up · Inflation up' },
  stagflation: { label: 'Stagflation', axes: 'Growth down · Inflation up' },
  slowdown: { label: 'Slowdown', axes: 'Growth down · Inflation down' },
};
const PHASES = [['early', 'Early cycle'], ['mid', 'Mid cycle'], ['late', 'Late cycle'], ['recession', 'Recession']];
const PHASE_RULES = { recession: '2 of 3 needed', early: '2 of 3 needed', late: '3 of 5 needed' };
const LIGHT_GROUPS = ['Leading', 'Labor', 'Coincident', 'Credit', 'Inflation', 'Liquidity'];
const STATUS = { 1: ['good', 'Good'], 0: ['caution', 'Caution'], '-1': ['warning', 'Warning'] };
// Lights whose '%' value is already a percent level rather than a fraction.
const PERCENT_LEVEL_LIGHTS = new Set(['T5YIFR', 'DFII10', 'DRTSCILM']);
const STALE_DAYS = { daily: 10, weekly: 21, monthly: 60, quarterly: 140 };
const DAY = 86_400_000;
const PAGE_LEAD = 'Where the US economy sits in its cycle and what that means for stocks over the next 3-6 months.';

// ---------- pure helpers (exported for tests) ----------

export function formatLightValue(light) {
  const { value, unit, id } = light || {};
  if (!numeric(value)) return '—';
  if (unit === '%') {
    if (PERCENT_LEVEL_LIGHTS.has(id)) return `${number(value, id === 'DRTSCILM' ? 1 : 2)}%`;
    const sign = id === 'CORECPI' ? '' : value > 0 ? '+' : '';
    return `${sign}${number(value * 100, 1)}%`;
  }
  if (unit === 'pt') return `${number(value, 2)} pt`;
  if (unit === 'z') return signed(value, 2);
  if (unit === '$B') return billions(value, true);
  if (unit === 'hrs') return `${number(value, 1)} hrs`;
  return Math.abs(value) >= 1000 ? compact(value) : number(value, Math.abs(value) >= 10 ? 1 : 2);
}

// Each block's share of the final score, in score points (-100..100). Blocks without a score drop out.
export function contributions(blocks = []) {
  const used = blocks.filter(({ score }) => numeric(score));
  const total = used.reduce((sum, { weight }) => sum + weight, 0);
  return blocks.map((block) => ({ ...block,
    points: numeric(block.score) && total ? Math.round(block.score * block.weight / total * 100) : null }));
}

export function stripCounts(strip = '') {
  const counts = { g: 0, a: 0, r: 0, '-': 0 };
  for (const char of strip) counts[char in counts ? char : '-']++;
  return counts;
}

export function isStale(source) {
  return numeric(source?.ageDays) && source.ageDays > (STALE_DAYS[source.freq] ?? 60);
}

export function rangeStart(asOf, range) {
  if (range === 'all' || !asOf) return '0000-01-01';
  const date = new Date(`${asOf.slice(0, 10)}T00:00:00Z`);
  date.setUTCFullYear(date.getUTCFullYear() - Number(range));
  return date.toISOString().slice(0, 10);
}

// ---------- small formatting helpers ----------

export function billions(value, sign = false) {
  if (!numeric(value)) return '—';
  const prefix = value < 0 ? '−' : sign && value > 0 ? '+' : '';
  const size = Math.abs(value);
  return size >= 1000 ? `${prefix}$${number(size / 1000, 2)}T` : `${prefix}$${number(size, 0)}B`;
}

const pct = (fraction, digits = 0) => numeric(fraction) ? `${number(fraction * 100, digits)}%` : '—';
const signedPct = (fraction, digits = 1) => numeric(fraction) ? `${fraction > 0 ? '+' : ''}${number(fraction * 100, digits)}%` : '—';
const monthLabel = (date) => date ? new Intl.DateTimeFormat('en-US', { timeZone: 'UTC', month: 'short', year: 'numeric' }).format(new Date(date)) : '—';
const clamp = (value, low, high) => Math.min(high, Math.max(low, value));
const tone = (value) => value > 0 ? 'good' : value < 0 ? 'warning' : 'neutral';

function relativeTime(iso, now = Date.now()) {
  const time = Date.parse(iso || '');
  if (!Number.isFinite(time)) return '';
  const minutes = Math.round((now - time) / 60_000);
  if (minutes < 1) return 'just now';
  if (minutes < 60) return `${minutes} min ago`;
  const hours = Math.round(minutes / 60);
  if (hours < 36) return `${hours} h ago`;
  return `${Math.round(hours / 24)} days ago`;
}

function lightDate(light, asOf) {
  if (!light.date) return 'No data';
  if (light.cadence === 'monthly' || light.cadence === 'quarterly') return `${monthLabel(light.date)} · ${light.cadence}`;
  return `${dateLabel(light.date)} · ${ageText(light.date, asOf)}`;
}

function ageText(date, asOf) {
  const days = Math.round((Date.parse(asOf) - Date.parse(date)) / DAY);
  return numeric(days) && days > 0 ? `${days} d old` : 'current';
}

function loadStyles(doc) {
  if (doc.head.querySelector('[data-macro-styles]')) return;
  const link = doc.createElement('link');
  link.rel = 'stylesheet';
  link.href = new URL('./macro.css', import.meta.url).href;
  link.setAttribute('data-macro-styles', '');
  doc.head.append(link);
}

const sectionHead = (id, title, lead, tools = '') => `<header class="macro-section-head">
  <div><h2 id="${id}-title">${safe(title)}</h2>${lead ? `<p class="muted">${safe(lead)}</p>` : ''}</div>${tools ? `<div class="actions">${tools}</div>` : ''}</header>`;
const statusPill = (status) => {
  const [key, label] = STATUS[status] || ['none', 'No data'];
  return `<span class="macro-status ${key}"><i aria-hidden="true"></i>${safe(label)}</span>`;
};
const checkRow = (label, met, detail = '') => `<li class="macro-check ${met == null ? 'none' : met ? 'met' : 'unmet'}">
  <span class="macro-check-mark" aria-hidden="true">${met == null ? '–' : met ? '✓' : '✕'}</span>
  <span class="macro-check-label">${safe(label)}${detail ? ` <span class="muted">${safe(detail)}</span>` : ''}</span>
  <span class="macro-check-state">${met == null ? 'No data' : met ? 'Yes' : 'No'}</span></li>`;
const macroButton = (label, name, glyph, { value, pressed, className = 'button', disabled = false } = {}) =>
  `<button type="button" class="${className}" data-macro-action="${name}"${value != null ? ` data-value="${safe(value)}"` : ''}${pressed != null ? ` aria-pressed="${pressed}"` : ''}${disabled ? ' disabled' : ''}>${glyph ? icon(glyph) : ''}${safe(label)}</button>`;
const segmentControl = (name, label, choices, selected) => `<div class="segmented" role="group" aria-label="${safe(label)}">${choices.map(([value, text]) =>
  macroButton(text, name, '', { value, pressed: String(value) === String(selected), className: '' })).join('')}</div>`;

// ---------- SVG building blocks ----------

let charts = new Map();
let chartSeq = 0;

function niceStep(span, target = 4) {
  const raw = span / target;
  const power = 10 ** Math.floor(Math.log10(raw));
  const unit = raw / power;
  return (unit <= 1 ? 1 : unit <= 2 ? 2 : unit <= 2.5 ? 2.5 : unit <= 5 ? 5 : 10) * power;
}

function yearTicks(x0, x1) {
  const first = new Date(x0).getUTCFullYear();
  const last = new Date(x1).getUTCFullYear();
  const span = Math.max(1, last - first);
  const step = [1, 2, 5, 10].find((size) => span / size <= 7) || 10;
  const ticks = [];
  for (let year = Math.ceil(first / step) * step; year <= last; year += step) {
    const time = Date.UTC(year, 0, 1);
    if (time >= x0 && time <= x1) ticks.push([time, String(year)]);
  }
  return ticks;
}

function nearestIndex(points, time) {
  let low = 0, high = points.length - 1;
  while (low < high) {
    const mid = (low + high) >> 1;
    if (points[mid][0] < time) low = mid + 1; else high = mid;
  }
  if (low > 0 && Math.abs(points[low - 1][0] - time) < Math.abs(points[low][0] - time)) return low - 1;
  return low;
}

// Line chart over dates with optional recession shading, reference lines and value bands.
function timeChart({ label, series, from = '0000-01-01', shading = [], refs = [], bands = [], format = (value) => number(value, 2), height = 210, width = 640, domain, summary = '' }) {
  const left = 46, right = 14, top = 10, bottom = 24;
  const lines = series.map((item, index) => ({ dash: ['', '5 4', '2 3', '8 3 2 3'][index % 4], ...item,
    points: (item.data || []).filter(([date, value]) => date >= from && numeric(value)).map(([date, value]) => [Date.parse(date), item.scale ? value * item.scale : value, date]) }))
    .filter(({ points }) => points.length);
  if (!lines.length) return `<div class="macro-chart-empty muted">No observations in this range.</div>`;
  const times = lines.flatMap(({ points }) => [points[0][0], points.at(-1)[0]]);
  const x0 = Math.min(...times), x1 = Math.max(...times, x0 + DAY);
  const values = lines.flatMap(({ points }) => points.map(([, value]) => value)).concat(refs.map(({ value }) => value));
  let [y0, y1] = domain || [Math.min(...values), Math.max(...values)];
  if (!domain) { const pad = (y1 - y0 || Math.abs(y1) || 1) * 0.08; y0 -= pad; y1 += pad; }
  const x = (time) => left + (time - x0) / (x1 - x0) * (width - left - right);
  const y = (value) => top + (y1 - clamp(value, y0, y1)) / (y1 - y0) * (height - top - bottom);
  const step = niceStep(y1 - y0);
  const yTicks = [];
  for (let tick = Math.ceil(y0 / step) * step; tick <= y1 + 1e-9; tick += step) yTicks.push(Number(tick.toFixed(10)));
  const grid = yTicks.map((tick) => `<line class="macro-gridline" x1="${left}" x2="${width - right}" y1="${y(tick)}" y2="${y(tick)}"/>
    <text class="macro-axis" x="${left - 6}" y="${y(tick) + 3.5}" text-anchor="end">${safe(format(tick))}</text>`).join('');
  const xAxis = yearTicks(x0, x1).map(([time, text]) => `<text class="macro-axis" x="${x(time)}" y="${height - 6}" text-anchor="middle">${text}</text>`).join('');
  const shades = shading.flatMap(({ start, end }) => {
    const a = Math.max(x0, Date.parse(start));
    const b = Math.min(x1, Date.parse(end) + 31 * DAY);
    return b > a ? [`<rect class="macro-recession-shade" x="${x(a)}" y="${top}" width="${Math.max(1.5, x(b) - x(a))}" height="${height - top - bottom}"/>`] : [];
  }).join('');
  const bandRects = bands.map(({ from: low, to: high, className }) => `<rect class="macro-band ${className}" x="${left}" width="${width - left - right}"
    y="${y(Math.min(y1, high))}" height="${Math.max(0, y(Math.max(y0, low)) - y(Math.min(y1, high)))}"/>`).join('');
  const refLines = refs.map(({ value, text, className = '' }) => value < y0 || value > y1 ? '' : `<line class="macro-ref ${className}" x1="${left}" x2="${width - right}" y1="${y(value)}" y2="${y(value)}"/>
    ${text ? `<text class="macro-ref-label" x="${width - right - 2}" y="${y(value) - 4}" text-anchor="end">${safe(text)}</text>` : ''}`).join('');
  const paths = lines.map((line) => `<path class="macro-line" style="stroke:${line.color}" ${line.dash ? `stroke-dasharray="${line.dash}"` : ''}
    d="${line.points.map(([time, value], index) => `${index ? 'L' : 'M'}${x(time).toFixed(1)} ${y(value).toFixed(1)}`).join('')}"/>`).join('');
  const id = `macro-chart-${++chartSeq}`;
  charts.set(id, { lines, x, y, x0, x1, width, left, right, top, bottom, height, format });
  const legend = lines.map((line) => `<span class="legend-item"><i class="macro-legend-mark${line.dash ? ' dashed' : ''}" style="--series-color:${line.color}"></i>${safe(line.label)}
    <strong class="mono">${safe((line.format || format)(line.points.at(-1)[1]))}</strong></span>`).join('');
  const latest = lines.map((line) => `${line.label} ${(line.format || format)(line.points.at(-1)[1])} on ${dateLabel(line.points.at(-1)[2])}`).join('; ');
  return `<figure class="macro-chart" data-macro-chart="${id}">
    <svg viewBox="0 0 ${width} ${height}" role="img" tabindex="0" aria-label="${safe(`${label}. ${summary || `Latest: ${latest}.`} Use arrow keys to read values.`)}">
      ${bandRects}${shades}${grid}${xAxis}${refLines}${paths}<g class="macro-cursor" hidden><line y1="${top}" y2="${height - bottom}"/></g>
    </svg>
    <div class="macro-chart-tip" hidden></div>
    <figcaption class="legend">${legend}${shading.length ? '<span class="legend-item"><i class="macro-shade-mark"></i>Recession (NBER)</span>' : ''}</figcaption>
  </figure>`;
}

function showChartPoint(frame, time) {
  const meta = charts.get(frame.dataset.macroChart);
  if (!meta) return;
  const base = meta.lines[0].points;
  const index = nearestIndex(base, clamp(time, meta.x0, meta.x1));
  const at = base[index][0];
  meta.active = index;
  const cursor = frame.querySelector('.macro-cursor');
  const line = cursor.querySelector('line');
  line.setAttribute('x1', meta.x(at));
  line.setAttribute('x2', meta.x(at));
  cursor.removeAttribute('hidden');
  const tip = frame.querySelector('.macro-chart-tip');
  tip.innerHTML = `<strong>${safe(dateLabel(base[index][2]))}</strong>${meta.lines.map((series) => {
    const point = series.points[nearestIndex(series.points, at)];
    return `<span><i class="macro-legend-mark" style="--series-color:${series.color}"></i>${safe(series.label)} <b class="mono">${safe((series.format || meta.format)(point[1]))}</b></span>`;
  }).join('')}`;
  tip.hidden = false;
  const fraction = meta.x(at) / meta.width;
  tip.style.left = fraction > 0.6 ? '' : `calc(${(fraction * 100).toFixed(1)}% + 10px)`;
  tip.style.right = fraction > 0.6 ? `calc(${((1 - fraction) * 100).toFixed(1)}% + 10px)` : '';
}

function hideChartPoint(frame) {
  frame.querySelector('.macro-chart-tip')?.setAttribute('hidden', '');
  frame.querySelector('.macro-cursor')?.setAttribute('hidden', '');
}

function bindCharts(root) {
  root.addEventListener('pointermove', (event) => {
    const frame = event.target.closest?.('[data-macro-chart]');
    if (!frame) return;
    const meta = charts.get(frame.dataset.macroChart);
    const box = frame.querySelector('svg').getBoundingClientRect();
    if (!meta || !box.width) return;
    const px = (event.clientX - box.left) / box.width * meta.width;
    showChartPoint(frame, meta.x0 + (px - meta.left) / (meta.width - meta.left - meta.right) * (meta.x1 - meta.x0));
  });
  root.addEventListener('pointerleave', () => root.querySelectorAll('[data-macro-chart]').forEach(hideChartPoint), true);
  root.addEventListener('focusout', (event) => { const frame = event.target.closest?.('[data-macro-chart]'); if (frame) hideChartPoint(frame); });
  root.addEventListener('keydown', (event) => {
    const frame = event.target.closest?.('[data-macro-chart]');
    const meta = frame && charts.get(frame.dataset.macroChart);
    if (!meta || !['ArrowLeft', 'ArrowRight', 'Home', 'End'].includes(event.key)) return;
    event.preventDefault();
    const base = meta.lines[0].points;
    const current = meta.active ?? base.length - 1;
    const next = event.key === 'Home' ? 0 : event.key === 'End' ? base.length - 1 : clamp(current + (event.key === 'ArrowLeft' ? -1 : 1), 0, base.length - 1);
    showChartPoint(frame, base[next][0]);
  });
}

function sparkline(values, label) {
  const points = (values || []).map((value, index) => [index, value]).filter(([, value]) => numeric(value));
  if (points.length < 2) return '<span class="macro-spark-empty muted">—</span>';
  const low = Math.min(...points.map(([, v]) => v)), high = Math.max(...points.map(([, v]) => v));
  const span = high - low || 1;
  const n = Math.max(1, values.length - 1);
  const coords = points.map(([index, value]) => `${(index / n * 100).toFixed(1)},${(22 - (value - low) / span * 20).toFixed(1)}`);
  const last = coords.at(-1).split(',');
  return `<svg class="macro-spark" viewBox="0 0 100 24" preserveAspectRatio="none" role="img" aria-label="${safe(label)}">
    <polyline points="${coords.join(' ')}"/><circle cx="${last[0]}" cy="${last[1]}" r="1.8"/></svg>`;
}

function strip(light) {
  const cells = light.strip || '';
  if (!cells) return '<span class="muted">—</span>';
  const counts = stripCounts(cells);
  const width = 100 / cells.length;
  const rects = [...cells].map((char, index) => `<rect class="s-${char === '-' ? 'n' : char}" x="${(index * width).toFixed(3)}" width="${(width + 0.02).toFixed(3)}" height="10"/>`).join('');
  return `<svg class="macro-strip" viewBox="0 0 100 10" preserveAspectRatio="none" role="img"
    aria-label="${safe(`${light.name}, monthly history from ${monthLabel(light.stripStart)}: ${counts.g} good, ${counts.a} caution, ${counts.r} warning, ${counts['-']} no reading`)}">${rects}</svg>`;
}

// Horizontal scale with colored zones and a marker for the current value.
function zoneGauge({ value, min, max, zones, label, valueText, ticks = [] }) {
  const position = (v) => (clamp(v, min, max) - min) / (max - min) * 100;
  return `<div class="macro-gauge" role="img" aria-label="${safe(label)}">
    <div class="macro-gauge-track">${zones.map(({ from, to, className }) => `<span class="${className}" style="left:${position(from)}%;width:${position(to) - position(from)}%"></span>`).join('')}
      ${numeric(value) ? `<b class="macro-gauge-marker" style="left:${position(value)}%"><span>${safe(valueText)}</span></b>` : ''}</div>
    <div class="macro-gauge-ticks" aria-hidden="true">${ticks.map(([v, text]) => `<span style="left:${position(v)}%">${safe(text)}</span>`).join('')}</div></div>`;
}

// Bar from the center for a value in -max..max.
function divergingBar(value, max = 1, className = '') {
  if (!numeric(value)) return '<span class="macro-bar empty" aria-hidden="true"></span>';
  const share = clamp(Math.abs(value) / max, 0, 1) * 50;
  return `<span class="macro-bar ${className}" aria-hidden="true"><i class="${value >= 0 ? 'up' : 'down'}" style="${value >= 0 ? 'left:50%' : `left:${50 - share}%`};width:${share}%"></i></span>`;
}

// ---------- sections ----------

function verdict(data, analysis) {
  const { outlook, quadrant, recession, cycle, lightSummary: lights = {} } = analysis;
  const posture = outlook?.posture;
  const leaning = quadrant && quadrant.raw && quadrant.raw !== quadrant.key ? QUADRANT_TEXT[quadrant.raw]?.label : null;
  const total = (lights.green || 0) + (lights.amber || 0) + (lights.red || 0) || 1;
  const phaseLabel = cycle?.phases?.[cycle.phase]?.label || PHASES.find(([key]) => key === cycle?.phase)?.[1] || '—';
  const refreshed = data.refresh?.finishedAt || data.computedAt;
  return `<section class="panel macro-verdict" aria-labelledby="macro-verdict-title">
    <div class="macro-verdict-main">
      <div class="macro-posture ${safe(posture?.key || 'none')}">
        <span class="macro-kicker" id="macro-verdict-title">3-6 month stock outlook ${helpTooltip('macro-posture-help', 'the outlook score',
          'A weighted score from -100 to +100 built from price trend, credit and financial conditions, labor and growth, recession odds and the growth/inflation regime. +30 or more reads Risk on; -30 or less reads Risk off.')}</span>
        <strong class="macro-posture-label">${safe(posture?.label || 'No reading')}</strong>
        <span class="macro-posture-score mono">${numeric(outlook?.score) ? safe(signed(outlook.score, 0)) : '—'} <small>of ±100</small></span>
        ${zoneGauge({ value: outlook?.score, min: -100, max: 100, label: `Outlook score ${signed(outlook?.score, 0)} on a scale from -100 to +100`, valueText: '',
          zones: [{ from: -100, to: -30, className: 'z-bad' }, { from: -30, to: 30, className: 'z-mid' }, { from: 30, to: 100, className: 'z-good' }],
          ticks: [[-100, '-100'], [-30, '-30'], [30, '+30'], [100, '+100']] })}
        ${outlook?.capped ? '<p class="macro-note warning-text">Capped at neutral: unemployment is rising and stocks are below trend.</p>' : ''}
      </div>
      <div class="macro-headline">
        <p>${safe(analysis.headline || '')}</p>
        <p class="muted macro-meta">Data through <strong>${safe(dateLabel(analysis.asOf || data.asOf))}</strong>${refreshed ? ` · Updated ${safe(relativeTime(refreshed))}` : ''}
          ${data.running ? ' · <span class="macro-live" role="status">Refreshing now…</span>' : ''}</p>
      </div>
    </div>
    <dl class="macro-kpis">
      <div class="macro-kpi q-${safe(quadrant?.key || 'none')}"><dt>Regime</dt><dd><strong>${safe(quadrant?.label || '—')}</strong>
        <span>${quadrant ? `since ${safe(monthLabel(quadrant.sinceDate))}` : 'No reading'}</span>
        ${leaning ? `<span class="macro-leaning">Leaning toward ${safe(leaning)}</span>` : ''}</dd></div>
      <div class="macro-kpi band-${safe(recession?.band || 'none')}"><dt>Recession odds, 12 months</dt><dd><strong class="mono">${safe(pct(recession?.probability))}</strong>
        <span>${safe(recession?.band ? `${recession.band[0].toUpperCase()}${recession.band.slice(1)}` : '—')} · ${safe(`${recession?.nowTriggered ?? 0} of 4 "now" checks`)}</span></dd></div>
      <div class="macro-kpi"><dt>Business cycle</dt><dd><strong>${safe(phaseLabel)}</strong>
        <span>${safe(analysis.inventoryCycle?.state ? `Inventory ${analysis.inventoryCycle.state.label.toLowerCase()}` : '')}</span></dd></div>
      <div class="macro-kpi"><dt>Indicator lights</dt><dd><strong class="macro-light-counts"><span class="good">${safe(lights.green ?? 0)}</span> / <span class="caution">${safe(lights.amber ?? 0)}</span> / <span class="warning">${safe(lights.red ?? 0)}</span></strong>
        <span>good / caution / warning</span>
        <span class="macro-stack" role="img" aria-label="${safe(`${lights.green ?? 0} good, ${lights.amber ?? 0} caution, ${lights.red ?? 0} warning`)}">
          <i class="good" style="width:${(lights.green || 0) / total * 100}%"></i><i class="caution" style="width:${(lights.amber || 0) / total * 100}%"></i><i class="warning" style="width:${(lights.red || 0) / total * 100}%"></i></span></dd></div>
    </dl>
  </section>`;
}

function quadrantMap(quadrant) {
  const size = 340, pad = 30, inner = size - pad * 2;
  const trail = quadrant.trail || [];
  const extent = Math.max(1, ...trail.flatMap(({ growth, inflation }) => [Math.abs(growth), Math.abs(inflation)]).filter(numeric));
  const lim = Math.min(3, Math.ceil(extent * 1.2 * 2) / 2);
  const sx = (v) => pad + (clamp(v, -lim, lim) + lim) / (2 * lim) * inner;
  const sy = (v) => pad + (lim - clamp(v, -lim, lim)) / (2 * lim) * inner;
  const mid = size / 2, half = inner / 2;
  const cells = { stagflation: [pad, pad], overheat: [mid, pad], slowdown: [pad, mid], goldilocks: [mid, mid] };
  const corner = { stagflation: [pad + 8, pad + 16, 'start'], overheat: [size - pad - 8, pad + 16, 'end'],
    slowdown: [pad + 8, size - pad - 20, 'start'], goldilocks: [size - pad - 8, size - pad - 20, 'end'] };
  const rects = Object.entries(cells).map(([key, [x, y]]) => `<rect class="macro-quad q-${key}${key === quadrant.key ? ' active' : ''}" x="${x}" y="${y}" width="${half}" height="${half}"/>`).join('');
  const labels = Object.entries(corner).map(([key, [x, y, anchor]]) => `<text class="macro-quad-label${key === quadrant.key ? ' active' : ''}" x="${x}" y="${y}" text-anchor="${anchor}">${QUADRANT_TEXT[key].label}</text>
    <text class="macro-quad-sub" x="${x}" y="${y + 13}" text-anchor="${anchor}">${QUADRANT_TEXT[key].axes}</text>`).join('');
  const band = 0.25;
  const deadBand = `<rect class="macro-deadband" x="${sx(-band)}" y="${pad}" width="${sx(band) - sx(-band)}" height="${inner}"/>
    <rect class="macro-deadband" x="${pad}" y="${sy(band)}" width="${inner}" height="${sy(-band) - sy(band)}"/>`;
  const points = trail.filter(({ growth, inflation }) => numeric(growth) && numeric(inflation));
  const path = points.map(({ growth, inflation }, index) => `${index ? 'L' : 'M'}${sx(growth).toFixed(1)} ${sy(inflation).toFixed(1)}`).join('');
  const dots = points.map(({ growth, inflation, date }, index) => {
    const opacity = (0.15 + 0.85 * index / Math.max(1, points.length - 1)).toFixed(2);
    return index === points.length - 1 ? '' : `<circle class="macro-trail-dot" cx="${sx(growth).toFixed(1)}" cy="${sy(inflation).toFixed(1)}" r="3" style="opacity:${opacity}"><title>${safe(`${monthLabel(date)}: growth ${signed(growth, 2)}, inflation ${signed(inflation, 2)}`)}</title></circle>`;
  }).join('');
  const now = points.at(-1);
  const first = points[0];
  const ticks = [-lim, 0, lim].map((v) => `<text class="macro-axis" x="${sx(v)}" y="${size - 18}" text-anchor="middle">${signed(v, 1).replace('+0.0', '0')}</text>
    <text class="macro-axis" x="${pad - 6}" y="${sy(v) + 3}" text-anchor="end">${signed(v, 1).replace('+0.0', '0')}</text>`).join('');
  const description = `Growth versus inflation map. Current reading ${QUADRANT_TEXT[quadrant.key]?.label}: growth ${signed(quadrant.growth, 2)}, inflation ${signed(quadrant.inflation, 2)}. Trail covers the last ${points.length} months.`;
  return `<svg class="macro-quadrant-map" viewBox="0 0 ${size} ${size}" role="img" aria-label="${safe(description)}">
    ${rects}${deadBand}
    <line class="macro-zero" x1="${pad}" x2="${size - pad}" y1="${mid}" y2="${mid}"/><line class="macro-zero" x1="${mid}" x2="${mid}" y1="${pad}" y2="${size - pad}"/>
    ${labels}${ticks}
    <text class="macro-axis-title" x="${mid}" y="${pad - 12}" text-anchor="middle">Inflation accelerating ↑</text>
    <text class="macro-axis-title" x="${mid}" y="${size - 8}" text-anchor="middle">Growth accelerating →</text>
    <path class="macro-trail" d="${path}"/>${dots}
    ${first ? `<text class="macro-trail-start" x="${sx(first.growth) + 6}" y="${sy(first.inflation) - 6}">${safe(monthLabel(first.date))}</text>` : ''}
    ${now ? `<circle class="macro-now-ring" cx="${sx(now.growth)}" cy="${sy(now.inflation)}" r="10"/><circle class="macro-now" cx="${sx(now.growth)}" cy="${sy(now.inflation)}" r="6"/>
      <text class="macro-now-label" x="${sx(now.growth) + (now.growth > lim / 2 ? -14 : 14)}" y="${sy(now.inflation) + 4}" text-anchor="${now.growth > lim / 2 ? 'end' : 'start'}">Now · ${safe(monthLabel(now.date))}</text>` : ''}
  </svg>`;
}

function inputTable(title, inputs, impulses, nameOf) {
  const impulse = new Map((impulses || []).map(({ id, value }) => [id, value]));
  const extra = (impulses || []).filter(({ id }) => !inputs.some((input) => input.id === id));
  const rows = inputs.map((input) => {
    const change = numeric(input.yoy) && numeric(input.yoy3mAgo) ? input.yoy - input.yoy3mAgo : null;
    return `<tr><th scope="row">${safe(input.name || nameOf(input.id))}</th><td class="mono">${safe(signedPct(input.yoy))}</td>
      <td class="mono muted">${safe(signedPct(input.yoy3mAgo))}</td>
      <td class="${change > 0 ? 'up' : change < 0 ? 'down' : ''}">${change == null ? '—' : change > 0 ? '↑ Faster' : change < 0 ? '↓ Slower' : 'Flat'}</td>
      <td class="mono">${impulse.has(input.id) ? safe(signed(impulse.get(input.id), 2)) : '—'}</td></tr>`;
  }).join('') + extra.map(({ id, value }) => `<tr><th scope="row">${safe(nameOf(id))} <span class="muted">(survey)</span></th><td>—</td><td>—</td>
      <td class="${value > 0 ? 'up' : value < 0 ? 'down' : ''}">${value > 0 ? '↑ Faster' : value < 0 ? '↓ Slower' : 'Flat'}</td><td class="mono">${safe(signed(value, 2))}</td></tr>`).join('');
  return `<div class="macro-table-block"><h4>${safe(title)}</h4><div class="table-scroll macro-table"><table>
    <thead><tr><th scope="col">Input</th><th scope="col">YoY now</th><th scope="col">3 mo ago</th><th scope="col">Direction</th><th scope="col" title="Scaled change used in the score">Impulse</th></tr></thead>
    <tbody>${rows}</tbody></table></div></div>`;
}

function regimeSection(analysis, from) {
  const { quadrant, evidence, charts: series = {} } = analysis;
  if (!quadrant) return `<section class="panel panel-body macro-section" id="macro-regime" aria-labelledby="macro-regime-title">${sectionHead('macro-regime', 'Growth and inflation regime')}
    ${empty('No regime reading', 'Growth or inflation inputs are missing.')}</section>`;
  const names = new Map((analysis.sources || []).map(({ id, name }) => [id, name]));
  const nameOf = (id) => names.get(id) || { CFNAI: 'Chicago Fed activity index' }[id] || id;
  const leaning = quadrant.raw && quadrant.raw !== quadrant.key ? QUADRANT_TEXT[quadrant.raw]?.label : null;
  const evidenceTable = evidence?.rows?.length ? `<div class="macro-table-block"><h4>How assets did in each regime ${helpTooltip('macro-evidence-help', 'the regime evidence',
    'Returns earned during each regime in published research, not after it was detected. Sharpe is return per unit of risk. Real is the yearly return after inflation.')}</h4>
    <div class="table-scroll macro-table macro-evidence"><table>
    <thead><tr><th scope="col">Asset</th>${QUADRANT_ORDER.map((key) => `<th scope="col" class="${key === quadrant.key ? 'active' : ''}">${safe(QUADRANT_TEXT[key].label)}${key === quadrant.key ? ' <span class="macro-sr">(current)</span>' : ''}</th>`).join('')}</tr></thead>
    <tbody>${evidence.rows.map((row) => `<tr><th scope="row">${safe(row.asset)}</th>${QUADRANT_ORDER.map((key) => {
      const cell = row[key] || {};
      return `<td class="${key === quadrant.key ? 'active' : ''}"><span class="mono ${cell.real > 0 ? 'up' : cell.real < 0 ? 'down' : ''}">${numeric(cell.real) ? safe(`${signed(cell.real, 1)}%`) : '—'}</span>
        ${numeric(cell.sharpe) ? `<small class="muted mono">Sharpe ${safe(number(cell.sharpe, 2))}</small>` : ''}</td>`;
    }).join('')}</tr>`).join('')}</tbody></table></div>
    <p class="muted macro-source">${safe(evidence.source || '')}</p></div>` : '';
  return `<section class="panel panel-body macro-section" id="macro-regime" aria-labelledby="macro-regime-title">
    ${sectionHead('macro-regime', 'Growth and inflation regime', 'Is growth speeding up or slowing down, and is inflation rising or cooling? The mix decides which assets tend to lead.')}
    <div class="macro-grid two">
      <div class="macro-map-block">
        ${quadrantMap(quadrant)}
        <p class="muted macro-caption">Each dot is one month (older dots are fainter). The shaded cross is a dead band: the label switches only after a clear move or two months in a row.</p>
      </div>
      <div class="macro-playbook q-${safe(quadrant.key)}">
        <h3><span class="macro-quad-chip q-${safe(quadrant.key)}">${safe(quadrant.label)}</span> <span class="muted">since ${safe(monthLabel(quadrant.sinceDate))}</span></h3>
        ${leaning ? `<p class="macro-leaning">Latest month leans toward <strong>${safe(leaning)}</strong>. The label holds until the move is clear or lasts two months.</p>` : ''}
        <p>${safe(quadrant.summary || '')}</p>
        <p class="muted mono">Growth impulse ${safe(signed(quadrant.growth, 2))} · Inflation impulse ${safe(signed(quadrant.inflation, 2))}</p>
        <div class="macro-chip-row"><span class="macro-chip-title">Tends to lead</span>${(quadrant.favored || []).map((item) => `<span class="chip macro-favored">${safe(item)}</span>`).join('')}</div>
        <div class="macro-chip-row"><span class="macro-chip-title">Tends to lag</span>${(quadrant.avoid || []).map((item) => `<span class="chip macro-avoid">${safe(item)}</span>`).join('')}</div>
        ${evidenceTable}
      </div>
    </div>
    <div class="macro-subhead"><h3>Growth and inflation impulse</h3><p class="muted">Above zero means speeding up. Scaled by each series' 10-year swings.</p></div>
    ${timeChart({ label: 'Growth and inflation impulse history', from, width: 1200, height: 230, refs: [{ value: 0, className: 'zero' }], shading: analysis.recession?.recessions,
      series: [{ label: 'Growth impulse', data: series.growthImpulse, color: 'var(--accent)', format: (value) => signed(value, 2) },
        { label: 'Inflation impulse', data: series.inflationImpulse, color: 'var(--amber)', format: (value) => signed(value, 2) }],
      format: (value) => signed(value, 1) })}
    <details class="macro-details"><summary>Inputs behind the regime</summary>
      <div class="macro-grid two">${inputTable('Growth inputs', quadrant.growthInputs || [], quadrant.growthLatestInputs, nameOf)}
        ${inputTable('Inflation inputs', quadrant.inflationInputs || [], quadrant.inflationLatestInputs, nameOf)}</div></details>
  </section>`;
}

function recessionSection(analysis, from) {
  const { recession } = analysis;
  if (!recession) return '';
  const checkDetail = (check) => {
    if (check.id === 'sahm') return numeric(check.value) ? `now ${number(check.value, 2)}` : '';
    if (check.id === 'cfnai') return numeric(check.value) ? `now ${number(check.value, 2)}` : '';
    if (check.id === 'claims') return numeric(check.value) ? `now ${signedPct(check.value)}` : '';
    if (check.id === 'coincident') return numeric(check.value) ? `${check.value} of 4 lower` : '';
    return '';
  };
  const stateText = { clear: 'No sign of a recession now', watch: 'One warning sign: watch closely', likely: 'Two or more signs: a recession may have started' }[recession.nowState] || '';
  return `<section class="panel panel-body macro-section" id="macro-recession" aria-labelledby="macro-recession-title">
    ${sectionHead('macro-recession', 'Recession risk', 'Two separate questions: will a recession start in the next 12 months, and are we in one now?')}
    <div class="macro-grid recession">
      <div class="macro-odds band-${safe(recession.band || 'none')}">
        <span class="macro-kicker">Chance of recession within 12 months ${helpTooltip('macro-recession-help', 'recession odds', recession.method || '')}</span>
        <strong class="mono">${safe(pct(recession.probability))}</strong>
        <span class="macro-band-label">${safe(recession.band ? `${recession.band[0].toUpperCase()}${recession.band.slice(1)} risk` : 'No reading')}</span>
        ${zoneGauge({ value: (recession.probability ?? NaN) * 100, min: 0, max: 100, label: `Recession probability ${pct(recession.probability)}: below 20% is low, 20 to 35% elevated, above 35% high`, valueText: '',
          zones: [{ from: 0, to: 20, className: 'z-good' }, { from: 20, to: 35, className: 'z-mid' }, { from: 35, to: 100, className: 'z-bad' }],
          ticks: [[0, '0%'], [20, '20%'], [35, '35%'], [100, '100%']] })}
        <dl class="macro-facts">
          <div><dt>Yield-curve model</dt><dd class="mono">${safe(pct(recession.probit))}</dd></div>
          <div><dt>Bond-premium model</dt><dd class="mono">${safe(pct(recession.ebp?.value))}${recession.ebp?.date ? ` <span class="muted">${safe(monthLabel(recession.ebp.date))}</span>` : ''}</dd></div>
          <div><dt>Months inverted, last 18</dt><dd class="mono">${safe(recession.inversionMonths18 ?? '—')}</dd></div>
        </dl>
      </div>
      <div class="macro-chart-block">
        <h3>12-month recession probability</h3>
        ${timeChart({ label: 'Recession probability history', from, shading: recession.recessions, domain: [0, 1], format: (value) => pct(value),
          refs: [{ value: 0.2, text: '20% elevated', className: 'caution' }, { value: 0.35, text: '35% high', className: 'warning' }],
          series: [{ label: 'Monthly reading', data: recession.history, color: 'var(--red)' }] })}
        <p class="muted macro-caption">Shaded bars are past recessions. Readings above 35% came before most of them, but with false alarms too.</p>
      </div>
      <div class="macro-now-block">
        <h3>Are we in a recession now?</h3>
        <p class="macro-now-state ${safe(recession.nowState || '')}">${safe(stateText)} <span class="muted">(${safe(recession.nowTriggered ?? 0)} of 4 triggered)</span></p>
        <ul class="macro-checks">${(recession.nowChecks || []).map((check) => checkRow(check.label, check.triggered == null ? null : check.triggered, checkDetail(check))).join('')}</ul>
        <p class="muted macro-caption">A tick means the warning sign is on.</p>
        ${recession.coincident?.length ? `<div class="table-scroll macro-table"><table><caption class="macro-sr">Coincident series</caption>
          <thead><tr><th scope="col">Activity series</th><th scope="col">6-mo change</th><th scope="col">From 12-mo high</th></tr></thead>
          <tbody>${recession.coincident.map((row) => `<tr><th scope="row">${safe(row.name)}<small class="muted">${safe(monthLabel(row.date))}</small></th>
            <td class="mono ${row.change6m < 0 ? 'down' : 'up'}">${safe(signedPct(row.change6m))}</td><td class="mono">${safe(signedPct(row.offPeak))}</td></tr>`).join('')}</tbody></table></div>` : ''}
      </div>
    </div>
  </section>`;
}

function outlookSection(analysis, from) {
  const { outlook } = analysis;
  if (!outlook) return '';
  const blocks = contributions(outlook.blocks);
  const maxPoints = Math.max(10, ...blocks.map(({ weight }) => Math.round(weight * 100)));
  const base = outlook.baseRates;
  const baseCell = (stats, key, formatter) => stats ? safe(formatter(stats[key])) : '—';
  return `<section class="panel panel-body macro-section" id="macro-outlook" aria-labelledby="macro-outlook-title">
    ${sectionHead('macro-outlook', '3-6 month outlook for stocks', 'What moves the score, how it has changed, and what happened after similar readings.')}
    <div class="macro-grid outlook">
      <div>
        <h3>What drives the score</h3>
        <ul class="macro-contrib">${blocks.map((block) => `<li>
          <div class="macro-contrib-line"><span>${safe(block.label)} <span class="muted">· weight ${safe(Math.round(block.weight * 100))}%</span></span>
            <strong class="mono ${tone(block.points)}">${block.points == null ? 'n/a' : safe(signed(block.points, 0))}</strong></div>
          ${divergingBar(block.points, maxPoints, tone(block.points))}
          <span class="muted">${safe(block.detail || '')}</span></li>`).join('')}</ul>
        <p class="muted macro-caption">Points add up to the score ${safe(signed(outlook.score, 0))}${outlook.capped ? ' (then capped at 0)' : ''}. Bars to the right help stocks; bars to the left hurt.</p>
      </div>
      <div>
        <h3>Score history</h3>
        ${timeChart({ label: 'Outlook score history', from, domain: [-100, 100], shading: analysis.recession?.recessions, format: (value) => signed(value, 0),
          bands: [{ from: 30, to: 100, className: 'z-good' }, { from: -100, to: -30, className: 'z-bad' }],
          refs: [{ value: 30, text: 'Risk on', className: 'good' }, { value: -30, text: 'Risk off', className: 'warning' }, { value: 0, className: 'zero' }],
          series: [{ label: 'Month-end score', data: (outlook.history || []).map(({ date, value }) => [date, value]), color: 'var(--blue)' }] })}
        <p class="muted macro-caption">History is rebuilt month by month from revised data with a simpler mix of inputs, so the latest point can differ from today's score.</p>
      </div>
      <div class="macro-base-rates">
        <h3>After past ${safe(outlook.posture?.label || 'similar')} readings</h3>
        ${base ? `<div class="table-scroll macro-table"><table><caption class="macro-sr">S&amp;P 500 returns after similar scores</caption>
          <thead><tr><th scope="col">S&amp;P 500</th><th scope="col">3 months</th><th scope="col">6 months</th></tr></thead>
          <tbody>
            <tr><th scope="row">Median return</th><td class="mono">${baseCell(base.m3, 'median', signedPct)}</td><td class="mono">${baseCell(base.m6, 'median', signedPct)}</td></tr>
            <tr><th scope="row">Share positive</th><td class="mono">${baseCell(base.m3, 'positive', (v) => pct(v))}</td><td class="mono">${baseCell(base.m6, 'positive', (v) => pct(v))}</td></tr>
            <tr><th scope="row">Worst</th><td class="mono down">${baseCell(base.m3, 'worst', signedPct)}</td><td class="mono down">${baseCell(base.m6, 'worst', signedPct)}</td></tr>
            <tr><th scope="row">Best</th><td class="mono up">${baseCell(base.m3, 'best', signedPct)}</td><td class="mono up">${baseCell(base.m6, 'best', signedPct)}</td></tr>
            <tr><th scope="row">Periods</th><td class="mono">${baseCell(base.m3, 'count', String)}</td><td class="mono">${baseCell(base.m6, 'count', String)}</td></tr>
          </tbody></table></div>
          <p class="muted macro-caption">${safe(base.note || '')}</p>` : '<p class="muted">Not enough history for base rates.</p>'}
      </div>
    </div>
  </section>`;
}

function lightsSection(analysis, filter) {
  const lights = analysis.lights || [];
  const asOf = analysis.asOf;
  const shown = filter === 'warn' ? lights.filter(({ status }) => status === 0 || status === -1) : lights;
  const stripStart = lights.find(({ stripStart }) => stripStart)?.stripStart;
  const groups = LIGHT_GROUPS.concat([...new Set(lights.map(({ group }) => group))].filter((group) => !LIGHT_GROUPS.includes(group)));
  const body = groups.map((group) => {
    const all = lights.filter((light) => light.group === group);
    const rows = shown.filter((light) => light.group === group);
    if (!rows.length) return '';
    const summary = ['good', 'caution', 'warning'].map((key, index) => [key, all.filter(({ status }) => status === [1, 0, -1][index]).length]);
    return `<tbody><tr class="macro-light-group"><th scope="rowgroup" colspan="5">${safe(group)} <span class="muted">${summary.map(([key, n]) => `<span class="${key}">${n} ${key}</span>`).join(' · ')}</span></th></tr>
      ${rows.map((light) => `<tr class="macro-light${light.missing ? ' missing' : ''}">
        <th scope="row"><span class="macro-light-name">${safe(light.name)}</span><small class="muted">${safe(light.rule || '')}</small></th>
        <td>${statusPill(light.status)}</td>
        <td class="macro-light-value"><strong class="mono">${safe(formatLightValue(light))}</strong><small class="muted">${safe(lightDate(light, asOf))}</small></td>
        <td class="macro-strip-cell">${strip(light)}</td>
        <td class="macro-spark-cell">${sparkline(light.spark, `${light.name}, last five years`)}</td></tr>`).join('')}</tbody>`;
  }).join('');
  const startYear = stripStart ? new Date(stripStart).getUTCFullYear() : null;
  const stripLength = lights.find(({ strip: cells }) => cells)?.strip.length || 120;
  const startMonth = stripStart ? new Date(stripStart).getUTCMonth() : 0;
  const yearMarks = startYear == null ? '' : Array.from({ length: Math.ceil(stripLength / 12) + 1 }, (_, index) => startYear + index)
    .filter((year) => year % 2 === 0).map((year) => [year, ((year - startYear) * 12 - startMonth) / stripLength * 100])
    .filter(([, left]) => left >= 0 && left <= 96).map(([year, left]) => `<span style="left:${left.toFixed(1)}%">${year}</span>`).join('');
  return `<section class="panel panel-body macro-section" id="macro-lights" aria-labelledby="macro-lights-title">
    ${sectionHead('macro-lights', 'Dashboard of lights', `${lights.length} indicators, each judged against the fixed rule shown under its name. The colored strip shows how it read each month.`,
      segmentControl('lights', 'Show indicators', [['all', 'All'], ['warn', 'Caution and warning only']], filter))}
    <div class="macro-light-legend legend" aria-hidden="true"><span class="legend-item"><i class="s-g"></i>Good</span><span class="legend-item"><i class="s-a"></i>Caution</span>
      <span class="legend-item"><i class="s-r"></i>Warning</span><span class="legend-item"><i class="s-n"></i>No reading</span></div>
    ${shown.length ? `<div class="table-scroll macro-table macro-lights-table"><table>
      <thead><tr><th scope="col">Indicator</th><th scope="col">Status</th><th scope="col">Latest</th>
        <th scope="col" class="macro-strip-head">Status by month, last ${Math.round(stripLength / 12)} years${yearMarks ? `<span class="macro-strip-axis" aria-hidden="true">${yearMarks}</span>` : ''}</th><th scope="col">5-year trend</th></tr></thead>
      ${body}</table></div>` : '<p class="muted">No indicators in caution or warning.</p>'}
  </section>`;
}

function cycleSection(analysis, from) {
  const { cycle, inventoryCycle: inventory } = analysis;
  if (!cycle) return '';
  const current = cycle.phases?.[cycle.phase];
  const track = `<ol class="macro-phase-track" aria-label="Business cycle phases">${PHASES.map(([key, label]) =>
    `<li class="${key === cycle.phase ? 'active' : ''} p-${key}"${key === cycle.phase ? ' aria-current="step"' : ''}><span>${safe(cycle.phases?.[key]?.label || label)}</span>${key === cycle.phase ? '<small>We are here</small>' : ''}</li>`).join('')}</ol>`;
  const checks = ['recession', 'early', 'late'].map((key) => {
    const list = cycle.checks?.[key] || [];
    const met = list.filter(({ met: value }) => value).length;
    return `<div class="macro-check-group"><h4>${safe(cycle.phases?.[key]?.label || key)} signs <span class="muted">${met} of ${list.length} · ${safe(PHASE_RULES[key])}</span></h4>
      <ul class="macro-checks">${list.map(({ label, met: value }) => checkRow(label, value)).join('')}</ul></div>`;
  }).join('');
  return `<section class="panel panel-body macro-section" id="macro-cycle" aria-labelledby="macro-cycle-title">
    ${sectionHead('macro-cycle', 'Business cycle and inventory cycle', 'Rules are checked in order: recession, then early, then late. If none pass, the cycle reads mid.')}
    ${track}
    <div class="macro-grid two">
      <div>
        ${current ? `<div class="macro-leaders"><div class="macro-chip-row"><span class="macro-chip-title">Sectors that tend to lead</span>${current.leaders.map((item) => `<span class="chip macro-favored">${safe(item)}</span>`).join('')}</div>
          <div class="macro-chip-row"><span class="macro-chip-title">Tend to lag</span>${current.laggards.map((item) => `<span class="chip macro-avoid">${safe(item)}</span>`).join('')}</div></div>` : ''}
        ${checks}
        ${numeric(cycle.monthsSinceRecession) ? `<p class="muted macro-caption">${safe(cycle.monthsSinceRecession)} months since the last recession month.</p>` : ''}
      </div>
      <div>
        <h3>Inventory cycle${inventory?.state ? `: <span class="macro-inv ${safe(inventory.state.key)}">${safe(inventory.state.label)}</span>` : ''}</h3>
        ${inventory?.state ? `<p>${safe(inventory.state.text)}</p>` : '<p class="muted">No reading.</p>'}
        <dl class="macro-facts">
          <div><dt>Orders minus inventories</dt><dd class="mono">${safe(signed(inventory?.ordersLessInventory, 1))} <span class="muted">3 mo ago ${safe(signed(inventory?.ordersLessInventory3mAgo, 1))}</span></dd></div>
          <div><dt>Inventory-to-sales ratio</dt><dd class="mono">${safe(number(inventory?.inventoryToSales, 2))} <span class="muted">a year ago ${safe(number(inventory?.inventoryToSales12mAgo, 2))}</span></dd></div>
        </dl>
        ${timeChart({ label: 'Philadelphia Fed new orders minus inventories, 3-month average', from, refs: [{ value: 0, className: 'zero' }], shading: analysis.recession?.recessions,
          series: [{ label: 'Orders minus inventories', data: inventory?.history, color: 'var(--lime)' }], format: (value) => signed(value, 0), height: 180 })}
        <p class="muted macro-caption">Philadelphia Fed survey, 3-month average. Above zero, orders beat inventories and factories tend to ramp up.</p>
      </div>
    </div>
  </section>`;
}

function yieldCurveChart(curve) {
  const sets = [['now', 'Now', 'var(--accent)', ''], ['threeMonths', '3 months ago', 'var(--blue)', '5 4'], ['twelveMonths', '12 months ago', 'var(--quiet)', '2 3']]
    .map(([key, label, color, dash]) => ({ label, color, dash, points: (curve?.[key] || []).filter(({ value }) => numeric(value)) })).filter(({ points }) => points.length);
  if (!sets.length) return '<p class="muted">No yield curve data.</p>';
  const tenors = curve.now.map(({ tenor }) => tenor);
  const width = 640, height = 210, left = 40, right = 14, top = 12, bottom = 24;
  const values = sets.flatMap(({ points }) => points.map(({ value }) => value));
  const low = Math.floor(Math.min(...values) * 2) / 2 - 0.25, high = Math.ceil(Math.max(...values) * 2) / 2 + 0.25;
  const x = (tenor) => left + tenors.indexOf(tenor) / Math.max(1, tenors.length - 1) * (width - left - right);
  const y = (value) => top + (high - value) / (high - low) * (height - top - bottom);
  const step = niceStep(high - low);
  const grid = [];
  for (let tick = Math.ceil(low / step) * step; tick <= high; tick += step) grid.push(`<line class="macro-gridline" x1="${left}" x2="${width - right}" y1="${y(tick)}" y2="${y(tick)}"/><text class="macro-axis" x="${left - 6}" y="${y(tick) + 3.5}" text-anchor="end">${number(tick, 1)}%</text>`);
  const lines = sets.map(({ points, color, dash }) => `<path class="macro-line" style="stroke:${color}"${dash ? ` stroke-dasharray="${dash}"` : ''} d="${points.map(({ tenor, value }, index) => `${index ? 'L' : 'M'}${x(tenor).toFixed(1)} ${y(value).toFixed(1)}`).join('')}"/>
    ${points.map(({ tenor, value }) => `<circle class="macro-curve-dot" style="fill:${color}" cx="${x(tenor).toFixed(1)}" cy="${y(value).toFixed(1)}" r="2.6"><title>${safe(`${tenor}: ${number(value, 2)}%`)}</title></circle>`).join('')}`).join('');
  const axis = tenors.map((tenor) => `<text class="macro-axis" x="${x(tenor)}" y="${height - 6}" text-anchor="middle">${safe(tenor)}</text>`).join('');
  const nowText = sets[0].points.map(({ tenor, value }) => `${tenor} ${number(value, 2)}%`).join(', ');
  return `<figure class="macro-chart"><svg viewBox="0 0 ${width} ${height}" role="img" aria-label="${safe(`Treasury yield curve on ${dateLabel(curve.date)}: ${nowText}`)}">${grid.join('')}${axis}${lines}</svg>
    <figcaption class="legend">${sets.map(({ label, color, dash }) => `<span class="legend-item"><i class="macro-legend-mark${dash ? ' dashed' : ''}" style="--series-color:${color}"></i>${safe(label)}</span>`).join('')}</figcaption></figure>
    <div class="table-scroll macro-table macro-curve-table"><table><caption class="macro-sr">Treasury yields by maturity</caption>
      <thead><tr><th scope="col">Maturity</th>${tenors.map((tenor) => `<th scope="col">${safe(tenor)}</th>`).join('')}</tr></thead>
      <tbody>${[['now', 'Now'], ['threeMonths', '3 mo ago'], ['twelveMonths', '12 mo ago']].map(([key, label]) => `<tr><th scope="row">${label}</th>${(curve[key] || []).map(({ value }) => `<td class="mono">${numeric(value) ? safe(number(value, 2)) : '—'}</td>`).join('')}</tr>`).join('')}</tbody></table></div>`;
}

function conditionsSection(analysis, from) {
  const { conditions, charts: series = {}, recession } = analysis;
  const partValue = (part) => {
    if (!numeric(part.value)) return '—';
    if (part.id === 'dollar') return signedPct(part.value);
    if (part.id === 'nfci') return number(part.value, 2);
    return `${signed(part.value, 2)} pt`;
  };
  const score = conditions?.score;
  const liquidity = conditions?.netLiquidity;
  return `<section class="panel panel-body macro-section" id="macro-conditions" aria-labelledby="macro-conditions-title">
    ${sectionHead('macro-conditions', 'Financial conditions and liquidity', 'Is money easy or hard to get? Loose conditions help stocks; tight ones hurt.')}
    <div class="macro-grid two">
      <div>
        <div class="macro-score-line"><span class="macro-kicker">Conditions score</span><strong class="mono ${tone(score)}">${safe(signed(score, 2))}</strong>
          <span class="muted">${numeric(score) ? score > 0.2 ? 'Loose: supportive' : score < -0.2 ? 'Tight: a headwind' : 'Near normal' : ''}</span></div>
        ${zoneGauge({ value: score, min: -1, max: 1, label: `Conditions score ${signed(score, 2)} from -1 (tight) to +1 (loose)`, valueText: '',
          zones: [{ from: -1, to: -0.2, className: 'z-bad' }, { from: -0.2, to: 0.2, className: 'z-mid' }, { from: 0.2, to: 1, className: 'z-good' }],
          ticks: [[-1, 'Tight'], [0, '0'], [1, 'Loose']] })}
        <ul class="macro-contrib">${(conditions?.parts || []).map((part) => `<li>
          <div class="macro-contrib-line"><span>${safe(part.label)} <span class="muted">· weight ${safe(Math.round(part.weight * 100))}%</span></span>
            <span><span class="mono muted">${safe(partValue(part))}</span> <strong class="mono ${tone(part.score)}">${safe(signed(part.score, 2))}</strong></span></div>
          ${divergingBar(part.score, 1, tone(part.score))}</li>`).join('')}</ul>
        <p class="muted macro-caption">Each part scores from -1 (tight) to +1 (loose).</p>
        <div class="macro-subhead"><h3>Fed net liquidity</h3><p class="muted">Fed balance sheet minus the Treasury account and reverse repo.</p></div>
        <dl class="macro-facts"><div><dt>Level</dt><dd class="mono">${liquidity ? safe(billions(liquidity.value)) : '—'}</dd></div>
          <div><dt>13-week change</dt><dd class="mono ${tone(liquidity?.change13w)}">${liquidity ? safe(billions(liquidity.change13w, true)) : '—'}</dd></div></dl>
        ${timeChart({ label: 'Fed net liquidity in billions of dollars', from, height: 170, series: [{ label: 'Net liquidity', data: series.netLiquidity, color: 'var(--blue)' }],
          format: (value) => billions(value) })}
      </div>
      <div>
        <h3>Treasury yield curve${analysis.yieldCurve?.date ? ` <span class="muted">${safe(dateLabel(analysis.yieldCurve.date))}</span>` : ''}</h3>
        ${yieldCurveChart(analysis.yieldCurve)}
        <div class="macro-subhead"><h3>Curve spreads</h3><p class="muted">Below zero (inverted) has come before most recessions.</p></div>
        ${timeChart({ label: 'Yield curve spreads', from, shading: recession?.recessions, refs: [{ value: 0, text: 'Inverted below', className: 'warning' }],
          series: [{ label: '10y − 3m', data: series.spread10y3m, color: 'var(--accent)' }, { label: '10y − 2y', data: series.spread10y2y, color: 'var(--amber)' }],
          format: (value) => `${number(value, 1)}`, height: 180 })}
      </div>
    </div>
    <div class="macro-grid two">
      <div><h3>Credit spreads</h3><p class="muted">Extra yield on corporate bonds over Treasuries. Rising spreads warn of stress.</p>
        ${timeChart({ label: 'Corporate credit spreads in percentage points', from, shading: recession?.recessions,
          series: [{ label: 'High-yield spread', data: series.highYield, color: 'var(--red)' }, { label: 'Baa − 10y', data: series.baa, color: 'var(--amber)' }],
          format: (value) => `${number(value, 1)}` })}</div>
      <div><h3>Chicago Fed financial conditions</h3><p class="muted">Below zero is looser than average.</p>
        ${timeChart({ label: 'Chicago Fed National Financial Conditions Index', from, shading: recession?.recessions, refs: [{ value: 0, text: 'Average', className: 'zero' }],
          series: [{ label: 'NFCI', data: series.nfci, color: 'var(--blue)' }], format: (value) => number(value, 1) })}</div>
    </div>
  </section>`;
}

function laborSection(analysis, from) {
  const { growthTrend: trend, charts: series = {}, recession } = analysis;
  const pctLevel = (value) => `${number(value, 1)}%`;
  const signal = trend?.signal;
  const claims = claimsScale(series.claims4w, from);
  return `<section class="panel panel-body macro-section" id="macro-labor" aria-labelledby="macro-labor-title">
    ${sectionHead('macro-labor', 'Labor and inflation', 'Jobs drive spending; inflation drives the Fed. Both set the path for rates and earnings.')}
    <div class="macro-grid two">
      <div class="macro-gtt">
        <h3>Growth-Trend Timing ${helpTooltip('macro-gtt-help', 'growth-trend timing', trend?.rule || '')}</h3>
        <p class="macro-gtt-signal ${safe(signal || 'none')}"><strong>${signal === 'invested' ? 'Stay invested' : signal === 'defensive' ? 'Defensive' : 'No signal'}</strong></p>
        <ul class="macro-checks">
          ${checkRow('Unemployment at or below its 12-month average', trend?.laborWorsening == null ? null : !trend.laborWorsening,
            numeric(trend?.unemployment) ? `${number(trend.unemployment, 1)}% vs ${number(trend.unemployment12m, 2)}%` : '')}
          ${checkRow('S&P 500 above its 10-month average', trend?.priceAboveTrend ?? null,
            numeric(trend?.spyClose) ? `${number(trend.spyClose, 0)} vs ${number(trend.spy10m, 0)}` : '')}
        </ul>
        <p class="muted macro-caption">${safe(trend?.rule || '')}</p>
        ${timeChart({ label: 'Unemployment rate and its 12-month average', from, shading: recession?.recessions, format: pctLevel,
          series: [{ label: 'Unemployment', data: series.unemployment, color: 'var(--accent)' }, { label: '12-month average', data: series.unemployment12m, color: 'var(--quiet)' }] })}
      </div>
      <div>
        <h3>Initial jobless claims, 4-week average</h3>
        ${timeChart({ label: 'Initial jobless claims, four-week average', from, shading: recession?.recessions, domain: claims.domain,
          series: [{ label: 'Claims', data: series.claims4w, color: 'var(--amber)' }], format: (value) => compact(value) })}
        <p class="muted macro-caption">Weekly since 2015.${claims.clipped ? ` Scale capped at ${safe(compact(claims.domain[1]))}; the 2020 spike runs off the top.` : ''}</p>
      </div>
    </div>
    <div class="macro-grid two">
      <div><h3>Inflation vs the fed funds rate</h3><p class="muted">When the policy rate sits above core inflation, policy is tight.</p>
        ${timeChart({ label: 'CPI and core CPI year over year, with the fed funds rate', from, shading: recession?.recessions, refs: [{ value: 2, text: '2% target', className: 'zero' }], format: pctLevel,
          series: [{ label: 'Core CPI YoY', data: series.coreCpiYoY, scale: 100, color: 'var(--red)' }, { label: 'CPI YoY', data: series.cpiYoY, scale: 100, color: 'var(--amber)' },
            { label: 'Fed funds', data: series.fedFunds, color: 'var(--blue)' }] })}</div>
      <div><h3>Inflation expectations and real yield</h3><p class="muted">10-year breakeven is what bond markets expect inflation to be. A high real yield is a brake on growth.</p>
        ${timeChart({ label: '10-year breakeven inflation and 10-year real yield', from, shading: recession?.recessions, refs: [{ value: 0, className: 'zero' }], format: pctLevel,
          series: [{ label: '10y breakeven', data: series.breakeven10y, color: 'var(--lime)' }, { label: '10y real yield', data: series.realYield10y, color: 'var(--blue)' }] })}</div>
    </div>
  </section>`;
}

// Caps the claims axis so one extreme spike (2020) does not flatten every other reading.
export function claimsScale(rows = [], from = '0000-01-01') {
  const values = rows.filter(([date, value]) => date >= from && numeric(value)).map(([, value]) => value).sort((a, b) => a - b);
  if (!values.length) return { domain: undefined, clipped: false };
  const rough = values[Math.floor(values.length / 2)] * 2.2;
  const step = niceStep(rough / 5);
  const cap = Math.ceil(rough / step) * step;
  const high = values.at(-1);
  return high > cap ? { domain: [Math.max(0, values[0] * 0.9), cap], clipped: true } : { domain: undefined, clipped: false };
}

function sourcesSection(analysis) {
  const sources = analysis.sources || [];
  const stale = sources.filter(isStale);
  return `<footer class="panel panel-body macro-section macro-sources" id="macro-sources" aria-labelledby="macro-sources-title">
    <h2 id="macro-sources-title">Sources</h2>
    <p>Data: FRED, Federal Reserve Bank of St. Louis; Federal Reserve Board. Not stored; refreshed twice daily.</p>
    <p class="muted">This product uses the FRED® API but is not endorsed or certified by the Federal Reserve Bank of St. Louis.</p>
    <details class="macro-details"><summary>${sources.length} series${stale.length ? ` · <span class="warning-text">${stale.length} stale</span>` : ' · all current'}</summary>
      <div class="table-scroll macro-table"><table>
        <thead><tr><th scope="col">Series</th><th scope="col">ID</th><th scope="col">Frequency</th><th scope="col">Last value</th><th scope="col">Age</th><th scope="col">Points</th></tr></thead>
        <tbody>${sources.map((source) => `<tr class="${isStale(source) ? 'stale' : ''}"><th scope="row">${safe(source.name)}</th><td class="mono">${safe(source.id)}</td><td>${safe(source.freq)}</td>
          <td>${safe(source.lastDate ? dateLabel(source.lastDate) : 'No data')}</td>
          <td class="mono">${numeric(source.ageDays) ? safe(`${source.ageDays} d`) : '—'}${isStale(source) ? ' <span class="warning-text">Stale</span>' : ''}</td>
          <td class="mono">${safe(numeric(source.observations) ? source.observations : '—')}</td></tr>`).join('')}</tbody></table></div></details>
  </footer>`;
}

function dataNotes(data, analysis) {
  const notes = [];
  const failed = data.refresh?.detail?.failed || [];
  if (data.refresh?.state === 'failed' && analysis) notes.push(notice('Last refresh failed', `${data.refresh.detail?.error || 'The data sources did not respond.'} Showing the previous reading.`));
  if (data.refresh?.state === 'partial' && failed.length) notes.push(`<p class="macro-partial muted" role="status">${icon('info')} ${safe(`${failed.length} series did not load on the last refresh and use their previous values: ${failed.map(({ id }) => id).join(', ')}.`)}</p>`);
  if (analysis?.missing?.length) notes.push(`<p class="macro-partial muted">${icon('info')} ${safe(`No data for: ${analysis.missing.join(', ')}.`)}</p>`);
  return notes.join('');
}

const SECTIONS = [['macro-regime', 'Regime'], ['macro-recession', 'Recession'], ['macro-outlook', 'Outlook'],
  ['macro-lights', 'Lights'], ['macro-cycle', 'Cycle'], ['macro-conditions', 'Conditions'], ['macro-labor', 'Labor & inflation'], ['macro-sources', 'Sources']];
const sectionNav = () => `<nav class="macro-jump" aria-label="Page sections">${SECTIONS
  .map(([id, label]) => macroButton(label, 'jump', '', { value: id, className: 'macro-jump-link' })).join('')}</nav>`;

export function macroView(data, { range = '20', lights = 'all', error = null, refreshing = false } = {}) {
  charts = new Map();
  const analysis = data?.analysis;
  const busy = refreshing || data?.running;
  const tools = macroButton(busy ? 'Refreshing…' : 'Refresh', 'refresh', 'refresh', { disabled: busy });
  const intro = heading('Macro Regime', PAGE_LEAD, tools);
  if (error) return intro + notice('Macro data is unavailable', error, macroButton('Try again', 'retry', 'refresh', { className: 'button' }), true);
  if (!analysis) {
    if (data?.refresh?.state === 'failed') return intro + notice('The first refresh failed', data.refresh.detail?.error || 'The data sources did not respond.', macroButton('Try again', 'refresh', 'refresh', { className: 'button' }), true);
    if (busy) return intro + pending('Loading economic data from FRED and the Federal Reserve. The first refresh takes about 5 to 20 seconds…');
    return intro + empty('No macro reading yet', 'The first refresh starts shortly after the workspace opens. You can also start it now.', 'chart',
      macroButton('Refresh now', 'refresh', 'refresh', { className: 'button primary' }));
  }
  const from = rangeStart(analysis.asOf, range);
  return `${intro}${dataNotes(data, analysis)}${verdict(data, analysis)}
    <div class="macro-toolbar">${sectionNav()}<div class="macro-range"><span class="muted">Chart range</span>${segmentControl('range', 'Chart range', RANGES, range)}</div></div>
    ${regimeSection(analysis, from)}${recessionSection(analysis, from)}${outlookSection(analysis, from)}${lightsSection(analysis, lights)}
    ${cycleSection(analysis, from)}${conditionsSection(analysis, from)}${laborSection(analysis, from)}${sourcesSection(analysis)}`;
}

// ---------- page controller ----------

export async function render(env, { pollMs = POLL_MS } = {}) {
  const doc = env.main.ownerDocument;
  loadStyles(doc);
  const ui = env.state;
  ui.range ||= RANGES.some(([value]) => value === env.params?.range) ? env.params.range : '20';
  ui.lights ||= 'all';
  const root = doc.createElement('div');
  root.className = 'macro-page';
  env.main.replaceChildren(root);
  let data = null, error = null, refreshing = false, timer = null, userRefresh = false;
  const active = () => !env.signal?.aborted && (env.isActive?.() ?? true) && root.isConnected;

  function paint(focus) {
    if (!active()) return;
    const scroll = doc.defaultView?.scrollY;
    root.innerHTML = macroView(data, { range: ui.range, lights: ui.lights, error, refreshing });
    bindHelpTooltips(root);
    if (focus) root.querySelector(`[data-macro-action="${focus}"][aria-pressed="true"]`)?.focus({ preventScroll: true });
    if (numeric(scroll) && scroll && doc.defaultView.scrollY !== scroll) doc.defaultView.scrollTo?.(0, scroll);
  }
  function schedule() {
    clearTimeout(timer);
    if (!active() || !data?.running) return;
    timer = setTimeout(() => load().catch(() => {}), pollMs);
  }
  async function load() {
    try {
      const wasRunning = data?.running;
      data = await env.api('macro', { plain: true, signal: env.signal });
      error = null;
      if (wasRunning && !data.running && userRefresh) {
        userRefresh = false;
        env.toast?.(data.refresh?.state === 'failed' ? `Macro refresh failed: ${data.refresh.detail?.error || 'unknown error'}` : 'Macro data refreshed');
      }
    } catch (failure) {
      if (failure?.name === 'AbortError' || !active()) return;
      error = failure?.message || 'Could not load macro data.';
    }
    paint();
    schedule();
  }
  async function refresh() {
    if (refreshing || data?.running) return;
    refreshing = true;
    paint();
    try {
      data = await env.api('macro/refresh', { plain: true, method: 'POST', body: {}, signal: env.signal });
      error = null;
      userRefresh = true;
    } catch (failure) {
      if (failure?.name !== 'AbortError') env.toast?.(failure?.message || 'Could not start the refresh.');
    } finally {
      refreshing = false;
    }
    paint();
    if (data?.running) schedule();
    else await load();
  }
  const actions = {
    refresh,
    retry: () => { error = null; paint(); return load(); },
    range(value) {
      if (!RANGES.some(([key]) => key === value)) return;
      ui.range = value;
      env.replaceParams?.({ range: value === '20' ? null : value });
      paint('range');
    },
    lights(value) { ui.lights = value === 'warn' ? 'warn' : 'all'; paint('lights'); },
    jump(id) {
      const target = SECTIONS.some(([key]) => key === id) ? doc.getElementById(id) : null;
      target?.scrollIntoView?.({ behavior: 'smooth', block: 'start' });
      target?.querySelector('h2')?.setAttribute('tabindex', '-1');
      target?.querySelector('h2')?.focus({ preventScroll: true });
    },
  };
  root.addEventListener('click', (event) => {
    const control = event.target.closest?.('[data-macro-action]');
    if (!control || control.disabled || !root.contains(control)) return;
    actions[control.dataset.macroAction]?.(control.dataset.value);
  });
  bindCharts(root);
  env.signal?.addEventListener('abort', () => clearTimeout(timer), { once: true });
  root.innerHTML = heading('Macro Regime', PAGE_LEAD) + pending('Loading macro data…');
  await load();
}
