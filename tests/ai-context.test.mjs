import assert from 'node:assert/strict';
import test from 'node:test';
import { invokeResearchTool, toolManifest } from '../backend/ai-tools.mjs';
import { createResearchEngine } from '../backend/ai-research.mjs';
import { openDatabase } from '../backend/database.mjs';

const principal = { scopes: ['research:read'] };

const macro = {
  asOf: '2026-12-24', generatedAt: '2026-12-25T12:00:00Z', missing: [], headline: 'Overheat regime since 2026-09.',
  recession: { probability: 0.16, probit: 0.15, ebp: { date: '2026-11-01', value: 0.17 }, band: 'low', inversionMonths18: 0,
    nowChecks: [{ id: 'sahm', label: 'Sahm', value: 0.2, triggered: false, date: '2026-11-01' }], nowTriggered: 0, nowState: 'clear',
    coincident: [], history: [['2026-10-01', 0.14], ['2026-11-01', 0.15]], recessions: [{ start: '2020-02-01', end: '2020-04-01' }], method: 'probit' },
  quadrant: { key: 'overheat', label: 'Overheat', growth: 0.1, inflation: 0.6, raw: 'stagflation', sinceDate: '2026-09-01', summary: 'Both up.',
    favored: ['Energy'], avoid: ['Long bonds'], trail: [{ date: '2026-11-01', growth: 0.1, inflation: 0.6, raw: 'overheat', quadrant: 'overheat' }],
    history: [{ date: '2026-10-01', quadrant: 'overheat' }, { date: '2026-11-01', quadrant: 'overheat' }], growthInputs: [], inflationInputs: [] },
  evidence: { source: 'AQR' },
  cycle: { phase: 'late', checks: { late: [{ label: 'Flat curve', met: true }] }, phases: {} },
  inventoryCycle: { ordersLessInventory: 2, state: { key: 'peaking', label: 'Peaking', text: 'Gap narrowing.' }, history: [['2026-11-01', 2]] },
  conditions: { score: 0.3, parts: [], netLiquidity: { date: '2026-12-20', value: 5800, change13w: 40 } },
  growthTrend: { signal: 'invested', rule: 'rule' },
  outlook: { score: 57, posture: { key: 'risk-on', label: 'Risk on' }, capped: false, blocks: [{ id: 'trend', label: 'Trend', weight: 0.35, score: 0.8 }],
    history: [{ date: '2026-11-01', value: 50 }, { date: '2026-12-01', value: 57 }], baseRates: { bucket: 'high', note: 'n' } },
  lights: [
    { id: 'T10Y3M', name: 'Curve', group: 'Leading', value: 0.5, unit: 'pt', date: '2026-12-24', status: 1, rule: 'r', strip: 'ggg', stripStart: '2017-01', spark: [1, 2], sparkStart: '2022-01' },
    { id: 'ICSA', name: 'Claims', group: 'Labor', value: 230000, unit: '', date: '2026-12-20', status: -1, rule: 'r', strip: 'rrr', stripStart: '2017-01', spark: [3], sparkStart: '2022-01' },
  ],
  lightSummary: { green: 1, amber: 0, red: 1 },
  yieldCurve: { date: '2026-12-24', now: [{ tenor: '10Y', years: 10, value: 4.2 }] },
  charts: { spread10y3m: [['2026-10-01', 0.3], ['2026-11-01', 0.4], ['2026-12-01', 0.5]] },
  sources: [{ id: 'T10Y3M', name: 'Curve', group: 'Leading', freq: 'daily', lastDate: '2026-12-24', observations: 100, ageDays: 2 }],
};

const row = (symbol, group, score, extra = {}) => ({ symbol, name: `${symbol} fund`, group, score, rank: 100 - score, r3m: score / 1000, trend: 4,
  spark: [1, 2, 3], scoreHistory: [score], rrg: { quadrant: 'leading', ratio: 101, momentum: 100, tail: [{ date: '2026-12-19', ratio: 100, momentum: 100 }] }, ...extra });
const intermarket = {
  asOf: '2026-12-24', benchmark: 'SPY', groups: [{ key: 'sector', label: 'US sectors', order: 1 }],
  rows: [row('XLK', 'sector', 80), row('XLU', 'sector', 60), row('GLD', 'commodity', 40), row('IAU', 'commodity', 40, { duplicateOf: 'GLD' })],
  groupSummary: [{ key: 'sector', label: 'US sectors', score: 70, spark: [1], rrg: { quadrant: 'leading', tail: [] } }],
  industryBySector: [], ratios: [{ id: 'XLY:XLP', a: 'XLY', b: 'XLP', state: 'down', riskOn: 1, spark: [1, 2] }], riskAppetite: -40,
  regime: { canary: { posture: 'half' }, dualMomentum: { pick: 'SPY' } },
  whatsNext: { emerging: [{ symbol: 'XLK' }], fading: [], persistent: [], breakdowns: [], allocation: [], baseRates: { note: 'small' } },
  correlation: { symbols: ['SPY', 'TLT'], d63: [[1, -0.1], [-0.1, 1]], d252: [[1, 0.2], [0.2, 1]] },
  coverage: { requested: 4, loaded: 4, missing: [], insufficient: [], stale: [] },
};

function fakeContext({ macroAnalysis = macro, refreshable = true } = {}) {
  let macroNow = null;
  const calls = [];
  return {
    calls,
    read(kind) {
      const analysis = kind === 'macro' ? macroNow ?? (refreshable ? null : macroAnalysis) : intermarket;
      return { kind, running: false, refresh: { state: 'complete' }, computedAt: '2026-12-25T12:00:00Z', asOf: analysis?.asOf ?? null, analysis };
    },
    async refresh(kind) { calls.push(kind); if (kind === 'macro') macroNow = macroAnalysis; return { failed: [] }; },
    canRefresh: () => true,
    store: { readBars: (symbol) => symbol === 'XLK'
      ? [{ date: '2026-12-22', open: 1, high: 2, low: 1, close: 2, adjClose: 2, volume: 10 }, { date: '2026-12-23', open: 2, high: 3, low: 2, close: 3, adjClose: 3, volume: 11 }]
      : [] },
  };
}

const run = (context, name, input) => invokeResearchTool(createResearchEngine(openDatabase(':memory:'), { marketContext: context }), principal, name, input);

test('macro and intermarket tools are in the read-only research catalog', () => {
  const tools = toolManifest(principal);
  for (const name of ['macro_regime', 'intermarket_analysis']) {
    const tool = tools.find((entry) => entry.name === name);
    assert.ok(tool, name);
    assert.equal(tool.annotations.readOnlyHint, true);
  }
});

test('macro_regime refreshes on first use and returns the verdict summary', async () => {
  const context = fakeContext();
  const result = await run(context, 'macro_regime', {});
  assert.deepEqual(context.calls, ['macro']);
  assert.equal(result.state, 'ready');
  assert.equal(result.data.headline, macro.headline);
  assert.equal(result.data.outlook.score, 57);
  assert.equal(result.data.quadrant.label, 'Overheat');
  assert.equal(result.data.recession.probability, 0.16);
  assert.equal(result.data.lightSummary.red, 1);
  assert.equal(result.data.quadrant.history, undefined);
  assert.match(result.source, /FRED/);
});

test('macro_regime sections page history and filter lights and charts', async () => {
  const context = fakeContext({ refreshable: false });
  const chart = await run(context, 'macro_regime', { section: 'chart', chart: 'spread10y3m', from: '2026-11-01' });
  assert.deepEqual(chart.rows, [{ date: '2026-11-01', value: 0.4 }, { date: '2026-12-01', value: 0.5 }]);
  assert.equal(chart.page.total, 2);
  const lights = await run(context, 'macro_regime', { section: 'lights', status: 'red' });
  assert.deepEqual(lights.rows.map(({ id }) => id), ['ICSA']);
  assert.equal(lights.rows[0].strip, undefined);
  const withStrip = await run(context, 'macro_regime', { section: 'lights', includeHistory: true });
  assert.equal(withStrip.rows[0].strip, 'ggg');
  const recession = await run(context, 'macro_regime', { section: 'recession' });
  assert.deepEqual(recession.rows.at(-1), { date: '2026-11-01', value: 0.15 });
  assert.equal(recession.data.history, undefined);
  const outlook = await run(context, 'macro_regime', { section: 'outlook' });
  assert.equal(outlook.data.blocks[0].id, 'trend');
  assert.equal(outlook.rows.length, 2);
  await assert.rejects(run(context, 'macro_regime', { section: 'chart' }), /chart/);
});

test('macro_regime reports unavailable when no analysis can be produced', async () => {
  const context = { read: (kind) => ({ kind, running: false, refresh: { state: 'failed', detail: { error: 'offline' } }, analysis: null }),
    refresh: async () => { throw new Error('offline'); }, canRefresh: () => true, store: { readBars: () => [] } };
  const result = await run(context, 'macro_regime', {});
  assert.equal(result.state, 'unavailable');
  assert.match(result.data.reason, /offline/);
  const missing = await invokeResearchTool(createResearchEngine(openDatabase(':memory:')), principal, 'intermarket_analysis', {});
  assert.equal(missing.state, 'unavailable');
});

test('intermarket_analysis filters, sorts and trims ETF rows', async () => {
  const context = fakeContext();
  const summary = await run(context, 'intermarket_analysis', {});
  assert.equal(summary.data.riskAppetite, -40);
  assert.equal(summary.data.leaders[0].symbol, 'XLK');
  assert.match(summary.source, /EODHD/);
  const sectors = await run(context, 'intermarket_analysis', { section: 'etfs', group: 'sector', sort: 'score', direction: 'asc', fields: ['score', 'r3m'] });
  assert.deepEqual(sectors.rows, [{ symbol: 'XLU', name: 'XLU fund', group: 'sector', score: 60, r3m: 0.06 }, { symbol: 'XLK', name: 'XLK fund', group: 'sector', score: 80, r3m: 0.08 }]);
  const all = await run(context, 'intermarket_analysis', { section: 'etfs' });
  assert.deepEqual(all.rows.map(({ symbol }) => symbol), ['XLK', 'XLU', 'GLD']);
  assert.equal(all.rows[0].spark, undefined);
  const withDuplicates = await run(context, 'intermarket_analysis', { section: 'etfs', includeDuplicates: true, symbols: ['iau'], includeHistory: true });
  assert.deepEqual(withDuplicates.rows.map(({ symbol }) => symbol), ['IAU']);
  assert.deepEqual(withDuplicates.rows[0].spark, [1, 2, 3]);
  const risk = await run(context, 'intermarket_analysis', { section: 'risk' });
  assert.ok('riskScore' in risk.rows[0] && 'avoidReasons' in risk.rows[0]);
  assert.ok(Array.isArray(risk.data.avoid));
  const ratios = await run(context, 'intermarket_analysis', { section: 'ratios' });
  assert.equal(ratios.rows[0].id, 'XLY:XLP');
  assert.equal(ratios.rows[0].spark, undefined);
  const correlation = await run(context, 'intermarket_analysis', { section: 'correlation', window: 252 });
  assert.equal(correlation.data.matrix[0][1], 0.2);
  const history = await run(context, 'intermarket_analysis', { section: 'etf_history', symbols: ['XLK'], from: '2026-12-23' });
  assert.deepEqual(history.rows, [{ date: '2026-12-23', open: 2, high: 3, low: 2, close: 3, adjClose: 3, volume: 11 }]);
  await assert.rejects(run(context, 'intermarket_analysis', { section: 'etf_history' }), /symbol/);
});
