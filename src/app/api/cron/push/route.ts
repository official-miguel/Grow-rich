import { NextResponse } from "next/server";
import { dispatch } from "@/lib/push/dispatch";
import { authorised, missingEnv, realDeps } from "@/lib/push/server";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

/**
 * Call this every minute (Vercel Cron on a paid plan, Supabase pg_cron + pg_net, or any scheduler) with
 *   Authorization: Bearer <CRON_SECRET>
 * It pushes due activity reminders and the morning/evening goals digest. Returns counts only (no user data).
 */
export async function GET(req: Request) {
  if (!authorised(req.headers.get("authorization"))) return NextResponse.json({ error: "unauthorised" }, { status: 401 });
  const missing = missingEnv();
  if (missing.length) return NextResponse.json({ error: "not configured", missing }, { status: 503 });
  try {
    return NextResponse.json(await dispatch(realDeps()));
  } catch (e) {
    return NextResponse.json({ error: (e as Error).message }, { status: 500 });
  }
}
