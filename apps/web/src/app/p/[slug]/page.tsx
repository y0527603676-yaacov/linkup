import type { Metadata } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";
import { PublicPage } from "@/components/Site";
import { CopyButton } from "@/components/CopyButton";
import { getT } from "@/i18n";
import { getOrigin, getSupabase } from "@/lib/supabase/server";

type Offer = { kind: "standing" | "campaign"; title: string; description: string | null; commission_bps: number; discount_pct: number | null; attribution_days: number; auto_approve: boolean; ends_at: string | null };
type Program = { name: string; slug: string; logo_url: string | null; description: string | null; website_url: string | null; offers: Offer[]; partners: number };

async function load(slug: string): Promise<Program | null> {
  const { data } = await (await getSupabase()).rpc("public_store_program", { p_slug: slug });
  return (data as Program | null) ?? null;
}
const pct = (bps: number) => `${(bps / 100).toLocaleString("he-IL", { maximumFractionDigits: 1 })}%`;

export async function generateMetadata({ params }: { params: Promise<{ slug: string }> }): Promise<Metadata> {
  const { slug } = await params;
  const p = await load(slug);
  if (!p) return { title: "Duosell", robots: { index: false } };
  const { locale } = await getT();
  const top = Math.max(...p.offers.map((o) => o.commission_bps));
  const title = locale === "he" ? `תוכנית השותפים של ${p.name}` : `${p.name} partner program`;
  const description = locale === "he"
    ? `מרוויחים עד ${pct(top)} מכל מכירה שאתם מביאים ל-${p.name}. הצטרפות חינם דרך Duosell.`
    : `Earn up to ${pct(top)} on every sale you bring to ${p.name}. Join free on Duosell.`;
  return { title, description, openGraph: { title, description, ...(p.logo_url ? { images: [{ url: p.logo_url }] } : {}) } };
}

/**
 * A store's public partner program: shareable by the store, readable without signing in, indexable.
 * Shows only what the catalog shows to signed-in creators; partner counts appear only once they are meaningful.
 */
export default async function Page({ params }: { params: Promise<{ slug: string }> }) {
  const { slug } = await params;
  const p = await load(slug);
  if (!p) notFound();
  const { locale } = await getT();
  const he = locale === "he";
  const origin = await getOrigin();
  const url = `${origin}/p/${p.slug}`;
  const standing = p.offers.find((o) => o.kind === "standing") ?? p.offers[0];
  if (!standing) notFound();
  const join = `/login?next=${encodeURIComponent(`/app/catalog?q=${p.name}`)}`;
  const shareText = he
    ? `${p.name} מחפשת שותפים: ${pct(standing.commission_bps)} עמלה על כל מכירה${standing.discount_pct ? `, ו-${standing.discount_pct}% הנחה לעוקבים שלכם` : ""}. הצטרפות חינם: ${url}`
    : `${p.name} is looking for partners: ${pct(standing.commission_bps)} commission on every sale${standing.discount_pct ? `, and ${standing.discount_pct}% off for your followers` : ""}. Join free: ${url}`;
  const date = (d: string) => new Date(d).toLocaleDateString(he ? "he-IL" : "en-GB", { timeZone: "Asia/Jerusalem" });
  return (
    <PublicPage path={`/p/${p.slug}`}>
      <section className="container" style={{ padding: "36px 16px 16px", maxWidth: 820 }}>
        <div className="row" style={{ gap: 14, alignItems: "center" }}>
          {p.logo_url ? <img src={p.logo_url} alt="" width={64} height={64} style={{ borderRadius: 16, objectFit: "cover" }} /> : null}
          <div>
            <p className="eyebrow" style={{ margin: 0 }}>{he ? "תוכנית שותפים" : "Partner program"}</p>
            <h1 style={{ margin: "2px 0 0" }}>{p.name}</h1>
          </div>
        </div>
        <p className="lead" style={{ marginTop: 16 }}>
          {he
            ? <>ממליצים על {p.name} ומרוויחים <b>{pct(standing.commission_bps)}</b> מכל מכירה שאתם מביאים.{standing.discount_pct ? <> העוקבים שלכם מקבלים <b>{standing.discount_pct}% הנחה</b> עם הקוד האישי שלכם.</> : null}</>
            : <>Recommend {p.name} and earn <b>{pct(standing.commission_bps)}</b> on every sale you bring.{standing.discount_pct ? <> Your followers get <b>{standing.discount_pct}% off</b> with your personal code.</> : null}</>}
        </p>
        {p.description ? <p className="muted">{p.description}</p> : null}
        <div className="actions" style={{ marginTop: 18 }}>
          <Link className="btn btn-primary btn-lg" href={join}>{he ? "הצטרפות לתוכנית" : "Join the program"}</Link>
          {p.website_url ? <a className="btn btn-ghost btn-lg" href={p.website_url} target="_blank" rel="noopener nofollow">{he ? "לאתר החנות" : "Visit the store"}</a> : null}
        </div>
      </section>

      <section className="container" style={{ padding: "8px 16px", maxWidth: 820 }}>
        <div className="grid-2">
          {p.offers.map((o, i) => (
            <div key={i} className="card stack">
              <div className="row between"><b>{o.title}</b>{o.kind === "campaign" ? <span className="badge">{he ? "קמפיין" : "Campaign"}</span> : null}</div>
              {o.description ? <p className="small muted" style={{ margin: 0 }}>{o.description}</p> : null}
              <div className="row" style={{ gap: 8, flexWrap: "wrap" }}>
                <span className="chip money">{he ? `עמלה ${pct(o.commission_bps)}` : `${pct(o.commission_bps)} commission`}</span>
                {o.discount_pct ? <span className="chip">{he ? `${o.discount_pct}% הנחה לעוקבים` : `${o.discount_pct}% off for followers`}</span> : null}
                <span className="chip">{he ? `ייחוס ${o.attribution_days} יום` : `${o.attribution_days}-day attribution`}</span>
                <span className="chip">{o.auto_approve ? (he ? "אישור מיידי" : "Instant approval") : (he ? "החנות מאשרת" : "Store approves")}</span>
              </div>
              {o.ends_at ? <p className="small muted" style={{ margin: 0 }}>{he ? `בתוקף עד ${date(o.ends_at)}` : `Until ${date(o.ends_at)}`}</p> : null}
            </div>
          ))}
        </div>
        {p.partners >= 5 ? <p className="small muted">{he ? `${p.partners} שותפים כבר עובדים עם ${p.name}.` : `${p.partners} partners already work with ${p.name}.`}</p> : null}
      </section>

      <section className="container" style={{ padding: "24px 16px", maxWidth: 820 }}>
        <h2>{he ? "איך זה עובד" : "How it works"}</h2>
        <ol className="stack">
          <li>{he ? "נרשמים בחינם ל-Duosell ומצטרפים לתוכנית." : "Sign up to Duosell for free and join the program."}</li>
          <li>{he ? "מקבלים קוד הנחה וקישור אישי, ומשתפים אותם עם העוקבים." : "Get a personal discount code and link, and share them with your followers."}</li>
          <li>{he ? "כל רכישה עם הקוד או דרך הקישור נרשמת אוטומטית, ואתם רואים את העמלה במקום אחד." : "Every purchase with your code or through your link is recorded automatically, and you see your commission in one place."}</li>
        </ol>
        <p className="small muted">{he ? "העמלה מחושבת על מכירות שעמדו בתנאים, אחרי ביטולים והחזרים, ומשולמת על ידי החנות." : "Commission is calculated on qualifying sales, after cancellations and refunds, and paid by the store."}</p>
      </section>

      <section className="container" style={{ padding: "8px 16px 64px", maxWidth: 820 }}>
        <div className="card stack">
          <b>{he ? "מכירים מישהו שזה מתאים לו?" : "Know someone this fits?"}</b>
          <div className="row">
            <a className="btn btn-wa grow" href={`https://wa.me/?text=${encodeURIComponent(shareText)}`} target="_blank" rel="noopener">{he ? "שיתוף בוואטסאפ" : "Share on WhatsApp"}</a>
            <CopyButton text={url} label={he ? "העתקת קישור" : "Copy link"} done={he ? "הועתק ✓" : "Copied ✓"} className="btn btn-ghost" />
          </div>
          <p className="small muted" style={{ margin: 0 }}>{he ? "יש לכם חנות? " : "Have a store? "}<Link href="/stores">{he ? "פותחים תוכנית שותפים משלכם ב-Duosell" : "Start your own partner program on Duosell"}</Link></p>
        </div>
      </section>
    </PublicPage>
  );
}
