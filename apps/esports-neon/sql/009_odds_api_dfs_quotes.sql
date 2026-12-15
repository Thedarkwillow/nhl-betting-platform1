-- Restricted Odds API DFS-region quotes (NEON-SPORTSBOOK-LINES, Odds API secondary family). Apply after 001-008, staging first.
-- Source: the existing restricted archive morning/<date>/<slot>/odds-dfs-scheduled/<SPORT>/<eventId>.json, its per-event
-- receipt (<eventId>-receipt.json) and the slot's run-receipt.json, written by scripts/odds-dfs-board-recovery.cjs from
-- The Odds API us_dfs region at the 06/09 PT captures. These are the source rows behind the
-- "PrizePicks · Odds API threshold (secondary)" slice that the props batch skips as secondary_odds_api_row.
-- provider_book is the provider's own bookmaker key ('prizepicks' or 'underdog') exactly as archived. It is a label of the
-- provider's report, not a native offer: no native offer ID, tier, payout, availability or settlement is ever inferred
-- from these rows, and they stay apart from the native offers in props. price and multiplier are stored exactly as the
-- provider reported them (multiplier may be null) and are never converted into a tier or payout here.
-- player_name is the provider's outcome description exactly as archived; a label, not an identity.
-- Every row carries provider, observed_at, archive_sha256 and rights_label. Insert-only. No website or public grants.
-- Reuses schema sportsbook_quotes and role pn_sportsbook_quotes_writer from 008.

CREATE TABLE sportsbook_quotes.odds_api_dfs_events (
 archive_key text PRIMARY KEY,
 archive_sha256 text NOT NULL UNIQUE CHECK(archive_sha256 ~ '^[0-9a-f]{64}$'),
 receipt_key text NOT NULL UNIQUE,
 receipt_sha256 text NOT NULL CHECK(receipt_sha256 ~ '^[0-9a-f]{64}$'),
 run_receipt_key text NOT NULL,
 run_receipt_sha256 text NOT NULL CHECK(run_receipt_sha256 ~ '^[0-9a-f]{64}$'),
 capture_date date NOT NULL,
 capture_slot text NOT NULL CHECK(capture_slot IN ('06','09')),
 sport text NOT NULL CHECK(sport IN ('NBA','NHL','NFL','CS2','VALORANT','DOTA2','LOL','COD')),
 sport_key text NOT NULL CHECK(sport_key ~ '^[a-z0-9_]{2,60}$'),
 event_id text NOT NULL CHECK(event_id ~ '^[a-f0-9]{32}$'),
 home_team text NOT NULL CHECK(length(home_team) BETWEEN 1 AND 120 AND home_team=btrim(home_team)),
 away_team text NOT NULL CHECK(length(away_team) BETWEEN 1 AND 120 AND away_team=btrim(away_team)),
 commence_time timestamptz NOT NULL CHECK(isfinite(commence_time)),
 observed_at timestamptz NOT NULL CHECK(isfinite(observed_at)),
 requested_markets text[] NOT NULL CHECK(cardinality(requested_markets) BETWEEN 1 AND 200),
 quote_rows integer NOT NULL CHECK(quote_rows>0),
 prizepicks_rows integer NOT NULL CHECK(prizepicks_rows>=0),
 underdog_rows integer NOT NULL CHECK(underdog_rows>=0),
 provider text NOT NULL CHECK(provider='The Odds API'),
 native_offer_verified boolean NOT NULL CHECK(native_offer_verified=false),
 rights_label text NOT NULL CHECK(rights_label='restricted_archive_research'),
 ingested_at timestamptz NOT NULL DEFAULT now(),
 UNIQUE(archive_key,sport,event_id,observed_at,archive_sha256),
 CHECK(home_team<>away_team),
 CHECK(observed_at<commence_time),
 CHECK(prizepicks_rows+underdog_rows=quote_rows),
 CHECK(sport NOT IN ('NBA','NHL','NFL') OR (sport,sport_key) IN (('NBA','basketball_nba'),('NHL','icehockey_nhl'),('NFL','americanfootball_nfl'))),
 CHECK(archive_key='morning/'||to_char(capture_date,'YYYY-MM-DD')||'/'||capture_slot||'/odds-dfs-scheduled/'||sport||'/'||event_id||'.json'),
 CHECK(receipt_key='morning/'||to_char(capture_date,'YYYY-MM-DD')||'/'||capture_slot||'/odds-dfs-scheduled/'||sport||'/'||event_id||'-receipt.json'),
 CHECK(run_receipt_key='morning/'||to_char(capture_date,'YYYY-MM-DD')||'/'||capture_slot||'/odds-dfs-scheduled/run-receipt.json')
);
CREATE TABLE sportsbook_quotes.odds_api_dfs_quotes (
 archive_key text NOT NULL,
 sport text NOT NULL,
 event_id text NOT NULL,
 provider_book text NOT NULL CHECK(provider_book IN ('prizepicks','underdog')),
 market text NOT NULL CHECK(market ~ '^player_[a-z0-9_]{1,90}$'),
 player_name text NOT NULL CHECK(length(player_name) BETWEEN 1 AND 120 AND player_name=btrim(player_name)),
 side text NOT NULL CHECK(side IN ('Over','Under')),
 line numeric(8,2) NOT NULL CHECK(line>-10000 AND line<10000),
 price numeric NOT NULL CHECK(price>0 AND price<1000),
 multiplier numeric CHECK(multiplier IS NULL OR (multiplier>0 AND multiplier<1000)),
 source_updated_at timestamptz NOT NULL CHECK(isfinite(source_updated_at)),
 observed_at timestamptz NOT NULL,
 archive_sha256 text NOT NULL,
 rights_label text NOT NULL CHECK(rights_label='restricted_archive_research'),
 ingested_at timestamptz NOT NULL DEFAULT now(),
 PRIMARY KEY(archive_key,provider_book,market,player_name,side,line),
 FOREIGN KEY(archive_key,sport,event_id,observed_at,archive_sha256)
  REFERENCES sportsbook_quotes.odds_api_dfs_events(archive_key,sport,event_id,observed_at,archive_sha256),
 CHECK(source_updated_at<=observed_at AND observed_at-source_updated_at<=interval '30 minutes')
);
CREATE INDEX odds_api_dfs_quotes_lookup ON sportsbook_quotes.odds_api_dfs_quotes(sport,market,player_name,observed_at);
CREATE INDEX odds_api_dfs_events_event ON sportsbook_quotes.odds_api_dfs_events(sport,event_id,observed_at);

DO $$
DECLARE t text;
BEGIN
 FOREACH t IN ARRAY ARRAY['odds_api_dfs_events','odds_api_dfs_quotes'] LOOP
  EXECUTE format('CREATE TRIGGER quotes_immutable BEFORE UPDATE OR DELETE ON sportsbook_quotes.%I FOR EACH ROW EXECUTE FUNCTION sportsbook_quotes.refuse_change()', t);
  EXECUTE format('CREATE TRIGGER quotes_no_truncate BEFORE TRUNCATE ON sportsbook_quotes.%I FOR EACH STATEMENT EXECUTE FUNCTION sportsbook_quotes.refuse_change()', t);
 END LOOP;
END $$;

GRANT SELECT, INSERT ON sportsbook_quotes.odds_api_dfs_events, sportsbook_quotes.odds_api_dfs_quotes TO pn_sportsbook_quotes_writer;
