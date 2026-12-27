// Research (MCP and HTTP tool) access to the Macro Regime and Intermarket Analysis results.
// Macro inputs come from FRED and stay in memory only, per FRED's terms; a missing result is refreshed on demand.

export const MACRO_SECTIONS = ['summary', 'recession', 'quadrant', 'cycle', 'conditions', 'outlook', 'lights', 'chart', 'sources'];
export const MACRO_CHARTS = ['spread10y3m', 'spread10y2y', 'baa', 'highYield', 'nfci', 'claims4w', 'unemployment', 'unemployment12m',
  'netLiquidity', 'growthImpulse', 'inflationImpulse', 'coreCpiYoY', 'cpiYoY', 'breakeven10y', 'realYield10y', 'fedFunds'];
export const LIGHT_GROUPS = ['Leading', 'Labor', 'Coincident', 'Credit', 'Inflation', 'Liquidity'];
export const INTERMARKET_SECTIONS = ['summary', 'etfs', 'risk', 'groups', 'ratios', 'regime', 'whats_next', 'correlation', 'etf_history'];
export const ETF_SORT_FIELDS = ['rank', 'score', 'scoreChange4w', 'scoreChange13w', 'r1d', 'r1w', 'r1m', 'r3m', 'r6m', 'r12m', 'ytd', 'blend',
  'k13612', 'ex1m', 'ex3m', 'ex6m', 'trend', 'vs50', 'vs200', 'offHigh', 'mansfield', 'vol20', 'riskAdj', 'corr63', 'beta', 'extended',
  'cmf', 'rewardRisk', 'dollarVolume', 'pctOfHigh', 'atrOffHigh', 'rel3m', 'rel6m', 'alpha3m', 'alpha6m', 'residualMomentum', 'corr126',
  'corr252', 'downCorr', 'corrShift', 'volYZ', 'volEwma', 'volPct', 'downsideVol', 'cvar95', 'ulcer', 'maxDrawdown1y', 'drawdown',
  'sortino6m', 'stopRisk', 'momentumScore', 'strengthScore', 'rewardScore', 'riskScore'];
const RISK_FIELDS = ['rrQuadrant', 'rewardScore', 'riskScore', 'momentumScore', 'strengthScore', 'pctOfHigh', 'atrOffHigh', 'rel3m', 'rel6m',
  'alpha6m', 'corr63', 'corr126', 'corr252', 'downCorr', 'beta', 'volYZ', 'volPct', 'cvar95', 'ulcer', 'maxDrawdown1y', 'rewardRisk', 'stopRisk', 'avoidReasons'];

const MACRO_SOURCE = 'FRED (Federal Reserve Bank of St. Louis) and Federal Reserve Board; held in memory, not stored';
const IM_SOURCE = 'EODHD end-of-day, dividend-adjusted ETF prices';
const DEFAULT_ETF_FIELDS = ['rank', 'score', 'scoreChange4w', 'r1m', 'r3m', 'r6m', 'r12m', 'rel3m', 'rel6m', 'trend', 'pctOfHigh', 'extended',
  'rrgQuadrant', 'rrQuadrant', 'rewardScore', 'riskScore'];
const ETF_HISTORY_KEYS = ['spark', 'scoreHistory', 'history', 'rrgTail'];

const omit = (value, keys) => value && Object.fromEntries(Object.entries(value).filter(([key]) => !keys.includes(key)));
const inRange = (date, { from, to }) => (!from || date >= from) && (!to || date <= to);
const series = (points = [], range) => points.map((point) => Array.isArray(point) ? { date: point[0], value: point[1] } : point)
  .filter(({ date }) => inRange(date, range));
const invalid = (message) => Object.assign(new Error(message), { status: 400 });

function paged(items, { offset = 0, limit = 100 }) {
  return { page: { offset, limit, total: items.length, nextOffset: offset + limit < items.length ? offset + limit : null },
    rows: items.slice(offset, offset + limit) };
}

function result(source, state, { coverage = {}, data, items, input = {} } = {}) {
  return { state, context: null, source, coverage, ...(items && paged(items, input)), ...(data && { data }) };
}

function freshness(read) {
  return { computedAt: read.computedAt ?? null, asOf: read.asOf ?? null, refresh: read.refresh ?? null, running: Boolean(read.running) };
}

async function load(marketContext, kind, waitMs) {
  if (!marketContext) return { analysis: null, reason: 'Macro and intermarket analysis are not configured for this workspace.' };
  let read = marketContext.read(kind);
  if (!read.analysis && (read.running || (kind === 'macro' && marketContext.canRefresh?.(kind)))) {
    let timer;
    const timeout = new Promise((resolve) => { timer = setTimeout(resolve, waitMs); });
    try { await Promise.race([marketContext.refresh(kind), timeout]); }
    catch { /* reported from the refresh state below */ }
    finally { clearTimeout(timer); }
    read = marketContext.read(kind);
  }
  if (read.analysis) return { analysis: read.analysis, read };
  const detail = read.refresh?.detail;
  const error = typeof detail === 'string' ? detail : detail?.error;
  return { analysis: null, read, reason: read.running ? 'The first refresh is still running; try again shortly.'
    : error ? `The last refresh failed: ${error}` : 'No analysis is available yet.' };
}

function macroSummary(a) {
  const { quadrant: q, recession: r, outlook: o } = a;
  return {
    asOf: a.asOf, generatedAt: a.generatedAt, headline: a.headline, missing: a.missing,
    outlook: { score: o?.score, posture: o?.posture, capped: o?.capped, baseRates: o?.baseRates },
    quadrant: omit(q, ['trail', 'history', 'growthInputs', 'inflationInputs', 'growthLatestInputs', 'inflationLatestInputs']),
    recession: omit(r, ['history', 'recessions', 'coincident']),
    cycle: { phase: a.cycle?.phase, monthsSinceRecession: a.cycle?.monthsSinceRecession },
    inventoryCycle: omit(a.inventoryCycle, ['history']),
    conditions: a.conditions, growthTrend: a.growthTrend, lightSummary: a.lightSummary,
    yieldCurve: a.yieldCurve && { date: a.yieldCurve.date, now: a.yieldCurve.now },
    sections: MACRO_SECTIONS, charts: MACRO_CHARTS,
  };
}

function macroSection(a, input) {
  const range = { from: input.from, to: input.to };
  switch (input.section ?? 'summary') {
    case 'summary': return { data: macroSummary(a) };
    case 'recession': return { data: omit(a.recession, ['history']), items: series(a.recession?.history, range) };
    case 'quadrant': return { data: { ...omit(a.quadrant, ['history']), evidence: a.evidence },
      items: a.quadrant?.history?.filter(({ date }) => inRange(date, range)) ?? [] };
    case 'cycle': return { data: { cycle: a.cycle, inventoryCycle: omit(a.inventoryCycle, ['history']) },
      items: series(a.inventoryCycle?.history, range) };
    case 'conditions': return { data: { conditions: a.conditions, growthTrend: a.growthTrend, yieldCurve: a.yieldCurve } };
    case 'outlook': return { data: omit(a.outlook, ['history']), items: series(a.outlook?.history, range) };
    case 'lights': {
      const status = { green: 1, amber: 0, red: -1 }[input.status];
      const items = (a.lights ?? []).filter((light) => (!input.group || light.group === input.group) && (status == null || light.status === status))
        .map((light) => input.includeHistory ? light : omit(light, ['strip', 'stripStart', 'spark', 'sparkStart']));
      return { data: { lightSummary: a.lightSummary, statusCodes: { 1: 'green', 0: 'amber', '-1': 'red' },
        note: "Unit '%' values are fractions unless the rule says otherwise. Strips hold one character per month (g/a/r/-) from stripStart." }, items };
    }
    case 'chart': {
      if (!input.chart) throw invalid(`chart is required for the chart section: one of ${MACRO_CHARTS.join(', ')}`);
      return { data: { chart: input.chart }, items: series(a.charts?.[input.chart], range) };
    }
    case 'sources': return { items: a.sources ?? [] };
    default: throw invalid('Unknown macro section');
  }
}

function etfRow(row, input) {
  const rrg = row.rrg ?? {};
  const full = { ...omit(row, ['rrg', 'baseRate']), rrgQuadrant: rrg.quadrant ?? null, rrgRatio: rrg.ratio ?? null, rrgMomentum: rrg.momentum ?? null,
    rrgHeading: rrg.heading ?? null, rrgNext: rrg.next ?? null, rrgTail: rrg.tail, baseRate: row.baseRate };
  const base = { symbol: row.symbol, name: row.name, group: row.group };
  if (input.fields?.length) return { ...base, ...Object.fromEntries(input.fields.map((field) => [field, full[field] ?? null])) };
  if (input.includeHistory) return full;
  return input.detail === 'full' ? omit(full, ETF_HISTORY_KEYS)
    : { ...base, ...(row.duplicateOf && { duplicateOf: row.duplicateOf }), ...Object.fromEntries(DEFAULT_ETF_FIELDS.map((field) => [field, full[field] ?? null])) };
}

function etfRows(a, input) {
  const wanted = input.symbols?.length ? new Set(input.symbols.map((symbol) => symbol.toUpperCase())) : null;
  const text = input.q?.toLowerCase();
  const sort = input.sort ?? 'rank';
  const direction = (input.direction ?? (sort === 'rank' ? 'asc' : 'desc')) === 'asc' ? 1 : -1;
  return (a.rows ?? [])
    .filter((row) => (wanted ? wanted.has(row.symbol) : input.includeDuplicates || !row.duplicateOf)
      && (!input.group || row.group === input.group)
      && (!text || `${row.symbol} ${row.name}`.toLowerCase().includes(text)))
    .sort((left, right) => {
      const l = left[sort], r = right[sort];
      if (l == null || r == null) return (l == null) - (r == null);
      return (l - r) * direction || left.symbol.localeCompare(right.symbol);
    })
    .map((row) => etfRow(row, input));
}

function intermarketSummary(a) {
  const ranked = (a.rows ?? []).filter((row) => !row.duplicateOf && row.score != null).sort((l, r) => r.score - l.score);
  const brief = (row) => ({ symbol: row.symbol, name: row.name, group: row.group, score: row.score, scoreChange4w: row.scoreChange4w,
    r3m: row.r3m, trend: row.trend, rrgQuadrant: row.rrg?.quadrant ?? null });
  return {
    asOf: a.asOf, generatedAt: a.generatedAt, benchmark: a.benchmark, riskAppetite: a.riskAppetite,
    regime: omit(a.regime, ['trendBoard']),
    groups: (a.groupSummary ?? []).map((group) => omit({ ...group, rrgQuadrant: group.rrg?.quadrant ?? null }, ['spark', 'rrg'])),
    leaders: ranked.slice(0, 10).map(brief), laggards: ranked.slice(-10).reverse().map(brief),
    whatsNext: omit(a.whatsNext, ['baseRates']), coverage: a.coverage,
    sections: INTERMARKET_SECTIONS, groupKeys: (a.groups ?? []).map(({ key }) => key), sortFields: ETF_SORT_FIELDS,
  };
}

function intermarketSection(a, input, marketContext) {
  switch (input.section ?? 'summary') {
    case 'summary': return { data: intermarketSummary(a) };
    case 'etfs': return { data: { benchmark: a.benchmark, groups: a.groups, note: 'Returns and excess returns are fractions. Rank 1 is strongest. Duplicates (duplicateOf) are not ranked.' },
      items: etfRows(a, input) };
    case 'risk': return {
      data: { avoid: a.whatsNext?.avoid ?? [], quadrants: { favor: 'reward 50+ and risk under 50', aggressive: 'reward 50+ and risk 50+',
        shelter: 'reward under 50 and risk under 50', avoid: 'reward under 50 and risk 50+', cash: 'T-bills, the reward hurdle' },
      note: 'Scores are 0-100 percentiles across ranked ETFs. Risk blends Yang-Zhang volatility, 95% CVaR, Ulcer index, volatility percentile, max drawdown, downside capture and beta. Reward averages momentum and strength; funds that trail T-bills over 6 and 12 months are capped below 50. rel3m/rel6m are log returns relative to SPY; alpha is beta-adjusted; rewardRisk is the Martin ratio (12-month log return / Ulcer index).' },
      items: etfRows(a, { sort: 'riskScore', direction: 'desc', ...input, fields: input.fields?.length ? input.fields : RISK_FIELDS }) };
    case 'groups': return { data: { industryBySector: a.industryBySector },
      items: (a.groupSummary ?? []).map((group) => input.includeHistory ? group
        : omit({ ...group, rrgQuadrant: group.rrg?.quadrant ?? null, rrgHeading: group.rrg?.heading ?? null }, ['spark', 'rrg'])) };
    case 'ratios': return { data: { riskAppetite: a.riskAppetite },
      items: (a.ratios ?? []).map((ratio) => input.includeHistory ? ratio : omit(ratio, ['spark'])) };
    case 'regime': return { data: { riskAppetite: a.riskAppetite, ...a.regime } };
    case 'whats_next': return { data: a.whatsNext ?? {} };
    case 'correlation': {
      const window = input.window ?? 63;
      return { data: { window, symbols: a.correlation?.symbols ?? [], matrix: a.correlation?.[`d${window}`] ?? [] } };
    }
    case 'etf_history': {
      const symbol = input.symbols?.length === 1 ? input.symbols[0].toUpperCase() : null;
      if (!symbol) throw invalid('etf_history needs exactly one symbol in symbols');
      const bars = (marketContext.store?.readBars(symbol) ?? []).filter(({ date }) => inRange(date, input))
        .map(({ date, open, high, low, close, adjClose, volume }) => ({ date, open, high, low, close, adjClose, volume }));
      return { data: { symbol, note: 'adjClose is split and dividend adjusted; use it for returns.' }, items: bars };
    }
    default: throw invalid('Unknown intermarket section');
  }
}

export function createContextResearch(marketContext, { waitMs = 45_000 } = {}) {
  async function answer(kind, source, input, section) {
    const { analysis, read, reason } = await load(marketContext, kind, waitMs);
    if (!analysis) return result(source, 'unavailable', { coverage: read ? freshness(read) : {}, data: { reason } });
    const { data, items } = section(analysis, input);
    return result(source, 'ready', { coverage: freshness(read), data, items, input });
  }
  return {
    macro: (input) => answer('macro', MACRO_SOURCE, input, macroSection),
    intermarket: (input) => answer('intermarket', IM_SOURCE, input, (a, value) => intermarketSection(a, value, marketContext)),
  };
}
