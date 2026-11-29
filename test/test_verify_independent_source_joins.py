import runpy
import unittest
from datetime import timedelta
from pathlib import Path
m=runpy.run_path(str(Path(__file__).resolve().parents[1]/"scripts/verify-independent-source-joins.py"))
t=m["clock"]
class Evidence(unittest.TestCase):
 def test_roster_absence_and_late_replay_never_confirm_active(self):
    doc=b'<script type="application/ld+json">{"datePublished":"2026-11-29T17:00Z","dateModified":"2026-11-29T17:02Z"}</script><a href="https://www.nfl.com/games/broncos-at-steelers-2026-reg-12?tab=overview">game</a><h3>BRONCOS</h3><ul><li><a href="/players/one">One</a></li><li><a href="/players/two">Two</a> (emergency third QB)</li></ul><h3>STEELERS</h3><ul><li><a href="/players/three">Three</a></li></ul>'
    r=m["nfl_article"](doc,"https://www.nfl.com/news/week-12-black-friday-inactives-denver-broncos-at-pittsburgh-steelers",t("2026-11-29T17:03Z"))
    scope=dict(game=r["game"],team="broncos",start=t("2026-11-29T18:00Z"),cutoff=t("2026-11-29T17:10Z"))
    self.assertEqual(len(r["rows"]),2)
    self.assertEqual(m["nfl_status"](r,player_slug="one",**scope),"reported_inactive")
    self.assertEqual(m["nfl_status"](r,player_slug="two",**scope),"unknown")
    self.assertEqual(m["nfl_status"](r,player_slug="one",**dict(scope,cutoff=t("2026-11-29T17:03Z"))),"unknown")
 def test_exact_series_and_same_snapshot_pair_reject_stale_conflicts(self):
    offer=dict(platform="PrizePicks",source="approved test",offerId="a",eventId="g",playerId="p",market="receiving yards",
               period="full_game",variant="standard",side="Higher",startAt="2026-11-29T20:00Z",observedAt="2026-11-29T17:07Z",line=40.5)
    cutoff=t("2026-11-29T17:10Z")
    def q(side,**extra):
      return dict({**offer,"source":"sportsbook feed","book":"Test","side":side,"quotedAt":"2026-11-29T17:06Z",
       "capturedAt":"2026-11-29T17:08Z","sourceTimed":True,"americanOdds":-110},**extra)
    high,low=q("Higher"),q("Lower")
    moves=[dict(offer,line=39.5,observedAt="2026-11-29T17:00Z"),dict(offer,line=8,offerId="other")]
    result,pair=m["exact_market"](offer,moves,[high,low],cutoff)
    self.assertEqual([v for _,v in result],[39.5,40.5]);self.assertIsNotNone(pair)
    for quotes in [[high,q("Lower",line=41.5)],[high,q("Lower",capturedAt="2026-11-29T18:00Z")],
       [high,q("Lower",quotedAt="2026-11-29T17:05Z")],[high,q("Lower",sourceTimed=False)],[high,low,q("Lower",americanOdds=-115)]]:
      self.assertIsNone(m["exact_market"](offer,moves,quotes,cutoff)[1])
 def test_dota_requires_multiple_nonoverlapping_provider_games_not_operator_order(self):
    t0=t("2026-11-29T16:00Z")
    def item(n,offset):
      start=t0+timedelta(minutes=offset);end=start+timedelta(minutes=10)
      return dict(playerCount=10,sourceDigest="a"*64,observedAt=end.isoformat(),
        game=dict(provider="opendota",title="DOTA2",teamIds=["1","2"],providerSeriesId="10",leagueId="1",providerGameId=str(n),
         winnerTeamId="1",providerReportedFinal=True,startAt=start.isoformat(),endAt=end.isoformat(),durationSeconds=600))
    def run(entries):return m["dota_series"]([dict(kind="opendota_index_detail_reconciliation_v1",indexDigest="b"*64,finals=entries)])
    self.assertEqual(run([item(1,0),item(2,15)])["providerSeriesVerified"],1)
    self.assertFalse(run([item(1,0),item(2,15)])["operatorMapOrderVerified"])
    self.assertEqual(run([item(1,0),item(2,5)])["providerSeriesVerified"],0)
