#!/usr/bin/env python3
"""Merge legacy milestones into loveDays; dry-run unless --apply is supplied."""
from __future__ import annotations
import argparse
import difflib
import json
from pathlib import Path

ROOT = Path(__file__).resolve().parents[1]


def migrate(document):
    if not isinstance(document, dict):
        raise TypeError("site-content must be an object")
    output = dict(document)
    days = list(output.get("loveDays") or []) if isinstance(output.get("loveDays"), list) else []
    seen = {(str(item.get("title", "")).strip(), str(item.get("date", "")).strip())
            for item in days if isinstance(item, dict)}
    for item in output.get("milestones", []) if isinstance(output.get("milestones"), list) else []:
        if not isinstance(item, dict):
            continue
        key = (str(item.get("title", "")).strip(), str(item.get("date", "")).strip())
        if key not in seen:
            days.append(dict(item))
            seen.add(key)
    output["loveDays"] = days
    output["milestones"] = []
    output["events"] = [
        {key: value for key, value in item.items() if key != "icon"}
        if isinstance(item, dict) else item
        for item in output.get("events", [])
    ] if isinstance(output.get("events"), list) else []
    output["status"] = [
        {key: value for key, value in item.items() if key != "emoji"}
        if isinstance(item, dict) else item
        for item in output.get("status", [])
    ] if isinstance(output.get("status"), list) else []
    return output


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--file", type=Path, default=ROOT / "content/site-content.json")
    parser.add_argument("--apply", action="store_true", help="write migrated content after creating a backup")
    args = parser.parse_args()
    path = args.file.resolve()
    before = path.read_text(encoding="utf-8")
    after = json.dumps(migrate(json.loads(before)), ensure_ascii=False, indent=2) + "\n"
    if before == after:
        print("No migration changes required.")
        return 0
    print("".join(difflib.unified_diff(before.splitlines(True), after.splitlines(True), fromfile=str(path), tofile=str(path) + " (migrated)")))
    if not args.apply:
        print("Dry-run only; pass --apply to write after backup.")
        return 0
    backup = path.with_suffix(path.suffix + ".bak")
    if backup.exists():
        raise SystemExit(f"Refusing to overwrite existing backup: {backup}")
    backup.write_text(before, encoding="utf-8")
    path.write_text(after, encoding="utf-8")
    print(f"Migration written. Backup: {backup}")
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
