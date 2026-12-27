// Small numeric helpers shared by the macro and intermarket calculations. Arrays may contain nulls for missing values.
const finite = (value) => typeof value === 'number' && Number.isFinite(value);

export function sma(values, period) {
  const out = new Array(values.length).fill(null);
  let sum = 0; let count = 0;
  for (let i = 0; i < values.length; i++) {
    if (finite(values[i])) { sum += values[i]; count++; }
    if (i >= period && finite(values[i - period])) { sum -= values[i - period]; count--; }
    if (i >= period - 1 && count === period) out[i] = sum / period;
  }
  return out;
}

export function ema(values, period) {
  const k = 2 / (period + 1);
  const out = new Array(values.length).fill(null);
  let prior = null;
  for (let i = 0; i < values.length; i++) {
    if (!finite(values[i])) { out[i] = prior; continue; }
    prior = prior == null ? values[i] : prior + (values[i] - prior) * k;
    out[i] = prior;
  }
  return out;
}

export function pctChange(values, lag, at = values.length - 1) {
  const now = values[at]; const then = values[at - lag];
  return at - lag >= 0 && finite(now) && finite(then) && then !== 0 ? now / then - 1 : null;
}

export function mean(values) {
  const list = values.filter(finite);
  return list.length ? list.reduce((a, b) => a + b, 0) / list.length : null;
}

export function stdev(values) {
  const list = values.filter(finite);
  if (list.length < 2) return null;
  const m = mean(list);
  return Math.sqrt(list.reduce((sum, v) => sum + (v - m) ** 2, 0) / (list.length - 1));
}

export function zscore(values) {
  const list = values.filter(finite);
  const sd = stdev(list);
  return sd ? (list.at(-1) - mean(list)) / sd : null;
}

export function correlation(a, b) {
  const pairs = a.map((value, i) => [value, b[i]]).filter(([x, y]) => finite(x) && finite(y));
  if (pairs.length < 3) return null;
  const mx = mean(pairs.map(([x]) => x)); const my = mean(pairs.map(([, y]) => y));
  let sxy = 0; let sxx = 0; let syy = 0;
  for (const [x, y] of pairs) { sxy += (x - mx) * (y - my); sxx += (x - mx) ** 2; syy += (y - my) ** 2; }
  return sxx && syy ? sxy / Math.sqrt(sxx * syy) : null;
}

export function returns(values) {
  return values.map((value, i) => i && finite(value) && finite(values[i - 1]) && values[i - 1] ? value / values[i - 1] - 1 : null);
}

export function linearFit(values) {
  const points = values.map((y, x) => [x, y]).filter(([, y]) => finite(y));
  if (points.length < 3) return { slope: null, r2: null };
  const mx = mean(points.map(([x]) => x)); const my = mean(points.map(([, y]) => y));
  let sxy = 0; let sxx = 0; let syy = 0;
  for (const [x, y] of points) { sxy += (x - mx) * (y - my); sxx += (x - mx) ** 2; syy += (y - my) ** 2; }
  const slope = sxx ? sxy / sxx : 0;
  return { slope, r2: syy ? (sxy * sxy) / (sxx * syy) : 1 };
}

export function percentileRanks(values) {
  const sorted = values.filter(finite).sort((a, b) => a - b);
  if (!sorted.length) return values.map(() => null);
  return values.map((value) => {
    if (!finite(value)) return null;
    if (sorted.length === 1) return 50;
    let below = 0;
    while (below < sorted.length && sorted[below] < value) below++;
    return Math.round((below / (sorted.length - 1)) * 1000) / 10;
  });
}

// Matches each dated observation with the latest one at least ~11.5 months earlier (handles monthly, weekly, daily series).
export function yoy(rows, { log = false } = {}) {
  const out = [];
  let j = 0;
  for (let i = 0; i < rows.length; i++) {
    const target = Date.parse(rows[i].date) - 350 * 86_400_000;
    while (j + 1 < i && Date.parse(rows[j + 1].date) <= target) j++;
    if (Date.parse(rows[j].date) > target || !rows[j].value) continue;
    const value = log ? Math.log(rows[i].value / rows[j].value) : rows[i].value / rows[j].value - 1;
    out.push({ date: rows[i].date, value });
  }
  return out;
}

export function alignCloses(dates, bars, { field = 'adjClose', maxGap = 5 } = {}) {
  const map = new Map(bars.map((bar) => [bar.date, bar[field]]));
  const out = []; let last = null; let gap = 0;
  for (const date of dates) {
    if (map.has(date)) { last = map.get(date); gap = 0; }
    else if (last != null && ++gap > maxGap) last = null;
    out.push(last);
  }
  return out;
}

export function weeklyIndexes(dates) {
  const indexes = [];
  const week = (date) => { const d = new Date(`${date}T00:00:00Z`); d.setUTCDate(d.getUTCDate() - ((d.getUTCDay() + 6) % 7)); return d.toISOString().slice(0, 10); };
  for (let i = 0; i < dates.length; i++) {
    if (i === dates.length - 1 || week(dates[i + 1]) !== week(dates[i])) indexes.push(i);
  }
  return indexes;
}

// Relative Rotation Graph approximation (public approximations of the JdK method):
// RS = 100 × asset / benchmark; RS-Ratio = 100 + z-score of RS against its own trend; RS-Momentum = 100 + z-score of the ratio's rate of change.
export function rrgSeries(asset, benchmark, { trend = 50, window = 50, momentumLag = 10 } = {}) {
  const rs = asset.map((value, i) => finite(value) && finite(benchmark[i]) && benchmark[i] ? (100 * value) / benchmark[i] : null);
  const base = sma(rs, trend);
  const relative = rs.map((value, i) => finite(value) && finite(base[i]) ? (value / base[i]) * 100 : null);
  const normalize = (series, i) => {
    const slice = series.slice(Math.max(0, i - window + 1), i + 1).filter(finite);
    const sd = stdev(slice);
    return finite(series[i]) && slice.length >= Math.min(window, 20) ? 100 + (sd ? (series[i] - mean(slice)) / sd : 0) : null;
  };
  const ratio = relative.map((_, i) => normalize(relative, i));
  const change = ratio.map((value, i) => i >= momentumLag && finite(value) && finite(ratio[i - momentumLag]) ? value - ratio[i - momentumLag] : null);
  const momentum = change.map((_, i) => normalize(change, i));
  return { rs, ratio, momentum };
}

export const rrgQuadrant = (ratio, momentum) => !finite(ratio) || !finite(momentum) ? null
  : ratio >= 100 ? (momentum >= 100 ? 'leading' : 'weakening') : (momentum >= 100 ? 'improving' : 'lagging');
