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
