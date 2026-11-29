"use client";

import { useEffect, useRef, useState } from "react";

import { notifyPartDone, useKitCandidate, useStored, writeStored } from "@/lib/live-interview/setup/kitCandidate";
import type { PublicQuestion } from "@/lib/live-interview/setup/kitTypes";

interface Props {
  token: string;
  title: string;
  minutes: number;
  questions: PublicQuestion[];
}

/** Kept in this browser so a reload doesn't lose answers or reset the clock. */
interface Progress {
  startedAt: number;
  index: number;
  answers: number[][];
  submitted?: boolean;
}

const clock = (ms: number) => {
  const s = Math.max(0, Math.ceil(ms / 1000));
  return `${Math.floor(s / 60)}:${String(s % 60).padStart(2, "0")}`;
};

/** A timed multiple-choice test, one question at a time: the question on the left, answers on the right. */
export function QuestionTest({ token, title, minutes, questions }: Props) {
  const key = `ctrl:questions:${token}`;
  const candidate = useKitCandidate();
  const progress = useStored<Progress>("local", key);
  const [now, setNow] = useState(() => Date.now());
  const [sending, setSending] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const save = (next: Progress) => writeStored("local", key, next);
  const timedOutSent = useRef(false);

  const limitMs = minutes * 60_000;
  const leftMs = progress ? progress.startedAt + limitMs - now : limitMs;


  async function submit(answers: number[][], timedOut: boolean) {
    if (!progress || sending) return;
    setSending(true);
    setError(null);
    try {
      const response = await fetch(`/api/kits/questions/${encodeURIComponent(token)}`, {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ attemptToken: candidate?.attemptToken, answers, timedOut }),
      });
      const data = await response.json().catch(() => ({}));
      if (!response.ok) throw new Error(data.error ?? "We couldn't save your answers. Try again.");
      save({ ...progress, answers, submitted: true });
      notifyPartDone();
    } catch (err) {
      setError(err instanceof Error ? err.message : "We couldn't save your answers. Try again.");
    } finally {
      setSending(false);
    }
  }

  // Tick the clock; out of time, hand in what's there (once).
  useEffect(() => {
    if (!progress || progress.submitted) return;
    const timer = setInterval(() => {
      const t = Date.now();
      setNow(t);
      if (t >= progress.startedAt + limitMs && !timedOutSent.current) {
        timedOutSent.current = true;
        void submit(progress.answers, true);
      }
    }, 500);
    return () => clearInterval(timer);
    // eslint-disable-next-line react-hooks/exhaustive-deps -- submit reads the latest progress passed in
  }, [progress, limitMs]);

  if (!candidate) {
    return (
      <Shell title={title}>
        <Centered heading="Open this from your interview link" body="This test is one part of an interview. Start from the link the hiring team sent you." />
      </Shell>
    );
  }

  if (!progress) {
    return (
      <Shell title={title}>
        <Centered
          heading={title}
          body={`${questions.length} questions · ${minutes} minutes. Answer one at a time; you can't go back once you move on. The timer starts when you begin.`}
          action={
            <button
              type="button"
              className="rounded-full bg-ink px-7 py-3 text-sm font-semibold text-white transition hover:bg-ink/85"
              onClick={() => save({ startedAt: Date.now(), index: 0, answers: questions.map(() => []) })}
            >
              Start the test
            </button>
          }
        />
      </Shell>
    );
  }

  if (progress.submitted) {
    return (
      <Shell title={title}>
        <Centered heading="Your answers are in" body="Thanks. Head back to your interview page to pick the next part." />
      </Shell>
    );
  }

  const index = Math.min(progress.index, questions.length - 1);
  const question = questions[index];
  const chosen = progress.answers[index] ?? [];
  const last = index === questions.length - 1;
  const answered = chosen.length > 0;

  const choose = (option: number) => {
    const next =
      question.kind === "single" ? [option] : chosen.includes(option) ? chosen.filter((o) => o !== option) : [...chosen, option].sort();
    save({ ...progress, answers: progress.answers.map((a, i) => (i === index ? next : a)) });
  };

  const next = () => {
    if (last) void submit(progress.answers, false);
    else save({ ...progress, index: index + 1 });
  };

  return (
    <Shell
      title={title}
      status={
        <span className="flex items-center gap-4 font-mono text-xs text-ink-60">
          <span>{index + 1} / {questions.length}</span>
          <span className={leftMs < 60_000 ? "text-rose-600" : ""} aria-label="Time left">{clock(leftMs)}</span>
        </span>
      }
      action={
        <button
          type="button"
          onClick={next}
          disabled={!answered || sending}
          className="inline-flex items-center gap-2 rounded-full bg-ink px-6 py-2.5 text-sm font-semibold text-white transition hover:bg-ink/85 disabled:opacity-30"
        >
          {sending ? "Saving…" : last ? "Finish" : "Next"}
          <span aria-hidden="true">›</span>
        </button>
      }
      progress={(index + (answered ? 1 : 0)) / questions.length}
    >
      <div className="mx-auto w-full max-w-6xl px-4 py-8 sm:px-8 sm:py-12">
        <div className="grid gap-8 rounded-2xl bg-white p-6 shadow-[0_1px_3px_rgba(10,10,11,0.08),0_8px_24px_rgba(10,10,11,0.04)] sm:p-10 lg:grid-cols-2 lg:gap-14">
          <div className="space-y-5 text-[15px] leading-relaxed">
            {question.context && <p className="whitespace-pre-line">{question.context}</p>}
            <p className="font-semibold">{question.prompt}</p>
          </div>
          <div>
            <p className="text-lg font-semibold">{question.kind === "single" ? "Select only one" : "Select all that apply"}</p>
            <div className="mt-4 space-y-3" role={question.kind === "single" ? "radiogroup" : "group"} aria-label="Answers">
              {question.options.map((option, i) => {
                const on = chosen.includes(i);
                return (
                  <button
                    key={i}
                    type="button"
                    role={question.kind === "single" ? "radio" : "checkbox"}
                    aria-checked={on}
                    onClick={() => choose(i)}
                    className={`flex w-full items-center gap-5 rounded-lg border px-5 py-5 text-left text-[15px] transition ${
                      on ? "border-ink bg-line-soft/60 ring-1 ring-ink" : "border-line hover:border-ink/40"
                    }`}
                  >
                    <span
                      aria-hidden="true"
                      className={`flex h-6 w-6 shrink-0 items-center justify-center border-2 ${question.kind === "single" ? "rounded-full" : "rounded-md"} ${
                        on ? "border-ink bg-ink" : "border-line"
                      }`}
                    >
                      {on && (question.kind === "single" ? <span className="h-2 w-2 rounded-full bg-white" /> : <span className="text-xs leading-none text-white">✓</span>)}
                    </span>
                    <span>{option}</span>
                  </button>
                );
              })}
            </div>
            {error && <p className="mt-4 rounded-lg bg-rose-50 px-4 py-3 text-sm text-rose-800">{error}</p>}
          </div>
        </div>
      </div>
    </Shell>
  );
}

function Shell({
  title,
  status,
  action,
  progress,
  children,
}: {
  title: string;
  status?: React.ReactNode;
  action?: React.ReactNode;
  progress?: number;
  children: React.ReactNode;
}) {
  return (
    <div className="site-light flex min-h-svh flex-col">
      <header className="border-b border-line bg-paper">
        <div className="flex items-center justify-between gap-4 px-4 py-3 sm:px-8">
          <div className="flex min-w-0 items-center gap-4">
            <span className="font-mono text-[22px] leading-none font-medium tracking-[-0.06em]">ctrl</span>
            <span className="hidden truncate text-sm text-ink-60 sm:inline">{title}</span>
          </div>
          <div className="flex items-center gap-5">
            {status}
            {action}
          </div>
        </div>
        {progress !== undefined && (
          <div className="h-1 bg-line-soft">
            <div className="h-full bg-ink transition-[width] duration-300" style={{ width: `${Math.round(progress * 100)}%` }} />
          </div>
        )}
      </header>
      <main className="flex-1">{children}</main>
    </div>
  );
}

function Centered({ heading, body, action }: { heading: string; body: string; action?: React.ReactNode }) {
  return (
    <div className="mx-auto flex max-w-lg flex-col items-center px-6 py-24 text-center">
      <h1 className="text-2xl font-medium tracking-[-0.02em]">{heading}</h1>
      <p className="mt-3 text-sm leading-relaxed text-ink-60">{body}</p>
      {action && <div className="mt-8">{action}</div>}
    </div>
  );
}
