"use client";

import { createBrowserClient } from "@supabase/ssr";
import type { SupabaseClient } from "@supabase/supabase-js";

import { supabaseConfigured, supabasePublishableKey, supabaseUrl } from "./config";

let client: SupabaseClient | undefined;

/** Browser client for sign-up and sign-in. Null when Supabase isn't configured. */
export function supabaseBrowser(): SupabaseClient | null {
  if (!supabaseConfigured()) return null;
  client ??= createBrowserClient(supabaseUrl()!, supabasePublishableKey()!);
  return client;
}
