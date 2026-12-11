import json
import tempfile
import unittest
from pathlib import Path
from report_intake import REPORTS, read_reports

class ReportsTest(unittest.TestCase):
    def test_contract_and_dedup_digest(self):
        with tempfile.TemporaryDirectory() as tmp:
            root = Path(tmp)
            (root / "data").mkdir()
            for name, kind in REPORTS.items():
                (root / "data" / name).write_text(json.dumps({"kind":kind,"researchOnly":True,"generatedAt":"2026-01-01T00:00:00Z"}))
            rows = read_reports(root)
            self.assertEqual(len(rows), 4)
            self.assertEqual(rows, read_reports(root))
            self.assertEqual(len({r[2] for r in rows}), 4)
            name = next(iter(REPORTS))
            (root / "data" / name).write_text('{"kind":"wrong","researchOnly":true}')
            with self.assertRaises(ValueError):
                read_reports(root)

if __name__ == "__main__":
    unittest.main()
