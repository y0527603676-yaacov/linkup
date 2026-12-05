import { readFileSync } from "node:fs";
import { join } from "node:path";
import { it, expect } from "vitest";
import { createDb, createUser } from "./harness";
it("legal rename: new versions with Duosell, label bumped, closing note, old versions kept", async () => {
  const db = await createDb();
  const sql = (f: string) => readFileSync(join(__dirname, "../../../../supabase", f), "utf8");
  for (const f of ["seed/legal_documents_v1_draft.sql", "migrations/20261115100100_legal_drafts_platforms.sql", "migrations/20261115100300_legal_drafts_closure.sql"]) { await db.exec("discard temp"); await db.exec(sql(f)); }
  const admin = await createUser(db, "a@lr.test");
  await db.as({ role: "owner" }, `insert into platform_admins(user_id) values ($1)`, [admin]);
  const keys = (await db.as<any>({ role: "owner" }, `select distinct doc_key from legal_documents`)).map((r: any) => r.doc_key);
  for (const k of keys) await db.one({ role: "authenticated", userId: admin } as any, `select public.publish_legal_version($1, 1, null) as r`, [k]);
  await db.exec("discard temp"); await db.exec(sql("migrations/20261205100000_legal_rename_duosell.sql"));
  const rows = await db.as<any>({ role: "owner" }, `select doc_key, locale, version, body, status from legal_documents order by doc_key, locale, version`);
  const v2 = rows.filter((r: any) => r.version === 2);
  expect(v2.length).toBeGreaterThan(10);
  for (const r of v2) {
    expect(r.body.split("LINKUP").length - 1).toBe(1);   // only in the closing note
    expect(r.body).toMatch(r.locale === "he" ? /השירות נקרא בעבר LINKUP/ : /previously called LINKUP/);
    expect(r.body).toMatch(/(גרסה|Version) 1\.1 \|/);
  }
  expect(rows.filter((r: any) => r.version === 1).every((r: any) => r.status === "published")).toBe(true);
});
