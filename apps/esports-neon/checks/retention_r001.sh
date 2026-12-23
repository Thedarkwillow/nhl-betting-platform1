#!/bin/sh
# CI / local only: proves R001 on a disposable PostgreSQL database. Never accepts a Neon DSN.
# Usage: PGHOST=127.0.0.1 PGPORT=... PGUSER=postgres sh checks/retention_r001.sh <fresh_database>
set -eu
cd "$(dirname "$0")/.."
db=$1
case "${PGHOST:-}" in 127.0.0.1|localhost|/*) ;; *) echo "refusing non-local host"; exit 1;; esac
q(){ psql -X -d "$db" -v ON_ERROR_STOP=1 -Atq "$@"; }
q -1 -f sql/002_player_props.sql
q <<'SQL'
SET search_path=props,pg_catalog;
INSERT INTO snapshot_documents(r2_key,index_sha256,document_key,sha256,snapshot_at,completed_at,readback_at,model_revisions)
SELECT 'morning/challenger-pregame-v1/2026-12-11/index/'||i||'.json',repeat('b',64),
       'morning/challenger-pregame-v1/2026-12-11/s'||i||'-'||lpad(to_hex(i),16,'a')||'.json',lpad(to_hex(i),16,'a')||repeat('c',48),
       ts,ts+interval '5 min',ts+interval '10 min',
       CASE WHEN i<5 THEN '{"v1":"1111111111111111","v5":"5555555555555555"}' ELSE '{"v1":"1111111111111111","v5":"6666666666666666"}' END::jsonb
FROM (SELECT i,'2026-12-11T12:00Z'::timestamptz+(i||' hours')::interval ts FROM generate_series(1,6) i) s;
INSERT INTO offers(platform,sport,tier,market,offer_id,as_of,line,start_at,event_id,player_id,native_offer_verified)
VALUES ('PrizePicks','NHL','goblin','shots','o1','2026-12-11T12:00Z',1.5,'2026-12-12T03:00Z','e1','p1',true),
       ('PrizePicks','NHL','standard','shots','o2','2026-12-11T12:00Z',2.5,'2026-12-12T03:00Z','e1','p2',true);
-- o1 v1: same value in snapshots 1-4, change at 5, same at 6 -> keep 1 (first), 5 (change), 6 (last).
INSERT INTO predictions(offer_pk,snapshot_pk,model,model_revision,frozen,predicted_at,p_higher)
SELECT 1,s.id,'v1','1111111111111111',true,s.snapshot_at,CASE WHEN s.id<5 THEN 0.61 ELSE 0.64 END FROM snapshot_documents s;
-- o1 v5: revision changes at snapshot 5 with the same p -> revision change is a change point.
INSERT INTO predictions(offer_pk,snapshot_pk,model,model_revision,frozen,predicted_at,p_higher)
SELECT 1,s.id,'v5',s.model_revisions->>'v5',false,s.snapshot_at,0.55 FROM snapshot_documents s;
-- o2 v1: historical_higher toggles null/non-null; only snapshot 1 and 2.
INSERT INTO predictions(offer_pk,snapshot_pk,model,model_revision,frozen,predicted_at,p_higher,historical_higher)
VALUES (2,1,'v1','1111111111111111',true,'2026-12-11T13:00Z',0.5,NULL),(2,2,'v1','1111111111111111',true,'2026-12-11T14:00Z',0.5,0.4);
SQL
[ "$(q -c 'SELECT count(*) FROM props.predictions')" = 14 ]
dry=$(q -f sql/retention/R001_predictions_change_points_dry_run.sql | head -1)
echo "dry: $dry"
# Expected redundant: o1 v1 s2,s3,s4 (s6 equals s5 but is last, kept); o1 v5 s2,s3,s4 (revision changes at s5);
# o2 v1 none (historical_higher changes, and s2 is last). Total 6 of 14.
[ "$(echo "$dry" | cut -d'|' -f1-2)" = "14|6" ]
# Apply is atomic and re-enables the trigger.
q -1 -f sql/retention/R001_predictions_change_points_apply.sql
[ "$(q -c 'SELECT count(*) FROM props.predictions')" = 8 ]
[ "$(q -c "SELECT string_agg(snapshot_pk::text,',' ORDER BY snapshot_pk) FROM props.predictions WHERE offer_pk=1 AND model='v1'")" = "1,5,6" ]
[ "$(q -c "SELECT string_agg(snapshot_pk::text,',' ORDER BY snapshot_pk) FROM props.predictions WHERE offer_pk=1 AND model='v5'")" = "1,5,6" ]
[ "$(q -c "SELECT tgenabled FROM pg_trigger WHERE tgrelid='props.predictions'::regclass AND tgname='predictions_immutable'")" = O ]
# Immutability is back in force: a plain DELETE is refused.
if q -c "DELETE FROM props.predictions WHERE id=1" 2>/dev/null; then echo "delete not refused"; exit 1; fi
# Idempotent: a second apply removes nothing.
q -1 -f sql/retention/R001_predictions_change_points_apply.sql
[ "$(q -c 'SELECT count(*) FROM props.predictions')" = 8 ]
echo retention_r001_ok
