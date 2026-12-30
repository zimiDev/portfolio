"""Refresh the last validated public LeetCode snapshot."""

import json
import time
from datetime import datetime, timezone
from email.utils import parsedate_to_datetime
from pathlib import Path
from urllib.error import HTTPError, URLError
from urllib.request import Request, urlopen

ENDPOINT = "https://alfa-leetcode-api.onrender.com/zimidev/solved"
FIELDS = ("solvedProblem", "easySolved", "mediumSolved", "hardSolved")
RETRYABLE = {429, 500, 502, 503, 504}
MAX_ATTEMPTS = 3
MAX_DELAY = 60


def retry_delay(error, attempt):
    """Honor Retry-After; do not retry sooner than a server requests."""
    delay = 5 * 2 ** attempt
    value = error.headers.get("Retry-After") if isinstance(error, HTTPError) else None
    if value:
        try:
            seconds = int(value)
        except ValueError:
            try:
                until = parsedate_to_datetime(value)
                seconds = (until - datetime.now(timezone.utc)).total_seconds()
            except (TypeError, ValueError, OverflowError):
                seconds = 0
        delay = max(delay, seconds)
    return delay


def fetch_stats():
    request = Request(ENDPOINT, headers={"User-Agent": "zimi.uz-public-stats"})
    for attempt in range(MAX_ATTEMPTS):
        try:
            with urlopen(request, timeout=35) as response:
                data = json.load(response)
            break
        except (HTTPError, URLError, TimeoutError) as error:
            if isinstance(error, HTTPError) and error.code not in RETRYABLE:
                raise
            delay = retry_delay(error, attempt)
            if attempt == MAX_ATTEMPTS - 1 or delay > MAX_DELAY:
                raise
            print(f"Temporary LeetCode API failure; retrying in {delay:.0f}s", flush=True)
            time.sleep(delay)

    stats = {key: data[key] for key in FIELDS}
    if (
        any(type(value) is not int or value < 0 for value in stats.values())
        or stats[FIELDS[0]] != sum(stats[key] for key in FIELDS[1:])
    ):
        raise ValueError("Invalid LeetCode statistics")
    return stats


def refresh(path=Path("data/leetcode.json")):
    stats = fetch_stats()
    previous = json.loads(path.read_text())
    now = datetime.now(timezone.utc)
    last = datetime.fromisoformat(previous["checkedAt"].replace("Z", "+00:00"))
    if last.tzinfo is None:
        last = last.replace(tzinfo=timezone.utc)
    if any(stats[key] != previous.get(key) for key in FIELDS) or (
        now - last
    ).total_seconds() >= 86400:
        stats["checkedAt"] = now.isoformat()
        path.write_text(json.dumps(stats, indent=2) + "\n")


if __name__ == "__main__":
    refresh()
