# Active PrizePicks board lookup — January 1, 2027

Task: RP-CURRENT-01-BOARD-SCREEN-01 / RP-DISCORD-LINE-REMOVAL-87 / RP-ACTIVE-PARTNER-BOARD-LOOKUP-01 (new acceptance subtask; outstanding). No frozen model or scheduled source collection changed.

## Existing production evidence
- The existing early-line keeper already captures the authorized free partner NBA, NHL and NFL scopes every 15 minutes outside protected capture windows, one provider attempt per scope, no retries. It also records early-line changes/removals and separate restricted pregame board manifests. Keeper run 53164093385 was active; redundant run 53181014373 exited keeper_already_running.
- [Production Discord job 164688891457](https://github.com/Thedarkwillow/nhl-betting-platform1/actions/runs/53182395182/job/164688891457) read the restricted current board at approximately 10:54 PT on Jan 1: NBA and NHL verified (observations approximately 10:42 PT); NFL source_unavailable. Eligible downstream research counts 1430 NBA, 187 NHL, 0 NFL are not full board counts. Partner observations are not authenticated app availability.
- The latest public shortlist is not an always-current original board. A newer failed or empty scope supersedes old data, and a pregame game's start ends eligibility.

## Implemented
- Separate archive-only module and manual GitHub lookup with no new collection schedule, no new provider access, no paid requests, no archive writes, no Discord changes. Default response contains only per-sport counts (null on an unavailable scope), timestamps when available, and status. A complete exact caller-supplied player/market/threshold/tier/side/sport query returns only the observation disposition, with no raw offer rows or source identifiers. An exact match is not a probability, recommendation, or original app verification. Ambiguous names, unverified offered sides, elapsed start times, stale data and missing source fail closed; failed/absent boards never imply removal.
- Secret-free focused tests cover actual in-memory archive capture/readback, latest failure supersession, age/start boundaries, side-specific alternate tiers, invalid queries, ambiguity, no raw data disclosure and failure. Workflow is main-only for restricted reads; pull requests use fake data; protected capture windows remain unchanged.
- No automatic extra runner schedule: the existing keeper provides continuous snapshots at the authorized cadence. The lookup consumes those snapshots on demand and can be used by future internal consumers without a second feed.

## Acceptance (not yet complete)
- [ ] Hosted CI and clean merge outside protected windows.
- [ ] Normal on-main read-only run demonstrates real per-sport counts, lookup disposition and freshness against the latest restricted manifest, including source-unavailable behavior; no additional provider request.
- [ ] Incorporate into existing website/chat/alert consumers when their owning lane coordinates, and confirm only safe derived research is presented. No raw feed, IDs or app-authenticated availability claim.
- [ ] Add explicit narrow acceptance item to master checklist after existing roadmap PRs are reconciled; no overlapping roadmap changes in this implementation.

No new provider cost authorized or incurred. R2 reads use the existing archive and existing quota; no new collection or subscription.
