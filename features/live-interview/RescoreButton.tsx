"use client";

import { useRouter } from "next/navigation";
import { useState } from "react";

/** Reviewer button to run scoring again when a scorer failed. */
export function RescoreButton({ token, sessionId }: { token: string; sessionId: string }) {
  const router = useRouter();
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  async function rescore() {
    setBusy(true);
    setError(null);
    try {
      const response = await fetch(`/api/live-interviews/review/${token}/${sessionId}`, { method: "POST" });
      const data = await response.json().catch(() => ({}));
      if (!response.ok) throw new Error(data.error ?? "Scoring failed.");
      router.refresh();
    } catch (err) {
      setError(err instanceof Error ? err.message : "Scoring failed.");
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className="flex items-center gap-3">
      <button
        type="button"
        onClick={rescore}
        disabled={busy}
        className="rounded-full bg-ink px-5 py-2 text-sm font-medium text-paper disabled:opacity-50 dark:bg-zinc-100 dark:text-zinc-900"
      >
        {busy ? "Scoring… (up to a couple of minutes)" : "Score again"}
      </button>
      {error && <span className="text-sm text-rose-700 dark:text-rose-400">{error}</span>}
    </div>
  );
}
