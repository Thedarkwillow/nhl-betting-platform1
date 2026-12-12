#!/bin/sh
# Disposable local PostgreSQL only (never Neon): applies 001 and 002, then checks that valid rows insert and every guard refuses.
# Usage: PGHOST=... PGUSER=... PGDATABASE=<empty db> sh checks/props_schema.sh
set -eu
cd "$(dirname "$0")/.."
P="psql -q -v ON_ERROR_STOP=1"
$P -1 -f sql/001_esports.sql; $P -1 -f sql/002_player_props.sql
cat > /tmp/props_ok.sql <<'SQL'
SET search_path=props;
INSERT INTO snapshot_documents(r2_key,sha256,snapshot_at,readback_at,model_revisions) VALUES('morning/challenger-pregame-v1/2026-12-11/index/1.json',repeat('a',64),'2026-12-11T15:45Z','2026-12-11T16:30Z','{"v1":"bfc753a139e7ba6e"}');
INSERT INTO offers(platform,sport,tier,market,offer_id,as_of,line,start_at,event_id,player_id,native_offer_verified) VALUES('PrizePicks','NHL','goblin','shots','o1','2026-12-11T14:00Z',1.5,'2026-12-12T00:00Z','e1','p1',true);
INSERT INTO predictions(offer_pk,snapshot_pk,model,model_revision,frozen,predicted_at,p_higher) VALUES(1,1,'v1','bfc753a139e7ba6e',true,'2026-12-11T15:45Z',0.61);
INSERT INTO grades(offer_pk,outcome,actual,final_source,settlement_rule,settlement_r2_key,settlement_sha256,graded_at) VALUES(1,'higher',3,'nhl_api','line_strict','morning/paper-cal-v1/assessments/2026-12-12.json',repeat('b',64),'2026-12-12T12:00Z');
INSERT INTO qualification_runs(generated_at,report_sha256,rule) VALUES(now(),repeat('c',64),'gates');
INSERT INTO qualification_slices VALUES(1,'v1','bfc753a139e7ba6e',true,'PrizePicks','NHL','goblin','shots',3,40,0.24,0.25,0.03,0.01,false);
SELECT 'valid rows', (SELECT count(*) FROM predictions)+(SELECT count(*) FROM grades)+(SELECT count(*) FROM qualification_slices);
SQL
$P -f /tmp/props_ok.sql
fail=0
refuse(){ if $P -c "$1" >/dev/null 2>&1; then echo "accepted: $1"; fail=1; fi; }
refuse "UPDATE props.predictions SET p_higher=0.9"
refuse "DELETE FROM props.grades"
refuse "TRUNCATE props.offers CASCADE"
refuse "INSERT INTO props.predictions(offer_pk,snapshot_pk,model,model_revision,frozen,predicted_at,p_higher) VALUES(1,1,'v2','137b7706d58d6b6d',true,'2026-12-12T01:00Z',0.5)"
refuse "INSERT INTO props.qualification_slices VALUES(1,'v5','abcdef12',false,'PrizePicks','NHL','goblin','shots',12,400,0.2,0.25,0.02,-0.01,true)"
refuse "INSERT INTO props.qualification_slices VALUES(1,'v2','137b7706d58d6b6d',true,'PrizePicks','NHL','goblin','shots',12,250,0.2,0.25,0.02,-0.01,true)"
refuse "INSERT INTO props.offers(platform,sport,tier,market,offer_id,as_of,line,start_at,event_id,player_id,secondary_source,native_offer_verified) VALUES('x','NBA','unclassified','pts','o2','2026-12-11T14:00Z',20.5,'2026-12-12T00:00Z','e','p',true,true)"
[ "$fail" = 0 ] && echo '{"status":"props_schema_guards_ok","refused":7}'
exit "$fail"
