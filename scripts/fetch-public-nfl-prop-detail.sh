#!/usr/bin/env bash
set -euo pipefail
out=$1
work=$(mktemp -d)
trap 'rm -rf "$work"' EXIT
base=https://github.com/nflverse/nflverse-data/releases/download
curl --fail --silent --show-error --location --max-time 60 "$base/pbp/play_by_play_2026.parquet" -o "$work/pbp.parquet"
curl --fail --silent --show-error --location --max-time 60 "$base/weekly_rosters/roster_weekly_2026.csv" -o "$work/roster.csv"
curl --fail --silent --show-error --location --max-time 60 "$base/snap_counts/snap_counts_2026.csv" -o "$work/snaps.csv"
curl --fail --silent --show-error --location --max-time 60 "$base/players/players.csv" -o "$work/players.csv"
python3 -m venv "$work/venv"
"$work/venv/bin/python" -m pip install --disable-pip-version-check --only-binary=:all: pyarrow==26.0.1
"$work/venv/bin/python" scripts/build-nfl-prop-detail.py --pbp "$work/pbp.parquet" --roster "$work/roster.csv" --snaps "$work/snaps.csv" --players "$work/players.csv" --output "$out"
