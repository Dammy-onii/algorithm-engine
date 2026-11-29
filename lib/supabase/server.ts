import { createServerClient } from "@supabase/ssr";
import { createClient, type SupabaseClient, type User } from "@supabase/supabase-js";
import { cookies } from "next/headers";

import { supabaseConfigured, supabasePublishableKey, supabaseUrl } from "./config";

/** Per-request client acting as the signed-in user (row-level security applies). */
export async function createSupabaseServerClient(): Promise<SupabaseClient> {
  const cookieStore = await cookies();
  return createServerClient(supabaseUrl()!, supabasePublishableKey()!, {
    cookies: {
      getAll: () => cookieStore.getAll(),
      setAll(cookiesToSet) {
        try {
          cookiesToSet.forEach(({ name, value, options }) => cookieStore.set(name, value, options));
        } catch {
          // Called from a Server Component, where cookies are read-only; proxy.ts refreshes the session.
        }
      },
    },
  });
}

/** The signed-in user, verified with Supabase Auth, or null. */
export async function getCurrentUser(): Promise<User | null> {
  if (!supabaseConfigured()) return null;
  const supabase = await createSupabaseServerClient();
  const { data } = await supabase.auth.getUser();
  return data.user ?? null;
}

let admin: SupabaseClient | undefined;

/**
 * Server-only client with the secret key. Bypasses row-level security, so use it
 * only for things a signed-out candidate must do (open a kit, record an attempt).
 */
export function supabaseAdmin(): SupabaseClient {
  const key = process.env.SUPABASE_SECRET_KEY || process.env.SUPABASE_SERVICE_ROLE_KEY;
  if (!supabaseConfigured() || !key) {
    throw new Error("Supabase is not fully configured: set SUPABASE_SECRET_KEY (see docs/SUPABASE.md).");
  }
  admin ??= createClient(supabaseUrl()!, key, { auth: { persistSession: false, autoRefreshToken: false } });
  return admin;
}
