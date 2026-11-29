import { supabaseConfigured } from "@/lib/supabase/config";
import { createSupabaseServerClient } from "@/lib/supabase/server";

/**
 * Who owns the kits on this request: the signed-in Supabase user, or "local" in
 * development without Supabase. Null when nobody is signed in.
 */
export async function currentOwnerId(): Promise<string | null> {
  if (supabaseConfigured()) {
    const supabase = await createSupabaseServerClient();
    const { data } = await supabase.auth.getUser();
    return data.user?.id ?? null;
  }
  return process.env.NODE_ENV === "production" ? null : "local";
}
