# NBA starter receipt diagnostic evidence — 2026-12-23

Tasks: RP-LIVE-LINEUPS-01, RP-LIVE-INJURIES-01, RP-FULL-CONTEXT-MODEL-78. All remain open.

The #1483 historical archive reader previously collapsed every failed team read into an empty list. The existing exact 24-hour index/receipt/digest/identity checks are unchanged, with four concurrent reads. The fresh-context preparation now reports counts of teams queried, verified, missing, invalid, read failed, and admitted starter rows. No player, team, archive key, raw transport error, additional provider call, or current participation inference is emitted. Existing models/weights and qualification gates are unchanged.

Local regression reproduced the missing counters on the pre-change source; 15/15 targeted producer/consumer tests passed after the fix, plus wrapper syntax validation. Fixture: six team reads, one verified, two missing, two invalid, one transport failure, one safely admitted row. Fixture data is not production evidence.

Latest prior producer evidence was 120 historical team-game starter records across 60 finals. New consumer readback and exact player starter/bench sample adequacy remain unverified. A historical role cannot establish a current confirmed starter or availability. No checklist advancement until timely actual post-merge evidence. No additional provider requests, schedule, paid credits, or frozen edits.
