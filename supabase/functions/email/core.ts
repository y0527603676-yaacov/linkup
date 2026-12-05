// Builds the notification email (subject, text and HTML). Pure (no I/O) so it can be tested.
export type Pending = {
  id: string; kind: string; org_id: string; org_type: "store" | "creator"; org_name: string; locale: string;
  payload: Record<string, string | number | null | undefined>;
  currency: string | null; order_minor: number | null; commission_minor: number | null;
  recipients: { email: string; token: string }[];
};
export type Email = { subject: string; heading: string; body: string; cta: string; url: string };

const esc = (s: string) => s.replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]!));

const money = (minor: number | null | undefined, currency: string | null, en: boolean) => {
  if (minor == null || !currency) return "";
  try { return new Intl.NumberFormat(en ? "en-US" : "he-IL", { style: "currency", currency }).format(Number(minor) / 100); }
  catch { return `${(Number(minor) / 100).toFixed(2)} ${currency}`; }
};
const date = (iso: unknown, en: boolean) => {
  if (typeof iso !== "string" || !iso) return "";
  const d = new Date(iso);
  return isNaN(d.getTime()) ? "" : new Intl.DateTimeFormat(en ? "en-GB" : "he-IL", { day: "numeric", month: "long", year: "numeric", timeZone: "Asia/Jerusalem" }).format(d);
};

const ALERTS: Record<string, [string, string]> = {
  store_disconnected: ["חנות התנתקה ויש לה שיתופי פעולה פעילים", "A store disconnected while it has active partnerships"],
  token_refresh_failed: ["חידוש ההרשאה לחנות נכשל, נדרש חיבור מחדש", "Store authorization refresh failed; reconnection needed"],
  coupon_sync_failed: ["קופונים לא נוצרו או לא הושבתו בחנות", "Coupons were not created or disabled in the store"],
  sync_failed: ["סנכרון החנות נכשל", "Store sync failed"],
  order_backlog: ["אירועי הזמנות לא עובדו", "Order events were not processed"],
  store_silent: ["החנות לא סונכרנה יותר מיממה", "The store has not synced for over a day"],
};

/** Returns null for a kind that is not emailed. */
export function buildEmail(n: Pending, site: string): Email | null {
  const en = n.locale === "en";
  const p = n.payload ?? {};
  const s = (k: string, he: string, enFb: string) => String(p[k] ?? (en ? enFb : he));
  const url = `${site}/app/notifications?org=${n.org_id}`;
  const store = s("store", "החנות", "the store"), creator = s("creator", "שותף", "a partner"), partner = s("partner", "שותף", "a partner");
  const opp = p.opportunity ? String(p.opportunity) : "";
  const view = en ? "Open Duosell" : "לצפייה ב-Duosell";
  const due = date(p.due_at, en);
  const mk = (subject: string, body: string, cta = view): Email => ({ subject, heading: subject, body, cta, url });

  switch (n.kind) {
    case "sale":
    case "first_sale": {
      const first = n.kind === "first_sale";
      if (n.org_type === "store") {
        const amount = money(n.order_minor, n.currency, en);
        return en
          ? mk(first ? "🎉 Your first sale through Duosell!" : `New sale through ${partner}`,
              `${partner} brought an order${amount ? ` of ${amount}` : ""}. The partner's commission is recorded and is approved after the return window.`)
          : mk(first ? "🎉 המכירה הראשונה שלכם דרך Duosell!" : `מכירה חדשה דרך ${partner}`,
              `${partner} הביא/ה הזמנה${amount ? ` בסך ${amount}` : ""}. העמלה לשותף נרשמה ותאושר אחרי חלון ההחזרות.`);
      }
      const c = money(n.commission_minor, n.currency, en);
      return en
        ? mk(first ? "🎉 Your first sale!" : `New sale at ${store}`, `${c ? `You earned ${c} in commission at ${store}` : `A commission was recorded at ${store}`}. It is approved after the return window.`)
        : mk(first ? "🎉 המכירה הראשונה שלכם!" : `מכירה חדשה ב-${store}`, `${c ? `הרווחתם עמלה של ${c} ב-${store}` : `נרשמה לכם עמלה ב-${store}`}. היא תאושר אחרי חלון ההחזרות.`);
    }
    case "partner_joined":
      return en ? mk(`${creator} joined as your partner`, `${creator} joined${opp ? ` "${opp}"` : ""} and received a personal coupon and link. Sales through them will appear in Duosell.`)
                : mk(`${creator} הצטרף/ה כשותף/ה שלכם`, `${creator} הצטרף/ה${opp ? ` להצעה "${opp}"` : ""} וקיבל/ה קופון וקישור אישיים. מכירות דרכו/ה יופיעו ב-Duosell.`);
    case "application_received":
      return en ? mk(`${creator} asked to join your program`, `${creator} applied${opp ? ` to "${opp}"` : ""}. Approve or decline in Duosell.`, "Review the request")
                : mk(`${creator} ביקש/ה להצטרף לתוכנית שלכם`, `${creator} שלח/ה בקשה${opp ? ` להצעה "${opp}"` : ""}. אפשר לאשר או לדחות ב-Duosell.`, "לבדיקת הבקשה");
    case "application_approved":
      return en ? mk(`${store} approved you 🎉`, `You're now a partner of ${store}. Your personal coupon and link are ready to share.`, "Get my coupon and link")
                : mk(`${store} אישרה אתכם 🎉`, `אתם שותפים של ${store}. הקופון והקישור האישיים שלכם מוכנים לשיתוף.`, "לקופון ולקישור שלי");
    case "application_rejected":
      return en ? mk(`Update from ${store}`, `${store} did not approve the request this time. There are more stores looking for partners in the catalog.`, "Browse the catalog")
                : mk(`עדכון מ-${store}`, `${store} לא אישרה את הבקשה הפעם. בקטלוג יש עוד חנויות שמחפשות שותפים.`, "לקטלוג החנויות");
    case "payout_due_soon":
    case "payout_overdue": {
      const late = n.kind === "payout_overdue";
      if (n.org_type === "store")
        return en ? mk(late ? `Commission payment to ${creator} is overdue` : `Commission payment to ${creator} is due soon`,
                      `Approved commissions to ${creator} are ${late ? "past due" : "due"}${due ? ` (${due})` : ""}. After paying, mark the payment in Duosell.`, "Mark a payment")
                  : mk(late ? `תשלום העמלה ל-${creator} באיחור` : `מועד תשלום העמלה ל-${creator} מתקרב`,
                      `העמלות המאושרות ל-${creator} ${late ? "עברו את מועד התשלום" : "לתשלום"}${due ? ` (${due})` : ""}. אחרי ההעברה מסמנים את התשלום ב-Duosell.`, "לסימון תשלום");
      return en ? mk(late ? `Your commission from ${store} is overdue` : `Your commission from ${store} is due soon`,
                    `Approved commissions from ${store} are ${late ? "past due" : "due"}${due ? ` (${due})` : ""}. We have reminded the store.`)
                : mk(late ? `העמלה שלכם מ-${store} באיחור` : `מועד העמלה שלכם מ-${store} מתקרב`,
                    `העמלות המאושרות מ-${store} ${late ? "עברו את מועד התשלום" : "לתשלום"}${due ? ` (${due})` : ""}. שלחנו תזכורת גם לחנות.`);
    }
    case "payout_marked":
      return en ? mk(`${store} reported a payment to you`, `${store} marked a commission payment to you. Please confirm when it arrives, or report a mismatch.`, "Confirm the payment")
                : mk(`${store} דיווחה על תשלום אליכם`, `${store} סימנה תשלום עמלה אליכם. אשרו כשהכסף מגיע, או דווחו אם יש אי-התאמה.`, "לאישור התשלום");
    case "payout_confirmed":
      return en ? mk(`${creator} confirmed receiving the payment`, `${creator} confirmed the commission payment. The balance is updated.`)
                : mk(`${creator} אישר/ה קבלת תשלום`, `${creator} אישר/ה את תשלום העמלה. היתרה עודכנה.`);
    case "payout_disputed":
      return en ? mk(`${creator} reported a payment mismatch`, `${creator} reported that the payment does not match. See the details and reply in Duosell.`, "See the details")
                : mk(`${creator} דיווח/ה שהתשלום לא תואם`, `${creator} דיווח/ה שהתשלום לא תואם. הפרטים והמענה ב-Duosell.`, "לפרטים");
    case "ops_alert": {
      const a = ALERTS[String(p.alert ?? "")];
      const what = a ? a[en ? 1 : 0] : (en ? "An issue needs attention" : "תקלה שדורשת טיפול");
      const org = p.org ? String(p.org) : "";
      return mk(`⚠️ ${org ? `${org}: ` : ""}${what}`, en ? "Details and status are in the Duosell admin." : "הפרטים והסטטוס בניהול Duosell.",
                en ? "Open admin" : "לניהול");
    }
    default:
      return null;
  }
}

export function renderHtml(e: Email, opts: { locale: string; orgName: string; unsubscribeUrl: string; site: string }): string {
  const en = opts.locale === "en";
  const dir = en ? "ltr" : "rtl";
  const why = en ? `You received this because you are a member of "${esc(opts.orgName)}" on Duosell.`
                 : `קיבלתם את המייל כי אתם חברים בפעילות "${esc(opts.orgName)}" ב-Duosell.`;
  const off = en ? "Turn off email updates" : "הפסקת עדכונים במייל";
  return `<!DOCTYPE html><html lang="${en ? "en" : "he"}" dir="${dir}"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>${esc(e.subject)}</title></head>
<body style="margin:0;padding:0;background:#f4f2fb;font-family:Arial,Helvetica,sans-serif;color:#14121f">
<table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="background:#f4f2fb;padding:24px 12px"><tr><td align="center">
<table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="max-width:520px;background:#ffffff;border-radius:16px;overflow:hidden" dir="${dir}">
<tr><td style="padding:22px 28px 0;font-size:18px;font-weight:700;letter-spacing:.5px;color:#5b3df5">Duosell</td></tr>
<tr><td style="padding:14px 28px 4px;font-size:22px;line-height:1.35;font-weight:700;text-align:${en ? "left" : "right"}">${esc(e.heading)}</td></tr>
<tr><td style="padding:6px 28px 20px;font-size:16px;line-height:1.6;color:#3b3850;text-align:${en ? "left" : "right"}">${esc(e.body)}</td></tr>
<tr><td style="padding:0 28px 28px;text-align:${en ? "left" : "right"}"><a href="${esc(e.url)}" style="display:inline-block;background:#5b3df5;color:#ffffff;text-decoration:none;font-weight:700;font-size:16px;padding:13px 22px;border-radius:12px">${esc(e.cta)}</a></td></tr>
</table>
<table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="max-width:520px" dir="${dir}">
<tr><td style="padding:14px 12px;font-size:12px;line-height:1.6;color:#6d6a80;text-align:center">${why}<br><a href="${esc(opts.unsubscribeUrl)}" style="color:#6d6a80">${off}</a> · <a href="${esc(opts.site)}/legal/privacy" style="color:#6d6a80">${en ? "Privacy" : "פרטיות"}</a></td></tr>
</table></td></tr></table></body></html>`;
}

export function renderText(e: Email, opts: { locale: string; orgName: string; unsubscribeUrl: string }): string {
  const en = opts.locale === "en";
  return `${e.heading}\n\n${e.body}\n\n${e.cta}: ${e.url}\n\n—\n${en ? `You received this as a member of "${opts.orgName}" on Duosell.` : `קיבלתם את המייל כחברים בפעילות "${opts.orgName}" ב-Duosell.`}\n${en ? "Turn off email updates" : "הפסקת עדכונים במייל"}: ${opts.unsubscribeUrl}\n`;
}
