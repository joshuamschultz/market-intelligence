import assert from 'node:assert/strict';
import test from 'node:test';
import { JSDOM } from 'jsdom';

const weeks = Array.from({ length: 27 }, (_, index) => new Date(Date.UTC(2026, 5, 26 + index * 7)).toISOString().slice(0, 10));
const tail = (ratio, momentum) => Array.from({ length: 10 }, (_, index) => ({ date: weeks[17 + index], ratio: ratio - (9 - index) * 0.2, momentum: momentum - (9 - index) * 0.1 }));
const history = (start, end) => Array.from({ length: 27 }, (_, index) => Math.round((start + ((end - start) * index) / 26) * 10) / 10);
const spark = (from, to) => Array.from({ length: 52 }, (_, index) => from + ((to - from) * index) / 51);

function row(symbol, name, group, extra = {}) {
  return {
    symbol, name, group, close: 100, r1d: 0.004, r1w: 0.01, r1m: 0.03, r3m: 0.05, r6m: 0.08, r12m: 0.12, ytd: 0.11, ex1m: 0.01, ex3m: 0.02, ex6m: 0.03,
    trend: 4, dirShort: 'up', dirMid: 'up', dirLong: 'flat', vs20: 0.02, vs50: 0.03, vs200: 0.06, offHigh: -0.03, rangePos: 0.8, extended: 1.2,
    vol20: 0.18, vol60: 0.2, corr63: 0.8, corr126: 0.75, corr252: 0.7, cmf: 0.1, udVolume: 1.2, dollarVolume: 5e8, faberUp: true,
    score: 70, scoreRank: 70, groupRank: 50, rank: 3, scoreChange4w: 4, scoreChange13w: 10, scoreHistory: history(50, 70),
    rrg: { ratio: 101, momentum: 100.5, quadrant: 'leading', heading: 40, next: 'weakening', tail: tail(101, 100.5) }, spark: spark(90, 100),
    baseRate: { d63: { count: 120, median: -0.01, positive: 0.45, p10: -0.1, edge: 0.004 }, d126: { count: 110, median: -0.02, positive: 0.42, p10: -0.15, edge: 0.002 } },
    ...extra,
  };
}

function payload() {
  const rows = [
    row('XLK', 'Technology', 'sector', { score: 91, rank: 1, r3m: 0.15, scoreHistory: history(40, 91) }),
    row('XLU', 'Utilities', 'sector', { score: 55, rank: 4, r3m: -0.04, trend: 2, rrg: { ratio: 99, momentum: 99.5, quadrant: 'lagging', heading: 200, next: 'improving', tail: tail(99, 99.5) }, scoreHistory: history(80, 55) }),
    row('XLE', '<script>alert(1)</script> Energy', 'sector', { score: 62, rank: 2, r3m: 0.02, scoreHistory: history(60, 62) }),
    row('TLT', 'Treasuries 20+ year', 'bond', { score: 30, rank: 5, r3m: -0.08, trend: 0 }),
    row('EDV', 'Long zero-coupon Treasuries', 'bond', { duplicateOf: 'TLT', score: null, rank: undefined }),
    { symbol: 'QTUM', name: 'Quantum computing', group: 'theme', insufficient: true, firstDate: '2026-09-01', score: null },
  ];
  return {
    asOf: '2026-12-24', generatedAt: '2026-12-24T23:00:00Z', benchmark: 'SPY', sessions: 1512, weeks,
    groups: [{ key: 'sector', label: 'US sectors', order: 2 }, { key: 'bond', label: 'Bonds', order: 6 }, { key: 'theme', label: 'Themes', order: 10 }],
    rows,
    groupSummary: [
      { key: 'sector', label: 'US sectors', count: 3, score: 80, breadth: { above50: 0.67, above200: 1, beatingSpy3m: 0.67, uptrend: 0.33 }, dispersion3m: 0.07,
        r1m: 0.03, r3m: 0.04, r6m: 0.05, r12m: 0.1, leaders: ['XLK', 'XLE'], laggards: ['XLU'], rrg: { quadrant: 'leading', heading: 30, tail: tail(100.8, 100.4) }, spark: spark(1, 1.1) },
      { key: 'bond', label: 'Bonds', count: 1, score: 35, breadth: { above50: 0, above200: 0, beatingSpy3m: 0, uptrend: 0 }, dispersion3m: 0.01,
        r1m: -0.01, r3m: -0.08, r6m: -0.05, r12m: -0.04, leaders: ['TLT'], laggards: ['TLT'], rrg: { quadrant: 'lagging', heading: 210, tail: tail(99.2, 99.4) }, spark: spark(1, 0.95) },
    ],
    industryBySector: [{ sector: 'Technology', count: 2, score: 80, above50: 1, best: 'XLK' }],
    ratios: [
      { id: 'XLY:XLP', a: 'XLY', b: 'XLP', theme: 'Offense vs defense', up: 'Risk appetite <b>rising</b>', riskOn: 1, available: true, state: 'up', vs50: 0.02, change1m: 0.03, change3m: 0.05, change6m: 0.04, z: 1.1, signal: 1, spark: spark(1, 1.1) },
      { id: 'XLU:SPY', a: 'XLU', b: 'SPY', theme: 'Defensive warning', up: 'Utilities leading', riskOn: -1, available: true, state: 'up', vs50: 0.01, change1m: 0.01, change3m: 0.02, change6m: 0.01, z: 0.4, signal: -1, spark: spark(1, 1.02) },
      { id: 'TIP:IEF', a: 'TIP', b: 'IEF', theme: 'Inflation', up: 'Inflation expectations rising', riskOn: 0, available: true, state: 'down', change1m: -0.01, change3m: -0.02, change6m: 0, z: -0.5, signal: 0, spark: spark(1, 0.98) },
    ],
    riskAppetite: 0,
    regime: {
      stockBondCorrelation: -0.08, stockBondText: 'Stock-bond correlation is near zero.',
      canary: { symbols: [{ symbol: 'VWO', momentum: -0.11 }, { symbol: 'BND', momentum: 0.004 }], negatives: 1, posture: 'half risk', rule: 'DAA canary rule.' },
      boldCanary: { symbols: [], defensive: true, rule: 'BAA rule.' },
      dualMomentum: { pick: 'SPY', text: 'Stocks beat T-bills; US stocks have the stronger 12-month return.' },
      trendBoard: [{ symbol: 'SPY', name: 'S&P 500', trend: 5, faberUp: true, r3m: -0.04, r12m: 0.09, vs200: 0.01, dirLong: 'up' }],
      pring: { key: 'down/up/down', stage: null, text: 'Transition: bonds, stocks and commodities do not fit a standard stage.' },
      cyclePhase: { scores: [{ phase: 'recession', fit: 0.48, votes: 1, score: 0.39 }, { phase: 'late', fit: 0.44, votes: 0, score: 0.27 }, { phase: 'mid', fit: 0.08, votes: 2, score: 0.25 }, { phase: 'early', fit: -0.45, votes: 0, score: -0.27 }],
        unclear: false, top: 'recession', votes: { early: [false, false, false, false], mid: [true, false, true, false], late: [false, false, false, false], recession: [false, true, false, false] } },
      defensiveWarning: { count: 2, topSectors: ['XLU', 'XLK'], triggered: true, text: '2 defensive sectors are in the top 4 over 3 months: a quiet warning.' },
      macroLink: null,
    },
    whatsNext: {
      emerging: [{ symbol: 'XLE', name: '<script>alert(1)</script> Energy', group: 'sector', score: 62, scoreChange4w: 9, quadrant: 'improving', trend: 3, r3m: 0.02, extended: 3.5 }],
      persistent: [{ symbol: 'XLK', name: 'Technology', group: 'sector', score: 91, scoreChange4w: 4, quadrant: 'leading', trend: 5, r3m: 0.15, extended: 1 }],
      fading: [], breakdowns: [{ symbol: 'TLT', name: 'Treasuries 20+ year', group: 'bond', score: 30, scoreChange4w: -6, quadrant: 'lagging', trend: 0, r3m: -0.08, extended: -1 }],
      allocation: [{ key: 'bond', label: 'Bonds', score: 35 }],
      baseRates: { states: { 'leading:strong': { d63: { count: 300, median: -0.01, positive: 0.44, p10: -0.12, edge: 0.004 }, d126: { count: 280, median: -0.02, positive: 0.41, p10: -0.16, edge: -0.001 } } },
        all: { d63: { count: 900, median: -0.014, positive: 0.42, p10: -0.121 }, d126: { count: 850, median: -0.03, positive: 0.4, p10: -0.17 } }, note: 'Base rate, not a forecast.' },
    },
    correlation: { symbols: ['SPY', 'TLT'], d63: [[1, -0.2], [-0.2, 1]], d252: [[1, 0.1], [0.1, 1]] },
    coverage: { requested: 7, loaded: 6, missing: ['ARGT'], insufficient: ['QTUM'], stale: [] },
  };
}

const ready = (analysis = payload(), extra = {}) => ({ kind: 'intermarket', running: false, refresh: { state: 'complete', detail: { failed: [] } },
  computedAt: '2026-12-24T23:00:00Z', asOf: analysis.asOf, analysis, ...extra });

function fixture(t) {
  const dom = new JSDOM('<head></head><body><main></main></body>', { url: 'http://localhost' });
  const previous = globalThis.document;
  globalThis.document = dom.window.document;
  t.after(() => {
    if (previous === undefined) delete globalThis.document;
    else globalThis.document = previous;
    dom.window.close();
  });
  return dom.window;
}

function environment(window, api, extra = {}) {
  const toasts = []; const patches = [];
  const env = { main: window.document.querySelector('main'), state: {}, params: {}, isActive: () => true, toast: (message) => toasts.push(message),
    replaceParams: (patch) => patches.push(patch), api, ...extra };
  return { env, toasts, patches };
}

const flush = async () => { for (let index = 0; index < 5; index++) await new Promise((resolve) => setImmediate(resolve)); };
const click = (window, element) => element.dispatchEvent(new window.MouseEvent('click', { bubbles: true }));
const tab = (window, main, key) => click(window, main.querySelector(`[data-action="im-tab"][data-value="${key}"]`));
const symbols = (main) => [...main.querySelectorAll('[data-im-row]')].map((node) => node.dataset.imRow);

test('renders the regime strip, decision panel, groups and ranked snapshot rows, and escapes text', async (t) => {
  const window = fixture(t);
  const { render } = await import('../frontend/intermarket.js');
  const calls = [];
  const { env, patches } = environment(window, async (path, options) => { calls.push([path, options]); return ready(); });
  await render(env);
  const { main } = env;
  assert.deepEqual(calls.map(([path, options]) => [path, options.plain]), [['intermarket', true]]);
  assert.equal(window.document.head.querySelectorAll('[data-intermarket-styles]').length, 1);
  assert.match(window.document.head.querySelector('[data-intermarket-styles]').href, /intermarket\.css$/);

  const regime = main.querySelector('.im-regime').textContent;
  assert.match(regime, /Risk appetite.*Canary posture.*Half risk.*Dual momentum.*SPY.*Stock-bond correlation.*-0\.08/s);
  assert.match(regime, /Recession.*best fit.*Pring stage.*Transition/s);
  assert.match(regime, /Defensive leadership.*Warning/s);
  assert.match(regime, /Macro regime is not loaded/);
  assert.match(main.querySelector('.im-trendboard').textContent, /SPY.*S&P 500.*3M -4%.*12M \+9%/s);
  assert.ok(main.querySelector('.im-gauge[role="img"]').getAttribute('aria-label').includes('Risk appetite'));

  const next = main.querySelector('[data-im-tab-panel]').textContent;
  assert.match(next, /Emerging leaders.*XLE.*Stretched.*Persistent leaders.*XLK.*Breakdowns.*TLT/s);
  assert.match(next, /What usually happened next.*Leading.*strong trend/s);
  assert.match(next, /biggest 3-month gap between a state and the average is \+0\.4%/);

  // Text from the payload is escaped everywhere it appears.
  assert.equal(main.querySelector('script'), null);
  assert.equal(main.querySelector('[data-im-tab-panel] b b'), null);
  assert.match(next, /<script>alert\(1\)<\/script> Energy/);

  tab(window, main, 'groups');
  assert.deepEqual(patches.at(-1), { tab: 'groups' });
  assert.equal(env.state.tab, 'groups');
  const cards = [...main.querySelectorAll('.im-groupcard')];
  assert.equal(cards.length, 2);
  assert.match(cards[0].textContent, /1.*US sectors.*3 ETFs.*80.*Leading.*Above 50D.*67%.*Leaders.*XLK.*XLE.*Laggards.*XLU/s);
  assert.match(main.textContent, /Industries by sector.*Technology/s);

  tab(window, main, 'snapshot');
  assert.deepEqual(symbols(main), ['XLK', 'XLE', 'XLU', 'TLT', 'QTUM']);
  const first = main.querySelector('[data-im-row="XLK"]');
  assert.match(first.textContent, /XLK.*Technology.*1.*91/s);
  assert.match(main.querySelector('[data-im-row="QTUM"]').textContent, /Insufficient history/);
  assert.match(main.querySelector('.im-grouprow').textContent, /US sectors.*3 shown.*group score 80/s);
  assert.match(main.querySelector('.im-bands').textContent, /Score.*Reward and risk.*Returns.*Trend.*Relative strength.*Entry timing.*Volatility and tail.*Correlation to SPY.*Flow/s);

  click(window, first.querySelector('[data-action="im-snap-expand"]'));
  assert.equal(first.querySelector('.im-expand').getAttribute('aria-expanded'), 'true');
  assert.match(first.nextElementSibling.textContent, /Rotation, last 10 weeks.*Base rate for its state.*120 past cases/s);
  assert.equal(first.nextElementSibling.querySelector('a').getAttribute('href'), 'https://www.tradingview.com/chart/?symbol=XLK');
  assert.deepEqual(env.state.snap.expanded, ['XLK']);

  for (const key of ['rotation', 'heatmap', 'momentum', 'ratios', 'correlation']) {
    tab(window, main, key);
    assert.ok(main.querySelector('[data-im-tab-panel] h2'), `${key} renders a heading`);
  }
  tab(window, main, 'rotation');
  assert.equal(main.querySelectorAll('.im-rrg-point').length, 3);
  assert.match(main.querySelector('.im-rrg').getAttribute('aria-label'), /Sectors vs SPY/);
  main.querySelector('[data-im-rrg="XLK"]').dispatchEvent(new window.FocusEvent('focusin', { bubbles: true }));
  assert.match(main.querySelector('[data-im-rrg-detail]').textContent, /XLK.*Technology.*Leading.*RS-Ratio/s);
  click(window, main.querySelector('[data-action="im-rrg-group"][data-value="groups"]'));
  assert.equal(main.querySelectorAll('.im-rrg-point').length, 2);
  assert.deepEqual(patches.at(-1), { group: 'groups' });

  tab(window, main, 'ratios');
  assert.match(main.querySelector('.im-ratio-on').textContent, /XLY \/ XLP.*Risk-on signal.*Risk appetite <b>rising<\/b>/s);
  assert.match(main.querySelector('.im-ratio-off').textContent, /XLU \/ SPY.*Risk-off signal/s);
  click(window, main.querySelector('[data-action="im-ratio-filter"][data-value="context"]'));
  assert.deepEqual([...main.querySelectorAll('.im-ratio b')].map((node) => node.textContent), ['TIP / IEF']);

  assert.match(main.querySelector('.im-footer').textContent, /6 of 7 ETFs loaded.*Missing: ARGT.*Insufficient history: QTUM.*EODHD end-of-day, dividend-adjusted/s);
});

test('snapshot sorting, filtering, presets and focus links re-render the table', async (t) => {
  const window = fixture(t);
  const { render } = await import('../frontend/intermarket.js');
  const { env } = environment(window, async () => ready(), { params: { tab: 'snapshot' } });
  await render(env);
  const { main } = env;
  const sortBy = (key) => click(window, main.querySelector(`[data-action="im-snap-sort"][data-value="${key}"]`));
  const set = (name, update, type = 'input') => {
    const control = main.querySelector(`[data-im-input="${name}"]`);
    update(control);
    control.dispatchEvent(new window.Event(type, { bubbles: true }));
  };
  const table = main.querySelector('[data-im-table]');
  set('snap-grouped', (control) => { control.checked = false; }, 'change');
  assert.deepEqual(symbols(main), ['XLK', 'XLE', 'XLU', 'TLT', 'QTUM']);
  sortBy('r3m');
  assert.deepEqual(symbols(main), ['XLK', 'XLE', 'XLU', 'TLT', 'QTUM']);
  assert.equal(main.querySelector('[data-action="im-snap-sort"][data-value="r3m"]').closest('th').getAttribute('aria-sort'), 'descending');
  sortBy('r3m');
  assert.deepEqual(symbols(main), ['TLT', 'XLU', 'XLE', 'XLK', 'QTUM'], 'ascending keeps missing values last');
  assert.equal(document.activeElement.dataset.value, 'r3m');

  set('snap-dup', (control) => { control.checked = false; }, 'change');
  assert.ok(symbols(main).includes('EDV'));
  assert.match(main.querySelector('[data-im-row="EDV"]').textContent, /dup of TLT/);

  const search = main.querySelector('[data-im-input="snap-query"]');
  set('snap-query', (control) => { control.value = 'treas'; });
  assert.deepEqual(symbols(main).sort(), ['EDV', 'TLT']);
  assert.equal(main.querySelector('[data-im-input="snap-query"]'), search, 'controls are not re-rendered while typing');
  assert.equal(main.querySelector('[data-im-table]'), table);

  set('snap-query', (control) => { control.value = ''; });
  set('snap-group', (control) => { control.value = 'sector'; }, 'change');
  assert.deepEqual(symbols(main).sort(), ['XLE', 'XLK', 'XLU']);
  set('snap-group', (control) => { control.value = 'theme'; }, 'change');
  assert.deepEqual(symbols(main), ['QTUM']);
  set('snap-query', (control) => { control.value = 'zzz'; });
  assert.match(table.textContent, /No ETFs match these filters/);

  click(window, main.querySelector('[data-action="im-snap-preset"][data-value="risk"]'));
  assert.equal(env.state.snap.preset, 'risk');
  assert.match(main.querySelector('.im-snapshot thead').textContent, /YZ vol.*Corr 3M/s);
  assert.doesNotMatch(main.querySelector('.im-snapshot thead').textContent, /YTD/);

  // Heatmap sorts by its own column headers and keeps the group filter.
  tab(window, main, 'heatmap');
  const heatRows = () => [...main.querySelectorAll('.im-heatmap tbody th b')].map((node) => node.textContent);
  assert.deepEqual(heatRows(), ['XLK', 'XLE', 'XLU']);
  click(window, main.querySelector('[data-action="im-heat-sort"][data-value="r3m"]'));
  assert.deepEqual(heatRows(), ['XLU', 'XLE', 'XLK']);

  // Picks on the decision panel jump to the snapshot row with details open.
  tab(window, main, "next");
  click(window, main.querySelector('[data-action="im-focus"][data-value="TLT"]'));
  assert.equal(env.state.tab, 'snapshot');
  assert.deepEqual(symbols(main).sort(), ['EDV', 'TLT'].filter((symbol) => symbol === 'TLT'));
  assert.equal(main.querySelector('[data-im-row="TLT"] .im-expand').getAttribute('aria-expanded'), 'true');
  assert.ok(main.querySelector('.im-detail'));
});

test('first load shows a waiting message and polls until the analysis arrives', async (t) => {
  const window = fixture(t);
  t.mock.timers.enable({ apis: ['setTimeout'] });
  const { render } = await import('../frontend/intermarket.js');
  const responses = [
    { kind: 'intermarket', running: true, refresh: { state: 'running', startedAt: '2026-12-26T10:00:00Z' }, computedAt: null, asOf: null, analysis: null },
    { kind: 'intermarket', running: true, refresh: { state: 'running', startedAt: '2026-12-26T10:00:00Z' }, computedAt: null, asOf: null, analysis: null },
    ready(),
  ];
  let calls = 0;
  const { env } = environment(window, async (path) => { assert.equal(path, 'intermarket'); return responses[Math.min(calls++, responses.length - 1)]; });
  await render(env);
  const { main } = env;
  assert.equal(calls, 1);
  assert.match(main.textContent, /Loading ETF history for the first time.*20 to 60 seconds/s);
  assert.ok(main.querySelector('[data-action="im-refresh"]').disabled, 'refresh is disabled while loading');
  t.mock.timers.tick(3000);
  await flush();
  assert.equal(calls, 2);
  assert.match(main.textContent, /first time/);
  t.mock.timers.tick(3000);
  await flush();
  assert.equal(calls, 3);
  assert.ok(main.querySelector('.im-regime'));
  assert.equal(main.querySelector('[data-action="im-refresh"]').disabled, false);
  t.mock.timers.tick(9000);
  await flush();
  assert.equal(calls, 3, 'polling stops once the refresh finishes');
});

test('polling stops when the view is no longer active', async (t) => {
  const window = fixture(t);
  t.mock.timers.enable({ apis: ['setTimeout'] });
  const { render } = await import('../frontend/intermarket.js');
  let calls = 0; let active = true;
  const { env } = environment(window, async () => { calls++; return { kind: 'intermarket', running: true, refresh: { state: 'running' }, analysis: null }; },
    { isActive: () => active });
  await render(env);
  active = false;
  t.mock.timers.tick(6000);
  await flush();
  assert.equal(calls, 1);
});

test('clicking Refresh POSTs intermarket/refresh and polls the running refresh', async (t) => {
  const window = fixture(t);
  t.mock.timers.enable({ apis: ['setTimeout'] });
  const { render } = await import('../frontend/intermarket.js');
  const calls = [];
  const updated = payload(); updated.asOf = '2026-12-26';
  const { env } = environment(window, async (path, options) => {
    calls.push([path, options.method || 'GET', options.body, options.plain]);
    if (path === 'intermarket/refresh') return ready(payload(), { running: true, refresh: { state: 'running' } });
    return calls.length > 2 ? ready(updated, { computedAt: '2026-12-26T23:00:00Z', asOf: '2026-12-26' }) : ready();
  }, { params: { tab: 'ratios' } });
  await render(env);
  const { main } = env;
  click(window, main.querySelector('[data-action="im-refresh"]'));
  await flush();
  assert.deepEqual(calls[1], ['intermarket/refresh', 'POST', {}, true]);
  assert.match(main.textContent, /Refreshing ETF prices/);
  assert.ok(main.querySelector('[data-action="im-refresh"]').disabled);
  assert.equal(env.state.tab, 'ratios');
  t.mock.timers.tick(3000);
  await flush();
  assert.equal(calls[2][0], 'intermarket');
  assert.match(main.querySelector('.im-asof').textContent, /Dec 26, 2026/);
  assert.ok(main.querySelector('.im-ratios'), 'the selected tab survives the repaint');
  assert.doesNotMatch(main.textContent, /Refreshing ETF prices/);
});

test('a failed refresh shows the error, and a failed first load can be retried', async (t) => {
  const window = fixture(t);
  const { render } = await import('../frontend/intermarket.js');
  let failLoad = true;
  const { env, toasts } = environment(window, async (path) => {
    if (path === 'intermarket/refresh') throw Object.assign(new Error('Set EODHD_API_KEY to load ETF prices'), { status: 409 });
    if (failLoad) throw new Error('Service <offline>');
    return { kind: 'intermarket', running: false, refresh: null, computedAt: null, asOf: null, analysis: null };
  });
  await render(env);
  const { main } = env;
  assert.match(main.querySelector('.notice.error').textContent, /could not be loaded.*Service <offline>/s);
  assert.equal(main.querySelector('offline'), null);
  failLoad = false;
  click(window, main.querySelector('[data-action="im-retry"]'));
  await flush();
  assert.equal(main.querySelector('.notice.error'), null);
  assert.match(main.textContent, /No intermarket analysis yet/);

  click(window, main.querySelector('[data-im-body] [data-action="im-refresh"]'));
  await flush();
  const error = main.querySelector('[data-im-status] .notice.error');
  assert.match(error.textContent, /Refresh could not start.*Set EODHD_API_KEY to load ETF prices.*key is missing/s);
  assert.equal(error.getAttribute('role'), 'alert');
  assert.match(toasts[0], /EODHD_API_KEY/);
  assert.equal(main.querySelector('[data-action="im-refresh"]').disabled, false);
});

test('a failed background refresh keeps the old analysis and names the failure', async (t) => {
  const window = fixture(t);
  const { render } = await import('../frontend/intermarket.js');
  const { env } = environment(window, async () => ready(payload(), { refresh: { state: 'failed', detail: { error: 'Provider <timeout>' } } }));
  await render(env);
  assert.match(env.main.querySelector('[data-im-status]').textContent, /The last refresh failed.*Provider <timeout>.*previous analysis/s);
  assert.ok(env.main.querySelector('.im-regime'));
});

test('pure helpers: color scale, rank history, RRG domain and sorting', async () => {
  const { divergingColor, symmetricLimit, rankHistory, rrgDomain, sortRows, filterRows } = await import('../frontend/intermarket.js');
  assert.equal(divergingColor(null, 1), 'transparent');
  assert.equal(divergingColor(1, 1), divergingColor(5, 1), 'values beyond the limit clamp');
  assert.notEqual(divergingColor(-0.5, 1), divergingColor(0.5, 1));
  assert.equal(symmetricLimit([0.01, -0.5, 0.02, 0.03], 0.5), 0.03);
  const ranks = rankHistory([{ symbol: 'A', scoreHistory: [90, 50] }, { symbol: 'B', scoreHistory: [10, 80] }]);
  assert.deepEqual(ranks.map(({ ranks: list, change }) => [list, change]), [[[1, 2], -1], [[2, 1], 1]]);
  const domain = rrgDomain([{ tail: [{ ratio: 103, momentum: 99 }, { ratio: 98, momentum: 100.5 }] }]);
  assert.ok(Math.abs(domain.dx - 3.36) < 1e-9);
  assert.equal(domain.dy, 1.12);
  const rows = [{ symbol: 'A', r1m: null }, { symbol: 'B', r1m: 0.1 }, { symbol: 'C', r1m: -0.1 }];
  assert.deepEqual(sortRows(rows, 'r1m', 'desc').map(({ symbol }) => symbol), ['B', 'C', 'A']);
  assert.deepEqual(sortRows(rows, 'r1m', 'asc').map(({ symbol }) => symbol), ['C', 'B', 'A']);
  assert.deepEqual(filterRows([{ symbol: 'EWJ', name: 'Japan', group: 'country', region: 'Developed' }, { symbol: 'X', name: 'Y', group: 'bond', duplicateOf: 'Z' }],
    { query: 'developed' }).map(({ symbol }) => symbol), ['EWJ']);
});

// ---------- risk lens ----------

const RISK_DEFAULTS = {
  pctOfHigh: 0.97, atrOffHigh: 1.1, daysSinceHigh: 5, rel3m: 0.02, rel6m: 0.03, alpha3m: 0.01, alpha6m: 0.02, residualMomentum: 0.5,
  downCorr: 0.7, corrShift: 0.1, beta: 1, upCapture: 1, downCapture: 1, volYZ: 0.18, volEwma: 0.17, volPct: 40, downsideVol: 0.12,
  cvar95: -0.025, ulcer: 0.03, maxDrawdown1y: -0.08, drawdown: -0.03, sortino6m: 1.2, rewardRisk: 3.1, stopRisk: 0.05,
  momentumScore: 70, strengthScore: 66, rewardScore: 68, riskScore: 40, rrQuadrant: 'favor', belowCash: false, avoidReasons: [],
};

function riskPayload() {
  const base = payload();
  const patch = {
    XLK: { rewardScore: 80, riskScore: 30, rrQuadrant: 'favor' },
    XLU: { rewardScore: 30, riskScore: 20, rrQuadrant: 'shelter', downCorr: 0.1, corr63: 0.3 },
    XLE: { rewardScore: 70, riskScore: 75, rrQuadrant: 'aggressive', volPct: 92, volYZ: 0.42, cvar95: -0.06 },
    TLT: { rewardScore: 20, riskScore: 85, rrQuadrant: 'avoid', pctOfHigh: 0.7, volYZ: 0.3, cvar95: -0.04, maxDrawdown1y: -0.3, belowCash: true,
      avoidReasons: ['Below a falling 200-day average', '<img src=x onerror=alert(1)> 30% below its 52-week high'] },
  };
  base.rows = base.rows.map((item) => item.insufficient || item.duplicateOf ? item : { ...item, ...RISK_DEFAULTS, ...patch[item.symbol] });
  base.rows.push(row('BIL', 'T-bills 1-3 month', 'bond', { ...RISK_DEFAULTS, rank: 6, score: 40, rewardScore: 73, riskScore: 4, rrQuadrant: 'cash', volYZ: 0.003, cvar95: -0.0002 }));
  base.groupSummary[0] = { ...base.groupSummary[0], riskScore: 43.1, rewardScore: 74.6, avoidCount: 1 };
  base.groupSummary[1] = { ...base.groupSummary[1], riskScore: 61.5, rewardScore: 22.2, avoidCount: 3 };
  base.whatsNext.avoid = [{ symbol: 'TLT', name: 'Treasuries <b>20+</b> year', group: 'bond', riskScore: 85, rewardScore: 20, rrQuadrant: 'avoid', pctOfHigh: 0.7,
    alpha6m: -0.12, trend: 0, reasons: base.rows.find(({ symbol }) => symbol === 'TLT').avoidReasons }];
  return base;
}

const riskSymbols = (main) => [...main.querySelectorAll('[data-im-risk-row]')].map((node) => node.dataset.imRiskRow);

test('Risk and reward tab: map, quadrant strip, avoid panel, table filters and sorting, all escaped', async (t) => {
  const window = fixture(t);
  const { render, TABS } = await import('../frontend/intermarket.js');
  assert.deepEqual(TABS.slice(0, 2).map(([key]) => key), ['next', 'risk']);
  const { env, patches } = environment(window, async () => ready(riskPayload()));
  await render(env);
  const { main } = env;
  tab(window, main, 'risk');
  assert.deepEqual(patches.at(-1), { tab: 'risk' });

  // Map: four labelled quadrants, one focusable point per ranked ETF, cash drawn as the hurdle.
  const map = main.querySelector('svg.im-rr');
  assert.ok(map);
  assert.match(map.getAttribute('aria-label'), /Reward score against risk score/);
  const quadLabels = [...map.querySelectorAll('.im-rr-qlabel')].map((node) => node.textContent);
  assert.deepEqual(quadLabels, ['Favor', 'Aggressive', 'Shelter', 'Avoid']);
  assert.equal(map.querySelectorAll('.im-rr-mid').length, 2, 'dashed lines at 50');
  const points = [...map.querySelectorAll('.im-rr-point')];
  assert.deepEqual(points.map((node) => node.dataset.imRr).sort(), ['TLT', 'XLE', 'XLK', 'XLU']);
  assert.ok(points.every((node) => node.getAttribute('tabindex') === '0' && node.getAttribute('aria-label')));
  assert.ok(map.querySelector('.im-rr-cash[data-im-rr="BIL"]'));
  assert.match(map.querySelector('.im-rr-cash').textContent, /Cash hurdle/);
  assert.ok(map.querySelector('.im-rr-point.im-red[data-im-rr="TLT"]'), 'avoid points are red');
  assert.ok(map.querySelectorAll('.im-rr-labels text').length >= 4, 'important points are labelled');

  main.querySelector('[data-im-rr="TLT"]').dispatchEvent(new window.FocusEvent('focusin', { bubbles: true }));
  const card = main.querySelector('[data-im-rr-detail]').textContent;
  assert.match(card, /TLT.*Avoid.*Reward 20.*Risk 85.*% of 52-week high.*70%.*Down-day corr.*Vol percentile.*CVaR 95%.*Max drawdown.*Martin ratio.*Below a falling 200-day average/s);
  assert.equal(main.querySelector('[data-im-rr-detail] img'), null);

  // Quadrant strip counts.
  const strip = main.querySelector('.im-rr-strip').textContent.replace(/\s+/g, ' ');
  assert.match(strip, /Favor 1.*Aggressive 1.*Shelter 1.*Avoid 1.*Cash 1/);

  // Avoid panel has every reason as a chip, escaped.
  const avoid = main.querySelector('.im-avoidcard');
  assert.match(avoid.textContent, /Avoid.*TLT.*Treasuries <b>20\+<\/b> year.*Risk.*85.*Reward.*20/s);
  assert.deepEqual([...avoid.querySelectorAll('.im-reason')].map((node) => node.textContent),
    ['Below a falling 200-day average', '<img src=x onerror=alert(1)> 30% below its 52-week high']);
  assert.match(avoid.textContent, /What the reasons mean/);
  assert.equal(main.querySelector('[data-im-tab-panel] img'), null);
  assert.equal(main.querySelector('[data-im-tab-panel] script'), null);
  assert.match(main.querySelector('.im-favorcard').textContent, /XLK/);

  // Table: riskiest first by default, banded columns.
  const head = main.querySelector('.im-risktable thead').textContent;
  assert.match(head, /Position.*Relative to SPY.*Correlation to SPY.*Volatility.*Tail and drawdown.*Reward\/risk.*Scores/s);
  assert.match(head, /% of high.*Rel 3M.*Rel 6M.*Alpha 6M.*Qtr.*Semi.*Year.*Down-day.*YZ vol.*Vol pctl.*CVaR 95%.*Ulcer.*Max DD 1Y.*Martin.*Stop risk.*Risk/s);
  assert.deepEqual(riskSymbols(main), ['TLT', 'XLE', 'XLK', 'XLU', 'BIL']);
  assert.match(main.querySelector('[data-im-risk-row="XLE"]').textContent, /<script>alert\(1\)<\/script> Energy/);
  assert.match(main.querySelector('[data-im-risk-row="XLU"]').textContent, /Diversifier/);
  assert.match(main.querySelector('[data-im-risk-row="XLE"]').textContent, /High/, 'a high volatility regime is named in text');
  assert.match(main.querySelector('[data-im-risk-row="TLT"]').textContent, /Below cash/);

  click(window, main.querySelector('[data-action="im-risk-order"][data-value="safe"]'));
  assert.deepEqual(riskSymbols(main), ['BIL', 'XLU', 'XLK', 'XLE', 'TLT']);
  click(window, main.querySelector('[data-action="im-risk-sort"][data-value="riskScore"]'));
  assert.deepEqual(riskSymbols(main), ['TLT', 'XLE', 'XLK', 'XLU', 'BIL'], 'header click flips the riskScore sort');
  assert.equal(main.querySelector('[data-action="im-risk-sort"][data-value="riskScore"]').closest('th').getAttribute('aria-sort'), 'descending');
  click(window, main.querySelector('[data-action="im-risk-sort"][data-value="cvar95"]'));
  assert.deepEqual(riskSymbols(main).slice(0, 2), ['BIL', 'XLK'], 'CVaR sorts by its value');

  // Quadrant filter narrows the table and toggles off on a second click.
  click(window, main.querySelector('.im-rr-strip [data-action="im-rr-quad"][data-value="avoid"]'));
  assert.deepEqual(riskSymbols(main), ['TLT']);
  assert.equal(main.querySelector('.im-rr-strip [data-value="avoid"]').getAttribute('aria-pressed'), 'true');
  click(window, main.querySelector('.im-rr-strip [data-action="im-rr-quad"][data-value="avoid"]'));
  assert.equal(riskSymbols(main).length, 5);

  // Search and group filters.
  const query = main.querySelector('[data-im-input="risk-query"]');
  query.value = 'tech';
  query.dispatchEvent(new window.Event('input', { bubbles: true }));
  assert.deepEqual(riskSymbols(main), ['XLK']);
  assert.equal(main.querySelector('[data-im-input="risk-query"]'), query, 'search box survives typing');
  query.value = '';
  query.dispatchEvent(new window.Event('input', { bubbles: true }));
  click(window, main.querySelector('[data-action="im-rr-group"][data-value="bond"]'));
  assert.deepEqual(riskSymbols(main).sort(), ['BIL', 'TLT']);
  assert.deepEqual([...main.querySelectorAll('svg.im-rr .im-rr-point')].map((node) => node.dataset.imRr), ['TLT']);

  // Group risk bars.
  const groupBars = main.querySelector('.im-grouprisk').textContent;
  assert.match(groupBars, /US sectors.*75.*43.*1 to avoid.*Bonds.*22.*62.*3 to avoid/s);

  // Every new heading carries a plain-language tooltip.
  assert.ok(main.querySelectorAll('.im-risktable thead .help-tip').length >= 18);
});

test('risk fields reach What next, Groups and Snapshot', async (t) => {
  const window = fixture(t);
  const { render } = await import('../frontend/intermarket.js');
  const { env } = environment(window, async () => ready(riskPayload()));
  await render(env);
  const { main } = env;
  const next = main.querySelector('[data-im-tab-panel]');
  assert.match(next.querySelector('.im-reading').textContent, /Reward vs risk.*1 favor.*1 aggressive.*1 shelter.*1 avoid.*Avoid first: TLT/s);
  const card = next.querySelector('.im-pickgrid .im-avoidcard');
  assert.ok(card, 'Avoid card sits with the buy-side lists');
  assert.equal(card.querySelectorAll('.im-reason').length, 2);
  click(window, next.querySelector('[data-action="im-tab"][data-value="risk"]'));
  assert.equal(env.state.tab, 'risk');

  tab(window, main, 'groups');
  assert.match(main.querySelector('.im-groupcard').textContent, /Reward score.*75.*Risk score.*43.*1 to avoid/s);

  tab(window, main, 'snapshot');
  assert.match(main.querySelector('.im-bands').textContent, /Score.*Reward and risk/s);
  assert.match(main.querySelector('[data-im-row="TLT"]').textContent, /Avoid/);
  click(window, main.querySelector('[data-action="im-snap-preset"][data-value="risk"]'));
  const head = main.querySelector('.im-snapshot thead').textContent;
  assert.match(head, /Risk.*% of high.*Rel 3M.*Rel 6M.*YZ vol.*Vol pctl.*CVaR 95%.*Ulcer.*Max DD 1Y.*Martin.*Corr 3M.*Corr 6M.*Corr 1Y.*Down-day/s);
  assert.doesNotMatch(head, /Room back to the 52-week high/, 'old reward/risk meaning is gone');
  assert.match(head, /Martin ratio/);
  click(window, main.querySelector('[data-action="im-snap-expand"][data-value="TLT"]'));
  const detail = main.querySelector('.im-detail').textContent;
  assert.match(detail, /Reward and risk.*Avoid.*Trails T-bills.*Reward.*20.*Risk.*85.*Below a falling 200-day average/s);
  assert.equal(main.querySelector('.im-detail img'), null);
});

test('pure helpers: risk color scale and label placement', async () => {
  const { riskScale, riskColor, placeLabels, riskRows } = await import('../frontend/intermarket.js');
  const scale = riskScale([0.1, 0.2, 0.3, 0.4, 0.5, 0.6, 0.7, 0.8, 0.9, 1], 1);
  assert.equal(riskColor(null, scale), 'transparent');
  assert.equal(riskColor(0.01, scale), riskColor(0.1, scale), 'below the low end stays neutral');
  assert.notEqual(riskColor(0.9, scale), riskColor(0.1, scale));
  assert.match(riskColor(1, scale), /^rgb\(148, 50, 64\)$/, 'riskiest end is red, never green');
  const tails = riskScale([-0.01, -0.02, -0.03, -0.04, -0.05], -1);
  assert.equal(riskColor(-0.05, tails), 'rgb(148, 50, 64)', 'more negative tail loss is riskier');
  const placed = placeLabels([{ id: 'A', x: 100, y: 100, text: 'AAA', priority: 3 }, { id: 'B', x: 102, y: 101, text: 'BBB', priority: 2 },
    { id: 'C', x: 300, y: 300, text: 'CCC', priority: 1 }], { max: 2, bounds: [0, 0, 400, 400] });
  assert.deepEqual([...placed.keys()].sort(), ['A', 'B']);
  const [a, b] = [placed.get('A'), placed.get('B')];
  assert.ok(Math.abs(a.y - b.y) >= 10 || a.anchor !== b.anchor, 'close labels do not overlap');
  const rows = [{ symbol: 'A', group: 'industry', rrQuadrant: 'avoid' }, { symbol: 'B', group: 'sector', rrQuadrant: 'avoid' },
    { symbol: 'C', group: 'sector', rrQuadrant: 'favor' }, { symbol: 'D', group: 'sector', duplicateOf: 'C' }];
  assert.deepEqual(riskRows(rows, { group: 'core' }).map(({ symbol }) => symbol), ['B', 'C']);
  assert.deepEqual(riskRows(rows, { group: 'all', quad: 'avoid' }).map(({ symbol }) => symbol), ['A', 'B']);
});
