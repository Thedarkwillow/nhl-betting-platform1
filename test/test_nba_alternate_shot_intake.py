import unittest,importlib.util,pathlib
spec=importlib.util.spec_from_file_location("alt",pathlib.Path(__file__).resolve().parents[1]/"scripts/nba-alternate-shot-intake.py")
alt=importlib.util.module_from_spec(spec);spec.loader.exec_module(alt)
class TestAlternate(unittest.TestCase):
 def test_zone_frame(self):
  self.assertEqual(alt.zone(-41,0,2),0)
  self.assertEqual(alt.zone(30,2,2),1)
  self.assertEqual(alt.zone(-24,15,2),2)
  self.assertEqual(alt.zone(40,23,3),3)
  self.assertEqual(alt.zone(-16,0,3),4)
  with self.assertRaises(ValueError):alt.zone(0,0,2)
 def test_exact_counts(self):
  g="0022600001";date="2026-11-29";at="2026-11-30T00:00:00Z"
  final={"gameId":22600001,"startAt":"2026-11-29T20:00:00Z","rows":[]}
  box=[];players=[];shots=[]
  game={"season":2027,"match_confidence":1,"match_method":"both","nba_game_id":g,"espn_game_id":11,"game_date":date,"home_espn_team_id":1,"away_espn_team_id":2,"nba_home_team_id":10,"nba_away_team_id":20}
  for i in range(10):
   side=i<5;t="BOS" if side else "NYK";o="NYK" if side else "BOS";p=100+i;e=200+i;n="Player"+str(i);tid=1 if side else 2
   final["rows"].append(dict(playerId=p,team=t,opponent=o,player=n,gameDate=date,home=side,points=2,threePointersMade=0,appeared=True,officialGameFinalVerified=True,identityVerified=True))
   box.append(dict(season=2027,season_type="regular-season",game_id=g,player_id=p,player_name=n,team_abbreviation=t,game_date=date,team_id=tid*10,pts=2,fg3m=0,fga=1,fgm=1,fg3a=0,ftm=0))
   players.append(dict(season=2027,match_confidence=1,espn_full_name=n,nba_player_name=n,espn_athlete_id=str(e),espn_team_id=tid,nba_player_id=str(p)))
   shots.append(dict(season=2027,game_id=11,score_value=2,scoring_play=True,type_text="Layup",athlete_id_1=e,athlete_name_1=n,team_id=tid,team_abbrev=t,coordinate_x=41,coordinate_y=0,period_number=1,clock_display_value="1:00",type_id=1))
  args=(players,[game],box,[(final,"a"*64)],at)
  result,excluded=alt.reconcile(shots,*args)
  self.assertEqual(len(result),1);self.assertEqual(excluded,{})
  self.assertEqual(result[0]["rows"][0]["zones"][0],[1,1])
  self.assertEqual(alt.reconcile(shots[:-1],*args)[1],{"shot_box_totals":1})
  self.assertEqual(alt.reconcile(shots+[shots[0]],*args)[1],{"ambiguous_duplicate_shot":1})
if __name__=="__main__":unittest.main()
