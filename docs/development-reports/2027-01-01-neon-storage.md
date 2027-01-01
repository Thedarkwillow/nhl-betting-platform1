# 2027-01-01 Neon: transfer fixed, storage now close to its limit

- **Transfer is fixed on Neon.** From the reset to 20:00 UTC Jan 1, the project sent 1.23 MB in total, including the full
  backlog load and several replays. In December it reached 5.60 GB.
- **The props intake works again** after #1841 and #1843. Run 53184089294 wrote with 58 documents and an empty quarantine.
- **Storage is the next limit.** Loading the Dec 22-31 backlog took the staging database from 531 MB to 797 MB (Neon reports
  a logical size of 820 MB against 1,024 MB). That is about 27 MB a day, so it fills around Jan 8 (estimate).
- Largest tables: `props.predictions` 373 MB (2,263,179 rows), `odds_api_dfs_quotes` 115 MB, `props.grades` 84 MB,
  `props.offers` 78 MB. R001 would still remove only 133,381 rows, less than one day of growth, and was not applied.
- No code in this repository reads `props.predictions`, `props.offers` or `props.grades` except the loader, and the R2
  archive holds the originals. The owner has been asked to choose: pause the copy, keep 14 days, or leave it running.
- If a retention window is chosen, the intake window must shrink with it. It replays 45 days and would reload deleted rows.
