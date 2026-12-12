"""Read-only esports research API for the Step 1 PostgreSQL schema."""
import os
from contextlib import asynccontextmanager
from typing import Literal
from fastapi import FastAPI, HTTPException, Query
from psycopg.rows import dict_row
from psycopg_pool import ConnectionPool
import psycopg

Game = Literal["all", "cs2", "valorant"]

@asynccontextmanager
async def lifespan(app):
    pool = ConnectionPool(os.environ["DATABASE_URL"], min_size=1, max_size=4,
                          kwargs={"row_factory": dict_row}, open=False)
    pool.open(wait=True)
    app.state.pool = pool
    try:
        yield
    finally:
        pool.close()

app = FastAPI(title="Prop Nexus Esports Research", lifespan=lifespan)

def read(fn):
    try:
        with app.state.pool.connection() as c:
            with c.transaction():
                c.execute("SET TRANSACTION READ ONLY, ISOLATION LEVEL REPEATABLE READ")
                c.execute("SET LOCAL statement_timeout = '10s'")
                return fn(c)
    except psycopg.Error:
        raise HTTPException(503, "Research database unavailable") from None

# One latest genuine pregame prediction per match. No retrospective results.
BASE = """
SELECT m.id, m.game, m.status, m.event_name, m.scheduled_at, m.completed_at,
       m.best_of, m.team_a_score, m.team_b_score, m.winner_team_id,
       a.id AS team_a_id, a.name AS team_a, a.elo_rating AS team_a_elo,
       b.id AS team_b_id, b.name AS team_b, b.elo_rating AS team_b_elo,
       p.id AS prediction_id, p.model_name, p.model_version, p.predicted_at,
       p.team_a_win_probability, p.team_b_win_probability,
       p.predicted_winner_id, g.correct, g.brier_score, g.log_loss,
       h.meetings, h.a_wins, h.b_wins
FROM esports.matches m
JOIN esports.teams a ON a.id=m.team_a_id
JOIN esports.teams b ON b.id=m.team_b_id
LEFT JOIN LATERAL (
    SELECT p.* FROM esports.predictions p
    WHERE p.match_id=m.id AND p.evaluation_type='prospective'
      AND p.predicted_at<m.scheduled_at AND p.feature_cutoff<m.scheduled_at
      AND p.predicted_at<=now() AND p.game=m.game
    ORDER BY p.predicted_at DESC,p.id DESC LIMIT 1
) p ON true
LEFT JOIN esports.prediction_grades g ON g.prediction_id=p.id
  AND m.status='completed' AND g.actual_winner_id=m.winner_team_id
LEFT JOIN LATERAL (
    SELECT count(*) AS meetings,
           count(*) FILTER (WHERE x.winner_team_id=a.id) AS a_wins,
           count(*) FILTER (WHERE x.winner_team_id=b.id) AS b_wins
    FROM esports.matches x
    WHERE x.game=m.game AND x.status='completed'
      AND x.completed_at<LEAST(m.scheduled_at,now())
      AND x.observed_at<LEAST(m.scheduled_at,now())
      AND ((x.team_a_id=a.id AND x.team_b_id=b.id)
        OR (x.team_a_id=b.id AND x.team_b_id=a.id))
) h ON true
"""

# Detailed source fields are restricted by explicit deployment authorization.
# Do not expose external IDs, raw payloads or arbitrary game_specific keys.
def details(c, matches):
    if not matches:
        return matches
    ids = [m["id"] for m in matches]
    maps = c.execute("""
        SELECT id,match_id,map_number,map_name,status,team_a_rounds,
               team_b_rounds,winner_team_id,picked_by_team_id
        FROM esports.match_maps WHERE match_id=ANY(%s)
        ORDER BY match_id,map_number
    """, (ids,)).fetchall()
    for m in matches:
        m["maps"] = []
    by_match = {m["id"]: m for m in matches}
    for mp in maps:
        mp["players"] = []
        mp["veto_log"] = None
        mp["side_splits"] = None
        by_match[mp["match_id"]]["maps"].append(mp)
    if maps and os.getenv("ESPORTS_DETAIL_PUBLICATION_APPROVED") == "true":
        by_map = {m["id"]: m for m in maps}
        for row in c.execute("""
            SELECT id,veto_log,side_splits FROM esports.match_maps WHERE id=ANY(%s)
        """, (list(by_map),)).fetchall():
            by_map[row["id"]].update(row)
        for row in c.execute("""
            SELECT s.match_map_id,p.handle,t.name AS team,s.source,
                   s.kills,s.deaths,s.assists,s.headshots,s.rounds_played,
                   s.first_kills,s.first_deaths,s.average_damage_per_round,
                   s.kast_percentage,s.game_specific->>'agent' AS agent,
                   s.game_specific->'acs' AS acs,
                   s.game_specific->'hltv_rating' AS hltv_rating
            FROM esports.player_map_stats s
            JOIN esports.players p ON p.id=s.player_id
            JOIN esports.teams t ON t.id=s.team_id
            WHERE s.match_map_id=ANY(%s)
            ORDER BY s.match_map_id,t.name,p.handle,s.source
        """, (list(by_map),)).fetchall():
            by_map[row["match_map_id"]]["players"].append(row)
    return matches

@app.get("/api/matches/upcoming")
def upcoming(game: Game="all", limit: int=Query(50,ge=1,le=100)):
    return read(lambda c: c.execute(BASE + """
        WHERE m.status='scheduled' AND m.scheduled_at>now()
          AND (%s::text='all' OR m.game=%s)
        ORDER BY m.scheduled_at,m.id LIMIT %s
    """, (game,game,limit)).fetchall())

@app.get("/api/matches/finished")
def finished(game: Game="all", limit: int=Query(20,ge=1,le=50)):
    return read(lambda c: details(c,c.execute(BASE + """
        WHERE m.status='completed' AND (%s::text='all' OR m.game=%s)
        ORDER BY m.completed_at DESC,m.id DESC LIMIT %s
    """, (game,game,limit)).fetchall()))

@app.get("/api/matches/{id}")
def match(id: int):
    def fetch(c):
        rows = c.execute(BASE+" WHERE m.id=%s",(id,)).fetchall()
        if not rows:
            raise HTTPException(404,"Match not found")
        return details(c,rows)[0]
    return read(fetch)

@app.get("/api/stats/accuracy")
def accuracy(game: Game="all"):
    # Deduplicate within exact model version, using latest pregame forecast.
    return read(lambda c: c.execute("""
        WITH chosen AS (
          SELECT DISTINCT ON (p.match_id,p.model_name,p.model_version)
            p.id,p.game,p.model_name,p.model_version,m.winner_team_id
          FROM esports.predictions p JOIN esports.matches m ON m.id=p.match_id
          WHERE p.evaluation_type='prospective' AND m.status='completed' AND p.game=m.game AND p.predicted_at<=now()
            AND p.predicted_at<m.scheduled_at AND p.feature_cutoff<m.scheduled_at
            AND (%s::text='all' OR p.game=%s)
          ORDER BY p.match_id,p.model_name,p.model_version,p.predicted_at DESC,p.id DESC
        )
        SELECT c.game,c.model_name,c.model_version,count(*) AS predictions,
               count(g.prediction_id) AS graded,
               avg(g.correct::int) AS accuracy,avg(g.brier_score) AS brier_score,
               avg(g.log_loss) AS log_loss
        FROM chosen c LEFT JOIN esports.prediction_grades g
          ON g.prediction_id=c.id AND g.actual_winner_id=c.winner_team_id
        GROUP BY c.game,c.model_name,c.model_version
        ORDER BY c.game,c.model_name,c.model_version
    """,(game,game)).fetchall())


@app.get("/api/stats/sports")
def sport_grading_summary():
    # Only the explicit sanitized read-model view is exposed. Existing deployments
    # without migration 004 remain operational and report the endpoint unavailable.
    return read(lambda c: c.execute("""
        SELECT generated_at,sport,rows,correct,incorrect,decided,pending,push,void,
               no_direction,brier,log_loss,probability_rows,directional_hit_rate,
               research_only,model_approved
        FROM public_research.sport_grading_summary ORDER BY sport
    """).fetchall())
