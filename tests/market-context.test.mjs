import assert from 'node:assert/strict';
import test from 'node:test';
import { openDatabase } from '../backend/database.mjs';
import { createMarketContext, latestSlot } from '../backend/market-context.mjs';
import { computeMacro, MACRO_SERIES, monthly, parseEbpCsv } from '../backend/macro.mjs';
import { computeIntermarket, ETF_UNIVERSE, RATIOS } from '../backend/intermarket.mjs';
import { expectedSessions } from '../backend/calendar.mjs';
import { createService } from '../backend/service.mjs';

const months = (from, count) => Array.from({ length: count }, (_, i) => {
  const date = new Date(Date.UTC(Number(from.slice(0, 4)), Number(from.slice(5, 7)) - 1 + i, 1));
  return date.toISOString().slice(0, 10);
});

function syntheticMacro({ curve = 1, inflationRising = false, growthRising = true } = {}) {
  const dates = months('2005-01-01', 260);
  const inputs = Object.fromEntries(MACRO_SERIES.map(({ id }) => [id, dates.map((date) => ({ date, value: 1 }))]));
  const trend = (rate) => dates.map((date, i) => ({ date, value: 100 * Math.exp(rate(i) * i / 12) }));
  for (const id of ['INDPRO', 'PAYEMS', 'W875RX1', 'CMRMTSPL']) inputs[id] = trend((i) => growthRising ? 0.01 + i * 0.0002 : 0.06 - i * 0.0002);
  for (const id of ['CPIAUCSL', 'CPILFESL', 'PCEPILFE', 'PPIACO']) inputs[id] = trend((i) => inflationRising ? 0.01 + i * 0.0002 : 0.06 - i * 0.0002);
  inputs.T10Y3M = dates.map((date) => ({ date, value: curve }));
  inputs.UNRATE = dates.map((date, i) => ({ date, value: 6 - i * 0.005 }));
  inputs.USREC = dates.map((date) => ({ date, value: 0 }));
  inputs.SAHMREALTIME = dates.map((date) => ({ date, value: 0 }));
  return inputs;
}

test('macro probit follows the New York Fed yield-curve model', () => {
  const flat = computeMacro(syntheticMacro({ curve: 0 }), { today: '2026-08-01' });
  assert.ok(Math.abs(flat.recession.probit - 0.2728) < 0.005, `probit ${flat.recession.probit}`);
  const steep = computeMacro(syntheticMacro({ curve: 2 }), { today: '2026-08-01' });
  assert.ok(steep.recession.probability < flat.recession.probability);
  assert.equal(steep.recession.band, 'low');
});

test('growth and inflation impulses place the economy in the expected quadrant', () => {
  assert.equal(computeMacro(syntheticMacro({ growthRising: true, inflationRising: false }), { today: '2026-08-01' }).quadrant.key, 'goldilocks');
  assert.equal(computeMacro(syntheticMacro({ growthRising: true, inflationRising: true }), { today: '2026-08-01' }).quadrant.key, 'overheat');
  assert.equal(computeMacro(syntheticMacro({ growthRising: false, inflationRising: true }), { today: '2026-08-01' }).quadrant.key, 'stagflation');
  assert.equal(computeMacro(syntheticMacro({ growthRising: false, inflationRising: false }), { today: '2026-08-01' }).quadrant.key, 'slowdown');
});

test('macro output reports every light with a ten-year strip and missing inputs explicitly', () => {
  const inputs = syntheticMacro();
  delete inputs.NFCI;
  const result = computeMacro(inputs, { today: '2026-08-01' });
  assert.ok(result.missing.includes('NFCI'));
  const nfci = result.lights.find(({ id }) => id === 'NFCI');
  assert.equal(nfci.missing, true);
  const curve = result.lights.find(({ id }) => id === 'T10Y3M');
  assert.equal(curve.status, 1);
  assert.equal(curve.strip.length, 120);
  assert.match(curve.strip, /^[gar-]+$/);
  assert.ok(result.outlook.score >= -100 && result.outlook.score <= 100);
});

test('monthly collapses daily rows and the EBP file parses probabilities', () => {
  assert.deepEqual(monthly([{ date: '2026-01-02', value: 1 }, { date: '2026-01-30', value: 3 }, { date: '2026-02-02', value: 5 }]),
    [{ date: '2026-01-01', value: 2 }, { date: '2026-02-01', value: 5 }]);
  assert.deepEqual(parseEbpCsv('date,gz_spread,ebp,est_prob\n2026-10-01,1.9,-0.1,0.17\n'), [{ date: '2026-10-01', ebp: -0.1, probability: 0.17 }]);
});

function syntheticBars(symbols, sessions = 700) {
  const dates = expectedSessions('2023-01-03', '2026-12-31').slice(0, sessions);
  return Object.fromEntries(symbols.map((symbol, k) => {
    const drift = (k % 7 - 3) * 0.0004;
    let price = 50 + k;
    return [symbol, dates.map((date, i) => {
      price *= 1 + drift + Math.sin(i / 9 + k) * 0.004;
      return { date, open: price, high: price * 1.01, low: price * 0.99, close: price, adjClose: price, volume: 1000 + k };
    })];
  }));
}

test('intermarket ranks the universe, rolls up groups, and reads ratios and regime gauges', () => {
  const symbols = [...new Set(ETF_UNIVERSE.map(({ symbol }) => symbol))];
  const result = computeIntermarket(syntheticBars(symbols), { macro: { quadrant: { key: 'overheat', label: 'Overheat' } } });
  const ranked = result.rows.filter((row) => row.rank);
  assert.ok(ranked.length > 150);
  assert.ok(ranked.every((row) => row.score >= 0 && row.score <= 100));
  assert.ok(result.rows.filter((row) => row.duplicateOf).every((row) => !row.rank), 'duplicates are shown but not ranked');
  assert.equal(new Set(ranked.map((row) => row.rank)).size, ranked.length);
  assert.ok(result.groupSummary.length >= 9);
  assert.equal(result.ratios.length, RATIOS.length);
  assert.ok(result.ratios.every((ratio) => ratio.available));
  assert.ok(['full risk', 'half risk', 'defensive'].includes(result.regime.canary.posture));
  assert.equal(result.regime.cyclePhase.scores.length, 4);
  assert.equal(result.regime.macroLink.quadrant, 'overheat');
  const row = ranked[0];
  assert.ok(['leading', 'weakening', 'lagging', 'improving'].includes(row.rrg.quadrant));
  assert.equal(row.rrg.tail.length, 10);
  assert.equal(row.scoreHistory.length, 27);
  assert.equal(result.correlation.d63.length, result.correlation.symbols.length);
});

test('intermarket explains when SPY history is too short', () => {
  assert.match(computeIntermarket({ SPY: [] }).error, /SPY history/);
});

test('refresh slots move to the next scheduled Eastern time', () => {
  assert.equal(latestSlot('intermarket', new Date('2026-12-24T22:59:00Z')), '2026-12-23T18:00');
  assert.equal(latestSlot('intermarket', new Date('2026-12-24T23:01:00Z')), '2026-12-24T18:00');
  assert.equal(latestSlot('macro', new Date('2026-12-24T13:00:00Z')), '2026-12-24T07:30');
});

test('market context keeps macro in memory, stores ETF bars, and serves both through the service API', async () => {
  const symbols = [...new Set(ETF_UNIVERSE.map(({ symbol }) => symbol))];
  const bars = syntheticBars(symbols);
  const provider = { getDailyPrices: async ({ symbol }) => bars[symbol.replace('.US', '')].map(({ adjClose, ...bar }) => ({ ...bar, adjusted_close: adjClose })) };
  const inputs = syntheticMacro();
  const csv = (id) => `observation_date,${id}\n${inputs[id].map(({ date, value }) => `${date},${value}`).join('\n')}\n`;
  const fetcher = async (url) => {
    const text = String(url).includes('ebp_csv') ? 'date,gz_spread,ebp,est_prob\n2026-10-01,1.9,-0.1,0.17\n' : csv(new URL(url).searchParams.get('id'));
    return { ok: true, status: 200, text: async () => text };
  };
  const context = createMarketContext({ provider, fetcher, fredKey: '', log: { error() {} } });
  const db = openDatabase(':memory:');
  const { dispatch } = createService({ db, workers: false, marketContext: context });

  const before = await dispatch({ url: '/api/v1/macro' });
  assert.equal(before.status, 200);
  assert.equal(before.body.analysis, null);

  const started = await dispatch({ method: 'POST', url: '/api/v1/intermarket/refresh' });
  assert.equal(started.status, 202);
  await context.refresh('intermarket');
  await context.refresh('macro');
  const intermarket = await dispatch({ url: '/api/v1/intermarket' });
  assert.ok(intermarket.body.analysis.rows.length > 150);
  assert.equal(intermarket.body.refresh.state, 'complete');
  const macro = await dispatch({ url: '/api/v1/macro' });
  assert.ok(macro.body.analysis.quadrant);
  assert.equal(context.store.readSeries('fred', 'UNRATE').length, 0, 'FRED observations are never written to disk');
  assert.equal(context.store.readAnalysis('macro'), null);
  assert.equal((await dispatch({ url: '/api/v1/macro/unknown' })).status, 404);
  context.close();
  db.close();
});

test('the service reports market context as unavailable when it is not configured', async () => {
  const db = openDatabase(':memory:');
  const { dispatch } = createService({ db, workers: false });
  const result = await dispatch({ url: '/api/v1/macro' });
  assert.equal(result.status, 503);
  db.close();
});
