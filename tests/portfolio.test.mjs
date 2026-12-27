import assert from 'node:assert/strict';
import { once } from 'node:events';
import { createServer } from 'node:http';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { DatabaseSync } from 'node:sqlite';
import test from 'node:test';
import { createResearchAccess, portfolioReadScope } from '../backend/ai-access.mjs';
import { createResearchEngine } from '../backend/ai-research.mjs';
import { invokeResearchTool, toolManifest, researchOpenApi } from '../backend/ai-tools.mjs';
import { openDatabase } from '../backend/database.mjs';
import { createHandler } from '../backend/server.mjs';
import { createService } from '../backend/service.mjs';

const url = '/api/v1/portfolio';
const shares = [
  { symbol: ' nvda.us ', shares: 2.5, costBasis: 80, mark: 100, stop: 90 },
  { symbol: 'BRK.B', shares: 1, costBasis: 300, mark: 400, stop: 410, markDate: '2026-12-24' },
];
const input = { revision: 0, cash: 350, positions: shares };
const empty = { revision: 0, cash: 0, positions: [], summary: { equity: 0, marketValue: 0, cashWeight: null, openRisk: 0 } };
const routes = (db) => {
  const { dispatch } = createService({ db, workers: false });
  return { get: () => dispatch({ url }), put: (body) => dispatch({ method: 'PUT', url, body }) };
};

test('portfolio replacement persists and rejects stale writes across database connections', async (t) => {
  const directory = mkdtempSync(join(tmpdir(), 'portfolio-'));
  const filename = join(directory, 'market.sqlite');
  const db = openDatabase(filename);
  const other = openDatabase(filename);
  t.after(() => { db.close(); other.close(); rmSync(directory, { recursive: true, force: true }); });
  const a = routes(db);
  const b = routes(other);
  assert.deepEqual((await a.get()).body, empty);
  assert.deepEqual((await b.get()).body, empty);

  const first = await a.put(input);
  assert.equal(first.status, 200);
  assert.deepEqual(first.body, { revision: 1, cash: 350, positions: [{ ...shares[0], symbol: 'NVDA' }, shares[1]],
    summary: { equity: 1000, marketValue: 650, cashWeight: 0.35, openRisk: 25 } });
  assert.equal((await b.put({ ...input, cash: 10 })).status, 409);
  assert.deepEqual((await b.get()).body, first.body);

  const replacement = { revision: 1, cash: 50, positions: [{ ...shares[0], mark: null }] };
  const second = await b.put(replacement);
  assert.equal(second.status, 200);
  assert.deepEqual(second.body.summary, { equity: null, marketValue: null, cashWeight: null, openRisk: null });
  assert.equal((await a.put({ ...input, revision: 1 })).status, 409);
  assert.deepEqual((await a.get()).body, second.body);

  const reopened = openDatabase(filename);
  try {
    const c = routes(reopened);
    assert.deepEqual((await c.get()).body, second.body);
    assert.deepEqual((await c.put({ revision: 2, cash: 50, positions: [] })).body.summary,
      { equity: 50, marketValue: 0, cashWeight: 1, openRisk: 0 });
  } finally {
    reopened.close();
  }
});

test('portfolio rejects invalid holdings without creating a revision', async (t) => {
  const db = openDatabase(':memory:');
  t.after(() => db.close());
  const { get, put } = routes(db);
  for (const candidate of [
    { ...input, cash: '350' }, { ...input, cash: -1 }, { ...input, revision: 0.5 }, { ...input, summary: {} },
    { ...input, positions: [...shares, { ...shares[0], symbol: 'NVDA' }] },
    ...[{ symbol: 'A B' }, { shares: 0 }, { shares: -1 }, { shares: '2' }, { mark: -2 },
      { costBasis: -1 }, { stop: 0 }, { mark: Infinity }, { extra: 1 }, { shares: 1e308 },
      { markDate: '2026-02-29' }, { markDate: '2026-12-24', mark: null }]
      .map((overrides) => ({ ...input, positions: [{ ...shares[0], ...overrides }] })),
  ]) {
    assert.equal((await put(candidate)).status, 400, JSON.stringify(candidate));
  }
  assert.deepEqual((await get()).body, empty);
  const result = await put({ ...input, positions: [{ ...shares[0], costBasis: null, stop: null }] });
  assert.equal(result.body.summary.equity, 600);
  assert.equal(result.body.summary.openRisk, null);
});

test('portfolio agent access is read-only, opt-in, and works without a market snapshot', async (t) => {
  const directory = mkdtempSync(join(tmpdir(), 'portfolio-read-'));
  const filename = join(directory, 'market.sqlite');
  const db = openDatabase(filename);
  const reader = new DatabaseSync(filename, { readOnly: true });
  const access = createResearchAccess({ filename: ':memory:' });
  t.after(() => { access.close(); reader.close(); db.close(); rmSync(directory, { recursive: true, force: true }); });
  const research = createResearchEngine(reader);
  const { token, integration } = access.create({ name: 'Research agent', scopes: ['research:notes', 'research:journals'] });
  const ordinary = access.authenticate(token);
  assert.equal(toolManifest(ordinary).some(({ name }) => name === 'read_portfolio'), false);
  const path = '/research/v1/tools/read_portfolio';
  assert.equal(researchOpenApi(ordinary).paths[path], undefined);
  await assert.rejects(invokeResearchTool(research, ordinary, 'read_portfolio', {}), { status: 403 });
  await assert.rejects(research.run('read_portfolio', {}, ordinary), { status: 403 });

  access.update(integration.id, { scopes: [portfolioReadScope] });
  const authorized = access.authenticate(token);
  assert.equal(toolManifest(authorized).find(({ name }) => name === 'read_portfolio').annotations.readOnlyHint, true);
  assert.ok(researchOpenApi(authorized).paths[path]);
  assert.deepEqual((await invokeResearchTool(research, authorized, 'read_portfolio', {})).data, empty);
  const saved = await routes(db).put(input);
  assert.deepEqual((await invokeResearchTool(research, authorized, 'read_portfolio', {})).data, saved.body);
  await assert.rejects(invokeResearchTool(research, authorized, 'read_portfolio', input), { status: 400 });

  access.update(integration.id, { scopes: [] });
  await assert.rejects(invokeResearchTool(research, access.authenticate(token), 'read_portfolio', {}), { status: 403 });
});

test('HTTP portfolio routes enforce workspace authentication and research scope', async (t) => {
  const db = openDatabase(':memory:');
  const access = createResearchAccess({ filename: ':memory:' });
  const research = createResearchEngine(db);
  const token = 'private-workspace-token';
  const service = createService({ db, workers: false });
  const server = createServer(createHandler({ service, token, access, research }));
  server.listen(0, '127.0.0.1');
  await once(server, 'listening');
  t.after(() => { server.close(); server.closeAllConnections(); access.close(); db.close(); });
  const base = new URL(`http://127.0.0.1:${server.address().port}`);
  const bearer = (credential) => ({ authorization: `Bearer ${credential}` });
  const get = (path, credential) => fetch(new URL(path, base), { headers: credential ? bearer(credential) : {} });
  const jsonOptions = (method, credential, body) =>
    ({ method, headers: { ...bearer(credential), 'content-type': 'application/json' }, body: JSON.stringify(body) });
  const { token: readonly } = access.create({ name: 'Portfolio analyst', scopes: [portfolioReadScope] });
  const { token: researchOnly } = access.create({ name: 'Market analyst', scopes: [] });
  assert.equal((await get(url)).status, 401);
  assert.equal((await get(url, readonly)).status, 401);
  const saved = await fetch(new URL(url, base), jsonOptions('PUT', token, input));
  assert.equal(saved.status, 200);
  assert.equal(saved.headers.get('cache-control'), 'no-store');
  assert.equal((await fetch(new URL(url, base), jsonOptions('PUT', readonly, input))).status, 401);

  const tool = new URL('/research/v1/tools/read_portfolio', base);
  assert.equal((await fetch(tool, jsonOptions('POST', researchOnly, {}))).status, 403);
  const result = await fetch(tool, jsonOptions('POST', readonly, {}));
  assert.equal(result.status, 200);
  assert.equal(result.headers.get('cache-control'), 'no-store');
  assert.deepEqual((await result.json()).data, await saved.json());
});
