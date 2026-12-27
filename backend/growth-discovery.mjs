const finite = Number.isFinite;

export const GROWTH_FIELDS = [
  'securityId', 'symbol', 'name', 'type', 'sector', 'industry', 'traded', 'close', 'adv_20d',
  'rsPercentile', 'velocity4w', 'return_21d', 'distance_high_252d', 'rvol_20d',
  'industryRS', 'base_status', 'base_depth_pct',
];

const rules = [
  { field: 'traded', label: 'Traded on the selected session', operator: 'eq', threshold: true, unit: 'boolean', gate: true },
  { field: 'close', label: 'Closing price', operator: 'gte', threshold: 10, unit: 'USD', gate: true },
  { field: 'adv_20d', label: '20-session average dollar volume', operator: 'gte', threshold: 5_000_000, unit: 'USD', gate: true },
  { field: 'rsPercentile', label: 'Relative strength percentile', operator: 'gte', threshold: 85, unit: 'percent', weight: 40 },
  { field: 'velocity4w', label: 'Four-week change in relative strength percentile', operator: 'gte', threshold: 5, unit: 'percentile points', weight: 25 },
  { field: 'return_21d', label: '21-session price return', operator: 'gt', threshold: 0, unit: 'fraction', weight: 15 },
  { field: 'percentOfHigh', label: 'Close as percentage of 252-session high', operator: 'gte', threshold: 85, unit: 'percent', weight: 20 },
];

const methodology = {
  id: 'growth-discovery', version: 1, checks: rules,
  ranking: 'Technical score is the weighted sum of passed leadership checks, out of 100. It is unavailable if any leadership check is missing. Ties use relative strength, then permanent security ID.',
  eligibility: 'A candidate passes every check. Review means all data is present, liquidity and price pass, relative strength is at least 80, and at least two leadership checks pass. A hard gate failure excludes a stock regardless of other data. Other stocks with missing checks are incomplete.',
  fundamentals: 'The prepared warehouse does not provide earnings or sales growth for this screen. Verify the latest report, comparable prior-year periods and upcoming earnings date before treating any candidate as a growth stock.',
};

const fundamentalEvidence = {
  state: 'unavailable', revenueYoY: null, epsYoY: null,
  reason: 'Dated reported revenue and earnings per share are unavailable in this prepared data source.',
};

function evaluate(stock) {
  const fields = Object.fromEntries(GROWTH_FIELDS.map((key) => [key, stock[key] ?? null]));
  const row = { ...fields, percentOfHigh: finite(stock.distance_high_252d) ? 100 * (1 + stock.distance_high_252d) : null,
    relativeVolume: finite(stock.rvol_20d) ? stock.rvol_20d : null };
  const checks = rules.map(({ field, operator, threshold }) => {
    const value = row[field];
    const known = operator === 'eq' ? typeof value === 'boolean' : finite(value);
    const passes = operator === 'eq' ? value === threshold : operator === 'gt' ? value > threshold : value >= threshold;
    return { field, value, state: known ? passes ? 'pass' : 'fail' : 'missing' };
  });
  const failedGate = rules.some(({ gate }, index) => gate && checks[index].state === 'fail');
  const leadership = rules.filter(({ weight }) => weight).map((rule) => ({ ...rule, check: checks.find(({ field }) => field === rule.field) }));
  const passed = leadership.filter(({ check }) => check.state === 'pass');
  const score = leadership.some(({ check }) => check.state === 'missing') ? null
    : passed.reduce((total, { weight }) => total + weight, 0);
  let status = 'excluded';
  if (!failedGate && checks.some(({ state }) => state === 'missing')) status = 'incomplete';
  if (checks.every(({ state }) => state === 'pass')) status = 'candidate';
  else if (!failedGate && status !== 'incomplete' && row.rsPercentile >= 80 && passed.length >= 2) status = 'review';
  return { ...row, status, checks, score, fundamentals: fundamentalEvidence };
}

const statusOrder = ['candidate', 'review', 'incomplete', 'excluded'];
const comparableValue = (value) => finite(value) ? value : -1;
const compare = (a, b) => statusOrder.indexOf(a.status) - statusOrder.indexOf(b.status)
  || comparableValue(b.score) - comparableValue(a.score)
  || comparableValue(b.rsPercentile) - comparableValue(a.rsPercentile)
  || a.securityId.localeCompare(b.securityId);

export function buildGrowthDiscovery(snapshot, input, { velocityAvailable }) {
  const stocks = snapshot.stocks.map(evaluate).sort(compare);
  const counts = Object.fromEntries(statusOrder.map((status) => [status, 0]));
  const missingByField = Object.fromEntries(rules.map(({ field }) => [field, 0]));
  for (const row of stocks) {
    counts[row.status]++;
    for (const check of row.checks) if (check.state === 'missing') missingByField[check.field]++;
  }
  const { view = 'candidates' } = input;
  const items = view === 'all' ? stocks : stocks.filter(({ status }) => status === (view === 'candidates' ? 'candidate' : view));
  const metricSummary = Object.fromEntries(['above_50d', 'above_200d', 'positive_21d'].map((key) => [key, snapshot.breadth?.[key] ?? null]));
  const screen = { ...counts, evaluated: stocks.length, view };
  const briefing = `${counts.candidate} technical candidates, ${counts.review} near matches and ${counts.incomplete} stocks that could not be classified with the available evidence. Earnings and sales growth require separate verification.`;
  return {
    state: !stocks.length ? 'empty' : counts.incomplete ? 'partial' : 'ready', items,
    coverage: { ...snapshot.coverage, sourceDataVersion: snapshot.sourceDataVersion ?? snapshot.dataVersion ?? null,
      missingByField, velocityAvailable, fundamentalCoverage: 'unavailable',
      warnings: [...(snapshot.coverage?.warnings ?? []),
        ...(!velocityAvailable ? ['The velocity snapshot is unavailable for the selected session. A base snapshot was used.'] : [])] },
    data: { methodology, screen, briefing, marketBreadth: metricSummary,
      leadingCandidates: stocks.filter(({ status }) => status === 'candidate').slice(0, 5).map(({ securityId, symbol, score }) => ({ securityId, symbol, score })),
      followUp: [
        { task: 'Inspect the base, recent return and participation', tool: 'read_stock', fields: ['base_status', 'base_depth_pct', 'return_21d', 'rvol_20d'] },
        { task: 'Review price and rank history for the same security and analysis context', tool: 'read_stock_history', series: ['prices', 'ranks'] },
        { task: 'Verify year-over-year sales and earnings growth and the filing dates in company reports', source: 'Issuer filings' },
      ] },
  };
}
