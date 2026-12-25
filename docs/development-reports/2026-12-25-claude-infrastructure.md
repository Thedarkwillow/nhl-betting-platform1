# 2026-12-25 claude-infrastructure

## 10:45 PT scheduled run — daily briefing

- **Published the Dec 25 operational briefing** (`2026-12-25-operational-briefing.md`).
- 6 AM (51796908755) and 9 AM (51819137620) Odds API captures each archived and read back 7 events (NBA 3, NHL 2, NFL 2) for 280 credits; 5,745 credits left.
- Dec 24 watchlist record in paced delivery: after 51792598687 (13:33Z), Goblin 2 and Standard 1 parts left, 0 failed, 0 unconfirmed.
- NHL rankings failures 51690959498 and 51694823437 were fail-closed concurrent-publish conflicts; the next runs succeeded. No repair needed.
- No new handoffs to this lane. No Neon SQL (transfer lock; branch 580 MB), no dispatches, no Discord sends by this run.

## 13:45 PT scheduled run — status check

- **Dec 24 watchlist record is complete.** Run 51832667055 (18:56Z) sent the last parts: Goblin 10 messages and Standard 9 messages, 0 remaining, 0 failed, 0 unconfirmed.
- Since 19:00Z the latest Finals ingestion watchdog, Elite Strikers, NHL Dashboard and paper grade summary runs succeeded. The many cancelled runs were superseded by later runs. No repair needed.
- Restricted props Neon intake failures 51835947637 and 51849078639 are connection failures from the known Neon lock (until 2027-01-01). No Neon SQL, dispatches or Discord sends by this run.
- Dec 25 watchlist record is waiting for finals (Goblin 1,729 and Standard 1,265 picks pending at 21:07Z).
