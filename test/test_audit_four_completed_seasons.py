import importlib.util, unittest
from pathlib import Path
spec=importlib.util.spec_from_file_location("history",Path(__file__).resolve().parents[1]/"scripts/audit-four-completed-seasons.py")
m=importlib.util.module_from_spec(spec)
spec.loader.exec_module(m)
class HockeyHistory(unittest.TestCase):
    def input(self):
        return [dict(game_id=2022020001,game_date="2022-11-12",season=20222023,
          player_id=i+1,team_abbrev=team,home_away=side,toi="01:00",points=0)
          for i,(team,side) in enumerate([("NJD","home")]*6+[("WSH","away")]*6)]
    def test_requires_appeared_and_regular(self):
        rows=self.input()
        r=m.nhl(rows+[dict(rows[0],player_id=500,toi="00:00"),dict(rows[0],game_id=2022030001)],2023)
        self.assertEqual((r["regularGames"],r["playerAppearances"],r["zeroToiNotAppearances"]),(1,12,1))
        self.assertEqual(r["fieldsByAppearance"]["points"],12)
        self.assertNotIn("saves",r["fieldsByAppearance"])
    def test_inconsistent_identity_or_club_excluded(self):
        rows=self.input()
        self.assertEqual(m.nhl(rows+[rows[0]],2023)["regularGames"],0)
        self.assertEqual(m.nhl(rows[:6],2023)["regularGames"],0)
        self.assertEqual(m.nhl(rows+[dict(rows[0],player_id=500,toi=None)],2023)["regularGames"],0)
if __name__=="__main__":unittest.main()
