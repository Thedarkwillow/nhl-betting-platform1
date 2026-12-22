import importlib.util,io,zipfile,csv,pathlib,unittest
spec=importlib.util.spec_from_file_location("m",pathlib.Path(__file__).resolve().parents[1]/"scripts/collect-moneypuck-skater-context.py");m=importlib.util.module_from_spec(spec);spec.loader.exec_module(m)
def make(duplicate=False):
    headers=sorted(m.REQUIRED|{"OnIce_A_xGoals"})
    buf=io.StringIO();w=csv.DictWriter(buf,fieldnames=headers);w.writeheader()
    base={"gameId":"2026020001","gameDate":"20261001","playerTeam":"SEA","opposingTeam":"VAN","situation":"all","icetime":"980","I_F_xOnGoal":"2.1","I_F_xGoals":"0.8","I_F_goals":"1","I_F_shotsOnGoal":"3","I_F_highDangerShots":"2","OnIce_A_xGoals":"0.7"}
    for i in range(100):w.writerow({**base,"playerId":str(8470000+i)})
    if duplicate:w.writerow({**base,"playerId":"8470000"})
    w.writerow({**base,"playerId":"8480000","I_F_xGoals":"NaN"})
    raw=io.BytesIO()
    with zipfile.ZipFile(raw,"w") as z:z.writestr("data.csv",buf.getvalue())
    return raw.getvalue()
class T(unittest.TestCase):
    def test_bounded_valid_rows_and_missing_optional(self):
        rows,c=m.parse(make(),2026);self.assertEqual(len(rows),100);self.assertEqual(c["invalidRows"],1);self.assertEqual(rows[0]["highDanger"],2);self.assertIsNone(rows[0]["onIceAgainstHighDanger"])
    def test_duplicate_held(self):
        with self.assertRaises(ValueError):m.parse(make(True),2026)
if __name__=="__main__":unittest.main()
