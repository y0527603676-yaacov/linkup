import Link from "next/link";
import { PageHead, Alert, Stat } from "./AppShell";
import { agencyDict } from "@/i18n/agencies";
import { money, pct, shortDate } from "@/lib/format";
import { agencyInvite, agencyEnd } from "@/app/app/partner-actions";

type Stmt = { currency: string; commission: number; agency_share: number }[];
export type AgencyDashboard = {
  org: { id: string; name: string };
  track: { status: string } | null;
  high_split_bps: number; wind_down_days: number;
  creators: { id: string; name: string; status: string; split_bps: number; invited_at: string; accepted_at: string | null;
    ended_at: string | null; wind_down_until: string | null; statement: Stmt }[];
};

const ils = (s: Stmt, k: "commission" | "agency_share") => s.find((x) => x.currency === "ILS")?.[k] ?? 0;

/** לוח הסוכנות: הזמנת משפיענים, מצב כל ייצוג, ודוח שקוף של חלק הסוכנות. */
export function AgencyHome({ d, locale, error }: { d: AgencyDashboard; locale: "he" | "en"; error: string | null }) {
  const a = agencyDict(locale);
  const status = d.track?.status ?? "pending";
  const active = d.creators.filter((c) => c.status === "active");
  const share = d.creators.reduce((n, c) => n + ils(c.statement, "agency_share"), 0);
  const hidden = <input type="hidden" name="org" value={d.org.id} />;
  return (
    <div className="stack">
      <PageHead title={a.title} lead={d.org.name} />
      <Alert text={error} />
      {status === "pending" && <Alert kind="warn" text={a.pending} />}
      {status === "frozen" && <Alert kind="warn" text={a.frozen} />}
      {(status === "ended" || status === "rejected") && <Alert kind="warn" text={a.ended} />}
      <p className="muted" style={{ margin: 0 }}>{a.lead}</p>
      <div className="stats">
        <Stat label={a.creators} value={active.length} />
        <Stat money label={a.share} value={money(share, "ILS", locale)} />
      </div>

      {status === "active" && (
        <form action={agencyInvite} className="card stack">{hidden}
          <h2 style={{ margin: 0 }}>{a.invite}</h2>
          <p className="small muted" style={{ margin: 0 }}>{a.inviteLead}</p>
          <label className="field"><span>{a.code}</span><input name="code" required dir="ltr" maxLength={12} pattern="[A-Za-z0-9]{6,12}" autoCapitalize="characters" /></label>
          <label className="field"><span>{a.split}</span><input name="split" type="number" inputMode="decimal" min={0} max={50} step="0.5" defaultValue={20} required /></label>
          <p className="small muted" style={{ margin: 0 }}>{a.highWarn(pct(d.high_split_bps, locale))}</p>
          <button className="btn btn-primary">{a.send}</button>
        </form>
      )}

      <section className="section">
        <h2>{a.creators}</h2>
        {d.creators.length === 0 ? <p className="muted">{a.none}</p> : (
          <div className="list">{d.creators.map((c) => (
            <div className="item" key={c.id}>
              <div className="grow">
                <div className="title">{c.name} <span className={`badge ${c.status === "active" ? "badge-money" : c.status === "invited" ? "badge-warn" : ""}`}>{a.status[c.status] ?? c.status}</span></div>
                <div className="meta">{pct(c.split_bps, locale)} · {a.commission}: {money(ils(c.statement, "commission"), "ILS", locale)} · {a.share}: {money(ils(c.statement, "agency_share"), "ILS", locale)}
                  {c.accepted_at ? ` · ${a.since} ${shortDate(c.accepted_at, locale)}` : ""}</div>
                {c.status === "ended" && c.wind_down_until && <div className="meta">{a.until(shortDate(c.wind_down_until, locale))}</div>}
              </div>
              {c.status === "active" && status === "active" && (
                <Link className="btn btn-sm" href={`/app/agency/${c.id}?org=${d.org.id}`}>{a.manage}</Link>
              )}
              {(c.status === "active" || c.status === "invited") && (
                <form action={agencyEnd}>{hidden}<input type="hidden" name="link" value={c.id} /><input type="hidden" name="back" value="/app" />
                  <button className="btn btn-ghost btn-sm">{c.status === "invited" ? a.cancel : a.end}</button></form>
              )}
            </div>))}</div>
        )}
        <p className="small muted">{a.money}</p>
      </section>
    </div>
  );
}
