import runpy, unittest
from pathlib import Path
audit=runpy.run_path(str(Path(__file__).resolve().parents[1]/"scripts"/"audit-nba-gamebook-roles.py"))["audit"]
def sample(roles):
    return "\n".join(["OFFICIAL SCORER'S REPORT   FINAL BOX"]+
       [r for side in ["VISITOR","HOME"] for r in [side+": Team","  POS MIN",*[f"{i} Player    {p}    29:00  10" for i,p in enumerate(roles)]]])
class Shapes(unittest.TestCase):
    def test_broad_position_is_not_an_exact_role(self):
        self.assertEqual(audit(sample(["G","G","F","F","C"]))["exactFivePositionSides"],0)
        self.assertEqual(audit(sample(["PG","SG","SF","PF","C"]))["exactFivePositionSides"],2)
        with self.assertRaises(ValueError):audit(sample(["PG","SG","SF","PF"]))
