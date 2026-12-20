#!/usr/bin/env python3
"""Idempotent content migration; report changes by default, apply only with --apply."""
from __future__ import annotations
import argparse
import difflib
import json
from pathlib import Path
from content_schema import normalize_content

ROOT = Path(__file__).resolve().parents[1]

def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--file", type=Path, default=ROOT / "content/site-content.json")
    parser.add_argument("--apply", action="store_true", help="write normalized content after creating a backup")
    args = parser.parse_args()
    path = args.file.resolve()
    before = path.read_text(encoding="utf-8")
    raw = json.loads(before)
    normalized = normalize_content(raw)
    after = json.dumps(normalized, ensure_ascii=False, indent=2) + "\n"
    if before == after:
        print("No migration changes required.")
        return 0
    print("".join(difflib.unified_diff(before.splitlines(True), after.splitlines(True), fromfile=str(path), tofile=str(path) + " (normalized)")))
    if not args.apply:
        print("Dry-run only; pass --apply to write after backup.")
        return 0
    backup = path.with_suffix(path.suffix + ".bak")
    if backup.exists():
        raise SystemExit(f"Refusing to overwrite existing backup: {backup}")
    backup.write_text(before, encoding="utf-8")
    path.write_text(after, encoding="utf-8")
    print(f"Normalized content written. Backup: {backup}")
    return 0

if __name__ == "__main__":
    raise SystemExit(main())
