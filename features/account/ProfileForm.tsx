"use client";

import { useRouter } from "next/navigation";
import { useState } from "react";

import { Select } from "@/features/live-interview/Select";
import { supabaseBrowser } from "@/lib/supabase/browser";

export interface ProfileValues {
  full_name: string;
  company: string;
  position: string;
  company_size: string;
  company_website: string;
  phone: string;
  hiring_for: string;
}

const COMPANY_SIZES = ["1–10", "11–50", "51–200", "201–1,000", "1,000+"];
const field = "mt-1.5 w-full rounded-xl border border-line bg-paper px-4 py-3 text-sm outline-none transition focus:border-ink/40";
const label = "block text-sm font-medium";
const optional = <span className="font-normal text-ink-40">(optional)</span>;

/** The company profile a member fills in once (asked after Google sign-up). */
export function ProfileForm({ userId, email, initial, next }: { userId: string; email: string; initial: ProfileValues; next: string }) {
  const router = useRouter();
  const [values, setValues] = useState(initial);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const set = (key: keyof ProfileValues) => (e: React.ChangeEvent<HTMLInputElement | HTMLSelectElement>) => setValues((v) => ({ ...v, [key]: e.target.value }));

  async function submit(event: React.FormEvent) {
    event.preventDefault();
    setBusy(true);
    setError(null);
    const trimmed = Object.fromEntries(Object.entries(values).map(([k, v]) => [k, v.trim()]));
    const { error } = await supabaseBrowser()!
      .from("profiles")
      .upsert({ id: userId, email, ...trimmed, updated_at: new Date().toISOString() });
    if (error) {
      setError(error.message);
      setBusy(false);
      return;
    }
    router.push(next);
    router.refresh();
  }

  return (
    <form onSubmit={submit} className="grid gap-x-4 gap-y-5 sm:grid-cols-2">
      <div className="sm:col-span-2">
        <label className={label} htmlFor="p-name">Your name</label>
        <input id="p-name" className={field} autoComplete="name" required value={values.full_name} onChange={set("full_name")} />
      </div>
      <div>
        <label className={label} htmlFor="p-company">Company</label>
        <input id="p-company" className={field} autoComplete="organization" required value={values.company} onChange={set("company")} />
      </div>
      <div>
        <label className={label} htmlFor="p-position">Your position</label>
        <input id="p-position" className={field} placeholder="e.g. Head of Talent" required value={values.position} onChange={set("position")} />
      </div>
      <div>
        <label className={label} htmlFor="p-size">Company size</label>
        <div className="mt-1.5">
          <Select id="p-size" required value={values.company_size} onChange={set("company_size")} className={values.company_size ? "" : "text-ink-40"}>
            <option value="" disabled>Choose…</option>
            {COMPANY_SIZES.map((s) => <option key={s} value={s}>{s} people</option>)}
          </Select>
        </div>
      </div>
      <div>
        <label className={label} htmlFor="p-website">Company website {optional}</label>
        <input id="p-website" className={field} inputMode="url" value={values.company_website} onChange={set("company_website")} />
      </div>
      <div>
        <label className={label} htmlFor="p-phone">Phone {optional}</label>
        <input id="p-phone" className={field} type="tel" autoComplete="tel" value={values.phone} onChange={set("phone")} />
      </div>
      <div>
        <label className={label} htmlFor="p-hiring">Roles you&apos;re hiring for {optional}</label>
        <input id="p-hiring" className={field} value={values.hiring_for} onChange={set("hiring_for")} />
      </div>
      {error && <p role="alert" className="rounded-xl bg-rose-50 px-4 py-3 text-sm text-rose-800 sm:col-span-2">{error}</p>}
      <button disabled={busy} className="mt-2 rounded-full bg-ink px-6 py-3 text-sm font-medium text-white transition hover:bg-ink/85 disabled:opacity-50 sm:col-span-2">
        {busy ? "Saving…" : "Save and continue"}
      </button>
    </form>
  );
}
