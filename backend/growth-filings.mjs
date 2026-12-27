import { mkdtemp, open, readFile, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { isoDate } from './database.mjs';
import { createSecDownloader, secArtifactUrl } from './sec.mjs';

const dayMilliseconds = 86_400_000;
const maxFactsBytes = 32 * 1024 * 1024;
const cacheTtl = 60 * 60 * 1000;
const maxCachedIssuers = 32;
const maxPendingDownloads = 2;
const accessionPattern = /^\d{10}-\d{2}-\d{6}$/;
const revenueTags = ['RevenueFromContractWithCustomerExcludingAssessedTax', 'Revenues', 'SalesRevenueNet', 'RevenueFromContractWithCustomerIncludingAssessedTax'];
const dilutedEpsTag = 'EarningsPerShareDiluted';
const daysBetween = (from, to) => (Date.parse(to) - Date.parse(from)) / dayMilliseconds;
const normalizeCik = (value) => /^\d{1,10}$/.test(String(value)) && Number(value) > 0 ? String(value).padStart(10, '0') : null;
const unavailable = (reason) => ({ state: 'unavailable', current: null, prior: null, yearOverYear: null, change: null, reason });

export function issuerCikAt(db, { securityId, date, dataVersion }) {
  if (!db.prepare("SELECT 1 FROM sqlite_schema WHERE type='table' AND name='sec_enrichment_evidence'").get()) return null;
  const matches = db.prepare(`SELECT DISTINCT json_extract(e.evidence, '$.cik') AS cik
    FROM sec_enrichment_runs AS r CROSS JOIN sec_enrichment_evidence AS e
    WHERE r.warehouse_version<=? AND e.run_key=r.run_key AND e.security_id=? AND e.known_at<=?`).all(dataVersion, securityId, date);
  const candidates = new Set(matches.map(({ cik }) => normalizeCik(cik)).filter(Boolean));
  return candidates.size === 1 ? [...candidates][0] : null;
}

function compactFacts(document) {
  const concepts = document.facts?.['us-gaap'];
  const select = (tag, unit) => (Array.isArray(concepts?.[tag]?.units?.[unit]) ? concepts[tag].units[unit] : [])
    .map(({ start, end, filed, accn, form, val }) => ({ start, end, filed, accn, form, val, unit, tag }));
  return {
    cik: normalizeCik(document.cik), name: document.entityName,
    revenue: revenueTags.flatMap((tag) => select(tag, 'USD')),
    dilutedEps: select(dilutedEpsTag, 'USD/shares'),
  };
}

function quarterFact(fact, date) {
  const { start, end, filed, accn, form, val } = fact;
  if (!isoDate(start) || !isoDate(end) || !isoDate(filed) || end > filed || filed >= date
      || !accessionPattern.test(accn ?? '') || !/^(10-Q|10-K)(\/A)?$/.test(form ?? '') || !Number.isFinite(val)) return false;
  const length = daysBetween(start, end);
  return length >= 70 && length <= 110;
}

function selectPeriodFact(facts, { start, end }, cik, tags) {
  for (const tag of tags) {
    const matching = facts.filter((item) => item.tag === tag && item.start === start && item.end === end)
      .sort((left, right) => right.filed.localeCompare(left.filed) || right.accn.localeCompare(left.accn));
    if (!matching.length) continue;
    const latest = matching[0];
    if (matching.some((item) => item.filed === latest.filed && item.val !== latest.val)) return null;
    return { value: latest.val, unit: latest.unit, start, end, filed: latest.filed, accession: latest.accn, tag,
      filingUrl: `https://www.sec.gov/Archives/edgar/data/${Number(cik)}/${latest.accn.replaceAll('-', '')}/${latest.accn}-index.htm` };
  }
  return null;
}

function comparableYearEarlier(current, candidate) {
  const endGap = daysBetween(candidate.end, current.end);
  const startGap = daysBetween(candidate.start, current.start);
  return endGap >= 350 && endGap <= 380 && startGap >= 350 && startGap <= 380 && Math.abs(endGap - startGap) <= 8;
}

function comparison(facts, period, cik, tags) {
  const current = selectPeriodFact(facts, period, cik, tags);
  if (!current) return unavailable('No unambiguous reported value for this quarter.');
  const periods = new Map(facts.filter((fact) => fact.tag === current.tag && comparableYearEarlier(current, fact))
    .map(({ start, end }) => [`${start}|${end}`, { start, end }]));
  const [priorPeriod] = [...periods.values()].sort((left, right) =>
    Math.abs(daysBetween(left.end, current.end) - 365) - Math.abs(daysBetween(right.end, current.end) - 365));
  const prior = priorPeriod ? selectPeriodFact(facts, priorPeriod, cik, [current.tag]) : null;
  if (!prior) return { ...unavailable('No comparable prior-year quarter uses the same reported concept and unit.'), state: 'partial', current };
  const change = current.value - prior.value;
  const yearOverYear = prior.value > 0 && current.value >= 0 ? change / prior.value : null;
  return { state: 'ready', current, prior, change, yearOverYear,
    ...(yearOverYear === null && { reason: 'Percentage growth is undefined here. Compare absolute change because the prior value was nonpositive or the current value is negative.' }) };
}

export function compareSecGrowthQuarters(document, date) {
  const { revenue, dilutedEps, cik } = document.facts ? compactFacts(document) : document;
  const availableRevenue = revenue.filter((fact) => quarterFact(fact, date));
  const availableEps = dilutedEps.filter((fact) => quarterFact(fact, date));
  const latest = [...availableRevenue, ...availableEps].sort((a, b) => b.end.localeCompare(a.end)
    || Math.abs(daysBetween(a.start, a.end) - 91) - Math.abs(daysBetween(b.start, b.end) - 91))[0];
  const period = latest ? { start: latest.start, end: latest.end } : null;
  if (!period) return { state: 'unavailable', period, revenue: unavailable('No qualifying reported quarter.'),
    dilutedEps: unavailable('No qualifying reported quarter.'), reason: 'No standalone quarterly facts were filed before the selected session.' };
  const sales = comparison(availableRevenue, period, cik, revenueTags);
  const eps = comparison(availableEps, period, cik, [dilutedEpsTag]);
  return { state: sales.state === 'ready' && eps.state === 'ready' ? 'ready' : 'partial', period, revenue: sales, dilutedEps: eps };
}

async function readArchivedFacts(directory, cik) {
  if (!directory) return null;
  for (const path of [join(directory, `CIK${cik}-facts.json`), join(directory, 'facts', `CIK${cik}.json`)]) {
    const file = await open(path, 'r').catch((error) => { if (error.code === 'ENOENT') return null; throw error; });
    if (!file) continue;
    try {
      const stat = await file.stat();
      if (!stat.isFile() || stat.size > maxFactsBytes || !stat.size) continue;
      const payload = JSON.parse(await file.readFile('utf8'));
      if (normalizeCik(payload.cik) !== cik || typeof payload.entityName !== 'string' || !payload.facts) continue;
      const document = compactFacts(payload);
      if (!document.revenue.length && !document.dilutedEps.length) continue;
      const provenance = payload.provenance ?? payload._provenance;
      const capturedAt = Number.isFinite(Date.parse(provenance?.capturedAt)) ? provenance.capturedAt : null;
      return { document, capturedAt, localArchive: true };
    } catch (error) {
      if (!(error instanceof SyntaxError)) throw error;
    } finally {
      await file.close();
    }
  }
  return null;
}

export function createSecGrowthReader({ userAgent, download, localDirectory, now = Date.now } = {}) {
  let downloader = download;
  const cached = new Map();
  const pending = new Map();

  async function liveFacts(cik) {
    downloader ??= createSecDownloader({ userAgent, attempts: 1 });
    const directory = await mkdtemp(join(tmpdir(), 'market-growth-filings-'));
    try {
      const destination = join(directory, 'facts.json');
      const metadata = await downloader(secArtifactUrl('companyfacts', cik), destination,
        { signal: AbortSignal.timeout(12_000), maximumBytes: maxFactsBytes });
      const payload = JSON.parse(await readFile(destination, 'utf8'));
      if (normalizeCik(payload.cik) !== cik || typeof payload.entityName !== 'string' || !payload.facts) {
        throw new Error('SEC Company Facts does not match the requested issuer.');
      }
      return { document: compactFacts(payload), capturedAt: metadata.capturedAt, localArchive: false };
    } finally {
      await rm(directory, { recursive: true, force: true });
    }
  }

  function cache(cik, value, ttl = cacheTtl) {
    const entry = { ...value, expires: now() + ttl };
    cached.delete(cik);
    cached.set(cik, entry);
    if (cached.size > maxCachedIssuers) cached.delete(cached.keys().next().value);
    return entry;
  }

  async function load(cik) {
    const prior = cached.get(cik);
    if (prior?.expires > now()) {
      cached.delete(cik);
      cached.set(cik, prior);
      return prior;
    }
    if (pending.has(cik)) return pending.get(cik);
    if (pending.size >= maxPendingDownloads) throw new Error('SEC filing checks are busy. Try again after the current requests finish.');
    const work = (async () => {
      if (!userAgent && !downloader) {
        const archived = await readArchivedFacts(localDirectory, cik);
        if (archived) return cache(cik, archived);
      }
      try {
        return cache(cik, await liveFacts(cik));
      } catch (error) {
        const archived = await readArchivedFacts(localDirectory, cik);
        if (!archived) throw error;
        return cache(cik, { ...archived, liveUnavailable: true }, 60_000);
      }
    })();
    pending.set(cik, work);
    try { return await work; }
    finally { pending.delete(cik); }
  }

  return async function read({ security, date, mappedCik, suppliedCik }) {
    const specified = normalizeCik(suppliedCik);
    if (mappedCik && specified && mappedCik !== specified) throw Object.assign(new Error('CIK conflicts with the warehouse issuer evidence.'), { status: 409 });
    const cik = mappedCik ?? specified;
    if (!cik) return { state: 'unavailable', security, reason: 'No unambiguous dated SEC issuer match is available. Supply the verified issuer CIK.' };
    const companyFactsUrl = secArtifactUrl('companyfacts', cik);
    let loaded;
    try { loaded = await load(cik); }
    catch (error) {
      const reason = error.message === 'SEC_USER_AGENT must identify your application and include a contact email'
        ? 'Set SEC_USER_AGENT to an application name and contact email to enable live filing checks.'
        : 'SEC filing data could not be loaded. Retry the request or inspect Company Facts directly.';
      return { state: 'unavailable', security, companyFactsUrl, reason };
    }
    return { ...compareSecGrowthQuarters(loaded.document, date), security, companyFactsUrl, capturedAt: loaded.capturedAt ?? null, localArchive: loaded.localArchive, liveUnavailable: Boolean(loaded.liveUnavailable),
      issuer: { cik, name: loaded.document.name, match: mappedCik ? 'warehouse-evidence' : 'user-supplied' } };
  };
}
