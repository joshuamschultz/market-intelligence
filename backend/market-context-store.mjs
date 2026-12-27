import { DatabaseSync } from 'node:sqlite';

// Macro and intermarket inputs live in their own small SQLite file. They are re-fetchable public data,
// so they stay out of the verified price warehouse, its revisions, and its backups.
export function openContextStore(filename) {
  const db = new DatabaseSync(filename);
  db.exec(`PRAGMA journal_mode=WAL; PRAGMA busy_timeout=5000;
    CREATE TABLE IF NOT EXISTS series_observations (
      source TEXT NOT NULL, series_id TEXT NOT NULL, date TEXT NOT NULL, value REAL NOT NULL,
      PRIMARY KEY (source, series_id, date)
    ) WITHOUT ROWID;
    CREATE TABLE IF NOT EXISTS etf_bars (
      symbol TEXT NOT NULL, date TEXT NOT NULL, open REAL, high REAL, low REAL, close REAL NOT NULL,
      adj_close REAL NOT NULL, volume REAL, PRIMARY KEY (symbol, date)
    ) WITHOUT ROWID;
    CREATE TABLE IF NOT EXISTS series_status (
      source TEXT NOT NULL, series_id TEXT NOT NULL, fetched_at TEXT, error TEXT,
      PRIMARY KEY (source, series_id)
    ) WITHOUT ROWID;
    CREATE TABLE IF NOT EXISTS context_analysis (
      kind TEXT PRIMARY KEY, computed_at TEXT NOT NULL, as_of TEXT, payload TEXT NOT NULL
    );
    CREATE TABLE IF NOT EXISTS context_refreshes (
      kind TEXT PRIMARY KEY, started_at TEXT, finished_at TEXT, state TEXT, detail TEXT
    );`);

  const upsertObservation = db.prepare(`INSERT INTO series_observations (source,series_id,date,value) VALUES (?,?,?,?)
    ON CONFLICT (source,series_id,date) DO UPDATE SET value=excluded.value`);
  const selectSeries = db.prepare('SELECT date,value FROM series_observations WHERE source=? AND series_id=? ORDER BY date');
  const upsertBar = db.prepare(`INSERT INTO etf_bars (symbol,date,open,high,low,close,adj_close,volume) VALUES (?,?,?,?,?,?,?,?)
    ON CONFLICT (symbol,date) DO UPDATE SET open=excluded.open,high=excluded.high,low=excluded.low,close=excluded.close,
      adj_close=excluded.adj_close,volume=excluded.volume`);
  const selectBars = db.prepare('SELECT date,open,high,low,close,adj_close AS adjClose,volume FROM etf_bars WHERE symbol=? ORDER BY date');
  const lastBar = db.prepare('SELECT date,close,adj_close AS adjClose FROM etf_bars WHERE symbol=? AND date>=? ORDER BY date');

  function transaction(work) {
    db.exec('BEGIN IMMEDIATE');
    try { const result = work(); db.exec('COMMIT'); return result; }
    catch (error) { db.exec('ROLLBACK'); throw error; }
  }

  return {
    writeSeries(source, id, rows) {
      transaction(() => { for (const { date, value } of rows) upsertObservation.run(source, id, date, value); });
    },
    readSeries: (source, id) => selectSeries.all(source, id).map(({ date, value }) => ({ date, value })),
    replaceBars(symbol, rows) {
      transaction(() => {
        db.prepare('DELETE FROM etf_bars WHERE symbol=?').run(symbol);
        for (const row of rows) upsertBar.run(symbol, row.date, row.open, row.high, row.low, row.close, row.adjClose, row.volume);
      });
    },
    writeBars(symbol, rows) {
      transaction(() => { for (const row of rows) upsertBar.run(symbol, row.date, row.open, row.high, row.low, row.close, row.adjClose, row.volume); });
    },
    readBars: (symbol) => selectBars.all(symbol).map((row) => ({ ...row })),
    barsSince: (symbol, date) => lastBar.all(symbol, date).map((row) => ({ ...row })),
    markSeries(source, id, { fetchedAt = new Date().toISOString(), error = null } = {}) {
      db.prepare(`INSERT INTO series_status (source,series_id,fetched_at,error) VALUES (?,?,?,?)
        ON CONFLICT (source,series_id) DO UPDATE SET fetched_at=CASE WHEN excluded.error IS NULL THEN excluded.fetched_at ELSE fetched_at END,
          error=excluded.error`).run(source, id, error ? null : fetchedAt, error);
    },
    seriesStatus(source, id) {
      const status = db.prepare('SELECT fetched_at,error FROM series_status WHERE source=? AND series_id=?').get(source, id);
      const last = source === 'eodhd'
        ? db.prepare('SELECT max(date) AS date FROM etf_bars WHERE symbol=?').get(id)
        : db.prepare('SELECT max(date) AS date FROM series_observations WHERE source=? AND series_id=?').get(source, id);
      return { fetchedAt: status?.fetched_at ?? null, error: status?.error ?? null, lastDate: last?.date ?? null };
    },
    writeAnalysis(kind, { asOf = null, payload, computedAt = new Date().toISOString() }) {
      db.prepare(`INSERT INTO context_analysis (kind,computed_at,as_of,payload) VALUES (?,?,?,?)
        ON CONFLICT (kind) DO UPDATE SET computed_at=excluded.computed_at,as_of=excluded.as_of,payload=excluded.payload`)
        .run(kind, computedAt, asOf, JSON.stringify(payload));
    },
    readAnalysis(kind) {
      const row = db.prepare('SELECT computed_at,as_of,payload FROM context_analysis WHERE kind=?').get(kind);
      return row ? { computedAt: row.computed_at, asOf: row.as_of, payload: JSON.parse(row.payload) } : null;
    },
    markRefresh(kind, fields) {
      const prior = db.prepare('SELECT * FROM context_refreshes WHERE kind=?').get(kind) || {};
      const next = { started_at: prior.started_at ?? null, finished_at: prior.finished_at ?? null, state: prior.state ?? null,
        detail: prior.detail ?? null, ...fields };
      db.prepare(`INSERT INTO context_refreshes (kind,started_at,finished_at,state,detail) VALUES (?,?,?,?,?)
        ON CONFLICT (kind) DO UPDATE SET started_at=excluded.started_at,finished_at=excluded.finished_at,state=excluded.state,detail=excluded.detail`)
        .run(kind, next.started_at, next.finished_at, next.state, next.detail);
    },
    refreshState(kind) {
      const row = db.prepare('SELECT * FROM context_refreshes WHERE kind=?').get(kind);
      return row ? { startedAt: row.started_at, finishedAt: row.finished_at, state: row.state, detail: row.detail ? JSON.parse(row.detail) : null } : null;
    },
    close: () => db.close(),
  };
}
