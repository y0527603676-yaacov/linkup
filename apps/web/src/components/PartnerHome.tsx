import QRCode from "qrcode";
import { CopyButton } from "./CopyButton";
import { NextAction, PageHead, Stat, Alert } from "./AppShell";
import { PartnerCalculator } from "./PartnerCalculator";
import { partnerDisputeOpen } from "@/app/app/partner-actions";
import { partnerDict } from "@/i18n/partners";
import { money, pct, shortDate, waLink } from "@/lib/format";
import type { Tier } from "@/lib/partner-calc";

type Store = { name: string; joined_at: string; track: string; stage: string; connection: { status: string; last_sync_at: string | null } | null };
export type PartnerDashboard = {
  org: { id: string; name: string; code: string };
  tracks: { track: string; status: string }[];
  terms: { track: string; tiers: Tier[]; full_months: number; tail_months: number; tail_bps: number; active_days: number };
  active_stores: number; current_bps: number;
  next_tier: { missing: number; bps: number; from: number } | null;
  earned: { currency: string; total: number; this_month: number | null }[];
  balance: { currency: string; amount: number }[];
  stores: Store[];
  funnel: { signups: number; connected: number; with_sales: number; active: number };
};

const STAGE_BADGE: Record<string, string> = { active: "badge-money", at_risk: "badge-warn", connected: "badge-brand", registered: "", inactive: "" };

/** לוח הבקרה של שותף: מה הרווחתי, מה קורה עם החנויות שלי, ומה הצעד הבא — ואחריו ערכת השיווק. */
export async function PartnerHome({ d, origin, locale, ok, error }: { d: PartnerDashboard; origin: string; locale: "he" | "en"; ok?: string | null; error?: string | null }) {
  const p = partnerDict(locale);
  const link = `${origin}/join/${d.org.code}?to=store`;
  const qr = await QRCode.toString(link, { type: "svg", margin: 1, color: { dark: "#1d0f4a", light: "#ffffff" } });
  const status = d.tracks.some((t) => t.status === "active") ? "active" : d.tracks.some((t) => t.status === "frozen") ? "frozen"
    : d.tracks.some((t) => t.status === "pending") ? "pending" : "ended";
  const ils = (rows: { currency: string }[], pick: (r: any) => number | null) =>
    money(rows.find((r) => r.currency === "ILS") ? pick(rows.find((r) => r.currency === "ILS")) ?? 0 : 0, "ILS", locale);
  const count = (s: string) => d.stores.filter((x) => x.stage === s).length;
  const act = d.stores.length === 0 ? p.actions.share
    : count("registered") > 0 ? p.actions.connect(count("registered"))
    : count("connected") > 0 ? p.actions.launch(count("connected"))
    : count("at_risk") > 0 ? p.actions.risk(count("at_risk"))
    : p.actions.grow;
  const isTech = d.terms.track === "technology";

  return (
    <div className="stack">
      <PageHead title={p.title} lead={d.org.name} />
      <Alert text={error ?? null} />
      {ok === "dispute_sent" && <Alert kind="ok" text={p.dispute.sent} />}
      {status === "pending" && <Alert kind="warn" text={p.pending} />}
      {status === "frozen" && <Alert kind="warn" text={p.frozen} />}
      {status === "ended" && <Alert kind="warn" text={p.ended} />}

      <div className="stats">
        <Stat money label={p.earnedMonth} value={ils(d.earned, (r) => r.this_month)} />
        <Stat money label={p.balance} value={ils(d.balance, (r) => r.amount)} />
        <Stat label={p.activeStores} value={d.active_stores} />
      </div>

      {isTech && (
        <section className="card stack" aria-label={p.tierNow(pct(d.current_bps, locale))}>
          <p style={{ margin: 0 }}><b>{p.tierNow(pct(d.current_bps, locale))}</b></p>
          {d.active_stores === 0 ? <p style={{ margin: 0 }}>{p.firstStore(pct(d.current_bps, locale))}</p> : d.next_tier ? (
            <>
              <progress max={d.next_tier.from - 1} value={Math.min(d.active_stores, d.next_tier.from - 1)} style={{ width: "100%" }} />
              <p style={{ margin: 0 }}>{p.next(d.next_tier.missing, d.next_tier.from, pct(d.next_tier.bps, locale))}</p>
            </>
          ) : <p style={{ margin: 0 }}>{p.topTier}</p>}
          <p className="small muted" style={{ margin: 0 }}>{p.marginalNote}</p>
        </section>
      )}

      <NextAction eyebrow={p.actionEyebrow} title={act.t} text={act.d} cta={p.shareWa} href={waLink(p.wa[0]!(link))} />

      <section className="section">
        <h2>{p.stores}</h2>
        <div className="chips small muted" style={{ marginBottom: 8 }}>
          <span>{p.funnel.signups}: {d.funnel.signups}</span> · <span>{p.funnel.connected}: {d.funnel.connected}</span> ·
          <span>{p.funnel.with_sales}: {d.funnel.with_sales}</span> · <span>{p.funnel.active}: {d.funnel.active}</span>
        </div>
        {d.stores.length === 0 ? <p className="muted">{p.noStores}</p> : (
          <div className="list">
            {d.stores.map((s, i) => (
              <div className="item" key={`${s.name}-${i}`}>
                <div>
                  <div className="title">{s.name}</div>
                  <div className="meta">{shortDate(s.joined_at, locale)}{s.connection?.last_sync_at ? ` · ${p.lastSync}: ${shortDate(s.connection.last_sync_at, locale)}` : ""}</div>
                </div>
                <span className={`badge ${STAGE_BADGE[s.stage] ?? ""}`}>{p.stage[s.stage] ?? s.stage}</span>
              </div>
            ))}
          </div>
        )}
      </section>

      <section className="section stack" id="kit">
        <h2 style={{ marginBottom: 0 }}>{p.kit}</h2>
        <p className="muted" style={{ marginTop: 0 }}>{p.kitLead}</p>
        <div className="card stack">
          <span className="small muted">{p.yourLink}</span>
          <div className="keybox" dir="ltr">{link}</div>
          <div className="row" style={{ gap: 8, flexWrap: "wrap" }}>
            <CopyButton text={link} label={p.copy} done={p.copied} className="btn btn-primary btn-sm" />
            <a className="btn btn-ghost btn-sm" href={waLink(p.wa[0]!(link))} target="_blank" rel="noopener">{p.shareWa}</a>
          </div>
          <details>
            <summary className="small">{p.qr}</summary>
            <div style={{ maxWidth: 220, marginTop: 8 }} dangerouslySetInnerHTML={{ __html: qr }} />
          </details>
        </div>
        <div className="grid-2">
          <div className="card stack">
            <h3 style={{ margin: 0 }}>{p.waTitle}</h3>
            {p.wa.map((m, i) => (
              <div key={i} className="stack" style={{ gap: 6 }}>
                <p className="small" style={{ margin: 0, whiteSpace: "pre-wrap" }}>{m(link)}</p>
                <div className="row" style={{ gap: 8 }}>
                  <CopyButton text={m(link)} label={p.copy} done={p.copied} />
                  <a className="btn btn-ghost btn-sm" href={waLink(m(link))} target="_blank" rel="noopener">{p.shareWa}</a>
                </div>
              </div>
            ))}
          </div>
          <div className="card stack">
            <h3 style={{ margin: 0 }}>{p.mailTitle}</h3>
            <p className="small" style={{ margin: 0 }}><b>{p.mailSubject}</b></p>
            <p className="small" style={{ margin: 0, whiteSpace: "pre-wrap" }}>{p.mailBody(link)}</p>
            <CopyButton text={`${p.mailSubject}\n\n${p.mailBody(link)}`} label={p.copy} done={p.copied} />
          </div>
          <div className="card stack">
            <h3 style={{ margin: 0 }}>{p.explainTitle}</h3>
            <p style={{ margin: 0 }}>{p.explain}</p>
            <h3 style={{ margin: "8px 0 0" }}>{p.benefitsTitle}</h3>
            <ul className="small" style={{ margin: 0, paddingInlineStart: 18 }}>{p.benefits.map((b) => <li key={b}>{b}</li>)}</ul>
          </div>
          <PartnerCalculator tiers={d.terms.tiers} locale={locale} copy={{ calcTitle: p.calcTitle, calcStores: p.calcStores, calcSales: p.calcSales, calcFee: p.calcFee, calcResult: p.calcResult, calcNote: p.calcNote, calcFounders: p.calcFounders, calcStandard: p.calcStandard }} />
        </div>
        <details className="card" id="dispute">
          <summary><b>{p.dispute.title}</b></summary>
          <form action={partnerDisputeOpen} className="stack" style={{ marginTop: 10 }}>
            <input type="hidden" name="org" value={d.org.id} />
            <p className="small muted" style={{ margin: 0 }}>{p.dispute.lead}</p>
            <label className="field"><span>{p.dispute.site}</span><input name="site" required dir="ltr" inputMode="url" placeholder="https://" maxLength={200} /></label>
            <label className="field"><span>{p.dispute.reason}</span><textarea name="reason" required minLength={5} maxLength={2000} rows={3} /></label>
            <button className="btn btn-ghost btn-sm">{p.dispute.send}</button>
          </form>
        </details>
        <p className="small muted">{p.terms(d.terms.full_months, d.terms.tail_months, pct(d.terms.tail_bps, locale))} {isTech ? p.serviceRule : ""}</p>
      </section>
    </div>
  );
}
