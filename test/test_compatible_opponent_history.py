import runpy
import unittest
from pathlib import Path
f=runpy.run_path(str(Path(__file__).resolve().parents[1]/"scripts/report-compatible-opponent-history.py"))
D="a"*64

def row(n,player="p",opp="BOS",**changes):
    return dict(dict(sport="NHL",event=str(n),id=player,team="CHI",opponent=opp,metric="sog",period="full_game",
                     identityNamespace="nhl:official",start=100,knownAt=200,archiveDigest=D,roleDigest=D,
                     roleNamespace="league:role",role="D",roleVerified=True,roleKnownAt=200,value=1,appeared=True),**changes)

class CompatibleCoverage(unittest.TestCase):
    def test_requires_distinct_games_after_excluding_target(self):
        rows=[row(n,p,"BOS" if n<5 else "CAR") for n in range(25) for p in ("p","q")]
        result=f["summarize"](rows,300)["sports"]["NHL"]
        self.assertEqual(result["eligibleOpponents"],["BOS"])
        self.assertEqual(result["h2hScopesAtLeastThree"],4)
        rows=[r for r in rows if not (r["id"]=="q" and r["event"]=="0")]
        self.assertEqual(f["summarize"](rows,300)["sports"]["NHL"]["eligibleOpponents"],[])
        self.assertEqual(f["summarize"](rows,200)["sports"],{})

    def test_conflicts_segments_and_reference_positivity(self):
        rows=[row(n,p,"BOS" if n<5 else "CAR",value=0 if p=="q" else 1) for n in range(25) for p in ("p","q")]
        rows += [row(0,value=3), row(1,sport="COD",segment="Map 2")]
        result=f["summarize"](rows,300)
        self.assertEqual(result["conflictingScopesExcluded"],1)
        self.assertNotIn("COD",result["sports"])
        self.assertFalse(result["sports"]["NHL"]["eligibleOpponents"])
