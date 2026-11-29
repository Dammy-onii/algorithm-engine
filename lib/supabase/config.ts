/**
 * Supabase settings. Auth, company profiles and interview kits use Supabase when
 * these are set (see docs/SUPABASE.md). Without them, local development falls back
 * to JSON files under .data/ and skips sign-in.
 */
export function supabaseUrl(): string | undefined {
  return process.env.NEXT_PUBLIC_SUPABASE_URL || undefined;
}

/** The browser-safe key ("publishable", formerly "anon"). */
export function supabasePublishableKey(): string | undefined {
  return process.env.NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY || process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY || undefined;
}

export function supabaseConfigured(): boolean {
  return Boolean(supabaseUrl() && supabasePublishableKey());
}

/**
 * Production must have Supabase: without it there is no sign-in, and file storage
 * doesn't survive on serverless hosts.
 */
export function authRequired(): boolean {
  return supabaseConfigured() || process.env.NODE_ENV === "production";
}
