import importlib.util,pathlib,unittest
spec=importlib.util.spec_from_file_location("audit",pathlib.Path(__file__).resolve().parents[1]/"scripts/audit-nfl-ftn-charting.py")
m=importlib.util.module_from_spec(spec);spec.loader.exec_module(m)
class Audit(unittest.TestCase):
    def test_missing_duplicates_impossible_fields_and_non_dropbacks(self):
        p=b"game_id,play_id,season_type,qb_dropback,play_type,two_point_attempt,defteam,posteam\n"+b"".join(f"g,{i},REG,1,pass,0,A,B\n".encode() for i in range(1,7))+b"g,7,REG,0,run,0,A,B\n"
        f=b"nflverse_game_id,nflverse_play_id,n_blitzers,n_pass_rushers\ng,1,1,5\ng,2,0,4\ng,3,66,67\ng,4,,4\ng,5,1,5\ng,5,1,5\ng,7,1,5\n"
        x=m.audit(p,f);self.assertEqual(x["expectedPbpDropbacks"],6);self.assertEqual(x["validJoinedFields"],2);self.assertEqual(x["impossibleField"],1);self.assertEqual(x["missingField"],1);self.assertEqual(x["missingChart"],1);self.assertEqual(x["duplicateOrConflict"],1)
    def test_verified_subset_requires_identical_source_digest_and_exact_teams(self):
        pbp=b"game_id,play_id,season_type,qb_dropback,play_type,two_point_attempt,defteam,posteam\ng,1,REG,1,pass,0,A,B\ng,2,REG,1,pass,0,A,C\nh,3,REG,1,pass,0,A,B\n"
        ftn=b"nflverse_game_id,nflverse_play_id,n_blitzers,n_pass_rushers\ng,1,1,5\ng,2,1,5\nh,3,1,5\n"
        a={"team":"A","opponent":"B","startAt":"at","attempts":30,"carries":20}
        b={**a,"team":"B","opponent":"A"}
        c={"kind":"restricted_ftn_official_final_controls_v1","researchOnly":True,"modelApproved":False,"controlLineage":m.CONTROL_LINEAGE,"independentOfficialFinalVerified":False,"aliases":{"A":"A","B":"B","C":"C"},"packets":[{"sourceDigest":"digest","pairs":[{"game":"g","teams":[a,b]}]}]}
        r=m.audit(pbp,ftn,c,"digest")["officialFinalGameTeamReconciliation"]
        self.assertEqual(r["expectedDropbacks"],1);self.assertEqual(r["validJoinedFields"],1);self.assertEqual(r["games"],1);self.assertFalse(r["chartTagsIndependentlyVerified"]);self.assertFalse(r["independentOfficialFinalVerified"]);self.assertEqual(r["controlLineage"],m.CONTROL_LINEAGE);self.assertEqual(r["status"],"matching_source_digest_same_publisher_game_team_subset")
        for changed in ({"controlLineage":"unproven_external"},{"independentOfficialFinalVerified":True}):
            with self.assertRaises(ValueError):m.audit(pbp,ftn,{**c,**changed},"digest")
        self.assertEqual(m.audit(pbp,ftn,c,"stale")["officialFinalGameTeamReconciliation"]["expectedDropbacks"],0)
        c["packets"].append({"sourceDigest":"digest","pairs":[{"game":"g","teams":[{**a,"attempts":31},b]}]})
        with self.assertRaises(ValueError):m.audit(pbp,ftn,c,"digest")
if __name__=="__main__":unittest.main()
