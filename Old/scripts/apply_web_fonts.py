#!/usr/bin/env python3
"""Prefer the small .web.woff2 subsets on the public site (CRLF-safe)."""
from __future__ import annotations

from pathlib import Path

ROOT = Path(__file__).resolve().parent.parent
PUBLIC = ROOT / "site/public"
FONTS_CSS = PUBLIC / "Style/vendor/google-fonts/fonts.css"
EXCLUDE = {
    PUBLIC / "Style/vendor/google-fonts/fonts.css",
    PUBLIC / "Style/vendor/google-fonts/fonts-non-google.css",
}

WEB_FACES = """/* ----- 站点用字子集：首屏只下载小字体，缺字时自动回退到上面的大字体 ----- */
@font-face{font-family:'Noto Serif SC Web';font-style:normal;font-weight:400;font-display:swap;src:url('NotoSerifSC-Regular.web.woff2') format('woff2')}
@font-face{font-family:'Noto Serif SC Web';font-style:normal;font-weight:600;font-display:swap;src:url('NotoSerifSC-SemiBold.web.woff2') format('woff2')}
@font-face{font-family:'Noto Serif SC Web';font-style:normal;font-weight:700;font-display:swap;src:url('NotoSerifSC-Bold.web.woff2') format('woff2')}
@font-face{font-family:'Noto Sans SC Web';font-style:normal;font-weight:300;font-display:swap;src:url('NotoSansSC-Light.web.woff2') format('woff2')}
@font-face{font-family:'Noto Sans SC Web';font-style:normal;font-weight:400;font-display:swap;src:url('NotoSansSC-Regular.web.woff2') format('woff2')}
@font-face{font-family:'Noto Sans SC Web';font-style:normal;font-weight:500;font-display:swap;src:url('NotoSansSC-Medium.web.woff2') format('woff2')}
@font-face{font-family:'HarmonyOS-Sans Web';font-style:normal;font-weight:400;font-display:swap;src:url('../../Font/HarmonyOS_Sans_SC_Regular.web.woff2') format('woff2')}
@font-face{font-family:'HarmonyOS-Sans Web';font-style:normal;font-weight:500;font-display:swap;src:url('../../Font/HarmonyOS_Sans_SC_Medium.web.woff2') format('woff2')}
@font-face{font-family:'HarmonyOS-Sans Web';font-style:normal;font-weight:700;font-display:swap;src:url('../../Font/HarmonyOS_Sans_SC_Bold.web.woff2') format('woff2')}
"""

REPLACEMENTS = [
    ("'Noto Serif SC'", "'Noto Serif SC Web', 'Noto Serif SC'"),
    ("'Noto Sans SC'", "'Noto Sans SC Web', 'Noto Sans SC'"),
    ("'HarmonyOS-Sans'", "'HarmonyOS-Sans Web', 'HarmonyOS-Sans'"),
    ("\"Noto Serif SC\"", "\"Noto Serif SC Web\", \"Noto Serif SC\""),
    ("\"Noto Sans SC\"", "\"Noto Sans SC Web\", \"Noto Sans SC\""),
    ("\"HarmonyOS-Sans\"", "\"HarmonyOS-Sans Web\", \"HarmonyOS-Sans\""),
]


def main() -> int:
    raw = FONTS_CSS.read_bytes().decode("utf-8")
    if "Noto Serif SC Web" not in raw:
        nl = "\r\n" if "\r\n" in raw else "\n"
        body = WEB_FACES.replace("\r\n", "\n").replace("\n", nl)
        raw = raw.rstrip("\r\n") + nl + body
        FONTS_CSS.write_bytes(raw.encode("utf-8"))
        print(f"appended web faces to {FONTS_CSS.relative_to(ROOT)}")
    total = 0
    for page in PUBLIC.rglob("*"):
        if not page.is_file() or page.suffix.lower() not in {".php", ".html", ".css", ".js"}:
            continue
        if page in EXCLUDE:
            continue
        try:
            text = page.read_bytes().decode("utf-8")
        except UnicodeDecodeError:
            continue
        new = text
        for old, repl in REPLACEMENTS:
            new = new.replace(old, repl)
        if new != text:
            page.write_bytes(new.encode("utf-8"))
            total += 1
    print(f"rewrote font-family references in {total} files")
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
