-- Normalized NBA player game statistics from official nba.com final box scores (NEON-PLAYER-STATS, NBA family).
-- Apply after 001-010, staging first. Separate from 006 (cdn.nba.com liveData collector, blocked by HTTP 403), which has no
-- three-pointers-made column; the two sources are never merged or cross-filled.
-- Source: the existing in-repo archive research/pickfinder-public-validation-v1/nba-final-history/<sha256>.json
-- (kind nba_official_web_final_history_v1, publisher nba.com official box score, classified independent_declared_publisher in
-- research/provenance-audit-v1/legacy-named-archives.json). Despite the folder name, no PickFinder data is involved. Raw files
-- stay in the archive; Neon holds structured rows. Identities are exact NBA game and player IDs; names are not stored and
-- nothing is fuzzy-matched. The archive holds appearances only (players who did not play are absent), so absence never means
-- inactive. Only regular-season games observed at least 72 hours after the start are loaded. Shooting splits are present for
-- most games and are stored all-or-none; derived combos and platform fantasy scores are not stored.
-- Every row carries source, observed_at, the provider response digest, archive_sha256 and rights_label. Insert-only.
-- No website or public grants.
CREATE TABLE sports_stats.nba_web_games (
 sport text NOT NULL DEFAULT 'NBA' CHECK(sport='NBA'),
 game_id text PRIMARY KEY CHECK(game_id ~ '^002[0-9]{7}$'),
 season smallint NOT NULL CHECK(season BETWEEN 2000 AND 2100),
 away_team text NOT NULL CHECK(away_team ~ '^[A-Z]{3}$'),
 home_team text NOT NULL CHECK(home_team ~ '^[A-Z]{3}$'),
 start_at timestamptz NOT NULL CHECK(isfinite(start_at)),
 final_observed boolean NOT NULL CHECK(final_observed),
 player_rows integer NOT NULL CHECK(player_rows>0),
 source text NOT NULL CHECK(source='nba.com official game box score'),
 source_response_sha256 text NOT NULL CHECK(source_response_sha256 ~ '^[0-9a-f]{64}$'),
 schedule_route_sha256 text NOT NULL CHECK(schedule_route_sha256 ~ '^[0-9a-f]{64}$'),
 schedule_independent_sha256 text NOT NULL CHECK(schedule_independent_sha256 ~ '^[0-9a-f]{64}$'),
 observed_at timestamptz NOT NULL CHECK(isfinite(observed_at)),
 archive_key text NOT NULL,
 archive_sha256 text NOT NULL CHECK(archive_sha256 ~ '^[0-9a-f]{64}$'),
 rights_label text NOT NULL CHECK(rights_label='restricted_archive_research'),
 ingested_at timestamptz NOT NULL DEFAULT now(),
 CHECK(away_team<>home_team),
 CHECK(2000+substr(game_id,4,2)::smallint=season),
 CHECK(observed_at>=start_at+interval '72 hours'),
 CHECK(archive_key='research/pickfinder-public-validation-v1/nba-final-history/'||archive_sha256||'.json')
);
CREATE TABLE sports_stats.nba_web_team_games (
 game_id text NOT NULL REFERENCES sports_stats.nba_web_games(game_id),
 team text NOT NULL CHECK(team ~ '^[A-Z]{3}$'),
 is_home boolean NOT NULL,
 won boolean NOT NULL,
 points smallint NOT NULL CHECK(points>=0),
 player_rows integer NOT NULL CHECK(player_rows>0),
 observed_at timestamptz NOT NULL CHECK(isfinite(observed_at)),
 archive_sha256 text NOT NULL CHECK(archive_sha256 ~ '^[0-9a-f]{64}$'),
 rights_label text NOT NULL CHECK(rights_label='restricted_archive_research'),
 ingested_at timestamptz NOT NULL DEFAULT now(),
 PRIMARY KEY(game_id,team),
 UNIQUE(game_id,is_home),
 UNIQUE(game_id,won)
);
CREATE TABLE sports_stats.nba_web_player_games (
 game_id text NOT NULL,
 player_id bigint NOT NULL CHECK(player_id>0),
 team text NOT NULL,
 opponent text NOT NULL,
 seconds_played integer NOT NULL CHECK(seconds_played BETWEEN 0 AND 4800),
 points smallint NOT NULL CHECK(points>=0),
 rebounds smallint NOT NULL CHECK(rebounds>=0),
 assists smallint NOT NULL CHECK(assists>=0),
 threes_made smallint NOT NULL CHECK(threes_made>=0),
 steals smallint NOT NULL CHECK(steals>=0),
 blocks smallint NOT NULL CHECK(blocks>=0),
 turnovers smallint NOT NULL CHECK(turnovers>=0),
 fgm smallint CHECK(fgm>=0), fga smallint CHECK(fga>=0),
 two_pm smallint CHECK(two_pm>=0), two_pa smallint CHECK(two_pa>=0),
 three_pa smallint CHECK(three_pa>=0),
 ftm smallint CHECK(ftm>=0), fta smallint CHECK(fta>=0),
 observed_at timestamptz NOT NULL CHECK(isfinite(observed_at)),
 archive_sha256 text NOT NULL CHECK(archive_sha256 ~ '^[0-9a-f]{64}$'),
 rights_label text NOT NULL CHECK(rights_label='restricted_archive_research'),
 ingested_at timestamptz NOT NULL DEFAULT now(),
 PRIMARY KEY(game_id,player_id),
 FOREIGN KEY(game_id,team) REFERENCES sports_stats.nba_web_team_games(game_id,team),
 FOREIGN KEY(game_id,opponent) REFERENCES sports_stats.nba_web_team_games(game_id,team),
 CHECK(team<>opponent),
 CHECK(num_nulls(fgm,fga,two_pm,two_pa,three_pa,ftm,fta) IN (0,7)),
 CHECK(fgm IS NULL OR (fgm=two_pm+threes_made AND fga=two_pa+three_pa AND points=2*two_pm+3*threes_made+ftm
   AND fgm<=fga AND two_pm<=two_pa AND threes_made<=three_pa AND ftm<=fta))
);
CREATE INDEX nba_web_player_games_player ON sports_stats.nba_web_player_games(player_id,game_id);

DO $$
DECLARE t text;
BEGIN
 FOREACH t IN ARRAY ARRAY['nba_web_games','nba_web_team_games','nba_web_player_games'] LOOP
  EXECUTE format('CREATE TRIGGER stats_immutable BEFORE UPDATE OR DELETE ON sports_stats.%I FOR EACH ROW EXECUTE FUNCTION sports_stats.refuse_change()', t);
  EXECUTE format('CREATE TRIGGER stats_no_truncate BEFORE TRUNCATE ON sports_stats.%I FOR EACH STATEMENT EXECUTE FUNCTION sports_stats.refuse_change()', t);
 END LOOP;
END $$;

GRANT SELECT, INSERT ON sports_stats.nba_web_games, sports_stats.nba_web_team_games, sports_stats.nba_web_player_games
 TO pn_sports_stats_writer;
