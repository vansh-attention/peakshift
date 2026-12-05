/** Finance inputs shared by the landing and the Investment screen, so both show the same IRRs. */
export const FIN_DEFAULTS = {
  capexCrPerMwh: 0.75,   // ₹ Cr per MWh
  vgfLakhPerMwh: 0,      // ₹ lakh per MWh
  tenderLakhPerMwMonth: 2.3,
  contractedShare: 0.5,
  discountRate: 0.11,
}

/** Merchant revenue in whole ₹ lakh per MW-year, as the Investment slider holds it. */
export const merchantLakh = (rsPerMwYear: number | undefined, fallback = 30) =>
  rsPerMwYear ? Math.round(rsPerMwYear / 1e5) : fallback

export function financeBody(merchantLakhPerMwYear: number, o: Partial<typeof FIN_DEFAULTS> = {}) {
  const f = { ...FIN_DEFAULTS, ...o }
  return {
    capex_rs_per_mwh: f.capexCrPerMwh * 1e7,
    vgf_rs_per_mwh: f.vgfLakhPerMwh * 1e5,
    merchant_rs_per_mw_year: merchantLakhPerMwYear * 1e5,
    tender_rs_per_mw_month: f.tenderLakhPerMwMonth * 1e5,
    contracted_share: f.contractedShare,
    discount_rate: f.discountRate,
  }
}
