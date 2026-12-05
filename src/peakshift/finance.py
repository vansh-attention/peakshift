"""Project economics for a battery: merchant arbitrage vs tender (capacity) contract vs hybrid.

All money in rupees. Every input is an explicit, adjustable assumption.
"""

from __future__ import annotations

from dataclasses import dataclass, replace

import numpy as np
import pandas as pd


@dataclass(frozen=True)
class Project:
    power_mw: float = 1.0
    energy_mwh: float = 2.0
    capex_rs_per_mwh: float = 0.75e7        # installed cost; see note in the app
    vgf_rs_per_mwh: float = 0.0             # viability gap funding grant
    merchant_rs_per_mw_year: float = 30e5   # from the backtest (net of wear), year 1
    tender_rs_per_mw_month: float = 2.3e5   # 2-hour tenders cleared ~1.8-2.4 lakh in 2026
    contracted_share: float = 0.0           # 0 = fully merchant, 1 = fully tender
    om_pct_capex: float = 0.02              # yearly O&M as share of capex
    merchant_decline: float = 0.03          # yearly fall in arbitrage revenue (degradation + spread compression)
    life_years: int = 12
    discount_rate: float = 0.11

    @property
    def capex(self) -> float:
        return self.energy_mwh * (self.capex_rs_per_mwh - self.vgf_rs_per_mwh)


def cashflows(p: Project) -> pd.DataFrame:
    years = np.arange(1, p.life_years + 1)
    merchant = (1 - p.contracted_share) * p.power_mw * p.merchant_rs_per_mw_year * (1 - p.merchant_decline) ** (years - 1)
    tender = p.contracted_share * p.power_mw * p.tender_rs_per_mw_month * 12 * np.ones_like(years, dtype=float)
    om = p.om_pct_capex * p.energy_mwh * p.capex_rs_per_mwh * np.ones_like(years, dtype=float)
    df = pd.DataFrame({"year": years, "merchant": merchant, "tender": tender, "om": -om})
    df["net"] = df["merchant"] + df["tender"] + df["om"]
    return df


def npv(rate: float, flows) -> float:
    flows = np.asarray(flows, dtype=float)
    return float(np.sum(flows / (1 + rate) ** np.arange(len(flows))))


def irr(flows, lo: float = -0.99, hi: float = 1.0) -> float:
    """Bisection IRR; nan if the sign never changes."""
    f_lo, f_hi = npv(lo, flows), npv(hi, flows)
    if np.sign(f_lo) == np.sign(f_hi):
        return float("nan")
    for _ in range(200):
        mid = (lo + hi) / 2
        f_mid = npv(mid, flows)
        if np.sign(f_mid) == np.sign(f_lo):
            lo, f_lo = mid, f_mid
        else:
            hi = mid
    return (lo + hi) / 2


def evaluate(p: Project) -> dict:
    cf = cashflows(p)
    flows = np.concatenate([[-p.capex], cf["net"].to_numpy()])
    cum = np.cumsum(flows)
    paid = np.where(cum >= 0)[0]
    return {
        "capex": p.capex,
        "year1_net": float(cf["net"].iloc[0]),
        "npv": npv(p.discount_rate, flows),
        "irr": irr(flows),
        "payback_years": float(paid[0]) if len(paid) else float("nan"),
    }


def compare(p: Project) -> pd.DataFrame:
    rows = {
        "Merchant (arbitrage only)": evaluate(replace(p, contracted_share=0.0)),
        "Tender (capacity contract)": evaluate(replace(p, contracted_share=1.0)),
        f"Hybrid ({p.contracted_share:.0%} contracted)": evaluate(p),
    }
    return pd.DataFrame(rows).T


def tornado(p: Project, swing: float = 0.2) -> pd.DataFrame:
    """NPV change when each input moves +/- swing (others fixed)."""
    base = evaluate(p)["npv"]
    fields = {
        "Capex": "capex_rs_per_mwh",
        "Merchant revenue": "merchant_rs_per_mw_year",
        "Tender tariff": "tender_rs_per_mw_month",
        "Discount rate": "discount_rate",
        "Yearly revenue decline": "merchant_decline",
        "O&M": "om_pct_capex",
    }
    rows = []
    for label, f in fields.items():
        v = getattr(p, f)
        lo = evaluate(replace(p, **{f: v * (1 - swing)}))["npv"] - base
        hi = evaluate(replace(p, **{f: v * (1 + swing)}))["npv"] - base
        rows.append({"input": label, "low": lo, "high": hi, "range": abs(hi - lo)})
    return pd.DataFrame(rows).sort_values("range")


def breakeven_capex(p: Project) -> float:
    """Capex per MWh (before VGF) at which NPV = 0 for this revenue mix."""
    lo, hi = 1e5, 5e7
    for _ in range(100):
        mid = (lo + hi) / 2
        if evaluate(replace(p, capex_rs_per_mwh=mid))["npv"] > 0:
            lo = mid
        else:
            hi = mid
    return (lo + hi) / 2
