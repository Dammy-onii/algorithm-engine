"use client";

import { useState } from "react";

import type { CandidateSummary } from "@/lib/live-interview/setup/kitTypes";

function List({ title, items, tone }: { title: string; items: string[]; tone: "good" | "bad" | "plain" }) {
  if (items.length === 0) return null;
  const mark = tone === "good" ? "+" : tone === "bad" ? "–" : "→";
  const color = tone === "good" ? "text-green-700" : tone === "bad" ? "text-rose-700" : "text-signal";
  return (
    <div>
      <p className="font-mono text-[11px] tracking-[0.16em] text-ink-40 uppercase">{title}</p>
      <ul className="mt-2 space-y-1.5 text-sm">
        {items.map((item) => (
          <li key={item} className="flex gap-2">
            <span className={`${color} font-medium`} aria-hidden="true">{mark}</span>
            <span>{item}</span>
          </li>
        ))}
      </ul>
    </div>
  );
}

/** The written read on a candidate across every part, made on request and kept. */
export function CandidateSummaryPanel({ kitId, attemptId, initial, ready }: { kitId: string; attemptId: string; initial?: CandidateSummary; ready: boolean }) {
  const [summary, setSummary] = useState(initial);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  async function write() {
    setBusy(true);
    setError(null);
    try {
      const response = await fetch(`/api/kits/manage/${encodeURIComponent(kitId)}/candidates/${encodeURIComponent(attemptId)}/summary`, { method: "POST" });
      const data = await response.json().catch(() => ({}));
      if (!response.ok) throw new Error(data.error ?? "Couldn't write the summary.");
      setSummary(data.summary);
    } catch (err) {
      setError(err instanceof Error ? err.message : "Couldn't write the summary.");
    } finally {
      setBusy(false);
    }
  }

  return (
    <section className="rounded-2xl border border-line bg-white p-6 sm:p-8">
      <div className="flex flex-wrap items-start justify-between gap-4">
        <div>
          <p className="font-mono text-[11px] tracking-[0.16em] text-ink-40 uppercase">Candidate summary</p>
          {summary ? (
            <h2 className="mt-2 max-w-3xl text-xl font-medium tracking-[-0.01em]">{summary.headline}</h2>
          ) : (
            <p className="mt-2 max-w-2xl text-sm text-ink-60">
              A short read on this candidate across every part: how they did, strengths, gaps and what to ask next.
              {ready ? "" : " Best once they've finished; you can write it now and again later."}
            </p>
          )}
        </div>
        <button
          type="button"
          onClick={write}
          disabled={busy}
          className={`shrink-0 rounded-full px-5 py-2.5 text-sm font-medium transition disabled:opacity-60 ${summary ? "border border-line bg-white hover:border-ink/30" : "bg-ink text-white hover:bg-ink/85"}`}
        >
          {busy ? "Writing…" : summary ? "Write again" : "Write the summary"}
        </button>
      </div>
      {error && <p role="alert" className="mt-3 text-sm text-rose-600">{error}</p>}
      {summary && (
        <>
          <p className="mt-3 max-w-3xl text-[15px] leading-relaxed text-ink-60">{summary.overview}</p>
          <div className="mt-6 grid gap-6 md:grid-cols-3">
            <List title="Strengths" items={summary.strengths} tone="good" />
            <List title="Concerns" items={summary.concerns} tone="bad" />
            <List title="Next steps" items={summary.nextSteps} tone="plain" />
          </div>
          <p className="mt-5 text-xs text-ink-40">
            Written {new Date(summary.at).toLocaleString("en-GB", { day: "numeric", month: "short", hour: "2-digit", minute: "2-digit" })} from the results on this page.
          </p>
        </>
      )}
    </section>
  );
}
