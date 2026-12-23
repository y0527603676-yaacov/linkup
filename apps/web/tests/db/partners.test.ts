import { beforeAll, describe, expect, it } from "vitest";
import { createDb, createUser, type Db, type Who } from "./harness";

/**
 * Duosell Partners — שותפי הפניות ושותפים טכנולוגיים על המיגרציות האמיתיות:
 * מדרגות שוליות, דחייה עד סגירת חודש, קיזוז לפי השיעור המקורי, הרשאת שירות, שנה שלישית, חלון חיבור,
 * מניעת עסקאות עצמיות, הקפאה, גרסאות תנאים, מחלוקות והרשאות.
 */
let db: Db;
const owner: Who = { role: "owner" };
const u: Record<string, Who> = {};
const org: Record<string, string> = {};
const conn: Record<string, string> = {};

const rpc = async <T = any>(who: Who, fn: string, args: Record<string, unknown> = {}): Promise<T> => {
  const keys = Object.keys(args);
  const sql = `select public.${fn}(${keys.map((k, i) => `${k} => $${i + 1}`).join(", ")}) as r`;
  return (await db.one<{ r: T }>(who, sql, keys.map((k) => args[k]))).r;
};
const q = <T = any>(sql: string, params: unknown[] = []) => db.as<T>(owner, sql, params);
const raw = async (sql: string, params: unknown[] = []) => {
  await db.transaction(async (tx) => {
    await tx.exec(`set local session_replication_role = replica`);
    await tx.query(sql, params);
  });
};
const monthStart = (back: number) => {
  const d = new Date(); return new Date(Date.UTC(d.getUTCFullYear(), d.getUTCMonth() - back, 1));
};
const iso = (d: Date) => d.toISOString();
const mid = (back: number) => new Date(monthStart(back).getTime() + 14 * 86_400_000);

let n = 0;
/** מכירה מאושרת (עברה את חלון ההחזרות) עם עמלת Duosell נתונה, וחשבונית ששולמה עליה. מחזיר את מזהה החשבונית. */
async function paidSale(store: string, saleAt: Date, feeMinor: number, opts: { creator?: string; paidAt?: Date; settle?: boolean } = {}) {
  const k = ++n;
  const o = `00000000-0000-4000-8000-${String(k).padStart(12, "0")}`;
  const a = `00000000-0000-4000-9000-${String(k).padStart(12, "0")}`;
  const l = `00000000-0000-4000-a000-${String(k).padStart(12, "0")}`;
  const inv = `00000000-0000-4000-b000-${String(k).padStart(12, "0")}`;
  const base = feeMinor * 50; // 2%
  await raw(`insert into orders(id, connection_id, store_org_id, external_order_id, currency, status, total_minor, base_minor,
             order_created_at, completed_at, last_event_at) values ($1,$2,$3,$4,'ILS','completed',$5,$5,$6,$6,$6)`,
    [o, conn[store], org[store], `o-${k}`, base, iso(saleAt)]);
  await raw(`insert into attributions(id, order_id, agreement_version_id, partner_code_id, store_org_id, creator_org_id, method,
             commission_bps, platform_fee_bps) values ($1,$2,gen_random_uuid(),gen_random_uuid(),$3,$4,'link',1000,200)`,
    [a, o, org[store], org[opts.creator ?? "X"]]);
  await raw(`insert into commission_ledger(id, attribution_id, store_org_id, party_role, entry_type, amount_minor, currency, state,
             approved_at, idempotency_key) values ($1,$2,$3,'platform','accrual',$4,'ILS','approved',$5,$6)`,
    [l, a, org[store], feeMinor, iso(saleAt), `t-${k}`]);
  const paid = opts.paidAt ?? saleAt;
  await raw(`insert into invoices(id, store_org_id, period_start, currency, fees_minor, total_minor, status, issued_at, paid_at)
             values ($1,$2,$3,'ILS',$4,$4,'paid',$5,$5)`, [inv, org[store], `${2000 + Math.floor(k / 12)}-${String((k % 12) + 1).padStart(2, "0")}-01`, feeMinor, iso(paid)]);
  await raw(`insert into invoice_items(invoice_id, ledger_id, amount_minor) values ($1,$2,$3)`, [inv, l, feeMinor]);
  if (opts.settle !== false) await q(`select public.settle_invoice_rewards($1)`, [inv]);
  return { inv, attribution: a, ledger: l };
}
const rewardsOf = (partner: string) =>
  q<{ t: number }>(`select coalesce(sum(amount_minor),0)::int as t from referral_rewards where referrer_org_id = $1`, [org[partner]]);

beforeAll(async () => {
  db = await createDb();
  for (const k of ["admin", "p", "p2", "x", "stranger", "f", ...Array.from({ length: 15 }, (_, i) => `s${i + 1}`)]) {
    u[k] = { role: "authenticated", userId: await createUser(db, `${k}@duosell-test.com`) };
  }
  await q(`insert into platform_admins(user_id) values ($1)`, [(u.admin as any).userId]);
  await q(`update app_settings set value = 'true' where key = 'reward_settlement_approved'`);
  await q(`insert into signup_allowlist(email, is_test) values ('p@duosell-test.com', false), ('p2@duosell-test.com', false)`);
  org.X = await rpc(u.x!, "create_organization", { p_type: "creator", p_name: "Creator X" });
}, 120_000);

describe("הצטרפות ואישור", () => {
  it("ההצטרפות סגורה לציבור; משתמש ברשימת ההיתר מגיש בקשה, והנהלה בלבד מאשרת", async () => {
    await expect(rpc(u.stranger!, "partner_apply", { p_name: "Nope", p_website_url: null, p_tracks: ["referral"] })).rejects.toThrow(/partners_closed/);
    org.P = await rpc(u.p!, "partner_apply", { p_name: "Web Studio", p_website_url: "studio.co.il", p_tracks: ["technology"] });
    expect(await q(`select type from organizations where id = $1`, [org.P])).toEqual([{ type: "partner" }]);
    expect(await q(`select status from partner_tracks where org_id = $1`, [org.P])).toEqual([{ status: "pending" }]);
    await expect(rpc(u.p!, "admin_partner_set_status", { p_org: org.P, p_track: "technology", p_status: "active" })).rejects.toThrow(/forbidden/);
    await rpc(u.admin!, "admin_partner_set_status", { p_org: org.P, p_track: "technology", p_status: "active" });
  });
  it("חנות שנרשמת בקישור של שותף נכנסת לתוכנית partner עם הרשאת שירות; מפנה אחד בלבד", async () => {
    const code = (await q(`select referral_code from organizations where id = $1`, [org.P]))[0].referral_code;
    for (let i = 1; i <= 14; i++) {
      org[`S${i}`] = await rpc(u[`s${i}`]!, "create_organization", { p_type: "store", p_name: `Store ${i}`, p_ref_code: code });
      conn[`S${i}`] = (await rpc(u[`s${i}`]!, "create_store_connection", { p_org: org[`S${i}`], p_site_url: `store${i}.co.il` })).connection_id;
    }
    // הזמן בבדיקה: החנויות נרשמו והתחברו לפני חצי שנה, לפני המכירות שבהמשך
    await raw(`update referrals set created_at = now() - interval '180 days' where referrer_org_id = $1`, [org.P]);
    await raw(`update store_service_grants set granted_at = now() - interval '180 days' where partner_org_id = $1`, [org.P]);
    await raw(`update store_connections set created_at = now() - interval '170 days' where org_id in (select referred_org_id from referrals where referrer_org_id = $1)`, [org.P]);
    const r = await q(`select program, partner_track, terms_id is not null as t from referrals where referred_org_id = $1`, [org.S1]);
    expect(r).toEqual([{ program: "partner", partner_track: "technology", t: true }]);
    expect(await rpc(u.s1!, "store_partner_grants", { p_store: org.S1 })).toHaveLength(1);
  });
  it("משפיען שנרשם בקישור של שותף נשאר במסלול הקיים (לא partner)", async () => {
    const code = (await q(`select referral_code from organizations where id = $1`, [org.P]))[0].referral_code;
    const c = await rpc(u.f!, "create_organization", { p_type: "creator", p_name: "Fan", p_ref_code: code });
    expect((await q(`select program from referrals where referred_org_id = $1`, [c]))[0].program).not.toBe("partner");
  });
});

describe("מדרגות שוליות", () => {
  it("12 חנויות פעילות בחודש סגור: 1–9 ב-20%, 10–12 ב-25% — סה\"כ 765 מתוך 3,600", async () => {
    const invs = [];
    for (let i = 1; i <= 12; i++) invs.push((await paidSale(`S${i}`, new Date(mid(3).getTime() + i * 3_600_000), 300, { settle: false })).inv);
    for (const inv of invs) await q(`select public.settle_invoice_rewards($1)`, [inv]);
    expect(await rewardsOf("P")).toEqual([{ t: 765 }]);
    const snap = await q(`select rank, rate_bps from partner_month_snapshots where partner_org_id = $1 order by rank`, [org.P]);
    expect(snap.map((s: any) => s.rate_bps)).toEqual([...Array(9).fill(2000), ...Array(3).fill(2500)]);
  });
  it("הרצה חוזרת לא רושמת פעמיים, והמדרגות של חודש סגור לא משתנות", async () => {
    await q(`select public.settle_partner_deferred()`);
    expect(await rewardsOf("P")).toEqual([{ t: 765 }]);
    await expect(q(`update partner_month_snapshots set rate_bps = 4000`)).rejects.toThrow();
  });
});

describe("דחייה עד סגירת החודש", () => {
  it("מכירה בחודש שעוד לא נסגר נרשמת רק אחרי הסגירה, לפי שיעור חודש המכירה ולא לפי מועד הגבייה", async () => {
    const before = (await rewardsOf("P"))[0]!.t;
    await paidSale("S13", mid(1), 300, { paidAt: new Date() });
    expect((await rewardsOf("P"))[0]!.t).toBe(before);           // עדיין נדחה
    await q(`update app_settings set value = '0' where key = 'partner_snapshot_lag_days'`);
    await q(`select public.settle_partner_deferred()`);
    // 12 החנויות שמכרו לפני חודשיים עדיין פעילות (90 יום), ולכן החנות ה-13 נכנסת במדרגה של 25%
    expect((await rewardsOf("P"))[0]!.t).toBe(before + 75);
    await q(`select public.settle_partner_deferred()`);
    expect((await rewardsOf("P"))[0]!.t).toBe(before + 75);
    await q(`update app_settings set value = '45' where key = 'partner_snapshot_lag_days'`);
  });
});

describe("החזרים, הרשאת שירות ותקופות", () => {
  it("החזר מקוזז לפי השיעור המקורי", async () => {
    const sale = await q<{ attribution_id: string }>(
      `select rr.attribution_id from referral_rewards rr where rr.referrer_org_id = $1 and rr.share_bps = 2500 limit 1`, [org.P]);
    const before = (await rewardsOf("P"))[0]!.t;
    await raw(`insert into commission_ledger(attribution_id, store_org_id, party_role, entry_type, amount_minor, currency, state, approved_at, idempotency_key)
               select $1, store_org_id, 'platform', 'reversal', -300, 'ILS', 'approved', now(), 'rev-1' from attributions where id = $1`, [sale[0]!.attribution_id]);
    await q(`select public.settle_reward_reversals()`);
    expect((await rewardsOf("P"))[0]!.t).toBe(before - 75);
  });
  it("חנות שביטלה את הרשאת השירות עוברת לשיעור שותף הפניות (10%), והתגמול לא נעלם", async () => {
    await rpc(u.s14!, "store_revoke_partner", { p_store: org.S14, p_partner: org.P });
    await raw(`update store_service_grants set revoked_at = $2 where store_org_id = $1`, [org.S14, iso(new Date(mid(2).getTime() - 86_400_000))]);
    const before = (await rewardsOf("P"))[0]!.t;
    await paidSale("S14", mid(2), 300);
    expect((await rewardsOf("P"))[0]!.t).toBe(before + 30);
  });
  it("שנה שלישית: 10%; אחרי 36 חודשים: 0", async () => {
    const before = (await rewardsOf("P"))[0]!.t;
    await raw(`update invoices set paid_at = $2 where store_org_id = $1`, [org.S1, iso(new Date(mid(3).getTime() - 26 * 30 * 86_400_000))]);
    await paidSale("S1", mid(2), 300, { paidAt: mid(2) });
    expect((await rewardsOf("P"))[0]!.t).toBe(before + 30);
    await raw(`update invoices set paid_at = $2 where store_org_id = $1`, [org.S1, iso(new Date(mid(3).getTime() - 40 * 30 * 86_400_000))]);
    await paidSale("S1", mid(2), 300, { paidAt: mid(2) });
    expect((await rewardsOf("P"))[0]!.t).toBe(before + 30);
  });
  it("אין תגמול כשהשותף הוא גם המשפיען (עסקה עצמית)", async () => {
    const own = await rpc(u.p!, "create_organization", { p_type: "creator", p_name: "Partner as creator" });
    org.PC = own;
    const before = (await rewardsOf("P"))[0]!.t;
    await paidSale("S2", mid(2), 300, { creator: "PC" });
    expect((await rewardsOf("P"))[0]!.t).toBe(before);
  });
  it("חנות שלא התחברה תוך 90 יום מההרשמה לא מזכה", async () => {
    await raw(`update referrals set created_at = created_at - interval '200 days' where referred_org_id = $1`, [org.S3]);
    const before = (await rewardsOf("P"))[0]!.t;
    await paidSale("S3", mid(2), 300);
    expect((await rewardsOf("P"))[0]!.t).toBe(before);
  });
});

describe("ניהול, הרשאות ותנאים", () => {
  it("לוח הבקרה פתוח רק לחברי השותף, ולא מציג הזמנות או לקוחות", async () => {
    await expect(rpc(u.stranger!, "partner_dashboard", { p_org: org.P })).rejects.toThrow(/forbidden/);
    const d = await rpc(u.p!, "partner_dashboard", { p_org: org.P });
    expect(d.stores.length).toBe(14);
    expect(JSON.stringify(d)).not.toMatch(/email|external_order_id|total_minor/);
    expect(d.next_tier).toMatchObject({ from: expect.any(Number), bps: expect.any(Number) });
  });
  it("שותף מוקפא: התגמול נרשם אבל אי אפשר לשלם לו עד בירור", async () => {
    await rpc(u.admin!, "admin_partner_set_status", { p_org: org.P, p_track: "technology", p_status: "frozen" });
    await expect(q(`insert into reward_payouts(org_id, currency, amount_minor, method, reference) values ($1,'ILS',100,'transfer','x')`, [org.P]))
      .rejects.toThrow(/partner_frozen/);
    await rpc(u.admin!, "admin_partner_set_status", { p_org: org.P, p_track: "technology", p_status: "active" });
  });
  it("גרסת תנאים חדשה חלה רק על חנויות חדשות", async () => {
    const old = (await q(`select terms_id from referrals where referred_org_id = $1`, [org.S1]))[0].terms_id;
    await expect(rpc(u.admin!, "admin_partner_terms_set", { p_track: "technology", p_partner: org.P,
      p_tiers: JSON.stringify([{ from: 2, bps: 2000 }]), p_full_months: 24, p_tail_months: 12, p_tail_bps: 1000,
      p_active_days: 90, p_link_days: 30, p_connect_days: 90 })).rejects.toThrow();
    await rpc(u.admin!, "admin_partner_terms_set", { p_track: "technology", p_partner: org.P,
      p_tiers: JSON.stringify([{ from: 1, bps: 2200 }]), p_full_months: 24, p_tail_months: 12, p_tail_bps: 1000,
      p_active_days: 90, p_link_days: 30, p_connect_days: 90 });
    expect((await q(`select terms_id from referrals where referred_org_id = $1`, [org.S1]))[0].terms_id).toBe(old);
  });
  it("מחלוקת שיוך: הכרעה מעבירה את השיוך מהיום והלאה ונרשמת ביומן", async () => {
    org.P2 = await rpc(u.p2!, "partner_apply", { p_name: "Other Agency", p_website_url: null, p_tracks: ["referral"] });
    await rpc(u.admin!, "admin_partner_set_status", { p_org: org.P2, p_track: "referral", p_status: "active" });
    const d = await rpc(u.p2!, "partner_dispute_open", { p_org: org.P2, p_store: org.S4, p_reason: "We brought this store" });
    await expect(rpc(u.p2!, "admin_partner_dispute_resolve", { p_dispute: d, p_accept: true, p_resolution: "x" })).rejects.toThrow(/forbidden/);
    await rpc(u.admin!, "admin_partner_dispute_resolve", { p_dispute: d, p_accept: true, p_resolution: "proof of contract" });
    expect(await q(`select referrer_org_id, partner_track from referrals where referred_org_id = $1`, [org.S4]))
      .toEqual([{ referrer_org_id: org.P2, partner_track: "referral" }]);
    expect(await q(`select 1 from audit_events where action = 'partner.dispute'`)).toHaveLength(1);
  });
  it("מבט הנהלה: הכנסה, תגמולים ומחלוקות לכל שותף; סגור לכל השאר", async () => {
    await expect(rpc(u.p!, "admin_partners_overview")).rejects.toThrow(/forbidden/);
    const o = await rpc(u.admin!, "admin_partners_overview");
    const p = o.find((x: any) => x.id === org.P);
    expect(Number(p.revenue)).toBeGreaterThan(Number(p.rewards));
  });
});

describe("מקרי חישוב נוספים", () => {
  it("תנאים אישיים: חנות חדשה מקבלת את האחוז מהתנאים שלה, והמקום שלה נספר בין כל החנויות", async () => {
    const code = (await q(`select referral_code from organizations where id = $1`, [org.P]))[0].referral_code;
    org.S15 = await rpc(u.s15!, "create_organization", { p_type: "store", p_name: "Store 15", p_ref_code: code });
    conn.S15 = (await rpc(u.s15!, "create_store_connection", { p_org: org.S15, p_site_url: "store15.co.il" })).connection_id;
    await raw(`update referrals set created_at = now() - interval '180 days' where referred_org_id = $1`, [org.S15]);
    await raw(`update store_service_grants set granted_at = now() - interval '180 days' where store_org_id = $1`, [org.S15]);
    await raw(`update store_connections set created_at = now() - interval '170 days' where org_id = $1`, [org.S15]);
    const tiers = (await q(`select t.tiers from referrals r join partner_terms t on t.id = r.terms_id where r.referred_org_id = $1`, [org.S15]))[0].tiers;
    expect(tiers).toEqual([{ from: 1, bps: 2200 }]);
  });
  it("מכירה שאושרה אחרי סגירת החודש: החנות מצורפת לצילום במקום הבא ולא מפסידה", async () => {
    const before = (await rewardsOf("P"))[0]!.t;
    await paidSale("S15", mid(3), 300);
    expect((await rewardsOf("P"))[0]!.t).toBe(before + 66);
    const row = await q(`select rank, rate_bps from partner_month_snapshots where partner_org_id = $1 and store_org_id = $2 and month = $3`,
      [org.P, org.S15, iso(monthStart(3)).slice(0, 10)]);
    expect(row).toEqual([{ rank: 13, rate_bps: 2200 }]);
  });
  it("חשבונית שעוד לא שולמה במלואה לא מזכה; התגמול נרשם רק כשהיא משולמת", async () => {
    const before = (await rewardsOf("P"))[0]!.t;
    const { inv } = await paidSale("S15", mid(3), 300, { settle: false });
    await raw(`update invoices set status = 'issued', paid_at = null where id = $1`, [inv]);
    await q(`select public.settle_invoice_rewards($1)`, [inv]);
    expect((await rewardsOf("P"))[0]!.t).toBe(before);
    await raw(`update invoices set status = 'paid', paid_at = now() where id = $1`, [inv]);
    await q(`select public.settle_invoice_rewards($1)`, [inv]);
    expect((await rewardsOf("P"))[0]!.t).toBe(before + 66);
  });
  it("חשבונית שמכסה כמה חודשים: כל שורה לפי האחוז של חודש המכירה שלה, וכל תגמול תואם לצילום החודש", async () => {
    await q(`update app_settings set value = '0' where key = 'partner_snapshot_lag_days'`);
    const a = await paidSale("S15", mid(3), 300, { settle: false });
    const b = await paidSale("S15", mid(2), 300, { settle: false });
    // מעבירים את השורה של החודש השני לחשבונית של הראשון: חשבונית אחת, שני חודשי מכירה
    await raw(`update invoice_items set invoice_id = $1 where invoice_id = $2`, [a.inv, b.inv]);
    await raw(`update invoices set status = 'void' where id = $1`, [b.inv]);
    const before = (await rewardsOf("P"))[0]!.t;
    await q(`select public.settle_invoice_rewards($1)`, [a.inv]);
    await q(`select public.settle_partner_deferred()`);
    expect((await rewardsOf("P"))[0]!.t).toBe(before + 132);
    const mismatched = await q(`
      select rr.id from referral_rewards rr join attributions at on at.id = rr.attribution_id join orders o on o.id = at.order_id
        join referrals r on r.id = rr.referral_id and r.partner_track = 'technology'
        join partner_month_snapshots s on s.partner_org_id = rr.referrer_org_id and s.store_org_id = at.store_org_id
             and s.month = date_trunc('month', o.order_created_at)::date
       where rr.referrer_org_id = $1 and rr.share_bps > 0 and abs(rr.share_bps) <> s.rate_bps`, [org.P]);
    expect(mismatched).toEqual([]);
    await q(`update app_settings set value = '45' where key = 'partner_snapshot_lag_days'`);
  });
});

describe("בירור שיוך מתוך לוח השותף", () => {
  it("שותף פותח בירור לפי כתובת האתר; כתובת לא מוכרת נרשמת להנהלה בלי לגלות אם החנות קיימת", async () => {
    const site = (await q(`select site_url from store_connections where org_id = $1`, [org.S10]))[0].site_url as string;
    const r = await rpc(u.p!, "partner_dispute_open_by_site", { p_org: org.P, p_site: `https://www.${site.replace(/^https?:\/\//, "")}/shop`, p_reason: "שלחתי לה את הקישור בתחילת החודש" });
    expect(r).toEqual({ ok: true });
    expect(await q(`select count(*)::int as n from partner_disputes where store_org_id = $1 and claimed_partner_org = $2 and status = 'open'`, [org.S10, org.P])).toEqual([{ n: 1 }]);
    expect(await rpc(u.p!, "partner_dispute_open_by_site", { p_org: org.P, p_site: "no-such-store.example", p_reason: "חנות שלא קיימת" })).toEqual({ ok: true });
    await expect(rpc(u.s1!, "partner_dispute_open_by_site", { p_org: org.S1, p_site: site, p_reason: "לא שותף" })).rejects.toThrow(/forbidden/);
  });
});

describe("תקרה משולבת: עד 50% מעמלת Duosell לכל המפנים יחד", () => {
  it("שותף מייסד (40%) ושותף Duosell Partners באותה מכירה: השותף מקבל רק עד התקרה", async () => {
    const fu = { role: "authenticated", userId: await createUser(db, "founder-cap@duosell-test.com") } as Who;
    const yu = { role: "authenticated", userId: await createUser(db, "y-cap@duosell-test.com") } as Who;
    org.FND = await rpc(fu, "create_organization", { p_type: "creator", p_name: "Founder" });
    org.Y = await rpc(yu, "create_organization", { p_type: "creator", p_name: "Creator Y" });
    await raw(`insert into referrals(referrer_org_id, referred_org_id, source, reward_bps, reward_until, created_at, program)
               values ($1, $2, 'link', 4000, now() + interval '1 year', now() - interval '1 year', 'founding_partners')`, [org.FND, org.Y]);
    // אותה מכירה בלי התקרה הייתה נותנת לשותף P את האחוז המלא שלו
    const plain = await paidSale("S5", mid(2), 1000, { settle: false });
    const uncapped = (await q<{ s: number }>(`select coalesce(sum(share_bps),0)::int s from referral_shares($1) where referrer_org_id = $2`, [plain.attribution, org.P]))[0]!.s;
    expect(uncapped).toBeGreaterThan(1000);
    const sale = await paidSale("S5", mid(2), 1000, { creator: "Y", settle: false });
    const shares = await q<{ referrer_org_id: string; share_bps: number }>(`select referrer_org_id, share_bps from referral_shares($1)`, [sale.attribution]);
    const by = Object.fromEntries(shares.map((s) => [s.referrer_org_id, s.share_bps]));
    expect(by[org.FND]).toBe(4000);
    expect(by[org.P]).toBe(1000);
    expect(shares.reduce((t, s) => t + s.share_bps, 0)).toBe(5000);
    await q(`select public.settle_invoice_rewards($1)`, [sale.inv]);
    expect(await q(`select referrer_org_id, amount_minor::int a from referral_rewards where attribution_id = $1 order by amount_minor`, [sale.attribution]))
      .toEqual([{ referrer_org_id: org.P, a: 100 }, { referrer_org_id: org.FND, a: 400 }]);
  });
});
