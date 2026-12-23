import { Logo } from "@/components/Site";
import { Alert } from "@/components/AppShell";
import { getT } from "@/i18n";
import { errorText } from "@/lib/format";
import { partnerDict } from "@/i18n/partners";
import { partnerApply } from "../../partner-actions";
import { getMyOrgs } from "@/lib/orgs";
import Link from "next/link";

/** הצטרפות ל-Duosell Partners: טופס קצר אחד. כל בקשה נבדקת ידנית לפני שהיא פעילה. */
export default async function PartnerApply({ searchParams }: { searchParams: Promise<Record<string, string | undefined>> }) {
  const sp = await searchParams;
  const { t, locale } = await getT();
  const p = partnerDict(locale).apply;
  // מי שכבר רשום כשותף או כסוכנות מקבל קישור ישיר ללוח שלו, ולא טופס הרשמה נוסף
  const mine = (await getMyOrgs()).filter((o) => o.type === "partner" || o.type === "agency");
  if (mine.length > 0) {
    return (
      <div className="auth-wrap">
        <div className="card stack">
          <Logo href="/app" />
          <h1>{p.already}</h1>
          {mine.map((o) => (
            <Link key={o.id} className="btn btn-primary" href={`/app?org=${o.id}`}>{p.open(o.name)}</Link>
          ))}
        </div>
      </div>
    );
  }
  const err = sp.error === "partners_closed" ? p.closed : errorText(sp.error, t);
  return (
    <div className="auth-wrap">
      <div className="card stack">
        <Logo href="/app" />
        <h1>{p.title}</h1>
        <p className="muted">{p.lead}</p>
        <Alert text={err} kind={sp.error === "partners_closed" ? "warn" : "error"} />
        <form action={partnerApply} className="stack">
          <label className="field"><span>{p.name}</span><input name="name" required minLength={2} maxLength={80} autoComplete="organization" /></label>
          <label className="field"><span>{p.website}</span><input name="website" type="url" inputMode="url" dir="ltr" placeholder="https://" /></label>
          <fieldset className="stack" style={{ border: 0, padding: 0, margin: 0, gap: 8 }}>
            <legend style={{ fontWeight: 600, marginBottom: 6 }}>{p.track}</legend>
            <label className="row" style={{ gap: 8, alignItems: "flex-start" }}><input type="radio" name="track" value="technology" defaultChecked required /> <span>{p.technology}</span></label>
            <label className="row" style={{ gap: 8, alignItems: "flex-start" }}><input type="radio" name="track" value="referral" /> <span>{p.referral}</span></label>
            <label className="row" style={{ gap: 8, alignItems: "flex-start" }}><input type="radio" name="track" value="agency" /> <span>{p.agency}</span></label>
            <p className="small muted" style={{ margin: 0 }}>{p.cap}</p>
          </fieldset>
          <label className="field"><span>{p.note}</span><textarea name="note" rows={3} maxLength={500} /></label>
          <button className="btn btn-primary" type="submit">{p.submit}</button>
        </form>
      </div>
    </div>
  );
}
