import assert from 'node:assert/strict';
import { readFileSync, writeFileSync } from 'node:fs';
import { parseEnv } from 'node:util';

const [base, environmentFile, reportFile] = process.argv.slice(2);
if (!base || !environmentFile || !reportFile) {
  throw new Error('Usage: node deploy/smoke-live.mjs BASE_URL PRIVATE_ENV REPORT_JSON');
}
const config = parseEnv(readFileSync(environmentFile, 'utf8'));
assert.ok(config.MARKET_ACCESS_TOKEN?.length >= 20);
const headers = { Authorization: 'Basic ' + Buffer.from(`josh:${config.MARKET_ACCESS_TOKEN}`).toString('base64') };
const report = { base, checkedAt: new Date().toISOString(), checks: [] };
let classification = 'provider';
let preparedPoint;
async function get(path, authenticated = true) {
  const response = await fetch(new URL(path, base), {
    headers: authenticated ? headers : {}, redirect: 'error', signal: AbortSignal.timeout(120_000),
  });
  const body = await response.text();
  report.checks.push({ path, status: response.status, bytes: Buffer.byteLength(body), authenticated });
  return { response, body };
}
const denied = await get('/', false);
assert.equal(denied.response.status, 401, 'Unauthenticated access must be rejected');
const page = await get('/');
assert.equal(page.response.status, 200);
assert.match(page.body, /<html/i);
const assets = new Set([...page.body.matchAll(/(?:src|href)="([^"?#]+\.(?:js|css|svg|ico))"/g)]
  .map((match) => match[1]).filter((path) => !/^https?:/.test(path)));
for (const asset of assets) assert.equal((await get(asset)).response.status, 200, `Asset failed: ${asset}`);
for (const [origin, expected] of [[new URL(base).origin, 404], ['https://wrong.example', 403]]) {
  const response = await fetch(new URL('/api/v1/migration-origin-check', base), {
    method: 'POST', headers: { ...headers, Origin: origin, 'Content-Type': 'application/json' },
    body: '{}', redirect: 'error', signal: AbortSignal.timeout(30_000),
  });
  await response.text();
  assert.equal(response.status, expected, `Origin check failed: ${origin}`);
  report.checks.push({ path: '/api/v1/migration-origin-check', origin, status: response.status });
}
for (const path of ['/api/v1/build', '/api/v1/config', '/api/v1/watchlists', '/api/v1/chartbooks',
  '/api/v1/journal/settings', '/api/v1/journal', '/api/v1/data/status',
  '/api/v1/stocks/AAPL/chart?lookback=63', '/api/v1/rankings?limit=10', '/api/v1/industries']) {
  const { response, body } = await get(path);
  assert.ok([200, 202].includes(response.status), `${path} failed: ${response.status}`);
  const value = JSON.parse(body);
  if (path === '/api/v1/config') classification = value.defaultClassification;
  if (path.startsWith('/api/v1/rankings') && value.rows?.length) preparedPoint = { date: value.date, dataVersion: value.dataVersion };
  const check = report.checks.at(-1);
  if (Array.isArray(value)) check.records = value.length;
  else {
    check.date = value.date ?? value.latestDate;
    check.dataVersion = value.dataVersion;
    for (const key of ['rows', 'bars', 'groups', 'entries', 'books']) {
      if (Array.isArray(value[key])) check[key] = value[key].length;
    }
    if (path.endsWith('/settings')) check.configured = value.configured;
    if (path.endsWith('/build')) check.calculationVersion = value.calculationVersion;
  }
}
if (preparedPoint) {
  const query = new URLSearchParams({ ...preparedPoint, classification, reference: 'latest' });
  for (const [path, collection] of [[`/api/v1/stocks/AAPL/chart?lookback=63&${query}`, 'bars'],
    [`/api/v1/industries?${query}`, 'groups']]) {
    const { response, body } = await get(path);
    assert.equal(response.status, 200);
    const value = JSON.parse(body);
    assert.ok(value[collection]?.length > 0, `Prepared ${collection} must be available`);
    Object.assign(report.checks.at(-1), { date: value.date, dataVersion: value.dataVersion, [collection]: value[collection].length });
  }
}
writeFileSync(reportFile, JSON.stringify(report, null, 2) + '\n', { mode: 0o600 });
console.log(JSON.stringify(report, null, 2));
