# Player-prop Neon writer contract (hardened proposal)

Owner: Claude Models for archive adapters and writer; ChatGPT for database migration and CI. Nothing in 002 has been applied to Neon. This proposal is limited to traditional NBA/NHL/NFL archives; esports is explicitly deferred until per-title archive mappings are reviewed. The existing match-level esports schema remains untouched.

## Archive and qualification invariants

- The six tables in `props` are insert-only. No website role has access. `pn_props_writer` receives only SELECT/INSERT and sequence USAGE; the research reader sees qualification reports only.
- Snapshot index bytes (`morning/challenger-pregame-v1/<date>/index/<n>.json`) and referenced document bytes are distinct. Read both; hash both; verify the original index digest against the actual referenced document, same date, kind, and digest-addressed key. Persist index_sha256 and document sha256 separately. Do not store the index digest as document digest.
- Map snapshot_at to document startedAt, completed_at to completedAt, readback_at to the original index readbackAt. A new database read time must never replace the original archive clock. The DB rejects inconsistent clocks, offers observed after snapshot start, and readback at or within 15 minutes of event start.
- Copy model revisions from the archived revisions map (V1–V4) and v5.revision (V5). Exact 16-character revision strings; never infer from alias or current HEAD. V5 remains unfrozen. Each prediction must match its snapshot revision.
- A qualified slice requires all four finite, bounded metrics (Brier, historical Brier, calibration error and CI upper bound), frozen model, >=10 slates, >=300 graded rows, CI upper bound <0, calibration error <=0.05. Missing metrics may only be stored in unqualified slices. Rounded public metrics may conservatively fail a strict boundary; do not change source evidence or force qualification.
- These SQL constraints enforce internal consistency; they cannot independently authenticate R2 bytes, source facts, or recompute qualification. The writer must verify original archive evidence and reconcile to the current qualification implementation. No database row alone authorizes recommendations.

## Source mapping

| Table | Source |
|---|---|
| snapshot_documents | Original restricted snapshot index and digest-addressed document |
| offers | Exact snapshot row plus verified original offer identity/event evidence; snapshot rows alone omit some identity fields |
| predictions | Original archived pHigher and model revision; optional original historicalHigher |
| grades | Original restricted paper-cal-v1 assessments and participation settlements |
| qualification_runs / slices | Exact data/model-qualification.json bytes, traditional slices only |

Missing identity, clocks, settlement evidence, revision or scope means abstain and count the rejection. Do not reconstruct, backdate or infer event/player IDs. Secondary Odds API threshold rows retain the exact secondary platform label and cannot be flagged native verified. Secondary grades from a different ledger require an explicitly reviewed adapter and archive provenance; do not synthesize paper-cal settlement paths. Esports archive paths, model IDs and title-specific settlement rules require separate review before extending this schema.

## Writer behavior

1. Validate both original archived byte digests, evidence clocks and source scope. Compare exact original model revisions, line, event, player, platform, market, tier and offer ID. Use a transaction per validated document.
2. Insert normally. On unique-key collision read the existing row and compare every canonical evidence field (including all digests, identities, clocks, probabilities and grades; exclude only generated database IDs and ingested_at). Identical rows are idempotent; any mismatch fails and quarantines the document. Never use blanket ON CONFLICT DO NOTHING or update existing records. Concurrent inserts must be reconciled with a fresh read in a valid transaction. Roll back partial writes.
3. Independently verify settlement document bytes and matching original offer scope, official result, participation, exact final statistic and applicable settlement rule. The database additionally checks grade time and higher/lower/push versus line. Pending rows have no grade. Do not replace prior settlements; conflicts are quarantined.
4. Log counts and enumerated rejection reasons only, no raw records or connection strings. Dedicated restricted writer login, no owner URL in workflow. Run outside protected morning windows after existing grading. No extra provider requests.
5. Preserve the original qualification result; if evidence is missing or inconsistent, reject the row rather than changing its qualification status.

## Acceptance before production

- Run `check_api.py`, then `sh checks/props_schema.sh` on the existing disposable localhost PostgreSQL 17 CI service. 001 is already applied; 002 must not reapply 001 or recreate its roles. The tests use actual writer and website-reader logins plus owner-level immutability trigger tests. Fixture data never leaves CI.
- Verify the schema on an authorized no-cost Neon branch only after CI passes, including role permissions and readback. Do not apply a migration if the target is ambiguous or the branch would incur unauthorized costs.
- Claude Models implements the validated writer, tests exact duplicate reconciliation and verifies archive-to-branch row counts and original digests. Claude Esports provides per-title mappings separately. ChatGPT reviews and integrates the writer workflow.
- Production apply requires owner authorization and verified branch results. No frozen model changes, no website exposure of restricted props, no roadmap checkoff until actual acceptance.
