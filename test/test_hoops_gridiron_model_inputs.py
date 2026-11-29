import runpy
import unittest
from pathlib import Path

S=Path(__file__).resolve().parents[1]/"scripts"
NBA=runpy.run_path(str(S/"nba-points-feature-challenger.py"))
NFL=runpy.run_path(str(S/"nfl-receptions-feature-challenger.py"))

class ResearchInputs(unittest.TestCase):
    def test_attempt_crosscheck_and_unsupported_stats_remain_missing(self):
        n={"minutes":"23:30"}
        e={"minutes":24}
        values=dict(fouls=1,fgm=6,fga=11,tpm=2,tpa=6,ftm=2,fta=4)
        for field,(a,b) in NBA["FIELDS"].items():n[a]=e[b]=values[field]
        self.assertEqual(NBA["supporting"](n,e,16)["minutes"],23.5)
        self.assertIsNone(NBA["supporting"](n,e,14))
        e["field_goals_attempted"]=12
        self.assertIsNone(NBA["supporting"](n,e,16))

    def test_nba_frozen_cutoff_excludes_late_source_and_target(self):
        tgt=dict(start=200,game="target",id="id",team="LAL",opp="BOS")
        row=lambda i:dict(start=i+1,known=30,game=f"g{i}",id="id",team="LAL",opp="BOS",
                          points=2,role="G",volume=None,teamScore=99)
        eligible=[row(i) for i in range(12)]
        self.assertIsNone(NBA["pregame_features"](tgt,2.5,eligible,30))
        f=NBA["pregame_features"](tgt,2.5,eligible,31)
        self.assertEqual(f["h2hGap"],-.5)
        poison={**row(1),"points":10000,"known":31,"game":"g16"}
        self.assertEqual(f,NBA["pregame_features"](tgt,2.5,eligible+[poison,{**poison,"known":30,"game":"target"}],31))

    def test_nfl_player_is_excluded_from_opponent_defense_feature(self):
        own=[dict(team="LAR",opp="TEN",rec=1,targets=2,red=0,zones={},teamTargets=10,teamRed=3,role="TE")]*5
        team=[dict(dp=29,run=21)]*5
        other=[dict(rows=[dict(id="mine",role="TE",rec=2000,targets=2000),dict(id="other",role="TE",rec=4,targets=6)])]*5
        f=NFL["make_features"]("mine","LAR","TEN",.5,own,team,other)
        self.assertEqual((f["teamAllowance"],f["roleAllowance"],f["share"]),(4,4,.2))

    def test_nfl_period_and_capture_do_not_substitute(self):
        d=dict(kind="independent_nfl_receptions_detail_v1",season="2026",sourceDigest="a"*64,observedAt="2026-11-01T00:00:00Z",teamRows=[])
        c=NFL["clock"](d["observedAt"])
        t=dict(period="1st half",game="today",id="p",team="BOS",opp="SEA",start=c+2)
        self.assertIsNone(NFL["pregame_features"](d,t,.5,c))
        self.assertIsNone(NFL["pregame_features"](d,t,.5,c+1))
        with self.assertRaises(ValueError):NFL["unpack"](d,"made up period")
