import { saveCompanyProfile } from "@/lib/account/companyProfiles";
import { readJson } from "@/lib/assessment/server/http";
import { ServiceError } from "@/lib/assessment/server/service";
import { supabaseConfigured } from "@/lib/supabase/config";
import { createSupabaseServerClient } from "@/lib/supabase/server";

/** Save the company profile from the quick setup page to the signed-in account. */
export async function POST(request: Request) {
  try {
    if (!supabaseConfigured()) return Response.json({ error: "Accounts aren't set up on this site yet." }, { status: 503 });
    const supabase = await createSupabaseServerClient();
    const { data } = await supabase.auth.getUser();
    if (!data.user) return Response.json({ error: "Sign in first.", code: "auth_required" }, { status: 401 });
    const id = await saveCompanyProfile(supabase, data.user.id, await readJson(request));
    return Response.json({ id });
  } catch (error) {
    if (error instanceof ServiceError) return Response.json({ error: error.message }, { status: error.status });
    console.error("[account] company profile", error);
    return Response.json({ error: "Couldn't save the company profile." }, { status: 500 });
  }
}
