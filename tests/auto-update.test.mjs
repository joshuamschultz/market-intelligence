import assert from 'node:assert/strict';
import { Readable } from 'node:stream';
import test from 'node:test';
import { openDatabase } from '../backend/database.mjs';
import { autoUpdateSetting, createUpdateRunner, saveAutoUpdate } from '../backend/auto-update.mjs';
import { createDailyTick, createHandler } from '../backend/server.mjs';
import { createService } from '../backend/service.mjs';

const memory = (t) => {
  const db = openDatabase(':memory:');
  t.after(() => db.close());
  return db;
};

test('automatic update setting follows the environment until it is saved', (t) => {
  const db = memory(t);
  assert.deepEqual(autoUpdateSetting(db, {}), { enabled: false, time: '16:45' });
  assert.deepEqual(autoUpdateSetting(db, { MARKET_SYNC: '1' }), { enabled: true, time: '16:45' });
  assert.deepEqual(saveAutoUpdate(db, { enabled: false, time: '17:10' }), { enabled: false, time: '17:10' });
  assert.deepEqual(autoUpdateSetting(db, { MARKET_SYNC: '1' }), { enabled: false, time: '17:10' });
  assert.deepEqual(saveAutoUpdate(db, { enabled: true }), { enabled: true, time: '17:10' });
});

test('automatic update setting rejects bad input', (t) => {
  const db = memory(t);
  for (const body of [{ enabled: 'yes' }, { enabled: true, time: '15:59' }, { enabled: true, time: '24:00' }, { enabled: true, time: '4:45' }]) {
    assert.throws(() => saveAutoUpdate(db, body), { status: 400 });
  }
  assert.deepEqual(autoUpdateSetting(db, {}), { enabled: false, time: '16:45' });
});

test('data status reports the saved scheduler time and switch instead of stale environment settings', async (t) => {
  const db = memory(t);
  const previous = process.env.EODHD_API_KEY;
  process.env.EODHD_API_KEY = 'fixture-key';
  t.after(() => { if (previous == null) delete process.env.EODHD_API_KEY; else process.env.EODHD_API_KEY = previous; });
  const { dispatch } = createService({ db, workers: false });
  saveAutoUpdate(db, { enabled: true, time: '17:10' });
  let result = await dispatch({ url: '/api/v1/data/status' });
  assert.equal(result.body.captureSchedule.after, '17:10');
  assert.equal(result.body.captureSchedule.enabled, true);
  saveAutoUpdate(db, { enabled: false });
  result = await dispatch({ url: '/api/v1/data/status' });
  assert.equal(result.body.captureSchedule.enabled, false);
});

test('daily tick re-reads the switch and time on every run', (t) => {
  const db = memory(t);
  const jobs = [];
  const service = { journalConfiguration: () => null, enqueue: (type, payload) => jobs.push([type, payload]) };
  let setting = { enabled: false, time: '16:45' };
  let clock = new Date('2026-11-24T21:50:00Z');
  const tick = createDailyTick(service, db, { providerEnabled: () => setting.enabled, after: () => setting.time, now: () => clock, config: {} });
  tick();
  assert.equal(jobs.length, 0, 'disabled switch skips provider capture');
  setting = { enabled: true, time: '16:45' };
  clock = new Date('2026-11-24T21:40:00Z');
  tick();
  assert.equal(jobs.at(-1)[1].date, '2026-11-23', 'before the stored time the latest finished session is the prior day');
  setting = { enabled: true, time: '16:30' };
  tick();
  assert.equal(jobs.at(-1)[1].date, '2026-11-24', 'after the stored time the same day is captured');
});

test('update runner keeps one run at a time and records plain lines', async () => {
  let release;
  const runs = [];
  const runner = createUpdateRunner({ run: (print) => new Promise((done) => {
    runs.push(print);
    print('Working');
    release = () => done(0);
  }), now: () => new Date('2026-11-24T22:00:00Z') });
  assert.deepEqual(runner.state(), { running: false, startedAt: null, finishedAt: null, exitCode: null, lines: [] });
  const first = runner.start();
  assert.equal(first.running, true);
  assert.deepEqual(runner.start().lines, ['Working']);
  assert.equal(runs.length, 1);
  release();
  await runner.settled();
  assert.deepEqual(runner.state(), { running: false, startedAt: '2026-11-24T22:00:00.000Z', finishedAt: '2026-11-24T22:00:00.000Z',
    exitCode: 0, lines: ['Working'] });
  runner.start();
  assert.equal(runs.length, 2);
  assert.deepEqual(runner.state().lines, ['Working']);
  release();
  await runner.settled();
});

test('update runner reports a failed run as exit code 1 with the message', async () => {
  const runner = createUpdateRunner({ run: async () => { throw new Error('Workspace is not responding'); } });
  runner.start();
  await runner.settled();
  assert.equal(runner.state().exitCode, 1);
  assert.deepEqual(runner.state().lines, ['Workspace is not responding']);
});

test('HTTP routes expose the setting and the update run', async (t) => {
  const db = memory(t);
  const runner = createUpdateRunner({ run: async (print) => { print('Up to date through 2026-11-24.'); return 0; } });
  const handler = createHandler({ service: { dispatch: async () => ({ status: 404, headers: {}, body: {} }) }, autoUpdate: db, updateRunner: runner });
  async function request(url, { method = 'GET', body } = {}) {
    const req = Readable.from(body ? [Buffer.from(JSON.stringify(body))] : []);
    Object.assign(req, { url, method, headers: { host: '127.0.0.1:4173' } });
    let output;
    await handler(req, { writeHead(status) { output = { status }; }, end(data) { output.body = JSON.parse(data.toString()); } });
    return output;
  }
  assert.equal((await request('/api/v1/settings/auto-update')).body.enabled, false);
  const saved = await request('/api/v1/settings/auto-update', { method: 'PUT', body: { enabled: true, time: '16:45' } });
  assert.deepEqual(saved.body, { enabled: true, time: '16:45' });
  assert.equal((await request('/api/v1/settings/auto-update', { method: 'PUT', body: { enabled: true, time: '09:00' } })).status, 400);
  assert.equal((await request('/api/v1/data/update-latest')).body.running, false);
  const started = await request('/api/v1/data/update-latest', { method: 'POST' });
  assert.equal(started.status, 202);
  await runner.settled();
  const done = (await request('/api/v1/data/update-latest')).body;
  assert.equal(done.exitCode, 0);
  assert.deepEqual(done.lines, ['Up to date through 2026-11-24.']);
});
