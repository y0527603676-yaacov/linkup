"use server";
import { redirect } from "next/navigation";
import { getOrigin, getSupabase } from "@/lib/supabase/server";
import { safeNext } from "@/lib/format";
import { recordSignupSource } from "@/lib/signup-source";

export async function sendLink(form: FormData) {
  const email = String(form.get("email") ?? "").trim().toLowerCase();
  const next = safeNext(form.get("next"));
  const resend = form.get("resend") === "1";
  const sentQs = `sent=1&email=${encodeURIComponent(email)}&next=${encodeURIComponent(next)}`;
  if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email) || email.length > 200) {
    redirect(`/login?error=email&next=${encodeURIComponent(next)}`);
  }
  const sb = await getSupabase();
  const origin = await getOrigin();
  // Public sign-up stays closed until the sign-in e-mail test passes (set LINKUP_SIGNUPS_OPEN=true in Vercel).
  // Until then only existing accounts can log in.
  // While sign-up is closed, only addresses the admin approved for testing may create a new account.
  const open = process.env.LINKUP_SIGNUPS_OPEN === "true"
    || (await sb.rpc("signup_allowed", { p_email: email })).data === true
    || (await invitedThrough(next));
  const { error } = await sb.auth.signInWithOtp({
    email,
    options: { shouldCreateUser: open, emailRedirectTo: `${origin}/auth/callback?next=${encodeURIComponent(next)}` },
  });
  if (error) {
    const closed = !open && /signups? not allowed|not found|otp_disabled/i.test(`${error.message} ${(error as { code?: string }).code ?? ""}`);
    const code = closed ? "signups_closed" : "send_failed";
    redirect(resend ? `/login?${sentQs}&error=${code}` : `/login?error=${code}&next=${encodeURIComponent(next)}`);
  }
  redirect(`/login?${sentQs}${resend ? "&resent=1" : ""}`);
}

/** 6-digit code from the same e-mail (works in any app or browser, including an installed iPhone app). */
export async function verifyCode(form: FormData) {
  const email = String(form.get("email") ?? "").trim().toLowerCase();
  const token = String(form.get("code") ?? "").replace(/\s/g, "");
  const next = safeNext(form.get("next"));
  const sb = await getSupabase();
  const { error } = await sb.auth.verifyOtp({ email, token, type: "email" });
  if (error) redirect(`/login?sent=1&email=${encodeURIComponent(email)}&error=bad_code&next=${encodeURIComponent(next)}`);
  await recordSignupSource(sb);
  redirect(next);
}

/** Pilot: someone who opens a valid personal invitation (a partnership proposal or a team invitation) may create an
 *  account even though public sign-up is closed. Off unless LINKUP_PILOT_INVITES=true. Only open invitations count. */
async function invitedThrough(next: string): Promise<boolean> {
  if (process.env.LINKUP_PILOT_INVITES !== "true") return false;
  const sb = await getSupabase();
  const offer = next.match(/^\/o\/([0-9a-f]{24})$/)?.[1];
  if (offer) {
    const { data } = await sb.rpc("get_public_proposal", { p_token: offer });
    return !!data && ["sent", "opened"].includes((data as { status?: string }).status ?? "");
  }
  const team = next.match(/^\/team\/([0-9a-f]{32})$/)?.[1];
  if (team) {
    const { data } = await sb.rpc("get_team_invite", { p_token: team });
    return (data as { valid?: boolean } | null)?.valid === true;
  }
  return false;
}
