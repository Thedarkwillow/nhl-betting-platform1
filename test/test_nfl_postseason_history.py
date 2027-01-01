import importlib.util, tempfile, unittest
from pathlib import Path
SPEC = importlib.util.spec_from_file_location("post", Path(__file__).resolve().parents[1] / "scripts/nfl-postseason-history.py")
M = importlib.util.module_from_spec(SPEC)
SPEC.loader.exec_module(M)
AT = "2027-01-18T10:00:00Z"


def game(kind="WC", week=19, score=20, **more):
    return {"season": 2026, "game_type": kind, "week": week, "game_id": f"2026_{week}_BUF_KC", "away_team": "BUF", "home_team": "KC",
            "gameday": "2027-01-17", "gametime": "13:00", "espn": "401", "location": "Home", "away_score": score, "home_score": score, **more}


def stats(player="00-0000001", team="KC", other="BUF", week=19, kind="POST", yards=80):
    return {"season": 2026, "season_type": kind, "week": week, "player_id": player, "player_display_name": "A", "team": team, "opponent_team": other,
            "game_id": f"2026_{week}_BUF_KC", "carries": 10, "rushing_yards": yards}


def roster(week=19):
    return {"season": 2026, "week": week, "gsis_id": "00-0000001", "espn_id": "1", "full_name": "A", "team": "KC"}


class Postseason(unittest.TestCase):
    def test_regular_games_are_never_taken(self):
        reg = game("REG", 18)
        self.assertEqual(M.schedule([reg], 2026), {})
        self.assertEqual(M.schedule([game("WC", 18)], 2026), {})
        doc, status, _ = M.build(None, [reg], [], [], 2026, AT)
        self.assertEqual((doc, status), (None, "no_playoff_games_published"))

    def test_round_and_neutral_site_are_recorded(self):
        g = M.schedule([game(), game("SB", 22, gameday="2027-02-14", location="Neutral")], 2026)
        self.assertEqual([(x["gameType"], x["neutralSite"]) for x in g.values()], [("WC", False), ("SB", True)])

    def test_a_game_without_a_kickoff_time_waits(self):
        self.assertEqual(M.schedule([game(gametime=None)], 2026), {})

    def test_upcoming_game_is_archived_before_any_stats(self):
        doc, status, _ = M.build(None, [game(score=None)], [roster(), roster(18)], [], 2026, "2027-01-13T00:00:00Z")
        self.assertEqual(status, "observed")
        self.assertEqual((len(doc["games"]), doc["playerRows"], [r["week"] for r in doc["rosters"]]), (1, [], [19]))

    def test_only_playoff_statistics_and_no_rewrite_when_unchanged(self):
        rows = [stats(), stats(kind="REG", yards=1)]
        doc, _, detail = M.build(None, [game()], [roster()], rows, 2026, AT)
        self.assertEqual([r["stats"]["rushing_yards"] for r in doc["playerRows"]], [80])
        self.assertEqual(detail["gamesWithPlayerRows"], 1)
        with tempfile.TemporaryDirectory() as d:
            M.save(doc, Path(d))
            old = M.prior(2026, Path(d))
        self.assertEqual(M.build(old, [game()], [roster()], rows, 2026, "2027-01-18T16:00:00Z")[:2], (None, "unchanged"))

    def test_a_partial_source_response_keeps_the_archive(self):
        doc, _, _ = M.build(None, [game()], [roster()], [stats()], 2026, AT)
        for schedule, weekly in (([game()], []), ([], [])):
            new, status, _ = M.build(doc, schedule, [roster()], weekly, 2026, AT)
            self.assertEqual((new, status), (None, "retained_prior_source_regression"))


if __name__ == "__main__":
    unittest.main()
