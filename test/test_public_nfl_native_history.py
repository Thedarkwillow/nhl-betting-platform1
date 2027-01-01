import importlib.util,json,sys,tempfile,types,unittest
from datetime import datetime,timezone
from unittest.mock import patch
from pathlib import Path
p=Path(__file__).resolve().parents[1]/"scripts/public-nfl-native-history.py"
s=importlib.util.spec_from_file_location("nfl",p);m=importlib.util.module_from_spec(s);s.loader.exec_module(m)
class NativeTest(unittest.TestCase):
    def test_active_source_reports_due_schedule_and_weekly_stat_gaps_separately(self):
        def game(id,home,away,score,day):
            return dict(gameId=id,season=2026,week=16,home=home,away=away,startAt=day,completedScoreObserved=score)
        games={g['gameId']:g for g in [game('a','CHI','GB',False,'2026-12-25T18:00:00Z'),game('b','DEN','BUF',True,'2026-12-25T21:30:00Z'),game('c','SEA','LAR',True,'2026-12-26T01:15:00Z'),game('d','IND','CIN',False,'2026-12-26T21:30:00Z')]}
        def row(team,opp,id):return dict(season=2026,season_type='REG',week=16,team=team,opponent_team=opp,game_id=id,player_id='00-0000001',passing_yards=5)
        weekly=[row('CHI','GB','a'),row('DEN','BUF','wrong'),row('SEA','LAR','c')]
        accepted=m.history(weekly,games,2026,'2026-12-26T08:30:00Z')
        evidence=m.active_readiness(games,weekly,accepted,2026,'2026-12-26T08:30:00Z')
        self.assertEqual(evidence['dueGames'],3)
        self.assertEqual(evidence['missingScheduleScore'],1)
        self.assertEqual(evidence['missingScheduleScoreWithExactWeeklyRows'],1)
        self.assertEqual(evidence['scoreObservedNoAcceptedPlayerRows'],1)
        self.assertEqual(evidence['scoreObservedWithAcceptedPlayerRows'],1)
        self.assertEqual(evidence['byUtcStartDate']['2026-12-25']['scoreObservedNoAcceptedPlayerRows'],1)
        self.assertEqual(set(evidence['byUtcStartDate']),{'2026-12-25','2026-12-26'})
    def test_active_history_cannot_supersede_missing_prior_final_or_player_stat(self):
        game=dict(gameId='a',season=2026,week=16,home='CHI',away='GB',startAt='2026-12-25T18:00:00Z',completedScoreObserved=True)
        row=dict(gameId='a',playerId='00-0000001',team='CHI',opponent='GB',gameStartAt=game['startAt'],stats={'passing_yards':5,'attempts':2})
        prior=dict(games=[game],playerRows=[row])
        self.assertEqual(m.prior_regression(prior,{'a':game},[dict(row,stats={'passing_yards':7,'attempts':2})]),{})
        self.assertEqual(m.prior_regression(prior,{},[]),{'priorFinalMissingOrUnverified':1,'priorPlayerGameMissing':1})
        self.assertEqual(m.prior_regression(prior,{'a':game},[dict(row,stats={'passing_yards':7})]),{'priorPlayerMarketMissing':1})
        self.assertEqual(m.prior_regression(prior,{'a':dict(game,startAt='2026-12-25T18:01:00Z')},[row]),{'priorFinalIdentityConflict':1})
        self.assertEqual(m.prior_regression(prior,{'a':game},[dict(row,team='GB',opponent='CHI')]),{'priorPlayerIdentityConflict':1})
    def test_main_refuses_partial_active_snapshot_without_replacing_prior_digest(self):
        class Frame:
            def __init__(self,rows):self.rows=rows
            def to_dicts(self):return self.rows
        class Clock(datetime):
            @classmethod
            def now(cls,tz=None):return datetime(2026,12,26,8,30,tzinfo=timezone.utc)
        raw=dict(season=2026,game_type='REG',game_id='2026_16_GB_CHI',away_team='GB',home_team='CHI',gameday='2026-12-25',gametime='13:00',week=16,away_score=10,home_score=20,espn=123)
        player=dict(season=2026,season_type='REG',player_id='00-0000001',team='CHI',opponent_team='GB',week=16,passing_yards=100,attempts=10)
        raw_roster=dict(season=2026,week=16,gsis_id='00-0000001',espn_id='123',team='CHI',full_name='Fixture Player')
        old_games=m.schedule([raw],2026);old_rows=m.history([player],old_games,2026,'2026-12-26T03:00:00Z');old_rosters=m.roster([raw_roster],2026)
        old=dict(kind='nflverse_public_native_history_v1',season=2026,observedAt='2026-12-26T03:00:00Z',games=list(old_games.values()),playerRows=old_rows,rosters=old_rosters,completeHistoricalSeason=False)
        with tempfile.TemporaryDirectory() as tmp:
            root=Path(tmp);provider=types.SimpleNamespace(load_schedules=lambda **_:Frame([dict(raw,home_score=None)]),load_rosters_weekly=lambda **_:Frame([raw_roster]),load_player_stats=lambda **_:Frame([player]))
            with patch.object(m,'ROOT',root),patch.object(m,'OUT',root/'archive'),patch.object(m,'SEASONS',(2026,)),patch.object(m,'datetime',Clock),patch.dict(sys.modules,{'nflreadpy':provider}),patch('builtins.print'):
                digest=m.save('season',old)
                m.main()
                health=json.loads((root/'data/pickfinder-public-nfl-history-health.json').read_text())['seasons']['2026']
                self.assertEqual(health['status'],'retained_prior_source_regression')
                self.assertEqual(health['archiveDigest'],digest)
                self.assertEqual(health['attemptedReadiness']['missingScheduleScoreWithExactWeeklyRows'],1)
                self.assertEqual(m.prior(2026),old)
                self.assertEqual(len(list((root/'archive/season').glob('*.json'))),1)
                provider.load_schedules=lambda **_:Frame([raw]);provider.load_player_stats=lambda **_:Frame([dict(player,passing_yards=103)])
                with patch('importlib.metadata.version',return_value='fixture'):m.main()
                health=json.loads((root/'data/pickfinder-public-nfl-history-health.json').read_text())['seasons']['2026']
                self.assertEqual(health['status'],'observed')
                self.assertNotEqual(health['archiveDigest'],digest)
                self.assertEqual(m.prior(2026)['playerRows'][0]['stats']['passing_yards'],103)
                self.assertEqual(len(list((root/'archive/season').glob('*.json'))),2)
    def test_native_year_is_pacific_start_year_and_rollover_keeps_regression_guard(self):
        self.assertEqual(m.nfl_season("2027-01-01T00:00:00Z"),2026)
        self.assertEqual(m.nfl_season("2027-01-01T08:00:00Z"),2026)
        self.assertEqual(m.nfl_season("2027-08-01T06:59:59Z"),2026)
        self.assertEqual(m.nfl_season("2027-08-01T07:00:00Z"),2027)
    def test_zero_only_absence_is_diagnosed_not_a_new_grade(self):
        g=dict(gameId='2026_16_GB_CHI',season=2026,week=16,home='CHI',away='GB',startAt='2026-12-25T18:00:00Z',completedScoreObserved=True)
        base=dict(gameId=g['gameId'],playerId='00-0000001',team='CHI',opponent='GB',gameStartAt=g['startAt'],stats={'passing_yards':0,'attempts':0})
        keep=[dict(base,playerId='00-0000002',stats={'attempts':10}),dict(base,playerId='00-0000003',team='GB',opponent='CHI',stats={'attempts':12})]
        old=dict(season=2026,games=[g],playerRows=[base,*keep])
        weekly=[dict(season=2026,season_type='REG',player_id=r['playerId'],week=16,game_id=g['gameId']) for r in keep]
        diag={}
        self.assertEqual(m.prior_regression(old,{g['gameId']:g},keep,weekly=weekly,removals=diag),{})
        self.assertEqual(diag,{'priorZeroOnlyPlayerGameAbsent':1})
        self.assertEqual(len(old['playerRows']),3)
        self.assertEqual(len(keep),2)
        # A present-but-rejected identity, duplicate, or malformed row is
        # not confirmed absence. Neither is a missing whole team or final.
        for extra in [dict(season=2026,player_id=base['playerId'],week=16),dict(season=2026,player_id=base['playerId'],game_id=g['gameId']),dict(season=2026,player_id=base['playerId'])]:
            self.assertEqual(m.prior_regression(old,{g['gameId']:g},keep,weekly=[*weekly,extra],removals={})['priorPlayerGameMissing'],1)
        self.assertIn('priorPlayerGameMissing',m.prior_regression(old,{g['gameId']:g},keep[:1],weekly=weekly,removals={}))
        self.assertIn('priorFinalIdentityConflict',m.prior_regression(old,{g['gameId']:dict(g,startAt='2026-12-25T18:01:00Z')},keep,weekly=weekly,removals={}))
        for stats in [{'attempts':1},{'passing_yards':-1},{'attempts':None},{'attempts':False},{}]:
            prior=dict(old,playerRows=[dict(base,stats=stats),*keep])
            self.assertEqual(m.prior_regression(prior,{g['gameId']:g},keep,weekly=weekly,removals={})['priorPlayerGameMissing'],1)
        # No fresh raw source scope means strict original behavior.
        self.assertEqual(m.prior_regression(old,{g['gameId']:g},keep),{'priorPlayerGameMissing':1})
    def test_main_new_year_preserves_prior_and_allows_only_verified_zero_row_absence(self):
        class Frame:
            def __init__(self,rows):self.rows=rows
            def to_dicts(self):return self.rows
        class Clock(datetime):
            @classmethod
            def now(cls,tz=None):return datetime(2027,1,1,8,30,tzinfo=timezone.utc)
        raw=dict(season=2026,game_type='REG',game_id='2026_16_GB_CHI',away_team='GB',home_team='CHI',gameday='2026-12-25',gametime='13:00',week=16,away_score=10,home_score=20,espn=123)
        def player(id,team,opp,attempts):
            return dict(season=2026,season_type='REG',player_id=id,team=team,opponent_team=opp,week=16,attempts=attempts)
        removed=player('00-0000001','CHI','GB',0)
        keep=[player('00-0000002','CHI','GB',10),player('00-0000003','GB','CHI',12)]
        raw_roster=dict(season=2026,week=16,gsis_id='00-0000001',espn_id='123',team='CHI',full_name='Fixture Player')
        old_games=m.schedule([raw],2026)
        old=dict(kind='nflverse_public_native_history_v1',season=2026,observedAt='2026-12-26T03:00:00Z',games=list(old_games.values()),playerRows=m.history([removed,*keep],old_games,2026,'2026-12-26T03:00:00Z'),rosters=m.roster([raw_roster],2026),completeHistoricalSeason=False)
        with tempfile.TemporaryDirectory() as tmp:
            root=Path(tmp);provider=types.SimpleNamespace(load_schedules=lambda **_:Frame([raw]),load_rosters_weekly=lambda **_:Frame([raw_roster]),load_player_stats=lambda **_:Frame(keep))
            with patch.object(m,'ROOT',root),patch.object(m,'OUT',root/'archive'),patch.object(m,'SEASONS',(2026,)),patch.object(m,'datetime',Clock),patch.dict(sys.modules,{'nflreadpy':provider}),patch('builtins.print'),patch('importlib.metadata.version',return_value='fixture'):
                digest=m.save('season',old)
                old_path=root/'archive/season'/(digest+'.json');old_bytes=old_path.read_bytes()
                m.main()
                health=json.loads((root/'data/pickfinder-public-nfl-history-health.json').read_text())['seasons']['2026']
                self.assertEqual(health['status'],'observed')
                self.assertEqual(health['sourceRemovals'],{'priorZeroOnlyPlayerGameAbsent':1})
                self.assertEqual(health['attemptedReadiness']['scoreObservedWithAcceptedPlayerRows'],1)
                self.assertFalse(health['completeHistoricalSeason'])
                self.assertEqual(old_path.read_bytes(),old_bytes)
                next_doc=m.prior(2026)
                self.assertEqual(len(next_doc['playerRows']),2)
                self.assertFalse(next_doc['originalPlatformSettlementVerified'])
                self.assertFalse(next_doc['pregameRosterStatusVerified'])
                provider.load_player_stats=lambda **_:Frame(keep[:1])
                m.main()
                health=json.loads((root/'data/pickfinder-public-nfl-history-health.json').read_text())['seasons']['2026']
                self.assertEqual(health['status'],'retained_prior_source_regression')
                self.assertEqual(health['regression'],{'priorPlayerGameMissing':1})
                self.assertEqual(m.prior(2026),next_doc)
                self.assertEqual(len(list((root/'archive/season').glob('*.json'))),2)
    def test_exact_game_and_missing_stat(self):
        g=m.schedule([dict(season=2026,game_type="REG",game_id="2026_01_NYG_DAL",away_team="NYG",home_team="DAL",gameday="2026-09-13",gametime="13:00",week=1,away_score=10,home_score=20,espn=123)],2026)
        r=dict(season=2026,season_type="REG",player_id="00-0000001",team="DAL",opponent_team="NYG",week=1,passing_yards=100,receptions=None)
        self.assertEqual(m.history([r],g,2026,"2026-11-25T12:00:00Z")[0]["stats"],{"passing_yards":100})
        self.assertEqual(m.history([r,r],g,2026,"2026-11-25T12:00:00Z"),[])
        self.assertEqual(m.history([dict(r,game_id="wrong")],g,2026,"2026-11-25T12:00:00Z"),[])
    def test_roster_conflict_not_resolved(self):
        r=dict(season=2026,week=1,gsis_id="00-0000001",espn_id="123",team="DAL",full_name="Example Player")
        self.assertEqual(len(m.roster([r],2026)),1)
        self.assertEqual(m.roster([r,dict(r,espn_id="456")],2026),[])
    def test_cancelled_game_is_never_treated_as_played(self):
        finals={str(i):{"completedScoreObserved":True} for i in range(271)}
        rows=[{"gameId":k} for k in finals]
        g={**finals,"2022_17_BUF_CIN":{"completedScoreObserved":False}}
        self.assertTrue(m.complete_regular_history(g,rows,2022,2026))
        self.assertTrue(m.complete_regular_history(finals,rows,2022,2026))
        self.assertFalse(m.complete_regular_history(g,rows[:-1],2022,2026))
        self.assertFalse(m.complete_regular_history({**finals,"unexpected":{"completedScoreObserved":False}},rows,2022,2026))
        self.assertFalse(m.complete_regular_history({**finals,"2022_17_BUF_CIN":{"completedScoreObserved":True}},rows,2022,2026))
    def test_archive_quote_fields_not_verified_timestamps_or_player_props(self):
        g={"actual":{"completedScoreObserved":True},"upcoming":{"completedScoreObserved":False}}
        raw=[dict(season=2023,game_type="REG",game_id=k,home_moneyline=-110,away_moneyline=100,spread_line=1.5)
             for k in g]
        o=m.schedule_quote_availability(raw,g,2023)
        self.assertEqual(o["twoSidedMoneyline"],1)
        self.assertEqual(o["spreadLineWithBothPrices"],0)
        self.assertEqual(o["namedBookAndQuoteTimeVerified"],0)
        self.assertEqual(o["originalPlayerProps"],0)
if __name__=="__main__":unittest.main()

