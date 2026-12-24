# 2026-12-24 NBA ESPN source player identity guard

## Evidence and repair

- Existing claim: RP-CHALLENGER-V5-124 / NBA-ESPN-ARCHIVE-MINUTE-GATE. No competing path claim or open PR overlap at preparation.
- The official player box may reconcile while duplicate ESPN athlete IDs overwrite the play-by-play attribution map. The previous parser could also retain an explicit provider DNP row with the identical ID or normalized same-team name of a verified official appearance. This is a reproducible parser defect, not proof any existing production receipt contains it.
- Require exact positive numeric-string or safe integer source IDs and uniqueness across both teams and DNP rows. Hold an explicit DNP conflicting with a positive official same-team name. No matching threshold, minute tolerance, receipt clock, collector quota, source route or grade is changed. No alteration to historical immutable receipts, frozen models or qualification.

## Local verification

- A synthetic duplicate-ID regression failed against the exact unmodified collector (missing expected exception).
- Patched collector: 11/11 selected offline pure reconciliation and clock tests passed, including duplicate same-team/cross-team/DNP identities, conflicting official appearance, invalid IDs, and a valid exact numeric ID. Archive-backed collection cases were not exercised in this local scratch run; hosted regression remains required.
- No production provider request, paid usage or new schedule.

## Remaining acceptance

Require hosted applicable CI and ordinary production receipt verification. Latest observed production ESPN history run 51544407314 had 134 archives, 594 recorded absences, 7 new text-invalid minute rejections and 124 held same-day attempts. Those are existing aggregate counts and do not establish the duplicate-ID defect occurred in those games. Keep existing held attempts and all historical source observations unchanged. Verify next ordinary collector's counts-only quarantine categories and matching starter/workload coverage; no inferred participation, retrospective predictions or claims of validated model effect.
