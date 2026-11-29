import importlib.util,unittest
from pathlib import Path
p=Path(__file__).resolve().parents[1]/"scripts/public-nfl-native-history.py"
s=importlib.util.spec_from_file_location("nfl",p);m=importlib.util.module_from_spec(s);s.loader.exec_module(m)
class NativeTest(unittest.TestCase):
    def test_exact_game_and_missing_stat(self):
        g=m.schedule([dict(season=2026,game_type="REG",game_id="2026_01_NYG_DAL",away_team="NYG",home_team="DAL",gameday="2026-09-13",gametime="13:00",week=1,away_score=10,home_score=20,espn=123)],2026)
        r=dict(season=2026,season_type="REG",player_id="00-0000001",team="DAL",opponent_team="NYG",week=1,passing_yards=100,receptions=None)
        self.assertEqual(m.history([r],g,2026,"2026-11-25T12:00:00Z")[0]["stats"],{"passing_yards":100})
        self.assertEqual(m.history([r,r],g,2026,"2026-11-25T12:00:00Z"),[])
        self.assertEqual(m.history([dict(r,game_id="wrong")],g,2026,"2026-11-25T12:00:00Z"),[])
    def test_roster_conflict_not_resolved(self):
        r=dict(season=2026,week=1,gsis_id="00-0000001",espn_id="123",team="DAL",full_name="Example Player")
        self.assertEqual(len(m.roster([r],2026)),1)
        self.assertEqual(m.roster([r,dict(r,espn_id="456")],2026),[])
    def test_cancelled_game_is_never_treated_as_played(self):
        finals={str(i):{"completedScoreObserved":True} for i in range(271)}
        rows=[{"gameId":k} for k in finals]
        g={**finals,"2022_17_BUF_CIN":{"completedScoreObserved":False}}
        self.assertTrue(m.complete_regular_history(g,rows,2022,2026))
        self.assertTrue(m.complete_regular_history(finals,rows,2022,2026))
        self.assertFalse(m.complete_regular_history(g,rows[:-1],2022,2026))
        self.assertFalse(m.complete_regular_history({**finals,"unexpected":{"completedScoreObserved":False}},rows,2022,2026))
        self.assertFalse(m.complete_regular_history({**finals,"2022_17_BUF_CIN":{"completedScoreObserved":True}},rows,2022,2026))
    def test_archive_quote_fields_not_verified_timestamps_or_player_props(self):
        g={"actual":{"completedScoreObserved":True},"upcoming":{"completedScoreObserved":False}}
        raw=[dict(season=2023,game_type="REG",game_id=k,home_moneyline=-110,away_moneyline=100,spread_line=1.5)
             for k in g]
        o=m.schedule_quote_availability(raw,g,2023)
        self.assertEqual(o["twoSidedMoneyline"],1)
        self.assertEqual(o["spreadLineWithBothPrices"],0)
        self.assertEqual(o["namedBookAndQuoteTimeVerified"],0)
        self.assertEqual(o["originalPlayerProps"],0)
if __name__=="__main__":unittest.main()
