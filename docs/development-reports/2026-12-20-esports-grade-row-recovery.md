# Esports qualification recovery — December 20, 2026 PT

Ownership transfer explicitly approved by the user and recorded in merged PR #1308. Original Claude PR #1277 is not merged by this work. Roadmap remains unchanged.

## Production evidence prior to patch
- [Dota grading 50706830841](https://github.com/Thedarkwillow/nhl-betting-platform1/actions/runs/50706830841): 12 decided (8 correct), eight pending (no series found after 24h); batch writer persisted no grade document. Qualification could not see those completed outcomes.
- [CS2 grading 50724953662](https://github.com/Thedarkwillow/nhl-betting-platform1/actions/runs/50724953662): 622 prospective forecasts, 472 match absent after start, 150 dataset not yet past start; no numeric grades, Kaggle dataset v16.
- [Watch 50725847384](https://github.com/Thedarkwillow/nhl-betting-platform1/actions/runs/50725847384): existing PP Dota binder, no paid calls; no pregame LoL offer demonstrated. Underdog Dota binding runs can arrive after start.
 
## Changes
Persist independently verified, decided Dota/CS2 rows in immutable per-row receipts tied to exact frozen document digest and provider identity, while retaining existing complete-document behavior. Qualification now discovers the real CS2 archive and reads matching independent grade shards with source and identity checks. Dota future freezes deduplicate exact archived offer signatures and enforce the existing 15-minute qualification lead. Pending outcomes remain pending; no historical forecasts rewritten and no promotion.

## Verification
Targeted local unit tests exercise mixed decided/pending batches, idempotency, CS2 discovery and receipt tampering; synthetic fixtures are not independently graded production outcomes. A post-merge grade and qualification readback is still required. CS2 actual results coverage, timely Dota binding cadence, LoL prospective capture, and COD/Valorant production result coverage remain outstanding. No new paid calls or source-rights exception. Existing protected capture windows still apply. Relevant roadmap items ESP-023/024/026, RP-LIVE-COVERAGE-ESPORTS-01, RP-ESPORTS-BINDING-90 and RP-ESPORTS-PRODUCTION-SOURCES-132 remain open.

Native Dota tier labels Standard and Underdog alternate now normalize to distinct research cohorts; one-sided/unpriced labels are not pooled. Fixture added for the four labels.
