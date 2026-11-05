import { createBrowserClient } from "@supabase/ssr";
import type { SupabaseClient } from "@supabase/supabase-js";

/**
 * Supabase integration boundary.
 *
 * Only the PUBLIC url and anon key are ever used in the browser; they are safe because every
 * table is protected by Row Level Security (see supabase/migrations). The service-role key is
 * server-only and is not referenced anywhere in client code.
 *
 * Records live on the device first and are reconciled with Supabase by src/lib/sync (used by src/lib/store).
 */
const url = process.env.NEXT_PUBLIC_SUPABASE_URL;
const anon = process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY;

export function isSupabaseConfigured(): boolean {
  return Boolean(url && anon);
}

let client: SupabaseClient | null = null;

export function getSupabase(): SupabaseClient | null {
  if (!url || !anon) return null;
  if (!client) client = createBrowserClient(url, anon);
  return client;
}
