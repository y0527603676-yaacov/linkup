/** חישובי Duosell Partners בצד התצוגה. המדרגות שוליות: כל חנות מקבלת את האחוז של המקום שלה ברשימה. */
export type Tier = { from: number; bps: number };

export const tierBps = (tiers: Tier[], rank: number) =>
  [...tiers].sort((a, b) => b.from - a.from).find((t) => t.from <= rank)?.bps ?? 0;

/** תגמול חודשי לשותף: לכל חנות פעילה, הכנסת Duosell ממנה כפול האחוז של המקום שלה. */
export function monthlyPayout(tiers: Tier[], activeStores: number, feePerStoreMinor: number) {
  let total = 0;
  for (let k = 1; k <= activeStores; k++) total += Math.floor((feePerStoreMinor * tierBps(tiers, k)) / 10_000);
  return total;
}

/** המדרגה הבאה: כמה חנויות פעילות חסרות, ואיזה אחוז יחול על החנויות הנוספות בלבד. */
export function nextTier(tiers: Tier[], activeStores: number) {
  const t = [...tiers].sort((a, b) => a.from - b.from).find((x) => x.from > activeStores);
  return t ? { missing: t.from - activeStores, from: t.from, bps: t.bps } : null;
}

/** מחשבון לשותף: הכנסות Duosell מחנות בחודש לפי מחזור המכירות דרך Duosell ושיעור העמלה. */
export const duosellFeeMinor = (monthlySalesMinor: number, feeBps: number) => Math.floor((monthlySalesMinor * feeBps) / 10_000);
