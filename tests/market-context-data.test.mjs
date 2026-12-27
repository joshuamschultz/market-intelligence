import assert from 'node:assert/strict';
import test from 'node:test';
import { openContextStore } from '../backend/market-context-store.mjs';
import { fetchFredSeries, parseFredCsv } from '../backend/fred.mjs';
import { refreshEtfHistory } from '../backend/etf-history.mjs';

test('parseFredCsv reads dated values and skips missing markers', () => {
  const rows = parseFredCsv('observation_date,T10Y3M\n2026-01-02,0.51\n2026-01-05,.\n2026-01-06,-0.12\n');
  assert.deepEqual(rows, [{ date: '2026-01-02', value: 0.51 }, { date: '2026-01-06', value: -0.12 }]);
});

test('parseFredCsv rejects a response that is not a FRED series', () => {
  assert.throws(() => parseFredCsv('<html>error</html>'), /not a FRED series/);
});

test('fetchFredSeries uses the keyless graph endpoint without a key and the API with one', async () => {
  const urls = [];
  const fetcher = async (url) => {
    urls.push(String(url));
    if (String(url).includes('api.stlouisfed.org')) {
      return { ok: true, status: 200, json: async () => ({ observations: [{ date: '2026-01-02', value: '4.1' }, { date: '2026-01-03', value: '.' }] }) };
    }
    return { ok: true, status: 200, text: async () => 'observation_date,UNRATE\n2026-01-01,4.1\n' };
  };
  assert.deepEqual(await fetchFredSeries('UNRATE', { from: '2020-01-01', fetcher }), [{ date: '2026-01-01', value: 4.1 }]);
  assert.match(urls[0], /fredgraph\.csv\?id=UNRATE&cosd=2020-01-01/);
  assert.deepEqual(await fetchFredSeries('UNRATE', { apiKey: 'k', fetcher }), [{ date: '2026-01-02', value: 4.1 }]);
  assert.match(urls[1], /series\/observations\?series_id=UNRATE/);
});

test('context store keeps observations, status, and analysis payloads separately per source', () => {
  const store = openContextStore(':memory:');
  store.writeSeries('fred', 'UNRATE', [{ date: '2026-01-01', value: 4.1 }, { date: '2026-02-01', value: 4.2 }]);
  store.writeSeries('fred', 'UNRATE', [{ date: '2026-02-01', value: 4.3 }]);
  assert.deepEqual(store.readSeries('fred', 'UNRATE'), [{ date: '2026-01-01', value: 4.1 }, { date: '2026-02-01', value: 4.3 }]);
  store.markSeries('fred', 'UNRATE', { fetchedAt: '2026-02-02T00:00:00Z' });
  assert.equal(store.seriesStatus('fred', 'UNRATE').lastDate, '2026-02-01');
  store.writeAnalysis('macro', { asOf: '2026-02-01', payload: { regime: 'x' } });
  assert.deepEqual(store.readAnalysis('macro').payload, { regime: 'x' });
  store.close();
});

test('ETF history backfills once, then fetches a small overlap and refetches when distributions change adjusted prices', async () => {
  const store = openContextStore(':memory:');
  const calls = [];
  let adjusted = 0.9;
  const bars = (from) => ['2026-01-02', '2026-01-05', '2026-01-06'].filter((date) => !from || date >= from)
    .map((date, index) => ({ date, open: 10, high: 11, low: 9, close: 10 + index, adjusted_close: (10 + index) * adjusted, volume: 100 }));
  const provider = { getDailyPrices: async ({ symbol, from }) => { calls.push({ symbol, from }); return bars(from); } };
  await refreshEtfHistory(store, provider, ['TLT'], { start: '2002-01-01', today: '2026-01-06' });
  assert.deepEqual(calls.at(-1), { symbol: 'TLT.US', from: '2002-01-01' });
  assert.equal(store.readBars('TLT').length, 3);

  await refreshEtfHistory(store, provider, ['TLT'], { start: '2002-01-01', today: '2026-01-07' });
  assert.equal(calls.at(-1).from, '2025-12-23', 'incremental fetch overlaps two weeks');
  assert.equal(calls.length, 2);

  adjusted = 0.8;
  await refreshEtfHistory(store, provider, ['TLT'], { start: '2002-01-01', today: '2026-01-08' });
  assert.equal(calls.at(-1).from, '2002-01-01', 'adjustment change forces a full refetch');
  assert.equal(store.readBars('TLT')[0].adjClose, 8);
  store.close();
});

test('ETF history records a provider failure without stopping other symbols', async () => {
  const store = openContextStore(':memory:');
  const provider = { getDailyPrices: async ({ symbol }) => {
    if (symbol === 'BAD.US') throw new Error('HTTP 404');
    return [{ date: '2026-01-02', open: 1, high: 1, low: 1, close: 1, adjusted_close: 1, volume: 1 }];
  } };
  const result = await refreshEtfHistory(store, provider, ['BAD', 'SPY'], { today: '2026-01-02' });
  assert.deepEqual(result.failed.map(({ symbol }) => symbol), ['BAD']);
  assert.equal(store.readBars('SPY').length, 1);
  assert.match(store.seriesStatus('eodhd', 'BAD').error, /404/);
  store.close();
});
