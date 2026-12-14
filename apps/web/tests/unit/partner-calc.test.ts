import { describe, expect, it } from "vitest";
import { duosellFeeMinor, monthlyPayout, nextTier, tierBps } from "../../src/lib/partner-calc";

const T = [{ from: 1, bps: 2000 }, { from: 10, bps: 2500 }, { from: 25, bps: 3000 }, { from: 50, bps: 3500 }, { from: 100, bps: 4000 }];

describe("מחשבון שותף: מדרגות שוליות", () => {
  it("כל חנות מקבלת את האחוז של המקום שלה", () => {
    expect([1, 9, 10, 24, 25, 49, 50, 99, 100, 500].map((r) => tierBps(T, r))).toEqual([2000, 2000, 2500, 2500, 3000, 3000, 3500, 3500, 4000, 4000]);
  });
  it("12 חנויות, 300 אגורות הכנסה מכל אחת: 9×60 + 3×75 = 765 (כמו בבדיקת מסד הנתונים)", () => {
    expect(monthlyPayout(T, 12, 300)).toBe(765);
  });
  it("המדרגה הבאה: כמה חסרות ומאיזו חנות חל האחוז החדש; במדרגה העליונה אין הבאה", () => {
    expect(nextTier(T, 12)).toEqual({ missing: 13, from: 25, bps: 3000 });
    expect(nextTier(T, 0)).toEqual({ missing: 1, from: 1, bps: 2000 });
    expect(nextTier(T, 150)).toBeNull();
  });
  it("הכנסת Duosell: 10,000 ₪ מכירות ב-2% = 200 ₪, ב-3% = 300 ₪", () => {
    expect(duosellFeeMinor(1_000_000, 200)).toBe(20_000);
    expect(duosellFeeMinor(1_000_000, 300)).toBe(30_000);
  });
});
