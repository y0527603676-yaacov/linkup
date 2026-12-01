import { beforeAll, describe, expect, it } from "vitest";
import { createDb, createUser, type Db, type Who } from "./harness";
import { buildEmail, renderHtml, renderText, type Pending } from "../../../../supabase/functions/email/core";

/** Email notifications: both sides of a sale, recipients who did not opt out, one-click unsubscribe, no history, sender-only access. */
let db: Db;
const svc: Who = { role: "service_role" };
const owner: Who = { role: "owner" };
const anon: Who = { role: "anon" };
const u: Record<string, Who> = {};
const org: Record<string, string> = {};
let conn = "", code = "", seq = 0;

const call = async <T = any>(who: Who, fn: string, args: Record<string, unknown> = {}): Promise<T> => {
  const keys = Object.keys(args);
  const row = await db.one<{ r: T }>(who, `select public.${fn}(${keys.map((k, i) => `${k} => $${i + 1}`).join(", ")}) as r`,
    keys.map((k) => (args[k] !== null && typeof args[k] === "object" ? JSON.stringify(args[k]) : args[k])));
  return row.r;
};
const sale = (id: string) => call(svc, "ingest_order_event", { p_connection: conn, p_event: {
  event_id: `e-${id}-${++seq}`, type: "order.upserted", occurred_at: new Date().toISOString(),
  order: { id, status: "processing", currency: "ILS", total: 11_800, tax: 1_800, shipping: 0, shipping_tax: 0, coupons: [code.toLowerCase()],
    ref: "", email_hash: "", created_at: new Date().toISOString(), refunds: [] } } });
const pending = async () => (await call<Pending[] | null>(svc, "email_pending", { p_limit: 50 })) ?? [];
const arr = (a: string[]) => `{${a.map((x) => `"${x}"`).join(",")}}`;
const wakes = async () => (await db.one<{ n: number }>(owner, `select count(*)::int n from net.calls where url like '%/email'`)).n;

beforeAll(async () => {
  db = await createDb();
  for (const k of ["s", "c"]) u[k] = { role: "authenticated", userId: await createUser(db, `${k}@mail.test`) };
  org.S = await call(u.s!, "create_organization", { p_type: "store", p_name: "Shop" });
  conn = (await call(u.s!, "create_store_connection", { p_org: org.S, p_site_url: "https://shop.example.com" })).connection_id;
  await call(svc, "plugin_sync", { p_connection: conn, p_plugin_version: "test" });
  org.C = await call(u.c!, "create_organization", { p_type: "creator", p_name: "Creator" });
  const p = await call(u.s!, "create_proposal", { p_from_org: org.S, p_commission_bps: 1000, p_invitee_name: "C", p_invitee_contact: null,
    p_coupon_discount_pct: 10, p_attribution_days: 30, p_target_site_url: null, p_source_proposal: null });
  code = (await call(u.c!, "accept_proposal", { p_token: p.token, p_org: org.C })).code;
  await db.transaction(async (tx) => {
    await tx.exec(`set local session_replication_role = replica`);
    await tx.query(`update agreement_versions set effective_from = now() - interval '60 days'`);
  });
  // Clear anything created during setup, so each test sees only its own notifications.
  await call(svc, "email_done", { p_notification_ids: arr((await pending()).map((n) => n.id)) });
});

describe("a sale", () => {
  it("wakes the sender and emails both sides, each with its own amount", async () => {
    const before = await wakes();
    await sale("MAIL-1");
    expect(await wakes()).toBeGreaterThan(before);
    const p = await pending();
    const store = p.find((n) => n.org_type === "store")!, creator = p.find((n) => n.org_type === "creator")!;
    expect(store.recipients.map((r) => r.email)).toEqual(["s@mail.test"]);
    expect(creator.recipients.map((r) => r.email)).toEqual(["c@mail.test"]);
    expect(store.order_minor).toBe(10_000);
    expect(creator.commission_minor).toBe(1_000);
    const se = buildEmail(store, "https://x.test")!, ce = buildEmail(creator, "https://x.test")!;
    expect(se.body).toContain("100");
    expect(ce.body).toContain("10");
    expect(se.url).toBe(`https://x.test/app/notifications?org=${org.S}`);
    // A claim is exclusive: a second concurrent sender gets nothing.
    expect(await pending()).toHaveLength(0);
    await call(svc, "email_done", { p_notification_ids: arr(p.map((n) => n.id)) });
  });
  it("an unsubscribed member is not emailed; the link works without sign-in, and settings can turn it back on", async () => {
    const token = (await db.one<{ t: string }>(owner, `select token::text t from email_prefs where user_id = $1`, [(u.c as any).userId])).t;
    expect(await call(anon, "email_unsubscribe", { p_token: token })).toBe(true);
    expect(await call(anon, "email_unsubscribe", { p_token: "00000000-0000-0000-0000-000000000000" })).toBe(false);
    expect((await call<{ enabled: boolean }>(u.c!, "email_pref_status")).enabled).toBe(false);
    await sale("MAIL-2");
    let p = await pending();
    expect(p.find((n) => n.org_type === "creator")!.recipients).toEqual([]);
    expect(p.find((n) => n.org_type === "store")!.recipients).toHaveLength(1);
    await call(svc, "email_done", { p_notification_ids: arr(p.map((n) => n.id)) });
    await call(u.c!, "email_pref_set", { p_enabled: true });
    await sale("MAIL-3");
    p = await pending();
    expect(p.find((n) => n.org_type === "creator")!.recipients).toHaveLength(1);
    await call(svc, "email_done", { p_notification_ids: arr(p.map((n) => n.id)) });
  });
});

describe("access and history", () => {
  it("the sender's functions are closed to users and visitors; preferences need sign-in", async () => {
    await expect(call(u.s!, "email_pending", { p_limit: 5 })).rejects.toThrow();
    await expect(call(anon, "email_done", { p_notification_ids: "{}" })).rejects.toThrow();
    await expect(call(anon, "email_pref_set", { p_enabled: false })).rejects.toThrow();
    const peek = await db.as(u.s!, `select * from email_prefs`).catch(() => []);
    expect(peek).toHaveLength(0);
  });
  it("kinds outside the list are never emailed, and old notifications are not sent", async () => {
    await db.as(owner, `insert into notifications(org_id, kind, payload) values ($1, 'invoice_issued', '{}')`, [org.S]);
    await db.as(owner, `insert into notifications(org_id, kind, payload, created_at) values ($1, 'partner_joined', '{}', now() - interval '2 days')`, [org.S]);
    expect(await pending()).toHaveLength(0);
  });
});

describe("message", () => {
  const base: Pending = { id: "1", kind: "partner_joined", org_id: "o", org_type: "store", org_name: "Shop <b>", locale: "he",
    payload: { creator: "Dana", opportunity: "10% לכל מכירה" }, currency: null, order_minor: null, commission_minor: null, recipients: [] };
  it("Hebrew and English texts, escaped HTML, visible opt-out link in every email", () => {
    const he = buildEmail(base, "https://x.test")!;
    expect(he.subject).toContain("Dana");
    const html = renderHtml(he, { locale: "he", orgName: base.org_name, unsubscribeUrl: "https://x.test/email/unsubscribe?t=1", site: "https://x.test" });
    expect(html).toContain('dir="rtl"');
    expect(html).toContain("Shop &lt;b&gt;");
    expect(html).toContain("https://x.test/email/unsubscribe?t=1");
    expect(renderText(he, { locale: "he", orgName: "Shop", unsubscribeUrl: "u" })).toContain("הפסקת עדכונים במייל: u");
    const en = buildEmail({ ...base, locale: "en" }, "https://x.test")!;
    expect(en.subject).toBe("Dana joined as your partner");
    expect(renderHtml(en, { locale: "en", orgName: "Shop", unsubscribeUrl: "u", site: "s" })).toContain('dir="ltr"');
  });
  it("every emailed kind has a message; others return none", () => {
    const kinds = ["sale", "first_sale", "partner_joined", "application_received", "application_approved", "application_rejected",
      "payout_due_soon", "payout_overdue", "payout_marked", "payout_confirmed", "payout_disputed", "ops_alert"];
    for (const kind of kinds) for (const org_type of ["store", "creator"] as const) {
      const e = buildEmail({ ...base, kind, org_type, payload: { store: "S", creator: "C", due_at: "2026-12-10T00:00:00Z", alert: "sync_failed" } }, "https://x.test");
      expect(e?.subject, kind).toBeTruthy();
      expect(e!.subject).not.toContain("undefined");
    }
    expect(buildEmail({ ...base, kind: "invoice_issued" }, "https://x.test")).toBeNull();
  });
});
