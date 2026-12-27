import assert from 'node:assert/strict';
import { writeFile } from 'node:fs/promises';
import test from 'node:test';
import { openDatabase } from '../backend/database.mjs';
import { compareSecGrowthQuarters, createSecGrowthReader, issuerCikAt } from '../backend/growth-filings.mjs';

const cik = '0000000123';
const current = '0000000123-26-000001';
const prior = '0000000123-25-000001';
const record = (start, end, filed, accn, val, form = '10-Q') => ({ start, end, filed, accn, val, form });
const reported = (unit, entries) => ({ units: { [unit]: entries } });
const january = (value) => record('2026-01-01', '2026-03-31', '2026-05-01', current, value);
const priorJanuary = (value) => record('2025-01-01', '2025-03-31', '2025-05-02', prior, value);
const facts = {
  cik: 123, entityName: 'Issuer Co',
  facts: { 'us-gaap': {
    Revenues: reported('USD', [
      january(120), priorJanuary(100),
      record('2026-01-01', '2026-06-30', '2026-07-31', '0000000123-26-000002', 250),
      record('2026-01-01', '2026-03-31', '2026-08-10', '0000000123-26-000003', 130, '10-Q/A'),
    ]),
    EarningsPerShareDiluted: reported('USD/shares', [january(1), priorJanuary(-0.5)]),
  } },
};

test('SEC growth evidence matches like quarterly periods using only facts filed before the session', () => {
  const result = compareSecGrowthQuarters(facts, '2026-08-10');
  assert.equal(result.state, 'ready');
  assert.deepEqual(result.period, { start: '2026-01-01', end: '2026-03-31' });
  assert.equal(result.revenue.current.value, 120);
  assert.equal(result.revenue.current.accession, current);
  assert.match(result.revenue.current.filingUrl, /\/123\/000000012326000001\//);
  assert.equal(result.revenue.prior.value, 100);
  assert.equal(result.revenue.yearOverYear, 0.2);
  assert.equal(result.dilutedEps.yearOverYear, null);
  assert.equal(result.dilutedEps.change, 1.5);
  assert.equal(compareSecGrowthQuarters(facts, '2026-08-11').revenue.current.value, 130);
});

test('SEC growth preserves missing comparisons and suppresses percentage growth across a loss', () => {
  const other = structuredClone(facts);
  other.facts['us-gaap'].Revenues.units.USD.splice(1, 1);
  other.facts['us-gaap'].EarningsPerShareDiluted.units['USD/shares'] = [january(-1), priorJanuary(0.5)];
  const result = compareSecGrowthQuarters(other, '2026-06-01');
  assert.equal(result.state, 'partial');
  assert.equal(result.revenue.current.value, 120);
  assert.equal(result.revenue.prior, null);
  assert.equal(result.dilutedEps.change, -1.5);
  assert.equal(result.dilutedEps.yearOverYear, null);
  assert.equal(compareSecGrowthQuarters(facts, '2025-05-02').state, 'unavailable');
});

test('concurrent filing reads share one bounded download and reuse the cached Company Facts', async () => {
  const requested = [];
  const read = createSecGrowthReader({ download: async (url, destination, { maximumBytes }) => {
    requested.push([url, maximumBytes]);
    await writeFile(destination, JSON.stringify(facts));
    return { capturedAt: '2026-08-11T00:00:00Z' };
  } });
  const input = { security: { securityId: 'fixture:ABC', symbol: 'ABC' }, date: '2026-08-10', mappedCik: cik };
  const [first, second] = await Promise.all([read(input), read(input)]);
  assert.deepEqual(first, second);
  assert.equal(first.issuer.match, 'warehouse-evidence');
  assert.equal((await read({ ...input, date: '2026-08-11' })).revenue.current.value, 130);
  assert.deepEqual(requested, [['https://data.sec.gov/api/xbrl/companyfacts/CIK0000000123.json', 32 * 1024 * 1024]]);
  await assert.rejects(read({ ...input, suppliedCik: '124' }), { status: 409 });
  assert.equal((await read({ ...input, mappedCik: null })).state, 'unavailable');
});

test('SEC identity evidence respects revision and session and rejects ambiguous issuer links', (t) => {
  const db = openDatabase(':memory:');
  t.after(() => db.close());
  db.exec(`CREATE TABLE sec_enrichment_runs (run_key TEXT, warehouse_version INTEGER);
    CREATE TABLE sec_enrichment_evidence (run_key TEXT, security_id TEXT, known_at TEXT, evidence TEXT);
    INSERT INTO sec_enrichment_runs VALUES ('one', 4), ('two', 6);
    INSERT INTO sec_enrichment_evidence VALUES ('one', 'fixture:ABC', '2026-05-04', '{"cik":"0000000123"}'),
      ('two', 'fixture:ABC', '2026-07-06', '{"cik":"0000000124"}');`);
  const read = (date, dataVersion) => issuerCikAt(db, { securityId: 'fixture:ABC', date, dataVersion });
  assert.equal(read('2026-05-01', 6), null);
  assert.equal(read('2026-05-04', 3), null);
  assert.equal(read('2026-05-04', 6), cik);
  assert.equal(read('2026-08-10', 4), cik);
  assert.equal(read('2026-08-10', 6), null);
});
