# NHL confirmed goalie source ambiguity — 2026-12-28 PT

Affected tasks: RP-FULL-CONTEXT-MODEL-78, RP-DISCORD-EXTERNAL-127, RP-LIVE-LINEUPS-01. Existing ChatGPT source and delivery disposition claim; source and test only, no other lane or open-PR path overlap.

## Actual production evidence

Ordinary role/source run [52409027901](https://github.com/Thedarkwillow/nhl-betting-platform1/actions/runs/52409027901), archive job 162119980018 at 15:45 PT, read back NHL lineup 97 rows from four matched games, including 79 explicit pregame roster claims, seven expected rows and 11 actionable roster/status/goalie claims. Eight NHL source game IDs remained absent from current retained scope, seven dated before the capture day and one same-day. One partial game contract held. NBA 62 expected and NFL 101 expected, no explicit positive roster rows in those scopes. The source retained 28 NBA, 10 NFL and 17 NHL adverse claims; nine free requests, zero paid. These are normalized archive source facts, not actual participation, lineup completeness, or calibrated picks.

## Reproduced defect and repair

Before roster normalization, the source may have two confirmed starting-goalie declarations, one of which cannot join the independent roster. The old code checked uniqueness only after filtering exact entries, and the remaining goalie falsely became confirmed. A regression reproduced that exact false admission (1 instead of 0). Uniqueness must be established against the complete source team claims, including explicit starting_goalie or starter with source or independently bound goalie position. A competing unmatched or invalid candidate prevents confirmation. The unaffected team and explicit roster facts remain supported without claiming medical clearance or actual participation. A counts-only `nhl_goalie_source_claim_ambiguous_or_unverified` diagnostic identifies held source declarations.

Three focused tests passed, followed by 33/33 complete local PropLine lineup tests. Existing exact team/event/date/identity, timestamps, source rights, quota, no-paid rules and treatment of projected claims are unchanged. No new provider route, collection schedule, qualification override, frozen changes, or replay. No evidence that the defect actually occurred in the cited live run; this is a proven offline admission defect, not claimed production recovery. Hosted CI and ordinary postmerge verification are required; roadmap remains open.
