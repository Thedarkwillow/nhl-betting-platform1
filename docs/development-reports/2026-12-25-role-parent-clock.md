# 2026-12-25 — Role-workload parent receipt clock

Existing ChatGPT RP-CHALLENGER-V5-124 / RP-FULL-CONTEXT-MODEL-78 scope. The role parent selector on exact main blob deb8ef5f99bd3aedc630e88215901362c28c08c9 checks the parent document's immutable readback clock and probability, but not that the original offer observation precedes the parent forecast. A fixture with original offer observation after the forecast was accepted. When two documents shared readback time and row contents, different parent revisions, document clocks or source keys could also resolve arbitrarily.

Require the offer observation to be a valid string clock at or before its parent forecast. Conflicting same-readback parent revision, forecast clock or immutable source key fails closed, even with identical probability row; preserve exact duplicates, prior conflict quarantine and a genuinely newer eligible receipt. No probability arithmetic, model revision, source allowance, participation or approval flags changed.

Focused local suite: original new regression failed (1 accepted versus expected 0), then 5/5 passed with actual three imported source modules from the checked main. Cases cover invalid/missing/late clocks, clock equality, tied conflicting revision/clock/source, identical duplicates, no conflict resurrection, and a genuinely newer receipt. Fixture counts are not production evidence.

Related independent roster evidence repair: #1575; its scoped source and test paths do not overlap. Production remains outstanding pending actual ordinary role readbacks and independent prospective grading. Do not replay, add source requests, or check off qualification on tests alone.
