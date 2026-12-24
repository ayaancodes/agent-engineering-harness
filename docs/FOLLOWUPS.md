# Filter follow-ups for a daily brief

Use Python 3.9+ with an IANA time zone database. Keep a real register outside the
repository. The script reads it locally, outputs the due items and next actions,
and makes no changes to the register.

Copy the header from [the fictional register](../examples/followups.md). Leave
the cadence blank for items that do not need a reminder. Use `daily YYYY-MM-DD`
for open urgent items, `weekly YYYY-MM-DD` for regular follow-ups, or
`once YYYY-MM-DD` for an item parked until a specific date. Clear the cadence
when the follow-up is complete. Escape a pipe within a cell as `\|`.

```sh
python3 bin/due-followups.py examples/followups.md --date 2030-01-09
python3 -B -m unittest discover -s test -p test_due_followups.py
```

Omit `--date` to use today's date in America/Toronto or pass `--timezone` to use
another IANA zone. An empty successful result means no items are due. Weekly
and one-time reminders match their scheduled dates. If a run is missed, update
the register when you reschedule the item. Run the command from an existing
scheduler or brief if desired.
