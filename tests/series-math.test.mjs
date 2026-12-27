import assert from 'node:assert/strict';
import test from 'node:test';
import { alignCloses, correlation, ema, linearFit, pctChange, percentileRanks, rrgSeries, sma, stdev, weeklyIndexes, yoy, zscore } from '../backend/series-math.mjs';

const close = (a, b, digits = 9) => assert.ok(Math.abs(a - b) < 10 ** -digits, `${a} != ${b}`);

test('moving averages and change use only available history', () => {
  assert.deepEqual(sma([1, 2, 3, 4], 2), [null, 1.5, 2.5, 3.5]);
  const e = ema([1, 2, 3], 2);
  assert.equal(e[0], 1);
  close(e[2], 1 + (2 - 1) * (2 / 3) + ((3 - (1 + 2 / 3)) * (2 / 3)));
  close(pctChange([100, 110, 121], 1), 0.1);
  assert.equal(pctChange([100, 110], 5), null);
});

test('statistics behave on flat and short input', () => {
  assert.equal(stdev([1, 1, 1]), 0);
  close(correlation([1, 2, 3, 4], [2, 4, 6, 8]), 1);
  close(correlation([1, 2, 3, 4], [4, 3, 2, 1]), -1);
  assert.equal(correlation([1], [1]), null);
  const fit = linearFit([1, 2, 3, 4]);
  close(fit.slope, 1); close(fit.r2, 1);
  close(zscore([1, 2, 3, 4, 5]), (5 - 3) / Math.sqrt(2.5));
});

test('percentile ranks run from 0 to 100 and ignore missing values', () => {
  assert.deepEqual(percentileRanks([10, null, 30, 20]), [0, null, 100, 50]);
});

test('year-over-year matches each observation to the value about a year earlier', () => {
  const rows = Array.from({ length: 14 }, (_, index) => ({ date: `${2024 + Math.floor(index / 12)}-${String(index % 12 + 1).padStart(2, '0')}-01`, value: 100 + index }));
  const result = yoy(rows);
  assert.equal(result.length, 2);
  assert.deepEqual(result[0], { date: '2025-01-01', value: 112 / 100 - 1 });
});

test('closes align to benchmark dates and carry gaps forward only briefly', () => {
  const dates = ['2026-01-02', '2026-01-05', '2026-01-06', '2026-01-07'];
  const bars = [{ date: '2026-01-02', adjClose: 1 }, { date: '2026-01-06', adjClose: 3 }];
  assert.deepEqual(alignCloses(dates, bars), [1, 1, 3, 3]);
  assert.deepEqual(alignCloses(dates, [{ date: '2026-01-06', adjClose: 3 }]), [null, null, 3, 3]);
});

test('weekly indexes pick the last session of each week', () => {
  assert.deepEqual(weeklyIndexes(['2026-01-05', '2026-01-07', '2026-01-09', '2026-01-12', '2026-01-13']), [2, 4]);
});

test('RRG ratio and momentum center on 100 and lead when the asset outperforms with rising strength', () => {
  const benchmark = Array.from({ length: 120 }, () => 100);
  const asset = Array.from({ length: 120 }, (_, index) => 100 * 1.004 ** index);
  const { ratio, momentum } = rrgSeries(asset, benchmark);
  assert.ok(ratio.at(-1) > 100);
  assert.ok(momentum.at(-1) >= 100);
  const flat = rrgSeries(benchmark, benchmark);
  close(flat.ratio.at(-1), 100, 6);
});
