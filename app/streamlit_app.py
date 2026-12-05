"""PeakShift: battery dispatch optimiser on India's power exchange (IEX day-ahead market).

Run:  .venv/Scripts/python.exe -m streamlit run app/streamlit_app.py
"""

from __future__ import annotations

import sys
from dataclasses import replace
from pathlib import Path

import pandas as pd
import plotly.graph_objects as go
import streamlit as st

sys.path.insert(0, str(Path(__file__).resolve().parents[1] / "src"))

from peakshift.backtest import day_matrix, load_prices, run_backtest, summarise  # noqa: E402
from peakshift.data.build import PROCESSED  # noqa: E402
from peakshift.finance import Project, breakeven_capex, cashflows, compare, tornado  # noqa: E402
from peakshift.forecast import metrics  # noqa: E402
from peakshift.optimize.dispatch import Battery, naive_schedule, optimise_day, schedule_value  # noqa: E402

st.set_page_config(page_title="PeakShift", page_icon="⚡", layout="wide")

COL = {"price": "#111827", "charge": "#2563eb", "discharge": "#f59e0b", "band": "rgba(37,99,235,0.15)",
       "perfect": "#16a34a", "forecast": "#2563eb", "naive": "#9ca3af"}


@st.cache_data
def prices_long() -> pd.DataFrame:
    return load_prices("dam")


@st.cache_data
def prices_matrix() -> pd.DataFrame:
    return day_matrix(prices_long())


@st.cache_data
def forecasts() -> pd.DataFrame:
    return pd.read_parquet(PROCESSED / "forecast_dam.parquet")


@st.cache_data
def forecast_matrix(col: str) -> pd.DataFrame:
    return forecasts().pivot_table(index="date", columns="block", values=col).dropna()


@st.cache_data(show_spinner="Running the backtest: 3 strategies × every day…")
def cached_backtest(battery: Battery, start, end) -> pd.DataFrame:
    return run_backtest(prices_matrix(), battery, forecasts=forecast_matrix("p50"), start=start, end=end)


def rs(x: float) -> str:
    return f"₹{x:,.0f}"


def lakh(x: float) -> str:
    return f"₹{x / 1e5:,.1f} lakh"


def crore(x: float) -> str:
    return f"₹{x / 1e7:,.2f} Cr"


LABELS = [f"{b // 4:02d}:{(b % 4) * 15:02d}" for b in range(96)]
LAYOUT = dict(margin=dict(l=10, r=10, t=10, b=10), legend=dict(orientation="h", y=1.08), hovermode="x unified")

# ---------------- sidebar: battery assumptions ----------------
st.sidebar.header("Battery")
power = st.sidebar.number_input("Power (MW)", 0.5, 100.0, 1.0, 0.5)
hours = st.sidebar.select_slider("Duration (hours)", options=[1, 2, 4], value=2)
rte = st.sidebar.slider("Round-trip efficiency", 0.75, 0.95, 0.88, 0.01)
cycles = st.sidebar.select_slider("Max cycles per day", options=[1.0, 1.5, 2.0], value=1.0)
wear = st.sidebar.slider("Wear cost (₹ per MWh discharged)", 0, 3000, 500, 100)
battery = Battery(power_mw=power, energy_mwh=power * hours, rte=rte, cycles_per_day=cycles, deg_cost_rs_per_mwh=wear)
st.sidebar.caption("Stated assumptions. Prices are real IEX day-ahead clearing prices (₹/MWh, 15-minute blocks). The battery is a price-taker: a few MW against GWs cleared.")

st.title("⚡ PeakShift")
st.caption("India's solar makes midday power cheap and evenings scarce. PeakShift forecasts tomorrow's IEX prices, plans when a battery should charge and sell, and proves the ₹ on real data.")

df = prices_long()
mat = prices_matrix()
fc = forecasts()
f50 = forecast_matrix("p50")

tab_day, tab_bt, tab_fin, tab_data = st.tabs(["① Tomorrow's plan", "② Backtest proof", "③ Investment case", "The market"])

# ---------------- ① daily plan ----------------
with tab_day:
    day = st.date_input("Delivery day", value=f50.index.max().date(), min_value=f50.index.min().date(), max_value=f50.index.max().date())
    d = pd.Timestamp(day)
    if d not in f50.index or d not in mat.index:
        st.warning("No forecast for that day.")
    else:
        actual = mat.loc[d].to_numpy()
        fday = fc[fc["date"] == d].sort_values("block")
        plan = optimise_day(fday["p50"].to_numpy(), battery)
        v_fc = schedule_value(plan, actual, battery)
        v_perfect = schedule_value(optimise_day(actual, battery), actual, battery)
        v_naive = schedule_value(naive_schedule(battery), actual, battery)
        c1, c2, c3, c4 = st.columns(4)
        c1.metric("PeakShift plan (made the day before)", rs(v_fc["net_rs"]), f"{v_fc['net_rs'] / v_naive['net_rs'] - 1:+.0%} vs naive" if v_naive["net_rs"] > 0 else None)
        c2.metric("Naive rule (charge 11–15, sell 18–22)", rs(v_naive["net_rs"]))
        c3.metric("Perfect hindsight (upper bound)", rs(v_perfect["net_rs"]))
        c4.metric("Captured of perfect", f"{v_fc['net_rs'] / v_perfect['net_rs']:.0%}" if v_perfect["net_rs"] > 0 else "–")

        fig = go.Figure()
        fig.add_scatter(x=LABELS, y=fday["hi80"], line=dict(width=0), showlegend=False, hoverinfo="skip")
        fig.add_scatter(x=LABELS, y=fday["lo80"], fill="tonexty", fillcolor=COL["band"], line=dict(width=0), name="Forecast 80% band (conformal)")
        fig.add_scatter(x=LABELS, y=fday["p50"], name="Forecast P50", line=dict(color=COL["forecast"], dash="dash"))
        fig.add_scatter(x=LABELS, y=actual, name="Actual clearing price", line=dict(color=COL["price"], width=2))
        fig.add_bar(x=LABELS, y=-plan["charge_mw"], name="Charge (MW)", marker_color=COL["charge"], yaxis="y2", opacity=0.5)
        fig.add_bar(x=LABELS, y=plan["discharge_mw"], name="Discharge (MW)", marker_color=COL["discharge"], yaxis="y2", opacity=0.8)
        fig.update_layout(height=460, barmode="relative", yaxis=dict(title="₹/MWh"),
                          yaxis2=dict(title="MW", overlaying="y", side="right", showgrid=False, range=[-battery.power_mw * 3, battery.power_mw * 3]), **LAYOUT)
        st.plotly_chart(fig, width="stretch")
        st.caption("The plan is optimised on the P50 forecast (known the day before) and then paid at the actual clearing prices.")

# ---------------- ② backtest ----------------
with tab_bt:
    c1, c2 = st.columns(2)
    start = c1.date_input("From", value=f50.index.min().date(), min_value=f50.index.min().date(), max_value=f50.index.max().date())
    end = c2.date_input("To", value=f50.index.max().date(), min_value=f50.index.min().date(), max_value=f50.index.max().date())
    bt = cached_backtest(battery, pd.Timestamp(start), pd.Timestamp(end))
    s = summarise(bt)
    yrs = max(s["days"] / 365.25, 1e-9)
    c1, c2, c3, c4 = st.columns(4)
    c1.metric("PeakShift captures", f"{s['forecast_capture']:.1%}", "of the perfect-hindsight profit")
    c2.metric("Naive rule captures", f"{s['naive_capture']:.1%}")
    c3.metric("PeakShift vs naive", f"{s['forecast_vs_naive']:+.0%}", "more ₹ for the same battery")
    c4.metric("PeakShift per MW-year", lakh(s["forecast_rs"] / yrs / battery.power_mw))
    cum = bt[["perfect_rs", "forecast_rs", "naive_rs"]].cumsum()
    fig = go.Figure()
    fig.add_scatter(x=cum.index, y=cum["perfect_rs"], name="Perfect hindsight", line=dict(color=COL["perfect"]))
    fig.add_scatter(x=cum.index, y=cum["forecast_rs"], name="PeakShift (forecast + optimiser)", line=dict(color=COL["forecast"], width=3))
    fig.add_scatter(x=cum.index, y=cum["naive_rs"], name="Naive rule", line=dict(color=COL["naive"]))
    fig.update_layout(height=400, yaxis_title="Cumulative ₹ (net of wear)", **LAYOUT)
    st.plotly_chart(fig, width="stretch")
    st.subheader("How good is the forecast?")
    st.caption(f"Out-of-sample, retrained monthly, {fc['date'].nunique()} days × 96 blocks. Conformal calibration fixes the band to its 80% target.")
    m = metrics(fc[(fc["date"] >= pd.Timestamp(start)) & (fc["date"] <= pd.Timestamp(end))])
    st.dataframe(m.style.format(lambda v: "–" if pd.isna(v) else (f"{v:.1%}" if v < 1.5 else f"{v:,.0f}")), width="stretch")
    st.caption(f"Honest note: planning on 'same block yesterday' already captures much of the value; the optimiser decides *when*, the ML forecast sharpens it. Backtest window {start} → {end}, {s['days']} days.")

# ---------------- ③ investment case ----------------
with tab_fin:
    st.caption("Should you build a battery, and should you trade the spread (merchant) or sell its capacity in a tender? Revenue below comes from the backtest above.")
    merchant_rev = s["forecast_rs"] / yrs / battery.power_mw
    c1, c2, c3 = st.columns(3)
    capex = c1.slider("Installed capex (₹ Cr per MWh)", 0.4, 1.8, 0.75, 0.05,
                      help="Sources conflict: a commercial blog quotes ₹1.5–1.8 Cr/MWh; tender tariffs near ₹2.3 lakh/MW/month imply much lower costs. Verify before use.")
    vgf = c1.slider("VGF grant (₹ lakh per MWh)", 0.0, 27.0, 0.0, 1.0, help="Government viability gap funding tranches of ~₹27 and ~₹18 lakh/MWh have been reported.")
    tender = c2.slider("Tender tariff (₹ lakh per MW-month)", 1.5, 4.5, 2.3, 0.05, help="2-hour standalone BESS tenders cleared ≈ ₹1.8–2.4 lakh/MW/month in 2026.")
    share = c2.slider("Share of capacity contracted (hybrid)", 0.0, 1.0, 0.5, 0.1)
    rate = c3.slider("Discount rate", 0.08, 0.15, 0.11, 0.005)
    decline = c3.slider("Yearly fall in arbitrage revenue", 0.0, 0.10, 0.03, 0.01, help="Battery degradation plus spreads narrowing as more storage is built.")
    proj = Project(power_mw=battery.power_mw, energy_mwh=battery.energy_mwh, capex_rs_per_mwh=capex * 1e7,
                   vgf_rs_per_mwh=vgf * 1e5, merchant_rs_per_mw_year=merchant_rev, tender_rs_per_mw_month=tender * 1e5,
                   contracted_share=share, discount_rate=rate, merchant_decline=decline)
    comp = compare(proj)
    cols = st.columns(len(comp))
    for col, (name, r) in zip(cols, comp.iterrows()):
        col.metric(name, f"IRR {r['irr']:.1%}" if pd.notna(r["irr"]) else "IRR n/a", f"NPV {crore(r['npv'])}")
        col.caption(f"Year-1 net {lakh(r['year1_net'])} · payback {r['payback_years']:.0f} yrs" if pd.notna(r["payback_years"]) else f"Year-1 net {lakh(r['year1_net'])} · no payback")
    be_m = breakeven_capex(replace(proj, contracted_share=0.0)) / 1e7
    be_t = breakeven_capex(replace(proj, contracted_share=1.0)) / 1e7
    st.info(f"Break-even installed cost: **merchant ₹{be_m:.2f} Cr/MWh**, **tender ₹{be_t:.2f} Cr/MWh** (NPV = 0 at {rate:.1%}). Below these, the battery pays.")
    c1, c2 = st.columns(2)
    cf = cashflows(proj)
    fig = go.Figure()
    fig.add_bar(x=cf["year"], y=cf["merchant"], name="Merchant arbitrage", marker_color=COL["forecast"])
    fig.add_bar(x=cf["year"], y=cf["tender"], name="Tender capacity payment", marker_color=COL["perfect"])
    fig.add_bar(x=cf["year"], y=cf["om"], name="O&M", marker_color=COL["naive"])
    fig.update_layout(height=340, barmode="relative", xaxis_title="Year", yaxis_title="₹", **LAYOUT)
    c1.markdown("**Yearly cash flows (hybrid)**")
    c1.plotly_chart(fig, width="stretch")
    tor = tornado(proj)
    fig = go.Figure()
    fig.add_bar(y=tor["input"], x=tor["low"], orientation="h", name="Input −20%", marker_color=COL["naive"])
    fig.add_bar(y=tor["input"], x=tor["high"], orientation="h", name="Input +20%", marker_color=COL["forecast"])
    fig.update_layout(height=340, barmode="overlay", xaxis_title="Change in NPV (₹)", margin=dict(l=10, r=10, t=10, b=10), legend=dict(orientation="h", y=1.08))
    c2.markdown("**What moves the NPV most (hybrid, ±20%)**")
    c2.plotly_chart(fig, width="stretch")

# ---------------- market ----------------
with tab_data:
    st.subheader("Average clearing price by month and hour")
    h = df.assign(hour=df["ts"].dt.hour, month=df["ts"].dt.to_period("M").astype(str))
    heat = h.pivot_table(index="hour", columns="month", values="mcp", aggfunc="mean")
    fig = go.Figure(go.Heatmap(z=heat.values, x=heat.columns, y=heat.index, colorscale="YlOrRd", colorbar=dict(title="₹/MWh")))
    fig.update_layout(height=460, yaxis=dict(title="Hour of day", autorange="reversed"), margin=dict(l=10, r=10, t=10, b=10))
    st.plotly_chart(fig, width="stretch")
    c1, c2, c3 = st.columns(3)
    c1.metric("Days of data", f"{mat.shape[0]:,}")
    c2.metric("Blocks at the price cap", f"{(df['mcp'] >= df['cap'] - 0.5).mean():.1%}")
    c3.metric("Latest day", str(mat.index.max().date()))
    st.caption("Source: Indian Energy Exchange market snapshot (Day-Ahead Market), cached locally. Academic prototype.")
