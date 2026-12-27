import { action, count, dateLabel, direction, empty, heading, money, notice, number, panelHead, percent, pending, rate, safe, segment, signed } from './ui.js';
import { setTickerPreviewContext } from './ticker-preview.js';

const pageSize = 40;
const statuses = { candidate: 'Candidate', review: 'Review', incomplete: 'Incomplete', excluded: 'Excluded' };

function filingFact(fact, metric) {
  if (!fact) return '—';
  const value = money(fact.value);
  const details = [
    fact.start && fact.end ? `${dateLabel(fact.start)} to ${dateLabel(fact.end)}` : '',
    fact.filed ? `Filed ${dateLabel(fact.filed)}` : '',
  ].filter(Boolean).join(' · ');
  const label = `<strong>${value}</strong>${metric === 'dilutedEps' ? ' per share' : ''}`;
  const archive = /^https:\/\/(?:www\.)?sec\.gov\/Archives\//i.test(fact.filingUrl);
  return `${archive ? `<a class="text-link" href="${safe(fact.filingUrl)}" target="_blank" rel="noopener">${label}</a>` : label}
    ${details ? `<small>${safe(details)}</small>` : ''}`;
}

function filingEvidence({ data = {} }) {
  if (!data.revenue && !data.dilutedEps) {
    return notice('Filing evidence unavailable', data.reason || 'The response did not contain comparable filed figures.');
  }
  const provenance = [data.localArchive ? 'Local SEC archive' : 'SEC Company Facts',
    data.liveUnavailable ? 'Live SEC access unavailable' : '',
    data.capturedAt ? `Captured ${dateLabel(data.capturedAt)}` : data.localArchive ? 'Archive capture date unknown' : ''].filter(Boolean).join(' · ');
  const issuerMatch = data.issuer?.match === 'user-supplied' ? ' · User-supplied CIK' : '';
  return `${data.issuer?.name ? `<p class="muted">${safe(data.issuer.name)} · CIK ${safe(data.issuer.cik)}${issuerMatch}</p>` : ''}
    <p class="muted">${safe(provenance)}</p>
    <div class="table-scroll terminal-filings" role="region" aria-label="Reported filing figures" tabindex="0">
      <table><thead><tr><th scope="col">Metric</th><th scope="col">Current</th><th scope="col">Prior year</th><th scope="col">YoY</th></tr></thead>
      <tbody>${[['revenue', 'Revenue'], ['dilutedEps', 'Diluted EPS']].map(([key, label]) => {
        const metric = data[key] || {};
        const absoluteChange = metric.yearOverYear == null && Number.isFinite(metric.change) ? money(metric.change) : '';
        return `<tr><th scope="row">${label}</th><td>${filingFact(metric.current, key)}</td>
          <td>${filingFact(metric.prior, key)}</td><td class="numeric">${rate(metric.yearOverYear, 1)}
            ${absoluteChange ? `<small>${absoluteChange} change</small>` : ''}</td></tr>
          ${metric.reason ? `<tr><td colspan="4" class="terminal-filing-note">${safe(metric.reason)}</td></tr>` : ''}`;
      }).join('')}</tbody></table>
    </div>${data.reason ? `<p class="muted">${safe(data.reason)}</p>` : ''}`;
}


function distribution(screen) {
  const counts = screen.counts || screen;
  const total = Object.keys(statuses).reduce((sum, key) => sum + (Number(counts[key]) || 0), 0);
  if (!total) return '';
  return `<section class="panel terminal-panel">
    ${panelHead('Technical screen results', `${count(total)} securities assessed`)}
    <div class="terminal-distribution" aria-hidden="true">${Object.keys(statuses).map((key) =>
      `<span class="terminal-${key}" style="flex-grow:${Number(counts[key]) || 0}"></span>`).join('')}</div>
    <dl class="terminal-legend">${Object.entries(statuses).map(([key, label]) =>
      `<div><dt><i class="terminal-${key}"></i>${label}</dt><dd>${count(counts[key] ?? 0)}</dd></div>`).join('')}</dl>
  </section>`;
}

function candidateTable(rows, { routeUrl, context }) {
  return `<div class="table-scroll terminal-results" tabindex="0" role="region" aria-label="Growth discovery results">
    <table><thead><tr>${['Security', 'Industry', 'Close', 'RS percentile', '4W RS change', '21D return', '% of high', 'Relative volume', 'Status', 'Plan'].map((label) =>
      `<th scope="col">${label}</th>`).join('')}</tr></thead>
    <tbody>${rows.map((row) => {
      const id = row.securityId || row.symbol;
      return `<tr>
        <td><a class="terminal-security text-link" href="${safe(routeUrl('stock', { ...context, symbol: id }))}" data-ticker-preview="${safe(id)}" data-growth-security="${safe(id)}">${safe(row.symbol)}</a><small>${safe(row.name)}</small></td>
        <td>${safe(row.industry || row.sector || '—')}</td>
        <td class="numeric">${money(row.close)}</td>
        <td class="numeric">${number(row.rsPercentile)}</td>
        <td class="numeric ${direction(row.velocity4w)}">${signed(row.velocity4w)}${Number.isFinite(row.velocity4w) ? ' pp' : ''}</td>
        <td class="numeric ${direction(row.return_21d)}">${rate(row.return_21d, 1)}</td>
        <td class="numeric">${percent(row.percentOfHigh)}</td>
        <td class="numeric">${Number.isFinite(row.relativeVolume) ? `${number(row.relativeVolume, 2)}×` : '—'}</td>
        <td><button type="button" class="terminal-status terminal-${safe(row.status)}" data-action="growth-checks" data-value="${safe(id)}" aria-label="Review ${safe(row.symbol)} screen checks">${safe(statuses[row.status] || row.status)}</button></td>
        <td>${Number.isFinite(row.close) && row.close > 0 ? `<a class="text-link" data-growth-plan="${safe(id)}" href="${safe(routeUrl('portfolio', {
          plan: row.symbol, entry: row.close, planDate: context.date,
        }))}" aria-label="Plan ${safe(row.symbol)} position size">Size</a>` : '—'}</td>
      </tr>`;
    }).join('')}</tbody></table></div>`;
}

function checkValue(value, unit) {
  if (unit === 'boolean') return typeof value === 'boolean' ? (value ? 'Yes' : 'No') : '—';
  if (unit === 'USD') return money(value);
  if (unit === 'fraction') return rate(value, 1);
  if (unit === 'percent') return percent(value);
  return number(value);
}

function checkDetails(checks, rules) {
  if (!checks?.length) return empty('Checks unavailable', 'The warehouse did not return checks for this security.');
  const labels = { pass: 'Pass', fail: 'Below threshold', missing: 'Unavailable' };
  return `<dl class="terminal-legend terminal-checks">${checks.map((check) => {
    const rule = rules.find(({ field }) => field === check.field);
    const threshold = rule?.operator === 'gt' ? '>' : rule?.operator === 'gte' ? '≥' : '=';
    const value = checkValue(check.value, rule?.unit);
    return `<div><dt>${safe(rule?.label || check.field)}${rule ? `<small>Rule ${threshold} ${checkValue(rule.threshold, rule.unit)}</small>` : ''}</dt>
      <dd>${safe(labels[check.state] || check.state)} <small>${value}</small></dd></div>`;
  }).join('')}</dl>`;
}

export async function render(env) {
  const { main, params, signal } = env;
  const view = ['all', 'review', 'incomplete'].includes(params.view) ? params.view : 'candidates';
  const requestedOffset = Number(params.offset);
  const offset = Number.isSafeInteger(requestedOffset) && requestedOffset >= 0 ? requestedOffset : 0;
  const result = await env.api('growth-discovery', { params: { view, limit: pageSize, offset }, signal });
  if (!env.isActive()) return;
  const { rows = [], context = {}, coverage = {}, page = {}, data = {} } = result;
  const screen = data.screen || {};
  const total = page.total ?? screen.total ?? offset + rows.length;
  const date = context?.date || context?.asOf;
  const stockContext = context ? {
    date, dataVersion: context.dataVersion, calculationVersion: context.calculationVersion,
    benchmark: context.benchmark, basis: context.basis, classification: context.classification, reference: context.reference,
    observedReferenceDate: context.observedReferenceDate, universe: context.universe?.id, universeVersion: context.universe?.version,
    model: context.model?.id, modelVersion: context.model?.version,
  } : env.snapshotContext;
  const warnings = coverage.warnings?.filter((message) => typeof message === 'string').join(' ');
  const intro = heading('Growth Discovery', 'Find technical leaders by relative strength, trend, and trading activity.');
  const emptyText = result.state === 'pending'
    ? 'Preparation is pending for the selected analysis context.'
    : 'Try all securities to inspect screen results and missing inputs.';
  main.innerHTML = `${intro}
    <div class="terminal-grid">
      <section class="panel terminal-panel">
        ${panelHead('Leadership briefing', date ? dateLabel(date) : '')}
        <p class="terminal-brief">${safe(data.briefing || 'Screen results are unavailable for the selected context.')}</p>
        <p class="muted">The screen uses prepared market data.</p>
      </section>
      ${distribution(screen)}
    </div>
    <section class="panel terminal-candidates section-space">
      ${panelHead('Technical leaders', 'Use the arrow keys from a focused ticker to move through results.',
        segment('growth-view', [['candidates', 'Candidates'], ['review', 'Review'], ['incomplete', 'Incomplete'], ['all', 'All']], view))}
      ${rows.length ? candidateTable(rows, { ...env, context: stockContext }) : empty('No results', emptyText, 'search')}
      ${offset || page.nextOffset != null || total > offset + rows.length ? `<div class="pagination">
        <span>${rows.length ? `${count(offset + 1)}–${count(offset + rows.length)}` : '0'} of ${count(total)}</span>
        <div class="actions">
          ${action('Previous', 'growth-page', 'chevron-left', { value: Math.max(0, offset - pageSize), disabled: !offset })}
          ${action('Next', 'growth-page', 'chevron-right', { value: offset + pageSize, disabled: !(page.nextOffset != null || total > offset + rows.length) })}
        </div>
      </div>` : ''}
    </section>
    ${warnings ? notice('Screen coverage', warnings) : ''}
    ${data.methodology ? `<details class="panel terminal-method section-space">
      <summary>Screen methodology</summary><p>${safe(data.methodology.eligibility)}</p>
      <p>${safe(data.methodology.ranking)}</p><p>${safe(data.methodology.fundamentals)}</p>
    </details>` : ''}`;

  env.setActions({
    'growth-view'(value) { return env.go('growth', { view: value === 'candidates' ? null : value, offset: null }); },
    'growth-page'(value) { return env.go('growth', { offset: Number(value) || null }); },
    'growth-checks'(id, control) {
      const row = rows.find((item) => (item.securityId || item.symbol) === id);
      if (!row) return;
      const body = env.showDialog(env.detail, `${row.symbol} screen checks`, checkDetails(row.checks, data.methodology?.checks || []), '', control);
      body.insertAdjacentHTML('beforeend', `<section class="terminal-filing section-space">
        <h3>SEC filing evidence</h3>
        <p class="muted">Compare reported revenue and diluted EPS with the corresponding prior-year period.</p>
        <form class="terminal-filing-form">
          <label class="field"><span>Issuer CIK (optional)</span><input name="cik" inputmode="numeric" pattern="[0-9]{1,10}" maxlength="10"></label>
          <button class="button" type="submit">Check SEC filings</button>
        </form>
        <div class="section-space" aria-live="polite"></div>
      </section>`);
      const form = body.querySelector('.terminal-filing-form');
      const button = form.querySelector('button');
      const evidence = form.nextElementSibling;
      const request = new AbortController();
      const cancel = () => {
        request.abort();
        env.detail.removeEventListener('close', cancel);
        env.detail.removeEventListener('workspace:dialog-change', cancel);
      };
      env.detail.addEventListener('close', cancel);
      env.detail.addEventListener('workspace:dialog-change', cancel);
      form.addEventListener('submit', async (event) => {
        event.preventDefault();
        const cik = form.elements.cik.value.trim();
        button.disabled = true;
        evidence.innerHTML = pending('Checking SEC filings…');
        try {
          const filings = await env.api('growth-discovery/filings', { params: {
            date: stockContext.date, dataVersion: stockContext.dataVersion,
          }, body: { security: id, ...(cik ? { cik } : {}) }, signal: request.signal });
          if (!request.signal.aborted) evidence.innerHTML = filingEvidence(filings);
        } catch (error) {
          if (!request.signal.aborted) evidence.innerHTML = notice('Filing check unavailable', error.message, '', true);
        } finally {
          button.disabled = false;
        }
      });
    },
  });
  const table = main.querySelector('.terminal-results');
  if (!table) return;
  setTickerPreviewContext(table, stockContext);
  const links = Array.from(table.querySelectorAll('[data-growth-security]'));
  table.addEventListener('keydown', (event) => {
    if (event.altKey || event.metaKey || event.ctrlKey || event.shiftKey || event.isComposing) return;
    const index = links.indexOf(event.target);
    if (index < 0) return;
    const positions = { ArrowUp: index - 1, ArrowDown: index + 1, Home: 0, End: links.length - 1 };
    if (!Object.hasOwn(positions, event.key)) return;
    event.preventDefault();
    links[Math.min(links.length - 1, Math.max(0, positions[event.key]))].focus();
  });
  table.addEventListener('click', (event) => {
    const link = event.target.closest('[data-growth-security]');
    const sizingLink = event.target.closest('[data-growth-plan]');
    if (sizingLink && !event.altKey && !event.metaKey && !event.ctrlKey && !event.shiftKey) {
      env.state.activeSecurity = sizingLink.dataset.growthPlan;
    }
    if (!link || event.altKey || event.metaKey || event.ctrlKey || event.shiftKey) return;
    event.preventDefault();
    env.state.activeSecurity = link.dataset.growthSecurity;
    env.openStock(link.dataset.growthSecurity, stockContext);
  });
  if (env.state.activeSecurity) {
    const active = links.find((link) => link.dataset.growthSecurity === env.state.activeSecurity);
    env.state.activeSecurity = null;
    active?.focus();
  }
}
