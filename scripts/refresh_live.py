"""Bring PeakShift up to the latest IEX clearing, then forecast the days after the backtest.

IEX clears day D around 1 pm IST on D-1, so after a refresh the game can play every cleared day,
plus one open day: the first day not cleared yet ("tomorrow" before 1 pm, the day after once
tomorrow has cleared). That day is planned now and scored once its prices arrive.

Run (then restart the API, which reads the data once at start):
    PYTHONPATH=src .venv/Scripts/python.exe scripts/refresh_live.py            # fetch + forecast
    PYTHONPATH=src .venv/Scripts/python.exe scripts/refresh_live.py --offline  # forecast only

Offline or if IEX does not answer, it forecasts from the data already cached. Needs lightgbm
(requirements-dev.txt); the API itself only reads the parquet this writes.
"""

from __future__ import annotations

import sys
from datetime import date, timedelta
from pathlib import Path

_SRC = Path(__file__).resolve().parents[1] / "src"
if str(_SRC) not in sys.path:
    sys.path.insert(0, str(_SRC))

import pandas as pd  # noqa: E402

from peakshift import forecast  # noqa: E402
from peakshift.backtest import day_matrix, load_prices  # noqa: E402
from peakshift.data import build, iex  # noqa: E402


def main(argv: list[str]) -> int:
    if "--offline" not in argv:
        try:
            iex.fetch_history(date.today() + timedelta(days=1))
        except Exception as e:  # no network at the venue: keep going with the cached months
            print(f"IEX fetch failed ({e}); forecasting from the cached data")
        print(build.check(build.build("dam")))
    live = forecast.live_forecasts()
    settled = day_matrix(load_prices("dam")).index.max()
    open_day = settled + pd.Timedelta(days=1)
    days = sorted(pd.to_datetime(live["date"]).dt.date.unique()) if len(live) else []
    print(f"Prices cleared up to {settled.date()}; open day (planned, not scored yet): {open_day.date()}")
    print(f"Live forecast days: {', '.join(map(str, days)) or 'none'}")
    if not days or days[-1] != open_day.date():
        print("Warning: no forecast for the open day")
        return 1
    print("Restart the API (start.bat) to load the new days.")
    return 0


if __name__ == "__main__":
    raise SystemExit(main(sys.argv[1:]))
