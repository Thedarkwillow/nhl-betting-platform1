# December 25 PT — finals watchdog active-run guard

## Verified ordinary production context

- Intraday grading run 51896395703 at 20:26 PT: 35,299 observations, 5,154 resolved and 30,145 pending. Run 51897219546 at 20:34 PT: same denominator, 9,727 resolved and 25,572 pending. The aggregate resolved count increased by 4,573; this is not proof of individually new immutable grades.
- Pending report at 20:32 PT: 8,927 missing exact official finals (6,848 NFL and 2,079 NBA), 36,341 future/recent separately; recovery protected/overlap. This is a new cohort, not proof that earlier resolved items returned.
- Ordinary watchdog 51897407574 at 20:35 PT had already-served native/traditional slots and grading followed. No duplicate dispatch established. No extra runs launched.

## Reproduced defects and repair

The existing watchdog filtered active ingestion by the due slot, permitting an older still-active main run to be ignored; its grading wake-up could also ignore an earlier active main grader or publication run. Both protected-window end minutes were exclusive instead of inclusive. Three red fixture regressions reproduced these cases. The repair preserves slot-already-served handling and retry/cadence logic, checks all active main non-PR jobs across slots, and defers grade follow-up until active jobs finish; it protects 07:40 and 10:40 PT inclusively. Ten focused tests pass, including an API mock asserting zero duplicate POSTs. No actual duplicate or protected-window production execution is asserted.

No scheduling change, provider requests, frozen-model edits, gate or data changes. Hosted checks and subsequent ordinary production readbacks are required; keep acceptance open.
