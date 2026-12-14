import Link from "next/link";
import { redirect } from "next/navigation";
import { AppShell, PageHead, Alert } from "@/components/AppShell";
import { loadApp } from "@/lib/orgs";
import { errorText, shortDate } from "@/lib/format";
import { updateOrg, saveTaxProfile } from "../actions";
import { storeRevokePartner, creatorAgencyRespond, agencyEnd } from "../partner-actions";
import { agencyDict } from "@/i18n/agencies";
import { pct } from "@/lib/format";
import { CopyButton } from "@/components/CopyButton";
import { partnerDict } from "@/i18n/partners";

export default async function Settings({ searchParams }: { searchParams: Promise<Record<string, string | undefined>> }) {
  const sp = await searchParams;
  const ctx = await loadApp(sp);
  const { sb, org, status, t, locale } = ctx;
  if (!status.is_admin) redirect(`/app?org=${org.id}`);
  const s = t.settings;
  const [{ data: o }, { data: tp }] = await Promise.all([
    sb.from("organizations").select("name, website_url, description, logo_url, locale").eq("id", org.id).single(),
    sb.from("tax_profiles").select("*").eq("org_id", org.id).maybeSingle(),
  ]);
  // שותפים טכנולוגיים עם גישת שירות לחנות (רק מצב החיבור). החנות יכולה לבטל בכל רגע.
  const { data: pg } = org.type === "store" ? await sb.rpc("store_partner_grants", { p_store: org.id }) : { data: null };
  const grants = (pg ?? []) as { partner_org_id: string; name: string; granted_at: string }[];
  const pgT = partnerDict(locale).storeGrants;
  // משפיען: הזמנות וייצוג של סוכנות, עם הקוד האישי שהסוכנות צריכה
  const { data: al } = org.type === "creator" ? await sb.rpc("creator_agency_links", { p_creator: org.id }) : { data: null };
  const ag = al as { high_split_bps: number; wind_down_days: number; links: { id: string; agency: string; status: string; split_bps: number; wind_down_until: string | null }[] } | null;
  const aT = agencyDict(locale);
  const { data: rc } = org.type === "creator" ? await sb.from("organizations").select("referral_code").eq("id", org.id).single() : { data: null };
  const x = t.taxp;
  return (
    <AppShell ctx={ctx} active="settings" path="/app/settings">
      <div className="narrow">
        <PageHead title={s.title} />
        <Alert text={errorText(sp.error, t)} />
        {sp.ok && <Alert kind="ok" text={s.saved} />}
        <form action={updateOrg} className="card stack">
          <input type="hidden" name="org" value={org.id} />
          <label className="field"><span>{s.name}</span><input name="name" required minLength={2} maxLength={80} defaultValue={o?.name} /></label>
          <label className="field"><span>{s.website}</span><input name="website" dir="ltr" inputMode="url" defaultValue={o?.website_url ?? ""} /></label>
          <label className="field"><span>{s.description}</span><textarea name="description" maxLength={500} defaultValue={o?.description ?? ""} /></label>
          <label className="field"><span>{s.logo}</span><input name="logo" dir="ltr" inputMode="url" defaultValue={o?.logo_url ?? ""} placeholder="https://" /></label>
          <label className="field"><span>{s.locale}</span>
            <select name="locale" defaultValue={o?.locale ?? "he"}><option value="he">עברית</option><option value="en">English</option></select></label>
          <button className="btn btn-primary">{t.common.save}</button>
        </form>
        <form action={saveTaxProfile} className="card stack section" id="tax">
          <input type="hidden" name="org" value={org.id} />
          <h2>{x.title}</h2>
          <p className="small muted">{x.lead}</p>
          <p className="small"><span className={`badge ${tp?.verified_at ? "badge-money" : "badge-warn"}`}>{!tp ? x.none : tp.verified_at ? x.verified : x.pending}</span></p>
          <label className="field"><span>{x.legalName}</span><input name="legal_name" required minLength={2} maxLength={200} defaultValue={tp?.legal_name ?? ""} /></label>
          <label className="field"><span>{x.classification}</span>
            <select name="classification" required defaultValue={tp?.classification ?? ""}><option value="" disabled>—</option>
              {Object.entries(x.classes).map(([k, v]) => <option key={k} value={k}>{v}</option>)}</select></label>
          <label className="field"><span>{x.taxId}</span><input name="tax_id" dir="ltr" maxLength={40} defaultValue={tp?.tax_id ?? ""} /></label>
          <label className="field"><span>{x.address}</span><input name="address" maxLength={300} defaultValue={tp?.address ?? ""} /></label>
          <label className="field"><span>{x.country}</span><input name="country" dir="ltr" maxLength={2} pattern="[A-Za-z]{2}" defaultValue={tp?.country ?? "IL"} /></label>
          <details><summary className="small">{x.foreignTitle}</summary>
            <div className="stack" style={{ marginTop: 8 }}>
              <label className="row small"><input type="checkbox" name="no_il" value="1" defaultChecked={tp?.foreign_no_il_presence ?? false} /> {x.noIl}</label>
              <label className="field"><span>{x.evidence}</span><input name="evidence" maxLength={500} defaultValue={tp?.foreign_evidence ?? ""} /></label>
              <label className="field"><span>{x.payMethod}</span><input name="payment_method" maxLength={200} defaultValue={tp?.foreign_payment_method ?? ""} /></label>
            </div></details>
          <p className="small muted">{x.resetNote} {tp?.classification === "private_individual" ? x.privateNote : ""}</p>
          <button className="btn btn-primary">{x.save}</button>
        </form>
        {org.type === "creator" && ag && (
          <section className="card stack section" id="agency">
            <h2>{aT.cTitle}</h2>
            <p className="small muted">{aT.cLead}</p>
            {ag.links.filter((l) => l.status === "invited").map((l) => {
              const high = l.split_bps > ag.high_split_bps;
              return (
                <form key={l.id} action={creatorAgencyRespond} className="stack" style={{ gap: 8 }}>
                  <input type="hidden" name="org" value={org.id} /><input type="hidden" name="link" value={l.id} />
                  <p style={{ margin: 0 }}><b>{aT.cInvite(l.agency, pct(l.split_bps, locale))}</b></p>
                  <p className="small muted" style={{ margin: 0 }}>{aT.cExplain}</p>
                  {high && <p className="alert alert-warn" role="status" style={{ margin: 0 }}>{aT.cHigh(pct(l.split_bps, locale))}</p>}
                  {high && <label className="row small" style={{ gap: 6 }}><input type="checkbox" name="ack" value="1" required style={{ width: "auto" }} />{aT.cHighAck}</label>}
                  <div className="row" style={{ gap: 8 }}>
                    <button className="btn btn-primary btn-sm" name="accept" value="1">{aT.accept}</button>
                    <button className="btn btn-ghost btn-sm" name="accept" value="0" formNoValidate>{aT.decline}</button>
                  </div>
                </form>);
            })}
            {ag.links.filter((l) => l.status === "active").map((l) => (
              <form key={l.id} action={agencyEnd} className="stack" style={{ gap: 8 }}>
                <input type="hidden" name="org" value={org.id} /><input type="hidden" name="link" value={l.id} /><input type="hidden" name="back" value="/app/settings" />
                <p style={{ margin: 0 }}><b>{aT.cActive(l.agency, pct(l.split_bps, locale))}</b></p>
                <p className="small muted" style={{ margin: 0 }}>{aT.leaveNote(ag.wind_down_days)}</p>
                <div><button className="btn btn-ghost btn-sm">{aT.leave}</button></div>
              </form>
            ))}
            {rc?.referral_code && (
              <div className="row" style={{ gap: 8, flexWrap: "wrap", alignItems: "center" }}>
                <span className="small muted">{aT.cCode}</span>
                <span className="keybox" dir="ltr">{rc.referral_code}</span>
                <CopyButton text={rc.referral_code} label={t.common.copy ?? "Copy"} />
              </div>
            )}
          </section>
        )}
        {org.type === "store" && grants.length > 0 && (
          <section className="card stack section" id="partners">
            <h2>{pgT.title}</h2>
            <p className="small muted">{pgT.lead}</p>
            <div className="list">
              {grants.map((g) => (
                <form key={g.partner_org_id} action={storeRevokePartner} className="item">
                  <input type="hidden" name="org" value={org.id} /><input type="hidden" name="partner" value={g.partner_org_id} />
                  <div><div className="title">{g.name}</div><div className="meta">{shortDate(g.granted_at, locale)}</div></div>
                  <button className="btn btn-ghost btn-sm" type="submit">{pgT.revoke}</button>
                </form>
              ))}
            </div>
          </section>
        )}
        {org.type === "store" && <p className="section center"><Link href={`/app/connect?org=${org.id}`}>{t.connect.title}</Link> · <Link href={`/app/products?org=${org.id}`}>{t.nav.products}</Link></p>}
      </div>
    </AppShell>
  );
}
