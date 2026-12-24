from pathlib import Path
import subprocess
import sys
from tempfile import TemporaryDirectory
import unittest

ROOT = Path(__file__).resolve().parents[1]
EXAMPLE = (ROOT / "examples/followups.md").read_text(encoding="utf-8")


class DueFollowupsTests(unittest.TestCase):
    def run_check(self, day, register=EXAMPLE, timezone="America/Toronto"):
        with TemporaryDirectory() as directory:
            source = Path(directory) / "register.md"
            source.write_text(register, encoding="utf-8")
            return subprocess.run(
                [sys.executable, str(ROOT / "bin/due-followups.py"), str(source),
                 "--date", day, "--timezone", timezone],
                capture_output=True, text=True, check=False,
            )

    def item_names(self, day, register=EXAMPLE):
        result = self.run_check(day, register)
        self.assertEqual(result.returncode, 0, result.stderr)
        self.assertNotIn("Example receipt", result.stdout)
        return [line.split(" — ", 1)[0][2:] for line in result.stdout.splitlines()]

    def test_before_start(self):
        self.assertEqual(self.item_names("2030-01-06"), [])

    def test_daily_and_weekly_dates(self):
        self.assertEqual(self.item_names("2030-01-07"), ["Demo build", "Demo docs"])
        self.assertEqual(self.item_names("2030-01-08"), ["Demo build"])
        self.assertEqual(self.item_names("2030-01-14"), ["Demo build", "Demo docs"])

    def test_parked_item_appears_once(self):
        self.assertEqual(self.item_names("2030-01-09"), ["Demo build", "Demo release"])
        self.assertEqual(self.item_names("2030-01-10"), ["Demo build"])

    def test_dedupes_active_items_case_insensitively(self):
        duplicate = next(line for line in EXAMPLE.splitlines() if line.startswith("| Demo build"))
        self.assertEqual(self.item_names("2030-01-08", EXAMPLE + duplicate.lower() + "\n"),
                         ["Demo build"])

    def test_allows_escaped_pipes(self):
        register = EXAMPLE.replace("Check the build log", r"Check build \| lint")
        result = self.run_check("2030-01-08", register)
        self.assertEqual(result.returncode, 0, result.stderr)
        self.assertIn(r"build \| lint", result.stdout)

    def test_rejects_bad_cadence_or_missing_table(self):
        for register in (EXAMPLE.replace("weekly 2030-01-07", "monthly 2030-01-07"), "# Empty"):
            with self.subTest(register=register):
                result = self.run_check("2030-01-08", register)
                self.assertEqual(result.returncode, 2)
                self.assertEqual(result.stdout, "")

    def test_rejects_bad_timezone(self):
        self.assertEqual(self.run_check("2030-01-08", timezone="Invalid/Zone").returncode, 2)
