import assert from 'node:assert/strict';
import test from 'node:test';
import { JSDOM } from 'jsdom';

// Small synthetic payload. Real FRED observations must not be stored in the repository.
const months = (count, start = 2020) => Array.from({ length: count }, (_, index) => {
  const date = new Date(Date.UTC(start, index, 1));
  return date.toISOString().slice(0, 10);
});
const series = (count, value) => months(count).map((date, index) => [date, value(index)]);

function analysis(overrides = {}) {
  return {
    asOf: '2026-12-24', missing: [],
    headline: 'Overheat regime since 2026-09: growth roughly flat, inflation accelerating.',
    recession: {
      probability: 0.16, probit: 0.15, ebp: { date: '2026-11-01', value: 0.17 }, band: 'low', inversionMonths18: 2,
      nowChecks: [
        { id: 'sahm', label: 'Sahm rule at or above 0.50', value: -0.03, triggered: false, date: '2026-11-01' },
        { id: 'cfnai', label: 'Chicago Fed activity (3-mo) below -0.70', value: -0.05, triggered: false, date: '2026-11-01' },
        { id: 'claims', label: 'Jobless claims (4-wk) up 15%+ from a year ago', value: -0.1, triggered: false, date: '2026-12-19' },
        { id: 'coincident', label: '3 or more coincident series lower than 6 months ago', value: 0, triggered: false },
      ],
      nowTriggered: 0, nowState: 'clear',
      coincident: [{ id: 'PAYEMS', name: 'Nonfarm payrolls', date: '2026-11-01', change6m: 0.002, falling: false, offPeak: 0 }],
      history: series(80, (index) => 0.1 + index / 800), recessions: [{ start: '2020-03-01', end: '2020-04-01' }], method: 'Synthetic method text.',
    },
    quadrant: {
      key: 'overheat', label: 'Overheat', quad: 2, growth: -0.04, inflation: 0.6, raw: 'stagflation', sinceDate: '2026-09-01',
      summary: 'Growth and inflation both accelerating.', favored: ['Energy', 'Materials'], avoid: ['Long bonds'],
      trail: Array.from({ length: 6 }, (_, index) => ({ date: months(6, 2026)[index], growth: 0.5 - index * 0.1, inflation: 0.1 * index, quadrant: 'overheat' })),
      growthInputs: [{ id: 'INDPRO', name: 'Industrial production', yoy: 0.018, yoy3mAgo: 0.013, date: '2026-11-01' }],
      inflationInputs: [{ id: 'CPIAUCSL', name: 'CPI', yoy: 0.037, yoy3mAgo: 0.033, date: '2026-11-01' }],
      growthLatestInputs: [{ id: 'INDPRO', value: 0.13 }], inflationLatestInputs: [{ id: 'CPIAUCSL', value: 0.42 }],
    },
    evidence: { source: 'Synthetic source', rows: [{ asset: 'Stocks', goldilocks: { sharpe: 1, real: 20 }, overheat: { sharpe: 0.7, real: 6 }, stagflation: { sharpe: -0.2, real: -12 }, slowdown: { sharpe: 0.3, real: 6 } }] },
    cycle: { phase: 'late', monthsSinceRecession: 81,
      checks: { recession: [{ label: 'Sahm rule at or above 0.50', met: false }], early: [{ label: 'Steep curve', met: false }], late: [{ label: 'Core inflation accelerating', met: true }] },
      phases: { early: { label: 'Early cycle', leaders: [], laggards: [] }, mid: { label: 'Mid cycle', leaders: [], laggards: [] },
        late: { label: 'Late cycle', leaders: ['Energy'], laggards: ['Technology'] }, recession: { label: 'Recession', leaders: [], laggards: [] } } },
    inventoryCycle: { ordersLessInventory: 6.6, ordersLessInventory3mAgo: 37.4, inventoryToSales: 1.33, inventoryToSales12mAgo: 1.43,
      state: { key: 'peaking', label: 'Peaking', text: 'Orders still beat inventories, but the gap is narrowing.' }, history: series(40, (index) => 10 - index / 2) },
    conditions: { score: 0.125, parts: [{ id: 'nfci', label: 'Chicago Fed conditions', weight: 0.4, value: -0.44, score: 0.88 },
      { id: 'dollar', label: 'Dollar, 3-month change', weight: 0.2, value: 0.05, score: -1 }], netLiquidity: { date: '2026-12-16', value: 5890, change13w: 26 } },
    growthTrend: { unemployment: 4, unemployment12m: 4.23, laborWorsening: false, spyClose: 740, spy10m: 734, priceAboveTrend: true, signal: 'invested', rule: 'Synthetic rule.' },
    outlook: { score: 57, posture: { key: 'risk-on', label: 'Risk on' }, capped: false,
      blocks: [{ id: 'trend', label: 'Price trend', weight: 0.5, score: 1, detail: 'Above trend' }, { id: 'conditions', label: 'Credit and conditions', weight: 0.5, score: 0.14, detail: 'Mixed' }],
      history: months(30).map((date, index) => ({ date, value: index * 2 - 20 })),
      baseRates: { bucket: 'risk-on', m3: { count: 74, median: 0.0357, positive: 0.703, worst: -0.19, best: 0.15 }, m6: { count: 39, median: 0.06, positive: 0.77, worst: -0.12, best: 0.19 }, note: 'Context, not a forecast.' } },
    lights: [
      { id: 'T10Y3M', name: 'Yield curve 10y-3m', group: 'Leading', value: 0.58, unit: 'pt', date: '2026-12-24', status: 1, rule: 'Red below 0', strip: 'gggaar-', stripStart: '2017-01-01', spark: [1, 0.5, 0.6], sparkStart: '2022-01-01', cadence: 'daily', source: 'FRED' },
      { id: 'CORECPI', name: 'Core CPI, YoY', group: 'Inflation', value: 0.0293, unit: '%', date: '2026-11-01', status: 0, rule: 'Red above 4%', strip: 'aaar', stripStart: '2017-01-01', spark: [0.03, 0.029], cadence: 'monthly', source: 'FRED' },
      { id: 'DFII10', name: '10-year real yield', group: 'Inflation', value: 2.86, unit: '%', date: '2026-12-24', status: -1, rule: 'Red above 2.5', strip: 'rrr', stripStart: '2017-01-01', spark: [2, 2.86], cadence: 'daily', source: 'FRED' },
    ],
    lightSummary: { green: 1, amber: 1, red: 1 },
    yieldCurve: { date: '2026-12-22', now: [{ tenor: '3M', years: 0.25, value: 4.4 }, { tenor: '10Y', years: 10, value: 4.9 }],
      threeMonths: [{ tenor: '3M', years: 0.25, value: 4.1 }, { tenor: '10Y', years: 10, value: 4.5 }], twelveMonths: [{ tenor: '3M', years: 0.25, value: 3.6 }, { tenor: '10Y', years: 10, value: 4.2 }] },
    charts: { unemployment: series(30, () => 4), unemployment12m: series(30, () => 4.2), claims4w: series(30, (index) => index === 3 ? 4_000_000 : 200_000),
      coreCpiYoY: series(30, () => 0.03), growthImpulse: series(30, (index) => Math.sin(index)), inflationImpulse: series(30, (index) => Math.cos(index)) },
    sources: [{ id: 'UNRATE', name: 'Unemployment rate', group: 'labor', freq: 'monthly', lastDate: '2026-11-01', observations: 400, ageDays: 55 },
      { id: 'DRTSCILM', name: 'Banks tightening C&I loan standards', group: 'credit', freq: 'monthly', lastDate: '2026-07-01', observations: 140, ageDays: 178 }],
    ...overrides,
  };
}

const payload = (extra = {}) => ({ kind: 'macro', running: false, refresh: { startedAt: '2026-12-26T12:00:00Z', finishedAt: '2026-12-26T12:00:10Z', state: 'complete', detail: { failed: [] } },
  computedAt: '2026-12-26T12:00:10Z', asOf: '2026-12-24', analysis: analysis(), ...extra });

function fixture(t) {
  const dom = new JSDOM('<head></head><main></main>', { url: 'http://localhost' });
  const previous = globalThis.document;
  globalThis.document = dom.window.document;
  t.after(() => {
    if (previous === undefined) delete globalThis.document;
    else globalThis.document = previous;
    dom.window.close();
  });
  return dom.window;
}

function environment(window, respond) {
  const calls = [];
  const toasts = [];
  const controller = new AbortController();
  const env = { main: window.document.querySelector('main'), state: {}, params: {}, signal: controller.signal, isActive: () => !controller.signal.aborted,
    toast: (message) => toasts.push(message), replaceParams() {},
    async api(path, options) { calls.push({ path, options }); return respond(path, options, calls.length); } };
  return { env, calls, toasts, controller };
}

const until = async (check, timeout = 2000) => {
  const start = Date.now();
  while (!check()) {
    if (Date.now() - start > timeout) throw new Error('Timed out waiting for condition');
    await new Promise((resolve) => setTimeout(resolve, 5));
  }
};

test('renders the verdict, regime, recession odds and light counts from the analysis', async (t) => {
  const window = fixture(t);
  const { render } = await import('../frontend/macro.js');
  const { env, calls } = environment(window, () => payload());
  await render(env);
  const main = env.main;
  assert.deepEqual(calls[0], { path: 'macro', options: { plain: true, signal: env.signal } });
  assert.match(main.querySelector('h1').textContent, /Macro Regime/);
  assert.match(main.querySelector('.macro-headline').textContent, /Overheat regime since 2026-09/);
  assert.match(main.querySelector('.macro-posture').textContent, /Risk on.*\+57/s);
  const kpis = main.querySelector('.macro-kpis').textContent.replace(/\s+/g, ' ');
  assert.match(kpis, /Regime ?Overheat since Sep 2026 Leaning toward Stagflation/);
  assert.match(kpis, /Recession odds, 12 months ?16% Low/);
  assert.match(kpis, /Late cycle/);
  assert.match(kpis, /lights ?1 \/ 1 \/ 1 good \/ caution \/ warning/);
  assert.ok(main.querySelector('.macro-quadrant-map[aria-label*="Overheat"]'));
  assert.equal(main.querySelectorAll('.macro-quad.active').length, 1);
  assert.ok(main.querySelector('.macro-evidence th.active').textContent.includes('Overheat'));
  assert.equal(main.querySelectorAll('.macro-now-block .macro-check').length, 4);
  assert.match(main.querySelector('#macro-lights').textContent, /0\.58 pt.*2\.9%.*2\.86%/s);
  assert.equal(main.querySelectorAll('.macro-strip rect').length, 7 + 4 + 3);
  assert.match(main.querySelector('.macro-sources').textContent, /not endorsed or certified by the Federal Reserve Bank of St\. Louis/);
  assert.match(main.querySelector('.macro-sources summary').textContent, /1 stale/);
  assert.match(main.textContent, /scale capped/i, 'one extreme claims spike does not flatten the claims chart');
  assert.equal(window.document.head.querySelectorAll('[data-macro-styles]').length, 1);

  main.querySelector('[data-macro-action="lights"][data-value="warn"]').click();
  assert.equal(main.querySelectorAll('.macro-light').length, 2);
  assert.equal(env.state.lights, 'warn');
  main.querySelector('[data-macro-action="range"][data-value="5"]').click();
  assert.equal(env.state.range, '5');
  assert.equal(main.querySelector('[data-macro-action="range"][aria-pressed="true"]').dataset.value, '5');
});

test('shows a first-refresh message while running and polls until the analysis arrives', async (t) => {
  const window = fixture(t);
  const { render } = await import('../frontend/macro.js');
  const { env, calls, controller } = environment(window, (path, options, count) => count < 3
    ? payload({ running: true, analysis: null, computedAt: null, asOf: null, refresh: { startedAt: '2026-12-26T12:00:00Z', state: 'running' } })
    : payload());
  await render(env, { pollMs: 5 });
  assert.match(env.main.querySelector('[role="status"]').textContent, /first refresh/i);
  assert.ok(env.main.querySelector('[data-macro-action="refresh"]').disabled);
  await until(() => env.main.querySelector('.macro-verdict'));
  assert.equal(calls.length, 3);
  assert.ok(calls.every(({ path }) => path === 'macro'));
  await new Promise((resolve) => setTimeout(resolve, 30));
  assert.equal(calls.length, 3, 'polling stops once the refresh finishes');
  controller.abort();
});

test('stops polling when the page is left', async (t) => {
  const window = fixture(t);
  const { render } = await import('../frontend/macro.js');
  const { env, calls, controller } = environment(window, () => payload({ running: true, analysis: null }));
  await render(env, { pollMs: 5 });
  controller.abort();
  const seen = calls.length;
  await new Promise((resolve) => setTimeout(resolve, 40));
  assert.equal(calls.length, seen);
});

test('shows the error from a failed first refresh and partial-refresh notes', async (t) => {
  const window = fixture(t);
  const { render } = await import('../frontend/macro.js');
  const failed = environment(window, () => payload({ analysis: null, refresh: { startedAt: 'x', finishedAt: 'y', state: 'failed', detail: { error: 'FRED returned HTTP 500' } } }));
  await render(failed.env);
  const alert = failed.env.main.querySelector('[role="alert"]');
  assert.match(alert.textContent, /first refresh failed.*FRED returned HTTP 500/s);

  const partial = environment(window, () => payload({ refresh: { state: 'partial', finishedAt: '2026-12-26T12:00:10Z', detail: { failed: [{ id: 'DGS30', error: 'timeout' }] } } }));
  await render(partial.env);
  assert.match(partial.env.main.querySelector('.macro-partial').textContent, /1 series did not load.*DGS30/s);

  const offline = environment(window, () => { throw new Error('Macro and intermarket analysis are not configured for this workspace'); });
  await render(offline.env);
  assert.match(offline.env.main.querySelector('[role="alert"]').textContent, /not configured/);
});

test('the Refresh button posts macro/refresh and polls the running job', async (t) => {
  const window = fixture(t);
  const { render } = await import('../frontend/macro.js');
  let finished = false;
  const { env, calls, toasts, controller } = environment(window, (path) => {
    if (path === 'macro/refresh') return payload({ running: true, refresh: { startedAt: 'now', state: 'running' } });
    if (calls.length > 2) finished = true;
    return finished ? payload() : payload({ running: calls.length > 1 });
  });
  await render(env, { pollMs: 5 });
  env.main.querySelector('[data-macro-action="refresh"]').click();
  await until(() => calls.some(({ path }) => path === 'macro/refresh'));
  const post = calls.find(({ path }) => path === 'macro/refresh');
  assert.equal(post.options.method, 'POST');
  assert.equal(post.options.plain, true);
  assert.deepEqual(post.options.body, {});
  await until(() => toasts.length);
  assert.deepEqual(toasts, ['Macro data refreshed']);
  assert.equal(env.main.querySelector('[data-macro-action="refresh"]').disabled, false);
  controller.abort();
});

test('escapes text from the payload', async (t) => {
  const window = fixture(t);
  const { render } = await import('../frontend/macro.js');
  const hostile = '<img src=x onerror="globalThis.pwned=1">';
  const data = analysis({ headline: hostile, lights: [{ id: 'X', name: `<b>${hostile}</b>`, group: 'Leading', value: 1, unit: '', status: 1, rule: hostile, strip: 'g', spark: [] }] });
  data.quadrant.favored = [hostile];
  data.recession.nowChecks[0].label = hostile;
  const { env } = environment(window, () => payload({ analysis: data }));
  await render(env);
  assert.equal(env.main.querySelector('img'), null);
  assert.equal(env.main.querySelector('.macro-light-name b'), null);
  assert.ok(env.main.querySelector('.macro-headline').textContent.includes(hostile));
  assert.ok(env.main.querySelector('.macro-light-name').textContent.includes(`<b>${hostile}</b>`));
});

test('light values follow their unit rules', async () => {
  const { formatLightValue, contributions, isStale, rangeStart } = await import('../frontend/macro.js');
  assert.equal(formatLightValue({ id: 'PERMIT', unit: '%', value: -0.1414 }), '-14.1%');
  assert.equal(formatLightValue({ id: 'PAYEMS', unit: '%', value: 0.0036 }), '+0.4%');
  assert.equal(formatLightValue({ id: 'DRTSCILM', unit: '%', value: 1.7 }), '1.7%');
  assert.equal(formatLightValue({ id: 'NETLIQ', unit: '$B', value: -250 }), '−$250B');
  assert.equal(formatLightValue({ id: 'AWHMAN', unit: 'hrs', value: 41.9 }), '41.9 hrs');
  assert.equal(formatLightValue({ id: 'MFG', unit: 'z', value: 0.32 }), '+0.32');
  assert.equal(formatLightValue({ id: 'Q', unit: '', value: null }), '—');
  assert.deepEqual(contributions([{ weight: 0.35, score: 1 }, { weight: 0.25, score: null }, { weight: 0.15, score: -1 }]).map(({ points }) => points), [70, null, -30]);
  assert.equal(isStale({ freq: 'monthly', ageDays: 61 }), true);
  assert.equal(isStale({ freq: 'daily', ageDays: 3 }), false);
  assert.equal(rangeStart('2026-12-24', '5'), '2021-12-24');
});
