import assert from 'node:assert/strict';
import { Readable } from 'node:stream';
import test from 'node:test';
import { createHandler } from '../backend/server.mjs';

const token = 'workspace-secret-long-enough';
const service = { dispatch: async () => ({ status: 200, headers: {}, body: { ok: true } }) };

async function request(handler, { authorization, cookie, url = '/api/v1/build' } = {}) {
  const req = Readable.from([]);
  Object.assign(req, { url, method: 'GET', headers: { host: 'dev.example.ts.net:4173', authorization, cookie } });
  let output;
  await handler(req, { writeHead(status, headers) { output = { status, headers }; }, end(data) { output.body = data?.toString(); } });
  return output;
}

const basic = (secret) => `Basic ${Buffer.from(`user:${secret}`).toString('base64')}`;
const sessionCookie = (response) => /^(mi_session=[^;]+)/.exec(response.headers['Set-Cookie'] ?? '')?.[1];

test('a successful sign-in sets a long-lived, locked-down session cookie', async () => {
  const handler = createHandler({ service, token, host: '0.0.0.0' });
  const response = await request(handler, { authorization: basic(token) });
  assert.equal(response.status, 200);
  const header = response.headers['Set-Cookie'];
  assert.match(header, /^mi_session=[0-9a-f]{64};/);
  assert.doesNotMatch(header, new RegExp(token));
  for (const flag of ['HttpOnly', 'Secure', 'SameSite=Strict', 'Path=/']) assert.match(header, new RegExp(`; ${flag}(;|$)`));
  assert.ok(Number(/Max-Age=(\d+)/.exec(header)[1]) >= 365 * 24 * 60 * 60);
});

test('the session cookie alone keeps the browser signed in', async () => {
  const handler = createHandler({ service, token, host: '0.0.0.0' });
  const cookie = sessionCookie(await request(handler, { authorization: basic(token) }));
  const response = await request(handler, { cookie: `other=1; ${cookie}` });
  assert.equal(response.status, 200);
  assert.equal(response.headers['Set-Cookie'], undefined);
});

test('a wrong or stale session cookie is refused', async () => {
  const handler = createHandler({ service, token, host: '0.0.0.0' });
  assert.equal((await request(handler, { cookie: `mi_session=${'0'.repeat(64)}` })).status, 401);
  const old = sessionCookie(await request(createHandler({ service, token: `${token}-old`, host: '0.0.0.0' }), { authorization: basic(`${token}-old`) }));
  assert.equal((await request(handler, { cookie: old })).status, 401);
  assert.equal((await request(handler, { authorization: basic('wrong-secret-of-some-length') })).status, 401);
});
