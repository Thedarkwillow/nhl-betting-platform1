import runpy,unittest
from pathlib import Path

H=runpy.run_path(str(Path(__file__).resolve().parents[1]/"scripts/nhl-role-usage-challenger.py"))

class Scope(unittest.TestCase):
    def rows(self):
        b=dict(teamAbbrev="BOS",opponentTeamAbbrev="VAN",gamesPlayed=1,gameDate="2026-11-28",homeRoad="H",positionCode="L")
        return [{**b,"shots":2,"goals":1,"assists":0,"points":1,"ppPoints":1,"timeOnIcePerGame":810},
                {**b,"hits":0,"blockedShots":5,"totalShotAttempts":4,"missedShots":1,"shotAttemptsBlocked":1,"timeOnIcePerGame":810},
                {**b,"timeOnIce":810,"ppTimeOnIce":80},
                {**b,"ppPoints":1,"ppTimeOnIce":80}]

    def test_shot_attempts_and_pp_minutes_require_distinct_exact_sources(self):
        r=self.rows()
        a=H["linked_skater"](r,"BOS","VAN")
        self.assertEqual((a["shotAttempts"],a["blocks"],a["role"],a["pp"]),(4,5,"L",80))
        r[1]["shotAttemptsBlocked"]=5
        self.assertIsNone(H["linked_skater"](r,"BOS","VAN"))
        r=self.rows();r[3]["ppTimeOnIce"]=81
        self.assertIsNone(H["linked_skater"](r,"BOS","VAN"))
        r=self.rows();r[3]["positionCode"]="R"
        self.assertIsNone(H["linked_skater"](r,"BOS","VAN"))

    def test_position_excludes_subject_from_defense_and_refuses_tiny_sample(self):
        x=dict(team="VAN",opp="BOS",id=11,role="L",toi=800,pp=30,shotsOnGoal=2,shotAttempts=3)
        p=dict(id=222,role="L",shotsOnGoal=3)
        de=dict(sog=27,attempts=48,players=[dict(p,id=11,shotsOnGoal=10),p])
        fn=lambda n:H["prior_features"](x,"shotsOnGoal",1.5,[x]*5,[de]*n)
        self.assertIsNone(fn(4)["positionAllowed"])
        self.assertEqual(fn(5)["positionAllowed"],3)
        self.assertIsNone(H["prior_features"](x,"shotsOnGoal",1.5,[x]*4,[de]*5))

    def test_batch_abstains_when_league_response_exceeds_limit(self):
        f=lambda _:b'{"data":[],"total":1}'
        with self.assertRaisesRegex(ValueError,"incomplete"):H["read_reports"]([1],f)

    def test_nhl_quotes_have_same_market_guard(self):
        self.assertIsNone(H["AUX"]({"sport":"NHL","line":1.5},[],0,{}))
