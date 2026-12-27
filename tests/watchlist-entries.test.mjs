import assert from 'node:assert/strict';
import test from 'node:test';
import { importDataset, openDatabase, storeWorkspace } from '../backend/database.mjs';
import { createService } from '../backend/service.mjs';

const friday = '2025-01-03';
const monday = '2025-01-06';
const tuesday = '2025-01-07';
const id = 'fixture:ALFA';
const bar = (date, close) => ({ symbol: 'ALFA', date, open: close, high: close, low: close, close, volume: 100 });

function fixture(t) {
  const db = openDatabase(':memory:');
  t.after(() => db.close());
  let timestamp = '2025-01-05T17:00:00Z';
  const { dispatch } = createService({ db, workers: false, preparedOnly: false, now: () => new Date(timestamp) });
  const { version } = importDataset(db, {
    provider: 'fixture',
    securities: [{ symbol: 'ALFA', securityId: id, name: 'Alfa', type: 'common', exchange: 'NYSE', listingDate: friday },
      { symbol: 'BETA', securityId: 'fixture:BETA', type: 'common', exchange: 'NYSE', listingDate: friday }],
    prices: [bar(friday, 100)],
  });
  const request = async (method, path, body, status = 200) => {
    const result = await dispatch({ method, url: '/api/v1/' + path, body });
    assert.equal(result.status, status, result.body.error);
    return result.body;
  };
  return { db, request, version, advance(to) { timestamp = to; } };
}

test('manual watchlist saves keep entry quotes, measure split-adjusted change, and reset a readded member', async (t) => {
  const { db, request, advance, version } = fixture(t);
  const saved = await request('POST', 'watchlists', { name: 'Follow', definition: { members: [id] } }, 201);
  const path = 'watchlists/' + saved.id;
  const rowAt = async (date) => (await request('GET', path + '/members?date=' + date)).rows[0];
  const [entry] = saved.definition.memberEntries;
  assert.deepEqual(entry, { securityId: id, addedDate: '2025-01-05', addedPrice: 100, addedPriceDate: friday, addedDataVersion: version });
  const initial = await rowAt(friday);
  assert.equal(initial.return_since_added, 0);
  assert.equal(initial.addedPrice, 100);

  importDataset(db, { provider: 'fixture', prices: [bar(monday, 55)],
    corporateActions: [{ symbol: 'ALFA', date: monday, type: 'split', factor: 2, knownAt: monday }] });
  advance('2025-01-07T20:00:00Z');
  const edited = await request('PUT', path, { name: 'Renamed', definition: { members: [id], memberEntries: [] } });
  assert.deepEqual(edited.definition.memberEntries, [entry]);
  const changed = await rowAt(monday);
  assert.ok(Math.abs(changed.return_since_added - 0.1) < 1e-10);
  assert.equal(changed.addedDate, '2025-01-05');

  const copied = await request('POST', path + '/duplicate', {}, 201);
  assert.equal(copied.definition.memberEntries[0].addedDate, tuesday);
  assert.equal(copied.definition.memberEntries[0].addedPrice, 55);
  assert.equal((await request('POST', path + '/members', { add: [id] })).version, edited.version);
  await request('POST', path + '/members', { remove: [id] });
  const readded = await request('POST', path + '/members', { add: [id, 'fixture:BETA'] });
  assert.deepEqual(readded.definition.memberEntries.map(({ addedDate, addedPrice, addedPriceDate }) =>
    [addedDate, addedPrice, addedPriceDate]), [[tuesday, 55, monday], [tuesday, null, null]]);
  assert.equal((await rowAt(monday)).return_since_added, 0);
  assert.equal((await rowAt(friday)).return_since_added, null);
});

test('older watchlist revisions recover uninterrupted entry dates and only then-available prices', async (t) => {
  const { db, request, version } = fixture(t);
  const name = 'Legacy';
  db.prepare('UPDATE ingestion_runs SET finished_at=? WHERE version=?').run('2025-01-04T00:00:00Z', version);
  const saved = storeWorkspace(db, 'watchlist', { name, definition: { members: [] } });
  const write = (when, members) => {
    const revision = storeWorkspace(db, 'watchlist', { name, definition: { members } }, saved.id);
    db.prepare('UPDATE workspace SET updated_at=? WHERE id=? AND version=?').run(when, saved.id, revision.version);
  };
  db.prepare('UPDATE workspace SET updated_at=? WHERE id=?').run('2025-01-02T20:00:00Z', saved.id);
  write('2025-01-05T17:00:00Z', [id]);
  write('2025-01-06T17:00:00Z', [id]);
  const path = 'watchlists/' + saved.id + '/members?date=' + friday;
  const read = async () => (await request('GET', path)).rows[0];
  const original = await read();
  assert.equal(original.addedDate, '2025-01-05');
  assert.equal(original.addedPrice, 100);

  write('2025-01-06T18:00:00Z', []);
  write('2025-01-06T19:00:00Z', [id]);
  db.prepare('UPDATE ingestion_runs SET finished_at=? WHERE version=?').run('2025-01-07T00:00:00Z', version);
  const later = await read();
  assert.equal(later.addedDate, monday);
  assert.equal(later.addedPrice, null);
  assert.equal(later.return_since_added, null);
});

test('a quarantined price withholds change and a new entry falls back to the last usable quote', async (t) => {
  const { db, request, advance } = fixture(t);
  const saved = await request('POST', 'watchlists', { name: 'Quality test', definition: { members: [id] } }, 201);
  importDataset(db, { provider: 'fixture', prices: [bar(monday, 1_500), bar(tuesday, 110)] });
  const created = await request('POST', 'data/quality/overrides', { overrides: [{ id: 'watchlist-price-review',
    securityId: id, kind: 'price', from: monday, knownAt: tuesday, reason: 'Unverified fixture closing price',
    evidenceUrl: 'https://example.com/test-evidence' }] }, 201);
  const rows = (await request('GET', 'watchlists/' + saved.id + '/members?date=' + tuesday)).rows;
  assert.equal(rows[0].return_since_added, null);
  assert.ok(created);
  advance('2025-01-06T22:00:00Z');
  const newList = await request('POST', 'watchlists', { name: 'Fallback test', definition: { members: [id] } }, 201);
  assert.equal(newList.definition.memberEntries[0].addedPrice, 100);
  assert.equal(newList.definition.memberEntries[0].addedPriceDate, friday);
});
