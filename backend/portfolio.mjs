import * as z from 'zod/v4';
import { normalizeSymbol } from './database.mjs';

const symbol = z.string().trim().max(33).transform(normalizeSymbol)
  .pipe(z.string().regex(/^[A-Z0-9^][A-Z0-9._^=-]{0,29}$/, 'Enter a valid ticker symbol'));
const price = z.number().nonnegative().nullable();
const positionInput = z.strictObject({
  symbol, shares: z.number().positive(), costBasis: price, mark: price, stop: z.number().positive().nullable(),
  markDate: z.iso.date().nullable().optional(),
}).refine(({ mark, markDate }) => mark != null || markDate == null,
  { path: ['markDate'], message: 'Enter a mark before setting its date' });
const portfolioInput = z.strictObject({
  revision: z.int().nonnegative().max(Number.MAX_SAFE_INTEGER - 1),
  cash: z.number().nonnegative(),
  positions: z.array(positionInput).max(1000),
}).superRefine(({ positions }, context) => {
  const seen = new Set();
  positions.forEach(({ symbol }, index) => {
    if (seen.has(symbol)) context.addIssue({ code: 'custom', path: ['positions', index, 'symbol'], message: 'Ticker is already in the portfolio' });
    seen.add(symbol);
  });
});

const error = (message, status) => Object.assign(new Error(message), { status });
const schema = `CREATE TABLE IF NOT EXISTS workspace_portfolio (
  id INTEGER PRIMARY KEY CHECK (id = 1),
  revision INTEGER NOT NULL CHECK (revision > 0),
  cash REAL NOT NULL CHECK (cash >= 0),
  positions TEXT NOT NULL
) STRICT`;

function summarize(cash, positions) {
  let marketValue = 0;
  let openRisk = 0;
  let missingMark = false;
  let missingStop = false;
  for (const { shares, mark, stop } of positions) {
    if (mark == null) missingMark = true;
    else marketValue += shares * mark;
    if (stop == null) missingStop = true;
    else if (mark != null) openRisk += shares * Math.max(mark - stop, 0);
  }
  const equity = cash + marketValue;
  if (![equity, openRisk].every(Number.isFinite)) throw error('Portfolio totals exceed the supported numeric range', 400);
  return {
    equity: missingMark ? null : equity,
    marketValue: missingMark ? null : marketValue,
    cashWeight: missingMark || equity === 0 ? null : cash / equity,
    openRisk: missingMark || missingStop ? null : openRisk,
  };
}

export function readPortfolio(db) {
  const exists = db.prepare("SELECT 1 FROM sqlite_schema WHERE name='workspace_portfolio' AND type='table'").get();
  const stored = exists && db.prepare('SELECT revision,cash,positions FROM workspace_portfolio WHERE id=1').get();
  const { revision, cash, positions: encoded } = stored || { revision: 0, cash: 0, positions: '[]' };
  const positions = JSON.parse(encoded);
  return { revision, cash, positions, summary: summarize(cash, positions) };
}

export function savePortfolio(db, input) {
  const parsed = portfolioInput.safeParse(input);
  if (!parsed.success) {
    const message = parsed.error.issues.map(({ path, message }) => path.length ? `${path.join('.')}: ${message}` : message);
    throw error(message.join('. '), 400);
  }
  const { revision, cash, positions } = parsed.data;
  const summary = summarize(cash, positions);
  const encoded = JSON.stringify(positions);
  db.exec(schema);
  const result = revision === 0
    ? db.prepare('INSERT INTO workspace_portfolio VALUES (1,1,?,?) ON CONFLICT(id) DO NOTHING').run(cash, encoded)
    : db.prepare('UPDATE workspace_portfolio SET revision=revision+1,cash=?,positions=? WHERE id=1 AND revision=?').run(cash, encoded, revision);
  if (result.changes !== 1) throw error('The portfolio changed. Reload it before saving again.', 409);
  return { revision: revision + 1, cash, positions, summary };
}
