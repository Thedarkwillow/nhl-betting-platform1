# NBA and NFL research-model features

This evaluates the useful statistics behind player prop pages, across every player ID in the eligible verified cohorts. It does not use user screenshots or scrape a third party's charts or labels.

| Market | Population and inputs |
|---|---|
| NBA full-game points | Independently matched NBA/ESPN player and game IDs. Recent results versus the tested threshold, average and median, minutes and minute trend, fouls, 2/3-point and free-throw activity (field goal, 3-point and free throw attempts and percentages), exact prior opponent scoring, head-to-head and defense against prior stable, verified broad G/F/C starter groups. Defense never uses the subject's own appearance to make a positional comparison. |
| NFL receptions | Full game, both regulation halves and four quarters. Recent results and exact line-relative summaries, team passing tendency, opportunity and target share, red-zone share, catch rate, target-zone coverage and efficiency, and verified opponent/position reception allowance. Snap/role evidence is historical, not present-day availability; no route labels are inferred. |

For each, compare a fixed trained form-only model with the same model plus workload or matchup, and both, on common later samples. NBA uses earlier UTC dates and NFL uses earlier weeks. Synthetic half-point lines are determined from prior results only. Development standardization, missing-value handling, and fit exclude held-out observations. This is not a replay against original odds or contemporaneously archived predictions. The reusable pregame feature functions require strictly earlier trusted source-observation clocks and exclude the target game; the caller must authenticate the archive and offer. Production rankings, payout estimates and freezes do not call them yet.

Further work includes non-points/non-receptions markets, contemporaneous injuries and lineup status, NBA shot-zone samples and exact detailed positions, NFL route counts, independently sourced quotes, and recorded opening/closing prices. The chart price of a future game is not a pregame feature. Missing fields are not zero. Public outputs are aggregate scores only.
