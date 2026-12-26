# Exact overdue paper-grade recovery, 2026-12-21 PT

Scope: RP-PENDING-BACKLOG-128 / RP-PAPER-DAILY-GRADE-65; ChatGPT claim #1323.
No capture/provider calls, source rights changes, qualification changes, frozen forecast edits, schedule change, or production database writes. All figures below are aggregates, not official platform settlements.

## Verified input and remaining uncertainty

- Public pending backlog generated 19:02:51Z (11:02 PT): 20,220 pending, of which 14,812 future/recent, 5,408 overdue NFL; unchanged official grader identifies 5,406 ready decisions and 2 missing exact official finals (one kicking-points and one field-goals-made row). [Report](https://github.com/Thedarkwillow/nhl-betting-platform1/blob/main/data/pending-backlog.json).
- Ready decided counts by native tier: PrizePicks Goblin 1,397, Standard 432, Demon 2,576; Underdog Standard 624, native variant 377. These are archived grading-readiness counts, not new published grades, picks, or qualification.
- Earlier calibration grading runs [50768761859](https://github.com/Thedarkwillow/nhl-betting-platform1/actions/runs/50768761859) and [50772260988](https://github.com/Thedarkwillow/nhl-betting-platform1/actions/runs/50772260988) were cancelled before the ten-minute cap. No restart or extension of the capture workflow.
- Latest qualification independently has zero qualified/calibrated slices; no change to the threshold or scoring rules.

## Proposed append-only recovery

The existing serialized paper-grade report's pending-backlog step runs before the grade-summary and qualification consumers. Explicit opt-in enables a guarded recovery using only already archived official finals and exactly matching pending grade appearances. It re-reads native immutable freeze pointer, frame bytes/digest, original native offer/timing via the existing verifier, and requires equality of original forecast including exact sport/platform/slot/player/event/market/line/tier/side. It passes exact-key official history to the unchanged grader, rejecting missing, late, conflicting, or incorrect-clock finals. Conflicting prior appearances or terminal grades are held. No original assessment or forecast is rewritten.

The daily index and content-addressed grade document require immutable byte readbacks; each grade digest binds its original frame and receipt. The existing shared grade loader consumes recovery chains by actual Pacific grade date, retains terminal conflicts in quarantine, and ignores future-readback evidence. Only readback-confirmed newly written grade appearances leave the backlog; the public report exposes status and aggregate reason/count information, not rows.

Recovery is deliberately restricted to games starting today or yesterday Pacific: those are the only days for which the existing loader has exhaustively queried every defined half-hour assessment key. Older events can have terminal grades absent from the daily documents; they are separately held as older_intraday_discovery_required. Historical target probing is bounded and cannot be called complete merely because it found a document; durable older-date discovery and terminal-conflict reconciliation remain open. This first step does not promise that all 5,406 can be recovered.

The report remains read-only by default. Production opt-in requires the existing public repository main workflow, an Actions metadata token with read permission, no active/queued/pending/waiting/requested competing morning calibration, and UTC-to-Pacific inclusive protection windows. Check again immediately before each append-only write; unverifiable metadata or timing holds the write. An interruption between content and index writes leaves no visible recovered grade and is safe on a later ordinary run.

## Verification

18 local Node tests passed including 9 focused exact recovery cases, existing pending classification, historical grade loader and qualification fixtures. Tests exercise the actual original-freeze verifier, unchanged grader, exact equality, conflict quarantine, clock and digest refusal, zero/push/verified void, actual loader readback, future-reader cutoff, older unprobed hold, guard/edge/DST, and protected interruption before index append. Fixtures are not production evidence.

Production acceptance remains open until a genuine ordinary report execution shows nonzero exact-overdue immutable index/readback, counts by reason, subsequent grade loader/qualification evidence, and independently reconciled unresolved counts. No raw rows or named recommendations. Keep the roadmap tasks open.

## December 25 PT — pending final preflight

The actual public pending report generated 2026-12-26T01:17:06.101Z (December 25 17:17 PT) records 3,404 overdue NFL rows missing exact official finals and 41,864 future/recent rows separately. Recovery appended zero. Its preparation nevertheless attempted older discovery for 1,853 rows, with three target dates, zero complete, 34 keys probed, 27 missing, one source document read, six cached, and three resource-limited dates; another 1,551 rows were held official-final-pending. [Production report](https://github.com/Thedarkwillow/nhl-betting-platform1/blob/main/data/pending-backlog.json). This does not prove that all future finals or archive resources will be available.

Preflight now defers overdue exact sport/market/event/player keys without any timely official final before historical discovery or original-frame reads. The set is bounded by overdue keys, not all historical finals. Presence is only a necessary condition: original immutable proof, historical complete-date discovery, exact unchanged grader value/clock/conflict checks, append and readback admission remain intact. Rows without finals stay pending and have a separate counts-only preparation reason; no credit or source calls are added. Missing keys cannot exhaust the existing recoverable-target cap. The new tests failed on current main before the change and both pass afterwards; all 19 focused local tests pass, including the original freeze-verifier and immutable loader integration fixture. Local scratch contains the fetched exact changed files and main grader, plus previously prepared dependency copies; hosted exact-revision regression is required. No production append or runtime improvement is claimed yet.
