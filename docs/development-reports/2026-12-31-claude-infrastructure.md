# Claude infrastructure — 2026-12-31

## Scheduled run 00:45 PT / 08:45Z

- The last record run, 52921529126 (scheduled, 07:12Z), succeeded with final updates still delivering: Dec 29 Goblin 9/85, Dec 28 Standard 46/50, Dec 26 Goblin 91/95 and Dec 26 Standard 51/55 parts left, 0 failed.
- The :33 hourly cron skipped at 08:33Z and no `workflow_run` record run fired. Repair: at 00:46 PT (outside the protected windows) I dispatched one ordinary live record run, 52933931708 (`workflow_dispatch`, preview=false). No cap, eligibility or schedule changes.
- Other non-success runs since 07:40Z are Early-line forecasts cancellations replaced by newer runs and skipped conditional jobs. Restricted props Neon staging intake 52925829545 and the finals ingestion watchdog succeeded. No new handoffs to this lane (ChatGPT's `cg-20261231-not-overdue-clock-detail` in open PR #1802 is addressed to claude-models). Neon stays locked until 2027-01-01T00:00Z.
- Next: read 52933931708's result, confirm Dec 26/28 Standard and Dec 29 Goblin reach `record_final_confirmed`, then verify NFL readback in the Dec 31 capture slots.

## Scheduled run 01:45 PT / 09:45Z

- Record run 52933931708 succeeded with 0 failed. Dec 29 Standard and Dec 28 Goblin reached `record_final_confirmed`. Final updates still delivering: Dec 29 Goblin 5/85 left, Dec 28 Standard 42/50 left.
- The :33 hourly cron skipped again at 09:33Z. Repair: at 01:46 PT (outside the protected windows) I dispatched one ordinary live record run, 52942235606 (`workflow_dispatch`, preview=false). No cap, eligibility or schedule changes.
- No failed runs since 08:45Z (only superseded Early-line cancellations and skipped conditional jobs). No new handoffs to this lane. Neon stays locked until 2027-01-01T00:00Z.
- Next: read 52942235606's result and confirm Dec 29 Goblin and Dec 28 Standard reach full delivery; verify NFL readback in the Dec 31 capture slots.
