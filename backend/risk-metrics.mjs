// Risk and relative-strength statistics for the intermarket table. Inputs are aligned arrays; `at` is the last index used.
import { correlation, mean, stdev } from './series-math.mjs';

const finite = (value) => typeof value === 'number' && Number.isFinite(value);
const ANNUAL = Math.sqrt(252);
const log1p = (value) => (finite(value) && value > -1 ? Math.log1p(value) : null);

// Depth of the current drawdown, the worst one in the window, Ulcer index (root-mean-square drawdown) and sessions since the peak.
export function drawdownStats(close, at, n = 252) {
  let peak = -Infinity; let peakIndex = -1; let max = 0; let squares = 0; let count = 0; let current = null;
  for (let i = Math.max(0, at - n + 1); i <= at; i++) {
    if (!finite(close[i])) continue;
    if (close[i] >= peak) { peak = close[i]; peakIndex = i; }
    current = close[i] / peak - 1;
    max = Math.min(max, current);
    squares += (current * 100) ** 2; count++;
  }
  if (count < n * 0.5) return { current: null, max: null, ulcer: null, daysSincePeak: null };
  return { current, max, ulcer: Math.sqrt(squares / count) / 100, daysSincePeak: at - peakIndex };
}

// Expected shortfall: the average of the worst q share of daily returns.
export function cvar(values, q = 0.05) {
  const sorted = values.filter(finite).sort((a, b) => a - b);
  if (sorted.length < 60) return null;
  return mean(sorted.slice(0, Math.max(1, Math.ceil(sorted.length * q))));
}

// Annualized semi-deviation below zero.
export function downsideDeviation(values) {
  const valid = values.filter(finite);
  if (valid.length < 5) return null;
  return Math.sqrt(valid.reduce((sum, value) => sum + Math.min(value, 0) ** 2, 0) / valid.length) * ANNUAL;
}

// Yang-Zhang (2000) range-based volatility: overnight, open-to-close and Rogers-Satchell parts. Handles gaps and drift.
export function yangZhang({ open, high, low, close }, at, n = 63) {
  const overnight = []; const intraday = []; const rs = [];
  for (let i = at - n + 1; i <= at; i++) {
    if (i < 1 || ![open[i], high[i], low[i], close[i], close[i - 1]].every((value) => finite(value) && value > 0)) continue;
    overnight.push(Math.log(open[i] / close[i - 1]));
    intraday.push(Math.log(close[i] / open[i]));
    rs.push(Math.log(high[i] / close[i]) * Math.log(high[i] / open[i]) + Math.log(low[i] / close[i]) * Math.log(low[i] / open[i]));
  }
  const m = rs.length;
  if (m < n * 0.8 || m < 10) return null;
  const k = 0.34 / (1.34 + (m + 1) / (m - 1));
  const variance = stdev(overnight) ** 2 + k * stdev(intraday) ** 2 + (1 - k) * mean(rs);
  return variance > 0 ? Math.sqrt(variance) * ANNUAL : null;
}

// RiskMetrics exponentially weighted volatility (lambda 0.94), annualized.
export function ewmaVolatility(values, lambda = 0.94) {
  const valid = values.filter(finite);
  if (valid.length < 30) return null;
  let variance = mean(valid.slice(0, 20).map((value) => value * value));
  for (const value of valid.slice(20)) variance = lambda * variance + (1 - lambda) * value * value;
  return Math.sqrt(variance) * ANNUAL;
}

// Beta from a year of daily log returns, then beta-adjusted relative return (alpha) over 3 and 6 months and the annualized
// information ratio of those beta-adjusted returns over 6 months (residual momentum, after Blitz, Huij and Martens 2011).
export function residualStats(asset, market, at, n = 252) {
  const pairs = [];
  for (let i = Math.max(1, at - n + 1); i <= at; i++) {
    const a = log1p(asset[i]); const b = log1p(market[i]);
    pairs.push(a != null && b != null ? [a, b] : null);
  }
  const valid = pairs.filter(Boolean);
  if (valid.length < n * 0.6) return { beta: null, alpha3m: null, alpha6m: null, residualMomentum: null };
  const mx = mean(valid.map(([, b]) => b));
  const my = mean(valid.map(([a]) => a));
  const varB = valid.reduce((sum, [, b]) => sum + (b - mx) ** 2, 0);
  const beta = varB ? valid.reduce((sum, [a, b]) => sum + (a - my) * (b - mx), 0) / varB : null;
  if (beta == null) return { beta: null, alpha3m: null, alpha6m: null, residualMomentum: null };
  const adjusted = (k) => pairs.slice(-k).filter(Boolean).map(([a, b]) => a - beta * b);
  const sum = (values) => values.reduce((total, value) => total + value, 0);
  const six = adjusted(126);
  const spread = stdev(six);
  return { beta, alpha3m: Math.expm1(sum(adjusted(63))), alpha6m: Math.expm1(sum(six)),
    residualMomentum: spread > 1e-9 ? (mean(six) / spread) * ANNUAL : null };
}

// Log growth of the asset minus log growth of the benchmark over `lag` sessions.
export function logRelative(asset, benchmark, lag, at) {
  const values = [asset[at], asset[at - lag], benchmark[at], benchmark[at - lag]];
  return values.every((value) => finite(value) && value > 0) ? Math.log(asset[at] / asset[at - lag]) - Math.log(benchmark[at] / benchmark[at - lag]) : null;
}

// Correlation on the benchmark's down days only: what the asset did when protection mattered.
export function downsideCorrelation(asset, market, at, n = 252) {
  const a = []; const b = [];
  for (let i = Math.max(0, at - n + 1); i <= at; i++) {
    if (finite(asset[i]) && finite(market[i]) && market[i] < 0) { a.push(asset[i]); b.push(market[i]); }
  }
  return a.length >= 20 ? correlation(a, b) : null;
}

// Percentile (0-100) of today's 21-session volatility against the rolling 21-session volatility of up to three years.
export function volPercentile(close, at, span = 21, history = 756) {
  const logs = close.map((value, i) => (i && finite(value) && finite(close[i - 1]) && close[i - 1] > 0 ? Math.log(value / close[i - 1]) : null));
  const vols = [];
  for (let end = Math.max(span, at - history + 1); end <= at; end++) {
    const slice = logs.slice(end - span + 1, end + 1).filter(finite);
    vols.push(slice.length >= span * 0.8 ? stdev(slice) : null);
  }
  const valid = vols.filter(finite);
  const current = vols.at(-1);
  if (valid.length < 252 || !finite(current)) return null;
  return (valid.filter((value) => value < current).length / (valid.length - 1)) * 100;
}
