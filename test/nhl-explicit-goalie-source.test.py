import runpy, unittest
S=runpy.run_path("scripts/independent-nhl-preview-parser.py")
G={"id":2026020331,"away":"DAL","home":"SEA","startTimeUTC":"2026-12-27T23:00:00Z"}
T=["DAL","SEA"]
P=[{"team":"DAL","position":"G","name":"Example North","playerId":11},{"team":"DAL","position":"G","name":"Backup South","playerId":12},{"team":"SEA","position":"G","name":"Example West","playerId":21}]
R=[{"team":"DAL","playerId":11,"role":"G1"},{"team":"DAL","playerId":12,"role":"G2"},{"team":"SEA","playerId":21,"role":"G1"}]
class Claims(unittest.TestCase):
 def parse(self,text,blocked=set(),roster=P,roles=R):
  return S["announced_goalies"]([("h3","Status report"),("p",text)],T,roster,roles,blocked,G,"2026-12-27T19:00:00Z")
 def test_named(self):
  x=self.parse("North will start in goal for Dallas. West will start in goal for Seattle.")
  self.assertEqual([r["playerId"] for r in x],[11,21]);self.assertTrue(all(not r["positiveParticipationVerified"] for r in x))
 def test_projected_only(self):
  self.assertEqual(self.parse("North is projected to start in goal for Dallas."),[])
 def test_negative(self):
  for s in ["North will not start in goal for Dallas.","North will start in goal for Dallas if cleared.","South will start in goal for Dallas.","North will start in goal for Seattle."]:
   self.assertEqual(self.parse(s),[])
 def test_conflicts(self):
  self.assertEqual(self.parse("North will start in goal for Dallas. South will start in goal for Dallas."),[])
  self.assertEqual(self.parse("North will start in goal for Dallas.",{("DAL",11)}),[])
  self.assertEqual(self.parse("North will start in goal for Dallas.",roster=P+[{"team":"DAL","position":"G","name":"Another North","playerId":13}]),[])
 def test_scope(self):
  v=S["announced_goalies"]([("p","North will start in goal for Dallas.")],T,P,R,set(),G,"2026-12-27T19:00:00Z")
  self.assertEqual(v,[])
 def test_full_parser(self):
  def team(tm):
   prefix="Dallas" if tm=="DAL" else "Seattle"
   base=100 if tm=="DAL" else 200
   names=[prefix+" Skater "+chr(65+n) for n in range(18)]+[prefix+" North",prefix+" South"]
   return [{"team":tm,"name":name,"playerId":base+i,"position":"F" if i<12 else "D" if i<18 else "G"} for i,name in enumerate(names)]
  roster=team("DAL")+team("SEA")
  def section(tm,heading):
   rr=team(tm)
   groups=[rr[i:i+3] for i in range(0,12,3)]+[rr[i:i+2] for i in range(12,18,2)]+[[rr[18]],[rr[19]]]
   return "<p>"+heading+" projected lineup</p>"+"".join("<p>"+" -- ".join(x["name"] for x in g)+"</p>" for g in groups)+"<p>Scratched: None</p><p>Injured: None</p>"
  html='<meta property="article:published_time" content="2026-12-27T18:00:00Z"><h1>Stars at Kraken projected lineups</h1>'+section("DAL","Stars")+section("SEA","Kraken")+'<p>Status report</p><p>Dallas North will start in goal for Dallas.</p>'
  v=S["parse"]({"html":html,"game":G,"roster":roster,"at":"2026-12-27T19:00:00Z"})
  self.assertEqual(len(v["projectedRoles"]),40)
  self.assertEqual(v["announcedGoalies"][0]["playerId"],118)
  self.assertFalse(v["announcedGoalies"][0]["positiveParticipationVerified"])
  with self.assertRaises(ValueError):
   S["parse"]({"html":html.replace("2026-12-27T18:00:00Z","2026-12-27T20:00:00Z"),"game":G,"roster":roster,"at":"2026-12-27T19:00:00Z"})
if __name__=="__main__":unittest.main()
