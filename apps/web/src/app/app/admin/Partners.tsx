import type { SupabaseClient } from "@supabase/supabase-js";
import { money, pct, shortDate } from "@/lib/format";
import { adminPartnerAction } from "../partner-actions";

type Dict = { [k: string]: any; status: Record<string, string>; act: Record<string, string>; trackName: Record<string, string> };
const L: Record<"he" | "en", Dict> = {
  he: {
    open: "הצטרפות שותפים פתוחה לציבור", openOn: "פתוחה", openOff: "סגורה (רק מוזמנים ומנהלים)", openBtn: "פתיחה לציבור", closeBtn: "סגירה",
    openWarn: "לפתוח רק אחרי בדיקות, אישור משפטי של תנאי התוכנית ופיילוט.",
    partners: "שותפים", none: "אין עדיין שותפים.", stores: "חנויות", revenue: "הכנסות Duosell שנגבו", rewards: "תגמולים", net: "אחרי תגמולים",
    disputes: "מחלוקות שיוך פתוחות", due: "להכריע עד", claimant: "תובע", current: "מפנה נוכחי", accept: "קבלה (שיוך מעכשיו)", reject: "דחייה", resolution: "נימוק ההכרעה",
    terms: "תנאים בתוקף (כל שינוי יוצר גרסה חדשה וחל רק על חנויות שישויכו מעכשיו)", newTerms: "גרסת תנאים חדשה",
    track: "מסלול", partnerId: "מזהה שותף (ריק = ברירת מחדל לכולם)", tiers: "מדרגות (JSON)", full: "חודשי תגמול מלא", tail: "חודשי זנב", tailPct: "אחוז בזנב",
    activeDays: "ימי פעילות לחנות פעילה", linkDays: "תוקף קישור (ימים)", connectDays: "ימים לחיבור טכני", save: "שמירת גרסה",
    status: { pending: "ממתין", active: "פעיל", frozen: "מוקפא", ended: "הסתיים", rejected: "נדחה" } as Record<string, string>,
    act: { active: "אישור", frozen: "הקפאה", ended: "סיום", rejected: "דחייה" } as Record<string, string>, breach: "סיום בשל הפרה",
    trackName: { referral: "הפניות", technology: "טכנולוגי", agency: "סוכנות" } as Record<string, string>, default: "ברירת מחדל",
  },
  en: {
    open: "Partner sign-up open to the public", openOn: "Open", openOff: "Closed (invited and admins only)", openBtn: "Open to the public", closeBtn: "Close",
    openWarn: "Open only after testing, legal approval of the program terms and the pilot.",
    partners: "Partners", none: "No partners yet.", stores: "Stores", revenue: "Duosell revenue collected", rewards: "Rewards", net: "After rewards",
    disputes: "Open attribution disputes", due: "Decide by", claimant: "Claimant", current: "Current referrer", accept: "Accept (attribute from now)", reject: "Reject", resolution: "Reason for the decision",
    terms: "Terms in force (each change creates a new version that applies only to stores attributed from now on)", newTerms: "New terms version",
    track: "Track", partnerId: "Partner id (empty = default for everyone)", tiers: "Tiers (JSON)", full: "Full-reward months", tail: "Tail months", tailPct: "Tail rate",
    activeDays: "Activity window (days)", linkDays: "Link validity (days)", connectDays: "Days to connect", save: "Save version",
    status: { pending: "Pending", active: "Active", frozen: "Frozen", ended: "Ended", rejected: "Rejected" },
    act: { active: "Approve", frozen: "Freeze", ended: "End", rejected: "Reject" }, breach: "End for breach",
    trackName: { referral: "Referral", technology: "Technology", agency: "Agency" }, default: "Default",
  },
};

/** לשונית שותפים במסך הניהול: אישור מסלולים, רווחיות לכל שותף, מחלוקות שיוך, וגרסאות תנאים. */
export async function AdminPartners({ sb, orgId, locale, settings }: { sb: SupabaseClient; orgId: string; locale: "he" | "en"; settings: Record<string, any> }) {
  const l = L[locale];
  const [{ data: ov }, { data: dq }, { data: tq }] = await Promise.all([sb.rpc("admin_partners_overview"), sb.rpc("admin_partner_disputes"), sb.rpc("admin_partner_terms")]);
  const partners = (ov ?? []) as { id: string; name: string; tracks: { track: string; status: string }[] | null; stores: number; revenue: number; rewards: number; open_disputes: number }[];
  const disputes = (dq ?? []) as any[];
  const terms = (tq ?? []) as any[];
  const isOpen = String(settings.partners_open) === "true";
  const hidden = <input type="hidden" name="org" value={orgId} />;
  const H = ({ children }: { children: string }) => <div className="section-head"><h2>{children}</h2></div>;
  return (
    <>
      <section className="section"><H>{l.open}</H>
        <form action={adminPartnerAction} className="row" style={{ gap: 8, flexWrap: "wrap" }}>{hidden}
          <input type="hidden" name="op" value="open" /><input type="hidden" name="value" value={isOpen ? "false" : "true"} />
          <span className={`badge ${isOpen ? "badge-money" : "badge-warn"}`}>{isOpen ? l.openOn : l.openOff}</span>
          <button className="btn btn-ghost btn-sm">{isOpen ? l.closeBtn : l.openBtn}</button>
        </form>
        <p className="small muted">{l.openWarn}</p>
      </section>

      <section className="section"><H>{l.partners}</H>
        {partners.length === 0 ? <p className="muted">{l.none}</p> : <div className="list">{partners.map((p) => (
          <div className="item" key={p.id}>
            <div className="grow">
              <div className="title">{p.name}</div>
              <div className="meta">{l.stores}: {p.stores} · {l.revenue}: {money(p.revenue, "ILS", locale)} · {l.rewards}: {money(p.rewards, "ILS", locale)} · {l.net}: {money(p.revenue - p.rewards, "ILS", locale)}</div>
              {(p.tracks ?? []).map((tr) => (
                <form action={adminPartnerAction} key={tr.track} className="row" style={{ gap: 6, flexWrap: "wrap", marginTop: 6 }}>{hidden}
                  <input type="hidden" name="op" value="status" /><input type="hidden" name="target" value={p.id} /><input type="hidden" name="track" value={tr.track} />
                  <span className="badge">{l.trackName[tr.track]}: {l.status[tr.status] ?? tr.status}</span>
                  {(["active", "frozen", "ended", "rejected"] as const).filter((s) => s !== tr.status && !(tr.status === "ended") && !(s === "rejected" && tr.status !== "pending")).map((s) => (
                    <button key={s} className="btn btn-ghost btn-sm" name="status" value={s}>{l.act[s]}</button>))}
                  {tr.status !== "ended" && tr.status !== "pending" && (
                    <label className="row small" style={{ gap: 4 }}><input type="checkbox" name="breach" value="1" style={{ width: "auto" }} />{l.breach}</label>)}
                </form>))}
            </div>
          </div>))}</div>}
      </section>

      {disputes.length > 0 && <section className="section"><H>{l.disputes}</H>
        <div className="list">{disputes.map((d) => (
          <form action={adminPartnerAction} key={d.id} className="item stack" style={{ alignItems: "stretch" }}>{hidden}
            <input type="hidden" name="op" value="dispute" /><input type="hidden" name="id" value={d.id} />
            <div className="title">{d.store} · {l.claimant}: {d.claimant ?? d.opened_by} · {l.current}: {d.current_referrer ?? "—"}</div>
            <div className="meta" style={{ whiteSpace: "pre-wrap" }}>{d.reason}</div>
            <div className="meta">{l.due}: {shortDate(d.due_at, locale)}</div>
            <input name="resolution" required minLength={5} maxLength={2000} placeholder={l.resolution} />
            <div className="row" style={{ gap: 8 }}>
              <button className="btn btn-primary btn-sm" name="accept" value="1">{l.accept}</button>
              <button className="btn btn-ghost btn-sm" name="accept" value="0">{l.reject}</button>
            </div>
          </form>))}</div>
      </section>}

      <section className="section"><H>{l.terms}</H>
        <div className="list">{terms.map((x) => (
          <div className="item" key={x.id}><div className="grow">
            <div className="title">{l.trackName[x.track]} · {x.partner ?? l.default} · {shortDate(x.effective_from, locale)}</div>
            <div className="meta">{(x.tiers as { from: number; bps: number }[]).map((t) => `${t.from}+: ${pct(t.bps, locale)}`).join(" · ")} · {l.full}: {x.full_months} · {l.tail}: {x.tail_months} ({pct(x.tail_bps, locale)}) · {l.activeDays}: {x.active_days} · {l.linkDays}: {x.link_days} · {l.connectDays}: {x.connect_days}</div>
          </div></div>))}</div>
        <details style={{ marginTop: 12 }}><summary>{l.newTerms}</summary>
          <form action={adminPartnerAction} className="card stack" style={{ marginTop: 8 }}>{hidden}<input type="hidden" name="op" value="terms" />
            <label className="field"><span>{l.track}</span><select name="track" defaultValue="technology"><option value="technology">{l.trackName.technology}</option><option value="referral">{l.trackName.referral}</option></select></label>
            <label className="field"><span>{l.partnerId}</span><input name="target" dir="ltr" /></label>
            <label className="field"><span>{l.tiers}</span><input name="tiers" dir="ltr" required defaultValue='[{"from":1,"bps":2000},{"from":10,"bps":2500},{"from":25,"bps":3000},{"from":50,"bps":3500},{"from":100,"bps":4000}]' /></label>
            <div className="grid-2">
              <label className="field"><span>{l.full}</span><input name="full" type="number" min={1} max={60} defaultValue={24} required /></label>
              <label className="field"><span>{l.tail}</span><input name="tail" type="number" min={0} max={36} defaultValue={12} required /></label>
              <label className="field"><span>{l.tailPct}</span><input name="tail_pct" type="number" min={0} max={50} step="0.5" defaultValue={10} required /></label>
              <label className="field"><span>{l.activeDays}</span><input name="active_days" type="number" min={30} max={365} defaultValue={90} required /></label>
              <label className="field"><span>{l.linkDays}</span><input name="link_days" type="number" min={1} max={365} defaultValue={30} required /></label>
              <label className="field"><span>{l.connectDays}</span><input name="connect_days" type="number" min={1} max={365} defaultValue={90} required /></label>
            </div>
            <button className="btn btn-primary btn-sm">{l.save}</button>
          </form>
        </details>
      </section>
    </>
  );
}
