import type { Metadata } from "next";
import Link from "next/link";
import { PublicPage } from "@/components/Site";
import { getT } from "@/i18n";

export const metadata: Metadata = { title: "הצהרת נגישות" };

const UPDATED = "2026-12-01";

/** Accessibility statement (Israeli Equal Rights regulations, internet services). Kept truthful: what was done, what is known to be missing. */
export default async function Page() {
  const { locale } = await getT();
  const he = locale === "he";
  return (
    <PublicPage path="/accessibility">
      <section className="container prose" style={{ padding: "40px 16px 80px", maxWidth: 760 }}>
        {he ? (
          <>
            <h1>הצהרת נגישות</h1>
            <p>Duosell רואה חשיבות בכך שהשירות יהיה נגיש לכל אחד, כולל אנשים עם מוגבלות. האתר נבנה במטרה לעמוד בתקן הישראלי ת"י 5568, המבוסס על הנחיות WCAG 2.1 ברמה AA.</p>
            <h2>מה נעשה באתר</h2>
            <ul>
              <li>ניווט מלא במקלדת, עם סימון מיקוד גלוי וקישור "דילוג לתוכן" בראש כל עמוד.</li>
              <li>מבנה כותרות תקין, שפה וכיוון כתיבה מוגדרים לכל עמוד (עברית מימין לשמאל, אנגלית משמאל לימין).</li>
              <li>טקסט חלופי לתמונות ולסמלים שיש להם משמעות.</li>
              <li>טפסים עם תוויות, והודעות שגיאה שמופיעות ליד השדה.</li>
              <li>התאמה לטלפון, לטאבלט ולמחשב, ולהגדלת טקסט עד 200%.</li>
              <li>כיבוד הגדרת "הפחתת תנועה" במכשיר: האנימציות כבויות למי שבחר בה.</li>
              <li>תמיכה במצב כהה של המכשיר.</li>
            </ul>
            <h2>מגבלות ידועות</h2>
            <ul>
              <li>תמונות לסטורי שהמערכת מפיקה לשיתוף הן תמונות, ולכן הטקסט שבהן מופיע גם כטקסט רגיל בעמוד.</li>
              <li>בדיקה מלאה עם קוראי מסך עדיין לא הושלמה. אם נתקלתם בקושי, נשמח לדעת ולתקן.</li>
            </ul>
            <h2>נתקלתם בבעיה?</h2>
            <p>אפשר לפנות אלינו דרך <Link href="/contact">טופס יצירת הקשר</Link> ולציין "נגישות" בנושא. ננסה לחזור תוך 5 ימי עסקים, ולתת מענה חלופי עד לתיקון.</p>
            <p className="small muted">עודכן לאחרונה: {UPDATED.split("-").reverse().join(".")}</p>
          </>
        ) : (
          <>
            <h1>Accessibility statement</h1>
            <p>Duosell aims to be usable by everyone, including people with disabilities. The site is built to meet Israeli Standard 5568, based on WCAG 2.1 level AA.</p>
            <h2>What we did</h2>
            <ul>
              <li>Full keyboard navigation with a visible focus ring and a "Skip to content" link on every page.</li>
              <li>Proper heading structure, with language and text direction set on every page.</li>
              <li>Text alternatives for meaningful images and icons.</li>
              <li>Labelled form fields, with errors shown next to the field.</li>
              <li>Works on phone, tablet and desktop, and with text enlarged up to 200%.</li>
              <li>Respects the device's "reduce motion" setting.</li>
              <li>Supports the device's dark mode.</li>
            </ul>
            <h2>Known limitations</h2>
            <ul>
              <li>Story images generated for sharing are images; their text is also shown as regular text on the page.</li>
              <li>A full screen-reader audit is not finished yet. If something is hard to use, tell us and we will fix it.</li>
            </ul>
            <h2>Found a problem?</h2>
            <p>Reach us through the <Link href="/contact">contact form</Link> with "Accessibility" in the subject. We aim to reply within 5 business days and offer an alternative until it is fixed.</p>
            <p className="small muted">Last updated: {UPDATED}</p>
          </>
        )}
      </section>
    </PublicPage>
  );
}
