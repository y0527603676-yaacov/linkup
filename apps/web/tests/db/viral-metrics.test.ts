import { beforeAll, describe, expect, it } from "vitest";
import { createDb, createUser, type Db, type Who } from "./harness";

/** Admin virality metrics: spread factor inputs, referral share, cycle time; real activities only; admins only. */
let db: Db;
const owner: Who = { role: "owner" };
const u: Record<string, Who> = {};
const org: Record<string, string> = {};

const rpc = async <T = any>(who: Who, fn: string, args: Record<string, unknown> = {}): Promise<T> => {
  const keys = Object.keys(args);
  const row = await db.one<{ r: T }>(who, `select public.${fn}(${keys.map((k, i) => `${k} => $${i + 1}`).join(", ")}) as r`, keys.map((k) => args[k]));
  return row.r;
};
const q = (sql: string, p: unknown[] = []) => db.transaction(async (tx) => { await tx.exec(`set local session_replication_role = replica`); await tx.query(sql, p); });

beforeAll(async () => {
  db = await createDb();
  for (const k of ["admin", "old1", "old2", "new1", "new2", "new3", "t"]) u[k] = { role: "authenticated", userId: await createUser(db, `${k}@vm.test`) };
  await db.as(owner, `insert into platform_admins(user_id) values ($1)`, [(u.admin as any).userId]);
  for (const k of ["old1", "old2", "new1", "new2", "new3", "t"])
    org[k] = await rpc(u[k]!, "create_organization", { p_type: k.startsWith("old") ? "store" : "creator", p_name: `Org ${k}` });
  // Two activities joined 60 days ago; new1 joined 10 days after old1 through its invite, new2 through old2's page; new3 came alone.
  await q(`update organizations set created_at = now() - interval '60 days' where id = any($1)`, [[org.old1, org.old2]]);
  await q(`update organizations set created_at = now() - interval '50 days' + interval '0 days' where id = $1`, [org.new1]);
  await q(`update organizations set created_at = now() - interval '5 days' where id = $1`, [org.new2]);
  await q(`update organizations set is_test = true where id = $1`, [org.t]);
  await q(`insert into referrals(referrer_org_id, referred_org_id, source, reward_bps) values ($1, $2, 'proposal', 0), ($3, $4, 'partner_page', 0), ($1, $5, 'proposal', 0)`,
    [org.old1, org.new1, org.old2, org.new2, org.t]);
});

describe("admin virality metrics", () => {
  it("counts new activities brought by existing ones, inviters and the cycle time; test activities excluded", async () => {
    const m = await rpc<any>(u.admin!, "admin_viral_metrics", { p_days: 30, p_include_test: false });
    expect(m).toMatchObject({ days: 30, base: 3, new: 2, referred_new: 1, inviters: 1, referrals_total: 2 });
    expect(Number(m.cycle_median_days)).toBeCloseTo(32.5, 0);  // 10 days and 55 days
  });
  it("only platform admins can read it", async () => {
    await expect(rpc(u.old1!, "admin_viral_metrics", { p_days: 30, p_include_test: false })).rejects.toThrow(/forbidden/);
  });
});
