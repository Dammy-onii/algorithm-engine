import { NextResponse } from "next/server";

import { createSupabaseServerClient } from "@/lib/supabase/server";

/** Email confirmation links and Google sign-in land here; exchange the code for a session. */
export async function GET(request: Request) {
  const url = new URL(request.url);
  const code = url.searchParams.get("code");
  const nextParam = url.searchParams.get("next") ?? "/dashboard";
  // Only same-site paths, never "//evil.com".
  const next = nextParam.startsWith("/") && !nextParam.startsWith("//") ? nextParam : "/dashboard";
  const failed = (kind: string, message?: string | null) =>
    NextResponse.redirect(
      new URL(`/login?error=${kind}&next=${encodeURIComponent(next)}${message ? `&message=${encodeURIComponent(message)}` : ""}`, url.origin),
    );
  // Google (or Supabase) reported a problem, e.g. the person cancelled.
  if (url.searchParams.get("error")) return failed("google", url.searchParams.get("error_description"));
  if (code) {
    const supabase = await createSupabaseServerClient();
    const { data, error } = await supabase.auth.exchangeCodeForSession(code);
    if (!error && data.user) {
      // Google sign-ups arrive without company details: ask for them once.
      const { data: profile } = await supabase.from("profiles").select("company, position").eq("id", data.user.id).maybeSingle();
      if (!profile?.company || !profile?.position) {
        return NextResponse.redirect(new URL(`/welcome?next=${encodeURIComponent(next)}`, url.origin));
      }
      return NextResponse.redirect(new URL(next, url.origin));
    }
    console.error("[auth callback]", error?.message);
    return failed("confirm", error?.message);
  }
  return failed("confirm");
}
