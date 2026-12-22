# PropLine source contracts and automated context intake — 2026-12-20

## Documentation reviewed
- https://prop-line.com/docs and https://prop-line.com/llms-full.txt (complete agent-oriented reference)
- https://prop-line.com/developers and https://prop-line.com/openapi.json (endpoint/schema reference)
- Free: authenticated /v1/sports, sport-wide /lineups, /injuries, /lineups/history and /injuries/history, current bulk /odds, player game logs, scores, game context, player stats, play-by-play, and event/player crosswalks. Paid historical odds/closing data and resolved exports are **not** called by this work.
- Authenticated responses return actual daily limits, used, remaining, and absolute reset. Free limit is 1,000 requests per UTC day, hard reset at midnight UTC. A single atomic bootstrap claim on the documented free sports endpoint obtains the real provider headers, retaining a readback receipt. No second bootstrap or downstream request follows an unknown/invalid bootstrap receipt, a 401/403/429, or a quota reserve breach. The previous explicit dashboard-seed path remains supported; no invented quota value or paid request.
- One sport-wide lineup plus injury call per eligible sport in each immutable 15-minute slot. All calls share a serial quota ledger; reserve remains 100; no additional schedules, no board source change. Provider permits internal research/modeling; no raw feed redistribution.
- NBA: current official starting/bench/inactive roster and ESPN/league injury reports; official NBA designations require exact event clock and recency. NFL: ESPN game roster, expected before the inactive deadline, confirmed after it; exact ESPN-to-GSIS crosswalk and current team roster. NHL: dressed/scratched roster, starting goalie only. PropLine does not provide explicit current PP1/PP2 assignments.
- Injury reports are adverse-status evidence, not full roster participation or affirmative medical clearance. The reader validates packet and raw digests and passes exact event/roster-bound evidence into existing research-only lineup/workload scorer. No unlisted player is assumed healthy.
- For NHL power-play point offers the shared Discord admission gate now separately requires current explicit unit and measured historical power-play workload. Even-strength role, total ice minutes or a dressed roster is insufficient.

## Real source and production evidence (not fixture qualification)
Prior deployed role-workload production run https://github.com/Thedarkwillow/nhl-betting-platform1/actions/runs/50685350313 completed and read back 29 changed / 473 examined NBA rows, 0/47 NHL (no usable claims), no eligible NFL parent rows, zero paid requests. This proves NBA score movement, not predictive improvement.
Official NHL score/boxscore, shiftchart, and play-by-play source audit on final BOS–NJD game 2026020567:
- official score endpoint HTTP 200; digest 5c58ba26f03e32aa41edb7911fe928c232f5af48e6785f816e394c00e4206
- official boxscore HTTP 200; digest 951abe1b436e5aff312b68cca06a0319a10a85461227f71a3438c9507d49132e, PP TOI not present
- https://api.nhle.com/stats/rest/en/shiftcharts?cayenneExp=gameId%3D2026020567 HTTP 200, 722 rows, digest 8da855adb3ae6e364169f59d42b4a40321396b3f829edb3414d1e8c302c6e225
- https://api-web.nhle.com/v1/gamecenter/2026020567/play-by-play HTTP 200, 330 rows with situation codes, digest a66d29afbb3da0116ea93904db3075129cc149c32ade4c1185a216a4edb20781
- https://www.nhl.com/news/nhl-lineup-projections-2026-27-season HTTP 200, digest d65c2eba7c416f622997a913fe61448fcd302bbef76a04a05b552f315f2d5ea4, zero explicit current power-play unit claims identified at audit.
These source readbacks are not current PP unit assignments or integrated historical PP workload. No claim of full NHL coverage. Fixture tests establish parser/hold/transport contracts, not actual scoring changes.

## Remaining
Real authenticated lineup and injury packet/receipt and actual changed scores for each sport; power-play current unit and measured historical workload; exact two-sided sportsbook consensus weights fitted on historical pre-slate observations; independent prospective outcome evaluation and model qualification before ranked Discord delivery. The existing source-supported development model remains research only, frozen V1–V4 unchanged. Roadmap remains outstanding.
