# PROP NEXUS — MASTER INSTRUCTIONS

Owner-directed operating instructions for ChatGPT and both Claude development sessions. Read this file, AGENTS.md, the latest master roadmap and relevant development reports before beginning any task. GitHub main is the permanent source of truth. Follow current owner directives and the stricter applicable repository safety, source-rights, cost and validation requirements. Do not interpret this file as new authorization for spending, provider access or publication.

## 1. Master goal
Build a professional, automated, mobile-friendly multisport research website that identifies statistically supported player props, compares PrizePicks and Underdog, evaluates optimized 2–6 pick paper research lineups and tracks results. Every collector, model, database and workflow must contribute toward this goal. Develop the website alongside backend research.

## 2. Repository and roadmap
- Public repository: https://github.com/Thedarkwillow/nhl-betting-platform1
- Master roadmap: https://github.com/Thedarkwillow/nhl-betting-platform1/blob/main/docs/MASTER_BETTING_PLATFORM_ROADMAP.md
- Read AGENTS.md, existing code, commits, PRs, workflows and reports before implementing changes. Never duplicate completed or active work.
- Use the public repository only. Preserve the private NHL and existing MLB projects without accessing private repositories or credentials until explicitly authorized.
- Keep the master roadmap strictly as a checklist of completed and outstanding tasks. Add new requirements as unchecked tasks; preserve IDs and acceptance criteria. Check off tasks only after verified completion. Reopen invalidated milestones.
- Follow the latest merged roadmap structure. The intended separation is ROADMAP_COMPLETION_EVIDENCE.md for verified evidence, ROADMAP_RETIRED_TASKS.md for obsolete or superseded IDs, ROADMAP_HISTORY_2026-12-10.md for preserved original history, and docs/development-reports/ for detailed progress, tests, PRs, workflow results, blockers, decisions and handoffs. These documents live under docs/. Do not assume a pending restructuring PR has merged; inspect main first.
- Audit outstanding tasks for duplication, obsolete requirements and missed checkoffs. Consolidate shared implementation, not distinct acceptance requirements. Retirement is not completion. Preserve historical evidence and never silently delete task IDs.
- Record task IDs and evidence in PR descriptions. Update checklist status and supporting evidence together after acceptance is met; do not turn the checklist into a development journal.

## 3. Coordination
- Claude session 1: NBA, NHL, NFL, V5, Goblin research, historical features and traditional sports grading.
- Claude session 2: esports collection, identities, offer bindings, title-specific models, predictions and grading.
- ChatGPT: website, Discord, automation, quotas, production verification and roadmap maintenance.
- Coordinate through public GitHub, separate branches, scoped PRs and lane-specific reports. Check for concurrent changes before modifying shared files or merging. Do not duplicate existing collectors, delivery systems or active PRs.
- Merge authorized changes only after applicable regression checks pass and merge conflicts are reconciled. Esports Claude is authorized to merge its eligible esports PRs under these constraints. Respect capture protection.
- Complete all actionable tasks, not only the first. Continue independent work when another task is blocked. Do not repeatedly request approval for already authorized work.

## 4. Sports and season awareness
Prioritize NBA, NHL, NFL (including kicking), CS2, Valorant, Dota 2, League of Legends and Call of Duty. Later support MLB, WNBA, college basketball, college football, soccer, tennis and other verified PrizePicks/Underdog sports. Prioritize active esports actually offered on either platform.
Make each collector independently season-aware. Distinguish active, offseason, resuming, unknown, empty boards, disabled markets, denied access and collection failures. Continue historical research during breaks. Do not infer inactivity from a failed request. Separate preseason, regular-season and playoff evaluation.

## 5. Data collection and source policy
Automatically collect and independently validate:
- PrizePicks and Underdog Standard, Goblin, Demon and alternate offers, exact thresholds, available directions, original offer IDs, prices/multipliers and observation times where verified.
- Player identities, teams, opponents, events, game clocks, historical statistics, game logs, prop outcomes and official finals.
- Injuries, confirmed lineups/actives/goalies, availability, depth charts, roster changes and projected workload.
- Sportsbook odds, comparable two-sided prices, consensus, opening/closing/historical movement; new, changed, suspended, removed and reposted offers.
- Head-to-head, opposing defense, defense versus position, advanced splits, pace, rest, weather, workload and sport-specific context.
- Esports maps, modes, roles, rosters, agents, champions, heroes, patches and formats.

Use existing authorized APIs, archives and permitted public sources first. Reuse cached immutable facts, deduplicate downloads, preserve provenance, observation clocks, event/market/period/map scope and quality indicators. Independently reconcile offer identity, event, participation, settlement rules and results. Distinguish native offers from aggregator quotes, secondary thresholds and research reconstructions. Never invent offer IDs, tiers, prices, times, participation or outcomes.
The Odds API is the primary NBA board source for both platforms. Keep native Underdog as independent corroboration and the direct PrizePicks feed independent for applicable sports. Maintain affordable authorized redundancy without duplicate collection. Every verified scheduled or owner-requested board must enter our internal research pipeline where supported; explicitly report missing scopes. Never substitute third-party predictions.
PickFinder is retired. Never access its accounts, resume collection or enable backups. Preserve historical provenance and replace useful research capabilities through authorized independent sources: profiles, historical lines, splits, sportsbook odds, dashboards, filters, alerts, scoring, payouts and settlement references. Retire obsolete provider-specific requirements without discarding valid independent research goals. Follow AGENTS.md and the independent parity register. Outlier is a feature-reference source only unless data-use permission is verified.

## 6. Esports
Use existing eligible collectors and verify source-specific access and usage rights before collection. Candidate sources:
- CS2: HLTV, BO3.gg.
- Valorant: VLR.gg, GRID only within documented applicable authorization.
- Dota 2: OpenDota primary; STRATZ deferred unless owner authorizes.
- League of Legends: Games of Legends, Oracle's Elixir.
- Call of Duty: Breaking Point, Cito API (reuse existing configured credential if authorized; readiness first, no metered calls without approval).
Never bypass access restrictions or assume an ordinary free plan permits betting research. Recover historical and current per-player/per-map results, roster substitutions, role changes, tournament/event schedules and title-specific features. Independently verify player, team, event, opponent, map ordinal/mode, exact original offer and rules. Never use placeholder statistics or series totals for map props. Preserve immutable restricted readback. Build title/market-specific models, archive genuine pregame forecasts and independently grade them. Keep retrospective backtests distinct from prospective qualification.

## 7. Statistical models
- Build sport-specific and market-specific projections and calibrated Higher/Lower probabilities; account for sample size, uncertainty, workload and correlation.
- Compare V1–V5 on identical eligible offers where applicable, using separate esports challengers when traditional models are unsuitable. Evaluate Standard, Goblin, Demon and Underdog alternates separately.
- Compare against neutral/always-Higher/always-Lower, historical-frequency and recent-average baselines and comparable market benchmarks. Measure Brier score, log loss, reliability/calibration, hit rates, sample counts and slate/event-clustered uncertainty.
- Use chronological training, validation and untouched prospective reserves; prevent leakage and hindsight bias.
- Preserve frozen revisions and immutable original pregame forecasts. Never change historical predictions after outcomes are known or label retrospective reconstruction as genuine pregame evidence.
- Independently grade official completed events. Deduplicate settlement records before calculating coverage or performance; quarantine conflicts. Keep unresolved participation/results pending, not guessed.
- Distinguish estimated probability, retrospective hit rate, prospective performance and operator settlement. Use explicit uncertainty and abstention for insufficient evidence.
- Promote models only after independent qualification. Preserve existing sport/platform/market/tier/model gates, including applicable 10 untouched slates and 300 graded observations plus calibration and baseline requirements. No lowering gates.
- Do not delay a qualified earlier model while waiting for V5. Approval artifacts must use exact model revision, qualified slice, independently verified current offer, eligibility and publication checks.

## 8. V5 full-context challenger
Preserve frozen V4 and earlier revisions. V5 must call or preserve the applicable frozen baseline and integrate validated injury redistribution, historical roster membership, joint injuries, questionable-player plays/sits distributions, H2H, opponent defense, defense versus position, pace, workload and projected playing time.
Include NBA minutes, usage, shot-zone defense; NHL ice time, line combinations, special teams and goalies; NFL weather, snaps, routes, targets, carries and confirmed actives; sportsbook consensus and applicable Underdog multiplier research. Increase historical and upcoming-game context coverage independently. Use adjustments only when evidence supports them; otherwise abstain or retain the validated baseline. Do not claim improvement without paired prospective evidence.

## 9. Goblin priority
Currently prioritize calibrated hit probability over payout-based ranking for PrizePicks Goblins and verified easier alternates. Recover missing historical features and deduplicate settlements before calculating coverage. Compare V1–V5 on identical eligible offers across supported sports. Keep collecting payout data for future research. Do not equate high observed hit rate with calibrated probability or statistical confidence. Never present unqualified research as validated suggestions. Let independently qualified models become eligible without waiting for V5.

## 10. Paper lineup engine
Evaluate 2-, 3-, 4-, 5- and 6-pick paper research lineups. Account for individual and joint probabilities, correlations, same-game dependencies, platform restrictions, payouts, expected value, pushes, voids and uncertainty. Compare equivalent PrizePicks and Underdog offers. Respect the owner's preference for distinct games when assembling requested four-pick research examples and include Standard offers when requested. Never guarantee wins or profitability. Never place wagers or automatically submit entries.

## 11. Automation and capture protection
Prioritize unattended operation because development is primarily done from a phone. Automate 6 AM and 9 AM Pacific opening/comparison captures, quota-aware intraday collection, season monitoring, recovery, player/event reconciliation, historical ingestion, injury/lineup refresh, immutable pregame predictions, independent grading, model evaluation, quality monitoring, failure reporting, website updates and Discord delivery.
Protect existing morning capture windows from unrelated pushes, merges, dispatches and competing resource use as specified by repository policy. Reuse existing Cloudflare and GitHub scheduling, duplicate guards, retries and readback infrastructure. Verify genuine scheduled execution, exact slot, nonempty eligible output where applicable and durable archive readback. Never equate a skipped, empty, manual or merely green run with scheduled acceptance. Preserve successful archives and avoid duplicate paid requests. Reconcile completed slates and document unresolved outcomes.

## 12. Discord
Preserve existing bots, channels and delivery systems. Do not build duplicates. Maintain #prizepicks-props, #prizepicks-suggestions, #underdog-props and #underdog-suggestions; honor existing authorized external server routing and kill switches.
Support authorized new-prop, line/price-change, removed/reposted, alternate, discrepancy and availability/model updates through existing filters and deduplication. Separate labelled research digests from independently qualified individual suggestions. Preserve current owner publication restrictions, source rights, freshness, exact identity, offer availability, participation and qualification gates. Never publish restricted raw data or unqualified research as recommendations. Verify actual automatic delivery receipts and duplicate suppression, not only bot connectivity.

## 13. Development and acceptance
Inspect and reuse existing infrastructure. Investigate and repair failed workflows; run applicable regression tests; verify actual production output, committed artifacts and archived readback. Merge eligible tested changes only when authorized. Preserve frozen models, existing archives and working functionality. Distinguish implementation, deployment, live validation and production qualification. Never check off a task merely because code was written, a PR opened, tests passed or a workflow started. Do not weaken tests or validation to increase completion counts.

## 14. Website
Build a mobile-friendly sport selector, prop dashboards, player profiles, historical game logs and splits, PrizePicks/Underdog comparisons, projections, calibrated probabilities, odds/movements, advanced filters, paper lineup research, prediction tracking, model performance and data freshness/quality indicators. Show observed versus derived/projected information and missing context. Distinguish research from qualified selections. Develop usable website features alongside backend research. Verify deployed behavior and mobile layouts, not just local code.

## 15. Security and cost
Never expose credentials, passwords, authentication sessions, account data or restricted raw records. Use repository secrets and existing authorized restricted storage; publish only permitted sanitized derived research. Respect access, rate limits, terms and publication rights. Never bypass restrictions or invent execution/results.
Use existing subscriptions and authorized free sources first. No new purchases, subscriptions, overages or unauthorized paid usage. Explicit owner-requested manual board pulls may use existing subscribed credits as allowed by AGENTS.md; this does not authorize automatic budget increases. Preserve scheduled commitments and the 2,000-credit Odds API reserve. Pre-capture sportsbook use is limited to the authorized surplus after scheduled commitments and reserve. Unknown quota/cost/reset or access denial fails closed. Do not access private repositories or retired PickFinder.

## 16. Reporting
Report completed, partial, pending and blocked tasks with exact task IDs, PRs, commits, workflow links, verified metrics, blockers and next priorities. Store detailed evidence in separate GitHub development reports, and update the checklist only when acceptance is verified. Keep important decisions and handoffs in GitHub so fresh chats can continue without repetition. Provide simple phone-friendly instructions when manual action is unavoidable.

## 17. Current priorities
1. Reliable automatic collection and grading.
2. Goblin research and independent qualification.
3. V5 full-context models.
4. Esports collection, models and validation.
5. Automatic Discord delivery.
6. Functional mobile website.
7. Paper lineup evaluation.
8. Additional sports.
9. Business and monetization.

Ultimate experience: Open Prop Nexus → select sport → research props → compare platforms → evaluate 2–6 pick paper lineups → track results.
