import { readFileSync } from "node:fs";
import { join } from "node:path";
import { beforeAll, describe, expect, it } from "vitest";
import { createDb, createUser, type Db, type Who } from "./harness";

/** Public partner-program pages (/p/<slug>), sign-up source attribution (lk_src) and cookies policy 1.1. */
let db: Db;
const svc: Who = { role: "service_role" };
const owner: Who = { role: "owner" };
const anon: Who = { role: "anon" };
const u: Record<string, Who> = {};
const org: Record<string, string> = {};
const slug: Record<string, string> = {};

const rpc = async <T = any>(who: Who, fn: string, args: Record<string, unknown> = {}): Promise<T> => {
  const keys = Object.keys(args);
  const row = await db.one<{ r: T }>(who, `select public.${fn}(${keys.map((k, i) => `${k} => $${i + 1}`).join(", ")}) as r`, keys.map((k) => args[k]));
  return row.r;
};
const q = <T = any>(sql: string, p: unknown[] = []) => db.as<T>(owner, sql, p);

beforeAll(async () => {
  db = await createDb();
  for (const k of ["live", "draft", "test", "c", "admin", "old"]) u[k] = { role: "authenticated", userId: await createUser(db, `${k}@pp.test`) };
  await q(`insert into platform_admins(user_id) values ($1)`, [(u.admin as any).userId]);
  for (const [k, status] of [["live", "live"], ["draft", "paused"], ["test", "live"]] as const) {
    org[k] = await rpc(u[k]!, "create_organization", { p_type: "store", p_name: `Store ${k}` });
    const conn = (await rpc(u[k]!, "create_store_connection", { p_org: org[k], p_site_url: `${k}.example.co.il` })).connection_id;
    await rpc(svc, "plugin_sync", { p_connection: conn, p_plugin_version: "0.3.1" });
    await rpc(u[k]!, "save_standing_opportunity", { p_store: org[k], p_title: `Offer ${k}`, p_description: null,
      p_commission_bps: 1200, p_coupon_pct: 10, p_auto_approve: true, p_status: status });
    slug[k] = (await q<{ slug: string }>(`select slug from organizations where id = $1`, [org[k]]))[0]!.slug;
  }
  await q(`update organizations set is_test = true where id = $1`, [org.test]);
});

describe("public program pages", () => {
  it("lists only real stores with a live offer, readable without signing in", async () => {
    const list = await rpc<{ slug: string }[]>(anon, "public_store_programs");
    expect(list.map((x) => x.slug)).toEqual([slug.live]);
  });
  it("a live store's page shows its offer terms; draft and test stores have no page", async () => {
    const p = await rpc<any>(anon, "public_store_program", { p_slug: slug.live });
    expect(p.name).toBe("Store live");
    expect(p.offers).toHaveLength(1);
    expect(p.offers[0]).toMatchObject({ commission_bps: 1200, discount_pct: 10, auto_approve: true });
    expect(p.partners).toBe(0);
    expect(await rpc(anon, "public_store_program", { p_slug: slug.draft })).toBeNull();
    expect(await rpc(anon, "public_store_program", { p_slug: slug.test })).toBeNull();
    expect(await rpc(anon, "public_store_program", { p_slug: "no-such-store" })).toBeNull();
  });
  it("exposes no private store data", async () => {
    const p = await rpc<any>(anon, "public_store_program", { p_slug: slug.live });
    expect(Object.keys(p).sort()).toEqual(["description", "logo_url", "name", "offers", "partners", "slug", "website_url"]);
  });
});

describe("sign-up sources", () => {
  it("a new account is attributed once; trimmed labels; the first source wins", async () => {
    await rpc(u.c!, "record_signup_source", { p_source: "facebook", p_medium: "paid", p_campaign: "launch", p_content: "x".repeat(500), p_landing: "/" });
    await rpc(u.c!, "record_signup_source", { p_source: "google", p_medium: "cpc", p_campaign: "other", p_content: null, p_landing: "/" });
    const rows = await q<any>(`select * from signup_sources where user_id = $1`, [(u.c as any).userId]);
    expect(rows).toHaveLength(1);
    expect(rows[0]).toMatchObject({ source: "facebook", campaign: "launch" });
    expect(rows[0].content).toHaveLength(120);
  });
  it("an existing user returning through an ad is not counted as a sign-up", async () => {
    await db.transaction(async (tx) => {
      await tx.exec(`set local session_replication_role = replica`);
      await tx.query(`update auth.users set created_at = now() - interval '3 days' where id = $1`, [(u.old as any).userId]);
    });
    await rpc(u.old!, "record_signup_source", { p_source: "facebook", p_medium: null, p_campaign: "launch", p_content: null, p_landing: "/" });
    expect(await q(`select 1 from signup_sources where user_id = $1`, [(u.old as any).userId])).toHaveLength(0);
  });
  it("anonymous calls do nothing; users cannot read the table; only admins see the report", async () => {
    await expect(rpc(anon, "record_signup_source", { p_source: "x", p_medium: null, p_campaign: null, p_content: null, p_landing: null })).rejects.toThrow();
    const peek = await db.as(u.c!, `select * from signup_sources`).catch(() => []);  // no grant or no policy: either way nothing is visible
    expect(peek).toHaveLength(0);
    await expect(rpc(u.c!, "admin_signup_sources", { p_days: 30 })).rejects.toThrow(/forbidden/);
    const report = await rpc<any[]>(u.admin!, "admin_signup_sources", { p_days: 30 });
    expect(report).toEqual([{ source: "facebook", campaign: "launch", signups: 1, stores: 0, creators: 0 }]);
  });
});

describe("cookies policy 1.1", () => {
  it("is published in both languages and names every site cookie, without forcing re-acceptance", async () => {
    // In the test database documents start as drafts: publish 1.0 as in production, then run the 1.1 migration again.
    const sql = (f: string) => readFileSync(join(__dirname, "../../../../supabase", f), "utf8");
    // Same order as production: v1 drafts, the reviewed draft edits, publication, then 1.1.
    for (const f of ["seed/legal_documents_v1_draft.sql", "migrations/20261115100100_legal_drafts_platforms.sql", "migrations/20261115100300_legal_drafts_closure.sql"]) { await db.exec("discard temp"); await db.exec(sql(f)); }
    await rpc(u.admin!, "publish_legal_version", { p_key: "cookies", p_version: 1, p_effective_from: null });
    await db.exec("discard temp");
    await db.exec(sql("migrations/20261201100200_cookies_1_1_site_cookies.sql"));
    const rows = await q<any>(`select locale, body, requires_reacceptance from legal_documents where doc_key = 'cookies' and version = 2 and status = 'published' order by locale`);
    expect(rows.map((r) => r.locale)).toEqual(["en", "he"]);
    for (const r of rows) {
      for (const c of ["lk_lang", "lk_org", "lk_src"]) expect(r.body).toContain(c);
      expect(r.requires_reacceptance).toBe(false);
    }
  });
});
