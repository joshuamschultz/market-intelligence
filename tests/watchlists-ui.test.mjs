import assert from 'node:assert/strict';
import test from 'node:test';
import { JSDOM } from 'jsdom';

test('manual watchlists show entry data and keep paging and member actions', async (t) => {
  const dom = new JSDOM('<main></main>');
  const previousDocument = globalThis.document;
  globalThis.document = dom.window.document;
  t.after(() => {
    if (previousDocument) globalThis.document = previousDocument;
    else delete globalThis.document;
    dom.window.close();
  });
  const { render } = await import('../frontend/library.js');
  const main = dom.window.document.querySelector('main');
  const rows = [
    { symbol: 'AAA', securityId: 'aaa', close: 45, addedDate: '2026-12-16', addedPrice: 40, return_since_added: 0.125 },
    { symbol: 'BBB', securityId: 'bbb', close: 15, addedDate: null, addedPrice: null, return_since_added: null },
  ];
  const lists = [
    { id: 'manual', name: 'Manual list', definition: { members: ['aaa', 'bbb'] } },
    { id: 'dynamic', name: 'Dynamic list', definition: { screenId: 'screen' } },
  ];
  const requests = [];
  let actions;
  const env = {
    page: 'watchlists',
    main,
    params: { list: 'manual' },
    config: { screens: [{ id: 'screen', name: 'Screen', definition: {} }] },
    state: {},
    context: {},
    snapshotContext: {},
    routeUrl: (page) => `#${page}`,
    isActive: () => true,
    setActions: (value) => { actions = value; },
    api: async () => lists,
    publishedSeries: async (path, { params: { page, perPage } }) => {
      requests.push({ path, page, perPage });
      return { rows: [rows[page - 1]], date: '2026-12-17', page, perPage: 1, total: rows.length };
    },
  };
  const headings = () => [...main.querySelectorAll('#members thead th')].map((cell) => cell.textContent);
  const entryValues = () => [...main.querySelectorAll('#members tbody td')].slice(2, 5).map((cell) => cell.textContent);

  await render(env);
  assert.deepEqual(headings().slice(2, 5), ['Date added', 'Price when added', 'Change since added']);
  assert.deepEqual(entryValues(), ['Dec 16, 2026', '$40.00', '+12.50%']);
  assert.equal(main.querySelector('[data-action="remove-member"]').dataset.value, 'aaa');

  const next = main.querySelector('[data-action="members-page"][data-value="2"]');
  assert.equal(next.disabled, false);
  await actions['members-page'](next.dataset.value);
  assert.deepEqual(requests.at(-1), { path: 'watchlists/manual/members', page: 2, perPage: 50 });
  assert.deepEqual(entryValues(), ['—', '—', '—']);

  env.params.list = 'dynamic';
  await render(env);
  assert.deepEqual(requests.at(-1), { path: 'watchlists/dynamic/members', page: 1, perPage: 50 });
  assert.ok(!headings().includes('Date added'));
  assert.equal(main.querySelector('[data-action="remove-member"]'), null);
});
