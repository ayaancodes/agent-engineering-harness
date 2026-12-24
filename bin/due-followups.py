#!/usr/bin/env python3
"""List due follow-ups from an operator's local Markdown register."""
import argparse
from datetime import date, datetime
from pathlib import Path
import re
from zoneinfo import ZoneInfo, ZoneInfoNotFoundError

HEADER = ["Item", "State", "Next action and checkpoint", "Source", "Review cadence"]


def due_followups(register, today):
    in_table = False
    found_table = False
    due = {}
    for number, line in enumerate(register.splitlines(), start=1):
        line = line.strip()
        if not line.startswith("|"):
            in_table = False
            continue

        cells = [cell.strip() for cell in re.split(r"(?<!\\)\|", line[1:].removesuffix("|"))]
        if cells == HEADER:
            in_table = found_table = True
            continue
        if not in_table:
            continue
        if len(cells) != len(HEADER):
            raise ValueError(f"Line {number} must have five columns")

        item, _, action, _, cadence = cells
        if cadence in {"", "---"} or re.fullmatch(r":?-{3,}:?", cadence):
            continue
        parts = cadence.split()
        if len(parts) != 2 or parts[0] not in {"daily", "weekly", "once"}:
            raise ValueError(f"Line {number} must use daily, weekly or once followed by a date")
        frequency, start = parts
        try:
            days = (today - date.fromisoformat(start)).days
        except ValueError:
            raise ValueError(f"Line {number} has an invalid review date") from None
        if not item or not action:
            raise ValueError(f"Line {number} needs an item and next action")
        if days < 0:
            continue
        if frequency == "daily" or (frequency == "weekly" and days % 7 == 0) or days == 0:
            due.setdefault(item.casefold(), (item, action))

    if not found_table:
        raise ValueError("Follow-up table header is missing")
    return list(due.values())


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("register", type=Path)
    parser.add_argument("--date", type=date.fromisoformat, help="Use a fixed date for a dry run")
    parser.add_argument("--timezone", default="America/Toronto", help="IANA time zone for today's date")
    args = parser.parse_args()
    try:
        timezone = ZoneInfo(args.timezone)
        today = args.date or datetime.now(timezone).date()
        rows = due_followups(args.register.read_text(encoding="utf-8"), today)
    except (OSError, ValueError, ZoneInfoNotFoundError) as error:
        parser.error(str(error))

    for item, action in rows:
        print(f"- {item} — {action}")


if __name__ == "__main__":
    main()
