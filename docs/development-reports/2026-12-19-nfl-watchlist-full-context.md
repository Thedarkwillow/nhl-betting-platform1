# NFL watchlist full-context acceptance — Dec 19 Pacific

Owner directs that NFL Standard and Goblin watchlist research use all required
applicable context, instead of silently falling back to incomplete inputs.
Existing outstanding roadmap tasks RP-ALL-TIER-CONTEXT-60,
RP-PUBLIC-MATCHUP-DETAIL-63, RP-FULL-CONTEXT-MODEL-78,
RP-NFL-PARTICIPATION-98, RP-NFL-INACTIVES-109, RP-NFL-SNAPS-TARGETS-115,
RP-MULTI-INJURY-117, RP-CHALLENGER-V5-124 and
RP-DISCORD-EXTERNAL-127-PRODUCTION cover these requirements. No checkbox is
completed by this isolated adapter.

## Current evidence

Public compact board generated 2026-12-19 23:46:31.936 UTC, full-board blob
c51450638808f37bea0f261126ca7f470fe06ae0. Counts-only audit of the 224 upcoming
NFL shortlisted rows (not confirmed Discord posts):

| Tier | Rows | Unknown availability | Adverse/uncertain report | Fewer than 10 recent games | Fewer than 5 H2H games | Participation unverified |
|---|---:|---:|---:|---:|---:|---:|
| Goblin | 112 | 107 | 5 | 8 | 100 | 112 |
| Standard | 112 | 109 | 3 | 9 | 95 | 112 |

Public payload lacks the evidence needed to certify full context for any row.
Missing head-to-head games are not historical losses and must never be
invented. Coverage is bounded to the shortlist, not all offers.

## Isolated implementation

New read-only NFL shared-team live-context adapter reuses the existing exact
official QB, game-day roster, player injury and lineup validators. Newest
explicit starting QB is inherited by a receiver, RB or other prop only on
the same event/team; conflicting, unverified, stale, out and inactive cases
hold. Positive own-player active evidence is separate from unknown injury
status and medical clearance. Offensive line, game market and outdoor weather
are independently assessed. The adapter intentionally cannot certify full
model context and must consume only trusted immutable restricted readbacks.
A counts-only compact-board audit and nine local regression tests are supplied.

## Coordination / acceptance (all still outstanding)

- Claude Models: reuse existing QB context and official actives/lineup records
  in the restricted as-of pipeline, including explicit predecessor/successor
  and relevant depth chart with identity, scope, source digest and clock.
  Reproject snaps, routes, targets, carries, pass rate and efficiency by
  verified lineup, opponent and game script; use validated with/without and
  joint-absence samples, preserve V1–V4 and use separate V5 challenger.
  Finish coverage of L5/L10/L15/L20, broader history, H2H, opponent team
  defense and positional allowance. Retain exact support and use only
  prior observations. For roof/venue, prove indoor applicability separately;
  do not report unobserved weather as good weather. No invented sample, source
  or projection. Historical absence of a matchup is explicitly insufficient
  evidence, not a numerical zero.
- Claude Infrastructure: consume an exact scope/digest/clock-bound full
  context receipt at the existing watchlist selection and pregame recheck,
  on both Standard and Goblin, then extend to other sport-specific gates.
  Hold any applicable unresolved, conflicting or stale mandatory context;
  explicitly report verified inapplicability (e.g. closed roof), distinguish
  sparse H2H from a missing collection, and never label unknown injuries
  "none." Show the actual components used, sample sizes and timestamps;
  publish counts-only hold reasons without exposing restricted identifiers or
  raw feeds. Use existing route/ledger and avoid resending previously posted
  picks. Verify lineup-change recalculation and withdrawal/hold notices
  using authorized existing mechanisms. Do not modify immutable original
  predictions or relax qualification rules. Verify actual receipt readback.
- Compare complete-context and baseline on identical genuine pregame rows
  by sport/market/tier, and retain excluded/pending counts. A high historical
  hit rate or an uncalibrated research score does not qualify a model.
- Integrate only after coordination acceptance; active Claude claims cover
  production Discord and V5, and open #1283 requests temporary scopes but is
  not accepted. Existing roadmap tasks remain unchecked. No production
  code changes, captures, paid requests, frozen edits, direct sends, or
  model approvals in this PR.

The strict context policy may temporarily result in no publishable research
until source evidence is present, especially before game-day actives.
