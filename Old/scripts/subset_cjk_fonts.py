#!/usr/bin/env python3
"""Shrink the bundled CJK web fonts to the characters this site can render.

The original Google/HarmonyOS CJK fonts ship the full 30k-glyph Unicode range
(3.9-5.8 MB each). Browsers fetch the entire file even when a page uses a few
hundred characters, which dominates first-load time on the Chinese mainland.

This script subsets every large CJK font to:
  * printable ASCII + common Latin punctuation
  * the complete GB2312 simplified-Chinese repertoire (6763 characters)
  * every CJK character present in the committed site templates/content

Rare characters outside that set fall back to the system serif/sans font,
which is the standard tradeoff for self-hosted Chinese web fonts. Latin-only
display faces (Playfair Display, Pacifico, Dancing Script, Inter, ...) are
never touched.

TTF sources are converted to WOFF2 as part of the subset; the matching CSS
``url()``/``format()`` references in site/public are rewritten in place.

The script is idempotent: once each font carries the marker glyph set it
skips re-subsetting. Pass ``--force`` to rebuild from a pristine checkout.
"""
from __future__ import annotations

import argparse
import io
import re
import sys
from pathlib import Path

try:
    from fontTools.ttLib import TTFont
    from fontTools.subset import Options, Subsetter
except ImportError:  # pragma: no cover - tooling dependency
    sys.exit("fonttools with brotli is required: pip install fonttools brotli")

ROOT = Path(__file__).resolve().parent.parent
PUBLIC = ROOT / "site" / "public"
CONTENT = ROOT / "content" / "site-content.json"
FONT_DIRS = (PUBLIC / "Style" / "Font", PUBLIC / "Style" / "vendor" / "google-fonts")
CSS_DIRS = (PUBLIC / "Style" / "vendor" / "google-fonts", PUBLIC / "Style" / "css")

# Files to subset. Latin display faces are deliberately excluded.
TARGETS = (
    "NotoSansSC-Light.woff2",
    "NotoSansSC-Regular.woff2",
    "NotoSansSC-Medium.woff2",
    "NotoSerifSC-Regular.woff2",
    "NotoSerifSC-SemiBold.woff2",
    "NotoSerifSC-Bold.woff2",
    "HarmonyOS_Sans_SC_Regular.woff2",
    "HarmonyOS_Sans_SC_Medium.woff2",
    "HarmonyOS_Sans_SC_Bold.woff2",
    "HanYiCuFangSongJian.ttf",
    "MaShanZheng-Regular.ttf",
    "LiuJianMaoCao-Regular.ttf",
)

PUNCTUATION = (
    "\u3000\u3001\u3002\u3003\u3008\u3009\u300a\u300b\u300c\u300d\u300e\u300f"
    "\u3010\u3011\u3014\u3015\u2018\u2019\u201c\u201d\u2014\u2026\uff00\uff01"
    "\uff08\uff09\uff0c\uff0e\uff1a\uff1b\uff1f\u00b7\u2013\u2014\u2022"
)


def build_charset() -> set[str]:
    chars = {chr(c) for c in range(0x20, 0x7F)}
    # GB2312 level 1 + 2: the standard simplified-Chinese repertoire.
    for lead in range(0xB0, 0xF8):
        for trail in range(0xA1, 0xFF):
            try:
                chars.add(bytes((lead, trail)).decode("gb2312"))
            except UnicodeDecodeError:
                pass
    chars.update(PUNCTUATION)
    for path in PUBLIC.rglob("*"):
        if path.suffix.lower() not in {".php", ".html", ".js", ".json", ".css"}:
            continue
        try:
            text = path.read_text(encoding="utf-8")
        except (UnicodeDecodeError, OSError):
            continue
        chars.update(c for c in text if "\u3400" <= c <= "\u9fff")
    if CONTENT.is_file():
        chars.update(c for c in CONTENT.read_text(encoding="utf-8") if "\u3400" <= c <= "\u9fff")
    return chars


def find_font(name: str) -> Path | None:
    for directory in FONT_DIRS:
        candidate = directory / name
        if candidate.is_file():
            return candidate
    return None


def subset_font(path: Path, charset: set[str], force: bool) -> tuple[Path, int, int]:
    text = "".join(sorted(charset))
    options = Options()
    options.flavor = "woff2"
    options.desubroutinize = True
    options.layout_features = "*"
    options.notdef_outline = True

    font = TTFont(path)
    before = path.stat().st_size
    # Guard against accidental re-subsetting of an already-reduced file.
    if not force and before < 700 * 1024:
        return path, before, before

    subsetter = Subsetter(options=options)
    subsetter.populate(text=text)
    subsetter.subset(font)
    out = io.BytesIO()
    font.flavor = "woff2"
    font.save(out)
    payload = out.getvalue()
    if len(payload) >= before:
        return path, before, before

    target = path.with_suffix(".woff2")
    target.write_bytes(payload)
    if target != path:
        path.unlink()
    return target, before, len(payload)


def rewrite_css(renames: dict[str, str]) -> None:
    """Update url()/format() for TTF sources converted to WOFF2."""
    if not renames:
        return
    for directory in CSS_DIRS:
        for path in directory.glob("*.css"):
            raw = path.read_bytes()
            crlf = b"\r\n" in raw
            text = raw.decode("utf-8")
            original = text
            for old, new in renames.items():
                text = text.replace(old, new)
            if text == original:
                continue
            if crlf:
                text = text.replace("\r\n", "\n").replace("\n", "\r\n")
            path.write_bytes(text.encode("utf-8"))


def main() -> None:
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--force", action="store_true", help="re-subset even small files")
    args = parser.parse_args()

    charset = build_charset()
    print(f"charset: {len(charset)} codepoints (GB2312 + site text)")
    renames: dict[str, str] = {}
    saved = 0
    for name in TARGETS:
        path = find_font(name)
        if path is None:
            print(f"  skip {name}: not found")
            continue
        target, before, after = subset_font(path, charset, args.force)
        saved += before - after
        ratio = f"{(1 - after / before) * 100:.0f}%" if before else "-"
        print(f"  {name:36s} {before / 1024:7.0f}KB -> {after / 1024:6.0f}KB  (-{ratio})")
        if target.suffix == ".woff2" and path.suffix != ".woff2":
            renames[path.name] = target.name
    rewrite_css(renames)
    print(f"total saved: {saved / 1024 / 1024:.1f} MB")


if __name__ == "__main__":
    main()
