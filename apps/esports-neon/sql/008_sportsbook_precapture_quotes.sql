-- Restricted sportsbook player-prop quotes (NEON-SPORTSBOOK-LINES, pre-capture family). Apply after 001-007, staging first.
-- Source: the existing restricted archive morning/sportsbook-precapture-v1/<date>/<slot>/<SPORT>-<eventId>.json plus its
-- manifest.json (sha256 per document), written by scripts/sportsbook-precapture-prices.cjs (claude-models) from The Odds API
-- at about 05:35 and 08:35 PT. Raw files stay in archive storage; Neon holds structured rows.
-- These are traditional sportsbook two-sided quotes only. They are kept in their own schema, apart from the native
-- PrizePicks/Underdog offers in props, and no native offer, tier, payout or availability is ever inferred from them.
-- player_name is the provider's outcome description exactly as archived; it is a label, not an identity, and is never
-- joined to player IDs here (exact cross-source mappings belong to the identity family). Prices are decimal odds as
-- archived. Every row carries provider, observed_at, archive_sha256 and rights_label. Insert-only. No website or public grants.
CREATE ROLE pn_sportsbook_quotes_writer NOLOGIN NOSUPERUSER NOCREATEDB NOCREATEROLE NOINHERIT;
CREATE SCHEMA sportsbook_quotes;
REVOKE ALL ON SCHEMA sportsbook_quotes FROM PUBLIC;

CREATE TABLE sportsbook_quotes.precapture_events (
 archive_key text PRIMARY KEY,
 archive_sha256 text NOT NULL UNIQUE CHECK(archive_sha256 ~ '^[0-9a-f]{64}$'),
 manifest_key text NOT NULL,
 manifest_sha256 text NOT NULL CHECK(manifest_sha256 ~ '^[0-9a-f]{64}$'),
 capture_date date NOT NULL,
 capture_slot text NOT NULL CHECK(capture_slot IN ('06','09')),
 sport text NOT NULL CHECK(sport IN ('NBA','NHL','NFL')),
 sport_key text NOT NULL,
 event_id text NOT NULL CHECK(event_id ~ '^[a-z0-9]{8,64}$'),
 home_team text NOT NULL CHECK(length(home_team) BETWEEN 2 AND 80 AND home_team=btrim(home_team)),
 away_team text NOT NULL CHECK(length(away_team) BETWEEN 2 AND 80 AND away_team=btrim(away_team)),
 commence_time timestamptz NOT NULL CHECK(isfinite(commence_time)),
 observed_at timestamptz NOT NULL CHECK(isfinite(observed_at)),
 requested_markets text[] NOT NULL CHECK(cardinality(requested_markets) BETWEEN 1 AND 10),
 quote_rows integer NOT NULL CHECK(quote_rows>0),
 provider text NOT NULL CHECK(provider='The Odds API'),
 rights_label text NOT NULL CHECK(rights_label='restricted_archive_research'),
 ingested_at timestamptz NOT NULL DEFAULT now(),
 UNIQUE(archive_key,sport,event_id,observed_at,archive_sha256),
 CHECK(home_team<>away_team),
 CHECK(observed_at<commence_time),
 CHECK((sport,sport_key) IN (('NBA','basketball_nba'),('NHL','icehockey_nhl'),('NFL','americanfootball_nfl'))),
 CHECK(archive_key='morning/sportsbook-precapture-v1/'||to_char(capture_date,'YYYY-MM-DD')||'/'||capture_slot||'/'||sport||'-'||event_id||'.json'),
 CHECK(manifest_key='morning/sportsbook-precapture-v1/'||to_char(capture_date,'YYYY-MM-DD')||'/'||capture_slot||'/manifest.json')
);
CREATE TABLE sportsbook_quotes.player_prop_quotes (
 archive_key text NOT NULL,
 sport text NOT NULL,
 event_id text NOT NULL,
 bookmaker text NOT NULL CHECK(bookmaker IN ('draftkings','fanduel','betmgm','caesars','espnbet','fanatics','betrivers')),
 market text NOT NULL CHECK(market ~ '^player_[a-z_]{2,40}$'),
 player_name text NOT NULL CHECK(length(player_name) BETWEEN 1 AND 80 AND player_name=btrim(player_name)),
 line numeric(7,2) NOT NULL CHECK(line>-1000 AND line<1000),
 over_price numeric NOT NULL CHECK(over_price>1 AND over_price<1000),
 under_price numeric NOT NULL CHECK(under_price>1 AND under_price<1000),
 source_updated_at timestamptz NOT NULL CHECK(isfinite(source_updated_at)),
 observed_at timestamptz NOT NULL,
 archive_sha256 text NOT NULL,
 rights_label text NOT NULL CHECK(rights_label='restricted_archive_research'),
 ingested_at timestamptz NOT NULL DEFAULT now(),
 PRIMARY KEY(archive_key,bookmaker,market,player_name,line),
 FOREIGN KEY(archive_key,sport,event_id,observed_at,archive_sha256)
  REFERENCES sportsbook_quotes.precapture_events(archive_key,sport,event_id,observed_at,archive_sha256),
 CHECK(source_updated_at<=observed_at AND observed_at-source_updated_at<=interval '6 hours')
);
CREATE INDEX player_prop_quotes_lookup ON sportsbook_quotes.player_prop_quotes(sport,market,player_name,observed_at);
CREATE INDEX precapture_events_event ON sportsbook_quotes.precapture_events(sport,event_id,observed_at);

CREATE FUNCTION sportsbook_quotes.refuse_change() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN RAISE EXCEPTION 'sportsbook_quotes is insert-only'; END $$;
DO $$
DECLARE t text;
BEGIN
 FOREACH t IN ARRAY ARRAY['precapture_events','player_prop_quotes'] LOOP
  EXECUTE format('CREATE TRIGGER quotes_immutable BEFORE UPDATE OR DELETE ON sportsbook_quotes.%I FOR EACH ROW EXECUTE FUNCTION sportsbook_quotes.refuse_change()', t);
  EXECUTE format('CREATE TRIGGER quotes_no_truncate BEFORE TRUNCATE ON sportsbook_quotes.%I FOR EACH STATEMENT EXECUTE FUNCTION sportsbook_quotes.refuse_change()', t);
 END LOOP;
END $$;

GRANT USAGE ON SCHEMA sportsbook_quotes TO pn_sportsbook_quotes_writer;
GRANT SELECT, INSERT ON sportsbook_quotes.precapture_events, sportsbook_quotes.player_prop_quotes TO pn_sportsbook_quotes_writer;
