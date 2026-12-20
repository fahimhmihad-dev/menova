import { createClient, type SupabaseClient } from "@supabase/supabase-js";

let client: SupabaseClient | null = null;

/** Browser Supabase client for customer auth (anon/publishable key + RLS).
 *  Returns null when env vars are missing so pages can show a clear message. */
export function getBrowserSupabase(): SupabaseClient | null {
  const url = process.env.NEXT_PUBLIC_SUPABASE_URL;
  const key = process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY;
  if (!url || !key) return null;
  if (!client) {
    client = createClient(url, key, {
      auth: { persistSession: true, autoRefreshToken: true, detectSessionInUrl: true },
    });
  }
  return client;
}

export const customerAuthConfigured = () =>
  Boolean(process.env.NEXT_PUBLIC_SUPABASE_URL && process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY);

/** Friendly error text for common Supabase Auth errors. */
export function friendlyAuthError(message: string): string {
  const m = message.toLowerCase();
  if (m.includes("invalid login credentials")) return "Email or password is wrong. Please check and try again.";
  if (m.includes("email not confirmed")) return "Please confirm your email first — check your inbox for the confirmation link.";
  if (m.includes("already registered") || m.includes("already exists")) return "This email already has an account. Please log in instead.";
  if (m.includes("password should be")) return "Password is too short. Use at least 6 characters.";
  if (m.includes("rate limit") || m.includes("too many")) return "Too many tries. Please wait a little and try again.";
  if (m.includes("failed to fetch") || m.includes("network")) return "Network problem. Check your internet and try again.";
  return message;
}
