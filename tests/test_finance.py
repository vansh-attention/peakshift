import math

from peakshift.finance import Project, breakeven_capex, evaluate, irr, npv


def test_npv_irr_hand_example():
    flows = [-100, 60, 60]
    assert abs(npv(0.10, flows) - (-100 + 60 / 1.1 + 60 / 1.21)) < 1e-9
    r = irr(flows)
    assert abs(npv(r, flows)) < 1e-6
    assert abs(r - 0.1307) < 1e-3


def test_breakeven_capex_gives_zero_npv():
    p = Project()
    be = breakeven_capex(p)
    v = evaluate(Project(capex_rs_per_mwh=be))["npv"]
    assert abs(v) < 1.0


def test_vgf_lowers_capex_and_raises_npv():
    a = evaluate(Project())
    b = evaluate(Project(vgf_rs_per_mwh=18e5))
    assert b["capex"] < a["capex"] and b["npv"] > a["npv"]


def test_no_revenue_no_irr():
    p = Project(merchant_rs_per_mw_year=0, tender_rs_per_mw_month=0)
    assert math.isnan(evaluate(p)["irr"])
