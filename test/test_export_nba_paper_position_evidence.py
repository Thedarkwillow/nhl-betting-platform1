import runpy,unittest
from pathlib import Path
from datetime import datetime,timezone
mod=runpy.run_path(str(Path(__file__).resolve().parents[1]/"scripts"/"export-nba-paper-position-evidence.py"))
packet=mod["packet"]
class Positions(unittest.TestCase):
    def test_only_verified_exact_current_starter_cohorts(self):
        observed=datetime(2026,11,29,tzinfo=timezone.utc)
        start=int(datetime(2026,11,25,tzinfo=timezone.utc).timestamp()*1000)
        roles=["PG","SG","SF","PF","C"]
        rows=[dict(event=22600071,id=i+100,team="LAL",opp="SAS",start=start,exact=pos,
                   exactLabelSource="matched_box",values={"points":20},volume=32) for i,pos in enumerate(roles)]
        self.assertEqual(len(packet(rows,["a"*64],observed)["rows"]),5)
        self.assertEqual(packet([dict(r,event=22500071) for r in rows],["a"*64],observed)["rows"],[])
        self.assertEqual(packet([*rows[:-1],dict(rows[-1],exact="G")],["a"*64],observed)["rows"],[])
        self.assertEqual(packet([*rows[:-1],dict(rows[-1],exactAfter=observed.timestamp()*1000+1)],["a"*64],observed)["rows"],[])
