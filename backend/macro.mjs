// Macro regime analysis from public economic series (FRED, Federal Reserve Board).
// FRED terms forbid storing or caching its content, so inputs and results stay in process memory only.
import { mean, stdev, sma, yoy } from './series-math.mjs';

const fred = (id, name, group, freq, extra = {}) => ({ id, name, group, freq, source: 'fred', ...extra });

export const MACRO_SERIES = [
  // Rates and the yield curve
  fred('T10Y3M', '10-year minus 3-month Treasury', 'rates', 'daily', { start: '1982-01-01' }),
  fred('T10Y2Y', '10-year minus 2-year Treasury', 'rates', 'daily', { start: '1990-01-01' }),
  ...['DGS1MO', 'DGS3MO', 'DGS6MO', 'DGS1', 'DGS2', 'DGS5', 'DGS10', 'DGS30'].map((id) => fred(id, `${id.slice(3)} Treasury yield`, 'curve', 'daily', { start: '2023-01-01' })),
  fred('DFII10', '10-year real yield (TIPS)', 'rates', 'daily', { start: '2003-01-01' }),
  fred('T10YIE', '10-year breakeven inflation', 'inflation', 'daily', { start: '2003-01-01' }),
  fred('T5YIFR', '5y5y forward inflation expectation', 'inflation', 'daily', { start: '2003-01-01' }),
  fred('DFF', 'Effective fed funds rate', 'rates', 'daily', { start: '2000-01-01' }),
  // Labor
  fred('SAHMREALTIME', 'Sahm rule (real-time)', 'labor', 'monthly'),
  fred('UNRATE', 'Unemployment rate', 'labor', 'monthly', { start: '1990-01-01' }),
  fred('PAYEMS', 'Nonfarm payrolls', 'labor', 'monthly', { start: '1985-01-01' }),
  fred('ICSA', 'Initial jobless claims', 'labor', 'weekly', { start: '2000-01-01' }),
  fred('CCSA', 'Continuing claims', 'labor', 'weekly', { start: '2000-01-01' }),
  fred('AWHMAN', 'Manufacturing average weekly hours', 'labor', 'monthly', { start: '1990-01-01' }),
  // Activity
  fred('INDPRO', 'Industrial production', 'growth', 'monthly', { start: '1985-01-01' }),
  fred('W875RX1', 'Real personal income ex transfers', 'growth', 'monthly', { start: '1985-01-01' }),
  fred('CMRMTSPL', 'Real manufacturing and trade sales', 'growth', 'monthly', { start: '1985-01-01' }),
  fred('RSAFS', 'Retail sales', 'growth', 'monthly', { start: '1995-01-01' }),
  fred('CFNAI', 'Chicago Fed National Activity Index', 'growth', 'monthly', { start: '1985-01-01' }),
  fred('CFNAIMA3', 'Chicago Fed activity, 3-month average', 'growth', 'monthly', { start: '1985-01-01' }),
  fred('PERMIT', 'Building permits', 'growth', 'monthly', { start: '1990-01-01' }),
  fred('HOUST', 'Housing starts', 'growth', 'monthly', { start: '1990-01-01' }),
  fred('NEWORDER', 'Core capital goods orders', 'growth', 'monthly', { start: '1995-01-01' }),
  fred('AMTMNO', 'Manufacturers new orders', 'growth', 'monthly', { start: '1995-01-01' }),
  fred('ISRATIO', 'Inventory-to-sales ratio', 'cycle', 'monthly', { start: '1995-01-01' }),
  // Regional manufacturing surveys (ISM is not available for automated use)
  fred('GACDFSA066MSFRBPHI', 'Philadelphia Fed activity', 'surveys', 'monthly', { start: '1990-01-01' }),
  fred('NOCDFSA066MSFRBPHI', 'Philadelphia Fed new orders', 'surveys', 'monthly', { start: '1990-01-01' }),
  fred('IVCDFSA066MSFRBPHI', 'Philadelphia Fed inventories', 'surveys', 'monthly', { start: '1990-01-01' }),
  fred('GACDISA066MSFRBNY', 'Empire State activity', 'surveys', 'monthly', { start: '2001-07-01' }),
  fred('NOCDISA066MSFRBNY', 'Empire State new orders', 'surveys', 'monthly', { start: '2001-07-01' }),
  fred('BACTSAMFRBDAL', 'Dallas Fed manufacturing activity', 'surveys', 'monthly', { start: '2004-06-01' }),
  fred('UMCSENT', 'Consumer sentiment (Michigan)', 'surveys', 'monthly', { start: '1990-01-01' }),
  // Inflation
  fred('CPIAUCSL', 'CPI', 'inflation', 'monthly', { start: '1985-01-01' }),
  fred('CPILFESL', 'Core CPI', 'inflation', 'monthly', { start: '1985-01-01' }),
  fred('PCEPILFE', 'Core PCE prices', 'inflation', 'monthly', { start: '1985-01-01' }),
  fred('PPIACO', 'Producer prices', 'inflation', 'monthly', { start: '1990-01-01' }),
  fred('DCOILWTICO', 'WTI crude oil', 'inflation', 'daily', { start: '2005-01-01' }),
  // Credit, conditions, liquidity
  fred('BAA10Y', 'Baa corporate minus 10-year Treasury', 'credit', 'daily', { start: '1990-01-01' }),
  fred('BAMLH0A0HYM2', 'High-yield option-adjusted spread', 'credit', 'daily'),
  fred('BAMLC0A0CM', 'Investment-grade option-adjusted spread', 'credit', 'daily'),
  fred('NFCI', 'Chicago Fed financial conditions', 'credit', 'weekly', { start: '1990-01-01' }),
  fred('ANFCI', 'Adjusted financial conditions', 'credit', 'weekly', { start: '1990-01-01' }),
  fred('STLFSI4', 'St. Louis Fed financial stress', 'credit', 'weekly', { start: '1994-01-01' }),
  fred('DRTSCILM', 'Banks tightening C&I loan standards', 'credit', 'quarterly', { start: '1990-01-01' }),
  fred('VIXCLS', 'VIX', 'credit', 'daily', { start: '2005-01-01' }),
  fred('DTWEXBGS', 'Broad trade-weighted dollar', 'liquidity', 'daily', { start: '2006-01-01' }),
  fred('WALCL', 'Fed balance sheet', 'liquidity', 'weekly', { start: '2010-01-01' }),
  fred('WTREGEN', 'Treasury General Account', 'liquidity', 'weekly', { start: '2010-01-01' }),
  fred('RRPONTSYD', 'Overnight reverse repo', 'liquidity', 'daily', { start: '2013-01-01' }),
  fred('M2SL', 'M2 money supply', 'liquidity', 'monthly', { start: '1990-01-01' }),
  fred('USREC', 'NBER recession months', 'reference', 'monthly', { start: '1982-01-01' }),
];

// Federal Reserve Board excess bond premium with its 12-month recession probability (Favara, Gilchrist, Lewis, Zakrajsek).
export const EBP_URL = 'https://www.federalreserve.gov/econres/notes/feds-notes/ebp_csv.csv';

export function parseEbpCsv(text) {
  const [head, ...lines] = String(text).trim().split(/\r?\n/);
  const columns = head.toLowerCase().split(',').map((value) => value.trim().replace(/"/g, ''));
  const at = (name) => columns.indexOf(name);
  if (at('date') < 0 || at('ebp') < 0) throw new Error('Response is not the excess bond premium file');
  return lines.flatMap((line) => {
    const cells = line.split(',').map((value) => value.trim().replace(/"/g, ''));
    const date = cells[at('date')]?.slice(0, 10);
    const ebp = Number(cells[at('ebp')]);
    const prob = Number(cells[at('est_prob')]);
    return /^\d{4}-\d{2}/.test(date || '') && Number.isFinite(ebp)
      ? [{ date: date.length === 7 ? `${date}-01` : date, ebp, probability: Number.isFinite(prob) ? prob : null }] : [];
  });
}

// ---------- helpers ----------
const monthOf = (date) => date.slice(0, 7);
const round = (value, digits = 2) => value == null || !Number.isFinite(value) ? null : Math.round(value * 10 ** digits) / 10 ** digits;
const clamp = (value, low, high) => Math.min(high, Math.max(low, value));
const normCdf = (x) => {
  const t = 1 / (1 + 0.2316419 * Math.abs(x));
  const d = 0.3989423 * Math.exp((-x * x) / 2);
  const p = d * t * (0.3193815 + t * (-0.3565638 + t * (1.781478 + t * (-1.821256 + t * 1.330274))));
  return x > 0 ? 1 - p : p;
};
const daysBetween = (a, b) => Math.round((Date.parse(b) - Date.parse(a)) / 86_400_000);

// Collapses any frequency to calendar months: average (for daily/weekly rates) or last observation.
export function monthly(rows, how = 'avg') {
  const groups = new Map();
  for (const { date, value } of rows) {
    const key = monthOf(date);
    if (!groups.has(key)) groups.set(key, []);
    groups.get(key).push(value);
  }
  return [...groups].map(([month, values]) => ({ date: `${month}-01`, value: how === 'last' ? values.at(-1) : mean(values) }));
}

const valueAt = (rows, date) => {
  let found = null;
  for (const row of rows) { if (row.date <= date) found = row; else break; }
  return found;
};
const latest = (rows) => rows?.at(-1) ?? null;
const ago = (rows, days) => rows?.length ? valueAt(rows, new Date(Date.parse(rows.at(-1).date) - days * 86_400_000).toISOString().slice(0, 10)) : null;
const tuples = (rows) => rows.map(({ date, value }) => [date, round(value, 3)]);
const monthlyChart = (rows, fromDate, how = 'avg') => tuples(monthly(rows.filter(({ date }) => date >= fromDate), how));
const weeklySample = (rows, fromDate) => {
  const out = []; let lastWeek = null;
  for (const row of rows) {
    if (row.date < fromDate) continue;
    const week = Math.floor(Date.parse(row.date) / (7 * 86_400_000));
    if (week === lastWeek) out[out.length - 1] = row; else { out.push(row); lastWeek = week; }
  }
  return out.map(({ date, value }) => ({ date, value: round(value, 4) }));
};
const since = (rows, fromDate) => rows.filter(({ date }) => date >= fromDate).map(({ date, value }) => ({ date, value: round(value, 4) }));

// Direction of a series: change of its YoY rate over three months, scaled by the 10-year stdev of that change.
function yoyImpulse(rows, { months = 3, level = false } = {}) {
  const base = level ? monthly(rows, 'last') : yoy(monthly(rows, 'last'));
  const smooth = level ? base.map((row, i) => ({ date: row.date, value: mean(base.slice(Math.max(0, i - 2), i + 1).map(({ value }) => value)) })) : base;
  const change = smooth.map((row, i) => i >= months ? { date: row.date, value: row.value - smooth[i - months].value } : null).filter(Boolean);
  return change.map((row, i) => {
    const window = change.slice(Math.max(0, i - 119), i + 1).map(({ value }) => value);
    const sd = stdev(window);
    return { date: row.date, value: sd ? clamp(row.value / sd, -3, 3) : 0, yoy: level ? null : smooth.find(({ date }) => date === row.date)?.value };
  });
}

function compositeByMonth(parts, minInputs = 2) {
  const months = [...new Set(parts.flatMap(({ rows }) => rows.map(({ date }) => date)))].sort();
  const indexed = parts.map(({ id, rows }) => ({ id, map: new Map(rows.map((row) => [row.date, row])) }));
  return months.flatMap((date) => {
    const used = indexed.flatMap(({ id, map }) => map.has(date) ? [{ id, value: map.get(date).value }] : []);
    return used.length >= minInputs ? [{ date, value: mean(used.map(({ value }) => value)), inputs: used }] : [];
  });
}

export const QUADRANTS = {
  goldilocks: { label: 'Goldilocks', quad: 1, growth: 'up', inflation: 'down', equityTilt: 1,
    summary: 'Growth accelerating while inflation cools. Historically the best backdrop for stocks and bonds together.',
    favored: ['Technology', 'Consumer discretionary', 'Growth', 'Small caps', 'Long bonds'], avoid: ['Commodities', 'Utilities', 'Dollar'] },
  overheat: { label: 'Overheat', quad: 2, growth: 'up', inflation: 'up', equityTilt: 0.5,
    summary: 'Growth and inflation both accelerating. Stocks still do well; commodities and cyclicals lead; bonds struggle.',
    favored: ['Energy', 'Materials', 'Industrials', 'Financials', 'Commodities', 'Value'], avoid: ['Long bonds', 'Utilities', 'Staples'] },
  stagflation: { label: 'Stagflation', quad: 3, growth: 'down', inflation: 'up', equityTilt: -1,
    summary: 'Growth slowing while inflation accelerates. The hardest backdrop for stocks; real assets and cash hold up best.',
    favored: ['Gold', 'Commodities', 'Energy', 'Utilities', 'Staples', 'Cash'], avoid: ['Small caps', 'Discretionary', 'Long-duration growth'] },
  slowdown: { label: 'Slowdown', quad: 4, growth: 'down', inflation: 'down', equityTilt: -0.25,
    summary: 'Growth and inflation both decelerating. Bonds lead; defensive and quality stocks outperform cyclicals.',
    favored: ['Long Treasuries', 'Utilities', 'Staples', 'Health care', 'Quality', 'Low volatility'], avoid: ['Energy', 'Materials', 'Commodities', 'Small caps'] },
};

// Asset returns by regime from published research (returns during the regime, not after detection).
export const QUADRANT_EVIDENCE = {
  source: 'AQR (Ilmanen, Maloney, Ross 2014) Sharpe ratios 1972-2013; Merrill Lynch Investment Clock real returns 1973-2004',
  rows: [
    { asset: 'Stocks', goldilocks: { sharpe: 1.03, real: 19.9 }, overheat: { sharpe: 0.71, real: 6.0 }, stagflation: { sharpe: -0.18, real: -11.7 }, slowdown: { sharpe: 0.29, real: 6.4 } },
    { asset: 'Bonds', goldilocks: { sharpe: 0.71, real: 7.0 }, overheat: { sharpe: -0.09, real: 0.2 }, stagflation: { sharpe: 0.10, real: -1.9 }, slowdown: { sharpe: 1.22, real: 9.8 } },
    { asset: 'Commodities', goldilocks: { sharpe: 0.06, real: -7.9 }, overheat: { sharpe: 0.73, real: 19.7 }, stagflation: { sharpe: 0.43, real: 28.6 }, slowdown: { sharpe: -0.09, real: -11.9 } },
    { asset: 'Cash', goldilocks: { real: 2.1 }, overheat: { real: 1.2 }, stagflation: { real: -0.3 }, slowdown: { real: 3.3 } },
  ],
};

const quadrantOf = (growth, inflation) => growth >= 0 ? (inflation >= 0 ? 'overheat' : 'goldilocks') : (inflation >= 0 ? 'stagflation' : 'slowdown');

// Applies hysteresis: switch only when both axes clear the dead band or the new reading holds for two months.
function quadrantPath(growth, inflation, band = 0.25) {
  const inflationMap = new Map(inflation.map((row) => [row.date, row]));
  const path = []; let current = null; let pending = null;
  for (const g of growth) {
    const i = inflationMap.get(g.date);
    if (!i) continue;
    const raw = quadrantOf(g.value, i.value);
    if (!current) current = raw;
    else if (raw !== current) {
      const clear = Math.abs(g.value) >= band && Math.abs(i.value) >= band;
      if (clear || pending === raw) { current = raw; pending = null; } else pending = raw;
    } else pending = null;
    path.push({ date: g.date, growth: round(g.value, 3), inflation: round(i.value, 3), raw, quadrant: current });
  }
  return path;
}

// ---------- indicator lights ----------
// status: 1 = supportive (green), 0 = caution (amber), -1 = warning (red)
function light({ id, name, group, rows, unit = '', digits = 2, rule, describe, evaluate, history = rows, cadence, source = 'FRED' }) {
  if (!rows?.length) return { id, name, group, status: null, value: null, missing: true, rule, source };
  const last = rows.at(-1);
  const status = evaluate(last.value, rows.length - 1, rows);
  // strip: one character per month for the last ten years (g = supportive, a = caution, r = warning, - = no reading)
  const months = monthly(history, 'last').slice(-120);
  let cursor = 0;
  const strip = months.map((row) => {
    while (cursor < rows.length - 1 && rows[cursor + 1].date <= `${row.date.slice(0, 7)}-31`) cursor++;
    const status = rows[cursor].date.slice(0, 7) <= row.date.slice(0, 7) ? evaluate(rows[cursor].value, cursor, rows) : null;
    return status === 1 ? 'g' : status === 0 ? 'a' : status === -1 ? 'r' : '-';
  }).join('');
  const sparkRows = monthly(rows, 'last').slice(-60);
  return { id, name, group, value: round(last.value, digits), unit, date: last.date, status, rule, describe: describe?.(last.value) ?? null,
    strip, stripStart: months[0]?.date ?? null, spark: sparkRows.map(({ value }) => round(value, 4)), sparkStart: sparkRows[0]?.date ?? null, cadence, source };
}

// ---------- main ----------
export function computeMacro(inputs, { today = new Date().toISOString().slice(0, 10), ebp = [], spy = [] } = {}) {
  const s = (id) => inputs[id] || [];
  const missing = MACRO_SERIES.filter(({ id }) => !s(id).length).map(({ id }) => id);

  // Recession probability: NY Fed probit on the monthly 10y-3m spread, averaged with the Fed Board EBP model.
  const spreadMonthly = monthly(s('T10Y3M'), 'avg');
  const probit = spreadMonthly.map(({ date, value }) => ({ date, value: normCdf(-0.6045 - 0.7374 * value) }));
  const ebpProb = ebp.filter(({ probability }) => probability != null).map(({ date, probability }) => ({ date: `${date.slice(0, 7)}-01`, value: probability > 1 ? probability / 100 : probability }));
  const ebpMap = new Map(ebpProb.map((row) => [row.date, row.value]));
  const combined = probit.map(({ date, value }) => {
    const other = ebpMap.get(date);
    return { date, value: other == null ? value : (value + other) / 2, probit: value, ebp: other ?? null };
  });
  const lastEbp = latest(ebpProb);
  const probitNow = latest(probit)?.value ?? null;
  const recessionProbability = probitNow == null ? null : lastEbp && daysBetween(lastEbp.date, today) < 120 ? (probitNow + lastEbp.value) / 2 : probitNow;
  const inversionMonths = spreadMonthly.slice(-18).filter(({ value }) => value < 0).length;

  // Coincident "recession now" checks
  const sahm = latest(s('SAHMREALTIME'));
  const cfnai3 = latest(s('CFNAIMA3'));
  const claims4 = sma(s('ICSA').map(({ value }) => value), 4).map((value, i) => ({ date: s('ICSA')[i].date, value })).filter(({ value }) => value != null);
  const claimsYoY = yoy(claims4);
  const coincident = ['PAYEMS', 'INDPRO', 'W875RX1', 'CMRMTSPL'].map((id) => {
    const rows = monthly(s(id), 'last');
    const now = rows.at(-1); const before = rows.at(-7);
    return { id, name: MACRO_SERIES.find((series) => series.id === id).name, date: now?.date ?? null,
      change6m: now && before ? now.value / before.value - 1 : null,
      falling: now && before ? now.value < before.value : null,
      offPeak: now ? now.value / Math.max(...rows.slice(-12).map(({ value }) => value)) - 1 : null };
  });
  const nowChecks = [
    { id: 'sahm', label: 'Sahm rule at or above 0.50', value: sahm?.value ?? null, triggered: sahm ? sahm.value >= 0.5 : null, date: sahm?.date },
    { id: 'cfnai', label: 'Chicago Fed activity (3-mo) below -0.70', value: cfnai3?.value ?? null, triggered: cfnai3 ? cfnai3.value < -0.7 : null, date: cfnai3?.date },
    { id: 'claims', label: 'Jobless claims (4-wk) up 15%+ from a year ago', value: latest(claimsYoY)?.value ?? null, triggered: latest(claimsYoY) ? latest(claimsYoY).value >= 0.15 : null, date: latest(claimsYoY)?.date },
    { id: 'coincident', label: '3 or more of payrolls, production, real income, real sales lower than 6 months ago',
      value: coincident.filter(({ falling }) => falling).length, triggered: coincident.filter(({ falling }) => falling).length >= 3 },
  ];
  const nowTriggered = nowChecks.filter(({ triggered }) => triggered).length;

  // Growth and inflation impulses
  const growthParts = [
    ...['INDPRO', 'PAYEMS', 'W875RX1', 'CMRMTSPL'].map((id) => ({ id, rows: yoyImpulse(s(id)) })),
    ...['CFNAI', 'GACDFSA066MSFRBPHI', 'GACDISA066MSFRBNY', 'BACTSAMFRBDAL'].map((id) => ({ id, rows: yoyImpulse(s(id), { level: true }) })),
  ];
  const inflationParts = ['CPIAUCSL', 'CPILFESL', 'PCEPILFE', 'PPIACO'].map((id) => ({ id, rows: yoyImpulse(s(id)) }));
  const growth = compositeByMonth(growthParts, 3);
  const inflation = compositeByMonth(inflationParts, 2);
  const path = quadrantPath(growth, inflation);
  const current = path.at(-1) ?? null;
  const yoyNow = (id) => { const rows = yoy(monthly(s(id), 'last')); return { id, name: MACRO_SERIES.find((series) => series.id === id)?.name,
    yoy: round(latest(rows)?.value, 4), yoy3mAgo: round(rows.at(-4)?.value, 4), date: latest(rows)?.date ?? null }; };
  const quadrant = current && {
    key: current.quadrant, ...QUADRANTS[current.quadrant], date: current.date, growth: current.growth, inflation: current.inflation,
    raw: current.raw, sinceDate: (() => { let i = path.length - 1; while (i > 0 && path[i - 1].quadrant === current.quadrant) i--; return path[i].date; })(),
    trail: path.slice(-24), history: path.slice(-240).map(({ date, quadrant: q }) => ({ date, quadrant: q })),
    growthInputs: ['INDPRO', 'PAYEMS', 'W875RX1', 'CMRMTSPL', 'RSAFS'].map(yoyNow),
    inflationInputs: ['CPIAUCSL', 'CPILFESL', 'PCEPILFE', 'PPIACO'].map(yoyNow),
    growthLatestInputs: growth.at(-1)?.inputs.map(({ id, value }) => ({ id, value: round(value, 2) })) ?? [],
    inflationLatestInputs: inflation.at(-1)?.inputs.map(({ id, value }) => ({ id, value: round(value, 2) })) ?? [],
  };

  // Financial conditions and liquidity
  const baa = s('BAA10Y');
  const baaMonthly = monthly(baa, 'avg');
  const baaNow = latest(baa)?.value ?? null;
  const baa12 = mean(baaMonthly.slice(-12).map(({ value }) => value));
  const nfci = latest(s('NFCI'))?.value ?? null;
  const dollar = s('DTWEXBGS'); const dollarChange = latest(dollar) && ago(dollar, 91) ? latest(dollar).value / ago(dollar, 91).value - 1 : null;
  const real = s('DFII10'); const realChange = latest(real) && ago(real, 91) ? latest(real).value - ago(real, 91).value : null;
  const conditionParts = [
    { id: 'nfci', label: 'Chicago Fed conditions', weight: 0.4, value: nfci, score: nfci == null ? null : clamp(-nfci / 0.5, -1, 1) },
    { id: 'credit', label: 'Baa spread vs 12-month average', weight: 0.3, value: baaNow == null || baa12 == null ? null : baaNow - baa12,
      score: baaNow == null || baa12 == null ? null : clamp(-(baaNow - baa12) / 0.4, -1, 1) },
    { id: 'dollar', label: 'Dollar, 3-month change', weight: 0.2, value: dollarChange, score: dollarChange == null ? null : clamp(-dollarChange / 0.05, -1, 1) },
    { id: 'realYield', label: '10y real yield, 3-month change', weight: 0.1, value: realChange, score: realChange == null ? null : clamp(-realChange / 0.5, -1, 1) },
  ];
  const conditionsScore = weighted(conditionParts);
  const walcl = s('WALCL'); const tga = s('WTREGEN'); const rrp = s('RRPONTSYD');
  const netLiquidity = walcl.map(({ date, value }) => {
    const t = valueAt(tga, date); const r = valueAt(rrp, date);
    return t ? { date, value: value / 1000 - t.value / 1000 - (r?.value ?? 0) } : null;
  }).filter(Boolean);
  const liquidityNow = latest(netLiquidity);
  const liquidity13 = netLiquidity.at(-14);

  // Business cycle phase (rules checked in order)
  const unrate = monthly(s('UNRATE'), 'last');
  const unNow = latest(unrate)?.value ?? null;
  const un12 = mean(unrate.slice(-12).map(({ value }) => value));
  const unLow36 = Math.min(...unrate.slice(-36).map(({ value }) => value));
  const usrec = monthly(s('USREC'), 'last');
  const lastRecession = [...usrec].reverse().find(({ value }) => value === 1);
  const monthsSinceRecession = lastRecession ? Math.round(daysBetween(lastRecession.date, today) / 30.4) : null;
  const coreYoY = yoy(monthly(s('CPILFESL'), 'last'));
  const coreRising = coreYoY.length > 4 ? coreYoY.at(-1).value > coreYoY.at(-4).value : null;
  const fundsNow = latest(s('DFF'))?.value ?? null;
  const lending = latest(s('DRTSCILM'))?.value ?? null;
  const spreadNow = latest(s('T10Y3M'))?.value ?? null;
  const ordersSurvey = monthly(s('NOCDFSA066MSFRBPHI'), 'last');
  const ordersNow = mean(ordersSurvey.slice(-3).map(({ value }) => value));
  const ordersBefore = mean(ordersSurvey.slice(-6, -3).map(({ value }) => value));
  const cycleChecks = {
    recession: [
      { label: 'Sahm rule at or above 0.50', met: nowChecks[0].triggered },
      { label: 'Chicago Fed activity (3-mo) below -0.70', met: nowChecks[1].triggered },
      { label: '3+ coincident series falling over 6 months', met: nowChecks[3].triggered },
    ],
    early: [
      { label: 'Recession ended within the last 18 months', met: monthsSinceRecession != null && monthsSinceRecession <= 18 },
      { label: 'Survey new orders rising from below zero', met: ordersNow != null && ordersBefore != null && ordersBefore < 0 && ordersNow > ordersBefore },
      { label: 'Yield curve steep (10y-3m above 1.0)', met: spreadNow != null && spreadNow > 1 },
    ],
    late: [
      { label: 'Curve flat or inverted within 18 months', met: spreadNow != null && (spreadNow < 0.5 || inversionMonths > 0) },
      { label: 'Core inflation accelerating', met: coreRising },
      { label: 'Unemployment within 0.3 pt of its 3-year low', met: unNow != null && unNow - unLow36 <= 0.3 },
      { label: 'Banks tightening lending (net above 10%)', met: lending != null && lending > 10 },
      { label: 'Fed funds above core inflation', met: fundsNow != null && coreYoY.length ? fundsNow > latest(coreYoY).value * 100 : null },
    ],
  };
  const countMet = (list) => list.filter(({ met }) => met).length;
  const phase = countMet(cycleChecks.recession) >= 2 ? 'recession'
    : countMet(cycleChecks.early) >= 2 ? 'early' : countMet(cycleChecks.late) >= 3 ? 'late' : 'mid';

  // Inventory cycle
  const inventory = monthly(s('IVCDFSA066MSFRBPHI'), 'last');
  const invMap = new Map(inventory.map((row) => [row.date, row.value]));
  const ordersLessInventory = ordersSurvey.filter(({ date }) => invMap.has(date)).map(({ date, value }) => ({ date, value: value - invMap.get(date) }));
  const oliSmooth = ordersLessInventory.map((row, i) => ({ date: row.date, value: mean(ordersLessInventory.slice(Math.max(0, i - 2), i + 1).map(({ value }) => value)) }));
  const isr = monthly(s('ISRATIO'), 'last');
  const inventoryCycle = {
    ordersLessInventory: round(latest(oliSmooth)?.value, 1), ordersLessInventory3mAgo: round(oliSmooth.at(-4)?.value, 1), date: latest(oliSmooth)?.date ?? null,
    inventoryToSales: round(latest(isr)?.value, 3), inventoryToSales12mAgo: round(isr.at(-13)?.value, 3),
    state: (() => {
      const now = latest(oliSmooth)?.value; const prior = oliSmooth.at(-4)?.value;
      if (now == null || prior == null) return null;
      if (now > 0 && now >= prior) return { key: 'restocking', label: 'Restocking', text: 'Orders outpace inventories and the gap is widening: production should rise.' };
      if (now > 0) return { key: 'peaking', label: 'Peaking', text: 'Orders still beat inventories, but the gap is narrowing.' };
      if (now <= prior) return { key: 'destocking', label: 'Destocking', text: 'Inventories outpace orders: production is likely to slow.' };
      return { key: 'bottoming', label: 'Bottoming', text: 'Inventories still heavy, but orders are catching up.' };
    })(),
    history: tuples(since(oliSmooth, '2005-01-01')),
  };

  // Growth-trend timing (Philosophical Economics) and Faber trend, using SPY total return month-end closes
  const spyMonthly = monthly(spy.map(({ date, adjClose }) => ({ date, value: adjClose })), 'last');
  const spyNow = latest(spyMonthly)?.value ?? null;
  const spy10 = mean(spyMonthly.slice(-10).map(({ value }) => value));
  const spy12 = spyMonthly.at(-13)?.value ?? null;
  const priceTrendUp = spyNow != null && spy10 != null ? spyNow > spy10 : null;
  const laborTrendUp = unNow != null && un12 != null ? unNow > un12 : null;
  const growthTrend = {
    unemployment: round(unNow, 1), unemployment12m: round(un12, 2), laborWorsening: laborTrendUp,
    spyClose: round(spyNow, 2), spy10m: round(spy10, 2), priceAboveTrend: priceTrendUp,
    signal: laborTrendUp == null ? null : !laborTrendUp ? 'invested' : priceTrendUp ? 'invested' : 'defensive',
    rule: 'Stay invested while unemployment is at or below its 12-month average. If it rises above, stay invested only while the S&P 500 total return is above its 10-month average.',
  };

  // 3-6 month equity outlook score (-100..+100)
  const momentum12 = spyNow != null && spy12 ? spyNow / spy12 - 1 : null;
  const blocks = [
    { id: 'trend', label: 'Price trend', weight: 0.35, score: priceTrendUp == null ? null : clamp(((priceTrendUp ? 1 : -1) + (momentum12 == null ? 0 : Math.sign(momentum12))) / 2, -1, 1),
      detail: priceTrendUp == null ? 'SPY prices unavailable' : `S&P 500 ${priceTrendUp ? 'above' : 'below'} its 10-month average; 12-month return ${momentum12 == null ? 'n/a' : `${(momentum12 * 100).toFixed(1)}%`}` },
    { id: 'conditions', label: 'Credit and conditions', weight: 0.25, score: conditionsScore, detail: 'Chicago Fed conditions, Baa credit spread trend, dollar and real-yield changes' },
    { id: 'labor', label: 'Labor and growth trend', weight: 0.2,
      score: laborTrendUp == null ? null : clamp((laborTrendUp ? -0.6 : 0.6) + (current ? clamp(current.growth / 2, -0.4, 0.4) : 0), -1, 1),
      detail: `Unemployment ${laborTrendUp ? 'above' : 'at or below'} its 12-month average; growth impulse ${current ? current.growth.toFixed(2) : 'n/a'}` },
    { id: 'recession', label: 'Recession risk', weight: 0.1, score: recessionProbability == null ? null : clamp(1 - 2 * recessionProbability * 2.5, -1, 1),
      detail: recessionProbability == null ? 'n/a' : `${(recessionProbability * 100).toFixed(0)}% 12-month probability` },
    { id: 'quadrant', label: 'Growth/inflation regime', weight: 0.1, score: current ? QUADRANTS[current.quadrant].equityTilt : null, detail: current ? QUADRANTS[current.quadrant].label : 'n/a' },
  ];
  let equityScore = weighted(blocks);
  const capped = equityScore != null && laborTrendUp && priceTrendUp === false && equityScore > 0;
  if (capped) equityScore = 0;
  const score100 = equityScore == null ? null : Math.round(equityScore * 100);
  const posture = score100 == null ? null : score100 >= 30 ? { key: 'risk-on', label: 'Risk on' }
    : score100 <= -30 ? { key: 'risk-off', label: 'Risk off' } : { key: 'neutral', label: 'Neutral' };

  // Indicator lights
  const lights = [
    light({ id: 'T10Y3M', name: 'Yield curve 10y-3m', group: 'Leading', rows: s('T10Y3M'), unit: 'pt', rule: 'Red below 0 (inverted); amber below 0.5',
      evaluate: (v) => v < 0 ? -1 : v < 0.5 ? 0 : 1, cadence: 'daily' }),
    light({ id: 'T10Y2Y', name: 'Yield curve 10y-2y', group: 'Leading', rows: s('T10Y2Y'), unit: 'pt', rule: 'Red below 0; amber below 0.25',
      evaluate: (v) => v < 0 ? -1 : v < 0.25 ? 0 : 1, cadence: 'daily' }),
    light({ id: 'EBP', name: 'Excess bond premium', group: 'Leading', rows: ebp.map(({ date, ebp: value }) => ({ date, value })), unit: 'pt',
      rule: 'Red above 0.5; amber above 0', evaluate: (v) => v > 0.5 ? -1 : v > 0 ? 0 : 1, cadence: 'monthly', source: 'Federal Reserve Board' }),
    light({ id: 'PERMIT', name: 'Building permits, YoY', group: 'Leading', rows: yoy(s('PERMIT')), unit: '%', digits: 4,
      rule: 'Red below -15%; amber below 0', evaluate: (v) => v < -0.15 ? -1 : v < 0 ? 0 : 1, cadence: 'monthly' }),
    light({ id: 'NEWORDER', name: 'Core capex orders, 6-mo change', group: 'Leading', rows: change(s('NEWORDER'), 6), unit: '%', digits: 4,
      rule: 'Red below -3%; amber below 0', evaluate: (v) => v < -0.03 ? -1 : v < 0 ? 0 : 1, cadence: 'monthly' }),
    light({ id: 'AWHMAN', name: 'Manufacturing hours', group: 'Leading', rows: s('AWHMAN'), unit: 'hrs', digits: 1,
      rule: 'Red below 40.5; amber below 41', evaluate: (v) => v < 40.5 ? -1 : v < 41 ? 0 : 1, cadence: 'monthly' }),
    light({ id: 'MFGSURVEY', name: 'Regional manufacturing composite', group: 'Leading', rows: surveyComposite(s), unit: 'z',
      rule: 'Average z-score of Philadelphia, Empire and Dallas surveys (3-mo). Red below -1; amber below 0', evaluate: (v) => v < -1 ? -1 : v < 0 ? 0 : 1, cadence: 'monthly', source: 'Regional Federal Reserve Banks via FRED' }),
    light({ id: 'UMCSENT', name: 'Consumer sentiment', group: 'Leading', rows: s('UMCSENT'), unit: '', digits: 1,
      rule: 'Red below 60; amber below 75', evaluate: (v) => v < 60 ? -1 : v < 75 ? 0 : 1, cadence: 'monthly' }),
    light({ id: 'ICSA', name: 'Jobless claims (4-wk), YoY', group: 'Labor', rows: claimsYoY, unit: '%', digits: 4,
      rule: 'Red at +15% or more; amber above +5%', evaluate: (v) => v >= 0.15 ? -1 : v > 0.05 ? 0 : 1, cadence: 'weekly' }),
    light({ id: 'SAHMREALTIME', name: 'Sahm rule', group: 'Labor', rows: s('SAHMREALTIME'), unit: 'pt',
      rule: 'Red at 0.50 or more; amber at 0.30 or more', evaluate: (v) => v >= 0.5 ? -1 : v >= 0.3 ? 0 : 1, cadence: 'monthly' }),
    light({ id: 'UNRATE', name: 'Unemployment vs 12-mo average', group: 'Labor', rows: trendGap(monthly(s('UNRATE'), 'last'), 12), unit: 'pt',
      rule: 'Red when 0.3 pt above its 12-month average; amber when above', evaluate: (v) => v >= 0.3 ? -1 : v > 0 ? 0 : 1, cadence: 'monthly' }),
    light({ id: 'PAYEMS', name: 'Payrolls, 3-mo annualized', group: 'Labor', rows: change(s('PAYEMS'), 3, 4), unit: '%', digits: 4,
      rule: 'Red below 0; amber below 1%', evaluate: (v) => v < 0 ? -1 : v < 0.01 ? 0 : 1, cadence: 'monthly' }),
    light({ id: 'CFNAIMA3', name: 'Chicago Fed activity (3-mo)', group: 'Coincident', rows: s('CFNAIMA3'), unit: '',
      rule: 'Red below -0.70; amber below 0', evaluate: (v) => v < -0.7 ? -1 : v < 0 ? 0 : 1, cadence: 'monthly' }),
    light({ id: 'INDPRO', name: 'Industrial production, YoY', group: 'Coincident', rows: yoy(s('INDPRO')), unit: '%', digits: 4,
      rule: 'Red below -1%; amber below 0', evaluate: (v) => v < -0.01 ? -1 : v < 0 ? 0 : 1, cadence: 'monthly' }),
    light({ id: 'W875RX1', name: 'Real income ex transfers, YoY', group: 'Coincident', rows: yoy(s('W875RX1')), unit: '%', digits: 4,
      rule: 'Red below 0; amber below 1%', evaluate: (v) => v < 0 ? -1 : v < 0.01 ? 0 : 1, cadence: 'monthly' }),
    light({ id: 'CMRMTSPL', name: 'Real business sales, YoY', group: 'Coincident', rows: yoy(s('CMRMTSPL')), unit: '%', digits: 4,
      rule: 'Red below 0; amber below 1%', evaluate: (v) => v < 0 ? -1 : v < 0.01 ? 0 : 1, cadence: 'monthly' }),
    light({ id: 'BAA10Y', name: 'Baa credit spread', group: 'Credit', rows: baa, unit: 'pt',
      rule: 'Red when above its 12-month average by 0.3 and above 2.5; amber when above its 12-month average',
      evaluate: (v, i, rows) => { const avg = trailingMean(rows, i, 252); return avg == null ? 0 : v > avg + 0.3 && v > 2.5 ? -1 : v > avg ? 0 : 1; }, cadence: 'daily' }),
    light({ id: 'BAMLH0A0HYM2', name: 'High-yield spread', group: 'Credit', rows: s('BAMLH0A0HYM2'), unit: 'pt',
      rule: 'Red above 6; amber above 4.5', evaluate: (v) => v > 6 ? -1 : v > 4.5 ? 0 : 1, cadence: 'daily' }),
    light({ id: 'NFCI', name: 'Financial conditions (NFCI)', group: 'Credit', rows: s('NFCI'), unit: '',
      rule: 'Red above 0 (tighter than average); amber above -0.3', evaluate: (v) => v > 0 ? -1 : v > -0.3 ? 0 : 1, cadence: 'weekly' }),
    light({ id: 'STLFSI4', name: 'Financial stress (St. Louis)', group: 'Credit', rows: s('STLFSI4'), unit: '',
      rule: 'Red above 1; amber above 0', evaluate: (v) => v > 1 ? -1 : v > 0 ? 0 : 1, cadence: 'weekly' }),
    light({ id: 'DRTSCILM', name: 'Banks tightening loans', group: 'Credit', rows: s('DRTSCILM'), unit: '%', digits: 1,
      rule: 'Red above 20% net tightening; amber above 0', evaluate: (v) => v > 20 ? -1 : v > 0 ? 0 : 1, cadence: 'quarterly' }),
    light({ id: 'VIXCLS', name: 'VIX', group: 'Credit', rows: s('VIXCLS'), unit: '', digits: 1,
      rule: 'Red above 30; amber above 20', evaluate: (v) => v > 30 ? -1 : v > 20 ? 0 : 1, cadence: 'daily' }),
    light({ id: 'CORECPI', name: 'Core CPI, YoY', group: 'Inflation', rows: yoy(s('CPILFESL')), unit: '%', digits: 4,
      rule: 'Red above 4%; amber above 2.5%', evaluate: (v) => v > 0.04 ? -1 : v > 0.025 ? 0 : 1, cadence: 'monthly' }),
    light({ id: 'T5YIFR', name: '5y5y inflation expectations', group: 'Inflation', rows: s('T5YIFR'), unit: '%',
      rule: 'Red above 2.75 or below 1.5; amber above 2.5', evaluate: (v) => v > 2.75 || v < 1.5 ? -1 : v > 2.5 ? 0 : 1, cadence: 'daily' }),
    light({ id: 'DFII10', name: '10-year real yield', group: 'Inflation', rows: s('DFII10'), unit: '%',
      rule: 'Red above 2.5 (restrictive); amber above 1.5', evaluate: (v) => v > 2.5 ? -1 : v > 1.5 ? 0 : 1, cadence: 'daily' }),
    light({ id: 'NETLIQ', name: 'Fed net liquidity, 13-wk change', group: 'Liquidity', rows: change(netLiquidity, 13, 1, true), unit: '$B', digits: 0,
      rule: 'Context only: red below -$200B; amber below 0', evaluate: (v) => v < -200 ? -1 : v < 0 ? 0 : 1, cadence: 'weekly' }),
    light({ id: 'DTWEXBGS', name: 'Dollar, 3-mo change', group: 'Liquidity', rows: change(dollar, 63), unit: '%', digits: 4,
      rule: 'Red above +5% (tightening); amber above +2%', evaluate: (v) => v > 0.05 ? -1 : v > 0.02 ? 0 : 1, cadence: 'daily' }),
  ];
  const lightSummary = { green: lights.filter(({ status }) => status === 1).length, amber: lights.filter(({ status }) => status === 0).length,
    red: lights.filter(({ status }) => status === -1).length };

  // Yield curve snapshots
  const tenors = [['DGS1MO', '1M', 1 / 12], ['DGS3MO', '3M', 0.25], ['DGS6MO', '6M', 0.5], ['DGS1', '1Y', 1], ['DGS2', '2Y', 2], ['DGS5', '5Y', 5], ['DGS10', '10Y', 10], ['DGS30', '30Y', 30]];
  const curveDate = latest(s('DGS10'))?.date ?? null;
  const curveAt = (days) => tenors.map(([id, label, years]) => {
    const rows = s(id);
    const row = !rows.length || !curveDate ? null : days ? valueAt(rows, new Date(Date.parse(curveDate) - days * 86_400_000).toISOString().slice(0, 10)) : latest(rows);
    return { tenor: label, years, value: round(row?.value, 3) };
  });
  const yieldCurve = { date: curveDate, now: curveAt(0), threeMonths: curveAt(91), twelveMonths: curveAt(365) };

  // Equity score history (monthly, revised data; for context only)
  const scoreHistory = equityScoreHistory({ spyMonthly, unrate, path, combined, baaMonthly, nfci: monthly(s('NFCI'), 'avg') });
  // The history uses a reduced formula (no dollar or real-yield inputs); pin the current month to the live score so the chart ends where the gauge is.
  if (score100 != null && scoreHistory.length && scoreHistory.at(-1).date.slice(0, 7) === (latest(spyMonthly)?.date ?? '').slice(0, 7)) scoreHistory.at(-1).value = score100;
  const baseRates = forwardBaseRates(scoreHistory, spyMonthly, score100);

  const headline = buildHeadline({ quadrant, recessionProbability, nowTriggered, phase, score100, posture, lightSummary, inventoryCycle });
  const sinceMonth = (rows) => since(rows, '1990-01-01');
  const asOf = [latest(s('T10Y3M'))?.date, latest(s('DGS10'))?.date, latest(s('BAA10Y'))?.date].filter(Boolean).sort().at(-1) ?? today;
  return {
    asOf, generatedAt: new Date().toISOString(), missing, headline,
    recession: {
      probability: round(recessionProbability, 4), probit: round(probitNow, 4), ebp: lastEbp ? { date: lastEbp.date, value: round(lastEbp.value, 4) } : null,
      band: recessionProbability == null ? null : recessionProbability >= 0.35 ? 'high' : recessionProbability >= 0.2 ? 'elevated' : 'low',
      inversionMonths18: inversionMonths, nowChecks, nowTriggered,
      nowState: nowTriggered >= 2 ? 'likely' : nowTriggered === 1 ? 'watch' : 'clear', coincident,
      history: tuples(sinceMonth(combined)),
      recessions: recessionRanges(usrec),
      method: 'Average of the New York Fed yield-curve probit (Estrella & Trubin: P = N(-0.6045 - 0.7374 × monthly 10y-3m spread)) and the Federal Reserve Board excess-bond-premium model, both 12 months ahead.',
    },
    quadrant, evidence: QUADRANT_EVIDENCE,
    cycle: { phase, checks: cycleChecks, monthsSinceRecession,
      phases: {
        early: { label: 'Early cycle', leaders: ['Consumer discretionary', 'Real estate', 'Industrials', 'Financials'], laggards: ['Utilities', 'Energy', 'Health care'] },
        mid: { label: 'Mid cycle', leaders: ['Technology', 'Communication services', 'Industrials'], laggards: ['Materials', 'Utilities'] },
        late: { label: 'Late cycle', leaders: ['Energy', 'Materials', 'Health care', 'Staples'], laggards: ['Technology', 'Consumer discretionary'] },
        recession: { label: 'Recession', leaders: ['Staples', 'Utilities', 'Health care'], laggards: ['Real estate', 'Technology', 'Industrials'] },
      } },
    inventoryCycle,
    conditions: { score: round(conditionsScore, 3), parts: conditionParts.map((part) => ({ ...part, value: round(part.value, 4), score: round(part.score, 3) })),
      netLiquidity: liquidityNow ? { date: liquidityNow.date, value: round(liquidityNow.value, 0), change13w: liquidity13 ? round(liquidityNow.value - liquidity13.value, 0) : null } : null },
    growthTrend,
    outlook: { score: score100, posture, capped, blocks: blocks.map((block) => ({ ...block, score: round(block.score, 3) })), history: scoreHistory, baseRates },
    lights, lightSummary, yieldCurve,
    // Chart series are [date, value] pairs: monthly averages for long history, weekly for recent detail.
    charts: {
      spread10y3m: monthlyChart(s('T10Y3M'), '1985-01-01'),
      spread10y2y: monthlyChart(s('T10Y2Y'), '1990-01-01'),
      baa: monthlyChart(baa, '1990-01-01'),
      highYield: tuples(weeklySample(s('BAMLH0A0HYM2'), '2000-01-01')),
      nfci: monthlyChart(s('NFCI'), '1990-01-01'),
      claims4w: tuples(weeklySample(claims4, '2015-01-01')),
      unemployment: tuples(since(unrate, '1990-01-01')),
      unemployment12m: tuples(since(unrate.map((row, i) => ({ date: row.date, value: i >= 11 ? mean(unrate.slice(i - 11, i + 1).map(({ value }) => value)) : null })).filter(({ value }) => value != null), '1990-01-01')),
      netLiquidity: tuples(weeklySample(netLiquidity, '2015-01-01')),
      growthImpulse: tuples(since(growth, '2000-01-01')),
      inflationImpulse: tuples(since(inflation, '2000-01-01')),
      coreCpiYoY: tuples(since(coreYoY, '1990-01-01')), cpiYoY: tuples(since(yoy(monthly(s('CPIAUCSL'), 'last')), '1990-01-01')),
      breakeven10y: monthlyChart(s('T10YIE'), '2005-01-01'), realYield10y: monthlyChart(real, '2005-01-01'),
      fedFunds: monthlyChart(s('DFF'), '2000-01-01'),
    },
    sources: MACRO_SERIES.map(({ id, name, group, freq }) => ({ id, name, group, freq, lastDate: latest(s(id))?.date ?? null, observations: s(id).length,
      ageDays: latest(s(id)) ? daysBetween(latest(s(id)).date, today) : null }))
      .concat([{ id: 'EBP', name: 'Excess bond premium (Federal Reserve Board)', group: 'credit', freq: 'monthly', lastDate: latest(ebp)?.date ?? null,
        observations: ebp.length, ageDays: latest(ebp) ? daysBetween(latest(ebp).date, today) : null }]),
  };
}

function weighted(parts) {
  const used = parts.filter(({ score }) => score != null && Number.isFinite(score));
  const total = used.reduce((sum, { weight }) => sum + weight, 0);
  return total ? used.reduce((sum, { score, weight }) => sum + score * weight, 0) / total : null;
}

function change(rows, lag, annualize = 1, absolute = false) {
  return rows.map((row, i) => i >= lag && rows[i - lag].value ? { date: row.date,
    value: absolute ? row.value - rows[i - lag].value : (row.value / rows[i - lag].value) ** annualize - 1 } : null).filter(Boolean);
}

function trendGap(rows, months) {
  return rows.map((row, i) => i >= months - 1 ? { date: row.date, value: row.value - mean(rows.slice(i - months + 1, i + 1).map(({ value }) => value)) } : null).filter(Boolean);
}

function trailingMean(rows, i, count) {
  const slice = rows.slice(Math.max(0, i - count + 1), i + 1).map(({ value }) => value);
  return slice.length >= Math.min(count, 60) ? mean(slice) : null;
}

function surveyComposite(s) {
  const parts = ['GACDFSA066MSFRBPHI', 'GACDISA066MSFRBNY', 'BACTSAMFRBDAL'].map((id) => {
    const rows = monthly(s(id), 'last');
    return { id, rows: rows.map((row, i) => {
      const window = rows.slice(Math.max(0, i - 119), i + 1).map(({ value }) => value);
      const smooth = mean(rows.slice(Math.max(0, i - 2), i + 1).map(({ value }) => value));
      const sd = stdev(window);
      return { date: row.date, value: sd ? (smooth - mean(window)) / sd : 0 };
    }) };
  });
  return compositeByMonth(parts, 2).map(({ date, value }) => ({ date, value }));
}

function recessionRanges(usrec) {
  const ranges = []; let start = null;
  for (let i = 0; i < usrec.length; i++) {
    if (usrec[i].value === 1 && start == null) start = usrec[i].date;
    if (usrec[i].value !== 1 && start != null) { ranges.push({ start, end: usrec[i - 1].date }); start = null; }
  }
  if (start) ranges.push({ start, end: usrec.at(-1).date });
  return ranges.filter(({ end }) => end >= '1985-01-01');
}

function equityScoreHistory({ spyMonthly, unrate, path, combined, baaMonthly, nfci }) {
  const map = (rows) => new Map(rows.map((row) => [row.date.slice(0, 7), row.value]));
  const un = map(unrate); const quad = new Map(path.map((row) => [row.date.slice(0, 7), row])); const prob = map(combined);
  const baaMap = map(baaMonthly); const nfciMap = map(nfci);
  const unList = unrate.map(({ date }) => date.slice(0, 7));
  return spyMonthly.flatMap((row, i) => {
    if (i < 12) return [];
    const month = row.date.slice(0, 7);
    const spy10 = mean(spyMonthly.slice(i - 9, i + 1).map(({ value }) => value));
    const mom = row.value / spyMonthly[i - 12].value - 1;
    const trend = ((row.value > spy10 ? 1 : -1) + Math.sign(mom)) / 2;
    const ui = unList.indexOf(month);
    const un12 = ui >= 11 ? mean(unrate.slice(ui - 11, ui + 1).map(({ value }) => value)) : null;
    const laborUp = un.has(month) && un12 != null ? un.get(month) > un12 : null;
    const q = quad.get(month);
    const labor = laborUp == null ? null : clamp((laborUp ? -0.6 : 0.6) + (q ? clamp(q.growth / 2, -0.4, 0.4) : 0), -1, 1);
    const baaAvg = mean([...baaMap].filter(([key]) => key <= month).slice(-12).map(([, value]) => value));
    const credit = baaMap.has(month) && baaAvg != null ? clamp(-(baaMap.get(month) - baaAvg) / 0.4, -1, 1) : null;
    const conditions = weighted([{ score: nfciMap.has(month) ? clamp(-nfciMap.get(month) / 0.5, -1, 1) : null, weight: 0.4 }, { score: credit, weight: 0.3 }]);
    const p = prob.get(month);
    let score = weighted([
      { score: trend, weight: 0.35 }, { score: conditions, weight: 0.25 }, { score: labor, weight: 0.2 },
      { score: p == null ? null : clamp(1 - 5 * p, -1, 1), weight: 0.1 }, { score: q ? QUADRANTS[q.quadrant].equityTilt : null, weight: 0.1 },
    ]);
    if (score != null && laborUp && row.value <= spy10 && score > 0) score = 0;
    return score == null ? [] : [{ date: row.date, value: Math.round(score * 100) }];
  });
}

// Non-overlapping forward SPY returns after months with a similar score (revised data, so optimistic).
function forwardBaseRates(history, spyMonthly, current) {
  if (current == null || history.length < 24) return null;
  const close = new Map(spyMonthly.map((row) => [row.date.slice(0, 7), row.value]));
  const months = spyMonthly.map(({ date }) => date.slice(0, 7));
  const bucket = (value) => value >= 30 ? 'risk-on' : value <= -30 ? 'risk-off' : 'neutral';
  const target = bucket(current);
  const result = {};
  for (const horizon of [3, 6]) {
    const samples = []; let skipUntil = -1;
    history.forEach(({ date, value }) => {
      const i = months.indexOf(date.slice(0, 7));
      if (i < 0 || i <= skipUntil || i + horizon >= months.length || bucket(value) !== target) return;
      samples.push(close.get(months[i + horizon]) / close.get(months[i]) - 1);
      skipUntil = i + horizon - 1;
    });
    const sorted = [...samples].sort((a, b) => a - b);
    result[`m${horizon}`] = samples.length ? { count: samples.length, median: round(sorted[Math.floor(sorted.length / 2)], 4),
      positive: round(samples.filter((value) => value > 0).length / samples.length, 3), worst: round(sorted[0], 4), best: round(sorted.at(-1), 4) } : null;
  }
  return { bucket: target, ...result, note: 'S&P 500 total return after past months in the same score band. Uses revised data, so treat as context, not a forecast.' };
}

function buildHeadline({ quadrant, recessionProbability, nowTriggered, phase, score100, posture, lightSummary, inventoryCycle }) {
  const parts = [];
  const word = (value, up, down) => Math.abs(value) < 0.25 ? 'roughly flat' : value > 0 ? up : down;
  if (quadrant) {
    parts.push(`${quadrant.label} regime since ${quadrant.sinceDate.slice(0, 7)}: growth ${word(quadrant.growth, 'accelerating', 'slowing')}, inflation ${word(quadrant.inflation, 'accelerating', 'cooling')}.`);
    if (quadrant.raw !== quadrant.key) parts.push(`Latest month leans toward ${QUADRANTS[quadrant.raw].label}; the label switches only after a clear move or two months in a row.`);
  }
  if (recessionProbability != null) parts.push(`12-month recession odds ${Math.round(recessionProbability * 100)}% (${recessionProbability >= 0.35 ? 'high' : recessionProbability >= 0.2 ? 'elevated' : 'low'}); ${nowTriggered ? `${nowTriggered} of 4 "recession now" checks triggered` : 'no "recession now" checks triggered'}.`);
  parts.push(`Business cycle reads ${phase === 'mid' ? 'mid' : phase} cycle${inventoryCycle?.state ? `; inventory cycle ${inventoryCycle.state.label.toLowerCase()}` : ''}.`);
  if (posture) parts.push(`3-6 month equity posture: ${posture.label.toLowerCase()} (${score100 > 0 ? '+' : ''}${score100}). Lights: ${lightSummary.green} green, ${lightSummary.amber} amber, ${lightSummary.red} red.`);
  return parts.join(' ');
}
