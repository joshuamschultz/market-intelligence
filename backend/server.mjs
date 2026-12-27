import { createHash, createHmac, timingSafeEqual } from 'node:crypto';
import { createServer } from 'node:http';
import { readdir, readFile, stat } from 'node:fs/promises';
import { dirname, resolve } from 'node:path';
import { DatabaseSync } from 'node:sqlite';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { bulkSessionStatus, CALCULATION_VERSION, dailyPublication, openDatabase } from './database.mjs';
import { expectedSessions, latestFinalizableSession, shiftDate } from './calendar.mjs';
import { journalDueDate } from './journal.mjs';
import { autoUpdateSetting, createUpdateRunner, saveAutoUpdate } from './auto-update.mjs';
import { runWorkspace } from '../scripts/workspace.mjs';
import { createService, dailyCaptureAvailability, defaultMarketSyncAfter, hasUnprovedDailyGap, marketSyncAfter,
  orderedDailyPoint, orderedDailyTarget, scheduledJournalReadiness, scheduledPrecomputeKey } from './service.mjs';
import { runningRelease } from '../scripts/release.mjs';
import { createResearchAccess, isResearchAuthorization } from './ai-access.mjs';
import { createResearchHttp, researchRequestBytes } from './ai-mcp.mjs';
import { createResearchEngine } from './ai-research.mjs';
import { createSecGrowthReader } from './growth-filings.mjs';
import { invokeResearchTool, parseGrowthFilingsInput } from './ai-tools.mjs';
import { createResearchWorkspaceWriter } from './ai-workspace-writes.mjs';
import { createMarketContext } from './market-context.mjs';
import { EodhdProvider } from './provider.mjs';

const publicDir = fileURLToPath(new URL('../frontend/', import.meta.url));
const backendDir = fileURLToPath(new URL('./', import.meta.url));
const codeRoot = fileURLToPath(new URL('../', import.meta.url));
const packagePath = resolve(codeRoot, 'package.json');
const release = runningRelease(resolve(codeRoot));
const contentTypes = new Map([
  ['html', 'text/html; charset=utf-8'],
  ['css', 'text/css; charset=utf-8'],
  ['js', 'text/javascript; charset=utf-8'],
  ['svg', 'image/svg+xml'],
  ['json', 'application/json; charset=utf-8'],
  ['png', 'image/png'],
  ['ico', 'image/x-icon'],
]);
const commonHeaders = {
  'Cache-Control': 'no-store',
  'X-Content-Type-Options': 'nosniff',
  'X-Frame-Options': 'DENY',
  'Referrer-Policy': 'no-referrer',
  'Content-Security-Policy': "default-src 'self'; script-src 'self'; style-src 'self' 'unsafe-inline' https://fonts.googleapis.com; font-src 'self' https://fonts.gstatic.com; img-src 'self' data:; connect-src 'self'; object-src 'none'; base-uri 'self'; frame-ancestors 'none'; form-action 'self'",
};
const loopbackNames = new Set(['localhost', '127.0.0.1', '[::1]', '::1']);

async function readBody(request, maxBytes = 30 * 1024 * 1024) {
  const tooLarge = () => Object.assign(new Error('Request exceeds the body size limit'), { status: 413 });
  if (Number(request.headers['content-length']) > maxBytes) throw tooLarge();
  const chunks = [];
  let total = 0;
  for await (const chunk of request) {
    total += chunk.length;
    if (total > maxBytes) throw tooLarge();
    chunks.push(chunk);
  }
  if (!total) return {};
  try { return JSON.parse(Buffer.concat(chunks).toString('utf8')); }
  catch { throw Object.assign(new Error('Request body must be JSON'), { status: 400 }); }
}

const sessionCookieName = 'mi_session';
const sessionMaxAgeSeconds = 400 * 24 * 60 * 60;

function sessionValue(token) {
  return createHmac('sha256', token).update('market-intelligence-session-v1').digest('hex');
}

function sameSecret(provided, expected) {
  const a = Buffer.from(provided);
  const b = Buffer.from(expected);
  return a.length === b.length && timingSafeEqual(a, b);
}

function sessionCookie(request) {
  for (const part of (request.headers.cookie || '').split(';')) {
    const [name, ...rest] = part.trim().split('=');
    if (name === sessionCookieName) return rest.join('=');
  }
  return '';
}

function hasValidSession(request, token) {
  const provided = sessionCookie(request);
  return Boolean(token && provided) && sameSecret(provided, sessionValue(token));
}

function sessionSetCookie(token) {
  return `${sessionCookieName}=${sessionValue(token)}; Path=/; Max-Age=${sessionMaxAgeSeconds}; HttpOnly; Secure; SameSite=Strict`;
}

function authorized(request, token) {
  if (!token) return true;
  if (hasValidSession(request, token)) return true;
  const header = request.headers.authorization || '';
  let provided;
  if (header.startsWith('Bearer ')) provided = header.slice(7);
  else if (header.startsWith('Basic ')) provided = Buffer.from(header.slice(6), 'base64').toString('utf8').split(':').slice(1).join(':');
  if (!provided) return false;
  return sameSecret(provided, token);
}

let workspaceBuild;
export async function buildInformation() {
  if (release) {
    const { releaseId, appVersion, buildHash, builtAt, deployment } = release;
    return { appVersion, releaseId, buildHash, calculationVersion: CALCULATION_VERSION, deployment, builtAt,
      version: `${CALCULATION_VERSION}.${buildHash}` };
  }
  const folders = await Promise.all([publicDir, backendDir].map(async (folder) => (await readdir(folder, { withFileTypes: true }))
    .filter((entry) => entry.isFile()).map((entry) => resolve(folder, entry.name))));
  const files = [packagePath, ...folders.flat()].sort();
  const modified = await Promise.all(files.map((file) => stat(file).then(({ mtimeMs, size }) => [mtimeMs, size])));
  const signature = JSON.stringify([files, modified]);
  if (workspaceBuild?.signature === signature) return workspaceBuild.metadata;
  const contents = await Promise.all(files.map((file) => readFile(file)));
  const hash = createHash('sha256');
  for (const [index, file] of files.entries()) {
    hash.update(file.slice(codeRoot.length)).update(':').update(String(contents[index].length)).update(':').update(contents[index]);
  }
  const buildHash = hash.digest('hex');
  const metadata = { appVersion: JSON.parse(contents[files.indexOf(packagePath)]).version, releaseId: null, buildHash,
    calculationVersion: CALCULATION_VERSION, deployment: 'workspace', builtAt: null, version: `${CALCULATION_VERSION}.${buildHash}` };
  workspaceBuild = { signature, metadata };
  return metadata;
}

export function createHandler({ service, token = '', host = '127.0.0.1', research, access, researchRuntime, autoUpdate, updateRunner }) {
  const isLocal = loopbackNames.has(host);
  const researchHttp = research && access ? createResearchHttp({ research, access }) : null;
  return async (req, res) => {
    let renewSession = false;
    const send = (status, headers, body) => {
      const session = renewSession ? { 'Set-Cookie': sessionSetCookie(token) } : {};
      res.writeHead(status, { ...commonHeaders, ...session, ...headers });
      res.end(req.method === 'HEAD' ? null : body);
    };
    const json = (status, body, headers = {}) => send(status, { 'Content-Type': 'application/json; charset=utf-8', ...headers }, JSON.stringify(body));
    try {
      const { pathname, searchParams } = new URL(req.url, 'http://localhost');
      const hostname = new URL(`http://${req.headers.host || 'localhost'}`).hostname;
      if (isLocal && !loopbackNames.has(hostname)) return json(403, { error: 'Use the local workspace address' });
      if (pathname === '/mcp' || pathname.startsWith('/research/v1/')) {
        if (!researchHttp) return json(404, { error: 'Research route not found' });
        return await researchHttp.handle({ req, res, pathname, json, readBody });
      }
      if (isResearchAuthorization(req.headers.authorization) || !authorized(req, token)) {
        return json(401, { error: 'Workspace authentication required' }, { 'WWW-Authenticate': 'Basic realm="Market Intelligence", charset="UTF-8"' });
      }
      renewSession = Boolean(token) && !hasValidSession(req, token);
      if (pathname.startsWith('/api/v1/')) {
        if (!['GET', 'HEAD'].includes(req.method) && req.headers.origin) {
          const remote = new URL(req.headers.origin).host;
          if (remote !== req.headers.host) return json(403, { error: 'Cross-origin mutation is denied' });
        }
        if (pathname === '/api/v1/build' && ['GET', 'HEAD'].includes(req.method)) return json(200, await buildInformation());
        if (pathname === '/api/v1/settings/auto-update' && autoUpdate) {
          if (['GET', 'HEAD'].includes(req.method)) return json(200, autoUpdateSetting(autoUpdate));
          if (req.method === 'PUT') return json(200, saveAutoUpdate(autoUpdate, await readBody(req)));
          return json(405, { error: 'Automatic update method is unavailable' });
        }
        if (pathname === '/api/v1/data/update-latest' && updateRunner) {
          if (['GET', 'HEAD'].includes(req.method)) return json(200, updateRunner.state());
          if (req.method === 'POST') return json(202, updateRunner.start());
          return json(405, { error: 'Update method is unavailable' });
        }
        if (pathname === '/api/v1/research-access' || pathname.startsWith('/api/v1/research-access/')) {
          if (!access) return json(404, { error: 'Research access is unavailable' });
          if (pathname === '/api/v1/research-access') {
            if (['GET', 'HEAD'].includes(req.method)) return json(200, { ...access.list(), runtime: researchRuntime ?? null });
            if (req.method === 'POST') return json(201, access.create(await readBody(req, researchRequestBytes)));
          }
          const id = /^\/api\/v1\/research-access\/([^/]+)$/.exec(pathname)?.[1];
          if (id && req.method === 'PATCH') return json(200, access.update(id, await readBody(req, researchRequestBytes)));
          if (id && req.method === 'DELETE') return json(200, access.revoke(id));
          return json(405, { error: 'Research access method is unavailable' });
        }
        if (pathname === '/api/v1/growth-discovery' || pathname === '/api/v1/growth-discovery/filings') {
          const filings = pathname.endsWith('/filings');
          if (!(filings ? req.method === 'POST' : ['GET', 'HEAD'].includes(req.method))) {
            return json(405, { error: 'Growth discovery method is unavailable' });
          }
          if (!research) return json(503, { error: 'Growth discovery is unavailable' });
          const { date, asOf = date, limit, offset, view, healthModel: _healthModel, ...scope } = Object.fromEntries(searchParams);
          const context = Object.fromEntries(Object.entries({ ...scope, ...(asOf && { asOf }) })
            .map(([key, value]) => [key, ['dataVersion', 'universeVersion', 'modelVersion'].includes(key) ? Number(value) : value]));
          if (filings) {
            const body = await readBody(req, researchRequestBytes);
            return json(200, await research.growthFilings(parseGrowthFilingsInput({ ...body, context })));
          }
          const input = { context, ...(view !== undefined && { view }),
            ...(limit !== undefined && { limit: Number(limit) }), ...(offset !== undefined && { offset: Number(offset) }) };
          return json(200, await invokeResearchTool(research, { scopes: ['research:read'] }, 'growth_discovery', input));
        }
        const body = ['POST', 'PUT', 'PATCH'].includes(req.method) ? await readBody(req) : {};
        const outcome = await service.dispatch({ method: req.method === 'HEAD' ? 'GET' : req.method, url: req.url, body });
        const result = pathname === '/api/v1/config' && outcome.status === 200
          ? { ...outcome.body, build: await buildInformation() } : outcome.body;
        return send(outcome.status, outcome.headers, typeof result === 'string' || Buffer.isBuffer(result) ? result : JSON.stringify(result));
      }
      if (!['GET', 'HEAD'].includes(req.method)) return json(405, { error: 'Method not allowed' });
      const filename = pathname === '/' ? 'index.html' : pathname.slice(1);
      if (!/^[A-Za-z0-9_-]+\.(?:html|css|js|svg|json|png|ico)$/.test(filename)) return json(404, { error: 'Route not found' });
      const type = contentTypes.get(filename.split('.').at(-1));
      const content = await readFile(resolve(publicDir, filename));
      return send(200, { 'Content-Type': type }, content);
    } catch (error) {
      if (res.headersSent) { res.end(); return; }
      const status = error.status || (error.code === 'ENOENT' ? 404 : 500);
      if (status === 500) console.error('Workspace request failed:', error.message);
      return json(status, { error: status === 404 ? 'Route not found' : status === 500 ? 'Request failed' : error.message });
    }
  };
}

export function createDailyTick(service, db, { after: afterSetting = defaultMarketSyncAfter, providerEnabled: providerSetting = false,
  config = process.env, now = () => new Date() } = {}) {
  const read = (setting) => (typeof setting === 'function' ? setting() : setting);
  const eligible = (date) => bulkSessionStatus(db, date, { verifiedOnly: true });
  const active = db.prepare("SELECT 1 FROM jobs WHERE type=? AND status IN ('queued','running') LIMIT 1");
  const completedNasdaq = db.prepare(`SELECT 1 FROM jobs WHERE type='nasdaq-refresh' AND status='complete'
    AND json_extract(result, '$.captureDate')>=? UNION ALL SELECT 1 FROM ingestion_runs WHERE provider='nasdaq'
    AND dataset LIKE 'stocks-screener:%' AND status='complete' AND json_extract(detail, '$.catalogDate')>=? LIMIT 1`);
  const completedReference = db.prepare("SELECT 1 FROM jobs WHERE type='provider-reference' AND status='complete' AND json_extract(result, '$.referenceDate')>=? LIMIT 1");
  const scheduledBackups = db.prepare(`SELECT status,updated_at FROM jobs WHERE type='backup'
    AND json_extract(payload,'$.scheduledFor')=? ORDER BY rowid`);
  const lastAttempts = new Map();
  const retryInterval = 30 * 60 * 1000;
  const attemptDue = (stage, scope, stamp) => {
    const last = lastAttempts.get(stage);
    return last?.scope !== scope || stamp - last.stamp > retryInterval;
  };
  const attempted = (stage, scope, stamp) => lastAttempts.set(stage, { scope, stamp });
  return () => {
    const after = marketSyncAfter(read(afterSetting));
    const providerEnabled = Boolean(read(providerSetting));
    const clock = now();
    const finalized = latestFinalizableSession(clock, after);
    const stamp = clock.getTime();
    const nasdaqEnabled = config.MARKET_NASDAQ_SYNC === '1';
    const referenceEnabled = providerEnabled && config.MARKET_REFERENCE_SYNC === '1';
    const precomputeEnabled = config.MARKET_PRECOMPUTE === '1';
    const captureAhead = config.MARKET_CAPTURE_AHEAD === '1';
    const ordered = precomputeEnabled ? orderedDailyPoint(db) : null;
    if (ordered?.date > finalized) return;
    const date = ordered ? orderedDailyTarget({ ...ordered, ready: captureAhead || ordered.ready }, finalized) : finalized;
    const alreadyReady = ordered?.date === date && ordered.ready;
    const receipt = eligible(date);
    const publication = dailyPublication(db, date, receipt?.version);
    const availability = dailyCaptureAvailability(db, date, clock, after, { ordered: precomputeEnabled || captureAhead });
    const sourcesActive = ['provider-import', 'provider-bootstrap', 'provider-reference', 'nasdaq-refresh'].some((type) => active.get(type));
    // A pin without an adjacent proof cannot be repaired by importing more source facts.
    const backfillRequired = precomputeEnabled && !captureAhead && ordered.date === date && !alreadyReady && hasUnprovedDailyGap(db, ordered);
    if (!alreadyReady && !backfillRequired && (precomputeEnabled ? !sourcesActive : !active.get('provider-import'))) {
      if (providerEnabled && availability.due) {
        const captureAttempt = availability.attempts + 1;
        service.enqueue('provider-import', { bulk: true, date, scheduledFor: date, captureAttempt, verifiedOnly: true,
          ...(availability.captureDay && { captureDay: availability.captureDay }),
          skipCaptured: true, force: !!availability.receipt,
          ...(captureAhead ? { captureOnly: true } : precomputeEnabled && { orderedDaily: true }) },
        `daily-capture:${date}:${availability.captureDay ? `${availability.captureDay}:` : ''}${captureAttempt}`);
      } else if ((providerEnabled || precomputeEnabled) && attemptDue('publication', date, stamp)) {
        const recovery = precomputeEnabled ? receipt && !publication && date
          : expectedSessions(shiftDate(date, -5), date).slice(-3).find((session) => {
            const receipt = eligible(session);
            return receipt && !dailyPublication(db, session, receipt.version);
          });
        if (recovery) {
          attempted('publication', date, stamp);
          service.enqueue('provider-import', { bulk: true, date: recovery, verifiedOnly: true, skipCaptured: true, localOnly: true,
            ...(captureAhead ? { captureOnly: true } : precomputeEnabled && { orderedDaily: true }) }, `daily-publication:${recovery}:${eligible(recovery).version}`);
        }
      }
    }
    const referenceRequired = referenceEnabled && !backfillRequired;
    const nasdaqRequired = nasdaqEnabled && !backfillRequired;
    if ((publication || captureAhead && availability.receipt) && !alreadyReady && referenceRequired && !completedReference.get(date) && !active.get('provider-reference')
        && attemptDue('reference', date, stamp)) {
      attempted('reference', date, stamp);
      service.enqueue('provider-reference', { scheduledFor: date,
        ...(captureAhead ? { captureOnly: true } : precomputeEnabled && { orderedDaily: true }) });
    }
    if ((publication || captureAhead && availability.receipt) && !alreadyReady && nasdaqRequired && !completedNasdaq.get(date, date) && !active.get('nasdaq-refresh')
        && attemptDue('nasdaq', date, stamp)) {
      attempted('nasdaq', date, stamp);
      service.enqueue('nasdaq-refresh', { scheduledFor: date,
        ...(captureAhead ? { captureOnly: true } : precomputeEnabled && { orderedDaily: true }) });
    }
    const readiness = publication || alreadyReady ? scheduledJournalReadiness(db, {
      date, nasdaqEnabled: nasdaqRequired, referenceEnabled: referenceRequired, precomputeEnabled,
    }) : null;
    const preparationKey = readiness?.dataVersion && scheduledPrecomputeKey(date, readiness.dataVersion);
    if (['waiting_for_precompute', 'precompute_failed'].includes(readiness?.state)
        && !['production-precompute', 'workspace-precompute', 'rank-materialize', 'materialize'].some((type) => active.get(type))
        && attemptDue('precompute', preparationKey, stamp)) {
      attempted('precompute', preparationKey, stamp);
      service.enqueue('production-precompute', { scheduledFor: date,
        context: { ...service.workspaceConfiguration(), date, dataVersion: readiness.dataVersion },
      }, preparationKey);
    }
    const scope = readiness?.state === 'ready' ? service.journalConfiguration() : null;
    const journalDate = scope && journalDueDate(db, { publishedDate: date, scope, now: clock });
    if (journalDate && !active.get('journal-generate') && attemptDue('journal', journalDate, stamp)) {
      attempted('journal', journalDate, stamp);
      service.enqueue('journal-generate', { asOfDate: journalDate, context: { dataVersion: readiness.dataVersion,
        universe: scope.universe, universeVersion: scope.universeVersion, basis: scope.basis, benchmark: scope.benchmark,
        model: scope.analysisModel, modelVersion: scope.analysisModelVersion, classification: scope.classification,
        reference: scope.referenceMode }, includeNotes: false });
    }
    const backups = config.MARKET_BACKUP === '1' ? scheduledBackups.all(date) : [];
    const backupAttempt = backups.length + 1;
    const backupDue = !backups.some(({ status }) => ['complete', 'queued', 'running'].includes(status))
      && backupAttempt <= 3 && (backupAttempt === 1 || stamp - Date.parse(backups.at(-1).updated_at) >= retryInterval);
    if (readiness?.state === 'ready' && config.MARKET_BACKUP === '1' && backupDue &&
        !['backup', 'provider-bootstrap', 'provider-import', 'production-precompute', 'workspace-precompute', 'rank-materialize', 'materialize',
          'provider-reference', 'nasdaq-refresh', 'journal-generate'].some((type) => active.get(type))) {
      service.enqueue('backup', { format: 'sqlite', scheduledFor: date, backupAttempt, retain: config.MARKET_BACKUP_RETAIN ?? null },
        backupAttempt === 1 ? `backup:${date}` : `backup:${date}:${backupAttempt}`);
    }
    if (precomputeEnabled && readiness?.state === 'ready') service.prepareStandard?.({ date, version: readiness.dataVersion });
    else if (captureAhead && precomputeEnabled && ordered?.date === finalized && availability.receipt
        && !['provider-import', 'provider-bootstrap', 'provider-reference', 'nasdaq-refresh'].some((type) => active.get(type))
        && !(providerEnabled && availability.due)) {
      service.prepareCurrent?.({ date: finalized, version: ordered.dataVersion });
    }
    else if (precomputeEnabled && !publication && (!providerEnabled || availability.state === 'exhausted') &&
      !['provider-import', 'provider-bootstrap', 'provider-reference', 'nasdaq-refresh'].some((type) => active.get(type))) {
      service.prepareStandard?.({ date });
    }
  };
}

function schedule(service, db, hasProviderKey) {
  const setting = () => autoUpdateSetting(db);
  const tick = createDailyTick(service, db, { after: () => setting().time, providerEnabled: () => setting().enabled && hasProviderKey });
  const run = () => {
    try { tick(); } catch (error) { console.error('Daily workspace update failed:', error.message); }
  };
  const timer = setInterval(run, 60_000);
  run();
  timer.unref();
  return timer;
}

export function startServer() {
  try { process.loadEnvFile(); } catch (error) { if (error.code !== 'ENOENT') throw error; }
  const cutoff = marketSyncAfter(process.env.MARKET_SYNC_AFTER);
  process.env.MARKET_SYNC_AFTER = cutoff;
  const host = process.env.HOST || '127.0.0.1';
  const port = Number(process.env.PORT || 4173);
  const token = process.env.MARKET_ACCESS_TOKEN || '';
  if (!loopbackNames.has(host) && token.length < 20) throw new Error('Set a workspace access token of at least 20 characters before using a non-loopback address');
  const db = openDatabase();
  db.prepare("UPDATE jobs SET status='failed', error='Workspace stopped before job completion' WHERE status='running'").run();
  const warehouse = db.location();
  const marketContext = createMarketContext({ filename: warehouse ? `${warehouse}.context.sqlite` : ':memory:',
    provider: process.env.EODHD_API_KEY ? EodhdProvider() : null });
  const service = createService({ db, marketContext });
  const researchDb = warehouse ? new DatabaseSync(warehouse, { readOnly: true }) : db;
  if (researchDb !== db) researchDb.exec('PRAGMA busy_timeout=5000');
  const access = createResearchAccess({ filename: warehouse ? `${warehouse}.research-access.sqlite` : ':memory:' });
  const workspaceWriter = warehouse ? createResearchWorkspaceWriter(warehouse) : null;
  const research = createResearchEngine(researchDb, { workspaceWriter, marketContext,
    readGrowthFilings: createSecGrowthReader({ userAgent: process.env.SEC_USER_AGENT,
      localDirectory: warehouse ? resolve(dirname(warehouse), 'raw/sec') : undefined }) });
  const workspace = release ? resolve(codeRoot, '../../..') : codeRoot;
  const researchRuntime = { command: process.execPath, scriptPath: resolve(workspace, 'scripts/research-mcp.mjs'), database: warehouse };
  const server = createServer(createHandler({ service, token, host, research, access, researchRuntime, autoUpdate: db,
    updateRunner: createUpdateRunner({ run: (print) => runWorkspace(['update', '--wait-analysis'], { workspace, print }) }) }));
  const timer = schedule(service, db, Boolean(process.env.EODHD_API_KEY));
  const contextTimer = setInterval(() => { try { marketContext.tick(); } catch (error) { console.error('Market context refresh failed:', error.message); } }, 60_000);
  contextTimer.unref();
  setTimeout(() => marketContext.tick(), 5_000).unref();
  server.on('close', () => {
    clearInterval(timer);
    clearInterval(contextTimer);
    marketContext.close();
    if (researchDb !== db) researchDb.close();
    access.close();
    db.close();
  });
  server.listen(port, host, () => console.log(`Market Intelligence at http://${host.includes(':') ? `[${host}]` : host}:${port}`));
  return server;
}

if (process.argv[1] && import.meta.url === pathToFileURL(resolve(process.argv[1])).href) startServer();
