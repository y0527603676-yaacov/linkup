import type { Metadata, Viewport } from "next";
import type { ReactNode } from "react";
import { getT, currentPath } from "@/i18n";
import { getOrigin } from "@/lib/supabase/server";
import "@fontsource/rubik/hebrew-400.css";
import "@fontsource/rubik/hebrew-500.css";
import "@fontsource/rubik/hebrew-600.css";
import "@fontsource/rubik/hebrew-700.css";
import "@fontsource/rubik/hebrew-800.css";
import "@fontsource/rubik/latin-400.css";
import "@fontsource/rubik/latin-500.css";
import "@fontsource/rubik/latin-600.css";
import "@fontsource/rubik/latin-700.css";
import "@fontsource/rubik/latin-800.css";
import "./globals.css";
import { Suspense } from "react";
import { NavFeedback } from "@/components/NavFeedback";

export async function generateMetadata(): Promise<Metadata> {
  const { t, locale } = await getT();
  const origin = await getOrigin();
  const path = await currentPath();
  const en = `${path}?lang=en`;
  const og = locale === "en" ? "/brand/og-image-en.jpg" : "/brand/og-image.jpg";
  return {
    title: { default: t.meta.title, template: "%s · Duosell" },
    // Hebrew at the plain address, English at ?lang=en, linked to each other for search engines.
    // The home page's tags are written in RootLayout: Next drops the query string from any root-path URL ("/?lang=en").
    alternates: path === "/" ? undefined : { canonical: locale === "en" ? en : path, languages: { he: path, en, "x-default": path } },
    description: t.meta.description,
    applicationName: "Duosell",
    appleWebApp: { capable: true, title: "Duosell", statusBarStyle: "default" },
    metadataBase: new URL(origin),
    icons: {
      icon: [{ url: "/icons/favicon-32.png?v=2", sizes: "32x32", type: "image/png" }, { url: "/icons/favicon-48.png?v=2", sizes: "48x48", type: "image/png" }, { url: "/icons/icon-192.png?v=2", sizes: "192x192", type: "image/png" }],
      apple: [{ url: "/icons/apple-touch-icon.png?v=2", sizes: "180x180" }],
    },
    openGraph: {
      title: t.meta.title, description: t.meta.description, siteName: "Duosell", locale: locale === "he" ? "he_IL" : "en_US", type: "website",
      images: [{ url: og, width: 1200, height: 630, alt: t.meta.title }],
    },
    twitter: { card: "summary_large_image", title: t.meta.title, description: t.meta.description, images: [og] },
  };
}

export const viewport: Viewport = { width: "device-width", initialScale: 1, themeColor: "#5b3df5" };

export default async function RootLayout({ children }: { children: ReactNode }) {
  const { t, locale, dir } = await getT();
  const skip = t.common.skip;
  const home = (await currentPath()) === "/" ? `${await getOrigin()}/` : null;
  return (
    <html lang={locale} dir={dir}>
      <head>
        {home && (<>
          <link rel="canonical" href={locale === "en" ? `${home}?lang=en` : home} />
          <link rel="alternate" hrefLang="he" href={home} />
          <link rel="alternate" hrefLang="en" href={`${home}?lang=en`} />
          <link rel="alternate" hrefLang="x-default" href={home} />
        </>)}
      </head>
      <body><a className="skip-link" href="#main">{skip}</a><Suspense fallback={null}><NavFeedback /></Suspense>{children}</body>
    </html>
  );
}
