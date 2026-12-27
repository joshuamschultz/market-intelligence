import { empty, field, money, panelHead, rate } from './ui.js';

export function renderAllocationScenario({ cash, summary: { equity, marketValue, cashWeight } }) {
  const header = panelHead('Target exposure', 'Hypothetical allocation at saved marks, before trading costs.');
  if (equity == null) return `<section class="panel terminal-panel section-space">${header}
    ${empty('Exposure unavailable', 'Save a manual mark for every position to compare allocations.')}</section>`;
  if (!(equity > 0)) return `<section class="panel terminal-panel section-space">${header}
    ${empty('No equity to allocate', 'Save cash or a marked position to compare allocations.')}</section>`;
  const comparison = (label, before, key) => `<tr><th scope="row">${label}</th><td class="numeric">${before}</td>
    <td class="numeric" data-scenario-value="${key}">—</td></tr>`;
  return `<section class="panel terminal-panel section-space" data-allocation-scenario>${header}
    <div class="terminal-scenario-controls">
      ${field('Target invested weight (%)', '<input type="number" min="0" max="100" step="any" data-exposure-target>')}
      <output class="muted" aria-live="polite">Enter an invested weight from 0% to 100%.</output>
    </div>
    <div class="table-scroll">
      <table aria-label="Allocation comparison">
        <thead><tr><th scope="col">Allocation</th><th scope="col" class="numeric">Current</th>
          <th scope="col" class="numeric">Hypothetical</th></tr></thead>
        <tbody>
          ${comparison('Invested value', money(marketValue), 'invested')}
          ${comparison('Invested weight', rate(marketValue / equity, 2, false), 'investedWeight')}
          ${comparison('Cash', money(cash), 'cash')}
          ${comparison('Cash weight', rate(cashWeight, 2, false), 'cashWeight')}
        </tbody>
      </table>
    </div>
  </section>`;
}

export function bindAllocationScenario(root, { cash, summary: { equity, marketValue } }) {
  const panel = root.querySelector('[data-allocation-scenario]');
  if (!panel) return;
  const input = panel.querySelector('[data-exposure-target]');
  const output = panel.querySelector('output');
  const values = [...panel.querySelectorAll('[data-scenario-value]')];
  input.addEventListener('input', () => {
    const target = input.valueAsNumber;
    if (!input.validity.valid || !Number.isFinite(target)) {
      output.value = 'Enter an invested weight from 0% to 100%.';
      values.forEach((cell) => { cell.textContent = '—'; });
      return;
    }
    const gap = equity * (target / 100) - marketValue;
    const change = Math.min(cash, Math.max(-marketValue, gap));
    const afterCash = cash - change;
    const invested = marketValue + change;
    const projected = {
      invested: money(invested), investedWeight: rate(invested / equity, 2, false),
      cash: money(afterCash), cashWeight: rate(afterCash / equity, 2, false),
    };
    values.forEach((cell) => { cell.textContent = projected[cell.dataset.scenarioValue]; });
    output.value = change > 0 ? `Invest ${money(change)} from available cash.`
      : change < 0 ? `Trim ${money(-change)} from invested positions.`
        : 'Current exposure matches the target.';
  });
}
