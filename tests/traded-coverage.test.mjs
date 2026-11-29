import assert from 'node:assert/strict';
import test from 'node:test';
import { bulkSessionStatus, importDataset, latestSessionCoverage, openDatabase, warehouseStatus } from '../backend/database.mjs';
import { createEngine } from '../backend/engine.mjs';
import { importProviderData } from '../backend/provider.mjs';
import { calculateMarketHealth } from '../backend/research.mjs';
import { sourceCaptureWarnings } from '../backend/ai-research.mjs';
import { JSDOM } from 'jsdom';

globalThis.document ??= new JSDOM('<main></main>').window.document;
const { partialCoverage } = await import('../frontend/overview.js');

const date = '2024-03-11';
const priorDates = ['2024-03-05', '2024-03-06', '2024-03-07'];
const symbols = (count) => Array.from({ length: count }, (_, i) => `CORE${i}`);
const quote = (symbol, day = date, extra = {}) => ({ symbol, date: day, open: 100, high: 101, low: 99, close: 100, volume: 100, ...extra });
const listing = (symbol) => ({ symbol, name: `${symbol} Company`, type: 'common', exchange: 'NYSE', listingDate: '2020-01-02' });

function fixture(t, count = 50) {
  t.mock.timers.enable({ apis: ['Date'], now: new Date('2024-03-12T15:00:00Z') });
  const db = openDatabase(':memory:');
  t.after(() => db.close());
  const catalog = symbols(count).map(listing);
  importDataset(db, { provider: 'eodhd', securities: catalog, prices: catalog.map(({ symbol }) => quote(symbol, '2024-03-04')) });
  return { db, catalog };
}

const capture = (db, catalog, rows) => importProviderData({ bulk: true, date, actions: false }, { db, provider: {
  getSecurities: async () => catalog, getCorporateActions: async () => [],
  getDailyPrices: async (query) => query.symbol ? [] : rows,
} });

function seedPriorSessions(db, catalog, days, traded = catalog.length) {
  for (const day of days) {
    importDataset(db, { provider: 'eodhd', dataset: 'bulk-eod', scope: 'full', expected: catalog.length, sessions: [day],
      expectedRoster: catalog.map(({ symbol }, i) => ({ symbol, traded: i < traded })),
      prices: catalog.slice(0, traded).map(({ symbol }) => quote(symbol, day)) });
  }
}

test('catalog names with zero volume or no bar are outside the coverage base', async (t) => {
  const { db, catalog } = fixture(t);
  const rows = catalog.slice(0, 49).map(({ symbol }, i) => quote(symbol, date, { volume: i === 48 ? 0 : 100 }));
  const result = await capture(db, catalog, rows);
  assert.equal(result.captures[0].traded, 48);
  const coverage = latestSessionCoverage(db, date);
  assert.deepEqual([coverage.expected, coverage.traded, coverage.received, coverage.notTraded, coverage.ratio, coverage.basis],
    [50, 48, 48, 2, 1, 'traded']);
  assert.equal(coverage.verified, true);
  assert.ok(bulkSessionStatus(db, date, { verifiedOnly: true }));
  assert.equal(warehouseStatus(db).state, 'available');
  assert.equal(warehouseStatus(db).latestSession.notTraded, 2);
});

test('traded names dropped for identity reasons stay in the base as gaps', async (t) => {
  const { db, catalog } = fixture(t);
  const ambiguous = [...catalog, { ...listing('CORE0'), name: 'Other Issuer' }, { ...listing('CORE1'), name: 'Another Issuer' }];
  await capture(db, ambiguous, catalog.map(({ symbol }) => quote(symbol)));
  const coverage = latestSessionCoverage(db, date);
  assert.deepEqual([coverage.traded, coverage.received, coverage.ratio, coverage.verified], [50, 48, 0.96, false]);
  assert.equal(bulkSessionStatus(db, date, { verifiedOnly: true }), null);
});

test('exactly 98% of traded names captured verifies the session', async (t) => {
  const { db, catalog } = fixture(t);
  await capture(db, [...catalog, { ...listing('CORE0'), name: 'Other Issuer' }], catalog.map(({ symbol }) => quote(symbol)));
  const coverage = latestSessionCoverage(db, date);
  assert.deepEqual([coverage.traded, coverage.received, coverage.ratio, coverage.verified], [50, 49, 0.98, true]);
  assert.ok(bulkSessionStatus(db, date, { verifiedOnly: true }));
});

test('an implausibly low traded count blocks verification against the recent median', async (t) => {
  const { db, catalog } = fixture(t);
  seedPriorSessions(db, catalog, priorDates);
  await capture(db, catalog, catalog.slice(0, 44).map(({ symbol }) => quote(symbol)));
  const coverage = latestSessionCoverage(db, date);
  assert.deepEqual([coverage.traded, coverage.ratio, coverage.typicalTraded, coverage.plausible, coverage.verified], [44, 1, 50, false, false]);
  assert.equal(bulkSessionStatus(db, date, { verifiedOnly: true }), null);
  assert.match(sourceCaptureWarnings(coverage).join(' '), /reported 44 traded names, under 90% of the recent median 50/);
  await capture(db, catalog, catalog.slice(0, 45).map(({ symbol }) => quote(symbol)));
  assert.equal(latestSessionCoverage(db, date).plausible, true);
  assert.ok(bulkSessionStatus(db, date, { verifiedOnly: true }));
});

test('the traded-count guard is skipped with fewer than three prior sessions', async (t) => {
  const { db, catalog } = fixture(t);
  seedPriorSessions(db, catalog, priorDates.slice(1));
  await capture(db, catalog, catalog.slice(0, 10).map(({ symbol }) => quote(symbol)));
  const coverage = latestSessionCoverage(db, date);
  assert.deepEqual([coverage.traded, coverage.typicalTraded, coverage.plausible, coverage.verified], [10, null, true, true]);
});

test('legacy rosters without traded flags are evaluated from stored receipts and bars', (t) => {
  const { db, catalog } = fixture(t, 5);
  importDataset(db, { provider: 'eodhd', dataset: 'bulk-eod', scope: 'full', expected: 6, sessions: [date],
    expectedRoster: [...catalog.map(({ symbol }) => ({ symbol })), { symbol: 'GHOST', securityId: null }],
    prices: [quote('CORE0'), quote('CORE1'), quote('CORE2'), quote('CORE3', date, { volume: 0 })] });
  const coverage = latestSessionCoverage(db, date);
  // CORE3 (zero volume) and CORE4 (no bar) did not trade; unresolved GHOST may have traded, so it stays a gap.
  assert.deepEqual([coverage.expected, coverage.traded, coverage.received, coverage.notTraded, coverage.ratio, coverage.basis],
    [6, 4, 3, 2, 0.75, 'traded-derived']);
  importDataset(db, { provider: 'eodhd', dataset: 'bulk-eod', scope: 'full', expected: 6, sessions: [date],
    prices: [quote('CORE0'), quote('CORE1')] });
  const counts = latestSessionCoverage(db, date);
  assert.deepEqual([counts.traded, counts.base, counts.ratio, counts.basis], [null, 6, 2 / 6, 'catalog']);
});

test('the AI source warning uses the traded base', () => {
  assert.deepEqual(sourceCaptureWarnings({ received: 5_368, traded: 5_407, base: 5_407, ratio: 5_368 / 5_407, plausible: true }), []);
  assert.deepEqual(sourceCaptureWarnings({ received: 5_000, traded: 5_200, base: 5_200, ratio: 5_000 / 5_200, plausible: true }),
    ['The source capture holds 5000 of 5200 traded names, below the 98% coverage requirement.']);
});

const engineSecurity = (symbol) => ({ symbol, name: `${symbol} Corporation`, exchange: 'NASDAQ', type: 'Common Stock',
  listingDate: '2020-01-02', knownAt: '2020-01-02', status: 'active' });
const enginePrice = (symbol, day, close, volume = 100_000) => ({ symbol, date: day, knownAt: day, open: close, high: close * 1.01,
  low: close * 0.99, close, adjusted_close: close, volume });

function engineSnapshot(t, { idle }) {
  const db = openDatabase(':memory:');
  t.after(() => db.close());
  const traded = ['A', 'B', 'C', 'D'];
  const names = idle ? [...traded, 'IDLE'] : traded;
  const history = ['2025-06-11', '2025-06-12'];
  importDataset(db, { provider: 'eodhd', securities: names.map(engineSecurity),
    prices: history.flatMap((day, d) => names.map((symbol, i) => enginePrice(symbol, day, 100 + i + d))) });
  importDataset(db, { provider: 'eodhd', dataset: 'bulk-eod', scope: 'full', expected: names.length, sessions: ['2025-06-13'],
    expectedRoster: names.map((symbol) => ({ symbol, traded: symbol !== 'IDLE' })),
    prices: traded.map((symbol, i) => enginePrice(symbol, '2025-06-13', i % 2 ? 99 : 104)) });
  const engine = createEngine(db);
  return engine.snapshot(engine.context({ date: '2025-06-13' }));
}

test('an untraded catalog name changes no breadth percentage and does not withhold health', (t) => {
  const withIdle = engineSnapshot(t, { idle: true });
  const without = engineSnapshot(t, { idle: false });
  assert.equal(JSON.stringify(withIdle.breadth), JSON.stringify(without.breadth));
  assert.deepEqual([withIdle.coverage.state, withIdle.coverage.ratio, withIdle.coverage.reported, withIdle.coverage.notTraded],
    ['complete', 1, 4, 1]);
  assert.equal(without.coverage.state, 'complete');
  assert.equal(calculateMarketHealth(withIdle).coverage.ready, true);
  assert.notEqual(calculateMarketHealth(withIdle).state, 'insufficient_coverage');
  assert.equal(partialCoverage(withIdle.coverage, () => '#', { score: true }), '');
});

test('the limited-coverage banner uses one traded basis and reports untraded catalog names separately', () => {
  const html = partialCoverage({ state: 'partial', traded: 5_062, listed: 5_246, expected: 5_259, reported: 5_200, received: 5_062,
    notTraded: 59, ratio: 5_062 / 5_200, completenessThreshold: 0.98, plausible: true }, () => '#', { score: true });
  assert.match(html, /Limited market coverage/);
  assert.match(html, /Captured 5,062 of 5,200 names that traded \(97\.3%\), below the 98% minimum\./);
  assert.match(html, /59 of 5,259 catalog names did not trade this session; they do not count against coverage\./);
  assert.match(html, /Market health is withheld/);
  assert.doesNotMatch(html, /184|no usable trade|expected/);
  const truncated = partialCoverage({ state: 'partial', traded: 4_730, reported: 4_756, sourceReported: 4_756, received: 4_730,
    expected: 5_563, notTraded: 807, ratio: 4_730 / 4_756, plausible: false, typicalReported: 5_440 }, () => '#');
  assert.match(truncated, /reported only 4,756 traded names, well below the recent typical 5,440/);
});
