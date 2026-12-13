import { createServerClient } from "@supabase/ssr";
import { NextResponse, type NextRequest } from "next/server";
import { SUPABASE_PUBLISHABLE_KEY, SUPABASE_URL, AUTH_COOKIE } from "@/lib/supabase/env";

// הכתובת הראשית של האתר. הכתובת הישנה ב-Vercel מפנה אליה (רק דפים, לא קריאות API ו-webhooks).
const PRIMARY_HOST = "duosell.app";
const LEGACY_HOSTS = new Set(["linkup-tawny.vercel.app"]);

export async function middleware(request: NextRequest) {
  const host = (request.headers.get("x-forwarded-host") ?? request.headers.get("host") ?? "").toLowerCase();
  if (LEGACY_HOSTS.has(host) && (request.method === "GET" || request.method === "HEAD") && !request.nextUrl.pathname.startsWith("/api")) {
    const to = new URL(request.nextUrl.pathname + request.nextUrl.search, `https://${PRIMARY_HOST}`);
    return NextResponse.redirect(to, 308);
  }
  // Pass the path and an explicit ?lang= to server components (canonical/hreflang URLs, language per URL).
  const reqHeaders = new Headers(request.headers);
  reqHeaders.set("x-lk-path", request.nextUrl.pathname);
  const qLang = request.nextUrl.searchParams.get("lang");
  if (qLang === "he" || qLang === "en") reqHeaders.set("x-lk-lang", qLang); else reqHeaders.delete("x-lk-lang");
  let response = NextResponse.next({ request: { headers: reqHeaders } });
  const url = SUPABASE_URL;
  const key = SUPABASE_PUBLISHABLE_KEY;

  const supabase = createServerClient(url, key, {
    cookieOptions: AUTH_COOKIE,
    cookies: {
      getAll: () => request.cookies.getAll(),
      setAll: (list) => {
        for (const { name, value } of list) request.cookies.set(name, value);
        response = NextResponse.next({ request: { headers: reqHeaders } });
        for (const { name, value, options } of list) response.cookies.set(name, value, options);
      },
    },
  });
  const { data } = await supabase.auth.getUser();

  // Campaign labels from an ad (utm_*), kept first-party for 30 days and stored once against a new account at sign-in.
  const sp = request.nextUrl.searchParams;
  if (!data.user && sp.get("utm_source") && !request.nextUrl.pathname.startsWith("/api")) {
    const clip = (v: string | null, n: number) => (v ?? "").replace(/[^\p{L}\p{N} _.\-]/gu, "").slice(0, n);
    const src = { s: clip(sp.get("utm_source"), 80), m: clip(sp.get("utm_medium"), 80), c: clip(sp.get("utm_campaign"), 120),
                  n: clip(sp.get("utm_content"), 120), l: request.nextUrl.pathname.slice(0, 200) };
    response.cookies.set("lk_src", encodeURIComponent(JSON.stringify(src)), { path: "/", maxAge: 60 * 60 * 24 * 30, sameSite: "lax", httpOnly: true, secure: AUTH_COOKIE.secure });
  }
  if (!data.user && request.nextUrl.pathname.startsWith("/app")) {
    const login = request.nextUrl.clone();
    login.pathname = "/login";
    login.search = `?next=${encodeURIComponent(request.nextUrl.pathname + request.nextUrl.search)}`;
    return NextResponse.redirect(login);
  }
  // Signed in already: the login screen is skipped (straight to the dashboard or the page that was asked for).
  if (data.user && request.nextUrl.pathname === "/login") {
    const raw = request.nextUrl.searchParams.get("next") ?? "/app";
    const next = raw.startsWith("/") && !raw.startsWith("//") ? raw : "/app";
    const dest = new URL(next, request.nextUrl.origin);
    const redirect = NextResponse.redirect(dest);
    for (const c of response.cookies.getAll()) redirect.cookies.set(c);
    return redirect;
  }
  // Remember the activity last opened, so the home-screen app reopens the same dashboard (store or creator).
  const org = request.nextUrl.searchParams.get("org");
  if (data.user && request.nextUrl.pathname.startsWith("/app") && org && /^[0-9a-f-]{36}$/i.test(org)) {
    response.cookies.set("lk_org", org, { path: "/", maxAge: 60 * 60 * 24 * 365, sameSite: "lax", httpOnly: true, secure: AUTH_COOKIE.secure });
  }
  return response;
}

export const config = {
  matcher: ["/((?!_next/static|_next/image|favicon.ico|downloads/|.*\\.(?:svg|png|jpg|jpeg|gif|webp|zip)$).*)"],
};
