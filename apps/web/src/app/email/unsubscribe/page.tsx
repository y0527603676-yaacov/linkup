import type { Metadata } from "next";
import Link from "next/link";
import { redirect } from "next/navigation";
import { PublicPage } from "@/components/Site";
import { getT } from "@/i18n";
import { getSupabase } from "@/lib/supabase/server";

export const metadata: Metadata = { title: "Email updates", robots: { index: false, follow: false } };

const valid = (t: string) => /^[0-9a-f-]{36}$/i.test(t);

async function unsubscribe(form: FormData) {
  "use server";
  const t = String(form.get("t") ?? "");
  let ok = false;
  if (valid(t)) {
    const sb = await getSupabase();
    ok = (await sb.rpc("email_unsubscribe", { p_token: t })).data === true;
  }
  redirect(`/email/unsubscribe?${ok ? "done=1" : "invalid=1"}`);
}

/** Opened from the link in an email. A button (not the link itself) stops the emails, so mail scanners that open links change nothing. */
export default async function Page({ searchParams }: { searchParams: Promise<Record<string, string | undefined>> }) {
  const sp = await searchParams;
  const { t } = await getT();
  const u = t.notifications.unsub;
  const token = sp.t ?? "";
  return (
    <PublicPage path="/email/unsubscribe">
      <section className="container" style={{ padding: "56px 16px 96px", maxWidth: 560 }}>
        <div className="card" style={{ padding: 28 }}>
          <h1 style={{ marginTop: 0 }}>{sp.done ? u.done : u.title}</h1>
          {sp.done ? <p className="muted">{u.doneNote}</p>
            : sp.invalid || !valid(token) ? <p className="muted">{u.invalid}</p>
            : (<>
                <p className="muted">{u.lead}</p>
                <form action={unsubscribe}><input type="hidden" name="t" value={token} /><button className="btn btn-primary">{u.button}</button></form>
              </>)}
          {(sp.done || sp.invalid || !valid(token)) && <p style={{ marginTop: 20 }}><Link className="btn btn-ghost btn-sm" href="/app/notifications">{u.toApp}</Link></p>}
        </div>
      </section>
    </PublicPage>
  );
}
