-- Initial install only. Run as database owner in one transaction.
-- Fail on a preexisting schema or role so unexpected grants cannot be inherited.
CREATE ROLE pn_website_read NOLOGIN NOSUPERUSER NOCREATEDB NOCREATEROLE NOINHERIT;
CREATE SCHEMA esports;
REVOKE ALL ON SCHEMA esports FROM PUBLIC;
SET LOCAL search_path = esports, pg_catalog;

CREATE TABLE teams (
 id bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
 game text NOT NULL CHECK(game IN ('cs2','valorant')),
 name text NOT NULL, elo_rating numeric, UNIQUE(id,game)
);
CREATE TABLE players (
 id bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
 handle text NOT NULL, external_ids jsonb NOT NULL DEFAULT '{}' CHECK(jsonb_typeof(external_ids)='object')
);
CREATE TABLE matches (
 id bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
 game text NOT NULL, status text NOT NULL CHECK(status IN ('scheduled','live','completed','cancelled','postponed')),
 event_name text, scheduled_at timestamptz NOT NULL, completed_at timestamptz,
 observed_at timestamptz NOT NULL DEFAULT now(), best_of smallint CHECK(best_of>0),
 team_a_id bigint NOT NULL, team_b_id bigint NOT NULL,
 team_a_score smallint CHECK(team_a_score>=0), team_b_score smallint CHECK(team_b_score>=0),
 winner_team_id bigint CHECK(winner_team_id IN (team_a_id,team_b_id)),
 CHECK(team_a_id<>team_b_id), UNIQUE(id,game),
 CHECK(status<>'completed' OR (completed_at IS NOT NULL AND completed_at>=scheduled_at AND observed_at>=completed_at)),
 FOREIGN KEY(team_a_id,game) REFERENCES teams(id,game),
 FOREIGN KEY(team_b_id,game) REFERENCES teams(id,game)
);
CREATE INDEX ON matches(status,scheduled_at);
CREATE INDEX ON matches(game,team_a_id,team_b_id,completed_at);
CREATE TABLE match_maps (
 id bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
 match_id bigint NOT NULL REFERENCES matches, map_number smallint NOT NULL CHECK(map_number>0),
 map_name text NOT NULL, status text NOT NULL, team_a_rounds smallint, team_b_rounds smallint,
 winner_team_id bigint REFERENCES teams, picked_by_team_id bigint REFERENCES teams,
 veto_log jsonb, side_splits jsonb, UNIQUE(match_id,map_number)
);
CREATE TABLE player_map_stats (
 match_map_id bigint REFERENCES match_maps, player_id bigint REFERENCES players,
 team_id bigint NOT NULL REFERENCES teams, source text NOT NULL,
 kills int, deaths int, assists int, headshots int, rounds_played int, first_kills int,
 first_deaths int, average_damage_per_round numeric, kast_percentage numeric,
 game_specific jsonb NOT NULL DEFAULT '{}' CHECK(jsonb_typeof(game_specific)='object'),
 PRIMARY KEY(match_map_id,player_id,source)
);
CREATE TABLE predictions (
 id bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
 match_id bigint NOT NULL, game text NOT NULL, evaluation_type text NOT NULL,
 model_name text NOT NULL, model_version text NOT NULL,
 predicted_at timestamptz NOT NULL, feature_cutoff timestamptz NOT NULL CHECK(feature_cutoff<=predicted_at),
 team_a_win_probability numeric NOT NULL CHECK(team_a_win_probability BETWEEN 0 AND 1),
 team_b_win_probability numeric NOT NULL CHECK(team_b_win_probability BETWEEN 0 AND 1),
 CHECK(team_a_win_probability+team_b_win_probability=1),
 predicted_winner_id bigint REFERENCES teams,
 FOREIGN KEY(match_id,game) REFERENCES matches(id,game),
 UNIQUE(match_id,model_name,model_version,predicted_at,evaluation_type)
);
CREATE INDEX ON predictions(match_id,predicted_at DESC,id DESC) WHERE evaluation_type='prospective';
CREATE TABLE prediction_grades (
 prediction_id bigint PRIMARY KEY REFERENCES predictions,
 actual_winner_id bigint NOT NULL REFERENCES teams, correct boolean NOT NULL,
 brier_score numeric NOT NULL CHECK(brier_score BETWEEN 0 AND 1),
 log_loss numeric NOT NULL CHECK(log_loss>=0)
);
CREATE TABLE jobs (
 id bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY, kind text NOT NULL,
 status text NOT NULL, created_at timestamptz NOT NULL DEFAULT now(), finished_at timestamptz
);
GRANT USAGE ON SCHEMA esports TO pn_website_read;
GRANT SELECT ON teams,matches,predictions,prediction_grades TO pn_website_read;
GRANT SELECT(id,match_id,map_number,map_name,status,team_a_rounds,team_b_rounds,winner_team_id,picked_by_team_id)
 ON match_maps TO pn_website_read;
