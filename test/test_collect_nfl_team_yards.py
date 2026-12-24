import unittest,copy
import importlib.util,tempfile,json
from pathlib import Path
sp=importlib.util.spec_from_file_location('team_yards',Path(__file__).resolve().parents[1]/'scripts/collect-nfl-team-yards.py'); m=importlib.util.module_from_spec(sp);sp.loader.exec_module(m)
team_yards=m.team_yards
at="2026-12-24T04:30:00Z"
g=dict(season=2026,gameId="2026_16_KC_NE",week=16,away="KC",home="NE",startAt="2026-12-20T21:00:00Z",completedScoreObserved=True)
n=dict(kind="nflverse_public_native_history_v1",season=2026,observedAt="2026-12-24T04:24:00Z",games=[g])
def r(t,o,p,y):return dict(season=2026,season_type="REG",game_id=g["gameId"],week=16,team=t,opponent_team=o,passing_yards=p,rushing_yards=y)
v=[r("KC","NE",234,0),r("NE","KC",101,122)]
class TeamYards(unittest.TestCase):
 def test_exact_pair_and_explicit_zero(self):
  rows,c=team_yards(n,v,at);self.assertEqual(c["matchedFinals"],1);self.assertEqual(rows[0][-1],0)
 def test_missing_side(self):self.assertEqual(team_yards(n,v[:1],at)[0],[])
 def test_duplicate_side(self):self.assertEqual(team_yards(n,v+[v[0]],at)[0],[])
 def test_invalid_missing_negative_yards(self):
  for x in (None,-1,True,0.1,"0"):
   bad=copy.deepcopy(v);bad[0]["rushing_yards"]=x;self.assertEqual(team_yards(n,bad,at)[0],[])
 def test_clock_future_or_not_final(self):
  for k,x in [("completedScoreObserved",False),("startAt","2027-01-01T00:00:00Z")]:
   bad=copy.deepcopy(n);bad["games"][0][k]=x;self.assertEqual(team_yards(bad,v,at)[0],[])
 def test_week_and_team_conflicts(self):
  for k,x in [("week",15),("opponent_team","NYJ"),("season_type","POST")]:
   bad=copy.deepcopy(v);bad[0][k]=x;self.assertEqual(team_yards(n,bad,at)[0],[])
 def test_duplicate_final(self):
  bad=copy.deepcopy(n);bad["games"].append(bad["games"][0]);self.assertEqual(team_yards(bad,v,at)[0],[])
 def test_native_future_clock(self):
  bad=copy.deepcopy(n);bad["observedAt"]="2026-12-24T04:31:00Z"
  with self.assertRaisesRegex(ValueError,"native_team_clock"):team_yards(bad,v,at)

 def test_exact_event_alias(self):
  bad=copy.deepcopy(n);gg=bad["games"][0];gg.update(gameId="2026_16_LA_NE",away="LAR")
  a=copy.deepcopy(v);a[0].update(game_id=gg["gameId"],team="LA");a[1].update(game_id=gg["gameId"],opponent_team="LA")
  self.assertEqual(team_yards(bad,a,at)[1]["matchedFinals"],1)

 def test_exact_csv_fields(self):
  raw=b"season,season_type,game_id,week,team,opponent_team,passing_yards,rushing_yards\n2026,REG,2026_16_KC_NE,16,KC,NE,234,0\n2026,REG,2026_16_KC_NE,16,NE,KC,101,122\n"
  self.assertEqual(team_yards(n,m.parse(raw),at)[1]["matchedFinals"],1)
  self.assertIsNone(m.parse(raw.replace(b"234,0",b"234,"))[0]["rushing_yards"])
  with self.assertRaisesRegex(ValueError,"columns"):m.parse(raw.replace(b"rushing_yards",b"other"))
 def test_claim_capture_and_reuse(self):
  raw=b"season,season_type,game_id,week,team,opponent_team,passing_yards,rushing_yards\n2026,REG,2026_16_KC_NE,16,KC,NE,234,0\n2026,REG,2026_16_KC_NE,16,NE,KC,101,122\n"
  with tempfile.TemporaryDirectory() as td:
   root=Path(td);pid="123-1";calls=[]
   nd=m.sha(m.bytes_for(n));m.write(root,m.BASE/"season"/(nd+".json"),n)
   path,status=m.plan(root,n,nd,pid,at);self.assertEqual(status,"claimed")
   self.assertEqual(m.plan(root,n,nd,pid,at)[1],"already_claimed_no_refetch")
   def client():calls.append(1);return raw
   result,r=m.capture(root,path,n,pid,at,client=client,clock=lambda:at)
   self.assertEqual(r["status"],"retained");self.assertEqual(r["counts"]["matchedFinals"],1)
   self.assertEqual(m.sha(m.read(root,m.DOCS/(r["archiveDigest"]+".json"))),r["archiveDigest"])
   self.assertEqual(m.retained_coverage(root,at),{g["gameId"]})
   with self.assertRaises(ValueError):m.capture(root,path,n,pid,at,client=client,clock=lambda:at)
   self.assertEqual(calls,[1])
   self.assertEqual(m.plan(root,n,"a"*64,"124-1","2026-12-25T04:30:00Z")[1],"all_current_finals_retained_no_refetch")
 def test_protected_and_wrong_claim_no_request(self):
  with tempfile.TemporaryDirectory() as td:
   root=Path(td);calls=[]
   self.assertEqual(m.plan(root,n,"a"*64,"123-1","2026-12-24T18:00:00Z")[1],"protected_or_early_slot")
   path,_=m.plan(root,n,"a"*64,"123-1",at)
   with self.assertRaises(ValueError):m.capture(root,path,n,"999-1",at,client=lambda:calls.append(1),clock=lambda:at)
   self.assertEqual(calls,[])
 def test_failed_request_retains_claim_no_retry(self):
  with tempfile.TemporaryDirectory() as td:
   root=Path(td);path,_=m.plan(root,n,"a"*64,"123-1",at)
   def denied():raise OSError("test")
   _,r=m.capture(root,path,n,"123-1",at,client=denied,clock=lambda:at)
   self.assertEqual(r["status"],"source_or_receipt_unverified");self.assertEqual(r["requests"],1)
   self.assertEqual(m.plan(root,n,"a"*64,"123-2",at)[1],"already_claimed_no_refetch")

class QueuedNativeBase(unittest.TestCase):
 def test_pin_current_main_and_skip_superseded_workflow(self):
  import os, subprocess, textwrap
  path=".github/workflows/public-nfl-native-history.yml"
  workflow=(Path(__file__).resolve().parents[1]/path).read_text()
  marker="      - name: Refresh queued collection to current main before any source call\n        id: pin\n        run: |\n"
  self.assertIn(marker,workflow)
  shell=textwrap.dedent(workflow.split(marker,1)[1].split("\n      - ",1)[0])
  with tempfile.TemporaryDirectory() as td:
   root=Path(td); remote=root/"remote.git"; writer=root/"writer"; queued=root/"queued"
   def cmd(cwd,*args,env=None):
    return subprocess.run(args,cwd=cwd,env=env,check=True,text=True,capture_output=True).stdout.strip()
   cmd(root,"git","init","--bare","--initial-branch=main",str(remote))
   cmd(root,"git","clone",str(remote),str(writer))
   cmd(writer,"git","config","user.name","Test")
   cmd(writer,"git","config","user.email","test@example.invalid")
   (writer/path).parent.mkdir(parents=True)
   (writer/path).write_text(workflow)
   (writer/"test").mkdir()
   for name in ("test_collect_nfl_team_yards.py","test_public_nfl_native_history.py","test_audit_four_completed_seasons.py"):
    (writer/"test"/name).write_text("import unittest\nclass T(unittest.TestCase):\n def test_local(self): pass\n")
   (writer/"health.json").write_text("old\n")
   cmd(writer,"git","add",".");cmd(writer,"git","commit","-m","old")
   cmd(writer,"git","push","origin","main")
   trigger=cmd(writer,"git","rev-parse","HEAD")
   cmd(root,"git","clone",str(remote),str(queued));cmd(queued,"git","checkout","--detach",trigger)
   (writer/"health.json").write_text("new\n")
   cmd(writer,"git","add",".");cmd(writer,"git","commit","-m","new pointer");cmd(writer,"git","push","origin","main")
   fresh=cmd(writer,"git","rev-parse","HEAD")
   output=root/"output";env={**os.environ,"GITHUB_SHA":trigger,"GITHUB_OUTPUT":str(output)}
   cmd(queued,"bash","-c",shell,env=env)
   self.assertEqual(output.read_text(),"eligible=true\n")
   self.assertEqual(cmd(queued,"git","rev-parse","HEAD"),fresh)
   self.assertEqual((queued/"health.json").read_text(),"new\n")
   # An already queued older workflow must not collect under a new plan.
   (writer/path).write_text(workflow+"\n# later workflow revision\n")
   cmd(writer,"git","add",".");cmd(writer,"git","commit","-m","new plan");cmd(writer,"git","push","origin","main")
   cmd(queued,"git","checkout","--detach",trigger);output.unlink()
   log=cmd(queued,"bash","-c",shell,env=env)
   self.assertEqual(output.read_text(),"eligible=false\n")
   self.assertIn("superseded_native_workflow_revision",log)
