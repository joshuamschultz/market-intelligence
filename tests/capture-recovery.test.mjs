import assert from 'node:assert/strict';
import test from 'node:test';
import { bulkSessionStatus, createJob, importDataset, latestSessionCoverage, openDatabase, updateJob } from '../backend/database.mjs';
import { importProviderData } from '../backend/provider.mjs';
import { dailyCaptureAvailability, performJob } from '../backend/service.mjs';
import { readAnalysisReadiness } from '../backend/analysis-readiness.mjs';
import { CALCULATION_VERSION, dataVersion } from '../backend/database.mjs';
import { createDailyTick } from '../backend/server.mjs';

const date = '2024-03-11';
const quote = (symbol, extra = {}) => ({ symbol, date, open: 100, high: 101, low: 99, close: 100, volume: 100, ...extra });
function fixture(t, count = 5) {
  t.mock.timers.enable({ apis: ['Date'], now: new Date('2024-03-12T15:00:00Z') });
  const db = openDatabase(':memory:');
  t.after(() => db.close());
  const catalog = Array.from({ length: count }, (_, i) => ({ symbol: `CORE${i}`, name: `Core ${i} Company`,
    type: 'common', exchange: 'NYSE', listingDate: '2020-01-02' }));
  importDataset(db, { provider: 'eodhd', securities: catalog, prices: catalog.map(({ symbol }) => quote(symbol, { date: '2024-03-08' })) });
  return { db, catalog };
}

test('bulk capture recovers missing and zero-volume quotes from exact-date symbol history', async (t) => {
  const { db, catalog } = fixture(t);
  const requests = [];
  const result = await importProviderData({ bulk: true, date }, { db, provider: {
    getSecurities: async () => catalog,
    getCorporateActions: async () => [],
    getDailyPrices: async (query) => {
      requests.push(query);
      if (!query.symbol) return catalog.slice(0, 4).map(({ symbol }, i) => quote(symbol, { volume: i === 3 ? 0 : 100 }));
      return [quote(query.symbol.replace('.US', ''), { volume: 250 })];
    },
  } });
  assert.equal(result.captures[0].eligibleReceived, 5);
  assert.ok(bulkSessionStatus(db, date, { verifiedOnly: true }));
  assert.deepEqual(requests.slice(1), ['CORE3.US', 'CORE4.US'].map((symbol) => ({ symbol, from: date, to: date })));
  assert.ok(result.warnings.some((warning) => /Recovered 2/.test(warning)));
});

test('recovery rejects wrong dates, conflicting rows, wrong venues, and invalid OHLC', async (t) => {
  const { db, catalog } = fixture(t);
  await importProviderData({ bulk: true, date }, { db, provider: {
    getSecurities: async () => catalog,
    getCorporateActions: async () => [],
    getDailyPrices: async ({ symbol }) => {
      if (!symbol) return [quote('CORE0')];
      if (symbol === 'CORE1.US') return [quote('CORE1', { date: '2024-03-08' })];
      if (symbol === 'CORE2.US') return [quote('CORE2'), quote('CORE2', { close: 101 })];
      if (symbol === 'CORE3.US') return [quote('CORE3', { exchange: 'OTC' })];
      return [quote('CORE4', { high: 90 })];
    },
  } });
  // Rejected recovery rows are not provider-reported trades, so only CORE0 is in the traded base.
  assert.deepEqual([latestSessionCoverage(db, date).traded, latestSessionCoverage(db, date).received], [1, 1]);
  assert.equal(db.prepare('SELECT count(*) AS n FROM daily_prices WHERE date=?').get(date).n, 1);
});

test('symbol recovery is bounded when the provider cannot fill bulk gaps', async (t) => {
  const { db, catalog } = fixture(t, 140);
  let fallback = 0;
  await importProviderData({ bulk: true, date }, { db, provider: {
    getSecurities: async () => catalog,
    getCorporateActions: async () => [],
    getDailyPrices: async ({ symbol }) => symbol ? (fallback++, []) : [quote('CORE0')],
  } });
  assert.equal(fallback, 128);
  assert.equal(latestSessionCoverage(db, date).traded, 1);
});

test('ordered catch-up gets a fresh daily retry budget and distinct durable job keys', (t) => {
  const { db, catalog } = fixture(t);
  importDataset(db, { provider: 'eodhd', dataset: 'bulk-eod', scope: 'full', expected: 5,
    expectedRoster: catalog.map((row) => ({ ...row, traded: true })), securities: catalog, prices: [quote('CORE0')] });
  for (let attempt = 1; attempt <= 4; attempt++) {
    const job = createJob(db, 'provider-import', { scheduledFor: date, captureAttempt: attempt });
    updateJob(db, job.id, 'complete', 100, { sourceAvailability: 'partial' });
    db.prepare('UPDATE jobs SET updated_at=? WHERE id=?').run('2024-03-11T22:00:00Z', job.id);
  }
  const clock = new Date('2024-03-12T15:00:00Z');
  const status = dailyCaptureAvailability(db, date, clock, '16:45', { ordered: true });
  assert.equal(status.due, true);
  assert.equal(status.attempts, 0);
  assert.equal(status.totalAttempts, 4);
  assert.equal(status.captureDay, '2024-03-12');
  const queued = [];
  createDailyTick({ enqueue: (type, payload, key) => queued.push({ type, payload, key }) }, db,
    { providerEnabled: true, config: { MARKET_PRECOMPUTE: '1' }, now: () => clock })();
  assert.equal(queued[0].payload.captureAttempt, 1);
  assert.equal(queued[0].payload.captureDay, '2024-03-12');
  assert.equal(queued[0].key, 'daily-capture:2024-03-11:2024-03-12:1');
  assert.equal(dailyCaptureAvailability(db, date, new Date('2024-03-19T15:00:00Z'), '16:45', { ordered: true }).state,
    'outside_verification_window');
});

test('capture-ahead requests the adjacent missing session while retaining strict ordered updates by default', (t) => {
  const { db, catalog } = fixture(t);
  importDataset(db, { provider: 'eodhd', dataset: 'bulk-eod', scope: 'full', expected: 5,
    expectedRoster: catalog.map((row) => ({ ...row, traded: true })), securities: catalog, prices: [quote('CORE0')] });
  const queued = [];
  const clock = new Date('2024-03-12T22:00:00Z');
  createDailyTick({ enqueue: (type, payload) => queued.push({ type, payload }) }, db,
    { providerEnabled: true, config: { MARKET_PRECOMPUTE: '1', MARKET_CAPTURE_AHEAD: '1' }, now: () => clock })();
  assert.equal(queued[0].payload.date, '2024-03-12');
  assert.equal(queued[0].payload.captureOnly, true);
  assert.equal(queued[0].payload.orderedDaily, undefined);
  assert.equal(readAnalysisReadiness(db, { date, dataVersion: dataVersion(db), calculationVersion: CALCULATION_VERSION }).state, 'incomplete');
});

test('capture-only jobs store partial next-day data without publishing verified analytics', async (t) => {
  const { db, catalog } = fixture(t);
  t.mock.timers.setTime(Date.parse('2024-03-13T15:00:00Z'));
  const previous = process.env.MARKET_PRECOMPUTE;
  process.env.MARKET_PRECOMPUTE = '1';
  t.after(() => { if (previous == null) delete process.env.MARKET_PRECOMPUTE; else process.env.MARKET_PRECOMPUTE = previous; });
  importDataset(db, { provider: 'eodhd', dataset: 'bulk-eod', scope: 'full', expected: 5,
    expectedRoster: catalog.map((row) => ({ ...row, traded: true })), securities: catalog, prices: [quote('CORE0')] });
  const next = '2024-03-12';
  const result = await performJob(db, 'provider-import', { bulk: true, date: next, scheduledFor: next,
    verifiedOnly: true, captureOnly: true, captureAttempt: 1 }, {
    now: () => new Date('2024-03-12T22:00:00Z'), provider: {
      // CORE1-4 trade but their catalog identities are ambiguous, so the capture is partial.
      getSecurities: async () => [...catalog, ...catalog.slice(1).map((row) => ({ ...row, name: `${row.name} Other` }))],
      getCorporateActions: async () => [],
      getDailyPrices: async ({ symbol }) => symbol ? [] : catalog.map((row) => quote(row.symbol, { date: next })),
    },
  });
  assert.equal(result.sourceAvailability, 'partial');
  assert.deepEqual(result.published, []);
  assert.equal(bulkSessionStatus(db, next, { verifiedOnly: true }), null);
  assert.equal(db.prepare('SELECT max(date) AS date FROM daily_prices').get().date, next);
  assert.equal(readAnalysisReadiness(db, { date: next, dataVersion: dataVersion(db), calculationVersion: CALCULATION_VERSION }).state, 'incomplete');
});

test('caught-up partial prices queue current views without falsely verifying them or racing reference capture', (t) => {
  const { db, catalog } = fixture(t);
  importDataset(db, { provider: 'eodhd', dataset: 'bulk-eod', scope: 'full', expected: 5,
    expectedRoster: catalog.map((row) => ({ ...row, traded: true })), securities: catalog, prices: [quote('CORE0')] });
  const requests = [];
  const tick = createDailyTick({ enqueue() { assert.fail('Disabled source capture must stay disabled'); },
    prepareCurrent: (point) => requests.push(point) }, db,
  { providerEnabled: false, config: { MARKET_PRECOMPUTE: '1', MARKET_CAPTURE_AHEAD: '1' },
    now: () => new Date('2024-03-12T15:00:00Z') });
  tick();
  assert.deepEqual(requests, [{ date, version: dataVersion(db) }]);
  assert.equal(readAnalysisReadiness(db, { date, dataVersion: dataVersion(db), calculationVersion: CALCULATION_VERSION }).state, 'incomplete');
  createJob(db, 'nasdaq-refresh', { scheduledFor: date, captureOnly: true });
  tick();
  assert.equal(requests.length, 1, 'Reference capture must finish before views are planned');
});
