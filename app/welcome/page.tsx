import type { Metadata } from "next";
import { redirect } from "next/navigation";

import { ProfileForm, type ProfileValues } from "@/features/account/ProfileForm";
import { Nav } from "@/features/landing/components/Nav";
import { Eyebrow } from "@/features/landing/components/primitives";
import { supabaseConfigured } from "@/lib/supabase/config";
import { createSupabaseServerClient } from "@/lib/supabase/server";

export const dynamic = "force-dynamic";
export const metadata: Metadata = { title: "Your company profile — CTRL", robots: { index: false } };

const EMPTY: ProfileValues = { full_name: "", company: "", position: "", company_size: "", company_website: "", phone: "", hiring_for: "" };

/** Shown once after signing up with Google, which doesn't tell us the company or position. */
export default async function WelcomePage({ searchParams }: { searchParams: Promise<{ next?: string }> }) {
  if (!supabaseConfigured()) redirect("/dashboard");
  const { next: nextParam } = await searchParams;
  const next = nextParam && nextParam.startsWith("/") && !nextParam.startsWith("//") ? nextParam : "/dashboard";
  const supabase = await createSupabaseServerClient();
  const { data } = await supabase.auth.getUser();
  if (!data.user) redirect(`/login?next=${encodeURIComponent(next)}`);
  const { data: profile } = await supabase.from("profiles").select(Object.keys(EMPTY).join(", ")).eq("id", data.user.id).maybeSingle<ProfileValues>();
  const meta = data.user.user_metadata ?? {};
  const initial: ProfileValues = { ...EMPTY, ...(profile ?? {}) };
  if (!initial.full_name) initial.full_name = String(meta.full_name ?? meta.name ?? "");
  return (
    <div className="site-light min-h-screen">
      <Nav />
      <main className="border-t border-line px-5 py-14 sm:px-10 md:py-20 lg:px-16 2xl:px-22">
        <div className="mx-auto max-w-2xl">
          <Eyebrow>One last step</Eyebrow>
          <h1 className="mt-4 text-3xl font-medium tracking-[-0.03em] sm:text-4xl">Tell us about your company.</h1>
          <p className="mt-3 text-base text-ink-60">So your interviews and dashboard are set up for your team.</p>
          <div className="mt-10">
            <ProfileForm userId={data.user.id} email={data.user.email ?? ""} initial={initial} next={next} />
          </div>
        </div>
      </main>
    </div>
  );
}
