import assert from 'node:assert/strict';
import test from 'node:test';
import { JSDOM } from 'jsdom';
import { bindAllocationScenario, renderAllocationScenario } from '../frontend/portfolio-allocation.js';

const account = { cash: 350, summary: { equity: 1000, marketValue: 650, cashWeight: 0.35 } };

test('target exposure compares the saved portfolio to cash-constrained hypothetical allocations', (t) => {
  const { window } = new JSDOM(renderAllocationScenario(account));
  t.after(() => window.close());
  const { document } = window;
  bindAllocationScenario(document, account);
  const input = document.querySelector('[data-exposure-target]');
  const values = () => [...document.querySelectorAll('[data-scenario-value]')].map((cell) => cell.textContent);
  const output = document.querySelector('output');
  const enter = (value) => {
    input.value = value;
    input.dispatchEvent(new window.Event('input'));
  };
  assert.deepEqual(values(), ['—', '—', '—', '—']);

  enter('80');
  assert.equal(output.value, 'Invest $150.00 from available cash.');
  assert.deepEqual(values(), ['$800.00', '80.00%', '$200.00', '20.00%']);

  enter('100');
  assert.equal(output.value, 'Invest $350.00 from available cash.');
  assert.deepEqual(values(), ['$1,000.00', '100.00%', '$0.00', '0.00%']);

  enter('25');
  assert.equal(output.value, 'Trim $400.00 from invested positions.');
  assert.deepEqual(values(), ['$250.00', '25.00%', '$750.00', '75.00%']);

  enter('0');
  assert.equal(output.value, 'Trim $650.00 from invested positions.');
  assert.deepEqual(values(), ['$0.00', '0.00%', '$1,000.00', '100.00%']);

  enter('65');
  assert.equal(output.value, 'Current exposure matches the target.');
  enter('120');
  assert.deepEqual(values(), ['—', '—', '—', '—']);
  assert.match(output.value, /0% to 100%/);
  assert.equal(account.cash, 350);
  assert.equal(account.summary.marketValue, 650);
});

test('target exposure requires complete marks and positive equity', () => {
  assert.match(renderAllocationScenario({ cash: 0, summary: { equity: null } }), /Save a manual mark/);
  assert.match(renderAllocationScenario({ cash: 0, summary: { equity: 0 } }), /No equity to allocate/);
});
