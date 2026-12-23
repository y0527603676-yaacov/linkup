import { beforeAll, describe, expect, it } from "vitest";
import { createDb, createUser, type Db, type Who } from "./harness";

/**
 * Duosell Partners — סוכנויות משפיענים: הסכמה מפורשת, אזהרה ואישור נוסף מעל 30%, סוכנות אחת לכל משפיען,
 * גישה שנסגרת מיד ביציאה, תאריך סיום להתחייבויות קיימות, דוח שקוף בלי רטרואקטיביות, והרשאות.
 */
let db: Db;
const owner: Who = { role: "owner" };
const u: Record<string, Who> = {};
const org: Record<string, string> = {};
const rpc = async <T = any>(who: Who, fn: string, args: Record<string, unknown> = {}): Promise<T> => {
  const keys = Object.keys(args);
  const sql = `select public.${fn}(${keys.map((k, i) => `${k} => $${i + 1}`).join(", ")}) as r`;
  return (await db.one<{ r: T }>(who, sql, keys.map((k) => args[k]))).r;
};
const q = <T = any>(sql: string, params: unknown[] = []) => db.as<T>(owner, sql, params);
const raw = async (sql: string, params: unknown[] = []) => {
  await db.transaction(async (tx) => { await tx.exec(`set local session_replication_role = replica`); await tx.query(sql, params); });
};
const code = async (o: string) => (await q(`select referral_code from organizations where id = $1`, [org[o]]))[0].referral_code;

let n = 0;
/** מכירה עם עמלת משפיען מאושרת, בהסכם שנוצר בתאריך נתון */
async function creatorSale(creator: string, at: Date, commissionMinor: number, agreementAt: Date = at) {
  const k = ++n; const id = (p: string) => `00000000-0000-4000-${p}-${String(k).padStart(12, "0")}`;
  await raw(`insert into agreements(id, store_org_id, creator_org_id, created_at, status) values ($1,$2,$3,$4,'ended')`, [id("8a00"), org.S, org[creator], agreementAt.toISOString()]);
  await raw(`insert into agreement_versions(id, agreement_id, version, commission_bps, coupon_discount_pct, attribution_days, refund_hold_days, accepted_by_store_at, accepted_by_creator_at)
             values ($1,$2,1,1000,0,30,14,now(),now())`, [id("8b00"), id("8a00")]);
  await raw(`insert into orders(id, connection_id, store_org_id, external_order_id, currency, status, total_minor, base_minor, order_created_at, completed_at, last_event_at)
             values ($1,$2,$3,$4,'ILS','completed',$5,$5,$6,$6,$6)`, [id("8000"), org.conn, org.S, `ag-${k}`, commissionMinor * 10, at.toISOString()]);
  await raw(`insert into attributions(id, order_id, agreement_version_id, partner_code_id, store_org_id, creator_org_id, method, commission_bps, platform_fee_bps)
             values ($1,$2,$3,gen_random_uuid(),$4,$5,'link',1000,200)`, [id("9000"), id("8000"), id("8b00"), org.S, org[creator]]);
  await raw(`insert into commission_ledger(attribution_id, store_org_id, party_role, party_org_id, entry_type, amount_minor, currency, state, approved_at, idempotency_key)
             values ($1,$2,'creator',$6,'accrual',$3,'ILS','approved',$4,$5)`, [id("9000"), org.S, commissionMinor, at.toISOString(), `ag-${k}`, org[creator]]);
}
const days = (d: number) => new Date(Date.now() + d * 86_400_000);

beforeAll(async () => {
  db = await createDb();
  for (const k of ["admin", "a", "c1", "c2", "s", "x"]) u[k] = { role: "authenticated", userId: await createUser(db, `${k}@duosell-test.com`) };
  await q(`insert into platform_admins(user_id) values ($1)`, [(u.admin as any).userId]);
  await q(`insert into signup_allowlist(email, is_test) values ('a@duosell-test.com', false)`);
  org.C1 = await rpc(u.c1!, "create_organization", { p_type: "creator", p_name: "Creator One" });
  org.C2 = await rpc(u.c2!, "create_organization", { p_type: "creator", p_name: "Creator Two" });
  org.S = await rpc(u.s!, "create_organization", { p_type: "store", p_name: "Store" });
  org.conn = (await rpc(u.s!, "create_store_connection", { p_org: org.S, p_site_url: "store.co.il" })).connection_id;
}, 120_000);

describe("הצטרפות סוכנות", () => {
  it("סגור לציבור; בקשה ממתינה עד אישור הנהלה, ועד אז אי אפשר להזמין", async () => {
    await expect(rpc(u.x!, "agency_apply", { p_name: "Nope", p_website_url: null })).rejects.toThrow(/partners_closed/);
    org.A = await rpc(u.a!, "agency_apply", { p_name: "Star Agency", p_website_url: null });
    expect(await q(`select type from organizations where id = $1`, [org.A])).toEqual([{ type: "agency" }]);
    await expect(rpc(u.a!, "agency_invite", { p_agency: org.A, p_creator_code: await code("C1"), p_split_bps: 2000 })).rejects.toThrow(/agency_not_active/);
    await rpc(u.admin!, "admin_partner_set_status", { p_org: org.A, p_track: "agency", p_status: "active" });
  });
});

describe("הסכמה ושקיפות", () => {
  it("הייצוג מתחיל רק באישור המשפיען; לפני כן אין גישה", async () => {
    const link = await rpc(u.a!, "agency_invite", { p_agency: org.A, p_creator_code: await code("C1"), p_split_bps: 2000 });
    expect(await rpc(u.a!, "agency_can_manage", { p_agency: org.A, p_creator: org.C1 })).toBe(false);
    expect((await q(`select kind from notifications where org_id = $1`, [org.C1])).map((r: any) => r.kind)).toContain("agency_invite");
    await expect(rpc(u.x!, "creator_agency_respond", { p_creator: org.C1, p_link: link, p_accept: true })).rejects.toThrow(/forbidden/);
    await rpc(u.c1!, "creator_agency_respond", { p_creator: org.C1, p_link: link, p_accept: true });
    expect(await rpc(u.a!, "agency_can_manage", { p_agency: org.A, p_creator: org.C1 })).toBe(true);
    org.L1 = link;
  });
  it("מעל 30%: בלי אישור נוסף מפורש אי אפשר לאשר", async () => {
    const link = await rpc(u.a!, "agency_invite", { p_agency: org.A, p_creator_code: await code("C2"), p_split_bps: 3500 });
    await expect(rpc(u.c2!, "creator_agency_respond", { p_creator: org.C2, p_link: link, p_accept: true })).rejects.toThrow(/high_split_ack_required/);
    await rpc(u.c2!, "creator_agency_respond", { p_creator: org.C2, p_link: link, p_accept: true, p_high_split_ack: true });
    expect(await q(`select high_split_ack from agency_creators where id = $1`, [link])).toEqual([{ high_split_ack: true }]);
    org.L2 = link;
  });
  it("אחוז מעל 50% נדחה, והזמנה כפולה לאותו משפיען נחסמת", async () => {
    await expect(rpc(u.a!, "agency_invite", { p_agency: org.A, p_creator_code: await code("C1"), p_split_bps: 6000 })).rejects.toThrow(/invalid_split/);
    await expect(rpc(u.a!, "agency_invite", { p_agency: org.A, p_creator_code: await code("C1"), p_split_bps: 1000 })).rejects.toThrow(/already_invited/);
  });
});

describe("דוח: בלי רטרואקטיביות", () => {
  it("מכירות מלפני הייצוג לא נספרות; מכירות מאז — 20% מעמלת המשפיען", async () => {
    await creatorSale("C1", days(-30), 1000);      // לפני תחילת הייצוג
    await creatorSale("C1", days(1), 1000, days(-1)); // אחרי, בהסכם קיים
    const d = await rpc(u.a!, "agency_dashboard", { p_agency: org.A });
    const c = d.creators.find((x: any) => x.id === org.L1);
    expect(c.statement).toEqual([{ currency: "ILS", commission: 1000, agency_share: 200 }]);
    expect(JSON.stringify(d)).not.toMatch(/email|external_order_id|customer/);
  });
  it("המשפיען רואה את אותו הדוח בדיוק", async () => {
    const v = await rpc(u.c1!, "creator_agency_links", { p_creator: org.C1 });
    expect(v.links[0].statement).toEqual([{ currency: "ILS", commission: 1000, agency_share: 200 }]);
    await expect(rpc(u.a!, "creator_agency_links", { p_creator: org.C1 })).rejects.toThrow(/forbidden/);
  });
});

describe("ניהול בשם המשפיען", () => {
  it("הסוכנות רואה את מצב המשפיען המיוצג, בלי פרטי לקוחות או תשלום; זר או משפיען לא מיוצג — חסום", async () => {
    const v = await rpc(u.a!, "agency_creator_view", { p_agency: org.A, p_link: org.L2 });
    expect(v.creator.name).toBe("Creator Two");
    expect(v.split_bps).toBe(3500);
    expect(JSON.stringify(v)).not.toMatch(/email|external_order_id|customer|bank|iban/i);
    await expect(rpc(u.x!, "agency_creator_view", { p_agency: org.A, p_link: org.L2 })).rejects.toThrow(/forbidden/);
    await expect(rpc(u.c2!, "agency_creator_view", { p_agency: org.A, p_link: org.L2 })).rejects.toThrow(/forbidden/);
  });
  it("הסוכנות מצטרפת בשם המשפיען להצעה; המשפיען מקבל הודעה, והפעולה נרשמת ביומן", async () => {
    await rpc(u.s!, "save_standing_opportunity", { p_store: org.S, p_title: "Store offer", p_description: null,
      p_commission_bps: 1000, p_coupon_pct: 0, p_auto_approve: true, p_status: "live" });
    org.OPP = (await q(`select id from opportunities where store_org_id = $1`, [org.S]))[0].id;
    const r = await rpc(u.a!, "agency_join_opportunity", { p_agency: org.A, p_link: org.L2, p_opportunity: org.OPP });
    expect(r.status).toBe("approved");
    expect(await q(`select count(*)::int n from agreements where store_org_id = $1 and creator_org_id = $2 and status = 'active'`, [org.S, org.C2])).toEqual([{ n: 1 }]);
    expect((await q(`select kind from notifications where org_id = $1`, [org.C2])).map((x: any) => x.kind)).toContain("agency_joined_for_you");
    expect(await q(`select count(*)::int n from audit_events where org_id = $1 and action = 'agency.joined_for_creator'`, [org.A])).toEqual([{ n: 1 }]);
    const v = await rpc(u.a!, "agency_creator_view", { p_agency: org.A, p_link: org.L2 });
    expect(v.partnerships.map((x: any) => x.store_name)).toContain("Store");
  });
  it("אי אפשר לעקוף: הגדרת ההקשר לבד לא נותנת הרשאה, וקריאה ישירה ל-join_opportunity בשם המשפיען נחסמת", async () => {
    await expect(rpc(u.a!, "join_opportunity", { p_opportunity: org.OPP, p_creator: org.C1 })).rejects.toThrow(/forbidden/);
    await expect(db.one(u.x!, `select set_config('duosell.agency_acting', $1, true) as s, public.join_opportunity($2, $3, null) as r`,
      [`${org.A}:${org.C2}`, org.OPP, org.C2])).rejects.toThrow(/forbidden/);
    await expect(rpc(u.a!, "agency_acting_for", { p_creator: org.C2 })).rejects.toThrow();
  });
});

describe("יציאה", () => {
  it("המשפיען יוצא: הגישה נסגרת מיד, ותאריך סיום של 30 יום להתחייבויות קיימות", async () => {
    const until = await rpc(u.c1!, "agency_end", { p_org: org.C1, p_link: org.L1, p_reason: "moving on" });
    expect(await rpc(u.a!, "agency_can_manage", { p_agency: org.A, p_creator: org.C1 })).toBe(false);
    const diff = (new Date(until).getTime() - Date.now()) / 86_400_000;
    expect(diff).toBeGreaterThan(29.9); expect(diff).toBeLessThan(30.1);
  });
  it("אחרי היציאה: הסכם ישן עד תאריך הסיום נספר; הסכם חדש או מכירה אחרי הסיום — לא", async () => {
    await creatorSale("C1", days(5), 500, days(-1));    // הסכם מלפני היציאה, מכירה בתוך 30 יום → נספר
    await creatorSale("C1", days(5), 500, days(2));     // הסכם חדש אחרי היציאה → לא
    await creatorSale("C1", days(40), 500, days(-1));   // מכירה אחרי תאריך הסיום → לא
    const v = await rpc(u.c1!, "creator_agency_links", { p_creator: org.C1 });
    expect(v.links.find((l: any) => l.id === org.L1).statement).toEqual([{ currency: "ILS", commission: 1500, agency_share: 300 }]);
  });
  it("אחרי היציאה אפשר להצטרף לסוכנות אחרת; סוכנות אחת בלבד בכל רגע", async () => {
    await expect(rpc(u.a!, "agency_end", { p_org: org.A, p_link: org.L1 })).rejects.toThrow(/not_found/);
    const again = await rpc(u.a!, "agency_invite", { p_agency: org.A, p_creator_code: await code("C1"), p_split_bps: 1000 });
    await rpc(u.c1!, "creator_agency_respond", { p_creator: org.C1, p_link: again, p_accept: true });
    await expect(q(`insert into agency_creators(agency_org_id, creator_org_id, split_bps, status) values ($1,$2,0,'active')`, [org.S, org.C1])).rejects.toThrow();
  });
  it("סוכנות מוקפאת מאבדת גישה לכל המשפיענים", async () => {
    await rpc(u.admin!, "admin_partner_set_status", { p_org: org.A, p_track: "agency", p_status: "frozen" });
    expect(await rpc(u.a!, "agency_can_manage", { p_agency: org.A, p_creator: org.C2 })).toBe(false);
    await rpc(u.admin!, "admin_partner_set_status", { p_org: org.A, p_track: "agency", p_status: "active" });
  });
  it("מבט הנהלה כולל סוכנויות", async () => {
    const o = await rpc(u.admin!, "admin_partners_overview");
    expect(o.find((x: any) => x.id === org.A)).toMatchObject({ type: "agency", stores: 2 });
  });
});
