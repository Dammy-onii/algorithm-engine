"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";

import { CompanyAuthForm } from "@/features/account/CompanyAuthForm";
import { supabaseConfigured } from "@/lib/supabase/config";

import { WaitlistForm } from "./WaitlistForm";

/**
 * Company log-in and sign-up (Google or email). Without Supabase configured, company
 * accounts aren't open yet, so this shows the early-access form instead.
 */
export function LoginForm({ next = "/dashboard", mode = "login" }: { next?: string; mode?: "login" | "signup" }) {
  const router = useRouter();
  if (supabaseConfigured()) {
    return <CompanyAuthForm key={mode} next={next} initialMode={mode} onSignedIn={() => router.push(next)} />;
  }
  return (
    <div>
      <p className="text-sm leading-relaxed text-ink-60">
        Company accounts are in early access. Tell us the roles you hire for and we&apos;ll set your team up directly.
      </p>
      <div className="mt-6">
        <WaitlistForm tone="dark" />
      </div>
      <p className="mt-4 text-xs text-ink-40">
        Want the full picture first?{" "}
        <Link href="/" className="text-ink underline underline-offset-2">
          See CTRL for companies
        </Link>
        .
      </p>
    </div>
  );
}
