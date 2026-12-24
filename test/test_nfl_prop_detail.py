import runpy,unittest
from pathlib import Path
f=runpy.run_path(str(Path(__file__).resolve().parents[1]/"scripts/build-nfl-prop-detail.py"))
class Zone(unittest.TestCase):
 def test_exclusive_zone_boundaries_and_missingness(self):
  self.assertEqual(f["zone"](-1,"left"),"behind_left")
  self.assertEqual(f["zone"](0,"right"),"short_right")
  self.assertEqual(f["zone"](10,"middle"),"intermediate_middle")
  self.assertEqual(f["zone"](20,"left"),"deep_left")
  self.assertIsNone(f["zone"](20,None))
  self.assertIsNone(f["zone"](None,"left"))
 def test_red_zone(self):
  self.assertTrue(f["red"](20))
  self.assertFalse(f["red"](21))
  self.assertFalse(f["red"](None))

class NativeReceipt(unittest.TestCase):
 def setUp(self):
  self.now="2026-12-24T04:30:00Z"
  self.digest="a"*64
  self.native=dict(kind="nflverse_public_native_history_v1",season=2026,observedAt="2026-12-24T04:20:00Z",
   pregameRosterStatusVerified=False,originalPlatformSettlementVerified=False,completeHistoricalSeason=False,
   games=[dict(gameId="2026_16_KC_NE",season=2026,completedScoreObserved=True,startAt="2026-12-20T22:00:00Z")],playerRows=[{}],rosters=[{}])
  self.health=dict(kind="public_nfl_native_history_health_v1",generatedAt="2026-12-24T04:24:00Z",privateRepoUsed=False,modelApproved=False,
   seasons={"2026":dict(status="observed",archiveDigest=self.digest,games=1,finalGames=1,playerRows=1,rosterIds=1,completeHistoricalSeason=False)})
 def read(self):
  import json
  from unittest.mock import patch
  calls=[]
  def pinned(root,path,ref,digest):
   calls.append((path,ref,digest));return self.native
  with patch("subprocess.check_output",side_effect=["c"*40+"\n",json.dumps(self.health).encode()]) as g:
   result=f["read_current_native"](Path("."),"main",self.now,pinned)
  self.assertEqual(g.call_args_list[1].args[0],["git","show","c"*40+":"+f["HEALTH"]])
  self.assertEqual(calls,[(f["NATIVE_DIR"]+"/"+self.digest+".json","c"*40,self.digest)])
  return result
 def test_latest_pointer_same_exact_revision_and_clock(self):
  self.assertEqual(self.read(),(self.native,self.digest,self.health["generatedAt"]))
 def test_pending_health_no_old_pin_fallback(self):
  self.health["seasons"]["2026"]["status"]="pending"
  with self.assertRaisesRegex(ValueError,"native_health_unverified"):self.read()
 def test_stale_native_receipt_not_reissued_today(self):
  self.native["observedAt"]="2026-12-01T04:00:00Z"
  self.native["games"][0]["startAt"]="2026-11-29T21:00:00Z"
  with self.assertRaisesRegex(ValueError,"native_receipt_stale_or_future"):self.read()
 def test_future_or_later_than_health_observation(self):
  self.native["observedAt"]="2026-12-24T04:25:00Z"
  with self.assertRaisesRegex(ValueError,"native_receipt_stale_or_future"):self.read()
 def test_count_mismatch(self):
  self.health["seasons"]["2026"]["playerRows"]=2
  with self.assertRaisesRegex(ValueError,"native_health_count_mismatch"):self.read()
 def test_wrong_season(self):
  self.native["season"]=2025
  with self.assertRaisesRegex(ValueError,"native_receipt_scope"):self.read()
 def test_future_final(self):
  self.native["games"][0]["startAt"]="2026-12-25T00:00:00Z"
  with self.assertRaisesRegex(ValueError,"native_final_scope"):self.read()
 def test_invalid_digest_never_selects_archive(self):
  self.health["seasons"]["2026"]["archiveDigest"]="../../old"
  with self.assertRaisesRegex(ValueError,"native_health_unverified"):self.read()

 def test_retained_bytes_must_match_health_pointer(self):
  import json,tempfile,subprocess,hashlib
  helper=runpy.run_path(str(Path(__file__).resolve().parents[1]/"scripts/backfill-independent-positions.py"))
  with tempfile.TemporaryDirectory() as tmp:
   root=Path(tmp)
   def git(*args):return subprocess.check_output(["git",*args],cwd=root,stderr=subprocess.STDOUT)
   git("init","-q")
   native=json.dumps(self.native).encode()
   digest=hashlib.sha256(native).hexdigest()
   self.health["seasons"]["2026"]["archiveDigest"]=digest
   p=root/f["NATIVE_DIR"]/(digest+".json")
   p.parent.mkdir(parents=True);p.write_bytes(native)
   h=root/f["HEALTH"];h.parent.mkdir(parents=True);h.write_text(json.dumps(self.health))
   git("add",".");git("-c","user.name=test","-c","user.email=test@fixture.invalid","commit","-qm","receipt")
   self.assertEqual(f["read_current_native"](root,"HEAD",self.now,helper["pinned"])[1],digest)
   p.write_bytes(native+b" ")
   git("add",".");git("-c","user.name=test","-c","user.email=test@fixture.invalid","commit","-qm","tamper")
   with self.assertRaisesRegex(ValueError,"pinned_digest_mismatch"):f["read_current_native"](root,"HEAD",self.now,helper["pinned"])
