#!/usr/bin/env python3
"""
Decides whether a scheduled run has anything to do.

GitHub starts scheduled workflows whenever it has room: for this repo, 4 to
22 hours late, and some never start. So the data workflows don't rely on one
trigger at the right time. They trigger every hour, each trigger lands
whenever it lands, and this script lets the first one after an update is due
do the work. The rest stop here, in a few seconds.

  nfl   due when nflverse has published play-by-play since our last build
        (about 10:04 UTC daily, plus several times on game days), or when the
        last build is over a day old. The daily build matters in the
        offseason too: GitHub turns schedules off in a repo that goes 60 days
        without a commit.
  ncaa  due when one of the times in ncaa_slots() has passed since our last
        build. Each slot is used once, so hourly triggers spend no more
        CollegeFootballData.com calls than one run per slot would.

Prints run=true|false (and mode=daily|weekend for ncaa), and adds both to
$GITHUB_OUTPUT for the workflow. Standard library only, so it can run before
anything is installed.

Usage: python3 scripts/update_due.py nfl|ncaa
"""

import datetime
import json
import os
import pathlib
import sys
import urllib.request
import zoneinfo

UTC = datetime.timezone.utc
ROOT = pathlib.Path(__file__).resolve().parent.parent
NFL_TIMESTAMP_URL = "https://github.com/nflverse/nflverse-data/releases/download/pbp/timestamp.json"
NFL_MAX_AGE = datetime.timedelta(hours=24)

NCAA_DAILY = datetime.time(12, 0)                               # 6 or 7am Central
NCAA_WEEKEND = (datetime.time(4, 30), datetime.time(8, 30))     # Sunday: Saturday's games, then the late ones
NCAA_DAILY_MONTHS = (8, 9, 10, 11, 12, 1)
NCAA_WEEKEND_MONTHS = (9, 10, 11, 12, 1)


def last_build(meta_path):
    try:
        return datetime.datetime.fromisoformat(json.loads(meta_path.read_text())["last_updated"])
    except (OSError, ValueError, KeyError):
        return None


def parse_nflverse_time(text):
    """'2026-12-29 05:02:58 EST' (always New York time) -> aware datetime."""
    naive = datetime.datetime.strptime(text[:19], "%Y-%m-%d %H:%M:%S")
    return naive.replace(tzinfo=zoneinfo.ZoneInfo("America/New_York"))


def nfl_published():
    try:
        with urllib.request.urlopen(NFL_TIMESTAMP_URL, timeout=30) as resp:
            return parse_nflverse_time(json.load(resp)["last_updated"])
    except (OSError, ValueError, KeyError, TypeError) as exc:
        print(f"warning: couldn't read nflverse's timestamp ({exc}); going by age alone", file=sys.stderr)
        return None


def nfl_due(now, last, published):
    if last is None:
        return True, "no earlier build"
    if published and published > last:
        return True, f"nflverse published {published.astimezone(UTC):%Y-%m-%d %H:%M} UTC"
    if now - last > NFL_MAX_AGE:
        return True, "last build is over a day old"
    return False, "nothing new from nflverse"


def ncaa_slots(day):
    slots = []
    if day.month in NCAA_WEEKEND_MONTHS and day.weekday() == 6:
        slots += [(datetime.datetime.combine(day, t, UTC), "weekend") for t in NCAA_WEEKEND]
    if day.month in NCAA_DAILY_MONTHS:
        slots.append((datetime.datetime.combine(day, NCAA_DAILY, UTC), "daily"))
    return slots


def ncaa_due(now, last):
    """(due, mode, reason). A missed daily slot is never replaced by a later
    weekend one, since weekend mode does less."""
    today = now.astimezone(UTC).date()
    missed = [(t, mode) for back in (1, 0) for t, mode in ncaa_slots(today - datetime.timedelta(days=back))
              if t <= now and (last is None or t > last)]
    if not missed:
        return False, "daily", "no update due since the last build"
    mode = "daily" if any(m == "daily" for _, m in missed) else "weekend"
    return True, mode, f"{missed[-1][0]:%Y-%m-%d %H:%M} UTC update is due"


def main():
    if len(sys.argv) != 2 or sys.argv[1] not in ("nfl", "ncaa"):
        sys.exit("usage: update_due.py nfl|ncaa")
    now = datetime.datetime.now(UTC)
    if sys.argv[1] == "nfl":
        due, reason = nfl_due(now, last_build(ROOT / "data" / "meta.json"), nfl_published())
        out = {"run": due}
    else:
        due, mode, reason = ncaa_due(now, last_build(ROOT / "data" / "ncaa" / "meta.json"))
        out = {"run": due, "mode": mode}
    lines = [f"{k}={str(v).lower()}" for k, v in out.items()]
    print(f"{reason}: {' '.join(lines)}")
    if os.environ.get("GITHUB_OUTPUT"):
        with open(os.environ["GITHUB_OUTPUT"], "a") as fh:
            fh.write("\n".join(lines) + "\n")


if __name__ == "__main__":
    main()
