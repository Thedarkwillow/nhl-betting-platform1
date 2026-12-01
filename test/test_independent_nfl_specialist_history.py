import importlib.util,unittest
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
if __name__=="__main__":unittest.main()
