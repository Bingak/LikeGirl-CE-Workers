import unittest

import build_site
import stage_emoji_assets


class SiteSnapshotTests(unittest.TestCase):
    def test_clears_only_stale_content_containers_with_skeletons(self):
        import tempfile
        from pathlib import Path

        with tempfile.TemporaryDirectory() as directory:
            public_dir = Path(directory)
            for filename, attr, value in (
                ("albums.php", "class", "lg-masonry-grid"),
                ("lovelist.php", "id", "list_data"),
                ("articles.php", "id", "lgnewui-article-masonry"),
            ):
                page = public_dir / filename
                page.write_text(
                    f'<html><head></head><body><header>keep</header><div {attr}="{value}"><div>stale</div></div></body></html>',
                    encoding="utf-8",
                )

            build_site.clear_public_snapshots(public_dir)

            for filename in ("albums.php", "lovelist.php", "articles.php"):
                html = (public_dir / filename).read_text(encoding="utf-8")
                self.assertIn("lg-site-content-skeleton", html)
                self.assertNotIn("stale", html)
                self.assertIn("<header>keep</header>", html)
                self.assertIn("@keyframes lg-content-shimmer", html)

    def test_leaves_unmatched_public_pages_unchanged(self):
        import tempfile
        from pathlib import Path

        with tempfile.TemporaryDirectory() as directory:
            public_dir = Path(directory)
            page = public_dir / "albums.php"
            page.write_text("<html><body>no matching container</body></html>", encoding="utf-8")
            build_site.clear_public_snapshots(public_dir)
            self.assertEqual(page.read_text(encoding="utf-8"), "<html><body>no matching container</body></html>")


class EmojiManifestTests(unittest.TestCase):
    def test_build_stages_all_checked_in_emoji_assets(self):
        import json
        import tempfile
        from pathlib import Path

        with tempfile.TemporaryDirectory() as directory:
            public_dir = Path(directory)
            count = stage_emoji_assets.stage_emoji_assets(public_dir)
            manifest = json.loads((public_dir / "OwO" / "emoji.json").read_text(encoding="utf-8"))
            self.assertEqual(len(manifest), 6)
            self.assertEqual(count, 647)
            for group in manifest.values():
                for item in group["container"]:
                    self.assertTrue((public_dir / "OwO" / "images" / item["icon"]).is_file())
                    self.assertTrue(item["text"])
                    self.assertTrue(item["data"])


if __name__ == "__main__":
    unittest.main()
