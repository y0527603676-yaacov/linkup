// Sends notification emails through Resend. Deployed with verify_jwt = false; the caller (DB trigger / 5-minute retry)
// proves itself with the x-linkup-cron token from Vault. RESEND_API_KEY is an Edge Function secret (never in the repo).
import { createClient } from "npm:@supabase/supabase-js@2";
import { buildEmail, renderHtml, renderText, type Pending } from "./core.ts";

const supabase = createClient(Deno.env.get("SUPABASE_URL")!, Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!, {
  auth: { persistSession: false, autoRefreshToken: false },
});
const SITE = (Deno.env.get("SITE_URL") ?? "https://linkup-tawny.vercel.app").replace(/\/$/, "");
const FROM = Deno.env.get("EMAIL_FROM") ?? "Duosell <updates@linkup.clearwise.me>";
const json = (body: unknown, status = 200) => new Response(JSON.stringify(body), { status, headers: { "Content-Type": "application/json" } });
const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));

async function idKey(s: string) {
  const d = await crypto.subtle.digest("SHA-256", new TextEncoder().encode(s));
  return [...new Uint8Array(d)].slice(0, 16).map((b) => b.toString(16).padStart(2, "0")).join("");
}

Deno.serve(async (req) => {
  if (req.method !== "POST") return json({ error: "method_not_allowed" }, 405);
  const ok = await supabase.rpc("push_check_cron", { p_token: req.headers.get("x-linkup-cron") ?? "" });
  if (ok.data !== true) return json({ error: "unauthorized" }, 401);
  const key = Deno.env.get("RESEND_API_KEY");
  if (!key) return json({ error: "not_configured" }, 503);

  const { data, error } = await supabase.rpc("email_pending", { p_limit: 40 });
  if (error) return json({ error: "pending_failed" }, 500);
  const items = (data ?? []) as Pending[];
  const done: string[] = [];
  let sent = 0, failed = 0;
  for (const n of items) {
    const e = buildEmail(n, SITE);
    if (!e || n.recipients.length === 0) { done.push(n.id); continue; }
    let transient = false;
    for (const r of n.recipients) {
      const unsubscribeUrl = `${SITE}/email/unsubscribe?t=${r.token}`;
      const oneClickUrl = `${SITE}/api/email/unsubscribe?t=${r.token}`;
      const opts = { locale: n.locale, orgName: n.org_name, unsubscribeUrl, site: SITE };
      const res = await fetch("https://api.resend.com/emails", {
        method: "POST",
        headers: {
          Authorization: `Bearer ${key}`, "Content-Type": "application/json",
          // A retry of the same notification never sends the same recipient twice (Resend keeps keys for 24 hours).
          "Idempotency-Key": await idKey(`${n.id}:${r.email}`),
        },
        body: JSON.stringify({
          from: FROM, to: [r.email], subject: e.subject, html: renderHtml(e, opts), text: renderText(e, opts),
          headers: { "List-Unsubscribe": `<${oneClickUrl}>`, "List-Unsubscribe-Post": "List-Unsubscribe=One-Click" },
          tags: [{ name: "kind", value: n.kind }],
        }),
      }).catch(() => null);
      if (res && res.ok) sent++;
      else {
        failed++;
        // 4xx other than rate limit = permanent for this recipient (bad address etc.); 429/5xx/network = retry later.
        if (!res || res.status === 429 || res.status >= 500) transient = true;
        else console.error("resend rejected", res.status, await res.text().catch(() => ""));
      }
      await sleep(550); // stay under Resend's per-second rate limit
    }
    if (!transient) done.push(n.id);
  }
  if (done.length) await supabase.rpc("email_done", { p_notification_ids: done });
  return json({ ok: true, notifications: items.length, sent, failed });
});
