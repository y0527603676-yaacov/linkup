import type { MetadataRoute } from "next";
import { getOrigin } from "@/lib/supabase/server";

/** Public marketing and program pages are open to search engines; the app, APIs, auth and private links are not. */
export default async function robots(): Promise<MetadataRoute.Robots> {
  const origin = await getOrigin();
  return {
    rules: [{ userAgent: "*", allow: "/", disallow: ["/app", "/api/", "/auth/", "/login", "/o/", "/join/", "/team/", "/r/", "/legal/accept", "/email/"] }],
    sitemap: `${origin}/sitemap.xml`,
    host: origin,
  };
}
