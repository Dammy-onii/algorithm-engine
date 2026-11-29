import { ownsCompanyProfile, saveCompanyProfile } from "@/lib/account/companyProfiles";
import { getKitRepository } from "@/lib/kits/repository";
import { readJson, respondLive } from "@/lib/live-interview/server/http";
import { createInterviewKit, kitCandidatePath, publicStages } from "@/lib/live-interview/setup/kit";
import { authRequired } from "@/lib/supabase/config";
import { createSupabaseServerClient } from "@/lib/supabase/server";

/**
 * Create an interview kit from the quick setup page. Requires a signed-in account
 * (so the results show on the dashboard); saves the company profile with it.
 * Returns the one candidate link.
 */
export async function POST(request: Request) {
  return respondLive(async (store) => {
    const body = await readJson(request);
    let owner: { id: string; companyProfileId?: string | null } = { id: "local" };

    if (authRequired()) {
      const supabase = await createSupabaseServerClient();
      const { data } = await supabase.auth.getUser();
      if (!data.user) {
        return Response.json({ error: "Sign up or log in to create the interview link.", code: "auth_required" }, { status: 401 });
      }
      let companyProfileId: string | null = null;
      if (typeof body.companyProfileId === "string" && (await ownsCompanyProfile(supabase, body.companyProfileId))) {
        companyProfileId = body.companyProfileId;
      } else if (body.companyProfile && typeof body.companyProfile === "object") {
        companyProfileId = await saveCompanyProfile(supabase, data.user.id, body.companyProfile as { profile: unknown });
      }
      owner = { id: data.user.id, companyProfileId };
    }

    const kit = await createInterviewKit(store, getKitRepository(), owner, body);
    return Response.json({
      id: kit.id,
      companyProfileId: kit.companyProfileId ?? null,
      stages: publicStages(kit),
      candidatePath: kitCandidatePath(kit.id),
    });
  });
}
