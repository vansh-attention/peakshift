"""Daily backtest of dispatch strategies, each valued at the actual IEX clearing price.

Strategies
- perfect: optimise on the actual prices (hindsight upper bound)
- naive: fixed rule, charge 11:00-15:00, discharge 18:00-22:00
- forecast: optimise on a forecast made the day before, then value at actual prices
"""

from __future__ import annotations

from typing import Callable

import pandas as pd

from peakshift.data.build import PROCESSED
from peakshift.optimize.dispatch import Battery, naive_schedule, optimise_day, schedule_value


def load_prices(market: str = "dam") -> pd.DataFrame:
    return pd.read_parquet(PROCESSED / f"{market}_15min.parquet")


def day_matrix(df: pd.DataFrame) -> pd.DataFrame:
    """Rows = dates, columns = blocks 0..95, values = MCP. Days with gaps are dropped."""
    m = df.pivot_table(index="date", columns="block", values="mcp")
    return m.dropna()


def run_backtest(
    prices: pd.DataFrame,
    battery: Battery = Battery(),
    forecasts: pd.DataFrame | None = None,
    start=None,
    end=None,
    progress: Callable[[float], None] | None = None,
) -> pd.DataFrame:
    """prices: day matrix of actual MCP. forecasts: same shape (P50), optional."""
    days = prices.index
    if start is not None:
        days = days[days >= pd.Timestamp(start)]
    if end is not None:
        days = days[days <= pd.Timestamp(end)]
    naive = naive_schedule(battery)
    rows = []
    for i, d in enumerate(days):
        actual = prices.loc[d].to_numpy()
        row = {
            "date": d,
            "perfect_rs": schedule_value(optimise_day(actual, battery), actual, battery)["net_rs"],
            "naive_rs": schedule_value(naive, actual, battery)["net_rs"],
            "spread_rs_mwh": actual.max() - actual.min(),
        }
        if forecasts is not None and d in forecasts.index:
            fc = forecasts.loc[d].to_numpy()
            row["forecast_rs"] = schedule_value(optimise_day(fc, battery), actual, battery)["net_rs"]
        rows.append(row)
        if progress and i % 20 == 0:
            progress((i + 1) / len(days))
    out = pd.DataFrame(rows).set_index("date")
    return out


def summarise(bt: pd.DataFrame) -> dict:
    s = {"days": len(bt), "perfect_rs": bt["perfect_rs"].sum(), "naive_rs": bt["naive_rs"].sum()}
    s["naive_capture"] = s["naive_rs"] / s["perfect_rs"] if s["perfect_rs"] else float("nan")
    if "forecast_rs" in bt:
        f = bt["forecast_rs"].dropna()
        s["forecast_rs"] = f.sum()
        s["forecast_capture"] = f.sum() / bt.loc[f.index, "perfect_rs"].sum()
        s["forecast_vs_naive"] = f.sum() / bt.loc[f.index, "naive_rs"].sum() - 1
    return s
