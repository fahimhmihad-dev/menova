import { createClient, type SupabaseClient } from "@supabase/supabase-js";

/** Server-side Supabase client. Uses the service-role key when present
 *  (admin writes), otherwise the anon key (public reads / lead inserts).
 *  Returns null when Supabase env vars are not configured yet — the app
 *  then runs in demo mode on seeded defaults. */
export function getSupabase(): SupabaseClient | null {
  const url = process.env.NEXT_PUBLIC_SUPABASE_URL;
  const key = process.env.SUPABASE_SERVICE_ROLE_KEY || process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY;
  if (!url || !key) return null;
  return createClient(url, key, { auth: { persistSession: false } });
}

export const supabaseConfigured = () =>
  Boolean(process.env.NEXT_PUBLIC_SUPABASE_URL && (process.env.SUPABASE_SERVICE_ROLE_KEY || process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY));
