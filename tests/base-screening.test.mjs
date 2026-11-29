import assert from 'node:assert/strict';
import test from 'node:test';
import { expectedSessions } from '../backend/calendar.mjs';
import { importDataset, openDatabase } from '../backend/database.mjs';
import { createEngine } from '../backend/engine.mjs';
import {
  BASE_ANCHOR_STEP, BASE_COUNT_WINDOW, BASE_HORIZON, BASE_MAX_DEPTH, BASE_MIN_DURATION, BASE_NOISE_PCT,
  indexPriceSeries, prepareBars, sharePriceIndex, stockMetrics,
} from '../backend/metrics.mjs';
import { isPreparedQueryScreen, PREPARED_QUERY_FIELDS, PREPARED_QUERY_MODE } from '../backend/prepared-query-screen.mjs';
import { screenStocks } from '../backend/screener.mjs';
import { screenDataNeeds } from '../backend/service.mjs';

const closeTo = (actual, expected, tolerance = 1e-10) => assert.ok(Math.abs(actual - expected) < tolerance, `expected ${actual} close to ${expected}`);
const sessions = expectedSessions('2023-01-03', '2025-06-30');
const baseFields = ['base_status', 'base_high_price', 'base_high_date', 'base_low_price', 'base_low_date', 'base_depth_pct',
  'base_duration_days', 'days_since_base_low', 'pct_from_base_high', 'is_breaking_out', 'base_count_success_6m', 'base_count_failed_6m'];

function bars(closes, { lows = {}, highs = {}, volumes = {} } = {}) {
  const dates = sessions.slice(-closes.length);
  return closes.map((close, index) => {
    const volume = volumes[index] ?? 1000;
    return { date: dates[index], open: close, high: highs[index] ?? close * 1.005, low: lows[index] ?? close * 0.995, close,
      rawClose: close, traded: true, volume, dollarVolume: volume * close };
  });
}
const rising = (count, from = 90, to = 100) => Array.from({ length: count }, (_, index) => from + (to - from) * index / (count - 1));
const base = (series) => Object.fromEntries(baseFields.map((field) => [field, stockMetrics({}, series)[field]]));
const pullback = [...rising(11), 96, 93, 92, 94, 95, 96];
const pullbackLows = { 13: 90 };
const longBase = [...pullback, 95, 95, 95, 95, 95, 101];

test('base tracker constants are named for tuning', () => {
  assert.deepEqual([BASE_NOISE_PCT, BASE_MIN_DURATION, BASE_MAX_DEPTH, BASE_COUNT_WINDOW, BASE_HORIZON, BASE_ANCHOR_STEP],
    [0.025, 10, 0.4, 126, 504, 63]);
});

test('ADR, dollar-volume acceleration and rolling ranges use the latest comparable sessions', () => {
  const closes = Array(60).fill(100);
  const series = bars(closes, { volumes: Object.fromEntries(closes.map((_, index) => [index, index >= 55 ? 2000 : 1000])) });
  for (const [index, bar] of series.entries()) Object.assign(bar, { high: index % 2 ? 102 : 101, low: 100 });
  series[45] = { ...series[45], high: 120, low: 80 };
  series[15] = { ...series[15], high: 130, low: 70 };
  const row = stockMetrics({}, series);
  closeTo(row.adr_20d, (0.015 * 20 - 0.02 + 0.5) / 20);
  closeTo(row.adv_5d, 200_000);
  closeTo(row.adv_20d, 125_000);
  closeTo(row.dollar_volume_accel_5_20, 0.6);
  assert.deepEqual([row.high_10d, row.low_10d, row.high_20d, row.low_20d, row.high_50d, row.low_50d], [102, 100, 120, 80, 130, 70]);
  closeTo(row.base_depth_10d, 2 / 102);
  closeTo(row.base_depth_20d, 40 / 120);
  closeTo(row.base_depth_50d, 60 / 130);
  const gap = series.slice();
  gap[45] = { ...gap[45], traded: false };
  const missing = stockMetrics({}, gap);
  assert.deepEqual([missing.adr_20d, missing.high_20d, missing.base_depth_20d, missing.adv_5d], [null, null, null, 200_000]);
  assert.equal(missing.high_10d, 102);
});

test('a steady uptrend has no base and a wiggle within the noise band does not start one', () => {
  const trend = base(bars(rising(30, 50, 80)));
  assert.equal(trend.base_status, 'none');
  assert.equal(trend.base_high_price, 80);
  assert.equal(trend.base_high_date, sessions.at(-1));
  assert.deepEqual([trend.base_low_price, trend.base_depth_pct, trend.days_since_base_low], [null, null, null]);
  assert.deepEqual([trend.base_duration_days, trend.pct_from_base_high, trend.is_breaking_out], [0, 0, false]);
  assert.deepEqual([trend.base_count_success_6m, trend.base_count_failed_6m], [0, 0]);
  const wiggle = base(bars([...rising(11), 98, 99, 97.6], { lows: { 13: 90 } }));
  assert.equal(wiggle.base_status, 'none');
  assert.equal(wiggle.base_high_price, 100);
  assert.equal(wiggle.base_duration_days, 3);
  assert.equal(wiggle.base_low_price, null, 'an intraday low alone does not start a base');
});

test('a pullback below the noise band reports the basing peak, intraday low, depth and timing', () => {
  const series = bars(pullback, { lows: pullbackLows });
  const row = base(series);
  assert.equal(row.base_status, 'basing');
  assert.equal(row.base_high_price, 100);
  assert.equal(row.base_high_date, series[10].date);
  assert.equal(row.base_low_price, 90);
  assert.equal(row.base_low_date, series[13].date);
  closeTo(row.base_depth_pct, 0.1);
  assert.equal(row.base_duration_days, 6);
  assert.equal(row.days_since_base_low, 3);
  closeTo(row.pct_from_base_high, -0.04);
  assert.equal(row.is_breaking_out, false);
});

test('an intraday high above the peak with a close below it is not a breakout', () => {
  const series = bars([...longBase.slice(0, -1), 99], { lows: pullbackLows, highs: { [longBase.length - 1]: 105 } });
  const row = base(series);
  assert.equal(row.base_status, 'basing');
  assert.equal(row.is_breaking_out, false);
  assert.equal(row.base_high_price, 100);
});

test('a breakout reports the resolved base, then the next session starts fresh and keeps the success count', () => {
  const series = bars(longBase, { lows: pullbackLows });
  const row = base(series);
  assert.equal(row.base_status, 'breakout');
  assert.equal(row.is_breaking_out, true);
  assert.equal(row.base_high_price, 100);
  assert.equal(row.base_high_date, series[10].date);
  assert.equal(row.base_low_price, 90);
  closeTo(row.base_depth_pct, 0.1);
  assert.equal(row.base_duration_days, 12);
  assert.equal(row.days_since_base_low, 9);
  closeTo(row.pct_from_base_high, 0.01);
  assert.equal(row.base_count_success_6m, 1);
  const next = bars([...longBase, 102], { lows: pullbackLows });
  const after = base(next);
  assert.equal(after.base_status, 'none');
  assert.equal(after.is_breaking_out, false);
  assert.equal(after.base_high_price, 102);
  assert.equal(after.base_high_date, next.at(-1).date);
  assert.deepEqual([after.base_low_price, after.base_duration_days, after.base_count_success_6m], [null, 0, 1]);
});

test('a short base breaks out without counting and the success count leaves the trailing window after 126 sessions', () => {
  const short = base(bars([...rising(11), 96, 95, 101]));
  assert.equal(short.base_status, 'breakout');
  assert.equal(short.base_duration_days, 3);
  assert.equal(short.base_count_success_6m, 0);
  const flat = (count) => bars([...longBase, ...Array(count).fill(101)], { lows: pullbackLows });
  assert.equal(base(flat(BASE_COUNT_WINDOW - 1)).base_count_success_6m, 1);
  assert.equal(base(flat(BASE_COUNT_WINDOW)).base_count_success_6m, 0);
});

test('a base deeper than the maximum fails, is counted, and resets the peak to the failing close', () => {
  const closes = [...rising(11), 90, 85, 80, 75, 72, 70, 68, 66, 65, 64, 62];
  const series = bars(closes, { lows: { 21: 59 } });
  const row = base(series);
  assert.equal(row.base_status, 'failed');
  assert.equal(row.is_breaking_out, false);
  assert.equal(row.base_high_price, 100);
  assert.equal(row.base_low_price, 59);
  assert.equal(row.base_low_date, series[21].date);
  closeTo(row.base_depth_pct, 0.41);
  assert.equal(row.base_duration_days, 11);
  assert.equal(row.base_count_failed_6m, 1);
  const next = bars([...closes, 61], { lows: { 21: 59 } });
  const after = base(next);
  assert.equal(after.base_status, 'none');
  assert.equal(after.base_high_price, 62);
  assert.equal(after.base_high_date, next[21].date);
  assert.deepEqual([after.base_low_price, after.base_count_failed_6m, after.base_count_success_6m], [null, 1, 0]);
});

test('an untraded measurement session has no base reading and untraded history holds the state', () => {
  const series = bars(pullback, { lows: pullbackLows });
  const untradedToday = series.slice();
  untradedToday[untradedToday.length - 1] = { ...untradedToday.at(-1), traded: false };
  const row = base(untradedToday);
  assert.ok(baseFields.every((field) => row[field] === null), JSON.stringify(row));
  const skipped = series.slice();
  skipped[14] = null;
  skipped[15] = { ...skipped[15], traded: false };
  assert.deepEqual(base(skipped), base(series));
});

function syntheticHistory(length) {
  const dates = expectedSessions('2019-01-02', '2025-06-30').slice(-length);
  const series = dates.map((date, index) => {
    const close = 50 * Math.exp(0.0004 * index + 0.28 * Math.sin(index / 37) + 0.08 * Math.sin(index / 7));
    return { date, open: close, high: close * (1 + 0.01 * (1 + Math.sin(index))), low: close * (1 - 0.012 * (1 + Math.cos(index / 3))),
      close, rawClose: close, traded: true, volume: 1000 + index % 17, dollarVolume: (1000 + index % 17) * close };
  });
  series[length - 340] = null;
  series[length - 260] = { ...series[length - 260], traded: false };
  series[length - 900] = { ...series[length - 900], unverifiedSplit: true };
  series[length - 150] = { ...series[length - 150], unverifiedSplit: true };
  return series;
}

test('base readings do not depend on history beyond the fixed horizon or on the indexed path', () => {
  const length = 1500;
  const series = syntheticHistory(length);
  const index = indexPriceSeries(series);
  const statuses = new Set();
  let successes = 0;
  let failures = 0;
  for (let end = length - 320; end < length; end++) {
    const full = series.slice(0, end + 1);
    const start = end + 1 - 720;
    const expected = base(full);
    assert.deepEqual(base(series.slice(start, end + 1)), expected, `short series ${end}`);
    const view = sharePriceIndex(series.slice(start, end + 1), index, start);
    const viewed = stockMetrics({}, view);
    assert.deepEqual(Object.fromEntries(baseFields.map((field) => [field, viewed[field]])), expected, `indexed ${end}`);
    statuses.add(expected.base_status);
    successes += expected.base_count_success_6m ?? 0;
    failures += expected.base_count_failed_6m ?? 0;
  }
  assert.ok(statuses.size >= 3, [...statuses].join());
  assert.ok(successes > 0 && failures > 0, `${successes} successes, ${failures} failures`);
});

test('engine snapshots match a direct full-history calculation and screens filter base, ADR and breakout fields', (t) => {
  const db = openDatabase(':memory:');
  t.after(() => db.close());
  const days = expectedSessions('2022-01-03', '2025-03-31');
  const n = days.length;
  const shape = {
    BRKO: (index) => index < n - 16 ? 50 + 50 * index / (n - 17) : index < n - 1 ? 94 - (index % 3) : 101,
    BASE: (index) => index < n - 16 ? 50 + 50 * index / (n - 17) : 94 - (index % 3),
    TRND: (index) => 40 + 0.05 * index,
  };
  const security = (symbol, extra = {}) => ({ symbol, name: `${symbol} Corporation`, exchange: 'NASDAQ', type: 'Common Stock',
    listingDate: days[0], knownAt: days[0], ...extra });
  const quote = (symbol, date, close, spread = 0.01) => ({ symbol, date, knownAt: date, open: close, high: close * (1 + spread),
    low: close * (1 - spread), close, adjusted_close: close, volume: 100_000 });
  importDataset(db, { provider: 'fixture', securities: [security('SPY', { type: 'ETF' }), ...Object.keys(shape).map((symbol) => security(symbol))],
    prices: days.flatMap((date, index) => [quote('SPY', date, 300 + index * 0.1),
      ...Object.entries(shape).map(([symbol, close]) => quote(symbol, date, close(index), symbol === 'TRND' ? 0.03 : 0.01))]) });
  const engine = createEngine(db);
  const snapshot = engine.snapshot(engine.context({ basis: 'known' }), { persist: false });
  const rows = new Map(snapshot.stocks.map((row) => [row.symbol, row]));
  assert.equal(rows.get('BRKO').base_status, 'breakout');
  assert.equal(rows.get('BRKO').base_duration_days, 16);
  assert.equal(rows.get('BASE').base_status, 'basing');
  assert.equal(rows.get('TRND').base_status, 'none');
  for (const symbol of Object.keys(shape)) {
    const prices = days.map((date, index) => quote(symbol, date, shape[symbol](index), symbol === 'TRND' ? 0.03 : 0.01));
    const direct = stockMetrics({}, prepareBars(prices, [], days.at(-1)));
    for (const field of [...baseFields, 'adr_20d', 'high_50d', 'low_50d', 'base_depth_50d']) {
      assert.equal(rows.get(symbol)[field], direct[field], `${symbol} ${field}`);
    }
  }
  const pick = (filter, sort = [{ field: 'symbol', direction: 'asc' }]) => screenStocks(snapshot, { filter, sort }).rows.map(({ symbol }) => symbol);
  assert.deepEqual(pick({ field: 'base_status', op: 'eq', value: 'breakout' }), ['BRKO']);
  assert.deepEqual(pick({ field: 'base_status', op: 'in', value: ['breakout', 'basing'] }), ['BASE', 'BRKO']);
  assert.deepEqual(pick({ field: 'is_breaking_out', op: 'true' }), ['BRKO']);
  assert.deepEqual(pick({ operator: 'and', filters: [{ field: 'is_breaking_out', op: 'true' },
    { field: 'base_duration_days', op: 'gte', value: 10 }, { field: 'base_depth_pct', op: 'lte', value: 0.15 }] }), ['BRKO']);
  assert.deepEqual(pick({ field: 'adr_20d', op: 'gt', value: 0.04 }), ['TRND']);
  assert.deepEqual(pick(null, [{ field: 'adr_20d', direction: 'desc' }])[0], 'TRND');
});

test('new fields are screenable prepared-query fields without requesting extra volume windows', () => {
  const added = ['gap', 'gap_up', 'gap_down', 'adr_20d', 'adv_5d', 'dollar_volume_accel_5_20',
    ...[10, 20, 50].flatMap((n) => [`high_${n}d`, `low_${n}d`, `base_depth_${n}d`]), ...baseFields];
  for (const field of added) assert.ok(PREPARED_QUERY_FIELDS.includes(field), field);
  const query = (field, op = 'present', extra = {}) => ({ preparationMode: PREPARED_QUERY_MODE, dateMode: 'latest', context: {},
    filter: { operator: 'and', filters: [{ field, op, ...extra }] }, sort: [{ field, direction: 'desc' }], columns: ['symbol', field],
    search: '', includeUntraded: false });
  for (const field of added) assert.equal(isPreparedQueryScreen(query(field)), true, field);
  assert.equal(isPreparedQueryScreen(query('base_status', 'eq', { value: 'breakout' })), true);
  assert.deepEqual(screenDataNeeds(query('adv_5d')), {});
  assert.deepEqual(screenDataNeeds({ filter: { field: 'rvol_5d', op: 'gt', value: 1 } }), { volumeWindows: [5] });
});
