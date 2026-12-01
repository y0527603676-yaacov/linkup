import { NextResponse, type NextRequest } from "next/server";
import { getSupabase } from "@/lib/supabase/server";

/** One-click unsubscribe (RFC 8058): mail apps POST here from the List-Unsubscribe header. No sign-in; the token identifies the recipient. */
export async function POST(req: NextRequest) {
  const t = req.nextUrl.searchParams.get("t") ?? "";
  if (!/^[0-9a-f-]{36}$/i.test(t)) return NextResponse.json({ ok: false }, { status: 400 });
  const sb = await getSupabase();
  const { data } = await sb.rpc("email_unsubscribe", { p_token: t });
  return NextResponse.json({ ok: data === true }, { status: data === true ? 200 : 404 });
}
