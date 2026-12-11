"""Disposable CI PostgreSQL only. Never seed a Neon connection."""
import os
from pathlib import Path
import psycopg
from fastapi.testclient import TestClient
from backend.api import app

dsn = "host=127.0.0.1 dbname=ci_esports user=postgres password=ci"
with psycopg.connect(dsn) as c:
    c.execute(Path("sql/001_esports.sql").read_text())
    c.execute("""
        CREATE ROLE test_reader LOGIN PASSWORD 'ci' IN ROLE pn_website_read;
        INSERT INTO teams(game,name) VALUES ('cs2','A'),('cs2','B');
        INSERT INTO matches(game,status,scheduled_at,completed_at,team_a_id,team_b_id,winner_team_id)
        VALUES ('cs2','completed',now()-interval '2 days',now()-interval '1 day',1,2,1),
               ('cs2','scheduled',now()+interval '1 day',NULL,2,1,NULL);
        INSERT INTO match_maps(match_id,map_number,map_name,status) VALUES (1,1,'test','completed');
        INSERT INTO predictions(match_id,game,evaluation_type,model_name,model_version,
          predicted_at,feature_cutoff,team_a_win_probability,team_b_win_probability,predicted_winner_id)
        SELECT 1,'cs2',kind,'test','1',now()-age,now()-age,.6,.4,1
        FROM (VALUES ('prospective',interval '4 days'),('prospective',interval '3 days'),
                     ('prospective',interval '1 hour'),('historical',interval '60 hours')) AS f(kind,age);
        INSERT INTO prediction_grades VALUES (2,1,1=1,.16,-ln(.6));
    """)
os.environ["DATABASE_URL"] = dsn.replace("user=postgres","user=test_reader")
with psycopg.connect(os.environ["DATABASE_URL"]) as c:
    for table in ("teams","matches","predictions","prediction_grades","match_maps","players","jobs","player_map_stats"):
        assert not c.execute("SELECT has_table_privilege(%s,'INSERT,UPDATE,DELETE,TRUNCATE')", ("esports."+table,)).fetchone()[0]
    assert not c.execute("SELECT has_column_privilege('esports.players','external_ids','SELECT')").fetchone()[0]
with TestClient(app) as client:
    def get(path):
        response = client.get("/api/"+path)
        assert response.status_code == 200, response.status_code
        return response.json()
    assert get("matches/upcoming")[0]["b_wins"] == 1
    assert get("matches/upcoming?game=valorant") == []
    assert get("matches/finished?game=cs2")[0]["prediction_id"] == 2
    assert get("matches/1")["maps"][0]["players"] == []
    assert client.get("/api/matches/999").status_code == 404
    assert client.get("/api/matches/upcoming?game=invalid").status_code == 422
    row, = get("stats/accuracy")
    assert row["graded"] == row["predictions"] == 1 and row["accuracy"] == 1
