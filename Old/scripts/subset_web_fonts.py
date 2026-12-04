#!/usr/bin/env python3
"""Build small "web" subsets of the CJK fonts from the characters the site
actually uses, leaving the existing (larger) faces as a graceful fallback.

Output: <Face>.web.woff2 next to each source face. Charset = printable ASCII
+ CJK punctuation + every character found in the site pages, the runtime JS
sources and the canonical content JSON.
"""
from __future__ import annotations

import glob
import json
import sys
from pathlib import Path

from fontTools.subset import Subsetter, Options
from fontTools.ttLib import TTFont

ROOT = Path(__file__).resolve().parent.parent
FONT_DIR = ROOT / "site/public/Style/vendor/google-fonts"
FONT_DIR2 = ROOT / "site/public/Style/Font"

FACES = [
    FONT_DIR / "NotoSerifSC-Regular.woff2",
    FONT_DIR / "NotoSerifSC-SemiBold.woff2",
    FONT_DIR / "NotoSerifSC-Bold.woff2",
    FONT_DIR / "NotoSansSC-Light.woff2",
    FONT_DIR / "NotoSansSC-Regular.woff2",
    FONT_DIR / "NotoSansSC-Medium.woff2",
    FONT_DIR2 / "HarmonyOS_Sans_SC_Regular.woff2",
    FONT_DIR2 / "HarmonyOS_Sans_SC_Medium.woff2",
    FONT_DIR2 / "HarmonyOS_Sans_SC_Bold.woff2",
]


def site_charset() -> set[int]:
    chars: set[int] = set()
    for i in range(0x20, 0x7F):
        chars.add(i)
    for start, end in ((0x3000, 0x303F), (0xFF00, 0xFFEF), (0x2000, 0x206F)):
        chars.update(range(start, end + 1))
    files = (
        glob.glob(str(ROOT / "site/public/**/*.php"), recursive=True)
        + glob.glob(str(ROOT / "site/public/**/*.html"), recursive=True)
        + glob.glob(str(ROOT / "site/src/**/*.js"), recursive=True)
    )
    for path in files:
        try:
            text = Path(path).read_text(encoding="utf-8", errors="ignore")
        except OSError:
            continue
        chars.update(ord(c) for c in text if ord(c) >= 0x80)
    try:
        data = json.loads((ROOT / "content/site-content.json").read_text(encoding="utf-8"))
        chars.update(ord(c) for c in json.dumps(data, ensure_ascii=False) if ord(c) >= 0x80)
    except (OSError, ValueError):
        pass
    return chars


def main() -> int:
    chars = site_charset()
    cjk = [c for c in chars if 0x4E00 <= c <= 0x9FFF]
    print(f"charset: {len(chars)} codepoints ({len(cjk)} CJK)")
    options = Options()
    options.layout_features = ["*"]
    options.name_IDs = ["*"]
    options.notdef_outline = True
    options.desubroutinize = True
    options.flavor = "woff2"
    total_in = total_out = 0
    for face in FACES:
        if not face.is_file():
            print(f"skip missing {face}")
            continue
        font = TTFont(str(face))
        sub = Subsetter(options=options)
        sub.populate(unicodes=sorted(chars))
        sub.subset(font)
        out = face.with_name(face.stem + ".web.woff2")
        font.save(str(out))
        font.close()
        before, after = face.stat().st_size, out.stat().st_size
        total_in += before
        total_out += after
        print(f"{face.name:40s} {before/1024:8.1f}KB -> {after/1024:7.1f}KB")
    print(f"TOTAL {total_in/1024/1024:.1f}MB -> {total_out/1024/1024:.2f}MB")
    return 0


if __name__ == "__main__":
    sys.exit(main())
