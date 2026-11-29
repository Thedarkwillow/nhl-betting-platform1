#!/usr/bin/env bash
# A stale generated snapshot cannot replace cards already published by another writer.
set -euo pipefail
for attempt in 1 2 3; do
  git fetch -q origin main
  if ! git rebase -q origin/main; then
    mapfile -t conflicts < <(git diff --name-only --diff-filter=U)
    git rebase --abort
    if (( ${#conflicts[@]} == 0 )); then exit 1; fi
    for f in "${conflicts[@]}"; do
      case "$f" in
        data/nfl-independent-coverage.json|data/nfl-research-cards.json|data/nfl-goblin-research-cards.json|data/nfl-demon-research-cards.json) ;;
        *) exit 1 ;;
      esac
    done
    echo '{"status":"superseded_by_concurrent_card_publish","overwroteRemote":false,"publishedThisRun":false}'
    exit 0
  fi
  if git push -q origin HEAD:main; then
    echo '{"status":"publish_completed","overwroteRemote":false}'
    exit 0
  fi
  sleep "$attempt"
done
exit 1
