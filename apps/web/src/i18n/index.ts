import "server-only";
import { cookies, headers } from "next/headers";
import { he, type Dict } from "./he";
import { en } from "./en";

export type Locale = "he" | "en";
export const LOCALE_COOKIE = "lk_lang";

/**
 * Language: the URL first (?lang=en is its own indexable address), then the visitor's explicit choice (cookie), then the
 * browser's language. No language header at all (search engines, previews) → Hebrew, the primary market.
 */
export async function getLocale(): Promise<Locale> {
  const h = await headers();
  const q = h.get("x-lk-lang");
  if (q === "he" || q === "en") return q;
  const c = (await cookies()).get(LOCALE_COOKIE)?.value;
  if (c === "he" || c === "en") return c;
  const al = (h.get("accept-language") ?? "").toLowerCase().trim();
  if (!al) return "he";
  return /(^|,)\s*(he|iw)\b/.test(al) ? "he" : "en";
}

/** The current public path (set by the middleware), for canonical and hreflang links. */
export async function currentPath(): Promise<string> {
  return (await headers()).get("x-lk-path") || "/";
}

export async function getT(): Promise<{ t: Dict; locale: Locale; dir: "rtl" | "ltr" }> {
  const locale = await getLocale();
  return { t: locale === "en" ? en : he, locale, dir: locale === "he" ? "rtl" : "ltr" };
}
