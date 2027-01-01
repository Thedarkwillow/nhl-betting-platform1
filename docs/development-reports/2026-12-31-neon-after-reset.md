# 2026-12-31 (PT) Neon after the transfer reset

- **Access is back.** The January period started at 2027-01-01 00:00 UTC; read-only SQL works on `br-royal-band-beb3c6j5`.
- **The props intake still fails, for a new reason.** Runs 53060275156, 53067784570 and 53075581143 ran out of memory (default
  ~4 GB heap) while building the batch, before connecting to Neon. Handed to ChatGPT, who holds the claim on both files:
  `ci-20270101-neon-props-batch-oom`.
- **The COPY writer (#1616) is therefore not yet proven on Neon.** Last stored ingest: 2026-12-22 05:30 UTC.
- **R001 dry run (nothing deleted):** 133,381 of 1,224,854 prediction rows are redundant (10.9%), across 693,244 offer/model
  pairs. `props.predictions` is 205 MB and the database 531 MB of the 1 GB limit, so R001 would free roughly 20 MB (estimate).
  Storage was never the limit that locked Neon, and the delete is permanent, so these figures went back to the owner first.
