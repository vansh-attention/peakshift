"""Fetch Indian Energy Exchange (IEX) market-snapshot data and cache it locally.

Source: https://www.iexindia.com (public market snapshot API). Data is cached under
data/raw/ and the fetcher waits between calls, so the API is hit once per month of data.
"""

from __future__ import annotations

import json
import time
from datetime import date, timedelta
from pathlib import Path

import requests

API = "https://www.iexindia.com/api/v1/{market}/market-snapshot"
HEADERS = {"User-Agent": "Mozilla/5.0 (academic prototype; Buildathon)"}
ROOT = Path(__file__).resolve().parents[3]
RAW_DIR = ROOT / "data" / "raw"
FIRST_DAY = date(2022, 4, 1)  # 15-minute blocks exist from this delivery day on


def _fmt(d: date) -> str:
    return d.strftime("%d-%m-%Y")


def fetch_range(start: date, end: date, market: str = "dam", retries: int = 3) -> list[dict]:
    """Return the 15-minute rows between start and end (inclusive)."""
    params = {"interval": "ONE_FOURTH_HOUR", "fromDate": _fmt(start), "toDate": _fmt(end)}
    for attempt in range(retries):
        try:
            r = requests.get(API.format(market=market), params=params, headers=HEADERS, timeout=60)
            r.raise_for_status()
            body = r.json()
            if body.get("statusCode") != 200:
                raise RuntimeError(body.get("message"))
            return body["data"]
        except Exception:  # network blips: back off and retry
            if attempt == retries - 1:
                raise
            time.sleep(5 * (attempt + 1))
    return []


def month_windows(start: date, end: date):
    """Yield (first_day, last_day) for each calendar month in [start, end]."""
    cur = start.replace(day=1)
    while cur <= end:
        nxt = (cur.replace(day=28) + timedelta(days=4)).replace(day=1)
        yield max(cur, start), min(nxt - timedelta(days=1), end)
        cur = nxt


def fetch_history(end: date, market: str = "dam", start: date = FIRST_DAY, pause: float = 2.0) -> None:
    """Cache one JSON file per month. Completed past months are not re-fetched."""
    RAW_DIR.mkdir(parents=True, exist_ok=True)
    for a, b in month_windows(start, end):
        path = RAW_DIR / f"{market}_{a:%Y-%m}.json"
        complete = b.month != end.month or b.year != end.year
        if path.exists() and complete:
            continue
        rows = fetch_range(a, b, market)
        path.write_text(json.dumps(rows), encoding="utf-8")
        print(f"{market} {a:%Y-%m}: {len(rows)} rows")
        time.sleep(pause)


if __name__ == "__main__":
    import sys

    last = date.today() - timedelta(days=1)
    for mkt in (sys.argv[1:] or ["dam"]):
        fetch_history(last, market=mkt)
