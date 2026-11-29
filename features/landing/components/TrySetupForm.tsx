"use client";

import { useRouter } from "next/navigation";
import { useState } from "react";

import { RolePicker } from "@/features/live-interview/RolePicker";

const field = "w-full rounded-xl border border-line bg-paper px-4 py-3 text-sm outline-none transition focus:border-ink/40";

/** /try: a recruiter's website and the role they're hiring for; the setup page starts reading straight away. */
export function TrySetupForm() {
  const router = useRouter();
  const [url, setUrl] = useState("");
  const [role, setRole] = useState("");
  return (
    <form
      className="mt-8 space-y-4"
      onSubmit={(event) => {
        event.preventDefault();
        if (!url.trim() || role.trim().length < 2) return;
        router.push(`/live/setup?${new URLSearchParams({ url: url.trim(), role: role.trim() })}`);
      }}
    >
      <div className="space-y-1.5">
        <label htmlFor="try-url" className="text-sm font-medium">Company website</label>
        <input id="try-url" className={field} placeholder="yourcompany.com" inputMode="url" autoComplete="url" required value={url} onChange={(e) => setUrl(e.target.value)} />
      </div>
      <div className="space-y-1.5">
        <label htmlFor="try-role" className="text-sm font-medium">Role you&apos;re hiring for</label>
        <RolePicker id="try-role" value={role} onChange={setRole} className={field} />
      </div>
      <button className="w-full rounded-full bg-ink px-5 py-3 text-sm font-medium text-white transition hover:bg-ink/85">Set up my interviews →</button>
    </form>
  );
}
