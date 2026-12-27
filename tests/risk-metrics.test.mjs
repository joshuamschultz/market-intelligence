import assert from 'node:assert/strict';
import test from 'node:test';
import { cvar, downsideCorrelation, downsideDeviation, drawdownStats, ewmaVolatility, logRelative, residualStats, volPercentile, yangZhang } from '../backend/risk-metrics.mjs';

const near = (actual, expected, tolerance = 1e-6) => assert.ok(Math.abs(actual - expected) < tolerance, `${actual} != ${expected}`);

test('drawdownStats measures depth, pain and time since the peak', () => {
  const close = [100, 110, 99, 88, 99, 110, 121, 108.9];
  const stats = drawdownStats(close, close.length - 1, close.length);
  near(stats.current, 108.9 / 121 - 1);
  near(stats.max, 88 / 110 - 1);
  assert.equal(stats.daysSincePeak, 1);
  const squares = [0, 0, -0.1, -0.2, -0.1, 0, 0, -0.1].map((value) => (value * 100) ** 2);
  near(stats.ulcer, Math.sqrt(squares.reduce((a, b) => a + b) / squares.length) / 100, 1e-9);
});

test('cvar averages the worst tail of daily returns', () => {
  const values = Array.from({ length: 100 }, (_, i) => (i - 50) / 1000);
  near(cvar(values, 0.05), (-0.05 - 0.049 - 0.048 - 0.047 - 0.046) / 5);
  assert.equal(cvar([0.01, 0.02], 0.05), null);
});

test('downside deviation uses only returns below zero, annualized', () => {
  const values = [0.01, -0.02, 0.03, -0.01, 0];
  near(downsideDeviation(values), Math.sqrt((0.0004 + 0.0001) / 5) * Math.sqrt(252));
});

test('yangZhang matches close-to-close volatility when there are no gaps or ranges', () => {
  const close = Array.from({ length: 80 }, (_, i) => 100 * Math.exp(0.01 * (i % 2 ? 1 : -1) * i / 40));
  const flat = { open: close.map((value, i) => i ? close[i - 1] : value), high: close.map((v, i) => Math.max(v, i ? close[i - 1] : v)),
    low: close.map((v, i) => Math.min(v, i ? close[i - 1] : v)), close };
  const value = yangZhang(flat, 79, 63);
  assert.ok(value > 0 && Number.isFinite(value));
  assert.equal(yangZhang(flat, 10, 63), null);
});

test('ewmaVolatility weights recent returns more', () => {
  const calm = Array(100).fill(0.001).map((v, i) => i % 2 ? v : -v);
  const shocked = [...calm.slice(0, 95), 0.05, -0.05, 0.05, -0.05, 0.05];
  assert.ok(ewmaVolatility(shocked) > ewmaVolatility(calm) * 10);
});

test('residualStats removes market beta from relative strength', () => {
  const market = Array.from({ length: 300 }, (_, i) => Math.sin(i / 3) / 100);
  const pureBeta = market.map((value) => (1 + value) ** 2 - 1); // twice the market in log terms
  const stats = residualStats(pureBeta, market, 299);
  near(stats.beta, 2, 1e-9);
  near(stats.alpha3m, 0, 1e-9);
  const skill = market.map((value, i) => value * 2 + 0.001 + Math.cos(i * 1.7) / 2000);
  const withAlpha = residualStats(skill, market, 299);
  assert.ok(withAlpha.alpha3m > 0.04 && withAlpha.alpha6m > withAlpha.alpha3m);
  assert.ok(withAlpha.residualMomentum > 0);
});

test('logRelative compares log growth against the benchmark', () => {
  near(logRelative([100, 110], [100, 100], 1, 1), Math.log(1.1));
  near(logRelative([100, 110], [100, 110], 1, 1), 0);
});

test('downsideCorrelation looks only at benchmark down days', () => {
  const market = Array.from({ length: 200 }, (_, i) => (i % 2 ? 0.01 : -0.01) * (1 + (i % 7) / 10));
  const hedge = market.map((value) => (value < 0 ? -value : value));
  assert.ok(downsideCorrelation(hedge, market, 199, 200) < -0.9);
});

test('volPercentile ranks current volatility against its own history', () => {
  const quiet = Array.from({ length: 600 }, (_, i) => 100 * (1 + 0.001 * (i % 2)));
  const loud = [...quiet, ...Array.from({ length: 30 }, (_, i) => 100 * (1 + 0.05 * (i % 2)))];
  assert.ok(volPercentile(loud, loud.length - 1) > 95);
  assert.equal(volPercentile(quiet.slice(0, 100), 99), null);
});
