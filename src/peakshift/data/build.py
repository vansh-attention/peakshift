"""Turn cached IEX JSON into one tidy 15-minute parquet table."""

from __future__ import annotations

import json

import pandas as pd

from peakshift.data.iex import RAW_DIR, ROOT

PROCESSED = ROOT / "data" / "processed"
NUMERIC = ["purchase_bid", "sell_bid", "mcv", "final_scheduled_volume", "mcp"]


def load_raw(market: str = "dam") -> pd.DataFrame:
    frames = []
    for path in sorted(RAW_DIR.glob(f"{market}_*.json")):
        rows = json.loads(path.read_text(encoding="utf-8"))
        if rows:
            frames.append(pd.DataFrame(rows))
    if not frames:
        raise FileNotFoundError(f"No cached {market} data in {RAW_DIR}. Run peakshift.data.iex first.")
    return pd.concat(frames, ignore_index=True)


def tidy(raw: pd.DataFrame) -> pd.DataFrame:
    df = raw.copy()
    for col in NUMERIC:
        df[col] = pd.to_numeric(df[col], errors="coerce")
    df["date"] = pd.to_datetime(df["date"], format="%d-%m-%Y")
    start = df["period"].str.slice(0, 5)
    df["ts"] = df["date"] + pd.to_timedelta(start + ":00")
    df["block"] = (df["ts"].dt.hour * 4 + df["ts"].dt.minute // 15).astype(int)
    df["congestion"] = df["congestion"].astype(str).str.upper().eq("YES")
    # Price cap regime: Rs 20/kWh in early data, Rs 10/kWh later. Infer per day from the max observed.
    daily_max = df.groupby("date")["mcp"].transform("max")
    df["cap"] = 10000
    df.loc[daily_max > 10000, "cap"] = 20000
    df = df.drop_duplicates("ts").sort_values("ts").reset_index(drop=True)
    return df[["ts", "date", "block", "mcp", "mcv", "purchase_bid", "sell_bid", "final_scheduled_volume", "congestion", "cap"]]


def check(df: pd.DataFrame) -> dict:
    per_day = df.groupby("date").size()
    return {
        "rows": len(df),
        "days": int(per_day.size),
        "first": str(df["date"].min().date()),
        "last": str(df["date"].max().date()),
        "days_not_96_blocks": int((per_day != 96).sum()),
        "missing_mcp": int(df["mcp"].isna().sum()),
        "days_with_20k_cap": int(df.loc[df["cap"] == 20000, "date"].nunique()),
    }


def build(market: str = "dam") -> pd.DataFrame:
    df = tidy(load_raw(market))
    PROCESSED.mkdir(parents=True, exist_ok=True)
    df.to_parquet(PROCESSED / f"{market}_15min.parquet", index=False)
    return df


if __name__ == "__main__":
    out = build("dam")
    print(check(out))
