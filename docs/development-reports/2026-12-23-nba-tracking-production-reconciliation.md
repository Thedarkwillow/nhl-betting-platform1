# December 23, 2026 — NBA tracking production and full-context evidence (17:46 PT checkpoint)

## Ordinary production, exact source readback

[Role/workload run 51462047255, job 159078151332](https://github.com/Thedarkwillow/nhl-betting-platform1/actions/runs/51462047255/job/159078151332) returned at 17:24 PT:

- 4,115 retained independent official final games; 189 within 30 days.
- 205 provider scores; 183 exact matched finals; six with no exact clock candidate.
- Eight targeted; seven immutable verified tracking games, 154 player charts and 1,234 shot attempts. One held `tracking_play_box_disagreement`.
- SHA-256: `a797badbd7ebbaa6cdf063f891c3518e77f04316b3c1d3009dd16a02f36db70d`. The daily claim remains intact.
- Four near NBA games, 61 projected lineup rows (zero explicit confirmed roster/participation), 27 exact official adverse injury rows, 90 historical starter records. ESPN historical 59/60 verified finals, 768 player-game rows, 87 profiles with five prior appearances, 69 starter-team records across 59 games and eight indexed teams.
- 3,513 verified sportsbook quote pairs; 493 exact matched/differing benchmark offers, not a same-score fitted approval.
- 861 selected parent offers, 121 held and 740 unsupported; zero conditioned scores or changes. 815 timely prior-profile research rows; no supported shot-zone rescore yet. No near NHL or NFL role opportunity.
- 21 free requests across role-source collection; zero paid.

The one held game's precise failed reconciliation component is unknown. #1506 adds only fixed counts-only diagnostics for first failing player per game while preserving every equality, source identity, immutable claim and rejection. Two new tests reproduced missing diagnostics on pre-change source; 13/13 local tests pass after the patch. Hosted checks pending. No replay of the day's source claim.

## Deployed changes, not yet production acceptance

- [#1500](https://github.com/Thedarkwillow/nhl-betting-platform1/pull/1500) (expected NBA starter/bench workload research), merged `578965cbe861abda407f5d6ab46e0f8739c438f9` after 10 applicable hosted checks.
- [#1502](https://github.com/Thedarkwillow/nhl-betting-platform1/pull/1502) (strict explicit scoreless shootout bucket), merged `f5035ff3bce32e32d3a564971400228be76dd4cf` after five applicable hosted checks.
- Ordinary role 51485793328 pending; inspect actual postmerge projection and NHL receipt, no duplicate dispatch.
- [#1506](https://github.com/Thedarkwillow/nhl-betting-platform1/pull/1506), exact `8ae21178dfd9917cb2b23b4e121d6359dcb61ce8`.

## Independent status

[Actual Discord run 51479225707](https://github.com/Thedarkwillow/nhl-betting-platform1/actions/runs/51479225707/job/159087411734) 17:12 PT, four named observations delivered, zero failed/unconfirmed, ten already claimed; zero qualified/watchlist batches. This is not ranked recommendation acceptance. NHL none and NBA native board unavailable; NFL 4,115 context lookups, 35 researched, 27 changed, 13 adverse, zero exact positive participation or fitted consensus.

Latest public qualification report 23:28Z: 37 snapshots, 241 rescores, 22 preliminary qualifying slices, 16 beating neutral, **zero independently calibrated slices**, modelApproved=false. V5 evaluation 00:07Z on 4,445 paired retrospective rows/4 slates: V4 51.74% / Brier .249541, V5 52.73% / Brier .249847, paired Brier difference +.00031 CI [-.00141,.00202]. 342 advanced factor slots across 25 groups all neutral; independent reserve not opened. No superiority, calibration or approval established. Pending report 01:18Z lists only future-event rows (36,744); not proof that individual previous pending forecasts settled.

Unmet full-context acceptance stays open, including explicit participation/confirmed lineup, role-specific verified current PP units, complete current injury coverage, H2H/opponent/position, projected workload, independently fitted exact same-score consensus and prospective V1–V5 qualification. No frozen model edits, new paid requests, schedules, direct sends or gate changes.

## December 26, 19:51 PT — existing tracking receipt readback

Ordinary role source run [52048394876](https://github.com/Thedarkwillow/nhl-betting-platform1/actions/runs/52048394876/job/160933691292) and successor [52048581256](https://github.com/Thedarkwillow/nhl-betting-platform1/actions/runs/52048581256/job/160935183407) both returned `existing_shot_packet_no_refetch` with `games:0` and no digest or retained counts. The zero referred to newly collected games, not a verified zero historical sample. The producer was returning as soon as any receipt bytes existed; it did not read or verify the referenced packet on that path.

- Keep the daily slot closed, including malformed, missing, future, wrong-day, wrong-frame or digest-conflicting receipt/packet states. No additional provider calls, retries, claim removal or paid usage.
- Read just the exact daily receipt's existing packet, require its digest, existing packet validation, observed/readback clocks, and exclusively the tracking frame; report retained games, player charts, attempts, digest and receipt clock separately from new games. No feature or qualification change.
- Red regression reproduced the missing retained count. The new local tests verify no-refetch behavior, positive synthetic counts, and six isolated invalid states plus tampered bytes. 14/14 focused and 21/21 combined tracking/shot-zone tests pass. The test-only scratch archive directory was empty; no source calls or synthetic production results.
- Actual 19:08–19:10 PT role job had 224 exact bound NBA parents, 92 scored, 84 changed, 132 unsupported, 157 historical starter records, 209 prior-profile readbacks, zero tracking-shot-zone-supported scores. 919 verified timely quotes for one matched game; zero paid requests. These precede #1639 and this fix and are research only.
- Next eligible ordinary role collection must show the exact retained packet counts or explicit hold, without a provider refetch. Historical source coverage, on-time offer-level support and independently fitted weight remain separate acceptance criteria.
