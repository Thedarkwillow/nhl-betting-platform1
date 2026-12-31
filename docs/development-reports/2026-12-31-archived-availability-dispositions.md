# 2026-12-31 — Archived all-tier availability disposition visibility

Tasks: RP-LIVE-INJURIES-01, RP-LIVE-LINEUPS-01, RP-FULL-CONTEXT-MODEL-78 (all remain open).

The actual morning archival research run [52981607379](https://github.com/Thedarkwillow/nhl-betting-platform1/actions/runs/52981607379), job 164042738938 at 06:36 Pacific, evaluated 6,202 PrizePicks NBA, 4,186 NFL and 2,622 NHL eligible context rows. All lacked verified positive pregame participation. In particular, the old archived context adapter silently mapped official availability/preview read exceptions to empty results. This is a proven diagnostic blind spot, not proof that malformed receipts caused the live misses.

The existing strict readers and clocks are unchanged. The archived context adapter now reports counts-only distinctions: no timely verified packet, verified packets, failed packet read (fixed reason codes; unknown exceptions sanitized), lookups, exact adverse status, exact other status, NHL projected role, event-only with no player status, no exact status and lookup failures. It does not salvage a partial packet set after corruption, extend freshness, turn projection or silence into confirmation, add any reads, or alter the existing archive-only withholding rule. Actual exact NHL preview timestamp repair overlaps PR #646 and is not included.

Local offline regression: both new targeted cases failed on the unmodified main adapter and passed after the change. Full focused archive-context suite 17/17. NFL uses digest-bound archive fixture; NHL disposition fixture mocks the existing validated reader/lookup contract; neither is production coverage. No raw data, provider requests, schedules, frozen prediction edits or qualification changes.

Acceptance remains partial: after all hosted CI and eligible merge, read a new ordinary multisport archived intake's officialAvailability counts per sport/platform. Diagnose the actual failure or missing timely source from those counts; independently verified participation and full-context qualification remain required.
