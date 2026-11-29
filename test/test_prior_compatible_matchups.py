import runpy
import unittest
from pathlib import Path

S=Path(__file__).resolve().parents[1]/"scripts"
NBA=runpy.run_path(str(S/"backfill-nba-opponent-history.py"))
NHL=runpy.run_path(str(S/"backfill-nhl-prior-matchups.py"))

class PriorTests(unittest.TestCase):
    def test_reject_one_sided_schedule_or_shifted_kickoff(self):
        pair=("BOS","CHI")
        orig=(pair,"2025-11-01T19:00:00Z","a")
        clubs={pair[0]:{"1":orig},pair[1]:{}}
        self.assertEqual(NHL["prior_games"](clubs,[pair]),[])
        clubs["CHI"]["1"]=(pair,"2025-11-01T20:00:00Z","b")
        self.assertEqual(NHL["prior_games"](clubs,[pair]),[])
        clubs["CHI"]["1"]=(*orig[:2],"b")
        self.assertEqual(NHL["prior_games"](clubs,[pair]),[("1",*orig[:2],["a","b"])])

    def test_crosswalk_excludes_many_to_one(self):
        rows=[dict(nba=str(x),espn=str(y),season=2026,match_confidence=1) for x,y in ((1,2),(3,2),(4,5))]
        self.assertEqual(NBA["cross_index"](rows,"nba","espn"),{"4":"5"})

    def test_nba_combined_markets_require_each_independent_stat(self):
        n={"points":20,"rebounds_total":9,"assists":6}
        other={"points":20,"rebounds":10,"assists":6}
        self.assertEqual(NBA["joined_metrics"](n,other),{"points":20,"assists":6,"pa":26})

    def test_compatibility_requires_exact_teams_score_side_and_date(self):
        s={"game_date":"2026-01-01","home_wl":"W","away_wl":"L","home_pts":100,"away_pts":90,
           "home_team_id":1,"away_team_id":2,"home_team_abbreviation":"BOS","away_team_abbreviation":"CHI"}
        c={"game_date":"2026-01-01","nba_home_team_id":"1","nba_away_team_id":"2",
           "home_espn_team_id":31,"away_espn_team_id":32}
        e={"game_date":"2026-01-01","home_away":"home","team_id":31,"opponent_team_id":32,
           "team_score":100,"opponent_team_score":90}
        n={"side":"home","team_id":1}
        check=lambda fixture:NBA["verified_side"](n,fixture,s,c)
        self.assertEqual(check(e),("BOS","CHI"))
        self.assertIsNone(check({**e,"opponent_team_score":91}))
        self.assertIsNone(check({**e,"opponent_team_id":99}))
        self.assertIsNone(check({**e,"game_date":"2026-01-02"}))
