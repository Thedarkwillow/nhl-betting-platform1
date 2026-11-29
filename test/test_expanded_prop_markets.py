import unittest,runpy
from pathlib import Path
S=Path(__file__).resolve().parents[1]/"scripts"
LOC=runpy.run_path(str(S/"nba-shot-position-features.py"))
AUX=runpy.run_path(str(S/"verified-auxiliary-prop-features.py"))
MODEL=runpy.run_path(str(S/"nba-nfl-expanded-market-models.py"))

class Inputs(unittest.TestCase):
    def test_exact_role_requires_explicit_designation_and_independent_broad_agreement(self):
        f=LOC["explicit_position"]
        self.assertEqual(f({"position":"G"},{"starter":True,"athlete_position_abbreviation":"SG"}),"SG")
        self.assertIsNone(f({"position":"G"},{"starter":True,"athlete_position_abbreviation":"G"}))
        self.assertIsNone(f({"position":"G"},{"starter":True,"athlete_position_abbreviation":"PF"}))
        self.assertIsNone(f({"position":"C"},{"starter":False,"athlete_position_abbreviation":"C"}))

    def test_shot_chart_requires_exact_full_box_identity_and_accounting(self):
        raw=dict(period_number=1,clock_display_value="10:15",type_id=6,coordinate_x=42,coordinate_y=0,score_value=2,scoring_play=True)
        total=dict(field_goals_attempted=1,field_goals_made=1,three_pointers_made=0,points=2,free_throws_made=0)
        self.assertEqual(LOC["reconciled_chart"]([raw],total),dict(rimAttempts=1,rimMakes=1))
        self.assertIsNone(LOC["reconciled_chart"]([raw],{**total,"field_goals_attempted":2}))
        self.assertIsNone(LOC["reconciled_chart"]([{**raw,"coordinate_x":-100}],total))
        self.assertIsNone(LOC["reconciled_chart"]([raw,raw],{**total,"field_goals_attempted":2}))

    def test_snap_counts_cannot_be_routes(self):
        s=dict(sport="NFL",playerId="00-0000001",eventId="2026_05_CHI_LAR",team="CHI",opponent="LAR",period="full_game",eventAt="2026-10-01T19:00:00Z")
        r=dict(**s,metric="observed_routes_run",coverage="complete_exact_period",routes=25,teamDropbacks=30,receipt="a"*64,
               sourceAt="2026-10-02T01:00:00Z",capturedAt="2026-10-02T01:01:00Z",firstCommittedAt="2026-10-02T02:00:00Z")
        t=AUX["timestamp"](r["firstCommittedAt"])
        verified={r["receipt"]:t}
        check=lambda x:AUX["route_count"](s,[x],t+1,verified)
        self.assertEqual(check(r)["routes"],25)
        self.assertIsNone(check({**r,"metric":"on_field_dropbacks"}))
        self.assertIsNone(check({**r,"period":"first_half"}))
        self.assertIsNone(check({**r,"routes":31}))
        self.assertIsNone(AUX["route_count"](s,[r],t+1,{}))

    def test_quote_price_delta_only_at_same_threshold_and_receipt_not_self_attested(self):
        target=dict(sport="NBA",playerId="p",eventId="g",team="SAS",opponent="ATL",period="full_game",source="site",book="book",
                    market="rebounds",variant="standard",eventAt="2026-11-29T21:00:00Z",line=6.5)
        r=dict(**target,sourceAt="2026-11-29T19:00:00Z",capturedAt="2026-11-29T19:01:00Z",firstCommittedAt="2026-11-29T19:02:00Z",
               receipt="a"*64,overOdds=-105,underOdds=-115,twoSidedExactThreshold=True)
        second={**r,"sourceAt":"2026-11-29T20:00:00Z","capturedAt":"2026-11-29T20:01:00Z","firstCommittedAt":"2026-11-29T20:02:00Z","receipt":"b"*64,"overOdds":-125}
        a={x["receipt"]:AUX["timestamp"](x["firstCommittedAt"]) for x in (r,second)}
        c=AUX["timestamp"]("2026-11-29T20:15:00Z")
        run=lambda x,y:AUX["odds_movement"](target,[x,y],c,a)
        self.assertIsNone(run({**r,"receipt":"c"*64},second))
        self.assertIsNone(run(r,{**second,"book":"elsewhere"}))
        self.assertIsNone(run(r,{**second,"twoSidedExactThreshold":False}))
        self.assertGreater(run(r,second)["sameLineNoVigHigherDelta"],0)
        step=run({**r,"line":5.5},second)
        self.assertEqual(step["lineDelta"],1)
        self.assertIsNone(step["sameLineNoVigHigherDelta"])

    def test_freeze_requires_cutoff_and_refuses_other_period(self):
        self.assertIsNone(MODEL["frozen_features"]({"start":4_000_000,"period":"half_1"},[],{}, {},0))

class ProfileFeatures(unittest.TestCase):
    def test_two_point_makes_are_derived_only_from_reconciled_shooting_totals(self):
        f=MODEL["PROFILE"]["box_markets"]
        support=dict(fgm=9,fga=16,tpm=2,tpa=4,ftm=4,fta=6,fouls=3)
        self.assertEqual(f(support),dict(twoPointersMade=7,twoPointersAttempted=12,fieldGoalsMade=9,
                        fieldGoalsAttempted=16,threePointersAttempted=4,freeThrowsMade=4,
                        freeThrowsAttempted=6,personalFouls=3))
        self.assertEqual(f(None),{})
        self.assertEqual(f(dict(support,tpa=11)),{})

    def test_whole_line_retrospective_counts_and_venue_use_only_known_full_games(self):
        m="twoPointersMade"
        start=90_000_000
        target=dict(sport="NBA",eventId="target",playerId="p",team="ORL",opponent="DET",
                    period="full_game",market=m,line=7,season=2026,home=True,start=start)
        rows=[dict(sport="NBA",id="p",event=f"g{i}",team="ORL",opp="DET" if i<2 else "BOS",
                   season=2026,start=i+1,known=i+10,zone=None,volume=None,fga=None,fta=None,home=i%2==0,
                   values={m:v}) for i,v in enumerate([7,8,7,6,8,5,7,9])]
        f=MODEL["frozen_features"](target,rows+[{**rows[-1],"event":"future","known":start}],{}, {},start-900_000)
        split=f["retrospectiveLineSplits"]
        self.assertEqual(split["season"],dict(over=3,under=2,equal=3,games=8,overRateAmongDecided=.6))
        self.assertEqual(split["headToHead"]["games"],2)
        self.assertEqual(split["venueSeason"]["games"],4)
        self.assertIsNone(MODEL["frozen_features"](dict(target,period="first_half"),rows,{}, {},start-900_000))

    def test_position_defense_retains_season_and_recent_windows(self):
        m="twoPointersMade"
        target=dict(id="p",start=100,event="current",opp="DET")
        rows=[dict(id="other",start=i,event=f"{team}{i}",opp=team,season=2026,
                   values={m:8 if team=="DET" and i>5 else 4})
              for team in ("DET","BOS","NYK","ATL","DAL","SEA") for i in range(1,11)]
        excluded=[dict(rows[0],id="p",values={m:100}),dict(rows[0],start=101,values={m:100}),
                  dict(rows[0],season=2025,values={m:100}),dict(rows[0],event="current",values={m:100})]
        index={("exact","PF"):rows+excluded}
        f=MODEL["PROFILE"]["exact_defense_windows"]
        self.assertEqual(f(target,m,2026,"PF",index),
                         dict(profileDefenseSeasonGap=2,profileDefenseLast10Gap=2,profileDefenseLast5Gap=4))
        self.assertEqual(f(target,m,2026,"F",index),{})

class TeamNotes(unittest.TestCase):
    def test_evidence_requires_exact_event_schedule_staff_starter_and_no_role_conflict(self):
        m=MODEL["ROLES"]
        games=m["roles"]()
        self.assertEqual(len(games),39)
        g=next(iter(games.values()))
        team,opp=g["team"],g["opponent"]
        side="home" if g["home"] else "away"
        other="away" if g["home"] else "home"
        n=dict(side=side,position="G"); e=dict(starter=True)
        s={"game_date":g["date"],side+"_pts":g["score"],other+"_pts":g["opponentScore"]}
        check=lambda n,e,s,previous=None:m["match"](g,g["positions"]["SG"],(team,opp),n,e,s,previous)
        self.assertEqual(check(n,e,s),("SG",g["after"]))
        self.assertIsNone(check(n,dict(starter=False),s))
        self.assertIsNone(check(dict(n,position="F"),e,s))
        self.assertIsNone(check(n,e,dict(s,game_date="2025-12-31")))
        self.assertIsNone(check(n,e,s,"PG"))

    def test_stable_role_never_uses_notes_not_yet_available(self):
        rows=[dict(exact="SG",exactAfter=100)]*3
        self.assertIsNone(MODEL["stable"](rows,"exact",100))
        self.assertEqual(MODEL["stable"](rows,"exact",101),"SG")

    def test_nfl_integer_target_line_counts_exact_equality_not_a_loss(self):
        market="receiving_targets"
        target=dict(sport="NFL",eventId="target",playerId="p",team="IND",opponent="NYG",season=2026,
                    period="full_game",market=market,line=3,start=8_000_000)
        rows=[dict(sport="NFL",id="p",event=str(i),team="IND",opp="NYG",season=2026,start=i,known=i+10,
                   zone=None,volume=20,fga=None,fta=None,values={"targets":v}) for i,v in enumerate([2,3,4,3,2,3,5,1])]
        result=MODEL["frozen_features"](target,rows,{}, {},7_000_000)["retrospectiveLineSplits"]["season"]
        self.assertEqual(result,dict(over=2,under=3,equal=3,games=8,overRateAmongDecided=.4))
