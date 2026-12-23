"use server";
import { redirect } from "next/navigation";
import { getSupabase } from "@/lib/supabase/server";
import { errorCode } from "@/lib/format";

const str = (f: FormData, k: string) => String(f.get(k) ?? "").trim();
const q = (o: Record<string, string>) => new URLSearchParams(o).toString();

/* ---------- Duosell Partners ---------- */

/** בקשת הצטרפות: יוצרת פעילות שותף בהמתנה לאישור. סגור לציבור כל עוד partners_open כבוי. */
export async function partnerApply(form: FormData) {
  if (form.getAll("track").map(String).includes("agency")) return agencyApply(form);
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

/* ---------- סוכנויות ---------- */
const backTo = (path: string, org: string, extra: Record<string, string> = {}) =>
  `${path === "/app/settings" ? "/app/settings" : "/app"}?${q({ org, ...extra })}${path === "/app/settings" ? "#agency" : ""}`;

export async function agencyApply(form: FormData) {
  const sb = await getSupabase();
  const { data, error } = await sb.rpc("agency_apply", { p_name: str(form, "name"), p_website_url: str(form, "website") || null, p_note: str(form, "note") || null });
  if (error) redirect(`/app/partner/apply?${q({ error: errorCode(error) })}`);
  redirect(`/app?${q({ org: String(data) })}`);
}

export async function agencyInvite(form: FormData) {
  const org = str(form, "org");
  const pctNum = Number(str(form, "split").replace(",", "."));
  const sb = await getSupabase();
  const { error } = await sb.rpc("agency_invite", { p_agency: org, p_creator_code: str(form, "code").toUpperCase(),
    p_split_bps: Number.isFinite(pctNum) ? Math.round(pctNum * 100) : -1 });
  redirect(backTo("/app", org, error ? { error: errorCode(error) } : { ok: "invited" }));
}

/** מכל צד: סיום ייצוג או ביטול הזמנה. */
export async function agencyEnd(form: FormData) {
  const org = str(form, "org");
  const sb = await getSupabase();
  const { error } = await sb.rpc("agency_end", { p_org: org, p_link: str(form, "link"), p_reason: str(form, "reason") || null });
  redirect(backTo(str(form, "back"), org, error ? { error: errorCode(error) } : { ok: "ended" }));
}

/** הסוכנות מצטרפת להצעה בשם משפיען שהיא מייצגת (רק כשהייצוג פעיל). */
export async function agencyJoinForCreator(form: FormData) {
  const org = str(form, "org"); const link = str(form, "link");
  const sb = await getSupabase();
  const { data, error } = await sb.rpc("agency_join_opportunity", { p_agency: org, p_link: link, p_opportunity: str(form, "opportunity") });
  const base = `/app/agency/${encodeURIComponent(link)}`;
  redirect(`${base}?${q(error ? { org, error: errorCode(error) } : { org, ok: (data as any)?.status === "approved" ? "joined" : "requested" })}`);
}

export async function creatorAgencyRespond(form: FormData) {
  const org = str(form, "org");
  const sb = await getSupabase();
  const { error } = await sb.rpc("creator_agency_respond", { p_creator: org, p_link: str(form, "link"), p_accept: str(form, "accept") === "1",
    p_high_split_ack: str(form, "ack") === "1" });
  redirect(backTo("/app/settings", org, error ? { error: errorCode(error) } : { ok: "saved" }));
}

/** שותף פותח בירור שיוך לפי כתובת האתר של החנות. */
export async function partnerDisputeOpen(form: FormData) {
  const org = str(form, "org");
  const sb = await getSupabase();
  const { error } = await sb.rpc("partner_dispute_open_by_site", { p_org: org, p_site: str(form, "site"), p_reason: str(form, "reason") });
  redirect(`/app?${q(error ? { org, error: errorCode(error) } : { org, ok: "dispute_sent" })}#dispute`);
}
