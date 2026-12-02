import runpy, unittest
from pathlib import Path
D=runpy.run_path(str(Path(__file__).resolve().parents[1]/"scripts/independent-nfl-fantasy-history.py"))
class FantasyComponents(unittest.TestCase):
    def setUp(self):
        self.native=dict(attempts=10,carries=2,targets=0,receptions=0,passing_yards=100,rushing_yards=-5,receiving_yards=0,passing_tds=1,rushing_tds=0,receiving_tds=0,passing_interceptions=1)
        self.extra=dict(sack_fumbles_lost=1,rushing_fumbles_lost=0,receiving_fumbles_lost=0,fumbles_lost_total=1,passing_2pt_conversions=1,rushing_2pt_conversions=0,receiving_2pt_conversions=0,fumble_recovery_tds=0,special_teams_tds=0,def_tds=0)
        self.g=dict(gameId="2026_12_DAL_SEA",completedScoreObserved=True,week=12,home="SEA",away="DAL",startAt="2026-11-22T20:00:00Z")
        self.p=dict(gameId=self.g["gameId"],playerId="00-0031234",team="SEA",opponent="DAL",week=12,gameStartAt=self.g["startAt"],stats=self.native)
        self.doc=dict(season=2026,games=[self.g],playerRows=[self.p])
        self.w=dict(season=2026,season_type="REG",week=12,player_id=self.p["playerId"],team="SEA",opponent_team="DAL",position="QB",**self.native,**self.extra)
    def test_offense(self):
        rows,groups,_=D["derive"]([self.w],self.doc)
        self.assertEqual(rows[0]["value"],750)
        self.assertEqual(groups,[[self.p["playerId"],"SEA","QB",[12]]])
    def test_missing_ambiguous_and_conflicting(self):
        for w in [dict(self.w,fumbles_lost_total=None),dict(self.w,special_teams_tds=1),dict(self.w,passing_yards=99),dict(self.w,game_id="wrong")]:
            self.assertFalse(D["derive"]([w],self.doc)[0])
        self.assertFalse(D["derive"]([self.w,self.w],self.doc)[0])
    def test_kicker(self):
        n=dict(fg_made=3,fg_att=4,pat_made=2,pat_att=3)
        self.p["stats"]=n
        w=dict(season=2026,season_type="REG",week=12,player_id=self.p["playerId"],team="SEA",opponent_team="DAL",position="K",**n,fg_made_0_19=0,fg_made_20_29=0,fg_made_30_39=1,fg_made_40_49=1,fg_made_50_59=1,fg_made_60_=0,fg_missed=1,fg_blocked=0,pat_missed=1,pat_blocked=0)
        self.assertEqual(D["derive"]([w],self.doc)[0][0]["value"],1200)
        self.assertFalse(D["derive"]([dict(w,fg_blocked=1)],self.doc)[0])
if __name__=="__main__":unittest.main()
