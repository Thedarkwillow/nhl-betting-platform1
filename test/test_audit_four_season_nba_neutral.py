import importlib.util,unittest
from pathlib import Path
spec=importlib.util.spec_from_file_location("neutral",Path(__file__).resolve().parents[1]/"scripts/audit-four-season-nba-neutral.py")
m=importlib.util.module_from_spec(spec);spec.loader.exec_module(m)
class Neutral(unittest.TestCase):
    def fixture(self):
        rows=[{"game_id":"0022400001","season":2025,"season_type":"regular-season","season_id":"22024",
          "game_date":"2024-12-14","player_id":i+1,"player_name":"Example Player "+str(i),
          "team_abbreviation":t,"matchup":f"{t} @ {o}","wl":wl,"min":10,"pts":pts,
          **dict.fromkeys(("reb","ast","fg3m","stl","blk","tov"),0)}
          for i,(t,o,wl,pts) in enumerate([("ATL","MIL","L",20)]*5+[("MIL","ATL","W",22)]*5)]
        competition={"neutralSite":True,"date":"2024-12-15T00:00Z","status":{"type":{"completed":True}},
          "competitors":[{"team":{"abbreviation":"ATL"},"homeAway":"away","score":"100"},
                         {"team":{"abbreviation":"MIL"},"homeAway":"home","score":"110"}]}
        return rows,competition
    def test_explicit_neutral_final_and_points(self):
        rows,g=self.fixture()
        doc=lambda x:{"events":[{"id":"1","competitions":[x]}]}
        out=m.validate(rows,2025,doc(g))
        self.assertEqual(len(out),10);self.assertEqual({(r["home"],r["venue"]) for r in out},{(None,"neutral")})
        self.assertEqual(m.validate(rows,2025,doc({**g,"neutralSite":False})),[])
        bad={**rows[0],"pts":21};self.assertEqual(m.validate([bad]+rows[1:],2025,doc(g)),[])
        self.assertEqual(m.validate(rows,2025,{"events":[{"id":"1","competitions":[g,g]}]}),[])
if __name__=="__main__":unittest.main()
