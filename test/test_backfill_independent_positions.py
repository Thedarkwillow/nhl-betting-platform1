import runpy
import unittest
from pathlib import Path
f=runpy.run_path(str(Path(__file__).resolve().parents[1]/"scripts/backfill-independent-positions.py"))

class Roles(unittest.TestCase):
    def test_nhl_role_requires_same_box_game_team_player_and_shots(self):
        start="2026-11-11T00:00:00Z"
        old={"event":{"namespace":"nhl:official","eventId":"2026020100","startAt":start,"completed":True,"teams":[{"abbr":"BOS"},{"abbr":"CHI"}]},
             "rows":[{"playerId":1,"team":"BOS","appeared":True,"stats":{"sog":3,"points":2}}]}
        box={"id":2026020100,"startTimeUTC":start,"gameState":"OFF","homeTeam":{"abbrev":"BOS"},"awayTeam":{"abbrev":"CHI"},
             "playerByGameStats":{"homeTeam":{"forwards":[{"playerId":1,"position":"L","sog":3,"points":1}],"defense":[]},"awayTeam":{"forwards":[],"defense":[]}}}
        row=f["nhl_game"](old,box)[0]
        self.assertEqual(row["role"],"L")
        self.assertEqual(row["values"],{"sog":3})
        self.assertEqual(row["opponent"],"CHI")
        with self.assertRaisesRegex(ValueError,"scope"):
            f["nhl_game"](old,{**box,"gameState":"LIVE"})

    def test_nfl_snap_join_refuses_role_conflict_or_ambiguous_identity(self):
        t="2026-11-11T00:00:00Z"
        g={"gameId":"g","week":2,"home":"CHI","away":"BOS","startAt":t,"completedScoreObserved":True}
        p={"gameId":"g","week":2,"team":"CHI","opponent":"BOS","gameStartAt":t,"playerId":"nfl1","stats":{"receiving_yards":30,"receptions":3}}
        doc={"kind":"nflverse_public_native_history_v1","season":2026,"games":[g],"playerRows":[p]}
        roles={"nativeDigest":f["NATIVE"],"groups":[["nfl1","CHI","WR",[2]]]}
        header="game_id,season,game_type,week,pfr_player_id,position,team,opponent,offense_snaps,st_snaps\n"
        one="g,2026,REG,2,pfr1,WR,CHI,BOS,28,3\n"
        keys=b"pfr_id,gsis_id\npfr1,nfl1\n"
        run=lambda s=one,k=keys:f["nfl"](doc,roles,(header+s).encode(),k)[0]
        self.assertEqual(run()[0]["offenseSnaps"],28)
        self.assertEqual(run()[0]["values"]["receiving_yards"],30)
        self.assertFalse(run(one.replace(",WR,",",TE,")))
        self.assertFalse(run(one,keys+b"pfr1,nfl2\n"))
        self.assertFalse(run(one+one))

    def test_expanded_nhl_reconciles_defense_without_inventing_retained_stats(self):
        eid="2026020100"
        start="2026-11-11T00:00:00Z"
        event={"namespace":"nhl:official","eventId":eid,"startAt":start,"completed":True,"teams":[{"abbr":"BOS"},{"abbr":"CHI"}]}
        current={"playerId":1,"position":"D","sog":3,"blockedShots":2,"toi":"18:20"}
        box={"id":int(eid),"startTimeUTC":start,"gameDate":"2026-11-11","gameType":2,"gameState":"OFF",
             "homeTeam":{"abbrev":"BOS"},"awayTeam":{"abbrev":"CHI"},
             "playerByGameStats":{"homeTeam":{"forwards":[],"defense":[current]},"awayTeam":{"forwards":[],"defense":[]}}}
        proof={"playerId":1,"gameId":int(eid),"gamesPlayed":1,"shots":3,"gameDate":"2026-11-11","teamAbbrev":"BOS",
               "opponentTeamAbbrev":"CHI","homeRoad":"H","positionCode":"D"}
        summary=f["nhl_stat_report"]({"total":1,"data":[proof]},eid,{"sog":"shots"})
        run=lambda rows=(),s=summary:f["nhl_extended"]({"event":event,"rows":rows},box,s,{})
        self.assertEqual(run()[0]["values"],{"sog":3})
        self.assertFalse(run([{"playerId":1,"team":"BOS","appeared":True,"stats":{"sog":2}}]))
        self.assertFalse(run(s={"1":({**proof,"opponentTeamAbbrev":"CAR"},{"sog":3})}))
        with self.assertRaisesRegex(ValueError,"incomplete"):
            f["nhl_stat_report"]({"total":2,"data":[proof]},eid,{"sog":"shots"})

    def test_selection_balances_games_and_can_target_exact_opponent(self):
        def game(a,b):return [({"event":{"teams":[{"abbr":a},{"abbr":b}]}},None)]
        queue={"1":game("A","C"),"2":game("A","B"),"3":game("D","E"),"4":game("D","E")}
        self.assertEqual(f["balanced_nhl_ids"](queue,2),["4","2"])
        self.assertEqual(f["balanced_nhl_ids"](queue,1,"C"),["1"])
        with self.assertRaisesRegex(ValueError,"not_in_archive"):
            f["balanced_nhl_ids"](queue,1,"X")

    def test_expanded_nfl_kicker_requires_special_teams_appearance(self):
        t="2026-11-11T00:00:00Z"
        g={"gameId":"g","week":2,"home":"CHI","away":"BOS","startAt":t,"completedScoreObserved":True}
        p={"gameId":"g","week":2,"team":"CHI","opponent":"BOS","gameStartAt":t,"playerId":"nfl1",
           "stats":{"fg_made":2,"fg_att":3,"pat_made":3,"pat_att":3,"passing_yards":0}}
        doc={"kind":"nflverse_public_native_history_v1","season":2026,"games":[g],"playerRows":[p]}
        roles={"nativeDigest":f["NATIVE"],"groups":[["nfl1","CHI","K",[2]]]}
        header="game_id,season,game_type,week,pfr_player_id,position,team,opponent,offense_snaps,st_snaps\n"
        run=lambda n:f["nfl"](doc,roles,(header+f"g,2026,REG,2,pfr1,K,CHI,BOS,0,{n}\n").encode(),
                            b"pfr_id,gsis_id\npfr1,nfl1\n",expanded=True)[0]
        self.assertEqual(run(5)[0]["values"]["kicking_points"],9)
        self.assertNotIn("passing_yards",run(5)[0]["values"])
        self.assertFalse(run(0))

    def test_nhl_archive_versions_preserve_all_known_metric_values(self):
        def version(value):
            return {"rows":[{"playerId":1,"team":"BOS","appeared":True,"stats":{"sog":value}}]}
        known=f["retained_nhl_metrics"]([(version(2),"a"),(version(3),"b")])
        self.assertEqual(known[("1","BOS","sog")]-{3},{2})
