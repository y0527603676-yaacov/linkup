import "server-only";
import { cookies } from "next/headers";
import type { SupabaseClient } from "@supabase/supabase-js";

/** After a successful sign-in: store the ad campaign labels (lk_src) once for a brand-new account, then clear the cookie. */
export async function recordSignupSource(sb: SupabaseClient): Promise<void> {
  const jar = await cookies();
  const raw = jar.get("lk_src")?.value;
  if (!raw) return;
  try {
    const s = JSON.parse(decodeURIComponent(raw)) as { s?: string; m?: string; c?: string; n?: string; l?: string };
    await sb.rpc("record_signup_source", { p_source: s.s ?? "", p_medium: s.m ?? "", p_campaign: s.c ?? "", p_content: s.n ?? "", p_landing: s.l ?? "" });
  } catch { /* malformed: ignore */ }
  try { jar.delete("lk_src"); } catch { /* read-only context */ }
}
