// Coordinates the Macro Regime and Intermarket pages: fetch public inputs, compute once, serve the stored result.
// GET routes only read the stored analysis; refreshes run in the background and on a daily schedule.
import { openContextStore } from './market-context-store.mjs';
import { fetchFredSeries, publicFetch } from './fred.mjs';
import { refreshEtfHistory } from './etf-history.mjs';
import { computeMacro, EBP_URL, MACRO_SERIES, parseEbpCsv } from './macro.mjs';
import { computeIntermarket, ETF_UNIVERSE } from './intermarket.mjs';

const zone = 'America/New_York';
const easternParts = (now) => Object.fromEntries(new Intl.DateTimeFormat('en-US', { timeZone: zone, year: 'numeric', month: '2-digit', day: '2-digit',
  hour: '2-digit', minute: '2-digit', hourCycle: 'h23', weekday: 'short' }).formatToParts(now).map(({ type, value }) => [type, value]));

// Scheduled slots in Eastern time. FRED posts most releases at 8:30 and daily market series the next morning;
// ETF end-of-day bars are final well before 18:00.
export const REFRESH_SLOTS = { macro: ['07:30', '18:15'], intermarket: ['18:00'] };

export function latestSlot(kind, now = new Date()) {
  const parts = easternParts(now);
  const today = `${parts.year}-${parts.month}-${parts.day}`;
  const time = `${parts.hour}:${parts.minute}`;
  const slots = REFRESH_SLOTS[kind];
  const passed = slots.filter((slot) => slot <= time);
  if (passed.length) return `${today}T${passed.at(-1)}`;
  const yesterday = new Date(Date.parse(`${today}T12:00:00Z`) - 86_400_000).toISOString().slice(0, 10);
  return `${yesterday}T${slots.at(-1)}`;
}

export function createMarketContext({ filename = ':memory:', provider, fetcher = publicFetch, fredKey = process.env.FRED_API_KEY,
  now = () => new Date(), log = console } = {}) {
  const store = openContextStore(filename);
  const running = new Map();

  // FRED content may not be stored or cached on disk, so macro inputs and the computed page live in memory only.
  // A restart simply refetches (about 60 small requests).
  let macroMemory = null;
  async function refreshMacro() {
    const failed = [];
    const inputs = {};
    const queue = [...MACRO_SERIES];
    await Promise.all(Array.from({ length: 4 }, async () => {
      while (queue.length) {
        const series = queue.shift();
        try { inputs[series.id] = await fetchFredSeries(series.id, { from: series.start || '1985-01-01', fetcher, apiKey: fredKey }); }
        catch (error) { failed.push({ id: series.id, error: error.message }); inputs[series.id] = macroMemory?.inputs[series.id] || []; }
      }
    }));
    let ebp = macroMemory?.ebp || [];
    try {
      const response = await fetcher(EBP_URL, { signal: AbortSignal.timeout(30_000) });
      if (!response.ok) throw new Error(`HTTP ${response.status}`);
      ebp = parseEbpCsv(await response.text());
    } catch (error) { failed.push({ id: 'EBP', error: error.message }); }
    const payload = computeMacro(inputs, { today: now().toISOString().slice(0, 10), ebp, spy: store.readBars('SPY') });
    macroMemory = { inputs, ebp, payload, computedAt: now().toISOString() };
    return { failed, series: MACRO_SERIES.length + 1 };
  }

  async function refreshIntermarket() {
    if (!provider) throw new Error('Set EODHD_API_KEY to load ETF prices for intermarket analysis');
    const symbols = [...new Set(ETF_UNIVERSE.map(({ symbol }) => symbol))];
    const result = await refreshEtfHistory(store, provider, symbols, { today: now().toISOString().slice(0, 10) });
    const bars = Object.fromEntries(symbols.map((symbol) => [symbol, store.readBars(symbol)]));
    const macro = macroMemory?.payload;
    const payload = computeIntermarket(bars, { macro });
    store.writeAnalysis('intermarket', { asOf: payload.asOf, payload });
    return { failed: result.failed, series: symbols.length };
  }

  const refreshers = { macro: refreshMacro, intermarket: refreshIntermarket };

  function refresh(kind) {
    if (!refreshers[kind]) throw Object.assign(new Error('Unknown analysis'), { status: 404 });
    if (running.has(kind)) return running.get(kind);
    const startedAt = now().toISOString();
    store.markRefresh(kind, { started_at: startedAt, state: 'running' });
    const task = refreshers[kind]().then((detail) => {
      store.markRefresh(kind, { finished_at: now().toISOString(), state: detail.failed.length ? 'partial' : 'complete', detail: JSON.stringify(detail) });
      return detail;
    }, (error) => {
      store.markRefresh(kind, { finished_at: now().toISOString(), state: 'failed', detail: JSON.stringify({ error: error.message }) });
      log.error?.(`${kind} refresh failed:`, error.message);
      throw error;
    }).finally(() => running.delete(kind));
    running.set(kind, task);
    task.catch(() => {});
    return task;
  }

  function read(kind) {
    if (!refreshers[kind]) throw Object.assign(new Error('Unknown analysis'), { status: 404 });
    const analysis = kind === 'macro' ? macroMemory && { computedAt: macroMemory.computedAt, asOf: macroMemory.payload.asOf, payload: macroMemory.payload }
      : store.readAnalysis(kind);
    return { kind, running: running.has(kind), refresh: store.refreshState(kind), computedAt: analysis?.computedAt ?? null,
      asOf: analysis?.asOf ?? null, analysis: analysis?.payload ?? null };
  }

  // Called every minute by the server. Starts a refresh when the newest scheduled slot has passed since the last start.
  function tick() {
    for (const kind of Object.keys(refreshers)) {
      if (kind === 'intermarket' && !provider) continue;
      const state = store.refreshState(kind);
      const slot = latestSlot(kind, now());
      const lastStart = state?.startedAt ? new Date(state.startedAt) : null;
      const lastSlot = lastStart ? latestSlot(kind, lastStart) : null;
      const failedRecently = state?.state === 'failed' && now() - lastStart < 30 * 60_000;
      const stored = kind === 'macro' ? macroMemory : store.readAnalysis(kind);
      if (!running.has(kind) && !failedRecently && (!lastSlot || lastSlot < slot || !stored)) refresh(kind);
    }
  }

  return { refresh, read, tick, store, canRefresh: (kind) => kind !== 'intermarket' || Boolean(provider), close: () => store.close() };
}
