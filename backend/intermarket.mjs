// Intermarket analysis across asset classes, sectors, industries, styles, countries and themes (daily ETF bars from EODHD).
import { cvar, downsideCorrelation, downsideDeviation, drawdownStats, ewmaVolatility, logRelative, residualStats, volPercentile, yangZhang } from './risk-metrics.mjs';
import { alignCloses, correlation, ema, linearFit, mean, pctChange, percentileRanks, returns, rrgQuadrant, sma, stdev, weeklyIndexes } from './series-math.mjs';

const e = (symbol, name, group, extra = {}) => ({ symbol, name, group, ...extra });
const ind = (symbol, name, sector) => e(symbol, name, 'industry', { sector });

export const GROUPS = {
  index: { label: 'Major indexes', order: 1 }, sector: { label: 'US sectors', order: 2 }, industry: { label: 'Industries', order: 3 },
  style: { label: 'Styles and factors', order: 4 }, country: { label: 'Countries and regions', order: 5 }, bond: { label: 'Bonds', order: 6 },
  commodity: { label: 'Commodities', order: 7 }, currency: { label: 'Currencies and crypto', order: 8 }, realestate: { label: 'Real estate', order: 9 },
  theme: { label: 'Themes', order: 10 },
};

export const ETF_UNIVERSE = [
  e('SPY', 'S&P 500', 'index'), e('QQQ', 'Nasdaq 100', 'index'), e('DIA', 'Dow 30', 'index'), e('MDY', 'S&P MidCap 400', 'index'),
  e('IWM', 'Russell 2000', 'index'), e('IJR', 'S&P SmallCap 600', 'index'), e('IWC', 'Micro caps', 'index'), e('OEF', 'S&P 100', 'index', { duplicateOf: 'SPY' }),
  e('VTI', 'Total US market', 'index', { duplicateOf: 'SPY' }), e('ACWI', 'All-country world', 'index'), e('ACWX', 'World ex US', 'index'), e('VT', 'Total world', 'index', { duplicateOf: 'ACWI' }),

  e('XLK', 'Technology', 'sector', { sectorKey: 'technology' }), e('XLC', 'Communication services', 'sector', { sectorKey: 'communications' }),
  e('XLY', 'Consumer discretionary', 'sector', { sectorKey: 'discretionary' }), e('XLF', 'Financials', 'sector', { sectorKey: 'financials' }),
  e('XLI', 'Industrials', 'sector', { sectorKey: 'industrials' }), e('XLB', 'Materials', 'sector', { sectorKey: 'materials' }),
  e('XLE', 'Energy', 'sector', { sectorKey: 'energy' }), e('XLV', 'Health care', 'sector', { sectorKey: 'health' }),
  e('XLP', 'Consumer staples', 'sector', { sectorKey: 'staples' }), e('XLU', 'Utilities', 'sector', { sectorKey: 'utilities' }),
  e('XLRE', 'Real estate', 'sector', { sectorKey: 'realestate' }), e('RSPD', 'Discretionary equal weight', 'sector', { duplicateOf: 'XLY' }),
  e('RSPS', 'Staples equal weight', 'sector', { duplicateOf: 'XLP' }),

  ind('SMH', 'Semiconductors', 'Technology'), ind('SOXX', 'Semiconductors (iShares)', 'Technology'), ind('IGV', 'Software', 'Technology'),
  ind('XSW', 'Software equal weight', 'Technology'), ind('FDN', 'Internet', 'Technology'), ind('IYZ', 'Telecom', 'Communication services'),
  ind('XBI', 'Biotech equal weight', 'Health care'), ind('IBB', 'Biotech', 'Health care'), ind('IHI', 'Medical devices', 'Health care'),
  ind('IHF', 'Health care providers', 'Health care'), ind('XPH', 'Pharmaceuticals', 'Health care'),
  ind('XHB', 'Homebuilders and suppliers', 'Consumer discretionary'), ind('ITB', 'Home construction', 'Consumer discretionary'),
  ind('XRT', 'Retail', 'Consumer discretionary'), ind('PEJ', 'Leisure and entertainment', 'Consumer discretionary'), ind('JETS', 'Airlines', 'Industrials'),
  ind('KRE', 'Regional banks', 'Financials'), ind('KBE', 'Banks', 'Financials'), ind('KIE', 'Insurance', 'Financials'), ind('IAI', 'Brokers and exchanges', 'Financials'),
  ind('KCE', 'Capital markets', 'Financials'), ind('REM', 'Mortgage REITs', 'Financials'),
  ind('ITA', 'Aerospace and defense', 'Industrials'), ind('XAR', 'Aerospace and defense equal weight', 'Industrials'), ind('IYT', 'Transportation', 'Industrials'),
  ind('XTN', 'Transportation equal weight', 'Industrials'), ind('PAVE', 'Infrastructure', 'Industrials'), ind('PHO', 'Water', 'Utilities'),
  ind('XME', 'Metals and mining', 'Materials'), ind('SLX', 'Steel', 'Materials'), ind('COPX', 'Copper miners', 'Materials'), ind('GDX', 'Gold miners', 'Materials'),
  ind('GDXJ', 'Junior gold miners', 'Materials'), ind('SIL', 'Silver miners', 'Materials'), ind('URA', 'Uranium', 'Energy'), ind('WOOD', 'Timber', 'Materials'),
  ind('MOO', 'Agribusiness', 'Consumer staples'), ind('XOP', 'Oil and gas producers', 'Energy'), ind('XES', 'Oil services equal weight', 'Energy'),
  ind('OIH', 'Oil services', 'Energy'), ind('AMLP', 'Pipelines (MLPs)', 'Energy'),

  e('IWF', 'Large growth', 'style', { styleKey: 'large-growth' }), e('IWD', 'Large value', 'style', { styleKey: 'large-value' }),
  e('IWP', 'Mid growth', 'style', { styleKey: 'mid-growth' }), e('IWS', 'Mid value', 'style', { styleKey: 'mid-value' }),
  e('IWO', 'Small growth', 'style', { styleKey: 'small-growth' }), e('IWN', 'Small value', 'style', { styleKey: 'small-value' }),
  e('IJK', 'S&P mid growth', 'style', { duplicateOf: 'IWP' }), e('IJJ', 'S&P mid value', 'style', { duplicateOf: 'IWS' }), e('IJS', 'S&P small value', 'style', { duplicateOf: 'IWN' }),
  e('MTUM', 'Momentum factor', 'style'), e('QUAL', 'Quality factor', 'style'), e('SPHQ', 'S&P quality', 'style', { duplicateOf: 'QUAL' }),
  e('VLUE', 'Value factor', 'style'), e('SIZE', 'Size factor', 'style'), e('USMV', 'Minimum volatility', 'style'), e('SPLV', 'Low volatility', 'style'),
  e('SPHB', 'High beta', 'style'), e('RSP', 'S&P 500 equal weight', 'style'), e('DVY', 'High dividend', 'style'), e('SCHD', 'Dividend quality', 'style'),
  e('VIG', 'Dividend growth', 'style'), e('NOBL', 'Dividend aristocrats', 'style'), e('COWZ', 'Free cash flow', 'style'), e('IPO', 'New issues', 'style'),

  e('EFA', 'Developed ex US', 'country', { region: 'Developed' }), e('VEA', 'Developed ex US (Vanguard)', 'country', { region: 'Developed', duplicateOf: 'EFA' }),
  e('EEM', 'Emerging markets', 'country', { region: 'Emerging' }), e('VWO', 'Emerging markets (Vanguard)', 'country', { region: 'Emerging', duplicateOf: 'EEM' }),
  e('VGK', 'Europe', 'country', { region: 'Developed' }), e('EZU', 'Eurozone', 'country', { region: 'Developed', duplicateOf: 'VGK' }),
  e('ILF', 'Latin America', 'country', { region: 'Emerging' }),
  ...[['EWJ', 'Japan'], ['EWG', 'Germany'], ['EWU', 'United Kingdom'], ['EWQ', 'France'], ['EWI', 'Italy'], ['EWP', 'Spain'], ['EWL', 'Switzerland'],
    ['EWD', 'Sweden'], ['EWN', 'Netherlands'], ['EWA', 'Australia'], ['EWC', 'Canada'], ['EWH', 'Hong Kong'], ['EWS', 'Singapore'], ['EIS', 'Israel']]
    .map(([symbol, name]) => e(symbol, name, 'country', { region: 'Developed' })),
  ...[['FXI', 'China large caps'], ['MCHI', 'China'], ['KWEB', 'China internet'], ['INDA', 'India'], ['EWZ', 'Brazil'], ['EWW', 'Mexico'], ['EWY', 'South Korea'],
    ['EWT', 'Taiwan'], ['EWM', 'Malaysia'], ['EZA', 'South Africa'], ['TUR', 'Turkey'], ['EIDO', 'Indonesia'], ['THD', 'Thailand'], ['EPOL', 'Poland'],
    ['KSA', 'Saudi Arabia'], ['ECH', 'Chile'], ['ARGT', 'Argentina'], ['GREK', 'Greece'], ['VNM', 'Vietnam']]
    .map(([symbol, name]) => e(symbol, name, 'country', { region: 'Emerging', ...(symbol === 'FXI' && { duplicateOf: 'MCHI' }) })),

  e('BIL', 'T-bills 1-3 month', 'bond', { duration: 0.1 }), e('SHY', 'Treasuries 1-3 year', 'bond', { duration: 1.9 }), e('IEI', 'Treasuries 3-7 year', 'bond', { duration: 4.5 }),
  e('IEF', 'Treasuries 7-10 year', 'bond', { duration: 7.5 }), e('TLT', 'Treasuries 20+ year', 'bond', { duration: 16 }), e('EDV', 'Long zero-coupon Treasuries', 'bond', { duration: 24, duplicateOf: 'TLT' }),
  e('TIP', 'Inflation-protected Treasuries', 'bond'), e('VTIP', 'Short TIPS', 'bond'), e('AGG', 'US aggregate bonds', 'bond'), e('BND', 'Total bond (Vanguard)', 'bond', { duplicateOf: 'AGG' }),
  e('MBB', 'Mortgage-backed', 'bond'), e('LQD', 'Investment-grade corporates', 'bond'), e('VCIT', 'Intermediate corporates', 'bond', { duplicateOf: 'LQD' }),
  e('HYG', 'High yield', 'bond'), e('JNK', 'High yield (SPDR)', 'bond', { duplicateOf: 'HYG' }), e('BKLN', 'Senior loans', 'bond'), e('CWB', 'Convertibles', 'bond'),
  e('PFF', 'Preferred stock', 'bond'), e('EMB', 'EM dollar bonds', 'bond'), e('EMLC', 'EM local bonds', 'bond'), e('BWX', 'International Treasuries', 'bond'),
  e('BNDX', 'International bonds hedged', 'bond'), e('MUB', 'Municipal bonds', 'bond'),

  e('DBC', 'Broad commodities', 'commodity'), e('GSG', 'GSCI commodities', 'commodity', { duplicateOf: 'DBC' }), e('PDBC', 'Commodities (no K-1)', 'commodity', { duplicateOf: 'DBC' }),
  e('GLD', 'Gold', 'commodity'), e('IAU', 'Gold (iShares)', 'commodity', { duplicateOf: 'GLD' }), e('SLV', 'Silver', 'commodity'), e('PPLT', 'Platinum', 'commodity'),
  e('PALL', 'Palladium', 'commodity'), e('CPER', 'Copper', 'commodity'), e('DBB', 'Base metals', 'commodity'), e('DBE', 'Energy commodities', 'commodity'),
  e('USO', 'WTI crude oil', 'commodity'), e('BNO', 'Brent crude oil', 'commodity', { duplicateOf: 'USO' }), e('UNG', 'Natural gas', 'commodity'),
  e('DBA', 'Agriculture', 'commodity'), e('CORN', 'Corn', 'commodity'), e('WEAT', 'Wheat', 'commodity'),

  e('UUP', 'US dollar', 'currency'), e('FXE', 'Euro', 'currency'), e('FXY', 'Japanese yen', 'currency'), e('FXB', 'British pound', 'currency'),
  e('FXA', 'Australian dollar', 'currency'), e('FXC', 'Canadian dollar', 'currency'), e('FXF', 'Swiss franc', 'currency'),
  e('IBIT', 'Bitcoin', 'currency'), e('BITO', 'Bitcoin futures', 'currency', { duplicateOf: 'IBIT' }), e('ETHA', 'Ether', 'currency'),

  e('VNQ', 'US REITs', 'realestate'), e('VNQI', 'International REITs', 'realestate'), e('REET', 'Global REITs', 'realestate', { duplicateOf: 'VNQ' }),

  e('ARKK', 'Disruptive innovation', 'theme'), e('ARKG', 'Genomics', 'theme'), e('ROBO', 'Robotics and automation', 'theme'), e('BOTZ', 'Robotics and AI', 'theme', { duplicateOf: 'ROBO' }),
  e('AIQ', 'Artificial intelligence', 'theme'), e('CIBR', 'Cybersecurity', 'theme'), e('HACK', 'Cybersecurity (ETFMG)', 'theme', { duplicateOf: 'CIBR' }),
  e('SKYY', 'Cloud computing', 'theme'), e('CLOU', 'Cloud (Global X)', 'theme', { duplicateOf: 'SKYY' }), e('FINX', 'Fintech', 'theme'), e('IPAY', 'Digital payments', 'theme'),
  e('BLOK', 'Blockchain', 'theme'), e('ICLN', 'Clean energy', 'theme'), e('TAN', 'Solar', 'theme'), e('LIT', 'Lithium and batteries', 'theme'), e('NLR', 'Nuclear', 'theme'),
  e('GRID', 'Power grid', 'theme'), e('QTUM', 'Quantum computing', 'theme'), e('DRIV', 'Autonomous and EV', 'theme'), e('SRVR', 'Data centers', 'theme'),
  e('ESPO', 'Video games and esports', 'theme'), e('UFO', 'Space', 'theme'), e('SHLD', 'Defense technology', 'theme'), e('MAGS', 'Magnificent Seven', 'theme'),
];

// Intermarket ratios. riskOn: +1 when a rising ratio is a risk-on sign, -1 when it is a defensive sign, 0 when context only.
export const RATIOS = [
  { id: 'XLY:XLP', a: 'XLY', b: 'XLP', theme: 'Offense vs defense', up: 'Consumers spending on wants over needs: risk appetite', riskOn: 1 },
  { id: 'RSPD:RSPS', a: 'RSPD', b: 'RSPS', theme: 'Offense vs defense', up: 'Same test, equal weight (no Amazon/Tesla skew)', riskOn: 1 },
  { id: 'SPHB:SPLV', a: 'SPHB', b: 'SPLV', theme: 'Risk appetite', up: 'Investors paying up for high beta', riskOn: 1 },
  { id: 'CYC:DEF', a: ['XLY', 'XLI', 'XLB', 'XLF'], b: ['XLP', 'XLU', 'XLV'], theme: 'Cyclicals vs defensives', up: 'Market pricing stronger growth', riskOn: 1 },
  { id: 'XLU:SPY', a: 'XLU', b: 'SPY', theme: 'Defensive warning', up: 'Utilities leading: caution, often ahead of volatility', riskOn: -1 },
  { id: 'HYG:IEF', a: 'HYG', b: 'IEF', theme: 'Credit', up: 'Credit investors comfortable taking default risk', riskOn: 1 },
  { id: 'LQD:IEF', a: 'LQD', b: 'IEF', theme: 'Credit', up: 'Investment-grade credit firm against Treasuries', riskOn: 1 },
  { id: 'SPY:TLT', a: 'SPY', b: 'TLT', theme: 'Stocks vs bonds', up: 'Stocks preferred to long bonds', riskOn: 1 },
  { id: 'TIP:IEF', a: 'TIP', b: 'IEF', theme: 'Inflation', up: 'Inflation expectations rising', riskOn: 0 },
  { id: 'DBC:IEF', a: 'DBC', b: 'IEF', theme: 'Inflation', up: 'Commodities beating bonds: inflationary pressure', riskOn: 0 },
  { id: 'XLE:SPY', a: 'XLE', b: 'SPY', theme: 'Inflation', up: 'Energy leadership: late-cycle or supply shock', riskOn: 0 },
  { id: 'IWF:IWD', a: 'IWF', b: 'IWD', theme: 'Growth vs value', up: 'Growth leading value', riskOn: 0 },
  { id: 'IWO:IWN', a: 'IWO', b: 'IWN', theme: 'Growth vs value', up: 'Small growth leading small value: speculative appetite', riskOn: 1 },
  { id: 'IWM:SPY', a: 'IWM', b: 'SPY', theme: 'Small vs large', up: 'Small caps leading: broad risk appetite and easier credit', riskOn: 1 },
  { id: 'RSP:SPY', a: 'RSP', b: 'SPY', theme: 'Breadth', up: 'Average stock beating the cap-weighted index: wide participation', riskOn: 1 },
  { id: 'CPER:GLD', a: 'CPER', b: 'GLD', theme: 'Growth vs fear', up: 'Industrial demand beating safe-haven demand', riskOn: 1 },
  { id: 'GLD:SLV', a: 'GLD', b: 'SLV', theme: 'Growth vs fear', up: 'Gold beating silver: stress, weak industrial demand', riskOn: -1 },
  { id: 'SMH:SPY', a: 'SMH', b: 'SPY', theme: 'Economy', up: 'Semiconductors leading: tech capex cycle strong', riskOn: 1 },
  { id: 'XHB:SPY', a: 'XHB', b: 'SPY', theme: 'Economy', up: 'Housing-related stocks leading: rate-sensitive demand improving', riskOn: 1 },
  { id: 'KRE:SPY', a: 'KRE', b: 'SPY', theme: 'Economy', up: 'Regional banks leading: credit and yield curve healthy', riskOn: 1 },
  { id: 'IYT:SPY', a: 'IYT', b: 'SPY', theme: 'Economy', up: 'Transports leading: goods moving (Dow Theory)', riskOn: 1 },
  { id: 'EEM:SPY', a: 'EEM', b: 'SPY', theme: 'Global', up: 'Emerging markets leading: global growth, weaker dollar', riskOn: 1 },
  { id: 'ACWX:SPY', a: 'ACWX', b: 'SPY', theme: 'Global', up: 'Leadership moving abroad', riskOn: 0 },
  { id: 'TLT:SHY', a: 'TLT', b: 'SHY', theme: 'Duration', up: 'Long yields falling faster: growth worries or easing', riskOn: -1 },
  { id: 'UUP', a: 'UUP', b: null, theme: 'Dollar', up: 'Dollar strengthening: tighter global liquidity, commodity headwind', riskOn: -1 },
];

// Fidelity sector returns relative to the market by cycle phase (geometric average, 1962-2016), in percent.
export const FIDELITY_PHASES = {
  early: { discretionary: 14, financials: 3, realestate: 8, industrials: 5, technology: 3, materials: 4.5, staples: -1, health: -5.5, energy: -8, utilities: -10.5, communications: -7 },
  mid: { discretionary: -1.75, financials: 1.8, realestate: -0.9, industrials: 0.25, technology: 2, materials: -3.4, staples: -0.5, health: 0.6, energy: -0.25, utilities: -2, communications: -0.5 },
  late: { discretionary: -7, financials: 0.5, realestate: 2, industrials: 0.5, technology: -6, materials: 5, staples: 5, health: 7, energy: 14.5, utilities: 4.75, communications: -5.5 },
  recession: { discretionary: 0, financials: -4, realestate: -11, industrials: -6, technology: -6.5, materials: -3, staples: 14, health: 6, energy: -1, utilities: 9.5, communications: 3 },
};

const PRING_STAGES = {
  'up/down/down': { stage: 1, text: 'Bonds turning up first; stocks and commodities still falling. Late recession.', leaders: ['TLT', 'XLU', 'XLP'] },
  'up/up/down': { stage: 2, text: 'Stocks join bonds; commodities still weak. Early recovery.', leaders: ['XLF', 'XLY', 'XLK', 'XHB'] },
  'up/up/up': { stage: 3, text: 'Everything rising. Full recovery.', leaders: ['XLK', 'XLI', 'XLB'] },
  'down/up/up': { stage: 4, text: 'Bonds roll over as inflation builds; stocks and commodities rise. Mid-to-late expansion.', leaders: ['XLI', 'XLB', 'XLE'] },
  'down/down/up': { stage: 5, text: 'Stocks roll over; only commodities rising. Late expansion.', leaders: ['XLE', 'DBC', 'XLP', 'XLV'] },
  'down/down/down': { stage: 6, text: 'Everything falling; cash is king. Early recession.', leaders: ['BIL', 'XLP', 'XLV'] },
};

const MACRO_TICKERS = {
  goldilocks: { favored: ['XLK', 'XLY', 'IWF', 'IWM', 'TLT', 'QQQ'], avoid: ['DBC', 'XLU', 'UUP'] },
  overheat: { favored: ['XLE', 'XLB', 'XLI', 'XLF', 'DBC', 'IWD'], avoid: ['TLT', 'XLU', 'XLP'] },
  stagflation: { favored: ['GLD', 'DBC', 'XLE', 'XLU', 'XLP', 'BIL'], avoid: ['IWM', 'XLY', 'ARKK'] },
  slowdown: { favored: ['TLT', 'XLU', 'XLP', 'XLV', 'QUAL', 'USMV'], avoid: ['XLE', 'XLB', 'DBC', 'IWM'] },
};

const round = (value, digits = 4) => value == null || !Number.isFinite(value) ? null : Math.round(value * 10 ** digits) / 10 ** digits;
const finite = (value) => typeof value === 'number' && Number.isFinite(value);
const ROWS_WINDOW = 1512; // about six years of sessions

function spearman(a, b) {
  const rank = (values) => { const order = values.map((value, i) => [value, i]).sort((x, y) => x[0] - y[0]); const out = []; order.forEach(([, i], r) => { out[i] = r; }); return out; };
  return correlation(rank(a), rank(b));
}

// Per-ETF series aligned to SPY sessions. OHLC are scaled by adjusted/close so ranges match the adjusted closes.
function prepareSeries(dates, bars) {
  const byDate = new Map(bars.map((bar) => [bar.date, bar]));
  const close = alignCloses(dates, bars);
  const open = []; const high = []; const low = []; const volume = []; const raw = [];
  for (let i = 0; i < dates.length; i++) {
    const bar = byDate.get(dates[i]);
    const factor = bar ? bar.adjClose / bar.close : null;
    open.push(bar && bar.open ? bar.open * factor : close[i]);
    high.push(bar && bar.high ? bar.high * factor : close[i]);
    low.push(bar && bar.low ? bar.low * factor : close[i]);
    volume.push(bar ? bar.volume : null);
    raw.push(bar ? bar.close : null);
  }
  return { open, close, high, low, volume, raw, first: close.findIndex(finite) };
}

function atr(series, at, period = 14) {
  const ranges = [];
  for (let i = Math.max(1, at - period + 1); i <= at; i++) {
    const { high, low, close } = series;
    if (![high[i], low[i], close[i - 1]].every(finite)) continue;
    ranges.push(Math.max(high[i] - low[i], Math.abs(high[i] - close[i - 1]), Math.abs(low[i] - close[i - 1])));
  }
  return ranges.length >= period / 2 ? mean(ranges) : null;
}

function volatility(close, at, period) {
  const logs = [];
  for (let i = at - period + 1; i <= at; i++) if (i > 0 && finite(close[i]) && finite(close[i - 1])) logs.push(Math.log(close[i] / close[i - 1]));
  return logs.length >= period * 0.8 ? stdev(logs) * Math.sqrt(252) : null;
}

const window = (values, at, n) => values.slice(Math.max(0, at - n + 1), at + 1);

// Trend score 0-5: above SMA20, SMA50, SMA200; SMA50 above SMA200; SMA200 rising over 21 sessions.
function trendScore(close, averages, at) {
  const { s20, s50, s200 } = averages;
  if (![close[at], s20[at], s50[at], s200[at], s200[at - 21]].every(finite)) return null;
  return [close[at] > s20[at], close[at] > s50[at], close[at] > s200[at], s50[at] > s200[at], s200[at] > s200[at - 21]].filter(Boolean).length;
}

function blendMomentum(close, at) {
  const parts = [21, 63, 126, 189, 252].map((lag) => pctChange(close, lag, at));
  return parts.every(finite) ? mean(parts) : null;
}

function keller13612(close, at) {
  const [m1, m3, m6, m12] = [21, 63, 126, 252].map((lag) => pctChange(close, lag, at));
  return [m1, m3, m6, m12].every(finite) ? (12 * m1 + 4 * m3 + 2 * m6 + m12) / 4 : null;
}

function metricsAt(entry, series, benchmark, at, dates) {
  const { close, high, low, volume, raw } = series;
  if (!finite(close[at]) || at - series.first < 63) return null;
  const averages = series.averages;
  const r = (lag) => pctChange(close, lag, at);
  const b = (lag) => pctChange(benchmark.close, lag, at);
  const ytdIndex = dates.findIndex((date) => date.slice(0, 4) === dates[at].slice(0, 4));
  const ytdBase = ytdIndex > 0 ? close[ytdIndex - 1] : null;
  const high252 = Math.max(...window(close, at, 252).filter(finite));
  const low252 = Math.min(...window(close, at, 252).filter(finite));
  const atr14 = atr(series, at);
  const ema21 = series.ema21[at];
  const dailyA = window(series.daily, at, 252); const dailyB = window(benchmark.daily, at, 252);
  const cov = (a, bb) => { const pairs = a.map((v, i) => [v, bb[i]]).filter(([x, y]) => finite(x) && finite(y)); if (pairs.length < 40) return null;
    const mx = mean(pairs.map(([x]) => x)); const my = mean(pairs.map(([, y]) => y));
    return { cov: pairs.reduce((s, [x, y]) => s + (x - mx) * (y - my), 0) / (pairs.length - 1), varB: pairs.reduce((s, [, y]) => s + (y - my) ** 2, 0) / (pairs.length - 1), pairs }; };
  const c252 = cov(dailyA, dailyB);
  const up = c252?.pairs.filter(([, y]) => y > 0) || []; const down = c252?.pairs.filter(([, y]) => y < 0) || [];
  const fit = linearFit(window(close, at, 126).map((value) => finite(value) ? Math.log(value) : null));
  const weekly = series.weeklyIdx.filter((index) => index <= at).slice(-27);
  const upWeeks = weekly.slice(1).filter((index, k) => close[index] > close[weekly[k]]).length;
  // Money flow (CMF) and up/down volume on raw prices with volume.
  let mfv = 0; let vol = 0; let upVol = 0; let downVol = 0; let dollar5 = 0; let dollar63 = 0; let n5 = 0; let n63 = 0;
  for (let i = at - 62; i <= at; i++) {
    if (i < 1 || !finite(volume[i]) || !finite(high[i]) || !finite(low[i])) continue;
    if (i > at - 21) {
      const range = high[i] - low[i];
      if (range > 0) mfv += (((close[i] - low[i]) - (high[i] - close[i])) / range) * volume[i];
      vol += volume[i];
    }
    if (i > at - 50 && finite(close[i - 1])) { if (close[i] > close[i - 1]) upVol += volume[i]; else if (close[i] < close[i - 1]) downVol += volume[i]; }
    const dv = (raw[i] || close[i]) * volume[i];
    dollar63 += dv; n63++;
    if (i > at - 5) { dollar5 += dv; n5++; }
  }
  const vol60 = volatility(close, at, 60);
  const r126 = r(126);
  const year = drawdownStats(close, at, 252);
  const full = drawdownStats(close, at, close.length);
  const residual = residualStats(series.daily, benchmark.daily, at);
  const daily252 = window(series.daily, at, 252);
  const downsideVol = downsideDeviation(window(series.daily, at, 126));
  const corr63 = correlation(window(series.daily, at, 63), window(benchmark.daily, at, 63));
  const corr252 = correlation(dailyA, dailyB);
  const r252 = r(252);
  const relative = series.rs.map((value) => value);
  const rsHigh = Math.max(...window(relative, at, 252).filter(finite));
  return {
    close: round(close[at], 4), price: round(raw[at] ?? null, 4),
    r1d: round(r(1)), r1w: round(r(5)), r1m: round(r(21)), r3m: round(r(63)), r6m: round(r(126)), r12m: round(r(252)),
    ytd: round(ytdBase ? close[at] / ytdBase - 1 : null),
    mom12_1: round(at >= 252 && finite(close[at - 21]) && finite(close[at - 252]) ? close[at - 21] / close[at - 252] - 1 : null),
    blend: round(blendMomentum(close, at)), k13612: round(keller13612(close, at)),
    ex1m: round(finite(r(21)) && finite(b(21)) ? r(21) - b(21) : null), ex3m: round(finite(r(63)) && finite(b(63)) ? r(63) - b(63) : null),
    ex6m: round(finite(r126) && finite(b(126)) ? r126 - b(126) : null),
    trend: trendScore(close, averages, at),
    vs20: round(finite(averages.s20[at]) ? close[at] / averages.s20[at] - 1 : null), vs50: round(finite(averages.s50[at]) ? close[at] / averages.s50[at] - 1 : null),
    vs200: round(finite(averages.s200[at]) ? close[at] / averages.s200[at] - 1 : null),
    slope50: round(finite(averages.s50[at]) && finite(averages.s50[at - 21]) ? averages.s50[at] / averages.s50[at - 21] - 1 : null),
    slope200: round(finite(averages.s200[at]) && finite(averages.s200[at - 21]) ? averages.s200[at] / averages.s200[at - 21] - 1 : null),
    dirShort: dir(close[at], averages.s20[at], averages.s20[at - 5]), dirMid: dir(close[at], averages.s50[at], averages.s50[at - 10]),
    dirLong: dir(close[at], averages.s200[at], averages.s200[at - 21]),
    offHigh: round(close[at] / high252 - 1), rangePos: round(high252 > low252 ? (close[at] - low252) / (high252 - low252) : null),
    drawdown: round(full.current), maxDrawdown1y: round(year.max), ulcer: round(year.ulcer), daysSinceHigh: year.daysSincePeak,
    pctOfHigh: round(close[at] / high252), atrOffHigh: round(atr14 ? (high252 - close[at]) / atr14 : null, 2),
    rel3m: round(logRelative(close, benchmark.close, 63, at)), rel6m: round(logRelative(close, benchmark.close, 126, at)),
    alpha3m: round(residual.alpha3m), alpha6m: round(residual.alpha6m), residualMomentum: round(residual.residualMomentum, 3),
    rsNewHigh: finite(relative[at]) && relative[at] >= rsHigh * 0.999,
    mansfield: round(series.mansfield[at]),
    vol20: round(volatility(close, at, 20)), vol60: round(vol60), atrPct: round(atr14 && close[at] ? atr14 / close[at] : null),
    volYZ: round(yangZhang(series, at, 63)), volEwma: round(ewmaVolatility(daily252)), volPct: round(volPercentile(close, at), 1),
    downsideVol: round(downsideVol), cvar95: round(cvar(daily252, 0.05)),
    sortino6m: round(finite(r126) && downsideVol ? (Math.log1p(r126) * 2) / downsideVol : null, 3),
    stopRisk: round(atr14 && close[at] ? (3 * atr14) / close[at] : null),
    riskAdj: round(finite(r126) && vol60 ? r126 / (vol60 * Math.sqrt(0.5)) : null),
    corr63: round(corr63, 3),
    corr126: round(correlation(window(series.daily, at, 126), window(benchmark.daily, at, 126)), 3),
    corr252: round(corr252, 3), corrShift: round(finite(corr63) && finite(corr252) ? corr63 - corr252 : null, 3),
    downCorr: round(downsideCorrelation(series.daily, benchmark.daily, at, 252), 3),
    beta: round(residual.beta ?? (c252 && c252.varB ? c252.cov / c252.varB : null), 3),
    upCapture: round(up.length > 20 ? mean(up.map(([x]) => x)) / mean(up.map(([, y]) => y)) : null, 3),
    downCapture: round(down.length > 20 ? mean(down.map(([x]) => x)) / mean(down.map(([, y]) => y)) : null, 3),
    extended: round(atr14 && finite(ema21) ? (close[at] - ema21) / atr14 : null, 2),
    r2: round(fit.r2, 3), trendQuality: round(fit.slope != null ? fit.slope * 252 * fit.r2 : null, 3),
    upWeeks: weekly.length > 10 ? round(upWeeks / (weekly.length - 1), 3) : null,
    cmf: round(vol ? mfv / vol : null, 3), udVolume: round(downVol ? upVol / downVol : null, 3),
    volumeSurge: round(n5 && n63 && dollar63 ? (dollar5 / n5) / (dollar63 / n63) : null, 3),
    dollarVolume: round(n63 ? dollar63 / n63 : null, 0),
    // Martin ratio (Ulcer performance index): a year of log return per unit of drawdown pain.
    rewardRisk: round(finite(r252) && year.ulcer ? Math.log1p(r252) / Math.max(year.ulcer, 0.005) : null, 2),
    faberUp: series.monthEnd ? monthTrend(series, at, dates) : null,
  };
}

function dir(price, average, prior) {
  if (![price, average, prior].every(finite)) return null;
  const rising = average > prior;
  return price > average && rising ? 'up' : price < average && !rising ? 'down' : 'flat';
}

// Faber: month-end close above its 10-month average (uses completed months plus the current close).
function monthTrend(series, at, dates) {
  const ends = series.monthEnd.filter((index) => index < at && dates[index].slice(0, 7) !== dates[at].slice(0, 7)).slice(-9);
  const closes = [...ends.map((index) => series.close[index]), series.close[at]];
  return closes.length === 10 && closes.every(finite) ? series.close[at] > mean(closes) : null;
}

const monthEnds = (dates) => dates.flatMap((date, i) => i === dates.length - 1 || dates[i + 1].slice(0, 7) !== date.slice(0, 7) ? [i] : []);

// Weekly RRG with 14-week normalization (community approximation of the JdK method).
function rrg(series, benchmark, weeklyIdx) {
  const rs = weeklyIdx.map((i) => finite(series.close[i]) && finite(benchmark.close[i]) ? (100 * series.close[i]) / benchmark.close[i] : null);
  const smooth = ema(rs, 3).map((value, i) => finite(rs[i]) ? value : null);
  const n = 14;
  const z = (values, i) => {
    const slice = values.slice(Math.max(0, i - n + 1), i + 1).filter(finite);
    if (!finite(values[i]) || slice.length < n) return null;
    const sd = stdev(slice);
    return 100 + (sd ? (values[i] - mean(slice)) / sd : 0);
  };
  const ratio = smooth.map((_, i) => z(smooth, i));
  const rawDelta = ratio.map((value, i) => i && finite(value) && finite(ratio[i - 1]) ? value - ratio[i - 1] : null);
  const delta = ema(rawDelta, 3).map((value, i) => finite(rawDelta[i]) ? value : null);
  const momentum = delta.map((_, i) => z(delta, i));
  return { ratio, momentum };
}

function headingOf(points) {
  const valid = points.filter((point) => finite(point.ratio) && finite(point.momentum));
  if (valid.length < 3) return null;
  const a = valid.at(-3); const b = valid.at(-1);
  const degrees = (Math.atan2(b.momentum - a.momentum, b.ratio - a.ratio) * 180) / Math.PI;
  return round((degrees + 360) % 360, 1);
}

// Rotation is usually clockwise: improving → leading → weakening → lagging.
const NEXT_QUADRANT = { improving: 'leading', leading: 'weakening', weakening: 'lagging', lagging: 'improving' };

function ratioSeries(def, closes) {
  const pick = (side) => {
    if (side == null) return null;
    const list = Array.isArray(side) ? side : [side];
    const all = list.map((symbol) => closes[symbol]).filter(Boolean);
    if (all.length !== list.length) return null;
    const base = all.map((series) => series.find(finite));
    return all[0].map((_, i) => { const values = all.map((series, k) => finite(series[i]) ? series[i] / base[k] : null); return values.every(finite) ? mean(values) : null; });
  };
  const a = pick(def.a); const b = def.b == null ? null : pick(def.b);
  if (!a || (def.b != null && !b)) return null;
  return a.map((value, i) => def.b == null ? value : finite(value) && finite(b[i]) && b[i] ? value / b[i] : null);
}

function ratioState(values) {
  const at = values.length - 1;
  const s50 = sma(values, 50);
  if (![values[at], s50[at], s50[at - 21]].every(finite)) return { state: null };
  const above = values[at] > s50[at]; const rising = s50[at] > s50[at - 21];
  const logs = window(values, at, 252).filter(finite).map(Math.log);
  const sd = stdev(logs);
  return { state: above && rising ? 'up' : !above && !rising ? 'down' : 'mixed', vs50: values[at] / s50[at] - 1,
    change1m: pctChange(values, 21), change3m: pctChange(values, 63), change6m: pctChange(values, 126),
    z: sd ? (Math.log(values[at]) - mean(logs)) / sd : null };
}

export function computeIntermarket(barsBySymbol, { macro = null, benchmarkSymbol = 'SPY' } = {}) {
  const benchBars = barsBySymbol[benchmarkSymbol] || [];
  if (benchBars.length < 300) return { asOf: null, error: 'Not enough SPY history to align intermarket data', rows: [] };
  const allDates = benchBars.map(({ date }) => date);
  const dates = allDates.slice(-ROWS_WINDOW);
  const at = dates.length - 1;
  const weeklyIdx = weeklyIndexes(dates);
  const monthEndIdx = monthEnds(dates);
  const seriesMap = {};
  const universe = ETF_UNIVERSE.filter(({ symbol }) => (barsBySymbol[symbol] || []).length);
  const benchmark = prepareSeries(dates, benchBars);
  benchmark.daily = returns(benchmark.close);
  for (const entry of universe) {
    const series = prepareSeries(dates, barsBySymbol[entry.symbol]);
    series.daily = returns(series.close);
    series.averages = { s20: sma(series.close, 20), s50: sma(series.close, 50), s200: sma(series.close, 200) };
    series.ema21 = ema(series.close, 21);
    series.rs = series.close.map((value, i) => finite(value) && finite(benchmark.close[i]) ? value / benchmark.close[i] : null);
    const rsWeekly = weeklyIdx.map((i) => series.rs[i]);
    const rsSma = sma(rsWeekly, 52);
    series.mansfield = new Array(dates.length).fill(null);
    weeklyIdx.forEach((i, k) => { if (finite(rsWeekly[k]) && finite(rsSma[k])) series.mansfield[i] = (rsWeekly[k] / rsSma[k] - 1) * 100; });
    for (let i = 1; i < dates.length; i++) if (series.mansfield[i] == null) series.mansfield[i] = series.mansfield[i - 1];
    series.weeklyIdx = weeklyIdx; series.monthEnd = monthEndIdx;
    series.rrg = rrg(series, benchmark, weeklyIdx);
    seriesMap[entry.symbol] = series;
  }

  // Rows with metrics and RRG
  let rows = universe.map((entry) => {
    const series = seriesMap[entry.symbol];
    const metrics = metricsAt(entry, series, benchmark, at, dates);
    if (!metrics) return { ...entry, insufficient: true, firstDate: dates[Math.max(0, series.first)] ?? null };
    const tail = weeklyIdx.slice(-10).map((i, k) => {
      const index = weeklyIdx.length - 10 + k;
      return { date: dates[i], ratio: round(series.rrg.ratio[index], 2), momentum: round(series.rrg.momentum[index], 2) };
    });
    const last = tail.at(-1);
    const quadrant = rrgQuadrant(last?.ratio, last?.momentum);
    const heading = headingOf(tail);
    const spark = weeklyIdx.slice(-52).map((i) => round(series.close[i], 4));
    return { ...entry, ...metrics, history: Math.min(dates.length, (barsBySymbol[entry.symbol] || []).length), firstDate: barsBySymbol[entry.symbol][0]?.date,
      rrg: { ratio: last?.ratio ?? null, momentum: last?.momentum ?? null, quadrant, heading, next: quadrant ? NEXT_QUADRANT[quadrant] : null, tail },
      spark };
  });

  // Ranks and composite score (duplicates are shown but not ranked)
  const ranked = rows.filter((row) => !row.insufficient && !row.duplicateOf);
  const rankField = (field) => { const ranks = percentileRanks(ranked.map((row) => row[field])); ranked.forEach((row, i) => { row[`${field}Rank`] = ranks[i]; }); };
  for (const row of ranked) {
    row.rsComposite = mean([row.ex1m, row.ex3m, row.ex6m].filter(finite));
    row.stability = finite(row.r2) && finite(row.r6m) ? row.r2 * Math.sign(row.r6m) : null;
  }
  ['blend', 'rsComposite', 'offHigh', 'stability', 'riskAdj', 'r1m', 'r3m', 'r6m', 'r12m'].forEach(rankField);
  for (const row of ranked) {
    const parts = [[row.blendRank, 0.35], [row.rsCompositeRank, 0.25], [row.trend == null ? null : (row.trend / 5) * 100, 0.2], [row.offHighRank, 0.1], [row.stabilityRank, 0.1]]
      .filter(([value]) => finite(value));
    const weight = parts.reduce((sum, [, w]) => sum + w, 0);
    row.score = weight ? round(parts.reduce((sum, [value, w]) => sum + value * w, 0) / weight, 1) : null;
  }
  const scoreRanks = percentileRanks(ranked.map((row) => row.score));
  ranked.forEach((row, i) => { row.scoreRank = scoreRanks[i]; });
  for (const group of Object.keys(GROUPS)) {
    const members = ranked.filter((row) => row.group === group);
    const ranks = percentileRanks(members.map((row) => row.score));
    members.forEach((row, i) => { row.groupRank = ranks[i]; });
  }
  ranked.sort((a, b) => (b.score ?? -1) - (a.score ?? -1)).forEach((row, i) => { row.rank = i + 1; });
  scoreRiskReward(ranked);

  // Score history (weekly, 26 weeks) for the bump chart and momentum of rank
  const historyWeeks = weeklyIdx.slice(-27);
  const scoreAt = (index) => {
    const snapshot = ranked.map((row) => {
      const series = seriesMap[row.symbol];
      const blend = blendMomentum(series.close, index);
      const ex = [21, 63, 126].map((lag) => { const a = pctChange(series.close, lag, index); const b = pctChange(benchmark.close, lag, index); return finite(a) && finite(b) ? a - b : null; });
      return { symbol: row.symbol, blend, rs: mean(ex.filter(finite)), trend: trendScore(series.close, series.averages, index) };
    });
    const blendRanks = percentileRanks(snapshot.map(({ blend }) => blend)); const rsRanks = percentileRanks(snapshot.map(({ rs }) => rs));
    return new Map(snapshot.map((item, i) => {
      const parts = [[blendRanks[i], 0.4], [rsRanks[i], 0.35], [item.trend == null ? null : (item.trend / 5) * 100, 0.25]].filter(([value]) => finite(value));
      const weight = parts.reduce((sum, [, w]) => sum + w, 0);
      return [item.symbol, weight ? parts.reduce((sum, [value, w]) => sum + value * w, 0) / weight : null];
    }));
  };
  const weeklyScores = historyWeeks.map((index) => ({ date: dates[index], scores: scoreAt(index) }));
  for (const row of ranked) {
    row.scoreHistory = weeklyScores.map(({ scores }) => round(scores.get(row.symbol), 1));
    const nowScore = row.scoreHistory.at(-1); const before = row.scoreHistory.at(-5); const before13 = row.scoreHistory.at(-14);
    row.scoreChange4w = finite(nowScore) && finite(before) ? round(nowScore - before, 1) : null;
    row.scoreChange13w = finite(nowScore) && finite(before13) ? round(nowScore - before13, 1) : null;
  }

  // Groups: equal-weight composite line, breadth, dispersion and score
  const groups = Object.entries(GROUPS).map(([key, meta]) => {
    const members = ranked.filter((row) => row.group === key);
    if (!members.length) return null;
    const line = [1];
    for (let i = 1; i < dates.length; i++) {
      const daily = members.map((row) => seriesMap[row.symbol].daily[i]).filter(finite);
      line.push(line[i - 1] * (1 + (daily.length ? mean(daily) : 0)));
    }
    const pct = (test) => round(members.filter(test).length / members.length, 3);
    const breadth = mean([pct((row) => row.vs50 > 0), pct((row) => row.vs200 > 0), pct((row) => row.ex3m > 0)]);
    const medianScore = [...members.map((row) => row.score).filter(finite)].sort((a, b) => a - b)[Math.floor(members.length / 2)];
    const lineRrg = rrg({ close: line }, benchmark, weeklyIdx);
    const tail = weeklyIdx.slice(-10).map((i, k) => { const index = weeklyIdx.length - 10 + k; return { date: dates[i], ratio: round(lineRrg.ratio[index], 2), momentum: round(lineRrg.momentum[index], 2) }; });
    const quadrant = rrgQuadrant(tail.at(-1)?.ratio, tail.at(-1)?.momentum);
    return {
      key, label: meta.label, order: meta.order, count: members.length,
      score: round(0.6 * medianScore + 0.4 * breadth * 100, 1),
      breadth: { above50: pct((row) => row.vs50 > 0), above200: pct((row) => row.vs200 > 0), beatingSpy3m: pct((row) => row.ex3m > 0), uptrend: pct((row) => row.trend >= 4) },
      dispersion3m: round(stdev(members.map((row) => row.r3m)), 4),
      r1m: round(pctChange(line, 21)), r3m: round(pctChange(line, 63)), r6m: round(pctChange(line, 126)), r12m: round(pctChange(line, 252)),
      leaders: [...members].sort((a, b) => b.score - a.score).slice(0, 3).map(({ symbol }) => symbol),
      laggards: [...members].sort((a, b) => a.score - b.score).slice(0, 3).map(({ symbol }) => symbol),
      rrg: { quadrant, heading: headingOf(tail), tail },
      riskScore: round(mean(members.map((row) => row.riskScore).filter(finite)), 1),
      rewardScore: round(mean(members.map((row) => row.rewardScore).filter(finite)), 1),
      avoidCount: members.filter((row) => row.rrQuadrant === 'avoid').length,
      spark: weeklyIdx.slice(-52).map((i) => round(line[i], 4)),
    };
  }).filter(Boolean).sort((a, b) => b.score - a.score);

  // Industries rolled up by parent sector
  const industryBySector = Object.entries(Object.groupBy(ranked.filter((row) => row.group === 'industry'), (row) => row.sector))
    .map(([sector, list]) => ({ sector, count: list.length, score: round(mean(list.map((row) => row.score)), 1),
      above50: round(list.filter((row) => row.vs50 > 0).length / list.length, 3), best: [...list].sort((a, b) => b.score - a.score)[0].symbol }))
    .sort((a, b) => b.score - a.score);

  // Intermarket ratios
  const closes = Object.fromEntries(Object.entries(seriesMap).map(([symbol, series]) => [symbol, series.close]));
  const ratios = RATIOS.map((def) => {
    const values = ratioSeries(def, closes);
    if (!values) return { ...def, available: false };
    const state = ratioState(values);
    const signal = state.state == null || def.riskOn === 0 ? 0 : (state.state === 'up' ? 1 : state.state === 'down' ? -1 : 0) * def.riskOn;
    const first = values.slice(-504).find(finite);
    return { ...def, available: true, ...Object.fromEntries(Object.entries(state).map(([k, v]) => [k, typeof v === 'number' ? round(v, 4) : v])), signal,
      spark: weeklyIdx.filter((i) => i >= dates.length - 504).map((i) => round(finite(values[i]) && first ? values[i] / first : null, 4)) };
  });
  const voting = ratios.filter((ratio) => ratio.available && ratio.riskOn !== 0 && ratio.state);
  const riskAppetite = voting.length ? round(mean(voting.map(({ signal }) => signal)) * 100, 0) : null;

  // Regime gauges
  const sym = (symbol) => rows.find((row) => row.symbol === symbol && !row.insufficient);
  const stockBondCorr = seriesMap.TLT ? round(correlation(window(benchmark.daily, at, 126), window(seriesMap.TLT.daily, at, 126)), 3) : null;
  const canary = ['VWO', 'BND'].map((symbol) => ({ symbol, momentum: round(sym(symbol)?.k13612 ?? null) }));
  const negatives = canary.filter(({ momentum }) => finite(momentum) && momentum < 0).length;
  const baa = ['SPY', 'VWO', 'VEA', 'BND'].map((symbol) => ({ symbol, momentum: round(sym(symbol)?.k13612 ?? null) }));
  const gem = (() => {
    const spy = sym('SPY'); const bil = sym('BIL'); const acwx = sym('ACWX');
    if (!spy || !bil) return null;
    const pick = spy.r12m > bil.r12m ? (acwx && acwx.r12m > spy.r12m ? 'ACWX' : 'SPY') : 'AGG';
    return { pick, spy12m: spy.r12m, bil12m: bil.r12m, acwx12m: acwx?.r12m ?? null,
      text: pick === 'AGG' ? 'US stocks are not beating T-bills over 12 months: dual momentum says bonds.' : `Stocks beat T-bills; ${pick === 'SPY' ? 'US' : 'international'} stocks have the stronger 12-month return.` };
  })();
  const trendBoard = ['SPY', 'QQQ', 'IWM', 'EFA', 'EEM', 'IEF', 'TLT', 'HYG', 'TIP', 'DBC', 'GLD', 'UUP', 'VNQ', 'IBIT'].map((symbol) => {
    const row = sym(symbol);
    return row ? { symbol, name: row.name, trend: row.trend, faberUp: row.faberUp, r3m: row.r3m, r12m: row.r12m, vs200: row.vs200, dirLong: row.dirLong } : null;
  }).filter(Boolean);

  // Pring stage from bonds (IEF), stocks (SPY), commodities (DBC): monthly trend and 6-month return
  const pringDir = (symbol) => { const row = sym(symbol); if (!row) return null; return row.faberUp && row.r6m > 0 ? 'up' : !row.faberUp && row.r6m < 0 ? 'down' : row.faberUp ? 'up' : 'down'; };
  const pringKey = ['IEF', 'SPY', 'DBC'].map(pringDir).join('/');
  const pring = PRING_STAGES[pringKey] ? { key: pringKey, ...PRING_STAGES[pringKey] } : { key: pringKey, stage: null, text: 'Transition: bonds, stocks and commodities do not fit a standard stage.' };

  // Market-implied cycle phase: Fidelity sector fit + ratio votes
  const sectorRows = ranked.filter((row) => row.group === 'sector' && row.sectorKey);
  const ratioUp = (id) => ratios.find((ratio) => ratio.id === id)?.state === 'up';
  const ratioDown = (id) => ratios.find((ratio) => ratio.id === id)?.state === 'down';
  const spyRow = sym('SPY');
  const votes = {
    early: [ratioUp('XLY:XLP'), ratioUp('IWM:SPY'), ratioUp('XHB:SPY'), ratioUp('HYG:IEF')],
    mid: [spyRow?.faberUp, ratioUp('SMH:SPY'), (sym('XLI')?.ex3m ?? 0) > 0, ratioUp('HYG:IEF')],
    late: [ratioUp('XLE:SPY'), ratioUp('DBC:IEF'), ratioUp('TIP:IEF'), ratioDown('RSP:SPY')],
    recession: [spyRow?.faberUp === false, ratioUp('XLU:SPY'), ratioUp('TLT:SHY'), ratioDown('HYG:IEF')],
  };
  const phaseScores = Object.entries(FIDELITY_PHASES).map(([phase, table]) => {
    const used = sectorRows.filter((row) => table[row.sectorKey] != null);
    const fit = used.length >= 6 ? spearman(used.map((row) => row.ex6m), used.map((row) => table[row.sectorKey])) : null;
    const voteShare = votes[phase].filter(Boolean).length / votes[phase].length;
    return { phase, fit: round(fit, 3), votes: votes[phase].filter(Boolean).length, score: round(0.6 * (fit ?? 0) + 0.4 * voteShare, 3) };
  }).sort((a, b) => b.score - a.score);
  const phaseUnclear = phaseScores.length > 1 && phaseScores[0].score - phaseScores[1].score < 0.1;

  // Defensive leadership warning
  const sectorTop = [...sectorRows].sort((a, b) => b.ex3m - a.ex3m).slice(0, 4).map(({ symbol }) => symbol);
  const defensiveCount = sectorTop.filter((symbol) => ['XLP', 'XLU', 'XLV'].includes(symbol)).length;
  const defensiveWarning = { count: defensiveCount, topSectors: sectorTop, nearHigh: spyRow ? spyRow.offHigh > -0.05 : null,
    triggered: defensiveCount >= 2 && spyRow?.offHigh > -0.05,
    text: defensiveCount >= 2 ? `${defensiveCount} defensive sectors are in the top 4 over 3 months${spyRow?.offHigh > -0.05 ? ' while the S&P 500 is near its high: a quiet warning.' : '.'}` : 'Defensive sectors are not leading.' };

  // Macro confirmation: are the macro regime's favored assets actually leading?
  const macroKey = macro?.quadrant?.key;
  const macroLink = macroKey && MACRO_TICKERS[macroKey] ? (() => {
    const avg = (list) => mean(list.map((symbol) => sym(symbol)?.score).filter(finite));
    const favored = avg(MACRO_TICKERS[macroKey].favored); const avoid = avg(MACRO_TICKERS[macroKey].avoid);
    const spread = finite(favored) && finite(avoid) ? favored - avoid : null;
    return { quadrant: macroKey, label: macro.quadrant.label, favored: MACRO_TICKERS[macroKey].favored, avoid: MACRO_TICKERS[macroKey].avoid,
      favoredScore: round(favored, 1), avoidScore: round(avoid, 1), spread: round(spread, 1),
      verdict: spread == null ? null : spread > 10 ? 'confirmed' : spread < -10 ? 'contradicted' : 'mixed' };
  })() : null;

  // What's next
  const scored = ranked.filter((row) => finite(row.score));
  const emerging = scored.filter((row) => row.rrg.quadrant === 'improving' && row.rrg.heading != null && row.rrg.heading <= 90 && row.trend >= 3 && row.scoreChange4w > 0)
    .sort((a, b) => b.scoreChange4w - a.scoreChange4w).slice(0, 12);
  const fading = scored.filter((row) => (row.rrg.quadrant === 'weakening' || row.scoreChange4w <= -15) && row.score >= 50)
    .sort((a, b) => a.scoreChange4w - b.scoreChange4w).slice(0, 12);
  const persistent = scored.filter((row) => row.scoreRank >= 85 && row.trend === 5 && row.rrg.quadrant === 'leading').sort((a, b) => b.score - a.score).slice(0, 12);
  const breakdowns = scored.filter((row) => row.trend != null && row.trend <= 1 && row.scoreChange4w < 0).sort((a, b) => a.score - b.score).slice(0, 12);
  const avoid = scored.filter((row) => row.avoidReasons.length >= 2 || (row.rrQuadrant === 'avoid' && row.avoidReasons.length))
    .sort((a, b) => b.avoidReasons.length - a.avoidReasons.length || a.rewardScore - b.rewardScore).slice(0, 15)
    .map((row) => ({ symbol: row.symbol, name: row.name, group: row.group, riskScore: row.riskScore, rewardScore: row.rewardScore,
      rrQuadrant: row.rrQuadrant, pctOfHigh: row.pctOfHigh, alpha6m: row.alpha6m, trend: row.trend, reasons: row.avoidReasons }));
  const pickRow = (row) => ({ symbol: row.symbol, name: row.name, group: row.group, score: row.score, scoreChange4w: row.scoreChange4w,
    quadrant: row.rrg.quadrant, trend: row.trend, r3m: row.r3m, extended: row.extended });
  const baseRates = stateBaseRates(ranked, seriesMap, benchmark, dates);
  for (const row of ranked) {
    const key = stateKey(row.rrg.quadrant, row.trend);
    row.baseRate = key ? baseRates.states[key] ?? null : null;
  }
  const allocation = groups.filter(({ key }) => ['index', 'country', 'bond', 'commodity', 'currency', 'realestate'].includes(key))
    .map(({ key, label, score }) => ({ key, label, score }));

  rows = rows.map((row) => ({ ...row, score: row.score ?? null }));
  const correlationSymbols = ['SPY', 'QQQ', 'IWM', 'EFA', 'EEM', 'TLT', 'IEF', 'TIP', 'LQD', 'HYG', 'GLD', 'DBC', 'USO', 'UUP', 'VNQ', 'IBIT'].filter((symbol) => seriesMap[symbol]);
  const corrMatrix = (n) => correlationSymbols.map((a) => correlationSymbols.map((b) => round(correlation(window(seriesMap[a].daily, at, n), window(seriesMap[b].daily, at, n)), 2)));

  return {
    asOf: dates[at], generatedAt: new Date().toISOString(), benchmark: benchmarkSymbol, groups: Object.entries(GROUPS).map(([key, meta]) => ({ key, ...meta })),
    weeks: weeklyScores.map(({ date }) => date), sessions: dates.length,
    rows, groupSummary: groups, industryBySector, ratios, riskAppetite,
    regime: { stockBondCorrelation: stockBondCorr,
      stockBondText: stockBondCorr == null ? null : stockBondCorr > 0.2 ? 'Stocks and bonds are moving together: bonds are a poor hedge (inflation-style regime).'
        : stockBondCorr < -0.2 ? 'Stocks and bonds move opposite: bonds are hedging stocks (growth-scare regime).' : 'Stock-bond correlation is near zero.',
      canary: { symbols: canary, negatives, posture: negatives === 0 ? 'full risk' : negatives === 1 ? 'half risk' : 'defensive',
        rule: 'Keller & Keuning DAA: 13612W momentum of VWO and BND. None negative = full risk; one = half; both = defensive.' },
      boldCanary: { symbols: baa, defensive: baa.some(({ momentum }) => finite(momentum) && momentum < 0), rule: 'BAA canary: any of SPY, VWO, VEA, BND with negative 13612W momentum = defensive.' },
      dualMomentum: gem, trendBoard, pring, cyclePhase: { scores: phaseScores, unclear: phaseUnclear, top: phaseScores[0]?.phase ?? null, votes },
      defensiveWarning, macroLink },
    whatsNext: { emerging: emerging.map(pickRow), fading: fading.map(pickRow), persistent: persistent.map(pickRow), breakdowns: breakdowns.map(pickRow),
      avoid, allocation, baseRates },
    correlation: { symbols: correlationSymbols, d63: corrMatrix(63), d252: corrMatrix(252) },
    coverage: { requested: ETF_UNIVERSE.length, loaded: universe.length, missing: ETF_UNIVERSE.filter(({ symbol }) => !(barsBySymbol[symbol] || []).length).map(({ symbol }) => symbol),
      insufficient: rows.filter((row) => row.insufficient).map(({ symbol }) => symbol),
      stale: universe.filter(({ symbol }) => barsBySymbol[symbol].at(-1)?.date < dates[at]).map(({ symbol }) => symbol) },
  };
}

// Separate momentum, strength, reward and risk scores (0-100 percentile blends across ranked ETFs), the reward/risk quadrant,
// and plain-language reasons to avoid. Risk is absolute across asset classes: T-bills score lowest, leveraged themes highest.
function scoreRiskReward(ranked) {
  const blend = (parts) => {
    const valid = parts.filter(([value]) => finite(value));
    const weight = valid.reduce((sum, [, w]) => sum + w, 0);
    return weight ? round(valid.reduce((sum, [value, w]) => sum + value * w, 0) / weight, 1) : null;
  };
  const rank = (pick) => { const ranks = percentileRanks(ranked.map(pick)); return new Map(ranked.map((row, i) => [row, ranks[i]])); };
  const r = {
    blend: rank((row) => row.blend), k13612: rank((row) => row.k13612), quality: rank((row) => row.trendQuality),
    high: rank((row) => row.pctOfHigh), rel3m: rank((row) => row.rel3m), rel6m: rank((row) => row.rel6m), alpha6m: rank((row) => row.alpha6m),
    vol: rank((row) => row.volYZ ?? row.vol60), tail: rank((row) => (finite(row.cvar95) ? -row.cvar95 : null)), ulcer: rank((row) => row.ulcer),
    volPct: rank((row) => row.volPct), depth: rank((row) => (finite(row.maxDrawdown1y) ? -row.maxDrawdown1y : null)),
    down: rank((row) => row.downCapture), beta: rank((row) => row.beta),
  };
  const spy = ranked.find((row) => row.symbol === 'SPY');
  // T-bills are the hurdle: reward means beating cash. Cash itself sits at its high with no volatility, so it is labelled, not ranked.
  const cash = ranked.find((row) => row.symbol === 'BIL');
  for (const row of ranked) {
    row.momentumScore = blend([[r.blend.get(row), 0.5], [r.k13612.get(row), 0.25], [r.quality.get(row), 0.25]]);
    // Nearness to the 52-week high carries the most weight (George and Hwang 2004), then relative and beta-adjusted strength.
    row.strengthScore = blend([[r.high.get(row), 0.35], [r.rel3m.get(row), 0.2], [r.rel6m.get(row), 0.2], [r.alpha6m.get(row), 0.25]]);
    row.rewardScore = blend([[row.momentumScore, 0.5], [row.strengthScore, 0.5]]);
    row.riskScore = blend([[r.vol.get(row), 0.2], [r.tail.get(row), 0.2], [r.ulcer.get(row), 0.15], [r.volPct.get(row), 0.15],
      [r.depth.get(row), 0.1], [r.down.get(row), 0.1], [r.beta.get(row), 0.1]]);
    row.belowCash = Boolean(cash && row !== cash && finite(cash.r6m) && finite(cash.r12m) && row.r6m < cash.r6m && row.r12m < cash.r12m);
    if (row.belowCash && row.rewardScore >= 50) row.rewardScore = 49.9;
    row.rrQuadrant = row === cash ? 'cash' : !finite(row.rewardScore) || !finite(row.riskScore) ? null
      : row.rewardScore >= 50 ? (row.riskScore < 50 ? 'favor' : 'aggressive') : (row.riskScore < 50 ? 'shelter' : 'avoid');
    const reasons = [];
    if (row.vs200 < 0 && row.slope200 < 0) reasons.push('Below a falling 200-day average');
    if (row.pctOfHigh < 0.85) reasons.push(`${Math.round((1 - row.pctOfHigh) * 100)}% below its 52-week high`);
    if (row.alpha6m < -0.05 && row.residualMomentum < -0.5) reasons.push('Lagging SPY over 6 months after adjusting for beta');
    if (row.volPct > 80 && row.vol20 > row.vol60) reasons.push('Volatility is high for this fund and rising');
    if (row.downCapture > 1.25) reasons.push('Falls more than SPY on down days');
    if (spy && row !== spy && finite(row.cvar95) && finite(spy.cvar95) && row.cvar95 < spy.cvar95 * 1.5 && row.trend <= 2) reasons.push('Heavy tail losses and a weak trend');
    row.avoidReasons = reasons;
  }
}

const stateKey = (quadrant, trend) => quadrant && trend != null ? `${quadrant}:${trend >= 4 ? 'strong' : trend >= 2 ? 'mixed' : 'weak'}` : null;

// Pooled forward excess returns vs SPY after each (RRG quadrant, trend) state, sampled every 21 sessions per ETF (non-overlapping 21-day starts).
function stateBaseRates(ranked, seriesMap, benchmark, dates) {
  const samples = {};
  const weeklyIdx = weeklyIndexes(dates);
  for (const row of ranked) {
    const series = seriesMap[row.symbol];
    for (let w = 30; w < weeklyIdx.length; w += 4) {
      const i = weeklyIdx[w];
      const quadrant = rrgQuadrant(series.rrg.ratio[w], series.rrg.momentum[w]);
      const key = stateKey(quadrant, trendScore(series.close, series.averages, i));
      if (!key) continue;
      for (const horizon of [63, 126]) {
        if (i + horizon >= dates.length) continue;
        const a = series.close[i + horizon] / series.close[i] - 1; const b = benchmark.close[i + horizon] / benchmark.close[i] - 1;
        if (!finite(a) || !finite(b)) continue;
        ((samples[key] ||= { 63: [], 126: [] })[horizon]).push(a - b);
      }
    }
  }
  const summarize = (list) => { if (list.length < 20) return null; const sorted = [...list].sort((x, y) => x - y);
    return { count: list.length, median: round(sorted[Math.floor(sorted.length / 2)]), positive: round(list.filter((value) => value > 0).length / list.length, 3), p10: round(sorted[Math.floor(sorted.length * 0.1)]) }; };
  const pooled = { 63: Object.values(samples).flatMap((value) => value[63]), 126: Object.values(samples).flatMap((value) => value[126]) };
  const all = { d63: summarize(pooled[63]), d126: summarize(pooled[126]) };
  // edge = this state's median minus the median of every sample, so a universe-wide lag against SPY does not hide differences between states.
  const withEdge = (summary, base) => summary && base ? { ...summary, edge: round(summary.median - base.median) } : summary;
  const states = Object.fromEntries(Object.entries(samples).map(([key, value]) => [key, { d63: withEdge(summarize(value[63]), all.d63), d126: withEdge(summarize(value[126]), all.d126) }]));
  return { states, all, from: dates[weeklyIdx[30]] ?? null,
    note: 'Forward return vs SPY after ETFs in the same rotation quadrant and trend strength, pooled across this universe over the last ~6 years. Edge compares each state with all samples. Survivorship and overlap make this a base rate, not a forecast.' };
}
