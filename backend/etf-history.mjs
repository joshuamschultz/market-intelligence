// Keeps daily ETF bars (with dividend-adjusted closes) for intermarket analysis.
const overlapDays = 14;
const adjustmentTolerance = 1e-5;

const shift = (date, days) => new Date(Date.parse(`${date}T00:00:00Z`) + days * 86_400_000).toISOString().slice(0, 10);

function normalize(rows) {
  return rows.flatMap((row) => {
    const close = Number(row.close);
    const adjClose = Number(row.adjusted_close ?? row.close);
    if (!/^\d{4}-\d{2}-\d{2}$/.test(row.date) || !(close > 0) || !(adjClose > 0)) return [];
    return [{ date: row.date, open: Number(row.open) || null, high: Number(row.high) || null, low: Number(row.low) || null,
      close, adjClose, volume: Number(row.volume) || 0 }];
  });
}

// A distribution rescales every earlier adjusted close, so a changed close/adjusted ratio on an overlapping day
// means the stored history is stale and must be replaced.
function adjustmentChanged(stored, fresh) {
  const byDate = new Map(fresh.map((row) => [row.date, row]));
  return stored.some((row) => {
    const next = byDate.get(row.date);
    if (!next) return false;
    return Math.abs(row.adjClose / row.close - next.adjClose / next.close) > adjustmentTolerance * (row.adjClose / row.close);
  });
}

export async function refreshEtfHistory(store, provider, symbols, { start = '2003-01-01', today = new Date().toISOString().slice(0, 10), concurrency = 4,
  progress = () => {} } = {}) {
  const failed = [];
  let updated = 0;
  let done = 0;
  const queue = [...symbols];
  async function refresh(symbol) {
    const providerSymbol = `${symbol}.US`;
    const { lastDate } = store.seriesStatus('eodhd', symbol);
    try {
      if (!lastDate) {
        store.replaceBars(symbol, normalize(await provider.getDailyPrices({ symbol: providerSymbol, from: start })));
      } else {
        const from = shift(lastDate, -overlapDays);
        const fresh = normalize(await provider.getDailyPrices({ symbol: providerSymbol, from }));
        if (adjustmentChanged(store.barsSince(symbol, from), fresh)) {
          store.replaceBars(symbol, normalize(await provider.getDailyPrices({ symbol: providerSymbol, from: start })));
        } else {
          store.writeBars(symbol, fresh);
        }
      }
      store.markSeries('eodhd', symbol);
      updated++;
    } catch (error) {
      failed.push({ symbol, error: error.message });
      store.markSeries('eodhd', symbol, { error: error.message });
    }
    progress(++done, symbols.length);
  }
  await Promise.all(Array.from({ length: Math.max(1, Math.min(concurrency, queue.length)) }, async () => {
    while (queue.length) await refresh(queue.shift());
  }));
  return { updated, failed };
}
