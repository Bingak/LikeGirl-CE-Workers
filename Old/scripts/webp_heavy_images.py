#!/usr/bin/env python3
"""Convert the three heaviest first-screen images to WebP and rewrite references.

Keeps the original files in place so any stale reference still resolves.
Run with the bundled Python that ships Pillow.
"""
from __future__ import annotations

import re
from pathlib import Path

from PIL import Image

ROOT = Path(__file__).resolve().parent.parent
PUBLIC = ROOT / "site/public"

TARGETS = [
    (PUBLIC / "uploads/me_bgCover.png", 80),
    (PUBLIC / "Style/img/animals.png", 85),
    (PUBLIC / "Style/img/animalBg.jpg", 82),
]

SUFFIXES = {".php", ".html", ".css", ".js", ".json"}


def convert(src: Path, quality: int) -> Path:
    dst = src.with_suffix(".webp")
    if dst.exists() and dst.stat().st_mtime >= src.stat().st_mtime:
        return dst
    with Image.open(src) as img:
        has_alpha = img.mode in ("RGBA", "LA") or (img.mode == "P" and "transparency" in img.info)
        img.save(dst, "WEBP", quality=quality, method=6, lossless=False)
    print(f"{src.relative_to(ROOT)} -> {dst.name} ({src.stat().st_size} -> {dst.stat().st_size} bytes, alpha={has_alpha})")
    return dst


def main() -> int:
    mapping = {}
    for src, quality in TARGETS:
        if not src.exists():
            print(f"skip missing {src.relative_to(ROOT)}")
            continue
        dst = convert(src, quality)
        mapping[src.name] = dst.name
    if not mapping:
        return 1
    changed = 0
    for page in PUBLIC.rglob("*"):
        if not page.is_file() or page.suffix.lower() not in SUFFIXES:
            continue
        text = page.read_bytes().decode("utf-8", errors="strict")
        new = text
        for old, newname in mapping.items():
            new = new.replace(old, newname)
        if new != text:
            page.write_bytes(new.encode("utf-8"))
            changed += 1
    print(f"rewrote references in {changed} files")
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
