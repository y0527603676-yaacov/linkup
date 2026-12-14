"use client";
import { useState } from "react";
import { duosellFeeMinor, monthlyPayout, type Tier } from "@/lib/partner-calc";

type Copy = { calcTitle: string; calcStores: string; calcSales: string; calcFee: string; calcResult: string; calcNote: string; calcFounders: string; calcStandard: string };

/** מחשבון הכנסות לשותף: לפי ההנחות שהוזנו בלבד, עם מדרגות שוליות. */
export function PartnerCalculator({ tiers, copy, locale }: { tiers: Tier[]; copy: Copy; locale: "he" | "en" }) {
  const [stores, setStores] = useState(10);
  const [sales, setSales] = useState(10_000);
  const [feeBps, setFeeBps] = useState(300);
  const fee = duosellFeeMinor(sales * 100, feeBps);
  const payout = monthlyPayout(tiers, Math.max(0, Math.min(1000, stores)), fee);
  const fmt = new Intl.NumberFormat(locale === "en" ? "en-US" : "he-IL", { style: "currency", currency: "ILS", maximumFractionDigits: 0 });
  return (
    <section className="card stack" aria-labelledby="calc-title">
      <h3 id="calc-title" style={{ margin: 0 }}>{copy.calcTitle}</h3>
      <label className="field"><span>{copy.calcStores}</span>
        <input type="number" inputMode="numeric" min={0} max={1000} value={stores} onChange={(e) => setStores(Number(e.target.value) || 0)} /></label>
      <label className="field"><span>{copy.calcSales}</span>
        <input type="number" inputMode="numeric" min={0} step={1000} value={sales} onChange={(e) => setSales(Number(e.target.value) || 0)} /></label>
      <label className="field"><span>{copy.calcFee}</span>
        <select value={feeBps} onChange={(e) => setFeeBps(Number(e.target.value))}>
          <option value={200}>{copy.calcFounders}</option>
          <option value={300}>{copy.calcStandard}</option>
        </select></label>
      <div className="stat money" aria-live="polite"><b>{fmt.format(payout / 100)}</b><span>{copy.calcResult}</span></div>
      <p className="small muted" style={{ margin: 0 }}>{copy.calcNote}</p>
    </section>
  );
}
