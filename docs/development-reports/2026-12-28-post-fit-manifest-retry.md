# December 28, 2026 — retry after same-score retention supersession

## Observed production failure

Ordinary Discord delivery [run 52372233843, job 161992216024](https://github.com/Thedarkwillow/nhl-betting-platform1/actions/runs/52372233843/job/161992216024) at 11:57 PT reported `freshWatchlist: snapshot_superseded` and `discardedEvaluation.reason: post_fit_manifest_superseded`, attempts 1. The existing parent returned immediately when the archive-only fit retention recheck found a different manifest, instead of evaluating whether the existing single serial retry remained eligible. This proves execution of the early-return path; the actual replacement's available time/offer eligibility and any real qualification effect remain unverified.

## Scoped repair

Under the active ChatGPT SHARP-01 same-score consensus fit research claim, retain the post-fit verified manifest in the parent and fall through to the already-existing retry guards when it differs. Only a currently verified, nonempty, changed board can initiate the one serial retry, with at least 60 seconds remaining, outside/cannot cross protected capture windows, and under the original eight-minute deadline. The previous report is never returned with replacement inputs. Each archive-only retention child retains its existing 20-second cap and write contract; no new provider request, quota, recurring workflow, model weight, qualification, or delivery-gate change. If retry is not allowed, the existing terminal guard reason is reported. A second supersession remains held.

## Verification and acceptance

* Two new red tests reproduced the prior premature termination (one child instead of two); one guard test passed on original. After repair **27/27** exact scoped fresh-context tests passed, including real immutable fixture replacement line, no stale report, strict 60-second minimum, empty/unverified manifests, protected-window crossing, and one-retry ceiling. The targeted suite is local/offline; hosted regression remains required.
* Recheck ordinary post-merge run and exact manifest/attempt/terminal evidence before declaring any live improvement. A retry may remain ineligible or contain zero full-context/qualified offers. No production acceptance or roadmap change.
