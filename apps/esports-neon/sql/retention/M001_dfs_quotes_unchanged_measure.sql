-- M001 (read-only). Measures how much of the Odds API DFS quotes family a change-only rule would save; defines no deletion.
-- Measurement only for the quotes family (no deletion is defined for it yet): 09-slot DFS quotes identical in key, price
-- and multiplier to the same event's 06-slot quote.
SELECT count(*) AS dfs_quotes_total,
 count(*) FILTER (WHERE e.capture_slot = '09' AND EXISTS (
  SELECT 1 FROM sportsbook_quotes.odds_api_dfs_events e6
  JOIN sportsbook_quotes.odds_api_dfs_quotes q6 ON q6.archive_key = e6.archive_key
  WHERE e6.capture_date = e.capture_date AND e6.capture_slot = '06' AND e6.sport = e.sport AND e6.event_id = e.event_id
   AND (q6.provider_book, q6.market, q6.player_name, q6.side, q6.line, q6.price) = (q.provider_book, q.market, q.player_name, q.side, q.line, q.price)
   AND q6.multiplier IS NOT DISTINCT FROM q.multiplier)) AS dfs_quotes_09_unchanged_from_06,
 pg_size_pretty(pg_total_relation_size('sportsbook_quotes.odds_api_dfs_quotes')) AS dfs_quotes_size
FROM sportsbook_quotes.odds_api_dfs_quotes q JOIN sportsbook_quotes.odds_api_dfs_events e ON e.archive_key = q.archive_key;
