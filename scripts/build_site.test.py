import unittest

import build_site
import stage_emoji_assets


class SiteSnapshotTests(unittest.TestCase):
    def test_empties_stale_snapshots_but_keeps_page_chrome(self):
        import tempfile
        from pathlib import Path

        with tempfile.TemporaryDirectory() as directory:
            public_dir = Path(directory)
            for filename, attr, value in (
                ("albums.php", "class", "lg-masonry-grid"),
                ("lovelist.php", "id", "list_data"),
                ("articles.php", "id", "lgnewui-article-masonry"),
                ("messages.php", "id", "lgmsgCardGrid"),
            ):
                page = public_dir / filename
                page.write_text(
                    f'<html><head></head><body><header>keep</header>'
                    f'<div {attr}="{value}"><article>stale snapshot</article>'
                    f'<div class="lg-site-content-skeleton"></div>'
                    f'</div></body></html>',
                    encoding="utf-8",
                )

            build_site.clear_public_snapshots(public_dir)

            for filename in ("albums.php", "lovelist.php", "articles.php", "messages.php"):
                html = (public_dir / filename).read_text(encoding="utf-8")
                self.assertNotIn("stale snapshot", html)
                self.assertNotIn("lg-site-content-skeleton", html)
                self.assertIn("<header>keep</header>", html)

    def test_empties_index_hydrated_containers(self):
        import tempfile
        from pathlib import Path

        with tempfile.TemporaryDirectory() as directory:
            public_dir = Path(directory)
            page = public_dir / "index.php"
            page.write_text(
                '<html><head></head><body>'
                '<div class="lgnewui-events-grid"><article>old event</article></div>'
                '<div class="lgnewui-grid lgnewui-loveday-grid"><article>old loveday</article></div>'
                '<div class="lgnewui-mosaic-grid lgnewui-mosaic-count-0"><article>old mosaic</article></div>'
                '<div class="lgnewui-home-message-track"><article>old message</article></div>'
                '</body></html>',
                encoding="utf-8",
            )
            build_site.clear_public_snapshots(public_dir)
            html = page.read_text(encoding="utf-8")
            for stale in ("old event", "old loveday", "old mosaic", "old message"):
                self.assertNotIn(stale, html)
            self.assertIn('<div class="lgnewui-events-grid"></div>', html)
            self.assertIn('<div class="lgnewui-home-message-track"></div>', html)

    def test_drops_shimmer_keyframes_with_snapshot_clear(self):
        import tempfile
        from pathlib import Path

        with tempfile.TemporaryDirectory() as directory:
            public_dir = Path(directory)
            page = public_dir / "albums.php"
            page.write_text(
                '<html><head><style>@keyframes lg-content-shimmer{to{background-position:-200% 0}}</style></head>'
                '<body><div class="lg-masonry-grid"><div class="lg-site-content-skeleton"></div></div></body></html>',
                encoding="utf-8",
            )
            build_site.clear_public_snapshots(public_dir)
            self.assertEqual(
                page.read_text(encoding="utf-8"),
                '<html><head></head><body><div class="lg-masonry-grid"></div></body></html>',
            )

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
