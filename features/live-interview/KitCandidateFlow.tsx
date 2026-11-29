"use client";

import { useEffect, useState } from "react";

import { setKitCandidate, useStored, writeStored } from "@/lib/live-interview/setup/kitCandidate";
import { DIFFICULTY_LABEL, TYPE_LABEL, type PublicKitStage } from "@/lib/live-interview/setup/kitTypes";

interface Props {
  kitToken: string;
  title: string;
  company: string;
  stages: PublicKitStage[];
}

/** Remembered in this browser so a reload or a break between parts picks up where the candidate left off. */
interface Progress {
  attemptToken: string;
  name: string;
  email: string;
  step: number;
  finished?: boolean;
}

const field = "w-full rounded-md border border-line bg-paper px-3 py-2.5 text-sm dark:border-zinc-700 dark:bg-zinc-900";
const primary = "rounded-full bg-ink px-6 py-3 text-sm font-medium text-paper disabled:opacity-50 dark:bg-zinc-100 dark:text-zinc-900";
const secondary = "rounded-full border border-line px-5 py-2 text-sm font-medium text-ink-60 hover:text-ink disabled:opacity-40 dark:border-zinc-700 dark:text-zinc-300";

/** The candidate's single link: one introduction, then every part in order inside this page. */
export function KitCandidateFlow({ kitToken, title, company, stages }: Props) {
  const storageKey = `ctrl:kit:${kitToken}`;
  const progress = useStored<Progress>("local", storageKey);
  const save = (next: Progress) => writeStored("local", storageKey, next);

  // The embedded parts read the candidate from sessionStorage.
  useEffect(() => {
    if (progress) setKitCandidate({ name: progress.name, email: progress.email, attemptToken: progress.attemptToken });
  }, [progress]);

  if (!progress) return <Intro kitToken={kitToken} title={title} company={company} stages={stages} onStarted={(p) => save(p)} />;
  if (progress.finished) return <Finished title={title} company={company} />;

  const step = Math.min(Math.max(progress.step, 0), stages.length - 1);
  const stage = stages[step];
  const last = step === stages.length - 1;

  async function finish() {
    await fetch(`/api/kits/attempts/${encodeURIComponent(progress!.attemptToken)}`, { method: "PATCH" }).catch(() => {});
    save({ ...progress!, finished: true });
  }

  return (
    <div className="flex h-svh flex-col bg-paper dark:bg-zinc-950">
      <header className="border-b border-line px-4 py-3 sm:px-6 dark:border-zinc-800">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div className="min-w-0">
            <p className="truncate text-sm font-medium text-ink dark:text-zinc-100">{title}</p>
            <p className="truncate text-xs text-ink-40">
              Part {step + 1} of {stages.length} · {TYPE_LABEL[stage.type]} · about {stage.minutes} min
            </p>
          </div>
          <div className="flex items-center gap-2">
            <button type="button" className={secondary} disabled={step === 0} onClick={() => save({ ...progress, step: step - 1 })}>
              Back
            </button>
            {last ? (
              <button type="button" className={primary.replace("py-3", "py-2")} onClick={finish}>Finish</button>
            ) : (
              <button type="button" className={primary.replace("py-3", "py-2")} onClick={() => save({ ...progress, step: step + 1 })}>
                Next part →
              </button>
            )}
          </div>
        </div>
        <ol className="mt-3 flex gap-1.5" aria-label="Progress">
          {stages.map((s, i) => (
            <li key={s.candidatePath} className="flex-1">
              <button
                type="button"
                onClick={() => save({ ...progress, step: i })}
                aria-current={i === step ? "step" : undefined}
                aria-label={`Part ${i + 1}: ${s.title}`}
                className={`block h-1.5 w-full rounded-full ${i < step ? "bg-ink/60 dark:bg-zinc-400" : i === step ? "bg-ink dark:bg-zinc-100" : "bg-line dark:bg-zinc-800"}`}
              />
            </li>
          ))}
        </ol>
      </header>
      <iframe
        key={stage.candidatePath}
        title={stage.title}
        src={stage.candidatePath}
        allow="camera; microphone; autoplay; fullscreen; clipboard-write"
        className="w-full flex-1 border-0"
      />
      <p className="border-t border-line px-4 py-2 text-xs text-ink-40 dark:border-zinc-800">
        When you&apos;ve submitted this part, press {last ? "Finish" : "Next part"}. Your progress is saved in this browser.
      </p>
    </div>
  );
}

function Intro({ kitToken, title, company, stages, onStarted }: Props & { onStarted: (p: Progress) => void }) {
  const [name, setName] = useState("");
  const [email, setEmail] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const minutes = stages.reduce((sum, s) => sum + s.minutes, 0);

  async function start(event: React.FormEvent) {
    event.preventDefault();
    setBusy(true);
    setError(null);
    try {
      const response = await fetch(`/api/kits/${encodeURIComponent(kitToken)}/attempts`, {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ name, email }),
      });
      const data = await response.json().catch(() => ({}));
      if (!response.ok) throw new Error(data.error ?? "Couldn't start the interview.");
      onStarted({ attemptToken: data.attemptToken, name: data.name, email: data.email, step: 0 });
    } catch (err) {
      setError(err instanceof Error ? err.message : "Couldn't start the interview.");
      setBusy(false);
    }
  }

  return (
    <main className="mx-auto max-w-2xl px-6 py-14">
      <p className="font-mono text-[11px] tracking-[0.16em] uppercase text-ink-40">{company}</p>
      <h1 className="mt-2 text-3xl font-medium tracking-[-0.02em] text-ink dark:text-zinc-50">{title}</h1>
      <p className="mt-3 text-base text-ink-60 dark:text-zinc-400">
        This interview has {stages.length} {stages.length === 1 ? "part" : "parts"}, about {minutes} minutes in all. They run one after
        another on this page, from warm-up to stretch. You can take a break between parts and come back to this link in the same browser.
      </p>
      <ol className="mt-6 space-y-2">
        {stages.map((stage, i) => (
          <li key={stage.candidatePath} className="flex gap-3 rounded-card border border-line p-4 dark:border-zinc-800">
            <span className="font-mono text-sm text-ink-40">{i + 1}</span>
            <span className="min-w-0">
              <span className="block font-medium text-ink dark:text-zinc-100">{stage.title}</span>
              <span className="block text-xs text-ink-40">
                {TYPE_LABEL[stage.type]} · {DIFFICULTY_LABEL[stage.difficulty]} · about {stage.minutes} min
              </span>
              <span className="mt-1 block text-sm text-ink-60 dark:text-zinc-400">{stage.summary}</span>
            </span>
          </li>
        ))}
      </ol>
      <form onSubmit={start} className="mt-8 space-y-3">
        <input className={field} placeholder="Your name" autoComplete="name" value={name} onChange={(e) => setName(e.target.value)} required aria-label="Your name" />
        <input className={field} placeholder="Email" type="email" autoComplete="email" value={email} onChange={(e) => setEmail(e.target.value)} required aria-label="Email" />
        <p className="text-xs text-ink-40">Your work and results in every part are shared with {company}.</p>
        {error && <p role="alert" className="text-sm text-rose-600">{error}</p>}
        <button disabled={busy} className={primary}>{busy ? "Starting…" : "Start the interview"}</button>
      </form>
    </main>
  );
}

function Finished({ title, company }: { title: string; company: string }) {
  return (
    <main className="mx-auto max-w-xl px-6 py-24 text-center">
      <h1 className="text-3xl font-medium tracking-[-0.02em] text-ink dark:text-zinc-50">All done</h1>
      <p className="mt-3 text-base text-ink-60 dark:text-zinc-400">
        Thanks for completing {title}. Your results have gone to {company}. You can close this tab.
      </p>
    </main>
  );
}
