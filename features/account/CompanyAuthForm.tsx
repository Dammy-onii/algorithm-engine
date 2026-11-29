"use client";

import type { User } from "@supabase/supabase-js";
import { useState } from "react";

import { Select } from "@/features/live-interview/Select";
import { supabaseBrowser } from "@/lib/supabase/browser";

type Mode = "signup" | "login";

interface Props {
  /** Prefill from what we already know (e.g. the company Claude just read). */
  defaults?: { company?: string; website?: string };
  /** Where the email confirmation link should land. */
  next: string;
  initialMode?: Mode;
  onSignedIn: (user: User) => void;
}

const COMPANY_SIZES = ["1–10", "11–50", "51–200", "201–1,000", "1,000+"];
const field = "mt-1.5 w-full rounded-xl border border-line bg-paper px-4 py-3 text-sm outline-none transition focus:border-ink/40 dark:border-zinc-700 dark:bg-zinc-900";
const label = "block text-sm font-medium text-ink dark:text-zinc-100";

/** Company account sign-up (with a short profile) and log-in, through Supabase Auth. */
export function CompanyAuthForm({ defaults, next, initialMode = "signup", onSignedIn }: Props) {
  const [mode, setMode] = useState<Mode>(initialMode);
  const [form, setForm] = useState({
    fullName: "",
    email: "",
    password: "",
    company: defaults?.company ?? "",
    position: "",
    companySize: "",
    companyWebsite: defaults?.website ?? "",
    phone: "",
    hiringFor: "",
  });
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [confirmSentTo, setConfirmSentTo] = useState<string | null>(null);
  const set = (key: keyof typeof form) => (e: React.ChangeEvent<HTMLInputElement | HTMLSelectElement | HTMLTextAreaElement>) =>
    setForm((f) => ({ ...f, [key]: e.target.value }));

  const supabase = supabaseBrowser();
  if (!supabase) {
    return (
      <p className="rounded-md bg-amber-50 p-3 text-sm text-amber-900 dark:bg-amber-950 dark:text-amber-200">
        Accounts aren&apos;t set up on this site yet. Add the Supabase keys to the environment (see docs/SUPABASE.md).
      </p>
    );
  }

  async function continueWithGoogle() {
    setError(null);
    setBusy(true);
    // Leaves the page; Google sends them back through /auth/callback, which asks new members for their profile.
    const { error } = await supabase!.auth.signInWithOAuth({
      provider: "google",
      options: { redirectTo: `${window.location.origin}/auth/callback?next=${encodeURIComponent(next)}` },
    });
    if (error) {
      setError(error.message);
      setBusy(false);
    }
  }

  async function submit(event: React.FormEvent) {
    event.preventDefault();
    setBusy(true);
    setError(null);
    try {
      if (mode === "login") {
        const { data, error } = await supabase!.auth.signInWithPassword({ email: form.email.trim(), password: form.password });
        if (error) throw error;
        onSignedIn(data.user);
        return;
      }
      const { data, error } = await supabase!.auth.signUp({
        email: form.email.trim(),
        password: form.password,
        options: {
          emailRedirectTo: `${window.location.origin}/auth/callback?next=${encodeURIComponent(next)}`,
          // Copied into the profiles table by a database trigger.
          data: {
            full_name: form.fullName.trim(),
            company: form.company.trim(),
            position: form.position.trim(),
            company_size: form.companySize,
            company_website: form.companyWebsite.trim(),
            phone: form.phone.trim(),
            hiring_for: form.hiringFor.trim(),
          },
        },
      });
      if (error) throw error;
      if (data.session && data.user) onSignedIn(data.user);
      else setConfirmSentTo(form.email.trim());
    } catch (err) {
      setError(err instanceof Error ? err.message : "Something went wrong. Try again.");
    } finally {
      setBusy(false);
    }
  }

  if (confirmSentTo) {
    return (
      <div className="space-y-2 text-sm text-ink-60 dark:text-zinc-400">
        <p className="text-base font-medium text-ink dark:text-zinc-100">Check your email</p>
        <p>
          We sent a confirmation link to <span className="text-ink dark:text-zinc-100">{confirmSentTo}</span>. Open it in this browser and
          you&apos;ll come straight back here, signed in.
        </p>
      </div>
    );
  }

  return (
    <form onSubmit={submit} className="space-y-4">
      <div className="flex gap-4 text-sm">
        {(["signup", "login"] as const).map((m) => (
          <button
            key={m}
            type="button"
            onClick={() => { setMode(m); setError(null); }}
            className={`border-b-2 pb-1 font-medium ${mode === m ? "border-ink text-ink dark:border-zinc-100 dark:text-zinc-100" : "border-transparent text-ink-40 hover:text-ink"}`}
          >
            {m === "signup" ? "Create an account" : "Log in"}
          </button>
        ))}
      </div>

      <button
        type="button"
        onClick={continueWithGoogle}
        disabled={busy}
        className="flex w-full items-center justify-center gap-2.5 rounded-full border border-line bg-white px-6 py-3 text-sm font-medium text-ink shadow-sm transition hover:border-ink/30 hover:bg-line-soft disabled:opacity-50 dark:border-zinc-700 dark:text-zinc-100 dark:hover:bg-zinc-900"
      >
        <svg aria-hidden="true" viewBox="0 0 24 24" className="h-4 w-4">
          <path fill="#4285F4" d="M23.5 12.3c0-.8-.1-1.6-.2-2.3H12v4.4h6.5a5.6 5.6 0 0 1-2.4 3.6v3h3.9c2.2-2 3.5-5 3.5-8.7Z" />
          <path fill="#34A853" d="M12 24c3.2 0 6-1.1 7.9-2.9l-3.9-3c-1 .7-2.4 1.1-4 1.1-3.1 0-5.7-2.1-6.6-4.9h-4v3.1A12 12 0 0 0 12 24Z" />
          <path fill="#FBBC05" d="M5.4 14.3a7.2 7.2 0 0 1 0-4.6V6.6h-4a12 12 0 0 0 0 10.8l4-3.1Z" />
          <path fill="#EA4335" d="M12 4.8c1.7 0 3.3.6 4.6 1.8l3.4-3.4A12 12 0 0 0 1.4 6.6l4 3.1C6.3 6.9 8.9 4.8 12 4.8Z" />
        </svg>
        Continue with Google
      </button>
      <div className="flex items-center gap-3 text-xs text-ink-40">
        <span className="h-px flex-1 bg-line dark:bg-zinc-800" />
        or with email
        <span className="h-px flex-1 bg-line dark:bg-zinc-800" />
      </div>

      {mode === "signup" && (
        <div className="grid gap-3 sm:grid-cols-2">
          <div className="sm:col-span-2">
            <label className={label} htmlFor="auth-name">Your name</label>
            <input id="auth-name" className={field} autoComplete="name" required value={form.fullName} onChange={set("fullName")} />
          </div>
          <div>
            <label className={label} htmlFor="auth-company">Company</label>
            <input id="auth-company" className={field} autoComplete="organization" required value={form.company} onChange={set("company")} />
          </div>
          <div>
            <label className={label} htmlFor="auth-position">Your position</label>
            <input id="auth-position" className={field} autoComplete="organization-title" placeholder="e.g. Head of Talent" required value={form.position} onChange={set("position")} />
          </div>
          <div>
            <label className={label} htmlFor="auth-size">Company size</label>
            <div className="mt-1.5">
              <Select id="auth-size" required value={form.companySize} onChange={set("companySize")} className={form.companySize ? "" : "text-ink-40"}>
                <option value="" disabled>Choose…</option>
                {COMPANY_SIZES.map((s) => <option key={s} value={s}>{s} people</option>)}
              </Select>
            </div>
          </div>
          <div>
            <label className={label} htmlFor="auth-website">Company website <span className="font-normal text-ink-40">(optional)</span></label>
            <input id="auth-website" className={field} inputMode="url" value={form.companyWebsite} onChange={set("companyWebsite")} />
          </div>
          <div>
            <label className={label} htmlFor="auth-phone">Phone <span className="font-normal text-ink-40">(optional)</span></label>
            <input id="auth-phone" className={field} type="tel" autoComplete="tel" value={form.phone} onChange={set("phone")} />
          </div>
          <div>
            <label className={label} htmlFor="auth-hiring">Roles you&apos;re hiring for <span className="font-normal text-ink-40">(optional)</span></label>
            <input id="auth-hiring" className={field} placeholder="e.g. Backend engineers" value={form.hiringFor} onChange={set("hiringFor")} />
          </div>
        </div>
      )}

      <div>
        <label className={label} htmlFor="auth-email">Work email</label>
        <input id="auth-email" className={field} type="email" autoComplete="email" required value={form.email} onChange={set("email")} />
      </div>
      <div>
        <label className={label} htmlFor="auth-password">Password</label>
        <input
          id="auth-password"
          className={field}
          type="password"
          minLength={8}
          autoComplete={mode === "login" ? "current-password" : "new-password"}
          required
          value={form.password}
          onChange={set("password")}
        />
        {mode === "signup" && <p className="mt-0.5 text-xs text-ink-40">At least 8 characters.</p>}
      </div>

      {error && <p role="alert" className="rounded-xl bg-rose-50 px-4 py-3 text-sm text-rose-800 dark:bg-rose-950 dark:text-rose-200">{error}</p>}
      <button disabled={busy} className="w-full rounded-full bg-ink px-6 py-3 text-sm font-medium text-paper transition hover:bg-ink/85 disabled:opacity-50 dark:bg-zinc-100 dark:text-zinc-900">
        {busy ? "One moment…" : mode === "signup" ? "Create account and continue" : "Log in and continue"}
      </button>
    </form>
  );
}
