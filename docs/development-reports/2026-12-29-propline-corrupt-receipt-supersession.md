# PropLine receipt supersession — 2026-12-29 PT

## Reproduced defect (offline)

On main `6b7f8ec7b80a073ea4822a66cf8019c072e0767c`, both role archive lanes classify a present receipt with invalid kind, digest or retained clock as an ordinary missing/late slot. A newer malformed lineup receipt therefore revives an older confirmed starter; a newer malformed injury receipt similarly allows earlier information to be combined with positive lineup evidence. The standalone collector reader shares the lineup defect. This conflicts with the existing fail-closed digest handling and newer-snapshot supersession rule.

Two regression cases failed before the repair (17 passed, 2 failed). After the narrow header validation change, all 82 focused offline tests passed across role-propline-archive-reader, propline-lineups, propline-consensus and v5-propline-context. A valid genuinely later retained receipt still permits the earlier as-issued observation; a valid newer empty packet still supersedes the older packet. A corrupt lineup retains independently verified adverse injury evidence, but does not admit a backup starter. A corrupt injury header withholds the combined evidence including positive lineups and detached projections. Staleness, source rights, exact identity/digest and existing clock guards are unchanged.

## Production evidence and limits

This is a locally reproduced integrity defect, not proof that a corrupted current receipt occurred in production. The preceding production delivery (52520488363, archive job 162488434883) had seven missing lineup and seven missing injury locators; no current provider claims, quote matches or qualified recommendations. The change must NOT count missing evidence as confirmed or promote a prediction. No provider calls, new schedules, weights, source rights, or frozen model changes. Full hosted checks and eligible ordinary production readback remain required. Existing Models quota-equality sub-scope in the collector is untouched; this changes only the standalone archive reader.
