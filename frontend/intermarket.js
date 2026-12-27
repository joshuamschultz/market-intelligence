// Intermarket Analysis: regime, rotation, groups, heatmap, rank momentum, ratios, snapshot table and correlations for ~200 ETFs.
import { bindHelpTooltips, chip, compact, dateLabel, empty, heading, helpTooltip, icon, notice, number, numeric, option, panelHead, pending,
  percent, rate, safe, segment, signed, tradingViewUrl } from './ui.js';

const POLL_MS = 3000;
const STYLE_ATTRIBUTE = 'data-intermarket-styles';

export const TABS = [['next', "What's next"], ['risk', 'Risk & reward'], ['rotation', 'Rotation'], ['groups', 'Groups'], ['heatmap', 'Heatmap'],
  ['momentum', 'Rank momentum'], ['ratios', 'Ratios'], ['snapshot', 'Snapshot'], ['correlation', 'Correlation']];
const TAB_KEYS = new Set(TABS.map(([key]) => key));

const QUADRANTS = {
  leading: { label: 'Leading', tone: 'green', order: 1 }, weakening: { label: 'Weakening', tone: 'amber', order: 2 },
  lagging: { label: 'Lagging', tone: 'red', order: 4 }, improving: { label: 'Improving', tone: 'blue', order: 3 },
};
// Reward/risk zones from the backend (rrQuadrant). Cash is T-bills, the hurdle.
const RR = {
  favor: { label: 'Favor', tone: 'green', text: 'Strong reward, lower risk' }, aggressive: { label: 'Aggressive', tone: 'amber', text: 'Strong reward, high risk' },
  shelter: { label: 'Shelter', tone: 'blue', text: 'Weak reward, lower risk' }, avoid: { label: 'Avoid', tone: 'red', text: 'Weak reward, high risk' },
  cash: { label: 'Cash', tone: 'muted', text: 'T-bills, the hurdle to beat' },
};
const RR_KEYS = ['favor', 'aggressive', 'shelter', 'avoid', 'cash'];
const RR_SORT = { favor: 4, shelter: 3, aggressive: 2, avoid: 1, cash: 0 };
const PHASES = [['early', 'Early cycle'], ['mid', 'Mid cycle'], ['late', 'Late cycle'], ['recession', 'Recession']];
const PHASE_LABEL = Object.fromEntries(PHASES);
const RRG_GROUPS = [['sector', 'Sectors'], ['industry', 'Industries'], ['style', 'Styles'], ['country', 'Countries'], ['bond', 'Bonds'],
  ['commodity', 'Commodities'], ['currency', 'Currencies'], ['theme', 'Themes'], ['index', 'Indexes'], ['groups', 'Asset classes']];
const RRG_KEYS = new Set(RRG_GROUPS.map(([key]) => key));
const SECTOR_BLOCS = [
  ['Defensive', ['XLP', 'XLU', 'XLV'], 'Staples, utilities, health care'],
  ['Cyclical', ['XLY', 'XLI', 'XLB', 'XLF', 'XLE'], 'Discretionary, industrials, materials, financials, energy'],
  ['Growth', ['XLK', 'XLC'], 'Technology, communication services'],
];

// ---------- formatting ----------

const pct = (value, digits = 1) => rate(value, digits);
const scoreText = (value) => numeric(value) ? number(value, 0) : '—';
const tone = (value) => value > 0 ? 'positive' : value < 0 ? 'negative' : '';
const share = (value) => numeric(value) ? percent(value * 100, 0) : '—';
const timeLabel = (value) => value && !Number.isNaN(Date.parse(value))
  ? new Intl.DateTimeFormat('en-US', { month: 'short', day: 'numeric', hour: 'numeric', minute: '2-digit' }).format(new Date(value)) : '—';
const quadrantChip = (quadrant) => QUADRANTS[quadrant]
  ? `<span class="im-quad im-${QUADRANTS[quadrant].tone}">${safe(QUADRANTS[quadrant].label)}</span>` : '<span class="muted">—</span>';
const rrChip = (zone) => RR[zone] ? `<span class="im-quad im-${RR[zone].tone}">${safe(RR[zone].label)}</span>` : '<span class="muted">—</span>';
const strength = (trend) => !numeric(trend) ? null : trend >= 4 ? 'strong' : trend >= 2 ? 'mixed' : 'weak';
export const stateKey = (quadrant, trend) => quadrant && numeric(trend) ? `${quadrant}:${strength(trend)}` : null;

export function trendDots(trend) {
  if (!numeric(trend)) return '<span class="muted">—</span>';
  return `<span class="im-dots im-dots-${strength(trend)}" role="img" aria-label="Trend ${trend} of 5" title="Trend ${trend} of 5">${
    [0, 1, 2, 3, 4].map((index) => `<i${index < trend ? ' class="on"' : ''}></i>`).join('')}</span>`;
}

const ARROWS = { up: ['↑', 'Up', 'positive'], down: ['↓', 'Down', 'negative'], flat: ['→', 'Flat', 'im-flat'] };
function arrow(value, scope = '') {
  const entry = ARROWS[value];
  if (!entry) return '<span class="muted" aria-label="Unavailable">·</span>';
  return `<span class="im-dir ${entry[2]}" title="${safe(`${scope} ${entry[1]}`.trim())}"><span aria-hidden="true">${entry[0]}</span><span class="sr-only">${safe(`${scope} ${entry[1]}`.trim())}</span></span>`;
}

// ---------- color scales ----------

const NEGATIVE = [148, 50, 64];
const NEUTRAL = [31, 43, 51];
const POSITIVE = [28, 116, 84];

/** Diverging background for a value on a symmetric scale [-limit, limit]. */
// Correlation is neither good nor bad, so it uses blue (moves together) and amber (moves opposite) instead of green and red.
const TOGETHER = [44, 78, 140];
const OPPOSITE = [130, 96, 40];

const mix = (end, weight) => `rgb(${NEUTRAL.map((channel, index) => Math.round(channel + (end[index] - channel) * weight)).join(', ')})`;

export function divergingColor(value, limit, palette = 'gain') {
  if (!numeric(value) || !(limit > 0)) return 'transparent';
  const weight = Math.min(1, Math.abs(value) / limit);
  return mix(palette === 'corr' ? (value < 0 ? OPPOSITE : TOGETHER) : value < 0 ? NEGATIVE : POSITIVE, weight);
}

/** Cut points for a risk metric: sign 1 when higher is riskier, -1 when lower (more negative) is riskier. */
export function riskScale(values, sign = 1, low = 0.1, high = 0.9) {
  const sorted = values.filter(numeric).map((value) => value * sign).sort((a, b) => a - b);
  if (sorted.length < 2) return null;
  const at = (quantile) => sorted[Math.min(sorted.length - 1, Math.floor(sorted.length * quantile))];
  return { lo: at(low), hi: at(high), sign };
}

/** Sequential neutral-to-red background for risk metrics. Low risk is neutral, never green. */
export function riskColor(value, scale) {
  if (!numeric(value) || !scale) return 'transparent';
  const span = scale.hi - scale.lo;
  return mix(NEGATIVE, span > 0 ? Math.max(0, Math.min(1, (value * scale.sign - scale.lo) / span)) : 0);
}

/** Symmetric limit from the given quantile of absolute values so one outlier does not wash out the scale. */
export function symmetricLimit(values, quantile = 0.9, floor = 0.005) {
  const sorted = values.filter(numeric).map(Math.abs).sort((a, b) => a - b);
  if (!sorted.length) return floor;
  return Math.max(floor, sorted[Math.min(sorted.length - 1, Math.floor(sorted.length * quantile))]);
}

// ---------- small charts ----------

export function sparkline(values, { label, width = 120, height = 32, baseline = null, neutral = false } = {}) {
  const points = (values || []).map((value, index) => [index, value]).filter(([, value]) => numeric(value));
  if (points.length < 2) return '<span class="muted">—</span>';
  const ys = points.map(([, value]) => value);
  if (numeric(baseline)) ys.push(baseline);
  const min = Math.min(...ys); const max = Math.max(...ys); const span = max - min || 1;
  const x = (index) => 1 + (index / Math.max(1, values.length - 1)) * (width - 4);
  const y = (value) => height - 2 - ((value - min) / span) * (height - 4);
  const path = points.map(([index, value], k) => `${k ? 'L' : 'M'}${x(index).toFixed(1)} ${y(value).toFixed(1)}`).join('');
  const [lastIndex, lastValue] = points.at(-1);
  const up = lastValue >= points[0][1];
  return `<svg class="im-spark ${neutral ? 'neutral' : up ? 'up' : 'down'}" viewBox="0 0 ${width} ${height}" role="img" aria-label="${safe(label)}">
    ${numeric(baseline) ? `<line class="im-spark-base" x1="0" x2="${width}" y1="${y(baseline).toFixed(1)}" y2="${y(baseline).toFixed(1)}"/>` : ''}
    <path d="${path}"/><circle cx="${x(lastIndex).toFixed(1)}" cy="${y(lastValue).toFixed(1)}" r="2"/></svg>`;
}

const bar = (value, max = 100, label = '', style = '') => numeric(value)
  ? `<span class="im-bar${style ? ` ${style}` : ''}" role="img" aria-label="${safe(label || number(value, 0))}"><i style="width:${Math.max(0, Math.min(100, (value / max) * 100)).toFixed(1)}%"></i></span>` : '';

// Gauge from -100 to 100 with a marker; color plus text.
function gauge(value, label) {
  const position = numeric(value) ? ((Math.max(-100, Math.min(100, value)) + 100) / 200) * 100 : null;
  return `<svg class="im-gauge" viewBox="0 0 200 22" role="img" aria-label="${safe(label)}">
    <defs><linearGradient id="im-gauge-fill"><stop offset="0" stop-color="var(--red)"/><stop offset=".5" stop-color="#3a4a53"/><stop offset="1" stop-color="var(--green)"/></linearGradient></defs>
    <rect x="0" y="7" width="200" height="8" rx="4" fill="url(#im-gauge-fill)" opacity=".75"/>
    <line x1="100" x2="100" y1="3" y2="19" class="im-gauge-mid"/>
    ${position == null ? '' : `<circle cx="${(position * 2).toFixed(1)}" cy="11" r="6" class="im-gauge-marker"/>`}</svg>`;
}

// ---------- relative rotation graph ----------

const finitePoint = (point) => point && numeric(point.ratio) && numeric(point.momentum);

/** Symmetric half-widths around 100 for both axes, padded so every tail fits. */
export function rrgDomain(items, minimum = 1) {
  let dx = 0; let dy = 0;
  for (const item of items) {
    for (const point of item.tail || []) {
      if (!finitePoint(point)) continue;
      dx = Math.max(dx, Math.abs(point.ratio - 100));
      dy = Math.max(dy, Math.abs(point.momentum - 100));
    }
  }
  return { dx: Math.max(minimum, dx * 1.12), dy: Math.max(minimum, dy * 1.12) };
}

function niceStep(half) {
  for (const step of [0.25, 0.5, 1, 2, 2.5, 5, 10, 20]) if (half / step <= 4) return step;
  return 50;
}

function rrgChart(items, { label, small = false, tails = true } = {}) {
  const width = small ? 260 : 680; const height = small ? 200 : 500;
  const m = small ? { top: 8, right: 10, bottom: 18, left: 26 } : { top: 14, right: 18, bottom: 36, left: 46 };
  const plotted = items.filter((item) => (item.tail || []).some(finitePoint));
  const { dx, dy } = rrgDomain(plotted);
  const x = (value) => m.left + ((value - (100 - dx)) / (2 * dx)) * (width - m.left - m.right);
  const y = (value) => height - m.bottom - ((value - (100 - dy)) / (2 * dy)) * (height - m.top - m.bottom);
  const cx = x(100); const cy = y(100);
  const [left, right, top, bottom] = [m.left, width - m.right, m.top, height - m.bottom];
  const quad = (q, x1, y1, x2, y2) => `<rect class="im-rrg-bg im-${QUADRANTS[q].tone}" x="${x1.toFixed(1)}" y="${y1.toFixed(1)}" width="${(x2 - x1).toFixed(1)}" height="${(y2 - y1).toFixed(1)}"/>`;
  const quadLabel = (q, px, py, anchor) => small ? '' : `<text class="im-rrg-qlabel im-${QUADRANTS[q].tone}" x="${px}" y="${py}" text-anchor="${anchor}">${QUADRANTS[q].label}</text>`;
  const ticks = (half, scale, axis) => {
    const step = niceStep(half); const out = [];
    for (let value = Math.ceil((100 - half) / step) * step; value <= 100 + half + 1e-9; value += step) {
      if (Math.abs(value - 100) < 1e-9) continue;
      const position = scale(value).toFixed(1);
      out.push(axis === 'x'
        ? `<line class="im-grid" x1="${position}" x2="${position}" y1="${top}" y2="${bottom}"/>${small ? '' : `<text class="im-axis" x="${position}" y="${bottom + 14}" text-anchor="middle">${number(value, step < 1 ? 1 : 0)}</text>`}`
        : `<line class="im-grid" x1="${left}" x2="${right}" y1="${position}" y2="${position}"/>${small ? '' : `<text class="im-axis" x="${left - 6}" y="${Number(position) + 4}" text-anchor="end">${number(value, step < 1 ? 1 : 0)}</text>`}`);
    }
    return out.join('');
  };
  const series = plotted.map((item) => {
    const points = item.tail.filter(finitePoint).map((point) => [x(point.ratio), y(point.momentum), point]);
    const toneName = QUADRANTS[item.quadrant]?.tone || 'muted';
    const [hx, hy] = points.at(-1);
    let head = `<circle class="im-rrg-head" cx="${hx.toFixed(1)}" cy="${hy.toFixed(1)}" r="${small ? 4 : 5}"/>`;
    if (points.length > 1) {
      const [px, py] = points.at(-2);
      const angle = Math.atan2(hy - py, hx - px);
      if (Math.hypot(hy - py, hx - px) > 0.5) {
        const size = small ? 7 : 9;
        const tip = [hx + Math.cos(angle) * size, hy + Math.sin(angle) * size];
        const wing = (sign) => [hx + Math.cos(angle + sign * 2.4) * size * 0.6, hy + Math.sin(angle + sign * 2.4) * size * 0.6];
        head += `<path class="im-rrg-arrow" d="M${tip.map((v) => v.toFixed(1)).join(' ')}L${wing(1).map((v) => v.toFixed(1)).join(' ')}L${wing(-1).map((v) => v.toFixed(1)).join(' ')}Z"/>`;
      }
    }
    const trail = tails && points.length > 1 ? `<polyline class="im-rrg-tail" points="${points.map(([px, py]) => `${px.toFixed(1)},${py.toFixed(1)}`).join(' ')}"/>
      ${points.slice(0, -1).map(([px, py], index) => `<circle class="im-rrg-dot" cx="${px.toFixed(1)}" cy="${py.toFixed(1)}" r="${(1.4 + (index / points.length) * 1.6).toFixed(1)}" opacity="${(0.2 + (index / points.length) * 0.6).toFixed(2)}"/>`).join('')}` : '';
    const last = points.at(-1)[2];
    const description = `${item.label}${item.name && item.name !== item.label ? ` ${item.name}` : ''}: ${QUADRANTS[item.quadrant]?.label || 'Unclassified'}, RS-Ratio ${number(last.ratio, 2)}, RS-Momentum ${number(last.momentum, 2)}${numeric(item.heading) ? `, heading ${number(item.heading, 0)} degrees` : ''}`;
    return `<g class="im-rrg-point im-${toneName}" data-im-rrg="${safe(item.id)}"${small ? '' : ' tabindex="0"'} role="img" aria-label="${safe(description)}">
      <title>${safe(description)}</title>${trail}${head}
      ${small ? '' : `<text class="im-rrg-label" x="${(hx + 8).toFixed(1)}" y="${(hy - 7).toFixed(1)}">${safe(item.label)}</text>`}</g>`;
  }).join('');
  return `<svg class="im-rrg${small ? ' im-rrg-small' : ''}" viewBox="0 0 ${width} ${height}" role="group" aria-label="${safe(label)}">
    ${quad('improving', left, top, cx, cy)}${quad('leading', cx, top, right, cy)}${quad('lagging', left, cy, cx, bottom)}${quad('weakening', cx, cy, right, bottom)}
    ${ticks(dx, x, 'x')}${ticks(dy, y, 'y')}
    <line class="im-axis-line" x1="${cx.toFixed(1)}" x2="${cx.toFixed(1)}" y1="${top}" y2="${bottom}"/><line class="im-axis-line" x1="${left}" x2="${right}" y1="${cy.toFixed(1)}" y2="${cy.toFixed(1)}"/>
    ${quadLabel('improving', left + 8, top + 16, 'start')}${quadLabel('leading', right - 8, top + 16, 'end')}
    ${quadLabel('lagging', left + 8, bottom - 8, 'start')}${quadLabel('weakening', right - 8, bottom - 8, 'end')}
    ${small ? '' : `<text class="im-axis-title" x="${(left + right) / 2}" y="${height - 4}" text-anchor="middle">RS-Ratio (relative strength vs SPY) →</text>
    <text class="im-axis-title" transform="translate(12 ${(top + bottom) / 2}) rotate(-90)" text-anchor="middle">RS-Momentum →</text>`}
    ${series}</svg>`;
}

// ---------- rank history (bump chart) ----------

/** Rank of each row inside the given set for every week of scoreHistory (1 = best). */
export function rankHistory(rows) {
  const weeks = Math.max(0, ...rows.map((row) => row.scoreHistory?.length || 0));
  const ranks = rows.map(() => new Array(weeks).fill(null));
  for (let week = 0; week < weeks; week++) {
    rows.map((row, index) => [index, row.scoreHistory?.[week]]).filter(([, value]) => numeric(value))
      .sort((a, b) => b[1] - a[1]).forEach(([index], position) => { ranks[index][week] = position + 1; });
  }
  return rows.map((row, index) => {
    const list = ranks[index];
    const first = list.find(numeric); const last = [...list].reverse().find(numeric);
    return { row, ranks: list, change: numeric(first) && numeric(last) ? first - last : null };
  });
}

function bumpChart(entries, { weeks = [], mode = 'rank', label }) {
  const count = entries.length;
  const width = 760; const height = Math.max(260, count * 19 + 50);
  const m = { top: 14, right: 96, bottom: 28, left: 52 };
  const length = Math.max(2, ...entries.map((entry) => entry.ranks.length));
  const x = (index) => m.left + (index / (length - 1)) * (width - m.left - m.right);
  const y = mode === 'rank'
    ? (rank) => m.top + ((rank - 1) / Math.max(1, count - 1)) * (height - m.top - m.bottom)
    : (score) => m.top + ((100 - score) / 100) * (height - m.top - m.bottom);
  const valuesOf = (entry) => mode === 'rank' ? entry.ranks : entry.row.scoreHistory || [];
  const sorted = [...entries].sort((a, b) => (a.highlight ? 1 : 0) - (b.highlight ? 1 : 0));
  const gridValues = mode === 'rank' ? [] : [0, 25, 50, 75, 100];
  const tickWeeks = [0, Math.floor((length - 1) / 2), length - 1];
  return `<svg class="im-bump" viewBox="0 0 ${width} ${height}" role="group" aria-label="${safe(label)}">
    ${gridValues.map((value) => `<line class="im-grid" x1="${m.left}" x2="${width - m.right}" y1="${y(value).toFixed(1)}" y2="${y(value).toFixed(1)}"/><text class="im-axis" x="${m.left - 8}" y="${(y(value) + 4).toFixed(1)}" text-anchor="end">${value}</text>`).join('')}
    ${tickWeeks.map((index) => weeks[index] ? `<text class="im-axis" x="${x(index).toFixed(1)}" y="${height - 8}" text-anchor="middle">${safe(dateLabel(weeks[index], true))}</text>` : '').join('')}
    ${sorted.map((entry) => {
      const values = valuesOf(entry);
      const points = values.map((value, index) => numeric(value) ? [x(index), y(value)] : null).filter(Boolean);
      if (points.length < 2) return '';
      const lastValue = [...values].reverse().find(numeric); const firstValue = values.find(numeric);
      const cls = entry.highlight ? `im-bump-line ${entry.highlight}` : 'im-bump-line';
      const text = `${entry.row.symbol} ${entry.row.name}: ${mode === 'rank' ? `rank ${firstValue} to ${lastValue} of ${count}` : `score ${scoreText(firstValue)} to ${scoreText(lastValue)}`}`;
      const [lx, ly] = points.at(-1); const [fx, fy] = points[0];
      return `<g class="${cls}" tabindex="0" role="img" aria-label="${safe(text)}"><title>${safe(text)}</title>
        <polyline points="${points.map(([px, py]) => `${px.toFixed(1)},${py.toFixed(1)}`).join(' ')}"/><circle cx="${lx.toFixed(1)}" cy="${ly.toFixed(1)}" r="3"/>
        <text class="im-bump-label" x="${(lx + 7).toFixed(1)}" y="${(ly + 4).toFixed(1)}">${safe(entry.row.symbol)} ${mode === 'rank' ? `#${lastValue}` : scoreText(lastValue)}</text>
        ${entry.highlight ? `<text class="im-bump-label im-bump-start" x="${(fx - 7).toFixed(1)}" y="${(fy + 4).toFixed(1)}" text-anchor="end">${safe(entry.row.symbol)}</text>` : ''}</g>`;
    }).join('')}</svg>`;
}

// ---------- snapshot columns ----------

const QUADRANT_SORT = { leading: 4, improving: 3, weakening: 2, lagging: 1 };
const DIR_VALUE = { up: 1, flat: 0, down: -1 };

export const BANDS = [['score', 'Score'], ['rr', 'Reward and risk'], ['returns', 'Returns'], ['trend', 'Trend'], ['rs', 'Relative strength'],
  ['timing', 'Entry timing'], ['risk', 'Volatility and tail'], ['corr', 'Correlation to SPY'], ['flow', 'Flow']];

// Plain-language help for every reward and risk metric. "Higher is riskier" style direction is always stated.
const HELP = {
  rewardScore: 'Average of the momentum and strength scores, 0 to 100. 50 and above counts as strong reward. Capped below 50 when the fund trails T-bills over both 6 and 12 months.',
  riskScore: '0 to 100, higher is riskier. Ranks every ETF on volatility 20%, tail loss 20%, Ulcer index 15%, volatility regime 15%, max drawdown 10%, down-day capture 10% and beta 10%. 50 and above is high risk.',
  rrQuadrant: 'Favor: strong reward, lower risk. Aggressive: strong reward, high risk. Shelter: weak reward, lower risk. Avoid: weak reward, high risk. Cash: T-bills, the hurdle to beat.',
  momentumScore: '0 to 100 rank of blended 1 to 12-month momentum, weighted momentum and how steady the trend is. Higher is stronger.',
  strengthScore: '0 to 100 rank of nearness to the 52-week high, return relative to SPY over 3 and 6 months, and beta-adjusted return. Higher is stronger.',
  pctOfHigh: 'Price as a share of its 52-week closing high. 100% is at the high. Far below the high is a warning sign.',
  atrOffHigh: 'Distance below the 52-week high in units of normal daily range (ATR), so calm and wild funds compare fairly. Bigger is worse.',
  daysSinceHigh: 'Trading days since the 52-week closing high. A long wait means the high is getting stale.',
  rel3m: 'Return relative to SPY over 3 months (log scale). Above zero beat SPY, below zero lagged.',
  rel6m: 'Return relative to SPY over 6 months (log scale). Above zero beat SPY, below zero lagged.',
  alpha3m: 'Return vs SPY over 3 months after adjusting for beta, so a fund gets no credit just for swinging more. Below zero is a lag.',
  alpha6m: 'Return vs SPY over 6 months after adjusting for beta, so a fund gets no credit just for swinging more. Below zero is a lag.',
  residualMomentum: 'How steadily the fund beat SPY after beta over 6 months, per unit of noise (annualized information ratio). Below -0.5 is a steady laggard.',
  corr63: 'Correlation of daily returns with SPY over a quarter (63 days). 1 moves in step, 0 is unrelated, below 0 moves opposite. Not good or bad by itself.',
  corr126: 'Correlation of daily returns with SPY over half a year (126 days). 1 moves in step, 0 is unrelated, below 0 moves opposite.',
  corr252: 'Correlation of daily returns with SPY over a year (252 days). 1 moves in step, 0 is unrelated, below 0 moves opposite.',
  downCorr: 'Correlation with SPY on SPY down days only. This is the protection that matters. Below 0.3 is marked as a diversifier: it tends to hold up when stocks fall.',
  corrShift: 'Quarter correlation minus 1-year correlation. Positive means it moves more with stocks lately, so it diversifies less than before.',
  beta: 'How much it moves for each 1% move in SPY. Above 1 swings more than the market, which is more risk.',
  upCapture: 'Average move on SPY up days relative to SPY. Above 1 gains more than SPY when stocks rise.',
  downCapture: 'Average move on SPY down days relative to SPY. Above 1 falls harder than SPY. Higher is riskier.',
  vol20: 'Annualized 20-day volatility of daily closes. Higher means bigger swings.',
  vol60: 'Annualized 60-day volatility of daily closes. Higher means bigger swings.',
  volYZ: 'Annualized 63-day volatility from open, high, low and close (Yang-Zhang). Catches gaps and intraday swings. Higher is riskier.',
  volEwma: 'Annualized volatility that weights recent days most (RiskMetrics). Reacts fast to new turbulence. Higher is riskier.',
  volPct: 'Today\'s 21-day volatility ranked against this fund\'s own last 3 years, 0 to 100. Above 80 is unusually turbulent for it. Below 20 is calm.',
  downsideVol: 'Annualized volatility of down days only (semi-deviation). Higher means sharper drops.',
  cvar95: 'Average of the worst 5% of daily returns over the last year: a typical very bad day. More negative is riskier.',
  ulcer: 'Ulcer index: depth and length of drawdowns over a year in one number. Higher means more time spent under water.',
  maxDrawdown1y: 'Biggest fall from a peak to a low in the last year. More negative is riskier.',
  drawdown: 'Distance below the highest close in the full price history. More negative is deeper under water.',
  sortino6m: '6-month return per unit of downside volatility. Higher is better. Below 0 lost money.',
  rewardRisk: 'Martin ratio: 12-month return divided by the Ulcer index. Return earned per unit of drawdown pain. Higher is better. Below 0 lost money.',
  stopRisk: 'A 3-ATR volatility stop as a share of price: roughly what you give up if a normal stop is hit. Higher is riskier.',
  atrPct: '14-day average true range as a share of price: the normal daily swing. Higher is riskier.',
};

export const COLUMNS = [
  { key: 'rank', label: 'Rank', band: 'score', kind: 'int', ascending: true, help: 'Composite rank across the universe. 1 is best. Duplicates are not ranked.' },
  { key: 'score', label: 'Score', band: 'score', kind: 'score', help: '0-100 composite: blended momentum 35%, relative strength vs SPY 25%, trend 20%, distance from high 10%, stability 10%.' },
  { key: 'groupRank', label: 'In group', band: 'score', kind: 'score', help: 'Percentile of the score inside its own group.' },
  { key: 'scoreChange4w', label: 'Δ 4W', band: 'score', kind: 'delta', help: 'Change in weekly score over 4 weeks.' },
  { key: 'scoreChange13w', label: 'Δ 13W', band: 'score', kind: 'delta', help: 'Change in weekly score over 13 weeks.' },
  { key: 'rewardScore', label: 'Reward', band: 'rr', kind: 'score', help: HELP.rewardScore },
  { key: 'riskScore', label: 'Risk', band: 'rr', kind: 'risk', help: HELP.riskScore },
  { key: 'rrQuadrant', label: 'Zone', band: 'rr', kind: 'rrq', value: (row) => RR_SORT[row.rrQuadrant] ?? null, help: HELP.rrQuadrant },
  { key: 'momentumScore', label: 'Momentum', band: 'rr', kind: 'score', help: HELP.momentumScore },
  { key: 'strengthScore', label: 'Strength', band: 'rr', kind: 'score', help: HELP.strengthScore },
  { key: 'r1d', label: '1D', band: 'returns', kind: 'pct' }, { key: 'r1w', label: '1W', band: 'returns', kind: 'pct' },
  { key: 'r1m', label: '1M', band: 'returns', kind: 'pct' }, { key: 'r3m', label: '3M', band: 'returns', kind: 'pct' },
  { key: 'r6m', label: '6M', band: 'returns', kind: 'pct' }, { key: 'r12m', label: '12M', band: 'returns', kind: 'pct' },
  { key: 'ytd', label: 'YTD', band: 'returns', kind: 'pct' },
  { key: 'trend', label: 'Trend', band: 'trend', kind: 'trend', help: 'Five checks: above 20, 50 and 200-day averages, 50 above 200, 200-day rising.' },
  { key: 'direction', label: 'S · M · L', band: 'trend', kind: 'dirs', value: (row) => ['dirShort', 'dirMid', 'dirLong'].reduce((sum, key) => sum + (DIR_VALUE[row[key]] ?? 0), 0),
    help: 'Short (20-day), intermediate (50-day) and long (200-day) direction: price and average both pointing the same way.' },
  { key: 'vs20', label: 'vs 20D', band: 'trend', kind: 'pct' }, { key: 'vs50', label: 'vs 50D', band: 'trend', kind: 'pct' },
  { key: 'vs200', label: 'vs 200D', band: 'trend', kind: 'pct' },
  { key: 'slope50', label: '50D slope', band: 'trend', kind: 'pct', help: 'One-month change in the 50-day average.' },
  { key: 'slope200', label: '200D slope', band: 'trend', kind: 'pct', help: 'One-month change in the 200-day average.' },
  { key: 'faberUp', label: '10M', band: 'trend', kind: 'bool', help: 'Price above its 10-month average (Faber timing rule).' },
  { key: 'r2', label: 'R²', band: 'trend', kind: 'num2', help: 'Straightness of the 6-month log-price trend. 1 is a perfectly steady line.' },
  { key: 'upWeeks', label: 'Up weeks', band: 'trend', kind: 'share', help: 'Share of the last 26 weeks that closed higher.' },
  { key: 'ex1m', label: 'vs SPY 1M', band: 'rs', kind: 'pct' }, { key: 'ex3m', label: 'vs SPY 3M', band: 'rs', kind: 'pct' },
  { key: 'ex6m', label: 'vs SPY 6M', band: 'rs', kind: 'pct' },
  { key: 'mansfield', label: 'Mansfield', band: 'rs', kind: 'num1', help: 'Relative strength vs SPY compared with its 52-week average, in percent.' },
  { key: 'rsNewHigh', label: 'RS high', band: 'rs', kind: 'bool', help: 'Relative strength line at a 52-week high.' },
  { key: 'quadrant', label: 'Rotation', band: 'rs', kind: 'quadrant', value: (row) => QUADRANT_SORT[row.rrg?.quadrant] ?? null },
  { key: 'offHigh', label: 'Off high', band: 'rs', kind: 'pct', help: 'Distance below the 52-week closing high.' },
  { key: 'pctOfHigh', label: '% of high', band: 'rs', kind: 'high', help: HELP.pctOfHigh },
  { key: 'atrOffHigh', label: 'ATRs off', band: 'rs', kind: 'num1', risk: 1, help: HELP.atrOffHigh },
  { key: 'daysSinceHigh', label: 'Days since high', band: 'rs', kind: 'int', help: HELP.daysSinceHigh },
  { key: 'rangePos', label: '52W range', band: 'rs', kind: 'share', help: 'Position in the 52-week range. 100% is at the high.' },
  { key: 'rel3m', label: 'Rel 3M', band: 'rs', kind: 'pct', help: HELP.rel3m }, { key: 'rel6m', label: 'Rel 6M', band: 'rs', kind: 'pct', help: HELP.rel6m },
  { key: 'alpha3m', label: 'Alpha 3M', band: 'rs', kind: 'pct', help: HELP.alpha3m }, { key: 'alpha6m', label: 'Alpha 6M', band: 'rs', kind: 'pct', help: HELP.alpha6m },
  { key: 'residualMomentum', label: 'Resid. mom.', band: 'rs', kind: 'num2', help: HELP.residualMomentum },
  { key: 'blend', label: 'Blend mom.', band: 'rs', kind: 'pct', help: 'Average of 1, 3, 6, 9 and 12-month returns.' },
  { key: 'k13612', label: '13612W', band: 'rs', kind: 'pct', help: 'Keller weighted momentum: 12×1M + 4×3M + 2×6M + 12M, divided by 4.' },
  { key: 'mom12_1', label: '12-1 mom.', band: 'rs', kind: 'pct', help: '12-month return skipping the latest month.' },
  { key: 'extended', label: 'Extension', band: 'timing', kind: 'extended', help: 'Distance from the 21-day EMA in ATR units. Above 3 is stretched; below -3 is washed out.' },
  { key: 'stopRisk', label: 'Stop risk', band: 'timing', kind: 'pctPlain', risk: 1, help: HELP.stopRisk },
  { key: 'atrPct', label: 'ATR %', band: 'timing', kind: 'pctPlain', risk: 1, help: HELP.atrPct },
  { key: 'vol20', label: 'Vol 20D', band: 'risk', kind: 'pctPlain', risk: 1, help: HELP.vol20 },
  { key: 'vol60', label: 'Vol 60D', band: 'risk', kind: 'pctPlain', risk: 1, help: HELP.vol60 },
  { key: 'volYZ', label: 'YZ vol', band: 'risk', kind: 'pctPlain', risk: 1, help: HELP.volYZ },
  { key: 'volEwma', label: 'EWMA vol', band: 'risk', kind: 'pctPlain', risk: 1, help: HELP.volEwma },
  { key: 'volPct', label: 'Vol pctl', band: 'risk', kind: 'volpct', help: HELP.volPct },
  { key: 'downsideVol', label: 'Down vol', band: 'risk', kind: 'pctPlain', risk: 1, help: HELP.downsideVol },
  { key: 'cvar95', label: 'CVaR 95%', band: 'risk', kind: 'pctPlain', risk: -1, help: HELP.cvar95 },
  { key: 'ulcer', label: 'Ulcer', band: 'risk', kind: 'pctPlain', risk: 1, help: HELP.ulcer },
  { key: 'maxDrawdown1y', label: 'Max DD 1Y', band: 'risk', kind: 'pctPlain', risk: -1, help: HELP.maxDrawdown1y },
  { key: 'drawdown', label: 'Drawdown', band: 'risk', kind: 'pctPlain', risk: -1, help: HELP.drawdown },
  { key: 'rewardRisk', label: 'Martin', band: 'risk', kind: 'martin', help: HELP.rewardRisk },
  { key: 'sortino6m', label: 'Sortino 6M', band: 'risk', kind: 'num2', help: HELP.sortino6m },
  { key: 'riskAdj', label: 'Risk-adj.', band: 'risk', kind: 'num2', help: '6-month return divided by 6-month volatility. Higher is better.' },
  { key: 'beta', label: 'Beta', band: 'corr', kind: 'num2', risk: 1, help: HELP.beta },
  { key: 'corr63', label: 'Corr 3M', band: 'corr', kind: 'corr', help: HELP.corr63 },
  { key: 'corr126', label: 'Corr 6M', band: 'corr', kind: 'corr', help: HELP.corr126 },
  { key: 'corr252', label: 'Corr 1Y', band: 'corr', kind: 'corr', help: HELP.corr252 },
  { key: 'downCorr', label: 'Down-day', band: 'corr', kind: 'downcorr', help: HELP.downCorr },
  { key: 'corrShift', label: 'Corr shift', band: 'corr', kind: 'num2', help: HELP.corrShift },
  { key: 'upCapture', label: 'Up capt.', band: 'corr', kind: 'num2', help: HELP.upCapture },
  { key: 'downCapture', label: 'Down capt.', band: 'corr', kind: 'num2', risk: 1, help: HELP.downCapture },
  { key: 'cmf', label: 'Money flow', band: 'flow', kind: 'flow', help: 'Chaikin money flow over 21 days (-1 to 1). Positive means closes near the highs on volume: "big money" accumulating.' },
  { key: 'udVolume', label: 'Up/down vol.', band: 'flow', kind: 'ratio', help: 'Volume on up days divided by volume on down days, 50 days.' },
  { key: 'volumeSurge', label: 'Vol. surge', band: 'flow', kind: 'ratio', help: '5-day dollar volume relative to the 63-day average.' },
  { key: 'dollarVolume', label: '$ volume', band: 'flow', kind: 'money', help: 'Average daily dollar volume, 63 days.' },
];
const COLUMN = new Map(COLUMNS.map((column) => [column.key, column]));

export const PRESETS = {
  overview: { label: 'Overview', keys: ['rank', 'score', 'scoreChange4w', 'rewardScore', 'riskScore', 'rrQuadrant', 'r1m', 'r3m', 'r12m', 'trend', 'direction', 'vs200', 'ex3m', 'quadrant', 'offHigh', 'extended', 'vol60', 'corr126', 'cmf'] },
  trend: { label: 'Trend', keys: ['score', 'trend', 'direction', 'vs20', 'vs50', 'vs200', 'slope50', 'slope200', 'faberUp', 'r2', 'upWeeks'] },
  rs: { label: 'Relative strength', keys: ['rank', 'score', 'groupRank', 'scoreChange13w', 'ex1m', 'ex3m', 'ex6m', 'mansfield', 'rsNewHigh', 'quadrant', 'offHigh', 'rangePos', 'blend', 'k13612', 'mom12_1'] },
  risk: { label: 'Risk', keys: ['score', 'rewardScore', 'riskScore', 'rrQuadrant', 'pctOfHigh', 'rel3m', 'rel6m', 'volYZ', 'volPct', 'cvar95', 'ulcer', 'maxDrawdown1y', 'rewardRisk',
    'beta', 'corr63', 'corr126', 'corr252', 'downCorr', 'downCapture'] },
  flow: { label: 'Flow', keys: ['score', 'r1w', 'r1m', 'cmf', 'udVolume', 'volumeSurge', 'dollarVolume'] },
  all: { label: 'All', keys: COLUMNS.map(({ key }) => key) },
};

const columnValue = (column, row) => column.value ? column.value(row) : row[column.key];
const matchesQuery = (row, needle, groupLabels) => !needle
  || [row.symbol, row.name, row.sector, row.region, groupLabels[row.group]].some((text) => String(text || '').toLowerCase().includes(needle));

/** Filter rows by text query, group and duplicate flag. */
export function filterRows(rows, { query = '', group = 'all', hideDuplicates = true } = {}, groupLabels = {}) {
  const needle = query.trim().toLowerCase();
  return rows.filter((row) => (group === 'all' || row.group === group) && (!hideDuplicates || !row.duplicateOf) && matchesQuery(row, needle, groupLabels));
}

/** Rows for the risk lens: ranked ETFs only, by group ('core' = everything but industries), reward/risk zone and text. */
export function riskRows(rows, { group = 'core', quad = 'all', query = '' } = {}, groupLabels = {}) {
  const needle = query.trim().toLowerCase();
  return rows.filter((row) => !row.duplicateOf && !row.insufficient
    && (group === 'all' || (group === 'core' ? row.group !== 'industry' : row.group === group))
    && (quad === 'all' || row.rrQuadrant === quad) && matchesQuery(row, needle, groupLabels));
}

/** Sort rows by a column key; missing values always sort last. */
export function sortRows(rows, key, direction = 'desc') {
  const column = COLUMN.get(key) || { key };
  const sign = direction === 'asc' ? 1 : -1;
  return [...rows].sort((a, b) => {
    const va = columnValue(column, a); const vb = columnValue(column, b);
    const na = typeof va === 'boolean' ? Number(va) : va; const nb = typeof vb === 'boolean' ? Number(vb) : vb;
    const ma = !numeric(na); const mb = !numeric(nb);
    if (ma || mb) return ma === mb ? a.symbol.localeCompare(b.symbol) : ma ? 1 : -1;
    return (na - nb) * sign || a.symbol.localeCompare(b.symbol);
  });
}

/** Color scales per column: symmetric limits for returns, low/high cut points for risk metrics. */
function columnScales(columns, rows) {
  return Object.fromEntries(columns.flatMap((column) => column.kind === 'pct' ? [[column.key, symmetricLimit(rows.map((row) => row[column.key]))]]
    : column.risk ? [[column.key, riskScale(rows.map((row) => row[column.key]), column.risk)]] : []));
}

/** Plain text of a cell value (already safe to insert as HTML). */
function plainText(column, row) {
  const raw = row[column.key];
  switch (column.kind) {
    case 'pct': return pct(raw);
    case 'pctPlain': return numeric(raw) ? percent(raw * 100, 1) : '—';
    case 'score': case 'risk': return scoreText(raw);
    case 'delta': return signed(raw, 0);
    case 'share': case 'high': return share(raw);
    case 'bool': return raw == null ? '—' : raw ? 'Yes' : 'No';
    case 'quadrant': return safe(QUADRANTS[row.rrg?.quadrant]?.label || '—');
    case 'rrq': return safe(RR[row.rrQuadrant]?.label || '—');
    case 'money': return compact(raw, true);
    case 'trend': return numeric(raw) ? `${raw} of 5` : '—';
    case 'int': return numeric(raw) ? String(raw) : '—';
    case 'num1': case 'extended': return number(raw, 1);
    case 'volpct': return number(raw, 0);
    case 'ratio': return numeric(raw) ? `${number(raw, 2)}×` : '—';
    default: return number(raw, 2);
  }
}

const flag = (text, style = '', title = '') => `<span class="im-flag${style ? ` ${style}` : ''}"${title ? ` title="${safe(title)}"` : ''}>${safe(text)}</span>`;
const DIVERSIFIER = 0.3;

// Small 0-100 gauge for the volatility regime: neutral at calm, red at turbulent, with a marker and printed value.
const volGauge = (value) => numeric(value)
  ? `<span class="im-vpct" role="img" aria-label="${safe(`Volatility percentile ${number(value, 0)} of 100`)}"><i style="left:${Math.max(0, Math.min(100, value)).toFixed(1)}%"></i></span>` : '';

function cell(column, row, scales) {
  const value = columnValue(column, row);
  const raw = row[column.key];
  if (column.risk) {
    const scale = scales[column.key];
    return `<td class="num${scale ? ' im-heat' : ''}"${scale ? ` style="--im-cell:${riskColor(raw, scale)}"` : ''}>${plainText(column, row)}</td>`;
  }
  switch (column.kind) {
    case 'int': return `<td class="num">${numeric(raw) ? raw : '<span class="muted">—</span>'}</td>`;
    case 'score': return `<td class="num im-scorecell">${bar(raw, 100, `${column.label} ${scoreText(raw)} of 100`)}<span>${scoreText(raw)}</span></td>`;
    case 'risk': return `<td class="num im-scorecell">${bar(raw, 100, `${column.label} ${scoreText(raw)} of 100, higher is riskier`, 'risk')}<span>${scoreText(raw)}</span></td>`;
    case 'rrq': return `<td>${rrChip(row.rrQuadrant)}${row.belowCash ? flag('Below cash', 'warning', 'Trails T-bills over both 6 and 12 months') : ''}</td>`;
    case 'high': return `<td class="num im-scorecell">${bar(numeric(raw) ? raw * 100 : null, 100, `${share(raw)} of the 52-week high`)}<span>${share(raw)}</span></td>`;
    case 'volpct': return `<td class="num im-scorecell">${volGauge(raw)}<span>${number(raw, 0)}</span>${raw > 80 ? flag('High', 'danger', 'Unusually turbulent for this fund') : raw < 20 ? flag('Calm', 'info') : ''}</td>`;
    case 'downcorr': return `<td class="num im-heat" style="--im-cell:${divergingColor(raw, 1, 'corr')}">${number(raw, 2)}${numeric(raw) && raw < DIVERSIFIER ? flag('Diversifier', 'info', 'Low correlation on SPY down days') : ''}</td>`;
    case 'martin': return `<td class="num im-heat" style="--im-cell:${divergingColor(raw, 3)}">${number(raw, 2)}</td>`;
    case 'delta': return `<td class="num ${tone(raw)}">${signed(raw, 0)}</td>`;
    case 'pct': return `<td class="num im-heat" style="--im-cell:${divergingColor(raw, scales[column.key])}">${pct(raw)}</td>`;
    case 'pctPlain': return `<td class="num">${plainText(column, row)}</td>`;
    case 'trend': return `<td>${trendDots(raw)}</td>`;
    case 'dirs': return `<td class="im-dirs">${arrow(row.dirShort, 'Short')}${arrow(row.dirMid, 'Intermediate')}${arrow(row.dirLong, 'Long')}</td>`;
    case 'bool': return `<td>${raw == null ? '<span class="muted">—</span>' : raw ? '<span class="positive">Yes</span>' : '<span class="muted">No</span>'}</td>`;
    case 'num1': return `<td class="num ${column.key === 'mansfield' ? tone(raw) : ''}">${number(raw, 1)}</td>`;
    case 'num2': return `<td class="num">${number(raw, 2)}</td>`;
    case 'share': return `<td class="num im-scorecell">${bar(numeric(raw) ? raw * 100 : null, 100, share(raw))}<span>${share(raw)}</span></td>`;
    case 'quadrant': return `<td>${quadrantChip(row.rrg?.quadrant)}</td>`;
    case 'extended': {
      const stretch = raw > 3 ? ' <span class="im-flag warning">Stretched</span>' : raw < -3 ? ' <span class="im-flag info">Washed out</span>' : '';
      return `<td class="num">${number(raw, 1)}${stretch}</td>`;
    }
    case 'corr': return `<td class="num im-heat" style="--im-cell:${divergingColor(raw, 1, 'corr')}">${number(raw, 2)}</td>`;
    case 'flow': return `<td class="num im-heat" style="--im-cell:${divergingColor(raw, 0.4)}">${number(raw, 2)}</td>`;
    case 'ratio': return `<td class="num ${numeric(raw) ? tone(raw - 1) : ''}">${numeric(raw) ? `${number(raw, 2)}×` : '—'}</td>`;
    case 'money': return `<td class="num">${compact(raw, true)}</td>`;
    default: return `<td>${safe(value)}</td>`;
  }
}

/** Sortable column header with a plain-language help tooltip. */
function headerCell(column, { action, sort, direction, first = false, prefix }) {
  const state = sort === column.key ? direction === 'asc' ? 'ascending' : 'descending' : 'none';
  return `<th scope="col" aria-sort="${state}"${first ? ' class="im-band-start"' : ''}><span class="im-th">
    <button type="button" class="im-sort" data-action="${action}" data-value="${column.key}">${safe(column.label)}${sort === column.key ? icon(direction === 'asc' ? 'up' : 'down') : ''}</button>${
    column.help ? helpTooltip(`${prefix}-${column.key}`, column.label, column.help) : ''}</span></th>`;
}

// ---------- page sections ----------

function regimeStrip(a) {
  const regime = a.regime || {};
  const voting = (a.ratios || []).filter((ratio) => ratio.available && ratio.riskOn !== 0 && ratio.state);
  const on = voting.filter(({ signal }) => signal > 0).length; const off = voting.filter(({ signal }) => signal < 0).length;
  const appetite = a.riskAppetite;
  const appetiteLabel = !numeric(appetite) ? 'Unavailable' : appetite >= 40 ? 'Risk-on' : appetite >= 15 ? 'Leaning risk-on'
    : appetite <= -40 ? 'Risk-off' : appetite <= -15 ? 'Leaning risk-off' : 'Neutral';
  const canary = regime.canary;
  const posture = canary?.posture;
  const postureTone = posture === 'full risk' ? 'positive' : posture === 'defensive' ? 'negative' : 'im-amber-text';
  const dual = regime.dualMomentum;
  const corr = regime.stockBondCorrelation;
  const cycle = regime.cyclePhase;
  const pring = regime.pring;
  const warning = regime.defensiveWarning;
  const macro = regime.macroLink;
  const scoreByPhase = new Map((cycle?.scores || []).map((entry) => [entry.phase, entry]));
  const cycleBars = PHASES.map(([key, label]) => {
    const entry = scoreByPhase.get(key);
    const value = entry?.score;
    const width = numeric(value) ? Math.min(50, Math.abs(value) * 50) : 0;
    const votes = cycle?.votes?.[key];
    return `<li class="${cycle?.top === key ? 'top' : ''}"><span>${safe(label)}</span>
      <span class="im-diverge" role="img" aria-label="${safe(`${label} fit score ${number(value, 2)}`)}"><i class="${value < 0 ? 'neg' : 'pos'}" style="${value < 0 ? `right:50%` : 'left:50%'};width:${width.toFixed(1)}%"></i></span>
      <span class="num">${number(value, 2)}</span><span class="muted">${votes ? `${votes.filter(Boolean).length}/${votes.length} votes` : ''}</span></li>`;
  }).join('');
  const tiles = (regime.trendBoard || []).map((tile) => `<li class="im-tile">
      <div class="im-tile-head"><b>${safe(tile.symbol)}</b>${arrow(tile.dirLong, 'Long-term')}</div>
      <span class="im-tile-name">${safe(tile.name)}</span>${trendDots(tile.trend)}
      <span class="im-tile-returns"><span class="${tone(tile.r3m)}" title="3-month return">3M ${pct(tile.r3m, 0)}</span><span class="${tone(tile.r12m)}" title="12-month return">12M ${pct(tile.r12m, 0)}</span></span>
      <span class="muted">${tile.faberUp == null ? '' : tile.faberUp ? 'Above 10-month avg.' : 'Below 10-month avg.'}</span></li>`).join('');
  return `<section class="im-regime" aria-labelledby="im-regime-title">
    <h2 id="im-regime-title" class="sr-only">Market regime</h2>
    <div class="im-regime-grid">
      <article class="panel panel-body im-card"><h3>Risk appetite ${helpTooltip('im-help-appetite', 'risk appetite', 'Average signal of the intermarket ratios that carry a risk-on or risk-off meaning. +100 means every ratio is in a risk-on trend; -100 means every one is risk-off.')}</h3>
        <p class="im-big ${tone(appetite)}">${numeric(appetite) ? signed(appetite, 0) : '—'} <small>${safe(appetiteLabel)}</small></p>
        ${gauge(appetite, `Risk appetite ${numeric(appetite) ? signed(appetite, 0) : 'unavailable'} on a scale of -100 to 100`)}
        <p class="muted">${on} ratios risk-on · ${off} risk-off · ${voting.length - on - off} mixed</p></article>
      <article class="panel panel-body im-card"><h3>Canary posture ${helpTooltip('im-help-canary', 'canary posture', canary?.rule || 'Momentum of emerging markets and bonds.')}</h3>
        <p class="im-big ${postureTone}">${safe(posture ? posture[0].toUpperCase() + posture.slice(1) : '—')}</p>
        <p class="muted">${(canary?.symbols || []).map(({ symbol, momentum }) => `${safe(symbol)} <span class="${tone(momentum)}">${pct(momentum)}</span>`).join(' · ')}</p>
        <p class="muted">Bold canary: ${regime.boldCanary ? regime.boldCanary.defensive ? '<span class="negative">defensive</span>' : '<span class="positive">offensive</span>' : '—'}</p></article>
      <article class="panel panel-body im-card"><h3>Dual momentum ${helpTooltip('im-help-dual', 'dual momentum', 'Antonacci global equities momentum: own stocks only when they beat T-bills over 12 months, and pick the stronger of US or international.')}</h3>
        <p class="im-big">${safe(dual?.pick || '—')}</p><p class="muted">${safe(dual?.text || 'Unavailable.')}</p></article>
      <article class="panel panel-body im-card"><h3>Stock-bond correlation ${helpTooltip('im-help-sbc', 'stock-bond correlation', '6-month correlation of daily SPY and TLT returns. Positive means bonds stop hedging stocks.')}</h3>
        <p class="im-big ${numeric(corr) && corr > 0.2 ? 'im-amber-text' : ''}">${number(corr, 2)}</p><p class="muted">${safe(regime.stockBondText || '')}</p></article>
      <article class="panel panel-body im-card im-card-wide"><h3>Market-implied cycle ${helpTooltip('im-help-cycle', 'market-implied cycle', 'How well 6-month sector performance matches the historical sector pattern for each business-cycle phase (rank correlation, 60%), plus ratio votes (40%). It shows what the market is pricing, not what the economy is doing.')}</h3>
        <p><strong>${safe(PHASE_LABEL[cycle?.top] || '—')}</strong> best fit ${cycle?.unclear ? chip('Unclear: top two phases are close', 'warning') : ''}</p>
        <ul class="im-cycle">${cycleBars}</ul>
        <p class="muted">Pring stage: <strong>${pring?.stage ? `Stage ${safe(pring.stage)} of 6` : 'Transition'}</strong> · ${safe(pring?.text || '')}${pring?.leaders?.length ? ` Typical leaders: ${safe(pring.leaders.join(', '))}.` : ''}</p></article>
      <article class="panel panel-body im-card${warning?.triggered ? ' im-alert' : ''}"><h3>Defensive leadership</h3>
        <p class="im-big ${warning?.triggered ? 'im-amber-text' : 'positive'}">${warning?.triggered ? 'Warning' : 'No warning'}</p>
        <p class="muted">${safe(warning?.text || '')}</p>
        <p class="im-chips">${(warning?.topSectors || []).map((symbol) => chip(symbol, ['XLP', 'XLU', 'XLV'].includes(symbol) ? 'warning' : '')).join('')}</p></article>
      <article class="panel panel-body im-card"><h3>Macro confirmation ${helpTooltip('im-help-macro', 'macro confirmation', 'Compares the average score of assets the macro regime favors with the assets it says to avoid. Confirmed means the market agrees with the macro reading.')}</h3>
        ${macro ? `<p class="im-big ${macro.verdict === 'confirmed' ? 'positive' : macro.verdict === 'contradicted' ? 'negative' : 'im-amber-text'}">${safe(macro.verdict ? macro.verdict[0].toUpperCase() + macro.verdict.slice(1) : '—')}</p>
          <p class="muted">Macro regime <strong>${safe(macro.label)}</strong>. Favored score ${scoreText(macro.favoredScore)} vs avoid ${scoreText(macro.avoidScore)}.</p>
          <p class="muted">Favored: ${safe((macro.favored || []).join(', '))}</p>`
          : '<p class="muted">Macro regime is not loaded yet, so the market cannot be checked against it.</p>'}</article>
    </div>
    <div class="panel panel-body im-trendboard"><h3>Trend board <span class="muted">key assets</span></h3><ul>${tiles}</ul></div>
  </section>`;
}

function pickList(title, description, items, empty) {
  return `<article class="panel panel-body im-pickcard"><h3>${safe(title)}</h3><p class="muted">${safe(description)}</p>
    ${items?.length ? `<ol class="im-picks">${items.map((item) => `<li>
      <button type="button" class="im-pick" data-action="im-focus" data-value="${safe(item.symbol)}" aria-label="${safe(`Show ${item.symbol} ${item.name} in the snapshot table`)}">
        <b>${safe(item.symbol)}</b><span>${safe(item.name)}</span></button>
      <span class="num" title="Score">${scoreText(item.score)}</span>
      <span class="num ${tone(item.scoreChange4w)}" title="Score change over 4 weeks">${signed(item.scoreChange4w, 0)}</span>
      ${quadrantChip(item.quadrant)}${trendDots(item.trend)}
      <span class="num ${tone(item.r3m)}" title="3-month return">${pct(item.r3m, 0)}</span>
      ${item.extended > 3 ? '<span class="im-flag warning" title="More than 3 ATR above the 21-day EMA">Stretched</span>' : item.extended < -3 ? '<span class="im-flag info">Washed out</span>' : ''}
    </li>`).join('')}</ol>` : `<p class="muted">${safe(empty)}</p>`}</article>`;
}

function baseRateTable(a) {
  const base = a.whatsNext?.baseRates;
  if (!base?.states) return '';
  const now = new Map();
  for (const row of a.rows || []) {
    if (row.duplicateOf || row.insufficient) continue;
    const key = stateKey(row.rrg?.quadrant, row.trend);
    if (key) now.set(key, [...(now.get(key) || []), row.symbol]);
  }
  const keys = ['leading', 'weakening', 'lagging', 'improving'].flatMap((q) => ['strong', 'mixed', 'weak'].map((s) => `${q}:${s}`)).filter((key) => base.states[key]);
  const edges = keys.map((key) => base.states[key]?.d63?.edge).filter(numeric);
  const maxEdge = edges.length ? Math.max(...edges.map(Math.abs)) : null;
  const p10 = base.all?.d63?.p10;
  const cellPct = (value) => `<td class="num ${tone(value)}">${pct(value)}</td>`;
  return `<article class="panel panel-body im-baserate"><h3>What usually happened next ${helpTooltip('im-help-base', 'base rates', base.note || '')}</h3>
    <p class="muted">Forward return vs SPY after an ETF was in each rotation and trend state.</p>
    <div class="table-scroll" role="region" aria-label="Base rates by state" tabindex="0"><table>
      <thead><tr><th scope="col">State</th><th scope="col">Now</th><th scope="col">Samples</th><th scope="col">3M median</th><th scope="col">3M edge</th><th scope="col">Beat SPY</th><th scope="col">Bad case (10th pct)</th><th scope="col">6M median</th><th scope="col">6M edge</th></tr></thead>
      <tbody>${keys.map((key) => {
        const [quadrant, level] = key.split(':'); const s = base.states[key]; const members = now.get(key) || [];
        return `<tr><th scope="row">${quadrantChip(quadrant)} <span class="muted">${safe(level)} trend</span></th>
          <td class="num" title="${safe(members.join(', '))}">${members.length}</td><td class="num">${s.d63?.count ?? '—'}</td>${cellPct(s.d63?.median)}${cellPct(s.d63?.edge)}
          <td class="num">${share(s.d63?.positive)}</td>${cellPct(s.d63?.p10)}${cellPct(s.d126?.median)}${cellPct(s.d126?.edge)}</tr>`;
      }).join('')}
      ${base.all?.d63 ? `<tr class="im-total"><th scope="row">All states</th><td></td><td class="num">${base.all.d63.count}</td>${cellPct(base.all.d63.median)}<td></td><td class="num">${share(base.all.d63.positive)}</td>${cellPct(base.all.d63.p10)}${cellPct(base.all.d126?.median)}<td></td></tr>` : ''}
      </tbody></table></div>
    <p class="im-honest">${numeric(maxEdge) ? `Be honest about the edge: the biggest 3-month gap between a state and the average is ${pct(maxEdge)}, while a normal bad outcome (10th percentile) is ${pct(p10)}. State is a weak tilt. Position size and stops matter more.` : ''} ${safe(base.note || '')}</p>
  </article>`;
}

function whatsNextTab(a) {
  const next = a.whatsNext || {};
  const regime = a.regime || {};
  const topGroups = (a.groupSummary || []).slice(0, 3).map(({ label }) => label);
  const allocation = [...(next.allocation || [])].sort((x, y) => (y.score ?? -1) - (x.score ?? -1));
  const zones = zoneCounts(a.rows || []);
  const avoidNames = (next.avoid || []).slice(0, 5).map(({ symbol }) => symbol);
  const reading = [
    regime.canary?.posture && `Canary posture is <strong>${safe(regime.canary.posture)}</strong>; dual momentum holds <strong>${safe(regime.dualMomentum?.pick || '—')}</strong>.`,
    numeric(a.riskAppetite) && `Intermarket ratios read <strong class="${tone(a.riskAppetite)}">${signed(a.riskAppetite, 0)}</strong> on risk appetite.`,
    regime.cyclePhase?.top && `Sector leadership looks most like <strong>${safe(PHASE_LABEL[regime.cyclePhase.top])}</strong>${regime.cyclePhase.unclear ? ' (unclear)' : ''}.`,
    topGroups.length && `Strongest groups: <strong>${safe(topGroups.join(', '))}</strong>.`,
    regime.defensiveWarning?.triggered && `<span class="im-amber-text">${safe(regime.defensiveWarning.text)}</span>`,
    regime.macroLink?.verdict && `Macro regime (${safe(regime.macroLink.label)}) is <strong>${safe(regime.macroLink.verdict)}</strong> by market leadership.`,
    zones.favor + zones.aggressive + zones.shelter + zones.avoid > 0 && `Reward vs risk: <strong class="positive">${zones.favor} favor</strong>, ${zones.aggressive} aggressive, ${zones.shelter} shelter, <strong class="negative">${zones.avoid} avoid</strong>.${
      avoidNames.length ? ` Avoid first: <strong>${safe(avoidNames.join(', '))}</strong>.` : ''} <button type="button" class="text-link" data-action="im-tab" data-value="risk">See the risk map</button>`,
  ].filter(Boolean);
  return `<div class="im-next">
    <section class="panel panel-body im-reading" aria-labelledby="im-reading-title"><h2 id="im-reading-title">The 3 to 6 month picture</h2>
      <ul>${reading.map((line) => `<li>${line}</li>`).join('')}</ul>
      <p class="muted">Buy-side lists come from rotation direction, trend and 4-week score change. The Avoid list comes from risk checks. Use them to shortlist, then check the chart and your own plan.</p></section>
    <div class="im-pickgrid">
      ${pickList('Emerging leaders', 'Improving quadrant, heading up-right, trend 3+ and score rising.', next.emerging, 'No ETF meets every emerging test right now.')}
      ${pickList('Persistent leaders', 'Top 15% score, full trend and leading quadrant.', next.persistent, 'No persistent leaders right now.')}
      ${pickList('Fading', 'Weakening quadrant or a sharp 4-week score drop while still above 50.', next.fading, 'Nothing is fading.')}
      ${pickList('Breakdowns', 'Trend 0-1 and score falling. Avoid or reduce.', next.breakdowns, 'No breakdowns.')}
      ${next.avoid ? avoidCard(a, next.avoid) : ''}
    </div>
    <div class="im-next-bottom">
      <article class="panel panel-body im-allocation"><h3>Asset-class strength ${helpTooltip('im-help-alloc', 'asset-class strength', 'Group score: 60% median member score plus 40% breadth (share above the 50 and 200-day averages and beating SPY over 3 months).')}</h3>
        <p class="muted">Where the market is rewarding money now, by group score.</p>
        <ul class="im-hbars">${allocation.map(({ key, label, score }) => `<li><span>${safe(label)}</span>${bar(score, 100, `${label} score ${scoreText(score)}`)}<span class="num">${scoreText(score)}</span>
          <button type="button" class="text-link" data-action="im-group-snapshot" data-value="${safe(key)}" aria-label="${safe(`Show ${label} in the snapshot table`)}">View</button></li>`).join('')}</ul></article>
      ${baseRateTable(a)}
    </div></div>`;
}

function rotationTab(a, state) {
  const key = state.rrgGroup;
  const items = key === 'groups'
    ? (a.groupSummary || []).map((group) => ({ id: group.key, label: group.label, name: '', tail: group.rrg?.tail || [], quadrant: group.rrg?.quadrant, heading: group.rrg?.heading, next: null }))
    : (a.rows || []).filter((row) => row.group === key && !row.duplicateOf && !row.insufficient && row.rrg)
      .map((row) => ({ id: row.symbol, label: row.symbol, name: row.name, tail: row.rrg.tail, quadrant: row.rrg.quadrant, heading: row.rrg.heading, next: row.rrg.next, score: row.score }));
  const plotted = items.filter((item) => (item.tail || []).some(finitePoint));
  const groupLabel = RRG_GROUPS.find(([value]) => value === key)?.[1] || key;
  const listed = [...plotted].sort((x, y) => (QUADRANTS[x.quadrant]?.order ?? 9) - (QUADRANTS[y.quadrant]?.order ?? 9) || x.label.localeCompare(y.label));
  return `<section class="panel panel-body im-rotation" aria-labelledby="im-rot-title">
    ${panelHead('Relative rotation vs SPY', 'Weekly RS-Ratio (strength) and RS-Momentum (its rate of change). Rotation is usually clockwise: improving, leading, weakening, lagging. Tails show 10 weeks.',
      segment('im-rrg-tails', [['on', 'Tails'], ['off', 'Heads only']], state.rrgTails))}
    <nav class="im-subnav" aria-label="Rotation group">${segment('im-rrg-group', RRG_GROUPS, key)}</nav>
    ${plotted.length ? `<div class="im-rrg-layout"><div class="im-rrg-wrap">${rrgChart(plotted, { label: `Relative rotation graph of ${groupLabel} vs SPY`, tails: state.rrgTails !== 'off' })}</div>
      <aside class="im-rrg-detail" data-im-rrg-detail aria-live="polite"><p class="muted">Hover or focus a point to see its details.</p></aside></div>
    <div class="table-scroll im-rrg-table" role="region" aria-label="${safe(`${groupLabel} rotation readings`)}" tabindex="0"><table>
      <thead><tr><th scope="col">Name</th><th scope="col">Quadrant</th><th scope="col">RS-Ratio</th><th scope="col">RS-Momentum</th><th scope="col">Heading</th><th scope="col">Usually next</th></tr></thead>
      <tbody>${listed.map((item) => { const last = item.tail.filter(finitePoint).at(-1);
        return `<tr><th scope="row"><b>${safe(item.label)}</b> <span class="muted">${safe(item.name)}</span></th><td>${quadrantChip(item.quadrant)}</td>
          <td class="num">${number(last?.ratio, 2)}</td><td class="num">${number(last?.momentum, 2)}</td><td class="num">${numeric(item.heading) ? `${number(item.heading, 0)}°` : '—'}</td><td>${item.next ? quadrantChip(item.next) : '—'}</td></tr>`; }).join('')}</tbody></table></div>`
      : empty('No rotation data', `No ${groupLabel.toLowerCase()} have enough weekly history.`)}
  </section>`;
}

function rrgDetail(a, state, id) {
  if (state.rrgGroup === 'groups') {
    const group = (a.groupSummary || []).find(({ key }) => key === id);
    if (!group) return '';
    const last = group.rrg?.tail?.filter(finitePoint).at(-1);
    return `<h3>${safe(group.label)}</h3>${quadrantChip(group.rrg?.quadrant)}<dl class="im-dl">
      <dt>Score</dt><dd>${scoreText(group.score)}</dd><dt>RS-Ratio</dt><dd>${number(last?.ratio, 2)}</dd><dt>RS-Momentum</dt><dd>${number(last?.momentum, 2)}</dd>
      <dt>3M return</dt><dd class="${tone(group.r3m)}">${pct(group.r3m)}</dd><dt>Leaders</dt><dd>${safe((group.leaders || []).join(', '))}</dd></dl>`;
  }
  const row = (a.rows || []).find(({ symbol }) => symbol === id);
  if (!row) return '';
  return `<h3>${safe(row.symbol)} <span class="muted">${safe(row.name)}</span></h3>${quadrantChip(row.rrg?.quadrant)}
    ${sparkline(row.spark, { label: `${row.symbol} 52-week price`, width: 220, height: 46 })}
    <dl class="im-dl"><dt>Score</dt><dd>${scoreText(row.score)} <span class="${tone(row.scoreChange4w)}">(${signed(row.scoreChange4w, 0)} 4W)</span></dd>
      <dt>RS-Ratio</dt><dd>${number(row.rrg?.ratio, 2)}</dd><dt>RS-Momentum</dt><dd>${number(row.rrg?.momentum, 2)}</dd>
      <dt>Heading</dt><dd>${numeric(row.rrg?.heading) ? `${number(row.rrg.heading, 0)}°` : '—'}</dd><dt>Usually next</dt><dd>${row.rrg?.next ? safe(QUADRANTS[row.rrg.next]?.label) : '—'}</dd>
      <dt>Trend</dt><dd>${trendDots(row.trend)}</dd><dt>3M vs SPY</dt><dd class="${tone(row.ex3m)}">${pct(row.ex3m)}</dd></dl>
    <button type="button" class="text-link" data-action="im-focus" data-value="${safe(row.symbol)}">Open in snapshot</button>`;
}

function groupsTab(a) {
  const groups = a.groupSummary || [];
  const rowsBy = new Map((a.rows || []).map((row) => [row.symbol, row]));
  const blocs = SECTOR_BLOCS.map(([label, symbols, description]) => {
    const members = symbols.map((symbol) => rowsBy.get(symbol)).filter((row) => row && !row.insufficient);
    const avg = (key) => { const values = members.map((row) => row[key]).filter(numeric); return values.length ? values.reduce((s, v) => s + v, 0) / values.length : null; };
    return { label, description, score: avg('score'), ex1m: avg('ex1m'), ex3m: avg('ex3m'), uptrend: members.filter((row) => row.trend >= 4).length, count: members.length };
  });
  const cycDef = (a.ratios || []).find(({ id }) => id === 'CYC:DEF');
  const leaderChips = (list, cls) => (list || []).map((symbol) => `<button type="button" class="im-chipbtn ${cls}" data-action="im-focus" data-value="${safe(symbol)}">${safe(symbol)}</button>`).join('');
  return `<div class="im-groups">
    <section aria-labelledby="im-groups-title"><h2 id="im-groups-title" class="im-section-title">Groups ranked by score</h2>
    <ol class="im-groupgrid">${groups.map((group, index) => `<li class="panel panel-body im-groupcard">
      <header><span class="im-rankbadge">${index + 1}</span><div><h3>${safe(group.label)}</h3><span class="muted">${group.count} ETFs</span></div>
        <div class="im-groupscore"><b>${scoreText(group.score)}</b><small>score</small></div></header>
      <div class="im-groupmeta">${quadrantChip(group.rrg?.quadrant)}
        <span class="muted">Dispersion ${pct(group.dispersion3m, 0).replace('+', '')}</span></div>
      ${sparkline(group.spark, { label: `${group.label} equal-weight 52-week line`, width: 240, height: 40 })}
      <dl class="im-returns">${[['1M', group.r1m], ['3M', group.r3m], ['6M', group.r6m], ['12M', group.r12m]].map(([label, value]) => `<div><dt>${label}</dt><dd class="${tone(value)}">${pct(value, 1)}</dd></div>`).join('')}</dl>
      <ul class="im-breadth" aria-label="${safe(`${group.label} breadth`)}">${[['Above 50D', group.breadth?.above50], ['Above 200D', group.breadth?.above200], ['Beating SPY 3M', group.breadth?.beatingSpy3m], ['Uptrend 4+', group.breadth?.uptrend]]
        .map(([label, value]) => `<li><span>${label}</span>${bar(numeric(value) ? value * 100 : null, 100, `${label} ${share(value)}`)}<span class="num">${share(value)}</span></li>`).join('')}</ul>
      ${numeric(group.riskScore) || numeric(group.rewardScore) ? `<ul class="im-breadth" aria-label="${safe(`${group.label} reward and risk`)}">
        <li><span>Reward score</span>${bar(group.rewardScore, 100, `Reward score ${scoreText(group.rewardScore)}`, 'reward')}<span class="num">${scoreText(group.rewardScore)}</span></li>
        <li><span>Risk score</span>${bar(group.riskScore, 100, `Risk score ${scoreText(group.riskScore)}, higher is riskier`, 'risk')}<span class="num">${scoreText(group.riskScore)}</span></li></ul>
        <p class="im-leaders"><span class="${group.avoidCount ? 'negative' : 'muted'}">${group.avoidCount ?? 0} to avoid</span></p>` : ''}
      <p class="im-leaders"><span class="muted">Leaders</span> ${leaderChips(group.leaders, 'up')}</p>
      <p class="im-leaders"><span class="muted">Laggards</span> ${leaderChips(group.laggards, 'down')}</p>
      <button type="button" class="text-link" data-action="im-group-snapshot" data-value="${safe(group.key)}">See all ${safe(group.label.toLowerCase())}</button>
    </li>`).join('')}</ol></section>
    <div class="im-groups-bottom">
      <section class="panel panel-body"><h2 class="im-section-title">Defensive vs cyclical vs growth</h2>
        <p class="muted">Average of the sector ETFs in each bloc. ${cycDef?.available ? `Cyclicals-to-defensives ratio trend: <strong class="${cycDef.state === 'up' ? 'positive' : cycDef.state === 'down' ? 'negative' : ''}">${safe(cycDef.state)}</strong> (${pct(cycDef.change3m)} over 3 months).` : ''}</p>
        <div class="table-scroll" role="region" aria-label="Sector blocs" tabindex="0"><table><thead><tr><th scope="col">Bloc</th><th scope="col">Score</th><th scope="col">vs SPY 1M</th><th scope="col">vs SPY 3M</th><th scope="col">In uptrend</th></tr></thead>
        <tbody>${blocs.map((bloc) => `<tr><th scope="row">${safe(bloc.label)} <span class="muted">${safe(bloc.description)}</span></th>
          <td class="num im-scorecell">${bar(bloc.score, 100, `${bloc.label} score ${scoreText(bloc.score)}`)}<span>${scoreText(bloc.score)}</span></td>
          <td class="num ${tone(bloc.ex1m)}">${pct(bloc.ex1m)}</td><td class="num ${tone(bloc.ex3m)}">${pct(bloc.ex3m)}</td><td class="num">${bloc.uptrend} of ${bloc.count}</td></tr>`).join('')}</tbody></table></div></section>
      <section class="panel panel-body"><h2 class="im-section-title">Industries by sector</h2>
        <p class="muted">Industry ETFs rolled up to their parent sector.</p>
        <div class="table-scroll" role="region" aria-label="Industries by sector" tabindex="0"><table><thead><tr><th scope="col">Sector</th><th scope="col">Industries</th><th scope="col">Avg. score</th><th scope="col">Above 50D</th><th scope="col">Best</th></tr></thead>
        <tbody>${(a.industryBySector || []).map((entry) => `<tr><th scope="row">${safe(entry.sector)}</th><td class="num">${entry.count}</td>
          <td class="num im-scorecell">${bar(entry.score, 100, `${entry.sector} industries score ${scoreText(entry.score)}`)}<span>${scoreText(entry.score)}</span></td>
          <td class="num">${share(entry.above50)}</td><td><button type="button" class="im-chipbtn" data-action="im-focus" data-value="${safe(entry.best)}">${safe(entry.best)}</button></td></tr>`).join('')}</tbody></table></div></section>
    </div></div>`;
}

const HEAT_COLUMNS = [['r1d', '1D'], ['r1w', '1W'], ['r1m', '1M'], ['r3m', '3M'], ['r6m', '6M'], ['r12m', '12M'], ['ytd', 'YTD'], ['ex1m', 'vs SPY 1M'], ['ex3m', 'vs SPY 3M'], ['ex6m', 'vs SPY 6M']];

function groupSelect(name, groups, selected, label) {
  return `<label class="im-control"><span>${safe(label)}</span><select data-im-input="${name}">${option('all', 'All groups', selected)}${groups.map(({ key, label: text }) => option(key, text, selected)).join('')}</select></label>`;
}

function heatTable(a, state) {
  const { group, sort, direction } = state.heat;
  const rows = sortRows(filterRows(a.rows || [], { group, hideDuplicates: true }).filter((row) => !row.insufficient), sort, direction);
  const limits = Object.fromEntries(HEAT_COLUMNS.map(([key]) => [key, symmetricLimit(rows.map((row) => row[key]))]));
  const header = HEAT_COLUMNS.map(([key, label]) => `<th scope="col" aria-sort="${sort === key ? direction === 'asc' ? 'ascending' : 'descending' : 'none'}"${key === 'ex1m' ? ' class="im-band-start"' : ''}>
    <button type="button" class="im-sort" data-action="im-heat-sort" data-value="${key}">${safe(label)}${sort === key ? icon(direction === 'asc' ? 'up' : 'down') : ''}</button></th>`).join('');
  return `<div class="table-scroll im-heatmap" role="region" aria-label="Returns heatmap" tabindex="0"><table>
    <thead><tr><th scope="col" class="im-sym">ETF</th>${header}</tr></thead>
    <tbody>${rows.map((row) => `<tr><th scope="row" class="im-sym"><b>${safe(row.symbol)}</b> <span class="muted">${safe(row.name)}</span></th>
      ${HEAT_COLUMNS.map(([key]) => `<td class="num im-heat${key === 'ex1m' ? ' im-band-start' : ''}" style="--im-cell:${divergingColor(row[key], limits[key])}">${pct(row[key])}</td>`).join('')}</tr>`).join('')}</tbody></table></div>
    <p class="muted">${rows.length} ETFs. Each column has its own symmetric color scale (90th percentile of absolute moves), so a 2% day and a 20% year can both show as strong. Red is negative, green positive; values are always printed.</p>`;
}

function heatmapTab(a, state) {
  return `<section class="panel panel-body" aria-labelledby="im-heat-title">
    <header class="panel-head"><div><h2 id="im-heat-title">Performance heatmap</h2><p class="muted">Absolute returns and excess return vs SPY. Click a column to sort.</p></div>
      <div class="actions">${groupSelect('heat-group', a.groups || [], state.heat.group, 'Group')}</div></header>
    <div data-im-heat>${heatTable(a, state)}</div></section>`;
}

function momentumTab(a, state) {
  const groupKey = state.bump.group;
  const members = (a.rows || []).filter((row) => row.group === groupKey && !row.duplicateOf && !row.insufficient && row.scoreHistory?.some(numeric));
  const entries = rankHistory(members);
  const byChange = entries.filter((entry) => numeric(entry.change)).sort((x, y) => y.change - x.change);
  const risers = byChange.filter((entry) => entry.change > 0).slice(0, 3);
  const fallers = byChange.filter((entry) => entry.change < 0).slice(-3).reverse();
  risers.forEach((entry) => { entry.highlight = 'rise'; });
  fallers.forEach((entry) => { entry.highlight = 'fall'; });
  const label = (a.groups || []).find(({ key }) => key === groupKey)?.label || groupKey;
  const moverList = (list, title) => `<div><h3>${safe(title)}</h3>${list.length ? `<ol class="im-movers">${list.map((entry) => `<li><button type="button" class="im-chipbtn" data-action="im-focus" data-value="${safe(entry.row.symbol)}">${safe(entry.row.symbol)}</button>
    <span>${safe(entry.row.name)}</span><span class="num ${tone(entry.change)}">${entry.change > 0 ? '+' : ''}${entry.change} places</span><span class="muted num">score ${signed(entry.row.scoreChange13w, 0)} 13W</span></li>`).join('')}</ol>` : '<p class="muted">None.</p>'}</div>`;
  return `<section class="panel panel-body" aria-labelledby="im-bump-title">
    <header class="panel-head"><div><h2 id="im-bump-title">Rank momentum</h2><p class="muted">Weekly composite score over 26 weeks. Rank is position inside the group (1 = best). Green lines climbed the most; red fell the most.</p></div>
      <div class="actions">${segment('im-bump-mode', [['rank', 'Rank'], ['score', 'Score']], state.bump.mode)}
      <label class="im-control"><span>Group</span><select data-im-input="bump-group">${(a.groups || []).map(({ key, label: text }) => option(key, text, groupKey)).join('')}</select></label></div></header>
    ${entries.length > 1 ? `<div class="im-bump-wrap">${bumpChart(entries, { weeks: a.weeks, mode: state.bump.mode, label: `${label} ${state.bump.mode} history over 26 weeks` })}</div>
      <div class="im-movers-grid">${moverList(risers, 'Biggest risers')}${moverList(fallers, 'Biggest fallers')}</div>`
      : empty('Not enough members', `${label} needs at least two ranked ETFs with score history.`)}
  </section>`;
}

function ratiosTab(a, state) {
  const filter = state.ratioFilter;
  const all = (a.ratios || []);
  const reading = (ratio) => !ratio.available ? 'unavailable' : ratio.riskOn === 0 ? 'context' : ratio.signal > 0 ? 'on' : ratio.signal < 0 ? 'off' : 'mixed';
  const labels = { on: 'Risk-on signal', off: 'Risk-off signal', mixed: 'No signal (mixed trend)', context: 'Context only', unavailable: 'Unavailable' };
  const shown = all.filter((ratio) => filter === 'all' || reading(ratio) === filter);
  const counts = Object.fromEntries(['on', 'off', 'mixed', 'context'].map((key) => [key, all.filter((ratio) => reading(ratio) === key).length]));
  const name = (ratio) => ratio.b == null ? String(ratio.a) : ratio.id.includes(':') ? ratio.id.replace(':', ' / ') : ratio.id;
  return `<section class="panel panel-body" aria-labelledby="im-ratio-title">
    <header class="panel-head"><div><h2 id="im-ratio-title">Intermarket ratios</h2><p class="muted">Each line is A divided by B over two years, weekly, starting at 1. State compares the ratio with its rising or falling 50-day average.</p></div>
      ${segment('im-ratio-filter', [['all', `All ${all.length}`], ['on', `Risk-on ${counts.on}`], ['off', `Risk-off ${counts.off}`], ['mixed', `Mixed ${counts.mixed}`], ['context', `Context ${counts.context}`]], filter)}</header>
    <ul class="im-ratios">${shown.map((ratio) => {
      const kind = reading(ratio);
      return `<li class="im-ratio im-ratio-${kind}"><header><div><b>${safe(name(ratio))}</b><span class="muted">${safe(ratio.theme)}</span></div>
        <span class="im-state im-state-${safe(ratio.state || 'none')}">${safe(ratio.state ? ratio.state[0].toUpperCase() + ratio.state.slice(1) : '—')}</span></header>
        ${ratio.available ? sparkline(ratio.spark, { label: `${name(ratio)} two-year ratio line`, width: 240, height: 54, baseline: 1, neutral: true }) : '<p class="muted">Not enough data for this ratio.</p>'}
        <p class="im-ratio-signal"><strong>${safe(labels[kind])}</strong></p>
        <dl class="im-returns"><div><dt>1M</dt><dd class="${tone(ratio.change1m)}">${pct(ratio.change1m)}</dd></div><div><dt>3M</dt><dd class="${tone(ratio.change3m)}">${pct(ratio.change3m)}</dd></div>
          <div><dt>6M</dt><dd class="${tone(ratio.change6m)}">${pct(ratio.change6m)}</dd></div><div><dt>z (1Y)</dt><dd>${signed(ratio.z, 1)}</dd></div></dl>
        <p class="muted">Rising means: ${safe(ratio.up)}</p></li>`;
    }).join('')}</ul>
    ${shown.length ? '' : '<p class="muted">No ratios match this filter.</p>'}</section>`;
}

function snapshotRows(a, state) {
  const snap = state.snap;
  const labels = Object.fromEntries((a.groups || []).map(({ key, label }) => [key, label]));
  const filtered = filterRows(a.rows || [], snap, labels);
  const column = COLUMN.get(snap.sort) || COLUMN.get('rank');
  const sorted = sortRows(filtered, column.key, snap.direction);
  if (!snap.grouped) return { list: sorted, labels };
  const order = new Map((a.groups || []).map(({ key, order: rank }, index) => [key, rank ?? index]));
  return { list: [...sorted].sort((x, y) => (order.get(x.group) ?? 99) - (order.get(y.group) ?? 99)), labels };
}

function snapshotTable(a, state) {
  const snap = state.snap;
  const columns = COLUMNS.filter(({ key }) => PRESETS[snap.preset].keys.includes(key));
  const { list, labels } = snapshotRows(a, state);
  const ranked = list.filter((row) => !row.insufficient);
  const scales = columnScales(columns, ranked);
  const bands = BANDS.map(([key, label]) => [key, label, columns.filter(({ band }) => band === key).length]).filter(([, , span]) => span);
  const groupScore = new Map((a.groupSummary || []).map((group) => [group.key, group]));
  const expanded = new Set(state.snap.expanded);
  const span = columns.length + 1;
  let current = null;
  const body = list.map((row) => {
    let head = '';
    if (snap.grouped && row.group !== current) {
      current = row.group;
      const summary = groupScore.get(row.group);
      head = `<tr class="im-grouprow"><th scope="rowgroup" colspan="${span}"><span>${safe(labels[row.group] || row.group)}</span>
        <span class="muted">${list.filter((item) => item.group === row.group).length} shown${summary ? ` · group score ${scoreText(summary.score)}` : ''}</span></th></tr>`;
    }
    const open = expanded.has(row.symbol);
    const symbolCell = `<th scope="row" class="im-sym"><button type="button" class="im-expand" data-action="im-snap-expand" data-value="${safe(row.symbol)}" aria-expanded="${open}" aria-label="${safe(`${row.symbol} ${row.name}: ${open ? 'hide' : 'show'} details`)}">
      ${icon('chevron-right')}<b>${safe(row.symbol)}</b></button><span class="im-name">${safe(row.name)}</span>${row.duplicateOf ? `<span class="im-flag" title="Tracks the same exposure as ${safe(row.duplicateOf)}; not ranked">dup of ${safe(row.duplicateOf)}</span>` : ''}</th>`;
    const cells = row.insufficient
      ? `<td colspan="${columns.length}" class="muted">Insufficient history${row.firstDate ? ` (since ${safe(dateLabel(row.firstDate))})` : ''}</td>`
      : columns.map((column) => cell(column, row, scales)).join('');
    return `${head}<tr data-im-row="${safe(row.symbol)}"${open ? ' class="open"' : ''}>${symbolCell}${cells}</tr>${open ? detailRow(a, row, span) : ''}`;
  }).join('');
  const sortState = (key) => snap.sort === key ? snap.direction === 'asc' ? 'ascending' : 'descending' : 'none';
  return `<p class="muted im-count" role="status">${list.length} of ${(a.rows || []).length} ETFs${snap.grouped ? ' · grouped by asset class' : ''}</p>
    <div class="table-scroll im-snapshot" role="region" aria-label="ETF snapshot table" tabindex="0"><table>
      <thead>${bands.length > 1 ? `<tr class="im-bands"><th class="im-sym" scope="col"></th>${bands.map(([, label, count]) => `<th scope="colgroup" colspan="${count}">${safe(label)}</th>`).join('')}</tr>` : ''}
      <tr><th scope="col" class="im-sym" aria-sort="${sortState('symbol')}">ETF</th>${columns.map((column, index) => headerCell(column, { action: 'im-snap-sort', sort: snap.sort, direction: snap.direction,
        first: index > 0 && columns[index - 1].band !== column.band, prefix: 'im-snap-help' })).join('')}</tr></thead>
      <tbody>${body || `<tr><td colspan="${span}" class="muted">No ETFs match these filters.</td></tr>`}</tbody></table></div>`;
}

function detailRow(a, row, span) {
  const key = stateKey(row.rrg?.quadrant, row.trend);
  const base = row.baseRate;
  const url = tradingViewUrl(row.symbol);
  const groupLabel = (a.groups || []).find(({ key: value }) => value === row.group)?.label || row.group;
  const metrics = COLUMNS.filter(({ kind }) => kind !== 'dirs').map((column) => `<div><dt>${safe(column.label)}</dt><dd>${plainText(column, row)}</dd></div>`).join('');
  return `<tr class="im-detail"><td colspan="${span}"><div class="im-detail-grid">
    <div class="im-detail-head"><h3>${safe(row.symbol)} <span class="muted">${safe(row.name)}</span></h3>
      <p class="muted">${safe([groupLabel, row.sector, row.region].filter(Boolean).join(' · '))}${row.duplicateOf ? ` · Same exposure as ${safe(row.duplicateOf)}, not ranked` : ''}</p>
      ${sparkline(row.spark, { label: `${row.symbol} weekly closes over 52 weeks`, width: 300, height: 70 })}
      <p class="muted">52 weeks · close ${number(row.close, 2)} · ${pct(row.r12m)} over 12 months</p>
      ${url ? `<a class="text-link" href="${safe(url)}" target="_blank" rel="noopener noreferrer">Open ${safe(row.symbol)} on TradingView ${icon('arrow-up-right')}</a>` : ''}</div>
    <div><h4>Rotation, last 10 weeks</h4>${row.rrg?.tail?.some(finitePoint) ? rrgChart([{ id: row.symbol, label: row.symbol, name: row.name, tail: row.rrg.tail, quadrant: row.rrg.quadrant, heading: row.rrg.heading }], { label: `${row.symbol} rotation tail`, small: true }) : '<p class="muted">No rotation data.</p>'}
      <p>${quadrantChip(row.rrg?.quadrant)}${row.rrg?.next ? ` <span class="muted">usually turns ${safe(QUADRANTS[row.rrg.next]?.label.toLowerCase())} next</span>` : ''}</p></div>
    <div><h4>Base rate for its state</h4>${base?.d63 ? `<p class="muted">${safe(key?.replace(':', ', ') || '')} trend · ${base.d63.count} past cases</p>
      <dl class="im-dl"><dt>3M median vs SPY</dt><dd class="${tone(base.d63.median)}">${pct(base.d63.median)}</dd><dt>3M edge vs all</dt><dd class="${tone(base.d63.edge)}">${pct(base.d63.edge)}</dd>
      <dt>Beat SPY</dt><dd>${share(base.d63.positive)}</dd><dt>Bad case (10th pct)</dt><dd class="negative">${pct(base.d63.p10)}</dd>
      <dt>6M median vs SPY</dt><dd class="${tone(base.d126?.median)}">${pct(base.d126?.median)}</dd></dl><p class="muted">Small edges. A base rate, not a forecast.</p>` : '<p class="muted">No base rate for this state.</p>'}</div>
    ${riskBlock(row)}
    <dl class="im-metrics">${metrics}</dl></div></td></tr>`;
}

function snapshotTab(a, state) {
  const snap = state.snap;
  return `<section class="panel panel-body" aria-labelledby="im-snap-title">
    <header class="panel-head"><div><h2 id="im-snap-title">Market snapshot</h2><p class="muted">Every ETF with the full metric set. Sort any column, open a row for details.</p></div>
      ${segment('im-snap-preset', Object.entries(PRESETS).map(([key, { label }]) => [key, label]), snap.preset)}</header>
    <div class="im-toolbar">
      <label class="im-control im-search"><span>Search</span><input type="search" data-im-input="snap-query" value="${safe(snap.query)}" placeholder="Symbol, name, sector or country" aria-label="Search ETFs"></label>
      ${groupSelect('snap-group', a.groups || [], snap.group, 'Group')}
      <label class="im-check"><input type="checkbox" data-im-input="snap-grouped"${snap.grouped ? ' checked' : ''}> Group rows</label>
      <label class="im-check"><input type="checkbox" data-im-input="snap-dup"${snap.hideDuplicates ? ' checked' : ''}> Hide duplicates</label>
    </div>
    <div data-im-table>${snapshotTable(a, state)}</div></section>`;
}

function correlationTab(a, state) {
  const corr = a.correlation;
  if (!corr?.symbols?.length) return `<section class="panel panel-body">${empty('No correlation data', 'Correlations appear after the next refresh.')}</section>`;
  const mode = state.corrWindow;
  const value = (i, j) => mode === 'change' ? (numeric(corr.d63?.[i]?.[j]) && numeric(corr.d252?.[i]?.[j]) ? corr.d63[i][j] - corr.d252[i][j] : null) : corr[mode]?.[i]?.[j];
  const limit = mode === 'change' ? 0.6 : 1;
  const names = new Map((a.rows || []).map((row) => [row.symbol, row.name]));
  return `<section class="panel panel-body" aria-labelledby="im-corr-title">
    <header class="panel-head"><div><h2 id="im-corr-title">Cross-asset correlation</h2><p class="muted">Correlation of daily returns. Blue moves together, amber moves opposite. Low or negative values diversify. "Change" shows 3-month minus 1-year: where relationships are shifting.</p></div>
      ${segment('im-corr-window', [['d63', '3 months'], ['d252', '1 year'], ['change', 'Change']], mode)}</header>
    <div class="table-scroll im-corr" role="region" aria-label="Correlation matrix" tabindex="0"><table>
      <thead><tr><th scope="col" class="im-sym"></th>${corr.symbols.map((symbol) => `<th scope="col" title="${safe(names.get(symbol) || '')}">${safe(symbol)}</th>`).join('')}</tr></thead>
      <tbody>${corr.symbols.map((rowSymbol, i) => `<tr><th scope="row" class="im-sym" title="${safe(names.get(rowSymbol) || '')}">${safe(rowSymbol)}</th>${corr.symbols.map((colSymbol, j) => {
        const v = value(i, j);
        return i === j ? '<td class="im-diag" aria-label="Same asset">·</td>' : `<td class="num im-heat" style="--im-cell:${divergingColor(v, limit, 'corr')}" title="${safe(`${rowSymbol} vs ${colSymbol}`)}">${mode === 'change' ? signed(v, 2) : number(v, 2)}</td>`;
      }).join('')}</tr>`).join('')}</tbody></table></div></section>`;
}

function footer(response, a) {
  const coverage = a.coverage || {};
  const failed = response.refresh?.detail?.failed || [];
  const list = (label, symbols) => symbols?.length ? `<li><strong>${safe(label)}</strong> ${symbols.map((symbol) => safe(typeof symbol === 'string' ? symbol : symbol.symbol || symbol.id)).join(', ')}</li>` : '';
  return `<footer class="panel panel-body im-footer"><h2 class="im-section-title">Coverage and method</h2>
    <p class="muted">As of ${safe(dateLabel(a.asOf))} · ${coverage.loaded ?? '—'} of ${coverage.requested ?? '—'} ETFs loaded · ${a.sessions ?? '—'} sessions · computed ${safe(timeLabel(response.computedAt || a.generatedAt))}</p>
    <ul class="im-coverage">${list('Missing:', coverage.missing)}${list('Insufficient history:', coverage.insufficient)}${list('Stale:', coverage.stale)}${list('Failed last refresh:', failed)}</ul>
    <details><summary>Method notes</summary><ul class="muted im-method">
      <li>Data source: EODHD end-of-day, dividend-adjusted. All returns use adjusted closes aligned to SPY sessions.</li>
      <li>Score (0-100) blends 1/3/6/9/12-month momentum, relative strength vs SPY, the five-point trend check, distance from the 52-week high and trend stability, ranked across the universe. Duplicate ETFs are shown but not ranked.</li>
      <li>Rotation uses a weekly approximation of the JdK RS-Ratio and RS-Momentum with 14-week normalization. 100 is the SPY line.</li>
      <li>Cycle phase compares sector leadership with Fidelity's historical sector returns by phase. Pring stages use the trends of bonds (IEF), stocks (SPY) and commodities (DBC).</li>
      <li>Reward score averages momentum and strength ranks. Risk score ranks Yang-Zhang volatility 20%, tail loss (CVaR 95%) 20%, Ulcer index 15%, volatility regime 15%, 1-year max drawdown 10%, down-day capture 10% and beta 10%. Both rank every ETF across all asset classes, so T-bills sit at the safe end. Funds that trail T-bills over 6 and 12 months are capped below 50 on reward.</li>
      <li>Base rates pool every ETF in the universe over about six years. Overlap and survivorship make them descriptive, not predictive.</li>
    </ul></details></footer>`;
}

// ---------- reward and risk ----------

const RISK_GROUPS = [['core', 'All but industries'], ['sector', 'Sectors'], ['industry', 'Industries'], ['style', 'Styles'], ['country', 'Countries'],
  ['bond', 'Bonds'], ['commodity', 'Commodities'], ['currency', 'Currencies'], ['realestate', 'Real estate'], ['theme', 'Themes'], ['index', 'Indexes'], ['all', 'All']];
const RISK_GROUP_KEYS = new Set(RISK_GROUPS.map(([key]) => key));
const RISK_ORDER = [['risky', 'Riskiest first'], ['safe', 'Safest first']];
const AVOID_NOTE = 'Each reason is a simple check. Below a falling 200-day average: the long trend is down. Far below the 52-week high: deep in a drawdown. '
  + 'Lagging SPY after beta: weak even after allowing for its swings. High and rising volatility: turbulent for this fund and getting worse. '
  + 'Falls more than SPY on down days: no protection. Heavy tail losses with a weak trend: big bad days and nothing holding it up. '
  + 'Two or more reasons, or one reason inside the Avoid zone, puts a fund on this list.';

const RISK_TABLE = [
  ['Position', [['pctOfHigh', '% of high'], ['atrOffHigh', 'ATRs off']]],
  ['Relative to SPY', [['rel3m', 'Rel 3M'], ['rel6m', 'Rel 6M'], ['alpha6m', 'Alpha 6M']]],
  ['Correlation to SPY', [['corr63', 'Qtr'], ['corr126', 'Semi'], ['corr252', 'Year'], ['downCorr', 'Down-day']]],
  ['Volatility', [['volYZ', 'YZ vol'], ['volPct', 'Vol pctl'], ['downsideVol', 'Down vol']]],
  ['Tail and drawdown', [['cvar95', 'CVaR 95%'], ['ulcer', 'Ulcer'], ['maxDrawdown1y', 'Max DD 1Y']]],
  ['Reward/risk', [['rewardRisk', 'Martin'], ['stopRisk', 'Stop risk']]],
  ['Scores', [['momentumScore', 'Mom.'], ['strengthScore', 'Strength'], ['rewardScore', 'Reward'], ['riskScore', 'Risk'], ['rrQuadrant', 'Zone']]],
];
const RISK_COLUMNS = RISK_TABLE.flatMap(([band, list]) => list.map(([key, label]) => ({ ...COLUMN.get(key), label, band })));
const RISK_COLUMN_KEYS = new Set(RISK_COLUMNS.map(({ key }) => key));

const groupLabelMap = (a) => Object.fromEntries((a.groups || []).map(({ key, label }) => [key, label]));
const riskOrder = (risk) => risk.sort === 'riskScore' ? (risk.direction === 'asc' ? 'safe' : 'risky') : '';

/** Count ranked ETFs in each reward/risk zone. */
export function zoneCounts(rows) {
  const counts = Object.fromEntries(RR_KEYS.map((key) => [key, 0]));
  for (const row of rows) if (!row.duplicateOf && !row.insufficient && counts[row.rrQuadrant] != null) counts[row.rrQuadrant]++;
  return counts;
}

const LABEL_OFFSETS = [[8, 4, 'start'], [-8, 4, 'end'], [6, -8, 'start'], [-6, -8, 'end'], [6, 16, 'start'], [-6, 16, 'end']];

/** Greedy label placement: highest priority first, try a few spots around the point, skip when every spot collides. */
export function placeLabels(items, { max = 12, bounds = null, reserved = [], charWidth = 6.8, lineHeight = 12 } = {}) {
  const boxes = [...reserved]; const placed = new Map();
  const collides = (box) => boxes.some((other) => box[0] < other[2] && box[2] > other[0] && box[1] < other[3] && box[3] > other[1]);
  const outside = (box) => bounds && (box[0] < bounds[0] || box[1] < bounds[1] || box[2] > bounds[2] || box[3] > bounds[3]);
  for (const item of [...items].sort((a, b) => b.priority - a.priority)) {
    if (placed.size >= max) break;
    const width = String(item.text).length * charWidth + 4;
    for (const [dx, dy, anchor] of LABEL_OFFSETS) {
      const x = item.x + dx; const y = item.y + dy;
      const box = [anchor === 'start' ? x - 1 : x - width, y - lineHeight + 2, anchor === 'start' ? x + width : x + 1, y + 3];
      if (outside(box) || collides(box)) continue;
      boxes.push(box); placed.set(item.id, { x, y, anchor });
      break;
    }
  }
  return placed;
}

function rrMap(rows, cash, { label }) {
  const width = 720; const height = 470;
  const m = { top: 12, right: 14, bottom: 40, left: 48 };
  const [left, right, top, bottom] = [m.left, width - m.right, m.top, height - m.bottom];
  const clamp = (value) => Math.max(0, Math.min(100, value));
  const x = (value) => left + (clamp(value) / 100) * (right - left);
  const y = (value) => bottom - (clamp(value) / 100) * (bottom - top);
  const cx = x(50); const cy = y(50);
  const rect = (key, x1, y1, x2, y2) => `<rect class="im-rr-bg im-${RR[key].tone}" x="${x1.toFixed(1)}" y="${y1.toFixed(1)}" width="${(x2 - x1).toFixed(1)}" height="${(y2 - y1).toFixed(1)}"/>`;
  const corners = [['favor', left + 10, top + 18, 'start'], ['aggressive', right - 10, top + 18, 'end'], ['shelter', left + 10, bottom - 22, 'start'], ['avoid', right - 10, cy + 18, 'end']];
  const reserved = corners.map(([, px, py, anchor]) => anchor === 'start' ? [px - 2, py - 14, px + 150, py + 17] : [px - 150, py - 14, px + 2, py + 17]);
  const ticks = [0, 25, 50, 75, 100].map((value) => `<line class="im-grid" x1="${x(value).toFixed(1)}" x2="${x(value).toFixed(1)}" y1="${top}" y2="${bottom}"/>
    <text class="im-axis" x="${x(value).toFixed(1)}" y="${bottom + 14}" text-anchor="middle">${value}</text>
    <line class="im-grid" x1="${left}" x2="${right}" y1="${y(value).toFixed(1)}" y2="${y(value).toFixed(1)}"/>
    <text class="im-axis" x="${left - 6}" y="${(y(value) + 4).toFixed(1)}" text-anchor="end">${value}</text>`).join('');
  let cashMark = '';
  if (cash && numeric(cash.riskScore) && numeric(cash.rewardScore)) {
    const [px, py] = [x(cash.riskScore), y(cash.rewardScore)];
    const text = `Cash hurdle (${cash.symbol})`;
    const description = `${cash.symbol} ${cash.name}: cash hurdle, reward ${scoreText(cash.rewardScore)}, risk ${scoreText(cash.riskScore)}`;
    reserved.push([px - 8, py - 8, px + 12 + text.length * 6.8, py + 8]);
    cashMark = `<g class="im-rr-cash" data-im-rr="${safe(cash.symbol)}" tabindex="0" role="img" aria-label="${safe(description)}"><title>${safe(description)}</title>
      <path d="M${px.toFixed(1)} ${(py - 7).toFixed(1)}L${(px + 7).toFixed(1)} ${py.toFixed(1)}L${px.toFixed(1)} ${(py + 7).toFixed(1)}L${(px - 7).toFixed(1)} ${py.toFixed(1)}Z"/>
      <text x="${(px + 11).toFixed(1)}" y="${(py + 4).toFixed(1)}">${safe(text)}</text></g>`;
  }
  const points = rows.map((row) => ({ row, px: x(row.riskScore), py: y(row.rewardScore) }));
  const placed = placeLabels(points.map(({ row, px, py }) => ({ id: row.symbol, x: px, y: py, text: row.symbol, priority: Math.abs(row.rewardScore - row.riskScore) })),
    { max: 12, bounds: [left, top, right, bottom], reserved });
  const dots = points.map(({ row, px, py }) => {
    const zone = RR[row.rrQuadrant];
    const description = `${row.symbol} ${row.name}: ${zone?.label || 'Unclassified'}, reward ${scoreText(row.rewardScore)}, risk ${scoreText(row.riskScore)}${row.avoidReasons?.length ? `, ${row.avoidReasons.length} warning signs` : ''}`;
    return `<g class="im-rr-point im-${zone?.tone || 'muted'}" data-im-rr="${safe(row.symbol)}" tabindex="0" role="img" aria-label="${safe(description)}"><title>${safe(description)}</title>
      <circle cx="${px.toFixed(1)}" cy="${py.toFixed(1)}" r="5"/>${placed.has(row.symbol) ? '' : `<text class="im-rr-hover" x="${(px + 8).toFixed(1)}" y="${(py + 4).toFixed(1)}">${safe(row.symbol)}</text>`}</g>`;
  }).join('');
  const labels = points.filter(({ row }) => placed.has(row.symbol)).map(({ row }) => {
    const spot = placed.get(row.symbol);
    return `<text class="im-rr-label" x="${spot.x.toFixed(1)}" y="${spot.y.toFixed(1)}" text-anchor="${spot.anchor}">${safe(row.symbol)}</text>`;
  }).join('');
  return `<svg class="im-rr" viewBox="0 0 ${width} ${height}" role="group" aria-label="${safe(label)}">
    ${rect('favor', left, top, cx, cy)}${rect('aggressive', cx, top, right, cy)}${rect('shelter', left, cy, cx, bottom)}${rect('avoid', cx, cy, right, bottom)}
    ${ticks}
    <line class="im-rr-mid" x1="${cx.toFixed(1)}" x2="${cx.toFixed(1)}" y1="${top}" y2="${bottom}"/><line class="im-rr-mid" x1="${left}" x2="${right}" y1="${cy.toFixed(1)}" y2="${cy.toFixed(1)}"/>
    ${corners.map(([key, px, py, anchor]) => `<text class="im-rr-qlabel im-${RR[key].tone}" x="${px}" y="${py}" text-anchor="${anchor}">${RR[key].label}</text>
      <text class="im-rr-qsub" x="${px}" y="${py + 13}" text-anchor="${anchor}">${safe(RR[key].text)}</text>`).join('')}
    <text class="im-axis-title" x="${(left + right) / 2}" y="${height - 6}" text-anchor="middle">Risk score: riskier to the right →</text>
    <text class="im-axis-title" transform="translate(13 ${(top + bottom) / 2}) rotate(-90)" text-anchor="middle">Reward score: stronger upward →</text>
    ${cashMark}<g class="im-rr-dots">${dots}</g><g class="im-rr-labels" aria-hidden="true">${labels}</g></svg>`;
}

function reasonChips(reasons) {
  return reasons?.length ? `<ul class="im-reasons" aria-label="Reasons to be careful">${reasons.map((reason) => `<li class="im-reason">${safe(reason)}</li>`).join('')}</ul>`
    : '<p class="muted">No warning signs.</p>';
}

const RR_DETAIL_EMPTY = '<p class="muted">Hover or focus a dot to see its risk details.</p><p class="muted">The diamond is T-bills, the cash hurdle. A fund that trails T-bills over both 6 and 12 months is capped below 50 on reward.</p>';

function rrDetail(a, symbol) {
  const row = (a.rows || []).find((item) => item.symbol === symbol);
  if (!row) return RR_DETAIL_EMPTY;
  const cells = [
    ['% of 52-week high', share(row.pctOfHigh)], ['ATRs off high', number(row.atrOffHigh, 1)],
    ['Rel 3M vs SPY', pct(row.rel3m), tone(row.rel3m)], ['Rel 6M vs SPY', pct(row.rel6m), tone(row.rel6m)], ['Alpha 6M', pct(row.alpha6m), tone(row.alpha6m)],
    ['Corr Qtr / Semi / Year', `${number(row.corr63, 2)} / ${number(row.corr126, 2)} / ${number(row.corr252, 2)}`],
    ['Down-day corr', `${number(row.downCorr, 2)}${numeric(row.downCorr) && row.downCorr < DIVERSIFIER ? ' (diversifier)' : ''}`],
    ['YZ volatility', plainText(COLUMN.get('volYZ'), row)], ['Vol percentile', `${number(row.volPct, 0)} of 100`],
    ['CVaR 95%', plainText(COLUMN.get('cvar95'), row)], ['Max drawdown 1Y', plainText(COLUMN.get('maxDrawdown1y'), row)],
    ['Martin ratio', number(row.rewardRisk, 2)],
  ];
  return `<h3>${safe(row.symbol)} <span class="muted">${safe(row.name)}</span></h3>
    <p class="im-rr-scores">${rrChip(row.rrQuadrant)} <span class="num">Reward ${scoreText(row.rewardScore)}</span> <span class="num negative">Risk ${scoreText(row.riskScore)}</span>${row.belowCash ? ` ${chip('Trails T-bills', 'warning')}` : ''}</p>
    <dl class="im-dl">${cells.map(([label, text, cls]) => `<dt>${safe(label)}</dt><dd${cls ? ` class="${cls}"` : ''}>${text}</dd>`).join('')}</dl>
    ${reasonChips(row.avoidReasons)}
    <button type="button" class="text-link" data-action="im-focus" data-value="${safe(row.symbol)}">Open in snapshot</button>`;
}

function rrStrip(rows, quad) {
  const counts = zoneCounts(rows);
  const button = (key, label, total, toneName, text = '') => `<button type="button" class="im-rr-count${toneName ? ` im-${toneName}` : ''}" data-action="im-rr-quad" data-value="${key}" aria-pressed="${quad === key}"${text ? ` title="${safe(text)}"` : ''}>
    <b>${safe(label)}</b> <span class="num">${total}</span>${text ? `<small>${safe(text)}</small>` : ''}</button>`;
  return `<div class="im-rr-strip" role="group" aria-label="Filter the risk table by zone">${button('all', 'All', rows.length, '', 'Every zone')}${
    RR_KEYS.map((key) => button(key, RR[key].label, counts[key], RR[key].tone, RR[key].text)).join('')}</div>`;
}

/** Avoid list: equal weight to the buy-side lists, every reason shown as a chip. */
function avoidCard(a, items, { explain = true, limit = 8 } = {}) {
  const labels = groupLabelMap(a);
  const item = (entry) => avoidItem(entry, labels);
  const shown = (items || []).slice(0, limit); const more = (items || []).slice(limit);
  return `<article class="panel panel-body im-pickcard im-avoidcard"><h3>Avoid ${helpTooltip('im-help-avoid', 'avoid list', 'Funds with two or more warning signs, or a warning sign inside the Avoid zone (weak reward, high risk). Sorted by the number of signs. This is the what-to-skip list.')}</h3>
    <p class="muted">Weak reward with high risk, or several warning signs. Across all groups.</p>
    ${shown.length ? `<ol class="im-avoidlist">${shown.map(item).join('')}</ol>${more.length ? `<details class="im-avoid-more"><summary>Show ${more.length} more</summary><ol class="im-avoidlist" start="${limit + 1}">${more.map(item).join('')}</ol></details>` : ''}` : '<p class="muted">Nothing meets the avoid tests right now.</p>'}
    ${explain ? `<details class="im-avoid-explain"><summary>What the reasons mean</summary><p>${safe(AVOID_NOTE)}</p></details>` : ''}</article>`;
}

function avoidItem(item, labels) {
  return `<li>
      <div class="im-avoid-head"><button type="button" class="im-pick" data-action="im-focus" data-value="${safe(item.symbol)}" aria-label="${safe(`Show ${item.symbol} ${item.name} in the snapshot table`)}">
        <b>${safe(item.symbol)}</b><span>${safe(item.name)}</span></button>
        <span class="im-avoid-scores"><span class="risk" title="Risk score, higher is riskier">Risk <b>${scoreText(item.riskScore)}</b></span><span title="Reward score, higher is stronger">Reward <b>${scoreText(item.rewardScore)}</b></span></span></div>
      <div class="im-avoid-meta">${rrChip(item.rrQuadrant)}<span>${safe(labels[item.group] || item.group || '')}</span><span title="Share of the 52-week high">${share(item.pctOfHigh)} of high</span>
        <span class="${tone(item.alpha6m)}" title="Beta-adjusted return vs SPY over 6 months">Alpha 6M ${pct(item.alpha6m)}</span>${trendDots(item.trend)}</div>
      ${reasonChips(item.reasons)}</li>`;
}

function favorCard(rows, groupLabel) {
  return `<article class="panel panel-body im-pickcard im-favorcard"><h3>Best reward for the risk ${helpTooltip('im-help-favor', 'favor list', 'Funds in the Favor zone (strong reward, lower risk), ranked by how far reward exceeds risk.')}</h3>
    <p class="muted">Favor zone, ranked by reward minus risk. ${safe(groupLabel)}.</p>
    ${rows.length ? `<ol class="im-avoidlist">${rows.map((row) => `<li>
      <div class="im-avoid-head"><button type="button" class="im-pick" data-action="im-focus" data-value="${safe(row.symbol)}" aria-label="${safe(`Show ${row.symbol} ${row.name} in the snapshot table`)}">
        <b>${safe(row.symbol)}</b><span>${safe(row.name)}</span></button>
        <span class="im-avoid-scores"><span class="reward" title="Reward score, higher is stronger">Reward <b>${scoreText(row.rewardScore)}</b></span><span title="Risk score, higher is riskier">Risk <b>${scoreText(row.riskScore)}</b></span></span></div>
      <div class="im-avoid-meta"><span title="Share of the 52-week high">${share(row.pctOfHigh)} of high</span><span class="${tone(row.alpha6m)}" title="Beta-adjusted return vs SPY over 6 months">Alpha 6M ${pct(row.alpha6m)}</span>
        <span title="Martin ratio: 12-month return per unit of drawdown pain">Martin ${number(row.rewardRisk, 1)}</span>${trendDots(row.trend)}</div></li>`).join('')}</ol>`
      : '<p class="muted">No fund in this group is in the Favor zone.</p>'}</article>`;
}

function riskTable(a, state) {
  const risk = state.risk;
  const labels = groupLabelMap(a);
  const rows = sortRows(riskRows(a.rows || [], risk, labels), risk.sort, risk.direction);
  // One absolute scale across every ranked ETF, so red means risky in any group.
  const scales = columnScales(RISK_COLUMNS, riskRows(a.rows || [], { group: 'all' }));
  const bands = RISK_TABLE.map(([label, list]) => `<th scope="colgroup" colspan="${list.length}">${safe(label)}</th>`).join('');
  const header = RISK_COLUMNS.map((column, index) => headerCell(column, { action: 'im-risk-sort', sort: risk.sort, direction: risk.direction,
    first: index > 0 && RISK_COLUMNS[index - 1].band !== column.band, prefix: 'im-risk-help' })).join('');
  const body = rows.map((row) => `<tr data-im-risk-row="${safe(row.symbol)}"><th scope="row" class="im-sym">
      <button type="button" class="im-expand" data-action="im-focus" data-value="${safe(row.symbol)}" aria-label="${safe(`Open ${row.symbol} ${row.name} in the snapshot table`)}"><b>${safe(row.symbol)}</b></button><span class="im-name">${safe(row.name)}</span></th>
    ${RISK_COLUMNS.map((column, index) => cell(column, row, scales).replace(/^<td class="/, index > 0 && RISK_COLUMNS[index - 1].band !== column.band ? '<td class="im-band-start ' : '<td class="')).join('')}</tr>`).join('');
  const zone = risk.quad === 'all' ? 'every zone' : `${RR[risk.quad]?.label} zone`;
  return `<p class="muted im-count" role="status">${rows.length} ETFs · ${safe(RISK_GROUPS.find(([key]) => key === risk.group)?.[1] || '')} · ${safe(zone)}</p>
    <div class="table-scroll im-snapshot im-risktable" role="region" aria-label="Risk table" tabindex="0"><table>
      <thead><tr class="im-bands"><th class="im-sym" scope="col"></th>${bands}</tr>
      <tr><th scope="col" class="im-sym">ETF</th>${header}</tr></thead>
      <tbody>${body || `<tr><td colspan="${RISK_COLUMNS.length + 1}" class="muted">No ETFs match these filters.</td></tr>`}</tbody></table></div>
    <p class="muted im-legend">Red cells are riskier, measured across every ETF, so a calm bond fund and a wild crypto fund share one scale. Correlation is blue when it moves with SPY and amber when it moves opposite: not good or bad by itself. Returns are green above and red below SPY.</p>`;
}

function groupRiskBars(a) {
  const net = (group) => (group.rewardScore ?? 0) - (group.riskScore ?? 0);
  const groups = (a.groupSummary || []).filter((group) => numeric(group.riskScore) || numeric(group.rewardScore)).sort((x, y) => net(y) - net(x));
  if (!groups.length) return '';
  return `<section class="panel panel-body im-grouprisk" aria-labelledby="im-grouprisk-title">
    <h2 id="im-grouprisk-title" class="im-section-title">Groups: reward vs risk ${helpTooltip('im-help-grouprisk', 'group reward and risk', 'Average reward and risk score of the funds in each group, plus how many sit on the avoid side. Best balance of reward over risk first.')}</h2>
    <p class="muted">Average member scores. Green is reward, red is risk. Best balance first.</p>
    <ul class="im-gr-list">${groups.map((group) => `<li><span class="im-gr-name">${safe(group.label)}</span>
      <span class="im-gr-bar"><span class="im-gr-tag">Reward</span>${bar(group.rewardScore, 100, `${group.label} reward score ${scoreText(group.rewardScore)}`, 'reward')}<span class="num">${scoreText(group.rewardScore)}</span></span>
      <span class="im-gr-bar"><span class="im-gr-tag">Risk</span>${bar(group.riskScore, 100, `${group.label} risk score ${scoreText(group.riskScore)}`, 'risk')}<span class="num">${scoreText(group.riskScore)}</span></span>
      <span class="num ${group.avoidCount ? 'negative' : 'muted'}">${group.avoidCount ?? 0} to avoid</span>
      ${RISK_GROUP_KEYS.has(group.key) ? `<button type="button" class="text-link" data-action="im-rr-group" data-value="${safe(group.key)}" aria-label="${safe(`Show ${group.label} on the risk map`)}">Show</button>` : '<span></span>'}</li>`).join('')}</ul></section>`;
}

function riskTab(a, state) {
  const risk = state.risk;
  const inGroup = riskRows(a.rows || [], { group: risk.group });
  const cash = (a.rows || []).find((row) => row.rrQuadrant === 'cash');
  const points = inGroup.filter((row) => row.rrQuadrant && row.rrQuadrant !== 'cash' && numeric(row.rewardScore) && numeric(row.riskScore));
  const groupLabel = RISK_GROUPS.find(([key]) => key === risk.group)?.[1] || risk.group;
  const favor = inGroup.filter((row) => row.rrQuadrant === 'favor').sort((x, y) => (y.rewardScore - y.riskScore) - (x.rewardScore - x.riskScore)).slice(0, 10);
  return `<div class="im-risk">
    <section class="panel panel-body" aria-labelledby="im-rr-title">
      <header class="panel-head"><div><h2 id="im-rr-title">Reward vs risk ${helpTooltip('im-help-rrmap', 'reward vs risk map', `Reward: ${HELP.rewardScore} Risk: ${HELP.riskScore}`)}</h2>
        <p class="muted">Each dot is an ETF. Higher is stronger reward (momentum and strength). Further right is more risk (volatility, tail loss, drawdown, beta). Top-left is where to be. Bottom-right is what to avoid.</p></div></header>
      <nav class="im-subnav" aria-label="Risk map group">${segment('im-rr-group', RISK_GROUPS, risk.group)}</nav>
      ${points.length ? `<div class="im-rrg-layout"><div class="im-rrg-wrap">${rrMap(points, cash, { label: `Reward score against risk score for ${groupLabel}` })}</div>
        <aside class="im-rrg-detail im-rr-detail" data-im-rr-detail aria-live="polite">${RR_DETAIL_EMPTY}</aside></div>`
        : empty('No reward and risk scores', `No ${groupLabel.toLowerCase()} have reward and risk scores yet.`)}
      ${rrStrip(inGroup, risk.quad)}
    </section>
    <div class="im-riskpair">${favorCard(favor, groupLabel)}${avoidCard(a, a.whatsNext?.avoid || [])}</div>
    <section class="panel panel-body" aria-labelledby="im-risktable-title">
      <header class="panel-head"><div><h2 id="im-risktable-title">Risk table</h2><p class="muted">Position, relative strength, correlation, volatility and drawdown for every ranked ETF. Click a column to sort.</p></div>
        <div class="actions">${segment('im-risk-order', RISK_ORDER, riskOrder(risk))}</div></header>
      <div class="im-toolbar">
        <label class="im-control im-search"><span>Search</span><input type="search" data-im-input="risk-query" value="${safe(risk.query)}" placeholder="Symbol, name, sector or country" aria-label="Search the risk table"></label>
        <label class="im-control"><span>Group</span><select data-im-input="risk-group">${RISK_GROUPS.map(([key, label]) => option(key, label, risk.group)).join('')}</select></label>
        <div class="im-control"><span>Zone</span>${segment('im-rr-quad', [['all', 'All'], ...RR_KEYS.map((key) => [key, RR[key].label])], risk.quad)}</div>
      </div>
      <div data-im-risk-table>${riskTable(a, state)}</div></section>
    ${groupRiskBars(a)}
  </div>`;
}

function riskBlock(row) {
  const scores = [['Reward', row.rewardScore, 'reward'], ['Risk', row.riskScore, 'risk'], ['Momentum', row.momentumScore, ''], ['Strength', row.strengthScore, '']];
  return `<div class="im-riskblock"><h4>Reward and risk</h4>
    <p>${rrChip(row.rrQuadrant)}${row.belowCash ? ` ${chip('Trails T-bills', 'warning')}` : ''}</p>
    <ul class="im-breadth">${scores.map(([label, value, cls]) => `<li><span>${label}</span>${bar(value, 100, `${label} score ${scoreText(value)} of 100`, cls)}<span class="num">${scoreText(value)}</span></li>`).join('')}</ul>
    <h4>Reasons to be careful</h4>${reasonChips(row.avoidReasons)}</div>`;
}

// ---------- state ----------

function initialState(env) {
  const state = env.state || {};
  const params = env.params || {};
  state.tab = TAB_KEYS.has(params.tab) ? params.tab : TAB_KEYS.has(state.tab) ? state.tab : 'next';
  state.rrgGroup = RRG_KEYS.has(params.group) ? params.group : RRG_KEYS.has(state.rrgGroup) ? state.rrgGroup : 'sector';
  state.rrgTails ||= 'on';
  state.snap = { preset: 'overview', sort: 'rank', direction: 'asc', query: '', group: 'all', hideDuplicates: true, grouped: true, expanded: [], ...state.snap };
  state.heat = { group: 'sector', sort: 'r3m', direction: 'desc', ...state.heat };
  state.bump = { group: 'sector', mode: 'rank', ...state.bump };
  state.risk = { group: 'core', quad: 'all', query: '', sort: 'riskScore', direction: 'desc', ...state.risk };
  if (!RISK_GROUP_KEYS.has(state.risk.group)) state.risk.group = 'core';
  state.ratioFilter ||= 'all';
  state.corrWindow ||= 'd63';
  return state;
}

function loadStyles(doc) {
  if (doc.head.querySelector(`[${STYLE_ATTRIBUTE}]`)) return;
  const link = doc.createElement('link');
  link.rel = 'stylesheet';
  link.href = new URL('./intermarket.css', import.meta.url).href;
  link.setAttribute(STYLE_ATTRIBUTE, '');
  doc.head.append(link);
}

function wait(ms, signal) {
  return new Promise((resolve, reject) => {
    if (signal?.aborted) return reject(signal.reason);
    const stop = () => { clearTimeout(timer); reject(signal.reason); };
    const timer = setTimeout(() => { signal?.removeEventListener('abort', stop); resolve(); }, ms);
    signal?.addEventListener('abort', stop, { once: true });
  });
}

const TAB_RENDERERS = { next: whatsNextTab, risk: riskTab, rotation: rotationTab, groups: groupsTab, heatmap: heatmapTab, momentum: momentumTab,
  ratios: ratiosTab, snapshot: snapshotTab, correlation: correlationTab };

export async function render(env) {
  const { main, signal } = env;
  const doc = main.ownerDocument;
  loadStyles(doc);
  const state = initialState(env);
  const active = () => (env.isActive ? env.isActive() : true) && !signal?.aborted;
  let response = null; let loadError = null; let refreshError = null; let refreshing = false; let polling = false; let shownComputedAt;

  main.innerHTML = `${heading('Intermarket Analysis', 'Where money is rotating across asset classes, sectors, styles, countries and themes, and what that suggests for the next 3 to 6 months.',
    '<span data-im-tools></span>')}<div class="im" data-im-root><div data-im-status></div><div data-im-body>${pending('Loading intermarket analysis…')}</div></div>`;
  const root = main.querySelector('[data-im-root]');
  const statusNode = root.querySelector('[data-im-status]');
  const bodyNode = root.querySelector('[data-im-body]');
  const toolsNode = main.querySelector('[data-im-tools]');

  const running = () => refreshing || Boolean(response?.running);
  function paintTools() {
    toolsNode.innerHTML = `<button type="button" class="button" data-action="im-refresh"${running() ? ' disabled' : ''}>${icon('refresh')}${running() ? 'Refreshing…' : 'Refresh prices'}</button>`;
  }
  function paintStatus() {
    paintTools();
    const refresh = response?.refresh;
    const parts = [];
    if (refreshError) parts.push(notice('Refresh could not start', refreshError, '', true));
    if (loadError) parts.push(notice('Intermarket analysis could not be loaded', loadError, '<button type="button" class="text-link" data-action="im-retry">Retry</button>', true));
    if (response?.running && response.analysis) parts.push(`<div class="inline-progress" role="status">${icon('clock')} <span>Refreshing ETF prices. The page updates when the new analysis is ready.</span></div>`);
    if (!response?.running && refresh?.state === 'failed' && response?.analysis) parts.push(notice('The last refresh failed', `${refresh.detail?.error || 'Unknown error'}. Showing the previous analysis.`, '', true));
    if (!response?.running && refresh?.state === 'partial' && refresh.detail?.failed?.length) {
      parts.push(notice(`${refresh.detail.failed.length} ETFs did not update`, refresh.detail.failed.map((item) => item.symbol || item.id).join(', ')));
    }
    const analysis = response?.analysis;
    if (analysis) parts.push(`<p class="muted im-asof">As of <strong>${safe(dateLabel(response.asOf || analysis.asOf))}</strong> · ${(analysis.rows || []).length} ETFs · benchmark ${safe(analysis.benchmark || 'SPY')} · updated ${safe(timeLabel(response.computedAt))}</p>`);
    statusNode.innerHTML = parts.join('');
  }
  function paintTab() {
    const panel = root.querySelector('[data-im-tab-panel]');
    if (!panel || !response?.analysis) return;
    panel.innerHTML = TAB_RENDERERS[state.tab](response.analysis, state);
    bindHelpTooltips(panel);
  }
  function paintBody() {
    const analysis = response?.analysis;
    if (!analysis) {
      if (loadError && !response) { bodyNode.innerHTML = ''; return; }
      if (response?.running) {
        bodyNode.innerHTML = `${pending('Loading ETF history for the first time…')}<p class="muted im-firstload">The first load fetches about six years of daily prices for more than 200 ETFs. It takes 20 to 60 seconds. This page updates by itself.</p>`;
      } else if (response?.refresh?.state === 'failed') {
        bodyNode.innerHTML = notice('The first load failed', response.refresh.detail?.error || 'Unknown error', '', true)
          + empty('No intermarket analysis yet', 'Fix the problem above, then refresh prices.', 'warning');
      } else {
        bodyNode.innerHTML = empty('No intermarket analysis yet', 'Refresh prices to load ETF history and build the analysis.', 'info',
          '<button type="button" class="button primary" data-action="im-refresh">Refresh prices</button>');
      }
      return;
    }
    shownComputedAt = response.computedAt ?? analysis.generatedAt;
    bodyNode.innerHTML = `${regimeStrip(analysis)}
      <nav class="im-tabs" aria-label="Intermarket views">${segment('im-tab', TABS, state.tab, 'tabs')}</nav>
      <div data-im-tab-panel></div>${footer(response, analysis)}`;
    bindHelpTooltips(bodyNode);
    paintTab();
  }
  function apply(next) {
    const changed = !response?.analysis || (next.analysis && (next.computedAt ?? next.analysis.generatedAt) !== shownComputedAt) || (!next.analysis && !response?.analysis);
    response = next;
    loadError = null;
    paintStatus();
    if (changed) paintBody();
  }
  async function load() {
    try {
      const next = await env.api('intermarket', { plain: true, signal });
      if (!active()) return;
      apply(next);
    } catch (error) {
      if (error?.name === 'AbortError' || !active()) return;
      loadError = error.message || 'Request failed';
      paintStatus();
      paintBody();
    }
  }
  async function poll() {
    if (polling) return;
    polling = true;
    try {
      while (active() && response?.running) {
        await wait(POLL_MS, signal);
        if (!active()) return;
        await load();
        if (loadError) return;
      }
    } catch { /* aborted */ } finally { polling = false; }
  }
  async function refresh() {
    if (running()) return;
    refreshing = true; refreshError = null;
    paintStatus();
    try {
      const next = await env.api('intermarket/refresh', { plain: true, method: 'POST', body: {}, signal });
      if (!active()) return;
      refreshing = false;
      apply({ ...next, running: next.running ?? true });
      poll();
    } catch (error) {
      if (error?.name === 'AbortError' || !active()) return;
      refreshError = error.status === 409 ? `${error.message}. The ETF price provider key is missing on the server.` : error.message || 'Request failed';
      env.toast?.(refreshError);
    } finally {
      refreshing = false;
      if (active()) paintStatus();
    }
  }

  const replaceParams = (patch) => env.replaceParams?.(patch);
  const handlers = {
    'im-refresh': refresh,
    'im-retry': () => load().then(() => poll()),
    'im-tab'(value) {
      if (!TAB_KEYS.has(value)) return;
      state.tab = value;
      replaceParams({ tab: value === 'next' ? null : value });
      root.querySelectorAll('.im-tabs [data-action="im-tab"]').forEach((button) => button.setAttribute('aria-pressed', String(button.dataset.value === value)));
      paintTab();
    },
    'im-rrg-group'(value) {
      if (!RRG_KEYS.has(value)) return;
      state.rrgGroup = value;
      replaceParams({ group: value === 'sector' ? null : value });
      paintTab();
      root.querySelector(`[data-action="im-rrg-group"][data-value="${value}"]`)?.focus();
    },
    'im-rr-group'(value) {
      if (!RISK_GROUP_KEYS.has(value)) return;
      state.risk.group = value;
      if (state.tab === 'risk') paintTab(); else handlers['im-tab']('risk');
      root.querySelector(`.im-subnav [data-action="im-rr-group"][data-value="${value}"]`)?.focus();
    },
    'im-rr-quad'(value) {
      if (value !== 'all' && !RR[value]) return;
      state.risk.quad = value === state.risk.quad ? 'all' : value;
      paintRiskTable();
      syncPressed('im-rr-quad', state.risk.quad);
    },
    'im-risk-sort'(value) {
      if (!RISK_COLUMN_KEYS.has(value)) return;
      if (state.risk.sort === value) state.risk.direction = state.risk.direction === 'asc' ? 'desc' : 'asc';
      else { state.risk.sort = value; state.risk.direction = COLUMN.get(value).ascending ? 'asc' : 'desc'; }
      paintRiskTable();
      syncPressed('im-risk-order', riskOrder(state.risk));
      root.querySelector(`[data-action="im-risk-sort"][data-value="${value}"]`)?.focus();
    },
    'im-risk-order'(value) {
      Object.assign(state.risk, { sort: 'riskScore', direction: value === 'safe' ? 'asc' : 'desc' });
      paintRiskTable();
      syncPressed('im-risk-order', riskOrder(state.risk));
    },
    'im-rrg-tails'(value) { state.rrgTails = value === 'off' ? 'off' : 'on'; paintTab(); },
    'im-bump-mode'(value) { state.bump.mode = value === 'score' ? 'score' : 'rank'; paintTab(); },
    'im-ratio-filter'(value) { state.ratioFilter = value; paintTab(); root.querySelector(`[data-action="im-ratio-filter"][data-value="${value}"]`)?.focus(); },
    'im-corr-window'(value) { state.corrWindow = ['d63', 'd252', 'change'].includes(value) ? value : 'd63'; paintTab(); },
    'im-snap-preset'(value) {
      if (!PRESETS[value]) return;
      state.snap.preset = value;
      root.querySelectorAll('[data-action="im-snap-preset"]').forEach((button) => button.setAttribute('aria-pressed', String(button.dataset.value === value)));
      paintTable();
    },
    'im-snap-sort'(value) {
      const column = COLUMN.get(value);
      if (!column) return;
      if (state.snap.sort === value) state.snap.direction = state.snap.direction === 'asc' ? 'desc' : 'asc';
      else { state.snap.sort = value; state.snap.direction = column.ascending ? 'asc' : 'desc'; }
      paintTable();
      root.querySelector(`[data-action="im-snap-sort"][data-value="${value}"]`)?.focus();
    },
    'im-snap-expand'(value, button) {
      const set = new Set(state.snap.expanded);
      const open = !set.has(value);
      if (open) set.add(value); else set.delete(value);
      state.snap.expanded = [...set];
      const tr = button.closest('tr');
      const row = response.analysis.rows.find(({ symbol }) => symbol === value);
      button.setAttribute('aria-expanded', String(open));
      button.setAttribute('aria-label', `${row.symbol} ${row.name}: ${open ? 'hide' : 'show'} details`);
      tr.classList.toggle('open', open);
      if (open) {
        tr.insertAdjacentHTML('afterend', detailRow(response.analysis, row, tr.closest('table').querySelector('thead tr:last-child').children.length));
      } else if (tr.nextElementSibling?.classList.contains('im-detail')) tr.nextElementSibling.remove();
    },
    'im-heat-sort'(value) {
      if (!HEAT_COLUMNS.some(([key]) => key === value)) return;
      if (state.heat.sort === value) state.heat.direction = state.heat.direction === 'asc' ? 'desc' : 'asc';
      else { state.heat.sort = value; state.heat.direction = 'desc'; }
      const node = root.querySelector('[data-im-heat]');
      if (node) node.innerHTML = heatTable(response.analysis, state);
      root.querySelector(`[data-action="im-heat-sort"][data-value="${value}"]`)?.focus();
    },
    'im-focus'(value) {
      if (!response?.analysis?.rows?.some(({ symbol }) => symbol === value)) return;
      Object.assign(state.snap, { query: value, group: 'all', hideDuplicates: false, expanded: [...new Set([...state.snap.expanded, value])] });
      handlers['im-tab']('snapshot');
      root.querySelector(`[data-im-row="${value}"] .im-expand`)?.focus();
    },
    'im-group-snapshot'(value) {
      if (!(response?.analysis?.groups || []).some(({ key }) => key === value)) return;
      Object.assign(state.snap, { query: '', group: value });
      handlers['im-tab']('snapshot');
      root.querySelector('[data-im-input="snap-group"]')?.focus();
    },
  };
  function paintTable() {
    const node = root.querySelector('[data-im-table]');
    if (!node || !response?.analysis) return;
    node.innerHTML = snapshotTable(response.analysis, state);
    bindHelpTooltips(node);
  }
  function paintRiskTable() {
    const node = root.querySelector('[data-im-risk-table]');
    if (!node || !response?.analysis) return;
    node.innerHTML = riskTable(response.analysis, state);
    bindHelpTooltips(node);
  }
  const syncPressed = (name, value) => root.querySelectorAll(`[data-action="${name}"]`).forEach((button) => button.setAttribute('aria-pressed', String(button.dataset.value === value)));
  const inputs = {
    'snap-query'(control) { state.snap.query = control.value; paintTable(); },
    'snap-group'(control) { state.snap.group = control.value; paintTable(); },
    'snap-dup'(control) { state.snap.hideDuplicates = control.checked; paintTable(); },
    'snap-grouped'(control) { state.snap.grouped = control.checked; paintTable(); },
    'heat-group'(control) { state.heat.group = control.value; const node = root.querySelector('[data-im-heat]'); if (node) node.innerHTML = heatTable(response.analysis, state); },
    'risk-query'(control) { state.risk.query = control.value; paintRiskTable(); },
    'risk-group'(control) {
      if (!RISK_GROUP_KEYS.has(control.value)) return;
      state.risk.group = control.value;
      paintTab();
      root.querySelector('[data-im-input="risk-group"]')?.focus();
    },
    'bump-group'(control) { state.bump.group = control.value; paintTab(); root.querySelector('[data-im-input="bump-group"]')?.focus(); },
  };

  const onClick = (event) => {
    const control = event.target.closest('[data-action]');
    if (!control || !root.contains(control) && !toolsNode.contains(control) || control.disabled) return;
    const handler = handlers[control.dataset.action];
    if (handler) handler(control.dataset.value, control, event);
  };
  const onInput = (event) => {
    const control = event.target.closest?.('[data-im-input]');
    const handler = control && inputs[control.dataset.imInput];
    if (!handler) return;
    if (event.type === 'input' && control.tagName !== 'INPUT') return;
    if (event.type === 'change' && control.type === 'search') return;
    handler(control);
  };
  const showRrg = (event) => {
    if (!response?.analysis) return;
    const point = event.target.closest?.('[data-im-rrg]');
    const detail = root.querySelector('[data-im-rrg-detail]');
    if (point && detail) detail.innerHTML = rrgDetail(response.analysis, state, point.dataset.imRrg);
    const dot = event.target.closest?.('[data-im-rr]');
    const card = root.querySelector('[data-im-rr-detail]');
    if (dot && card) card.innerHTML = rrDetail(response.analysis, dot.dataset.imRr);
  };
  root.addEventListener('click', onClick);
  toolsNode.addEventListener('click', onClick);
  root.addEventListener('input', onInput);
  root.addEventListener('change', onInput);
  root.addEventListener('mouseover', showRrg);
  root.addEventListener('focusin', showRrg);

  paintTools();
  await load();
  if (response?.running) poll();
}
