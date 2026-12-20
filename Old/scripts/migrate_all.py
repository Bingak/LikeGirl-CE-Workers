#!/usr/bin/env python3
"""Apply one-time legacy content migrations to site-content.json.

By default this script only reports changes. Pass --apply to write the result;
--dry-run is accepted explicitly for automation and is the default behavior.
"""
from __future__ import annotations

import argparse
import difflib
import json
from pathlib import Path
from typing import Any

ROOT = Path(__file__).resolve().parents[1]
DEFAULT_FILE = ROOT / "content" / "site-content.json"


def _identity(row: dict[str, Any]) -> tuple[str, str]:
    """Use both title and date so same-title, different-date entries survive."""
    return (str(row.get("title") or "").strip(), str(row.get("date") or "").strip())


def migrate_content(source: Any) -> Any:
    """Return migrated content without mutating *source*; safe to run repeatedly."""
    if not isinstance(source, dict):
        raise TypeError("site-content must be an object")

    content = json.loads(json.dumps(source))

    events = content.get("events")
    if isinstance(events, list):
        for event in events:
            if not isinstance(event, dict):
                continue
            if event.get("imgurl") == "0":
                event["imgurl"] = []
            event.setdefault("city", "")
            event.setdefault("coords", [None, None])

    milestones = content.get("milestones")
    if isinstance(milestones, list):
        love_days = content.get("loveDays")
        if not isinstance(love_days, list):
            love_days = []
        merged = list(love_days)
        seen = {_identity(row) for row in merged if isinstance(row, dict)}
        for row in milestones:
            if isinstance(row, dict):
                identity = _identity(row)
                if identity in seen:
                    continue
                seen.add(identity)
            merged.append(row)
        content["loveDays"] = merged
        content["milestones"] = []

    statuses = content.get("status")
    if isinstance(statuses, list):
        for status in statuses:
            if isinstance(status, dict):
                status.pop("emoji", None)

    return content


def main(argv: list[str] | None = None) -> int:
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--file", type=Path, default=DEFAULT_FILE, help="content JSON to migrate")
    mode = parser.add_mutually_exclusive_group()
    mode.add_argument("--dry-run", action="store_true", help="show the diff without writing (default)")
    mode.add_argument("--apply", action="store_true", help="write migrated JSON to the input file")
    args = parser.parse_args(argv)

    path = args.file.resolve()
    before = path.read_text(encoding="utf-8")
    original = json.loads(before)
    migrated = migrate_content(original)
    after = json.dumps(migrated, ensure_ascii=False, indent=2) + "\n"
    if migrated == original:
        print("No migration changes required.")
        return 0

    print("".join(difflib.unified_diff(
        before.splitlines(keepends=True), after.splitlines(keepends=True),
        fromfile=str(path), tofile=f"{path} (migrated)",
    )), end="")
    if not args.apply:
        print("Dry-run only; pass --apply to write changes.")
        return 0

    path.write_text(after, encoding="utf-8")
    print(f"Migrated content written: {path}")
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
