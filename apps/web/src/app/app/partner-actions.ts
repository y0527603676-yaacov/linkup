"use server";
import { redirect } from "next/navigation";
import { getSupabase } from "@/lib/supabase/server";
import { errorCode } from "@/lib/format";

const str = (f: FormData, k: string) => String(f.get(k) ?? "").trim();
const q = (o: Record<string, string>) => new URLSearchParams(o).toString();

/* ---------- Duosell Partners ---------- */

/** בקשת הצטרפות: יוצרת פעילות שותף בהמתנה לאישור. סגור לציבור כל עוד partners_open כבוי. */
export async function partnerApply(form: FormData) {
  const tracks = form.getAll("track").map(String).filter((t) => t === "referral" || t === "technology");
  const sb = await getSupabase();
  const { data, error } = await sb.rpc("partner_apply", {
    p_name: str(form, "name"), p_website_url: str(form, "website") || null, p_tracks: tracks, p_note: str(form, "note") || null,
  });
  if (error) redirect(`/app/partner/apply?${q({ error: errorCode(error) })}`);
  redirect(`/app?${q({ org: String(data) })}`);
}

/** החנות מבטלת גישת שירות של שותף. זכויות ההפניה הכספיות לא משתנות; האחוז חוזר למסלול ההפניות. */
export async function storeRevokePartner(form: FormData) {
  const org = str(form, "org");
  const sb = await getSupabase();
  const { error } = await sb.rpc("store_revoke_partner", { p_store: org, p_partner: str(form, "partner") });
  redirect(`/app/settings?${q(error ? { org, error: errorCode(error) } : { org, ok: "revoked" })}#partners`);
}

/** ניהול: אישור, הקפאה, סיום או דחייה של מסלול שותף; תנאים; הכרעה במחלוקות שיוך. */
export async function adminPartnerAction(form: FormData) {
  const org = str(form, "org");
  const op = str(form, "op");
  const sb = await getSupabase();
  let error: { message?: string } | null = null;
  if (op === "status") {
    ({ error } = await sb.rpc("admin_partner_set_status", { p_org: str(form, "target"), p_track: str(form, "track"), p_status: str(form, "status"),
      p_breach: str(form, "breach") === "1", p_note: str(form, "note") || null }));
  } else if (op === "dispute") {
    ({ error } = await sb.rpc("admin_partner_dispute_resolve", { p_dispute: str(form, "id"), p_accept: str(form, "accept") === "1", p_resolution: str(form, "resolution") }));
  } else if (op === "terms") {
    let tiers: unknown = null;
    try { tiers = JSON.parse(str(form, "tiers")); } catch { error = { message: "invalid_tiers" }; }
    const n = (k: string) => Number(str(form, k));
    if (!error) ({ error } = await sb.rpc("admin_partner_terms_set", { p_track: str(form, "track"), p_partner: str(form, "target") || null, p_tiers: tiers,
      p_full_months: n("full"), p_tail_months: n("tail"), p_tail_bps: Math.round(n("tail_pct") * 100), p_active_days: n("active_days"),
      p_link_days: n("link_days"), p_connect_days: n("connect_days") }));
  } else if (op === "open") {
    ({ error } = await sb.rpc("admin_set_setting", { p_key: "partners_open", p_value: str(form, "value") === "true" }));
  }
  redirect(`/app/admin?${q(error ? { org, tab: "partners", error: errorCode(error) } : { org, tab: "partners", ok: op })}`);
}
