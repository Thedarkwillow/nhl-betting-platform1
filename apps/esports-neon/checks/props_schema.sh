#!/bin/sh
# CI only: check_api.py has already applied 001 on the disposable localhost postgres service.
# Never accepts a Neon DSN, and never connects to an external host.
set -eu
cd "$(dirname "$0")/.."
export PGPASSWORD=ci
admin(){ psql -X -h 127.0.0.1 -p 5432 -U postgres -d ci_esports -v ON_ERROR_STOP=1 "$@"; }
writer(){ psql -X -h 127.0.0.1 -p 5432 -U test_props_writer -d ci_esports -v ON_ERROR_STOP=1 "$@"; }
reader(){ psql -X -h 127.0.0.1 -p 5432 -U test_reader -d ci_esports -v ON_ERROR_STOP=1 "$@"; }
admin -1 -f sql/002_player_props.sql
admin -c "CREATE ROLE test_props_writer LOGIN PASSWORD 'ci' IN ROLE pn_props_writer"
writer <<'SQL'
SET search_path=props,pg_catalog;
INSERT INTO snapshot_documents(r2_key,index_sha256,document_key,sha256,snapshot_at,completed_at,readback_at,model_revisions)
VALUES ('morning/challenger-pregame-v1/2026-12-11/index/1.json',repeat('b',64),'morning/challenger-pregame-v1/2026-12-11/0745-aaaaaaaaaaaaaaaa.json',repeat('a',64),'2026-12-11T15:45Z','2026-12-11T16:25Z','2026-12-11T16:30Z','{"v1":"bfc753a139e7ba6e","v5":"abcdef1234567890"}');
INSERT INTO offers(platform,sport,tier,market,offer_id,as_of,line,start_at,event_id,player_id,native_offer_verified)
VALUES ('PrizePicks','NHL','goblin','shots','o1','2026-12-11T14:00Z',1.5,'2026-12-12T00:00Z','e1','p1',true),
       ('PrizePicks','NHL','goblin','shots','o2','2026-12-11T16:00Z',1.5,'2026-12-12T00:00Z','e2','p1',true),
       ('PrizePicks','NHL','goblin','shots','o3','2026-12-11T14:00Z',1.5,'2026-12-11T16:45Z','e3','p1',true),
       ('PrizePicks','NHL','goblin','shots','o4','2026-12-11T14:00Z',1.5,'2026-12-12T00:00Z','e4','p1',true);
INSERT INTO predictions(offer_pk,snapshot_pk,model,model_revision,frozen,predicted_at,p_higher)
VALUES(1,1,'v1','bfc753a139e7ba6e',true,'2026-12-11T15:45Z',0.61),
      (1,1,'v5','abcdef1234567890',false,'2026-12-11T15:45Z',0.60);
INSERT INTO grades(offer_pk,outcome,actual,final_source,settlement_rule,settlement_r2_key,settlement_sha256,graded_at)
VALUES(1,'higher',3,'nhl_api','line_strict','morning/paper-cal-v1/assessments/2026-12-12.json',repeat('c',64),'2026-12-12T12:00Z');
INSERT INTO qualification_runs(generated_at,report_sha256,rule) VALUES(now(),repeat('d',64),'fixture gates');
INSERT INTO qualification_slices VALUES
 (1,'v1','bfc753a139e7ba6e',true,'PrizePicks','NHL','goblin','shots',3,40,0.24,0.25,0.03,NULL,false),
 (1,'v1','bfc753a139e7ba6e',true,'PrizePicks','NHL','goblin','fixture_qualified',12,400,0.2,0.25,0.02,-0.01,true);
SQL
[ "$(writer -Atc 'SELECT count(*) FROM props.predictions')" = 2 ]
[ "$(writer -Atc 'SELECT count(*) FROM props.grades')" = 1 ]
[ "$(writer -Atc 'SELECT count(*) FROM props.qualification_slices WHERE qualified')" = 1 ]
[ "$(reader -Atc "SELECT has_schema_privilege(current_user,'props','USAGE')")" = f ]
[ "$(writer -Atc "SELECT has_table_privilege(current_user,'props.predictions','UPDATE,DELETE,TRUNCATE')")" = f ]
[ "$(admin -Atc "SELECT has_table_privilege('pn_props_read','props.offers','SELECT')")" = f ]
refused=0
refuse(){
  actor=$1; pattern=$2; statement=$3
  if output=$("$actor" -c "$statement" 2>&1); then
    echo "Invalid fixture unexpectedly accepted" >&2; exit 1
  fi
  if ! printf '%s\n' "$output" | grep -Eq "$pattern"; then
    echo "Unexpected failure (not intended guard)" >&2; exit 1
  fi
  refused=$((refused+1))
}
refuse admin 'insert-only' "UPDATE props.predictions SET p_higher=0.9"
refuse admin 'insert-only' "DELETE FROM props.grades"
refuse admin 'insert-only' "TRUNCATE props.offers CASCADE"
refuse writer 'permission denied' "UPDATE props.predictions SET p_higher=0.9"
refuse reader 'permission denied' "SELECT * FROM props.offers"
refuse writer 'revision does not match' "INSERT INTO props.predictions(offer_pk,snapshot_pk,model,model_revision,frozen,predicted_at,p_higher) VALUES(1,1,'v2','137b7706d58d6b6d',true,'2026-12-11T15:45Z',0.5)"
refuse writer 'prediction clock' "INSERT INTO props.predictions(offer_pk,snapshot_pk,model,model_revision,frozen,predicted_at,p_higher) VALUES(2,1,'v1','bfc753a139e7ba6e',true,'2026-12-11T15:45Z',0.5)"
refuse writer 'prediction clock' "INSERT INTO props.predictions(offer_pk,snapshot_pk,model,model_revision,frozen,predicted_at,p_higher) VALUES(4,1,'v1','bfc753a139e7ba6e',true,'2026-12-11T15:46Z',0.5)"
refuse writer 'readback must precede' "INSERT INTO props.predictions(offer_pk,snapshot_pk,model,model_revision,frozen,predicted_at,p_higher) VALUES(3,1,'v1','bfc753a139e7ba6e',true,'2026-12-11T15:45Z',0.5)"
refuse writer 'duplicate key' "INSERT INTO props.predictions(offer_pk,snapshot_pk,model,model_revision,frozen,predicted_at,p_higher) VALUES(1,1,'v1','bfc753a139e7ba6e',true,'2026-12-11T15:45Z',0.99)"
refuse writer 'grade precedes event' "INSERT INTO props.grades VALUES(4,'higher',3,'nhl_api','line_strict','morning/paper-cal-v1/assessments/2026-12-12.json',repeat('c',64),'2026-12-11T22:00Z')"
refuse writer 'grade disagrees' "INSERT INTO props.grades VALUES(4,'lower',3,'nhl_api','line_strict','morning/paper-cal-v1/assessments/2026-12-12.json',repeat('c',64),'2026-12-12T12:00Z')"
refuse writer 'check constraint' "INSERT INTO props.grades VALUES(4,'higher',3,'nhl_api','line_strict','invalid/path.json',repeat('c',64),'2026-12-12T12:00Z')"
refuse writer 'check constraint' "INSERT INTO props.offers(platform,sport,tier,market,offer_id,as_of,line,start_at,event_id,player_id,secondary_source,native_offer_verified) VALUES('PrizePicks · Odds API threshold (secondary)','NBA','unclassified','pts','o5','2026-12-11T14:00Z',20.5,'2026-12-12T00:00Z','e','p',true,true)"
refuse writer 'check constraint' "INSERT INTO props.offers(platform,sport,tier,market,offer_id,as_of,line,start_at,event_id,player_id,native_offer_verified) VALUES('PrizePicks','CS2','standard','kills','o5','2026-12-11T14:00Z',20.5,'2026-12-12T00:00Z','e','p',false)"
for metrics in 'NULL,0.25,0.02,-0.01' '0.2,NULL,0.02,-0.01' '0.2,0.25,NULL,-0.01' '0.2,0.25,0.02,NULL' '0.2,0.25,-0.01,-0.01' '0.2,0.25,0.051,-0.01' '0.2,0.25,0.02,0' '0.2,0.25,0.02,-2' "'NaN',0.25,0.02,-0.01" '0.2,0.25,0.02,0.1'; do
  refuse writer 'check constraint' "INSERT INTO props.qualification_slices VALUES(1,'v2','137b7706d58d6b6d',true,'PrizePicks','NHL','goblin','shots',12,400,$metrics,true)"
done
refuse writer 'check constraint' "INSERT INTO props.qualification_slices VALUES(1,'v5','abcdef1234567890',false,'PrizePicks','NHL','goblin','shots',12,400,0.2,0.25,0.02,-0.01,true)"
refuse writer 'check constraint' "INSERT INTO props.qualification_slices VALUES(1,'v5','abcdef1234567890',true,'PrizePicks','NHL','goblin','shots',12,400,0.2,0.25,0.02,-0.01,true)"
refuse writer 'check constraint' "INSERT INTO props.qualification_slices VALUES(1,'v2','137b7706d58d6b6d',true,'PrizePicks','NHL','goblin','shots',12,299,0.2,0.25,0.02,-0.01,true)"
refuse writer 'check constraint' "INSERT INTO props.qualification_slices VALUES(1,'v2','137b7706d58d6b6d',true,'PrizePicks','NHL','goblin','shots',9,400,0.2,0.25,0.02,-0.01,true)"
printf '{"status":"props_schema_guards_ok","refused":%s}\n' "$refused"
