import type { Metadata } from "next";

import { redirect } from "next/navigation";

import { LoginPage } from "@/features/landing/pages/LoginPage";
import { getCurrentUser } from "@/lib/supabase/server";

export const metadata: Metadata = {
  title: "Log in — CTRL",
  description: "Log in or create your CTRL company account to set up interviews and follow every candidate's scores.",
};

interface Props {
  searchParams: Promise<{ next?: string; error?: string; message?: string; mode?: string }>;
}

const ERRORS: Record<string, string> = {
  confirm: "That sign-in link didn't work or has expired. Try again.",
  google: "Google sign-in didn't finish. Try again.",
};

/** `/login`: company sign-in and sign-up. `?error=` explains a failed email link or Google sign-in. */
export default async function LoginRoute({ searchParams }: Props) {
  const { next, error, message, mode } = await searchParams;
  // Same-site paths only.
  const safeNext = next && next.startsWith("/") && !next.startsWith("//") ? next : "/dashboard";
  if (!error && (await getCurrentUser())) redirect(safeNext);
  const errorText = error ? `${ERRORS[error] ?? ERRORS.confirm}${message ? ` (${message.slice(0, 160)})` : ""}` : undefined;
  return <LoginPage next={safeNext} error={errorText} mode={mode === "signup" ? "signup" : "login"} />;
}
