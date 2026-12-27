import { shiftDate, latestFinalizableSession } from './calendar.mjs';
import { marketDay } from './database.mjs';
import { change, finite } from './metrics.mjs';

const usableClose = (bar) => bar?.traded && !bar.volumeQuarantined && !bar.unverifiedSplit && finite(bar.rawClose) && bar.rawClose > 0;

function studyContext(config) {
  // Empty indices retain the reference catalog without prompting the engine
  // to precompute series. Limit the cache to this request's basis and version.
  return { ...config, historySource: { indices: new Map(), actions: new Map(), provenance: true } };
}

function study(engine, config, id, from, to) {
  const bars = engine.studyPrices(config, [id], from, to).get(id) ?? [];
  return [...new Map(bars.map((bar) => [bar.date, bar])).values()];
}

function entryReader(db, engine, timestamp, dataVersion = undefined) {
  const addedDate = marketDay(timestamp);
  const date = latestFinalizableSession(timestamp, '16:00');
  const config = dataVersion === null ? null : studyContext(engine.context({ date, dataVersion }));
  const latestBar = db.prepare(`SELECT date FROM price_revisions
    WHERE security_id=? AND version<=? AND date<=? AND volume>0 ORDER BY date DESC LIMIT 1`);
  return (securityId) => {
    let mark;
    let last = config?.date && latestBar.get(securityId, config.dataVersion, config.date)?.date;
    while (last && !mark) {
      const from = shiftDate(last, -30);
      const rows = study(engine, config, securityId, from, last);
      mark = rows.findLast((bar) => bar.date > from && usableClose(bar));
      last = mark ? null : latestBar.get(securityId, config.dataVersion, from)?.date;
    }
    return { securityId, addedDate, addedPrice: mark?.rawClose ?? null, addedPriceDate: mark?.date ?? null,
      addedDataVersion: mark ? config.dataVersion : null };
  };
}

export function readWatchlistEntries(db, engine, saved) {
  const members = new Set(saved.definition.members ?? []);
  const entries = new Map((saved.definition.memberEntries ?? []).filter(({ securityId }) => members.has(securityId))
    .map((entry) => [entry.securityId, entry]));
  if (entries.size === members.size) return entries;

  // Reconstruct uninterrupted membership from ordinary saved versions. A quote
  // is eligible only if a committed ingestion containing it preceded the add.
  const unresolved = [...members].filter((id) => !entries.has(id));
  const addedAt = new Map();
  const revisions = db.prepare(`SELECT definition, updated_at AS updatedAt, deleted FROM workspace
    WHERE kind='watchlist' AND id=? AND version<=? ORDER BY version DESC`).iterate(saved.id, saved.version);
  for (const { definition, updatedAt, deleted } of revisions) {
    const stored = JSON.parse(definition);
    const present = new Set(deleted || stored.screenId ? [] : stored.members);
    for (const id of unresolved) {
      if (addedAt.get(id) === null) continue;
      if (present.has(id)) addedAt.set(id, updatedAt);
      else {
        if (addedAt.has(id)) {
          entries.set(id, { timestamp: addedAt.get(id) });
        }
        addedAt.set(id, null);
      }
    }
    if (unresolved.every((id) => addedAt.get(id) === null)) break;
  }
  const availableVersion = db.prepare(`SELECT max(version) AS version FROM ingestion_runs
    WHERE status='complete' AND finished_at<=?`);
  const readers = new Map();
  for (const id of unresolved) {
    const timestamp = entries.get(id)?.timestamp || addedAt.get(id);
    if (!timestamp) continue;
    if (!readers.has(timestamp)) {
      readers.set(timestamp, entryReader(db, engine, new Date(timestamp), availableVersion.get(timestamp).version));
    }
    entries.set(id, readers.get(timestamp)(id));
  }
  return entries;
}

export function withWatchlistEntries(db, engine, definition, { previous = null, now = new Date() } = {}) {
  if (definition.screenId) return definition;
  if (!definition.members.length) return { ...definition, memberEntries: [] };
  const stored = previous && !previous.definition.screenId ? readWatchlistEntries(db, engine, previous) : new Map();
  const read = entryReader(db, engine, now);
  return { ...definition, memberEntries: definition.members.map((id) => stored.get(id) ?? read(id)) };
}

function watchlistPerformance(engine, config, entry) {
  const { securityId, addedDate = null, addedPrice = null, addedPriceDate = null, addedDataVersion } = entry ?? {};
  let sinceAdded = null;
  if (addedPriceDate && addedPrice > 0 && (config.date >= addedDate || config.date === addedPriceDate)
      && config.dataVersion >= addedDataVersion) {
    const bars = study(engine, config, securityId, addedPriceDate, config.date);
    const first = bars[0];
    const last = bars.at(-1);
    if (first?.date === addedPriceDate && usableClose(first) && last?.date === config.date && usableClose(last)
        && bars.every((bar) => !bar.unverifiedSplit && !bar.priceQuarantined)) {
      const comparableEntry = addedPrice * (first.close / first.rawClose);
      sinceAdded = change(last.close, comparableEntry);
    }
  }
  return { addedDate, addedPrice, addedPriceDate, return_since_added: sinceAdded };
}

export function watchlistRows(db, engine, config, saved, rows) {
  if (!rows.length) return rows;
  const entries = readWatchlistEntries(db, engine, saved);
  const point = studyContext(config);
  return rows.map((row) => ({ ...row, ...watchlistPerformance(engine, point, entries.get(row.securityId)) }));
}
