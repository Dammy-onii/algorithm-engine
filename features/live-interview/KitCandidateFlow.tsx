"use client";

import { useEffect, useState } from "react";

import { PART_DONE_MESSAGE, setKitCandidate, useStored, writeStored } from "@/lib/live-interview/setup/kitCandidate";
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
  /** When the candidate entered their details: the clock for the whole interview starts here. */
  startedAt?: number;
  /** The server's deadline for the whole interview. */
  deadlineAt?: number;
  /** Server time minus this browser's time, so a wrong computer clock doesn't change the countdown. */
  offsetMs?: number;
  /** The part on screen; null (or missing) shows the interview page with every part. */
  step?: number | null;
  /** Parts the candidate has submitted, by their path. */
  done?: string[];
  finished?: boolean;
  timedOut?: boolean;
}

const field = "w-full rounded-xl border border-line bg-white px-4 py-3 text-sm outline-none transition focus:border-ink/40";
const primary = "inline-flex items-center justify-center rounded-full bg-ink px-6 py-3 text-sm font-medium text-white transition hover:bg-ink/85 disabled:opacity-50";
const secondary = "inline-flex items-center justify-center rounded-full border border-line bg-white px-5 py-2.5 text-sm font-medium transition hover:border-ink/30";

const pathOf = (candidatePath: string) => candidatePath.split("?")[0];

/** The server's view of the candidate's clock (GET /api/kits/attempts/…). */
interface ClockView {
  startedAt: number;
  deadlineAt: number;
  serverNow: number;
  finished: boolean;
  timedOut: boolean;
}

function readProgress(key: string): Progress | null {
  try {
    return JSON.parse(localStorage.getItem(key) ?? "null") as Progress | null;
  } catch {
    return null;
  }
}

function clock(ms: number) {
  const s = Math.max(0, Math.ceil(ms / 1000));
  const h = Math.floor(s / 3600);
  const m = Math.floor((s % 3600) / 60);
  const sec = String(s % 60).padStart(2, "0");
  return h ? `${h}:${String(m).padStart(2, "0")}:${sec}` : `${m}:${sec}`;
}

/** The candidate's single link: one introduction, then an interview page listing every part, each opened on its own. */
export function KitCandidateFlow({ kitToken, title, company, stages }: Props) {
  const storageKey = `ctrl:kit:${kitToken}`;
  const progress = useStored<Progress>("local", storageKey);
  const save = (next: Progress) => writeStored("local", storageKey, next);
  const totalMinutes = stages.reduce((sum, s) => sum + s.minutes, 0);
  const [now, setNow] = useState(() => Date.now());

  // The embedded parts read the candidate from sessionStorage.
  useEffect(() => {
    if (progress) setKitCandidate({ name: progress.name, email: progress.email, attemptToken: progress.attemptToken });
  }, [progress]);

  // The server keeps the clock: fetch its deadline when the page opens and every so often.
  const attemptToken = progress?.attemptToken;
  useEffect(() => {
    if (!attemptToken) return;
    let cancelled = false;
    const sync = async () => {
      const response = await fetch(`/api/kits/attempts/${encodeURIComponent(attemptToken)}`, { cache: "no-store" }).catch(() => null);
      const data = response?.ok ? ((await response.json()) as ClockView) : null;
      if (!data || cancelled) return;
      const current = readProgress(storageKey);
      if (!current || current.attemptToken !== attemptToken) return;
      save({
        ...current,
        startedAt: data.startedAt,
        deadlineAt: data.deadlineAt,
        offsetMs: data.serverNow - Date.now(),
        ...(data.finished || data.timedOut ? { finished: true, timedOut: data.timedOut, step: null } : {}),
      });
    };
    void sync();
    const timer = setInterval(sync, 60_000);
    return () => {
      cancelled = true;
      clearInterval(timer);
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [attemptToken, storageKey]);

  // A part tells this page when it's submitted: mark it done and go back to the list.
  useEffect(() => {
    const onMessage = (event: MessageEvent) => {
      if (event.origin !== window.location.origin || event.data?.type !== PART_DONE_MESSAGE || typeof event.data.path !== "string") return;
      const current = readProgress(storageKey);
      if (!current || current.finished) return;
      const done = [...new Set([...(current.done ?? []), event.data.path as string])];
      save({ ...current, done, step: null });
    };
    window.addEventListener("message", onMessage);
    return () => window.removeEventListener("message", onMessage);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [storageKey]);

  async function finish(timedOut = false) {
    if (!progress) return;
    await fetch(`/api/kits/attempts/${encodeURIComponent(progress.attemptToken)}`, { method: "PATCH" }).catch(() => {});
    save({ ...progress, finished: true, timedOut, step: null });
  }

  // The overall clock: when it runs out the interview is handed in as it stands.
  const endsAt = progress?.deadlineAt ? progress.deadlineAt - (progress.offsetMs ?? 0) : null;
  useEffect(() => {
    if (!endsAt || progress?.finished) return;
    const timer = setInterval(() => {
      setNow(Date.now());
      if (Date.now() >= endsAt) void finish(true);
    }, 1000);
    return () => clearInterval(timer);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [endsAt, progress?.finished]);

  if (!progress) return <Intro kitToken={kitToken} title={title} company={company} stages={stages} onStarted={(p) => save(p)} />;
  if (progress.finished) return <Finished title={title} company={company} timedOut={progress.timedOut} />;

  const leftMs = endsAt ? Math.min(totalMinutes * 60_000, Math.max(0, endsAt - now)) : totalMinutes * 60_000;
  const done = new Set(progress.done ?? []);
  const isDone = (stage: PublicKitStage) => done.has(pathOf(stage.candidatePath));
  const step = typeof progress.step === "number" ? Math.min(Math.max(progress.step, 0), stages.length - 1) : null;
  const open = (i: number) => save({ ...progress, step: i });
  const back = () => save({ ...progress, step: null });

  if (step === null) {
    const remaining = stages.filter((s) => !isDone(s)).length;
    const next = stages.findIndex((s) => !isDone(s));
    return (
      <div className="site-light min-h-svh">
        <main className="mx-auto max-w-3xl px-5 py-12 sm:px-8 sm:py-16">
          <p className="font-mono text-[11px] tracking-[0.16em] text-ink-40 uppercase">{company}</p>
          <h1 className="mt-3 text-3xl font-medium tracking-[-0.03em] sm:text-4xl">{title}</h1>

          <div className="mt-8 grid gap-4 border-y border-line py-5 sm:grid-cols-[1fr_auto] sm:items-center">
            <div className="min-w-0">
              <p className="text-xs text-ink-40">Taking this interview as</p>
              <p className="mt-0.5 truncate font-medium">{progress.name}</p>
              <p className="truncate text-sm text-ink-60">{progress.email}</p>
            </div>
            <TimeLeft leftMs={leftMs} totalMinutes={totalMinutes} />
          </div>

          <p className="mt-8 text-base text-ink-60">
            {remaining === 0
              ? "You've done every part. Finish the interview to send it to the team."
              : `${remaining} of ${stages.length} ${stages.length === 1 ? "part" : "parts"} left. Do them in any order; each one comes back here when you submit it.`}
          </p>

          <ol className="mt-5 border-t border-line">
            {stages.map((stage, i) => {
              const finished = isDone(stage);
              return (
                <li key={stage.candidatePath} className="border-b border-line">
                  <button type="button" onClick={() => open(i)} className="group flex w-full items-center gap-4 py-5 text-left">
                    <span className="font-mono text-xs text-ink-40">{String(i + 1).padStart(2, "0")}</span>
                    <span className="min-w-0 flex-1">
                      <span className="block text-lg font-medium tracking-[-0.01em]">{stage.title}</span>
                      <span className="mt-0.5 block text-sm text-ink-60">
                        {TYPE_LABEL[stage.type]} · {DIFFICULTY_LABEL[stage.difficulty]} · about {stage.minutes} min
                      </span>
                    </span>
                    {finished ? (
                      <span className="inline-flex items-center gap-1.5 rounded-full bg-green-50 px-3 py-1 text-xs font-medium text-green-800">
                        <span className="h-1.5 w-1.5 rounded-full bg-green-600" aria-hidden="true" /> Done
                      </span>
                    ) : (
                      <span className={`rounded-full px-4 py-2 text-sm font-medium transition ${i === next ? "bg-ink text-white group-hover:bg-ink/85" : "border border-line bg-white group-hover:border-ink/30"}`}>
                        Start →
                      </span>
                    )}
                  </button>
                </li>
              );
            })}
          </ol>

          <div className="mt-8 flex flex-wrap items-center gap-4">
            <button
              type="button"
              className={remaining === 0 ? primary : secondary}
              onClick={() => {
                if (remaining > 0 && !window.confirm(`You still have ${remaining} ${remaining === 1 ? "part" : "parts"} left. Finish anyway?`)) return;
                void finish();
              }}
            >
              Finish interview
            </button>
            <p className="text-sm text-ink-40">Your progress is saved in this browser.</p>
          </div>
        </main>
      </div>
    );
  }

  const stage = stages[step];
  return (
    <div className="site-light flex h-svh flex-col">
      <header className="flex flex-wrap items-center justify-between gap-3 border-b border-line px-4 py-3 sm:px-6">
        <div className="flex min-w-0 items-center gap-3">
          <button type="button" onClick={back} className={`${secondary} px-4 py-2`}>
            ← All parts
          </button>
          <div className="min-w-0">
            <p className="truncate text-sm font-medium">{stage.title}</p>
            <p className="truncate text-xs text-ink-40">
              Part {step + 1} of {stages.length} · {TYPE_LABEL[stage.type]} · about {stage.minutes} min
            </p>
          </div>
        </div>
        <div className="flex items-center gap-2">
          <span className={`rounded-full px-3 py-1.5 font-mono text-sm ${leftMs < 5 * 60_000 ? "bg-rose-50 text-rose-700" : "bg-line-soft text-ink-60"}`} title="Time left for the whole interview">
            {clock(leftMs)}
          </span>
          {!isDone(stage) && (
            <button
              type="button"
              className={`${primary} px-4 py-2`}
              onClick={() => save({ ...progress, done: [...done, pathOf(stage.candidatePath)], step: null })}
            >
              I&apos;ve submitted this part
            </button>
          )}
        </div>
      </header>
      <iframe
        key={stage.candidatePath}
        title={stage.title}
        src={stage.candidatePath}
        allow="camera; microphone; autoplay; fullscreen; clipboard-write"
        className="w-full flex-1 border-0"
      />
    </div>
  );
}

function TimeLeft({ leftMs, totalMinutes }: { leftMs: number; totalMinutes: number }) {
  const low = leftMs < 5 * 60_000;
  return (
    <div className="sm:text-right">
      <p className="text-xs text-ink-40">Time left for the whole interview</p>
      <p className={`mt-0.5 font-mono text-3xl font-medium tracking-[-0.02em] ${low ? "text-rose-700" : ""}`}>{clock(leftMs)}</p>
      <p className="text-xs text-ink-40">of {totalMinutes} min</p>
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
      onStarted({
        attemptToken: data.attemptToken,
        name: data.name,
        email: data.email,
        startedAt: data.startedAt,
        deadlineAt: data.deadlineAt,
        offsetMs: data.serverNow - Date.now(),
        step: null,
        done: [],
        ...(data.finished || data.timedOut ? { finished: true, timedOut: data.timedOut } : {}),
      });
    } catch (err) {
      setError(err instanceof Error ? err.message : "Couldn't start the interview.");
      setBusy(false);
    }
  }

  return (
    <div className="site-light min-h-svh">
      <main className="mx-auto max-w-3xl px-5 py-12 sm:px-8 sm:py-16">
        <p className="font-mono text-[11px] tracking-[0.16em] text-ink-40 uppercase">{company}</p>
        <h1 className="mt-3 text-3xl font-medium tracking-[-0.03em] sm:text-4xl">{title}</h1>
        <p className="mt-3 text-base text-ink-60">
          {stages.length} {stages.length === 1 ? "part" : "parts"}, {minutes} minutes in all. The clock starts as soon as you enter your details
          and runs for the whole interview, even if you close the page. You can do the parts in any order and come back here between them. Already
          started? Enter the same email to pick up where you left off.
        </p>
        <ol className="mt-8 border-t border-line">
          {stages.map((stage, i) => (
            <li key={stage.candidatePath} className="flex gap-4 border-b border-line py-4">
              <span className="font-mono text-xs text-ink-40">{String(i + 1).padStart(2, "0")}</span>
              <span className="min-w-0">
                <span className="block font-medium">{stage.title}</span>
                <span className="block text-sm text-ink-60">
                  {TYPE_LABEL[stage.type]} · {DIFFICULTY_LABEL[stage.difficulty]} · about {stage.minutes} min
                </span>
                {stage.summary && <span className="mt-1 block text-sm text-ink-60">{stage.summary}</span>}
              </span>
            </li>
          ))}
        </ol>
        <form onSubmit={start} className="mt-8 max-w-md space-y-3">
          <input className={field} placeholder="Your name" autoComplete="name" value={name} onChange={(e) => setName(e.target.value)} required aria-label="Your name" />
          <input className={field} placeholder="Email" type="email" autoComplete="email" value={email} onChange={(e) => setEmail(e.target.value)} required aria-label="Email" />
          <p className="text-xs text-ink-40">Your work and results in every part are shared with {company}.</p>
          {error && <p role="alert" className="text-sm text-rose-600">{error}</p>}
          <button disabled={busy} className={primary}>{busy ? "Starting…" : `Start the interview (${minutes} min)`}</button>
        </form>
      </main>
    </div>
  );
}

function Finished({ title, company, timedOut }: { title: string; company: string; timedOut?: boolean }) {
  return (
    <div className="site-light min-h-svh">
      <main className="mx-auto max-w-xl px-6 py-24 text-center">
        <h1 className="text-3xl font-medium tracking-[-0.03em]">{timedOut ? "Time's up" : "All done"}</h1>
        <p className="mt-3 text-base text-ink-60">
          {timedOut ? `The time for ${title} has run out, so we've handed in what you finished.` : `Thanks for completing ${title}.`} Your results have
          gone to {company}. You can close this tab.
        </p>
      </main>
    </div>
  );
}
