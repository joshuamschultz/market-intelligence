import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import { createHash } from 'node:crypto';
import { existsSync, mkdtempSync, readFileSync, rmSync, statSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { setTimeout as delay } from 'node:timers/promises';
import test from 'node:test';
import { CALCULATION_VERSION, createJob, jobById, openDatabase, updateJob } from '../backend/database.mjs';
import { fiveYearArguments, fiveYearJobType, resolveFiveYearTarget, runFiveYearBuild } from '../scripts/run-fiveyear-build.mjs';

const gib = 2 ** 30;
const nodeChild = (script, options) => spawn(process.execPath, ['-e', script], options);
const testSource = 18927;
const testAnchor = '2026-11-27';
const sampleBytes = 'verified archive fixture';

function fixture(t) {
  const directory = mkdtempSync(join(tmpdir(), 'market-fiveyear-test-'));
  const source = join(directory, 'source.sqlite');
  const db = openDatabase(source);
  db.prepare('INSERT INTO meta VALUES(?,?)').run('data_version', String(testSource));
  const publish = db.prepare('INSERT INTO daily_publications VALUES (?,?,?,?,?,?)');
  publish.run('2026-11-20', 18909, '2-081799bad3bf', 18914, '[]', '2026-11-22T05:00:42.277Z');
  publish.run(testAnchor, testSource, 'older-calculation', testSource, '[]', '2026-11-30T12:19:45.687Z');
  db.exec('CREATE TRIGGER unrelated_feature AFTER UPDATE ON jobs BEGIN SELECT 1; END');
  t.after(() => {
    db.close();
    rmSync(directory, { recursive: true, force: true });
  });
  const triggers = () => db.prepare("SELECT name FROM sqlite_schema WHERE type='trigger' ORDER BY name").all().map(({ name }) => name);
  return { db, source, triggers, options: { source, outputRoot: directory, freeBytes: () => 42 * gib, pollMs: 10 } };
}

async function until(check) {
  const end = Date.now() + 5000;
  while (!check()) {
    assert.ok(Date.now() < end, 'timed out awaiting job state');
    await delay(10);
  }
}

function result(output, overrides = {}) {
  const digest = 'a'.repeat(64);
  return { output, source: 'read-only pinned revisions', sourceVersionBefore: testSource, sourceVersionAfter: testSource,
    calculationVersion: CALCULATION_VERSION, scope: 'all', coverageTarget: 'five-year', calibration: 'full',
    readback: 'all fields on sampled sessions', elapsedMs: 672000, totalElapsedMs: 705000,
    boundaryOracle: [{ phase: 'core', sessions: 54, velocitySnapshots: 54, leaderContexts: 54 }],
    archive: { bytes: sampleBytes.length, sha256: createHash('sha256').update(sampleBytes).digest('hex') },
    stages: [{ from: '2021-11-22', to: testAnchor, dataVersion: testSource, sessions: 1260, recipes: 86, availableRecipes: 86,
      sourcePin: { dataVersion: testSource, calculationVersion: CALCULATION_VERSION, sourceHash: digest, contextHash: digest },
      recipeDigest: digest, verified: { detailProducts: 10007, risk: { riskBlocks: 30021 }, ranges: { pairs: 2520 },
        calibration: { breadth: { recipes: 86, readyRecipes: 86, requestedPairs: 86, readyPairs: 86 },
          health: { missing: 0 }, sum: { state: 'prepared', verified: 1260 } } } }], ...overrides };
}

test('five-year target follows the latest verified daily publication of the current revision', (t) => {
  const { db } = fixture(t);
  assert.deepEqual(resolveFiveYearTarget(db), { version: testSource, to: testAnchor });
  db.prepare('INSERT INTO daily_publications VALUES (?,?,?,?,?,?)').run('2026-12-01', 18931, CALCULATION_VERSION, 18931, '[]', 'later');
  db.prepare("UPDATE meta SET value='18931' WHERE key='data_version'").run();
  assert.deepEqual(resolveFiveYearTarget(db), { version: 18931, to: '2026-12-01' });
});

test('explicit five-year overrides win over the resolved target', (t) => {
  const { db } = fixture(t);
  assert.deepEqual(resolveFiveYearTarget(db, { to: '2026-11-25' }), { version: testSource, to: '2026-11-25' });
  assert.deepEqual(resolveFiveYearTarget(db, { version: '18914' }), { version: 18914, to: '2026-11-20' });
  assert.deepEqual(resolveFiveYearTarget(db, { version: 18914, to: '2026-11-19' }), { version: 18914, to: '2026-11-19' });
  assert.throws(() => resolveFiveYearTarget(db, { to: '2026-11-28' }), /market session/);
  assert.throws(() => resolveFiveYearTarget(db, { version: 'latest' }), /data version/);
});

test('five-year target refuses a current revision without a verified daily publication', (t) => {
  const { db } = fixture(t);
  db.prepare("UPDATE meta SET value='18930' WHERE key='data_version'").run();
  assert.throws(() => resolveFiveYearTarget(db), /18930 has no verified daily publication/);
});

test('an explicit older revision cannot start while the source is at a newer revision', async (t) => {
  const { db, options } = fixture(t);
  await assert.rejects(runFiveYearBuild({ ...options, version: 18914, spawnProcess: () => { throw new Error('started'); } }),
    /Source revision changed. Expected 18914, found 18927/);
  assert.equal(db.prepare('SELECT count(*) AS count FROM jobs').get().count, 0);
});

test('five-year build code has no literal session or revision bounds', () => {
  for (const file of ['run-fiveyear-build', 'benchmark-pipeline', 'benchmark-calculations', 'benchmark-risk']) {
    const source = readFileSync(new URL(`../scripts/${file}.mjs`, import.meta.url), 'utf8');
    assert.doesNotMatch(source, /expectedSessions\([^)]*'\d{4}-\d{2}-\d{2}'\s*\)/, `${file} ends its session list at a literal date`);
    if (file === 'run-fiveyear-build') assert.doesNotMatch(source, /'\d{4}-\d{2}-\d{2}'|\b1\d{4}\b/, 'runner pins a literal date or revision');
  }
});

test('five-year runner pins the resolved benchmark command and waits below capacity without starting a child', async (t) => {
  assert.deepEqual(fiveYearArguments('/market.sqlite', '/derived.sqlite', { version: 18927, to: '2026-11-27' }).slice(1),
    ['--source', '/market.sqlite', '--output', '/derived.sqlite', '--version', '18927', '--to', '2026-11-27', '--sessions', '1260',
      '--scope', 'all', '--workers', '16', '--chunk-size', '48', '--worker-heap-mib', '4096', '--seed-mode', 'local',
      '--calibration', 'full', '--five-year-gate', '--boundary-oracle', '--full-readback', '--progress',
      '--max-output-gib', '36', '--max-pending-gib', '32']);
  const { db, options, triggers } = fixture(t);
  const abort = new AbortController();
  let registered;
  let launched = false;
  const build = runFiveYearBuild({ ...options, freeBytes: () => 39 * gib, signal: abort.signal, onRegistered: (job) => { registered = job; },
    spawnProcess: () => { launched = true; throw new Error('child started before space was ready'); } });
  const rejection = assert.rejects(build, /test stop/);
  await until(() => registered && jobById(db, registered.jobId)?.status === 'waiting_for_space');
  assert.equal(launched, false);
  const waiting = jobById(db, registered.jobId);
  assert.equal(waiting.type, fiveYearJobType);
  assert.equal(waiting.result.availableBytes, 39 * gib);
  assert.equal(waiting.result.requiredBytes, 40 * gib);
  assert.equal(waiting.result.dataVersion, testSource);
  assert.equal(waiting.result.to, testAnchor);
  assert.equal(existsSync(registered.output), false);
  assert.deepEqual(triggers(), ['unrelated_feature']);
  abort.abort(new Error('test stop'));
  await rejection;
  assert.equal(jobById(db, registered.jobId).status, 'interrupted');
  assert.deepEqual(triggers(), ['unrelated_feature']);
});

test('capacity transition waits for an active job, gates other claims, records progress, and awaits publication', async (t) => {
  const { db, options, triggers } = fixture(t);
  const active = createJob(db, 'prepare-context', {});
  updateJob(db, active.id, 'running', 23);
  const legacy = createJob(db, 'prepare-context', {});
  const chartBook = createJob(db, 'chartbook-industry', {});
  let bytes = 30 * gib;
  let registered;
  let launched = false;
  const build = runFiveYearBuild({ ...options, freeBytes: () => bytes, onRegistered: (job) => { registered = job; },
    spawnProcess: (_exec, args, childOptions) => {
      launched = true;
      assert.equal(args[4], registered.output);
      assert.deepEqual(triggers().filter((name) => name.startsWith('fiveyear_claim_')).length, 1);
      assert.equal(db.prepare("UPDATE jobs SET status='running' WHERE id=? RETURNING id").get(legacy.id), undefined);
      assert.equal(db.prepare("UPDATE jobs SET status='running' WHERE id=? RETURNING id").get(chartBook.id).id, chartBook.id);
      updateJob(db, chartBook.id, 'complete', 100);
      return nodeChild(`
        const fs = require('node:fs');
        fs.writeFileSync(${JSON.stringify(registered.output)}, ${JSON.stringify(sampleBytes)});
        console.error('cold 2026-10-02: shard 3 merge, 120/1260 merged sessions, 123 verified shard bytes');
        setTimeout(() => console.log(${JSON.stringify(JSON.stringify(result(registered.output)))}), 200);
      `, childOptions);
    } });
  await until(() => registered && jobById(db, registered.jobId).status === 'waiting_for_space');
  bytes = 42 * gib;
  await until(() => jobById(db, registered.jobId).result.stage === 'waiting_for_existing_job');
  assert.equal(launched, false);
  assert.equal(jobById(db, active.id).status, 'running');
  updateJob(db, active.id, 'complete', 100);
  await until(() => jobById(db, registered.jobId).result.completed === 120);
  assert.equal(jobById(db, registered.jobId).status, 'building');
  const finished = await build;
  assert.equal(finished.status, 'awaiting_publication');
  assert.equal(finished.progress, 97);
  assert.equal(finished.result.targetMet, false);
  assert.equal(finished.result.sessions, 1260);
  assert.ok(readFileSync(registered.log, 'utf8').includes('120/1260'));
  assert.equal(statSync(registered.log).mode & 0o777, 0o600);
  assert.equal(statSync(registered.report).mode & 0o777, 0o600);
  assert.deepEqual(triggers(), ['unrelated_feature']);
  assert.equal(db.prepare("UPDATE jobs SET status='running' WHERE id=? RETURNING id").get(legacy.id).id, legacy.id);
});

test('benchmark failure keeps its partial archive and log and drops only its own trigger', async (t) => {
  const { db, options, triggers } = fixture(t);
  let registered;
  const build = runFiveYearBuild({ ...options, onRegistered: (job) => { registered = job; },
    spawnProcess: (_exec, _args, childOptions) => nodeChild(`
      require('node:fs').writeFileSync(${JSON.stringify(registered.output)}, 'partial');
      console.error('Error: Insufficient pending shard space');
      process.exitCode = 8;
    `, childOptions) });
  await assert.rejects(build, /Insufficient pending shard space/);
  assert.equal(jobById(db, registered.jobId).status, 'failed');
  assert.equal(readFileSync(registered.output, 'utf8'), 'partial');
  assert.match(readFileSync(registered.log, 'utf8'), /Insufficient pending shard space/);
  assert.deepEqual(triggers(), ['unrelated_feature']);
});

test('interrupting a running build ends the child and releases its claim gate', async (t) => {
  const { db, options, triggers } = fixture(t);
  const controller = new AbortController();
  let registered;
  let child;
  const build = runFiveYearBuild({ ...options, signal: controller.signal, onRegistered: (job) => { registered = job; },
    spawnProcess: (_exec, _args, childOptions) => {
      child = nodeChild("console.error('Range, detail and risk source pass: 512/10007 securities, 1234 bytes'); setInterval(() => {}, 1000)", childOptions);
      return child;
    } });
  const rejection = assert.rejects(build, /interrupt build/);
  await until(() => registered && jobById(db, registered.jobId).result.completed === 512);
  controller.abort(new Error('interrupt build'));
  await rejection;
  assert.equal(child.signalCode, 'SIGTERM');
  assert.equal(jobById(db, registered.jobId).status, 'interrupted');
  assert.deepEqual(triggers(), ['unrelated_feature']);
});

test('an exit-zero result missing the boundary oracle remains failed', async (t) => {
  const { db, options, triggers } = fixture(t);
  let registered;
  const build = runFiveYearBuild({ ...options, onRegistered: (job) => { registered = job; },
    spawnProcess: (_exec, _args, childOptions) => nodeChild(`
      require('node:fs').writeFileSync(${JSON.stringify(registered.output)}, ${JSON.stringify(sampleBytes)});
      console.log(${JSON.stringify(JSON.stringify(result(registered.output, { boundaryOracle: null })))});
    `, childOptions) });
  await assert.rejects(build, /did not verify the complete five-year archive/);
  assert.equal(jobById(db, registered.jobId).status, 'failed');
  assert.deepEqual(triggers(), ['unrelated_feature']);
});

for (const [label, overrides] of [
  ['an earlier anchor', (output) => result(output, { stages: [{ ...result(output).stages[0], to: '2026-11-20' }] })],
  ['another revision', (output) => result(output, { sourceVersionBefore: 18914, sourceVersionAfter: 18914,
    stages: [{ ...result(output).stages[0], dataVersion: 18914, sourcePin: { ...result(output).stages[0].sourcePin, dataVersion: 18914 } }] })],
]) {
  test(`an exit-zero result built for ${label} than the resolved target remains failed`, async (t) => {
    const { db, options } = fixture(t);
    let registered;
    let args;
    const build = runFiveYearBuild({ ...options, onRegistered: (job) => { registered = job; },
      spawnProcess: (_exec, childArgs, childOptions) => {
        args = childArgs;
        return nodeChild(`
          require('node:fs').writeFileSync(${JSON.stringify(registered.output)}, ${JSON.stringify(sampleBytes)});
          console.log(${JSON.stringify(JSON.stringify(overrides(registered.output)))});
        `, childOptions);
      } });
    await assert.rejects(build, /did not verify the complete five-year archive/);
    assert.deepEqual(args.slice(5, 9), ['--version', String(testSource), '--to', testAnchor]);
    assert.equal(jobById(db, registered.jobId).status, 'failed');
  });
}
