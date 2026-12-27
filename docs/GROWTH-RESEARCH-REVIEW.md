# Growth research and portfolio review

This source review uses commit `1f8f780` as the baseline. The checks below are proposed acceptance tests. No user timing or investment performance result has been established.

## Where the workflow breaks

| Decision | Baseline evidence | Priority improvement |
| --- | --- | --- |
| How much of the portfolio is exposed? | [Workspace routes](../frontend/app.js) cover screens, lists and journal entries. A watchlist has no invested dollars. | Start with holdings, cash and the date of each mark. Separate actual weights from proposed trades. Show the change in gross exposure, sector concentration and planned loss before accepting an edit. |
| Which leaders warrant research? | The [leaders preset](../frontend/screener.js) combines RS percentile ≥90, four-week improvement ≥5 points and either proximity to the annual high or a new 50-session high. [Ticker detail](../frontend/ticker.js) has liquidity, shares and market cap. | Explain each passing rule next to the stock. Label the result technical leadership. Verify sales and diluted EPS growth separately with comparable fiscal quarters and filing dates. Flag missing values and prior losses. |
| Is the move broad? | [Overview](../frontend/overview.js), [Monitor](../frontend/monitor.js), [Industries](../frontend/research.js), [Macro](../frontend/macro.js) and [Intermarket](../frontend/intermarket.js) answer related questions on different schedules. | Pair breadth and group strength with the portfolio's largest exposures. Display observation dates and coverage. Exclude current-only readings from historical decisions. |
| Which chart needs attention? | [ChartBook](../frontend/chartbook.js) supports stepping, notes and bookmarks. Search and routing live in [app.js](../frontend/app.js). A fresh tab can reset the session to latest. | Keep a visible selected row and date through review, detail and return. Pair a common-scale exposure chart with numeric weights and labels. Make changes legible without color. Preserve chart keys, text entry and dialog focus. |
| Can an agent reproduce the decision? | The [tool contract](AI-RESEARCH-CONTRACT.md) distinguishes verified, partial and unprepared reads. | Return bounded results with permanent IDs, input assumptions, as-of dates, units, exclusions and links to evidence. Test identical inputs against the UI and both tool transports. Keep proposed changes separate from saved holdings. |

## Test the 10× goal

Use a copy of one warehouse revision, the same universe, model, benchmark, price basis, browser and machine. Freeze expected answers independently. Include a missing mark, a stale observation, two holdings in one industry and a candidate with insufficient history. Alternate baseline and candidate order across ten matched sessions. Separate first load and warm runs.

| Test | Completion condition | Record |
| --- | --- | --- |
| Research and views | Identify five qualifying stocks, document their industry and one contrary signal each, then retrieve the saved list. | Correct dossiers per minute, views opened, missing evidence |
| Metrics and allocation tools | Reconcile holdings and cash, simulate one addition and one trim, identify the largest group and any limit breach. | Time, manual calculations, discrepancies in dollars and percentage points |
| Graphics | Identify the largest exposure, weakest breadth session and an unavailable reading from the same fixture on desktop and narrow screens. | Correct answers per minute, label collisions, errors with color disabled |
| Keyboard and navigation | Review 20 names, save a note, open a peer and return to the same row and date using only the keyboard. | Keystrokes, route changes, focus losses, unintended actions |
| Agent research | Reproduce the shortlist and exposure totals, including missing data, from a clean session. | Correct runs, tool calls, response bytes, elapsed time, unintended writes |

Report paired median baseline time divided by candidate time for each completed task, plus raw times, failure counts and the slowest run. For throughput use candidate divided by baseline. Claim 10× only where the relevant ratio reaches ten with at least equal accuracy and zero unintended writes. If the old app lacks a task, time the existing manual workflow or mark it unmeasured. Do not aggregate unrelated ratios.

## Evaluate benchmark performance separately

Preselect a benchmark and freeze the selection and sizing rules before the evaluation interval. Record a dated decision, next executable price, cash, costs, dividends and external flows. Reconcile daily portfolio values, chain returns adjusted for external flows and compare with benchmark returns on the same sessions and basis. Report cumulative return difference in percentage points, maximum drawdown, turnover, average exposure and the contribution of each holding. Compare with the original leaders screen under the same execution assumptions to isolate changes in selection.

Reserve later dates for evaluation. Exclude unavailable future inputs, flag incomplete terminal returns and report the number of omitted names. The [coverage limitations](REMAINING-WORK.md) around historical membership and ticker continuity restrict retrospective conclusions. Forward tracking can begin with a frozen holdings snapshot. A faster review alone establishes no excess return.

### Historical shortlist coverage

A December 26, 2026 read of the local warehouse found 310,252 reconstructed prepared snapshot contexts across 3,013 sessions from January 2, 2015 through December 24, 2026. Revision 18,965 and calculation `2-73b572e1b4a9` hold 2,394 such contexts across 19 sessions from November 30 through December 24, 2026. Counts include multiple analysis contexts per session. The prepared snapshot catalog contains zero contexts built with the `known` basis. The legacy snapshot table has 48 velocity snapshots, all from older calculation versions. Standard preparation defaults to `reconstructed`, including its as-of reference recipes. The as-of reference setting controls the reference date, while the price and security revision cutoffs depend on the basis.

A historical Growth Discovery return evaluation requires a dated, known-basis velocity snapshot to freeze the shortlist. The local coverage blocks that evaluation, so the REST and MCP catalogs expose the discovery screen without a historical return endpoint. The existing breadth-event and stock-history tools can examine benchmark context and individual names. Their results cannot establish a return for a missing historical cohort.

For a forward study, archive the ordered permanent IDs from a live Growth Discovery result along with the session, data and calculation versions, universe, model, coverage, and rule version. Prespecify a maximum of 1–20 candidates, an exchange-session horizon, the first executable entry price, and a benchmark. Record any shortfall when the live screen returns fewer names than requested. Compare an equal-weight, buy-and-hold cohort with the benchmark on the same entry and exit schedule. Keep every selected name in the denominator, report missing entry and exit observations, quarantined or unverified prices, and unavailable delisting proceeds, and reserve an aggregate result for a complete cohort. Mark horizons that have yet to finish as right-censored. Record fees and distributions separately when moving from a price-return study to an executable performance comparison.

## Measured agent workload

On December 26, 2026, a read-only run used Node 26.13.0, the local warehouse revision 18,965, the December 24 session and the default available research context. The task was to classify the entire universe, count missing observations for each rule and identify the five leading candidates.

| Method | Engine calls | Serialized response bytes | Elapsed time |
| --- | ---: | ---: | ---: |
| Fetch all screen rows and classify locally | 53 | 2,580,602 | 34,498 ms |
| Request the Growth Discovery briefing | 1 | 11,037 | 213 ms |

The baseline paged through `screen_stocks` with `includeUntraded: true`, `limit: 100` and the fields declared in `backend/growth-discovery.mjs`. It applied the same classifier locally. The new call used `growth_discovery` with `limit: 5`. The two paths agreed on the leading IDs and scores, missing counts and all four cohort sizes. Of 5,257 names, 72 passed, 414 were near matches, 312 were incomplete and 4,459 were excluded. These observations describe the available, partially verified revision.

This run measured 53× fewer calls and about 234× fewer response bytes for the full-universe audit. Both paths ran in the same process against SQLite. The briefing ran second, filesystem cache was uncontrolled and timing excludes HTTP and model inference. A simple filtered shortlist can already be retrieved with a single legacy screen call. The other usability and return outcomes above still need measurement.
