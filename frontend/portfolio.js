import { action, count, dateLabel, direction, empty, field, heading, money, notice, panelHead, rate, safe, summary } from './ui.js';
import { bindAllocationScenario, renderAllocationScenario } from './portfolio-allocation.js';

function weights({ cash, positions, summary: { equity } }) {
  if (equity == null) return empty('Allocation unavailable', 'Enter a manual mark for every position to calculate allocation.');
  if (!(equity > 0)) return empty('No allocation to chart', 'Enter cash or add a position with a mark.');
  const assets = [
    ...positions.map(({ symbol, shares, mark }) => ({ label: symbol, value: shares * mark })),
    { label: 'Cash', value: cash, cash: true },
  ].filter(({ value }) => value > 0).sort((a, b) => b.value - a.value);
  return `<ol class="terminal-weights">${assets.map(({ label, value, cash: isCash }) => `<li>
    <span>${safe(label)}</span><div class="terminal-weight-track" aria-hidden="true">
    <div class="${isCash ? 'terminal-cash' : ''}" style="width:${100 * value / equity}%"></div></div>
    <strong>${rate(value / equity, 1, false)}</strong></li>`).join('')}</ol>`;
}

function holdingInput(position, key, label, options = '') {
  return `<input name="${key}" aria-label="${label}" value="${safe(position[key])}" ${options}>`;
}

function holding(position = {}) {
  const openPnl = position.mark == null || position.costBasis == null ? null : (position.mark - position.costBasis) * position.shares;
  const amount = (key, label, required = true) => holdingInput(position, key, label,
    `type="number" min="${key === 'stop' ? '0.00000001' : '0'}" step="any" ${required ? 'required' : ''}`);
  return `<tr data-holding>
    <td>${holdingInput(position, 'symbol', 'Symbol', 'required maxlength="24" autocomplete="off" spellcheck="false"')}</td>
    <td>${amount('shares', 'Shares')}</td>
    <td>${amount('costBasis', 'Cost basis per share', false)}</td>
    <td>${amount('mark', 'Manual mark per share', false)}</td>
    <td>${holdingInput(position, 'markDate', 'Manual mark date', 'type="date"')}</td>
    <td>${amount('stop', 'Stop per share', false)}</td>
    <td class="numeric ${direction(openPnl)}">${money(openPnl)}</td>
    <td>${action('Remove', 'portfolio-remove', 'trash')}</td>
  </tr>`;
}

function form(account) {
  return `<section class="panel terminal-positions section-space">
    ${panelHead('Positions and cash', 'Long-only positions. Price inputs are in USD per share.')}
    <form id="portfolio-form">
      <div class="terminal-form-bar">
        ${field('Cash (USD)', `<input type="number" min="0" step="any" required name="cash" value="${safe(account.cash)}">`)}
        ${action('Add position', 'portfolio-add', 'plus')}
      </div>
      <div class="table-scroll" role="region" aria-label="Edit positions" tabindex="0">
        <table><thead><tr>${['Symbol', 'Shares', 'Cost basis', 'Manual mark', 'Mark date', 'Stop', 'Unrealized P&L', 'Actions'].map((label) =>
          `<th scope="col">${label}</th>`).join('')}</tr></thead><tbody>${account.positions.map(holding).join('')}</tbody></table>
      </div>
      <div class="terminal-form-bar"><button class="button primary" type="submit">Save portfolio</button>
        <span class="muted">Allocation and risk reflect the last saved values.</span></div>
      <div class="terminal-form-bar" id="portfolio-message" aria-live="polite" hidden></div>
    </form>
  </section>`;
}

function calculator(params, existing) {
  const entry = Number(params.entry);
  const symbol = params.plan;
  return `<form class="terminal-calculator">
    ${symbol && Number.isFinite(entry) && entry > 0 ? `<p class="terminal-plan">Planning ${safe(symbol)} using the ${params.planDate ? `${safe(dateLabel(params.planDate))} ` : ''}close as entry.${existing ? ` Existing marked position ${money(existing.mark == null ? null : existing.shares * existing.mark)}.` : ''}</p>` : ''}
    ${field('Equity at risk (%)', '<input name="risk" type="number" min="0" max="100" step="any" value="0.5" required>')}
    ${field('Entry price', `<input name="entry" type="number" min="0.00000001" step="any" value="${Number.isFinite(entry) && entry > 0 ? entry : ''}" required>`)}
    ${field('Stop price', '<input name="stop" type="number" min="0" step="any" required>')}
    ${field('Position cap (%)', '<input name="cap" type="number" min="0" max="100" step="any" value="10" required>')}
    <button class="button" type="submit">Calculate</button>
    <output class="terminal-calculator-result muted" aria-live="polite">Size a hypothetical long position using saved equity and available cash.</output>
  </form>`;
}

export async function render(env) {
  const { main, signal } = env;
  const account = await env.api('portfolio', { plain: true, signal });
  if (!env.isActive()) return;
  const { equity, marketValue, cashWeight, openRisk } = account.summary;
  const planSymbol = env.params.plan?.trim().toUpperCase();
  const existing = planSymbol ? account.positions.find(({ symbol }) => symbol === planSymbol) : null;
  const unstopped = account.positions.filter(({ stop }) => stop == null).length;
  main.innerHTML = `${heading('Portfolio & Allocation', 'Track cash, marked positions, allocation, and planned downside.')}
    <div class="terminal-metrics">
      ${summary('Marked equity', money(equity), 'Cash and manually marked positions', { glyph: 'layers' })}
      ${summary('Invested value', money(marketValue), `${count(account.positions.length)} open positions`, { glyph: 'chart' })}
      ${summary('Cash weight', rate(cashWeight, 1, false), money(account.cash), { glyph: 'folder' })}
      ${summary('Open risk to stops', money(openRisk), unstopped ? `${count(unstopped)} positions without stops` : 'From manual marks to stops', { glyph: 'pulse' })}
    </div>
    <div class="terminal-grid section-space">
      <section class="panel terminal-panel">${panelHead('Allocation', 'Share of marked equity')}${weights(account)}</section>
      <section class="panel terminal-panel">${panelHead('Position sizing', 'Plan a long position from a risk budget')}${calculator(env.params, existing)}</section>
    </div>
    ${renderAllocationScenario(account)}
    ${form(account)}`;
  bindAllocationScenario(main, account);

  const sizing = main.querySelector('.terminal-calculator');
  if (env.params.plan) sizing.elements.stop.focus();
  sizing.addEventListener('submit', (event) => {
    event.preventDefault();
    const budget = equity * sizing.elements.risk.valueAsNumber / 100;
    const cap = equity * sizing.elements.cap.valueAsNumber / 100;
    const entry = sizing.elements.entry.valueAsNumber;
    const stop = sizing.elements.stop.valueAsNumber;
    const output = sizing.querySelector('output');
    if (equity == null) {
      output.value = 'Save a manual mark for each position to calculate sizing.';
      return;
    }
    if (!(entry > stop)) {
      output.value = 'Enter a stop below the entry price.';
      return;
    }
    const existingValue = existing ? existing.shares * existing.mark : 0;
    const existingRisk = existing ? existing.shares * Math.max(0, existing.mark - stop) : 0;
    const remainingRisk = Math.max(0, budget - existingRisk);
    const remainingCap = Math.max(0, cap - existingValue);
    const shares = Math.min(Math.floor(remainingRisk / (entry - stop)), Math.floor(account.cash / entry), Math.floor(remainingCap / entry));
    const detail = existing ? ' additional' : '';
    output.value = `${count(shares)}${detail} shares · ${money(shares * entry)}${detail} position value · ${money(shares * (entry - stop))}${detail} planned risk`;
  });

  const editor = main.querySelector('#portfolio-form');
  const rows = editor.querySelector('tbody');
  const message = editor.querySelector('#portfolio-message');
  const submit = editor.querySelector('[type="submit"]');
  const show = (html) => {
    message.hidden = !html;
    message.innerHTML = html;
  };
  editor.addEventListener('submit', async (event) => {
    event.preventDefault();
    if (submit.disabled) return;
    const positions = Array.from(rows.rows, (row) => {
      const input = (key) => row.querySelector(`[name="${key}"]`);
      const optional = (key) => input(key).value === '' ? null : input(key).valueAsNumber;
      const mark = optional('mark');
      return { symbol: input('symbol').value.trim().toUpperCase(), shares: input('shares').valueAsNumber,
        costBasis: optional('costBasis'), mark,
        markDate: mark == null ? null : input('markDate').value || null, stop: optional('stop') };
    });
    const cash = editor.elements.cash.valueAsNumber;
    if (positions.some(({ shares, symbol }) => !(shares > 0) || !symbol)) {
      show(notice('Check position inputs', 'Every position needs a symbol and a positive share count.', '', true));
      return;
    }
    const controls = Array.from(editor.elements);
    controls.forEach((control) => { control.disabled = true; });
    show('');
    try {
      await env.api('portfolio', { plain: true, method: 'PUT', body: { revision: account.revision, cash, positions }, signal });
      if (env.isActive()) {
        env.toast('Portfolio saved');
        await env.render();
      }
    } catch (error) {
      if (!env.isActive()) return;
      const reload = error.status === 409
        ? action('Discard edits and reload', 'portfolio-reload', 'refresh')
        : '';
      show(notice('Portfolio could not be saved', error.message, reload, true));
    } finally {
      controls.forEach((control) => { control.disabled = false; });
    }
  });
  env.setActions({
    'portfolio-add'() {
      rows.insertAdjacentHTML('beforeend', holding());
      rows.lastElementChild.querySelector('[name="symbol"]').focus();
    },
    'portfolio-remove'(value, button) {
      const row = button.closest('tr');
      const focus = row.nextElementSibling || row.previousElementSibling;
      row.remove();
      (focus?.querySelector('[name="symbol"]') || editor.querySelector('[data-action="portfolio-add"]')).focus();
    },
    'portfolio-reload'() { return env.render(); },
  });
}
