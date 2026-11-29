import importlib.util, unittest
from pathlib import Path
p=Path(__file__).resolve().parents[1]/"scripts/research-nfl-rushing-weather.py"
spec=importlib.util.spec_from_file_location("nfl_rushing_weather",p)
m=importlib.util.module_from_spec(spec)
spec.loader.exec_module(m)

class RushingWeather(unittest.TestCase):
    def test_missing_precipitation_is_not_dry_and_domes_are_excluded(self):
        self.assertEqual(m.imp("Temp: 44° F, Wind: 12 mph"),"unknown")
        self.assertEqual(m.imp("Snow showers Temp: 36° F"),"wintry")
        self.assertEqual(m.imp("Cloudy Temp: 64° F"),"dry")
        self.assertIsNone(m.signal((7,"NYJ","BUF","dome",70,5,"Cloudy",3,40)))
        self.assertIsNone(m.signal((7,"NYJ","BUF","outdoors",70,None,"Cloudy",3,40)))

    def test_current_week_weather_result_does_not_affect_prior_carry_share(self):
        def side(runs,yards,pid):
            return {"plays":60,"runs":runs,"yards":yards,"neutral":36,"neutral_runs":17,
                    "players":{pid:[runs,yards]},"passers":set()}
        def row(week,h):
            return ((week,"NYJ","BUF","outdoors",55,14,"Cloudy",4,42),{"NYJ":h,"BUF":side(25,100,"b")})
        games={str(w):row(w,side(24,108,"a")) for w in range(1,7)}
        a=m.features(games,2025)
        games["5"]=row(5,side(33,200,"a"))
        b=m.features(games,2025)
        ra=next(x for x in a if x["week"]==5 and x["offense"]=="NYJ")
        rb=next(x for x in b if x["week"]==5 and x["offense"]=="NYJ")
        self.assertEqual((ra["x"],ra["pace"],ra["roster"][0]["share"],ra["roster"][0]["yx"]),
                         (rb["x"],rb["pace"],rb["roster"][0]["share"],rb["roster"][0]["yx"]))
        self.assertNotEqual(ra["rate"],rb["rate"])

    def test_uncertainty_uses_games_not_rows(self):
        a=m.score([("g",0,1,2),("g",0,2,1),("h",0,1,2)])
        self.assertEqual((a["rows"],a["games"],a["gameWeightedMAEDelta"]),(3,2,.5))
