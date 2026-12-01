import type { MetadataRoute } from "next";
import { getOrigin, getSupabase } from "@/lib/supabase/server";

export const revalidate = 3600;

/** Every public page, in Hebrew (plain URL) and English (?lang=en), plus published legal documents and public store programs. */
export default async function sitemap(): Promise<MetadataRoute.Sitemap> {
  const origin = await getOrigin();
  const sb = await getSupabase();
  const paths = ["/", "/stores", "/creators", "/founding-partners", "/legal", "/contact", "/accessibility", "/developers"];
  const { data: docs } = await sb.from("legal_documents").select("doc_key").eq("status", "published");
  for (const k of new Set((docs ?? []).map((d: { doc_key: string }) => d.doc_key))) paths.push(`/legal/${k}`);
  const { data: progs } = await sb.rpc("public_store_programs");
  for (const p of (progs ?? []) as { slug: string }[]) paths.push(`/p/${p.slug}`);
  return paths.map((p) => ({
    url: `${origin}${p}`,
    changeFrequency: p.startsWith("/legal") ? "monthly" : "weekly",
    priority: p === "/" ? 1 : p.startsWith("/p/") ? 0.8 : 0.6,
    alternates: { languages: { he: `${origin}${p}`, en: `${origin}${p}?lang=en` } },
  }));
}
