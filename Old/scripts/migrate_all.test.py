import json
import sys
import tempfile
import unittest
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parent))
from migrate_all import main, migrate_content


class MigrateAllTests(unittest.TestCase):
    def test_all_requested_transformations_and_idempotence(self):
        source = {
            "events": [
                {"imgurl": "0"},
                {"imgurl": "https://example.test/image.png", "city": "X", "coords": [1, 2]},
            ],
            "milestones": [
                {"title": "Anniversary", "date": "2026-01-01", "desc": "from milestone"},
                {"title": "Same title", "date": "2026-02-01"},
            ],
            "loveDays": [
                {"title": "Anniversary", "date": "2026-01-01", "desc": "existing"},
                {"title": "Same title", "date": "2026-03-01"},
            ],
            "status": [{"text": "hello", "emoji": "🙂"}],
        }

        migrated = migrate_content(source)
        self.assertEqual(migrated["events"][0], {"imgurl": [], "city": "", "coords": [None, None]})
        self.assertEqual(migrated["events"][1]["imgurl"], "https://example.test/image.png")
        self.assertEqual(len(migrated["loveDays"]), 3)
        self.assertEqual(migrated["loveDays"][-1]["date"], "2026-02-01")
        self.assertEqual(migrated["milestones"], [])  # keep key so site-content hydration stays valid
        self.assertNotIn("emoji", migrated["status"][0])
        self.assertEqual(migrate_content(migrated), migrated)
        self.assertIn("milestones", source)  # input is not mutated

    def test_dry_run_does_not_write_and_apply_does(self):
        with tempfile.TemporaryDirectory() as directory:
            path = Path(directory) / "content.json"
            original = {"events": [{"imgurl": "0"}]}
            path.write_text(json.dumps(original), encoding="utf-8")
            self.assertEqual(main(["--file", str(path), "--dry-run"]), 0)
            self.assertEqual(json.loads(path.read_text(encoding="utf-8")), original)
            self.assertEqual(main(["--file", str(path), "--apply"]), 0)
            self.assertEqual(json.loads(path.read_text(encoding="utf-8"))["events"][0]["imgurl"], [])


if __name__ == "__main__":
    unittest.main()
