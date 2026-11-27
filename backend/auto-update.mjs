const key = 'auto_update';
const defaultTime = '16:45';
const fail = (message) => Object.assign(new Error(message), { status: 400 });

export function autoUpdateSetting(db, config = process.env) {
  const stored = db.prepare('SELECT value FROM meta WHERE key=?').get(key)?.value;
  const { enabled = config.MARKET_SYNC === '1', time = defaultTime } = stored ? JSON.parse(stored) : {};
  return { enabled, time };
}

export function saveAutoUpdate(db, body = {}, config = process.env) {
  const current = autoUpdateSetting(db, config);
  const { enabled = current.enabled, time = current.time } = body;
  if (typeof enabled !== 'boolean') throw fail('enabled must be true or false');
  if (!/^(?:1[6-9]|2[0-3]):[0-5]\d$/.test(time)) throw fail('time must be HH:MM Eastern, from 16:00 to 23:59');
  const next = { enabled, time };
  db.prepare('INSERT INTO meta(key,value) VALUES (?,?) ON CONFLICT(key) DO UPDATE SET value=excluded.value').run(key, JSON.stringify(next));
  return next;
}

export function createUpdateRunner({ run, now = () => new Date() }) {
  let current = { running: false, startedAt: null, finishedAt: null, exitCode: null, lines: [] };
  let pending = Promise.resolve();
  const state = () => ({ ...current, lines: [...current.lines] });
  function start() {
    if (current.running) return state();
    const lines = [];
    current = { running: true, startedAt: now().toISOString(), finishedAt: null, exitCode: null, lines };
    const finish = (exitCode) => { current = { ...current, running: false, finishedAt: now().toISOString(), exitCode }; };
    pending = new Promise((resolve) => resolve(run((line) => lines.push(String(line))))).then(finish, (error) => {
      lines.push(error.message);
      finish(1);
    });
    return state();
  }
  return { start, state, settled: () => pending };
}
