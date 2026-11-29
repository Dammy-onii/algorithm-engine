import type { SupabaseClient } from "@supabase/supabase-js";

import { ServiceError } from "@/lib/assessment/server/service";
import { CompanyProfileSchema } from "@/lib/live-interview/setup/schema";

/** What the quick setup page sends to save Claude's reading of a company. */
export interface CompanyProfileInput {
  profile?: unknown;
  backstory?: unknown;
  source?: unknown;
}

/** Save a company profile to the signed-in member's account (row-level security checks the owner). */
export async function saveCompanyProfile(supabase: SupabaseClient, ownerId: string, input: CompanyProfileInput): Promise<string> {
  const parsed = CompanyProfileSchema.safeParse(input.profile);
  if (!parsed.success) throw new ServiceError("invalid", "The company profile is incomplete.");
  const { data, error } = await supabase
    .from("company_profiles")
    .insert({
      owner_id: ownerId,
      name: parsed.data.name.slice(0, 200),
      profile: parsed.data,
      backstory: typeof input.backstory === "string" ? input.backstory.slice(0, 40_000) : "",
      source: input.source && typeof input.source === "object" ? input.source : {},
    })
    .select("id")
    .single<{ id: string }>();
  if (error) throw new Error(`Supabase: ${error.message}`);
  return data.id;
}

/** True when this company profile belongs to the signed-in member. */
export async function ownsCompanyProfile(supabase: SupabaseClient, id: string): Promise<boolean> {
  const { data } = await supabase.from("company_profiles").select("id").eq("id", id).maybeSingle();
  return Boolean(data);
}
