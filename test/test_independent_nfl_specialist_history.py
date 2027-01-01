import importlib.util,tempfile,unittest
from unittest import mock
from pathlib import Path
p=Path(__file__).resolve().parents[1]/"scripts/independent-nfl-specialist-history.py"
spec=importlib.util.spec_from_file_location("specialist",p)
m=importlib.util.module_from_spec(spec);spec.loader.exec_module(m)
class TestSpecialist(unittest.TestCase):
    def test_reconcile(self):
        game="2026_01_BUF_NYJ";pid="00-0000001";receiver="00-0000002"
        doc={"games":[{"gameId":game,"completedScoreObserved":True,"home":"BUF","away":"NYJ","startAt":"2026-09-09T00:00:00Z"}],"playerRows":[{"gameId":game,"playerId":pid,"team":"BUF","opponent":"NYJ","stats":{"completions":2,"passing_yards":20}},{"gameId":game,"playerId":receiver,"team":"BUF","opponent":"NYJ","stats":{"receptions":2,"receiving_yards":20}}]}
        p={"game_id":game,"season_type":"REG","play_type":"pass","two_point_attempt":0,"complete_pass":1,"passer_player_id":pid,"receiver_player_id":receiver,"posteam":"BUF"}
        plays=[dict(p,play_id=1,passing_yards=8,receiving_yards=8),dict(p,play_id=2,passing_yards=12,receiving_yards=12)]
        rows,rejected,bad=m.derive(plays,doc);self.assertEqual(len(rows),2);self.assertEqual({r["value"] for r in rows},{12})
        self.assertEqual(m.derive(plays[:1],doc)[0],[])
        self.assertEqual(m.derive(plays+plays[:1],doc)[0],[])
    def test_q1_separate_and_reconciled(self):
        game="2026_01_BUF_NYJ";pid="00-0000001"
        doc={"games":[{"gameId":game,"completedScoreObserved":True,"home":"BUF","away":"NYJ","startAt":"2026-09-09T00:00:00Z"}],"playerRows":[{"gameId":game,"playerId":pid,"team":"BUF","opponent":"NYJ","stats":{"carries":2,"rushing_yards":20}}]}
        p={"game_id":game,"season_type":"REG","play_type":"run","two_point_attempt":0,"rush_attempt":1,"rusher_player_id":pid,"posteam":"BUF"}
        plays=[dict(p,play_id=1,qtr=1,rushing_yards=8),dict(p,play_id=2,qtr=2,rushing_yards=12)]
        rows,_,_=m.derive(plays,doc)
        self.assertEqual({r["market"]:r["value"] for r in rows},{"rush_longest":12,"rushing_yards_q1":8})
        self.assertEqual(m.derive(plays[:1],doc)[0],[])
        self.assertEqual(len(m.derive([plays[0],dict(plays[1],qtr=None)],doc)[0]),1)
    def test_defense_requires_reconciled_positive_action(self):
        g="2026_01_BUF_NYJ";pid="00-0000001"
        doc={"season":2026,"games":[{"gameId":g,"week":1,"completedScoreObserved":True,"home":"BUF","away":"NYJ","startAt":"2026-09-09T00:00:00Z"}],"playerRows":[{"gameId":g,"playerId":pid,"team":"BUF","opponent":"NYJ"}]}
        w={"season":2026,"season_type":"REG","week":1,"player_id":pid,"team":"BUF","opponent_team":"NYJ","def_tackles_solo":1,"def_interceptions":0}
        play={"game_id":g,"play_id":1,"season_type":"REG","two_point_attempt":0,"defteam":"BUF","solo_tackle":1,"solo_tackle_1_player_id":pid}
        r,c=m.derive_defense([play],[w],doc);self.assertEqual({x["market"]:x["value"] for x in r},{"solo_tackles":1,"defensive_interceptions":0})
        self.assertEqual(m.derive_defense([play],[dict(w,def_tackles_solo=2)],doc)[0],[])
        self.assertEqual(m.derive_defense([], [w],doc)[0],[])
class TestPostseason(unittest.TestCase):
    def test_parts_never_mix(self):
        rows=[{"play_id":1,"season_type":"REG"},{"play_id":2,"season_type":"POST"},{"play_id":3}]
        self.assertEqual([(r["play_id"],r["season_type"]) for r in m.part(rows,"REG")],[(1,"REG")])
        self.assertEqual([(r["play_id"],r["season_type"]) for r in m.part(rows,"POST")],[(2,"REG")])
    def test_playoffs_get_their_own_folder(self):
        with mock.patch.object(m.NATIVE,"prior",return_value={"a":1}):
            with mock.patch.object(m.POST,"prior",return_value=None):self.assertEqual([x[0] for x in m.archives(2026)],["regular"])
            with mock.patch.object(m.POST,"prior",return_value={"b":1}):self.assertEqual(m.archives(2026)[1],("postseason",{"b":1},m.OUT/"postseason","POST"))
        with tempfile.TemporaryDirectory() as t:
            d=m.save({"x":1},Path(t)/"postseason");self.assertTrue((Path(t)/"postseason"/(d+".json")).exists())
if __name__=="__main__":unittest.main()
