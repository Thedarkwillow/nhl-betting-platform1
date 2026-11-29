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
