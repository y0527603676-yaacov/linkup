import Link from "next/link";
import { redirect } from "next/navigation";
import { AppShell, PageHead, Alert, Stat } from "@/components/AppShell";
import { loadApp } from "@/lib/orgs";
import { agencyDict } from "@/i18n/agencies";
import { money, pct, shortDate, errorText as errText } from "@/lib/format";
import { agencyJoinForCreator } from "@/app/app/partner-actions";

type View = {
  link: string; split_bps: number; pending_minor: number; approved_minor: number;
  creator: { id: string; name: string; referral_code: string | null };
  partnerships: { store_org_id: string; store_name: string; website_url: string | null; code: string | null; commission_bps: number; coupon_discount_pct: number; sales: number }[];
  applications: { opportunity_id: string; status: string; created_at: string; title: string; store_name: string }[];
};
type Opp = { id: string; kind: string; title: string; commission_bps: number; coupon_discount_pct: number; auto_approve: boolean; ends_at: string | null; store_org_id: string; store_name: string };

/** ניהול בשם משפיען מיוצג: מצב השותפויות, בקשות פתוחות, והצטרפות להצעות בשמו. רק כשהייצוג פעיל. */
export default async function AgencyManage({ params, searchParams }: { params: Promise<{ link: string }>; searchParams: Promise<Record<string, string | undefined>> }) {
  const [{ link }, sp] = await Promise.all([params, searchParams]);
  const ctx = await loadApp(sp);
  const { sb, org, t, locale } = ctx;
  if (org.type !== "agency") redirect(`/app?org=${org.id}`);
  const a = agencyDict(locale);
  const [{ data: v, error }, { data: cat }] = await Promise.all([
    sb.rpc("agency_creator_view", { p_agency: org.id, p_link: link }),
    sb.rpc("catalog", { p_limit: 50 }),
  ]);
  if (error || !v) redirect(`/app?org=${org.id}&error=not_managed`);
  const d = v as View;
  const joinedStores = new Set(d.partnerships.map((p) => p.store_org_id));
  const asked = new Set(d.applications.map((x) => x.opportunity_id));
  // מה שעוד אפשר להציע: הצעה קבועה של חנות שאין איתה שותפות, או קמפיין שעוד לא נשלחה אליו בקשה
  const open = ((cat ?? []) as Opp[]).filter((o) => !asked.has(o.id) && (o.kind === "campaign" || !joinedStores.has(o.store_org_id)));
  const ok = sp.ok === "joined" ? a.mJoined : sp.ok === "requested" ? a.mRequested : null;
  return (
    <AppShell ctx={ctx} active="home" path={`/app/agency/${link}`}>
      <div className="stack">
        <PageHead title={a.mTitle(d.creator.name)} lead={`${a.share}: ${pct(d.split_bps, locale)}`}>
          <Link className="btn btn-ghost btn-sm" href={`/app?org=${org.id}`}>{a.mBack}</Link>
        </PageHead>
        {ok && <Alert kind="ok" text={ok} />}
        <Alert text={errText(sp.error, t)} />
        <p className="small muted" style={{ margin: 0 }}>{a.mLead}</p>
        <div className="stats">
          <Stat money label={a.mPending} value={money(d.pending_minor, "ILS", locale)} />
          <Stat money label={a.mApproved} value={money(d.approved_minor, "ILS", locale)} />
        </div>

        <section className="section">
          <h2>{a.mPartnerships}</h2>
          {d.partnerships.length === 0 ? <p className="muted">{a.mNoPartnerships}</p> : (
            <div className="list">{d.partnerships.map((p) => (
              <div className="item" key={p.store_org_id}>
                <div className="grow">
                  <div className="title">{p.store_name}</div>
                  <div className="meta">{a.mRate} {pct(p.commission_bps, locale)}{p.coupon_discount_pct ? ` · ${p.coupon_discount_pct}%` : ""} · {a.mSales}: {p.sales}{p.code ? <> · <span dir="ltr">{p.code}</span></> : null}</div>
                </div>
              </div>))}</div>
          )}
        </section>

        {d.applications.length > 0 && (
          <section className="section">
            <h2>{a.mApplications}</h2>
            <div className="list">{d.applications.map((x) => (
              <div className="item" key={x.opportunity_id}>
                <div className="grow">
                  <div className="title">{x.store_name} · {x.title}</div>
                  <div className="meta">{a.mAppStatus[x.status] ?? x.status} · {shortDate(x.created_at, locale)}</div>
                </div>
              </div>))}</div>
          </section>
        )}

        <section className="section">
          <h2>{a.mCatalog}</h2>
          {open.length === 0 ? <p className="muted">{a.mNoCatalog}</p> : (
            <div className="list">{open.map((o) => (
              <div className="item" key={o.id}>
                <div className="grow">
                  <div className="title">{o.store_name} · {o.title}</div>
                  <div className="meta">{a.mRate} {pct(o.commission_bps, locale)}{o.coupon_discount_pct ? ` · ${o.coupon_discount_pct}%` : ""}{o.ends_at ? ` · ${shortDate(o.ends_at, locale)}` : ""}</div>
                </div>
                <form action={agencyJoinForCreator}>
                  <input type="hidden" name="org" value={org.id} />
                  <input type="hidden" name="link" value={d.link} />
                  <input type="hidden" name="opportunity" value={o.id} />
                  <button className="btn btn-primary btn-sm">{o.auto_approve ? a.mJoin : a.mRequest}</button>
                </form>
              </div>))}</div>
          )}
        </section>
      </div>
    </AppShell>
  );
}
