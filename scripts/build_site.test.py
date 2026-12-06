import unittest

import build_site
import stage_emoji_assets


class SiteSnapshotTests(unittest.TestCase):
    def test_keeps_server_rendered_cards_and_drops_leftover_skeletons(self):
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
                    f'<html><head></head><body><header>keep</header>'
                    f'<div {attr}="{value}"><article>prerendered</article>'
                    f'<div class="lg-site-content-skeleton" aria-hidden="true" style="height:7rem"></div>'
                    f'</div></body></html>',
                    encoding="utf-8",
                )

            build_site.strip_public_skeletons(public_dir)

            for filename in ("albums.php", "lovelist.php", "articles.php"):
                html = (public_dir / filename).read_text(encoding="utf-8")
                self.assertNotIn("lg-site-content-skeleton", html)
                self.assertIn("<article>prerendered</article>", html)
                self.assertIn("<header>keep</header>", html)

    def test_drops_shimmer_keyframes_with_the_last_skeleton(self):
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
            build_site.strip_public_skeletons(public_dir)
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
            build_site.strip_public_skeletons(public_dir)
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
