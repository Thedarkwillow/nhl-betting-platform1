import importlib.util,pathlib,unittest
spec=importlib.util.spec_from_file_location("audit",pathlib.Path(__file__).resolve().parents[1]/"scripts/audit-nfl-ftn-charting.py")
m=importlib.util.module_from_spec(spec);spec.loader.exec_module(m)
class Audit(unittest.TestCase):
    def test_missing_duplicates_impossible_fields_and_non_dropbacks(self):
        p=b"game_id,play_id,season_type,qb_dropback,play_type,two_point_attempt,defteam,posteam\n"+b"".join(f"g,{i},REG,1,pass,0,A,B\n".encode() for i in range(1,7))+b"g,7,REG,0,run,0,A,B\n"
        f=b"nflverse_game_id,nflverse_play_id,n_blitzers,n_pass_rushers\ng,1,1,5\ng,2,0,4\ng,3,66,67\ng,4,,4\ng,5,1,5\ng,5,1,5\ng,7,1,5\n"
        x=m.audit(p,f);self.assertEqual(x["expectedPbpDropbacks"],6);self.assertEqual(x["validJoinedFields"],2);self.assertEqual(x["impossibleField"],1);self.assertEqual(x["missingField"],1);self.assertEqual(x["missingChart"],1);self.assertEqual(x["duplicateOrConflict"],1)
if __name__=="__main__":unittest.main()
