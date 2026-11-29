import type { Metadata } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";
import type { ReactNode } from "react";

import { CandidateSummaryPanel } from "@/features/account/CandidateSummaryPanel";
import { OutcomeBadge, OutcomeDot } from "@/features/account/Outcome";
import { Nav } from "@/features/landing/components/Nav";
import { Eyebrow } from "@/features/landing/components/primitives";
import { Scorecard } from "@/features/live-interview/Scorecard";
import { ownedKitOrExit } from "@/lib/account/ownedKit";
import { createLinkToken } from "@/lib/assessment/server/link";
import { candidateDetail, type PartDetail } from "@/lib/kits/candidate";
import { kitMinutes } from "@/lib/kits/clock";
import { QUESTIONS_PASS_PERCENT } from "@/lib/kits/dashboard";
import { getKitRepository } from "@/lib/kits/repository";
import { DIFFICULTY_LABEL, TYPE_LABEL } from "@/lib/live-interview/setup/kitTypes";

export const dynamic = "force-dynamic";
export const metadata: Metadata = { title: "Candidate — CTRL", robots: { index: false } };

const when = (ms: number) => new Date(ms).toLocaleString("en-GB", { day: "numeric", month: "short", year: "numeric", hour: "2-digit", minute: "2-digit" });
const duration = (ms: number) => {
  const m = Math.round(ms / 60_000);
  return m < 60 ? `${m} min` : `${Math.floor(m / 60)} h ${m % 60} min`;
};

/** How long they've spent: to when they finished, or so far (up to their deadline). */
function timeUsed(row: { startedAt: number; finishedAt?: number; deadlineAt: number }) {
  return (row.finishedAt ?? Math.min(Date.now(), row.deadlineAt)) - row.startedAt;
}

function ratingWord(rating: number | null) {
  if (rating === null) return { word: "Not rated", tone: "text-ink-40" };
  if (rating >= 4.5) return { word: "Excellent", tone: "text-green-700" };
  if (rating >= 3.5) return { word: "Strong", tone: "text-green-700" };
  if (rating >= 2.5) return { word: "Mixed", tone: "text-amber-700" };
  if (rating >= 1.5) return { word: "Weak", tone: "text-rose-700" };
  return { word: "Poor", tone: "text-rose-700" };
}

function Bar({ value, total, good }: { value: number; total: number; good: boolean }) {
  return (
    <span className="block h-1.5 w-full overflow-hidden rounded-full bg-line-soft">
      <span className={`block h-full rounded-full ${good ? "bg-green-600" : "bg-rose-500"}`} style={{ width: `${total ? Math.round((value / total) * 100) : 0}%` }} />
    </span>
  );
}

function PartSection({ part, n, children }: { part: PartDetail; n: number; children: ReactNode }) {
  return (
    <section id={`part-${n}`} className="scroll-mt-24 border-t border-line pt-10">
      <div className="flex flex-wrap items-start justify-between gap-4">
        <div className="min-w-0">
          <p className="font-mono text-[11px] tracking-[0.16em] text-ink-40 uppercase">
            {String(n).padStart(2, "0")} · {TYPE_LABEL[part.stage.type]} · {DIFFICULTY_LABEL[part.stage.difficulty]} · {part.stage.minutes} min
          </p>
          <h2 className="mt-2 text-2xl font-medium tracking-[-0.02em]">{part.stage.title}</h2>
        </div>
        <div className="text-right">
          <OutcomeBadge outcome={part.result.outcome} />
          <p className="mt-1.5 text-sm font-medium">{part.result.headline}</p>
          {part.result.detail && <p className="text-xs text-ink-60">{part.result.detail}</p>}
        </div>
      </div>
      <div className="mt-6">{children}</div>
    </section>
  );
}

function NotYet({ children }: { children: ReactNode }) {
  return <p className="rounded-xl border border-dashed border-line px-5 py-6 text-sm text-ink-60">{children}</p>;
}

function QuestionsPart({ part }: { part: PartDetail }) {
  const q = part.questions;
  if (!q) return <NotYet>Not submitted yet.</NotYet>;
  const percent = Math.round((q.result.correct / Math.max(1, q.result.total)) * 100);
  const missed = q.marked.filter((m) => !m.right).length;
  return (
    <div className="space-y-8">
      <div className="grid gap-6 sm:grid-cols-[auto_minmax(0,1fr)] sm:items-start sm:gap-12">
        <div>
          <p className="text-4xl font-medium tracking-[-0.02em]">{percent}%</p>
          <p className="text-sm text-ink-60">{q.result.correct} of {q.result.total} right · pass mark {QUESTIONS_PASS_PERCENT}%</p>
          {q.result.timedOut && <p className="mt-1 text-sm text-amber-700">Ran out of time before finishing.</p>}
        </div>
        <ul className="space-y-3">
          {q.byCategory.map((g) => (
            <li key={g.category}>
              <div className="flex justify-between text-sm"><span>{g.category}</span><span className="text-ink-60">{g.correct} of {g.total}</span></div>
              <span className="mt-1.5 block"><Bar value={g.correct} total={g.total} good={g.correct / g.total >= QUESTIONS_PASS_PERCENT / 100} /></span>
            </li>
          ))}
        </ul>
      </div>
      <details className="group" open={missed > 0 && missed <= 10}>
        <summary className="cursor-pointer list-none text-sm font-medium">
          <span className="underline-offset-2 group-hover:underline">Every question and their answer</span>
          <span className="ml-2 text-ink-40">{missed} missed</span>
        </summary>
        <ol className="mt-4 border-t border-line">
          {q.marked.map((m, i) => (
            <li key={m.question.id} className="border-b border-line py-5">
              <div className="flex items-start gap-3">
                <span className="font-mono text-xs text-ink-40">{String(i + 1).padStart(2, "0")}</span>
                <div className="min-w-0 flex-1">
                  <div className="flex flex-wrap items-center gap-2">
                    {m.question.category && <span className="font-mono text-[10px] tracking-[0.14em] text-ink-40 uppercase">{m.question.category}</span>}
                    <span className={`rounded-full px-2 py-0.5 text-xs font-medium ${m.right ? "bg-green-50 text-green-800" : "bg-rose-50 text-rose-800"}`}>
                      {m.right ? "Right" : m.chosen.length ? "Missed" : "No answer"}
                    </span>
                  </div>
                  {m.question.context && <p className="mt-2 text-sm text-ink-60">{m.question.context}</p>}
                  <p className="mt-1 font-medium">{m.question.prompt}</p>
                  <ul className="mt-3 space-y-1.5 text-sm">
                    {m.question.options.map((option, j) => {
                      const correct = m.question.correct.includes(j);
                      const chosen = m.chosen.includes(j);
                      return (
                        <li
                          key={j}
                          className={`flex items-start gap-2 rounded-lg px-3 py-2 ${correct ? "bg-green-50" : chosen ? "bg-rose-50" : ""}`}
                        >
                          <span className={`w-4 shrink-0 font-medium ${correct ? "text-green-700" : chosen ? "text-rose-700" : "text-ink-40"}`} aria-hidden="true">
                            {correct ? "✓" : chosen ? "✕" : "·"}
                          </span>
                          <span className="min-w-0 flex-1">{option}</span>
                          {chosen && <span className="shrink-0 text-xs text-ink-60">Their answer</span>}
                          {correct && !chosen && <span className="shrink-0 text-xs text-green-800">Right answer</span>}
                        </li>
                      );
                    })}
                  </ul>
                </div>
              </div>
            </li>
          ))}
        </ol>
      </details>
    </div>
  );
}

function SimulationPart({ part }: { part: PartDetail }) {
  const challenges = part.simulation?.challenges ?? [];
  return (
    <ul className="border-t border-line">
      {challenges.map((c) => (
        <li key={c.id} className="grid gap-3 border-b border-line py-4 sm:grid-cols-[minmax(0,1fr)_10rem_8rem] sm:items-center">
          <span className="font-medium">{c.title}</span>
          {c.result ? (
            <>
              <span className="text-sm">
                <span className="block text-ink-60">Score {c.result.overallScore} / 100 (pass {c.result.passingScore})</span>
                <span className="mt-1.5 block"><Bar value={c.result.overallScore} total={100} good={c.result.passed} /></span>
              </span>
              <span className="text-sm sm:text-right">
                <span className={`font-medium ${c.result.passed ? "text-green-700" : "text-rose-700"}`}>{c.result.passed ? "Passed" : "Didn't pass"}</span>
                <span className="block text-xs text-ink-60">{c.result.scenariosPassed} of {c.result.scenarioCount} test runs</span>
              </span>
            </>
          ) : (
            <span className="text-sm text-ink-40 sm:col-span-2">Not submitted</span>
          )}
        </li>
      ))}
    </ul>
  );
}

function CodebasePart({ part }: { part: PartDetail }) {
  const session = part.codebase?.session;
  if (!session) return <NotYet>Not started yet.</NotYet>;
  const tests = session.hiddenTestResult;
  const reviewHref = `/review/${createLinkToken("review", part.stage.refId)}/${session.id}`;
  return (
    <div className="grid gap-6 sm:grid-cols-3">
      <div>
        <p className="text-xs text-ink-40">Status</p>
        <p className="mt-1 font-medium">{session.status === "submitted" ? `Submitted${session.late ? " late" : ""}` : "Still working"}</p>
        {session.submittedAt && <p className="text-sm text-ink-60">after {duration(session.submittedAt - session.startedAt)}</p>}
      </div>
      <div>
        <p className="text-xs text-ink-40">Hidden tests</p>
        {tests?.total ? (
          <>
            <p className="mt-1 font-medium">{tests.passed ?? 0} of {tests.total} passed</p>
            <span className="mt-2 block max-w-48"><Bar value={tests.passed ?? 0} total={tests.total} good={(tests.passed ?? 0) === tests.total} /></span>
          </>
        ) : (
          <p className="mt-1 text-sm text-ink-60">{tests?.detail ?? "Run when they submit."}</p>
        )}
      </div>
      <div>
        <p className="text-xs text-ink-40">Your decision</p>
        <p className="mt-1 font-medium">{session.review?.recommendation ? { advance: "Advance", hold: "Hold", reject: "Reject" }[session.review.recommendation] : "Not reviewed yet"}</p>
        {session.review?.notes && <p className="mt-1 text-sm text-ink-60">{session.review.notes}</p>}
      </div>
      <Link href={reviewHref} className="inline-flex w-fit rounded-full bg-ink px-5 py-2.5 text-sm font-medium text-white transition hover:bg-ink/85 sm:col-span-3">
        Open the code review →
      </Link>
    </div>
  );
}

function LivePart({ part }: { part: PartDetail }) {
  const live = part.live;
  if (!live) return <NotYet>Not started yet.</NotYet>;
  const { session } = live;
  if (session.status === "in_progress") return <NotYet>The call is still going.</NotYet>;
  const total = live.criteria.reduce((sum, c) => sum + c.points, 0);
  const earned = live.criteria.reduce((sum, c) => sum + (c.earned ?? 0), 0);
  return (
    <div className="space-y-10">
      <div>
        <div className="flex flex-wrap items-baseline justify-between gap-3">
          <h3 className="text-lg font-medium">By criterion</h3>
          <p className="text-sm text-ink-60">
            <span className="font-medium text-ink">{earned} of {total} points</span>
            {session.endedAt && ` · call lasted ${duration(session.endedAt - session.startedAt)}`}
          </p>
        </div>
        <ul className="mt-3 border-t border-line">
          {live.criteria.map((c) => {
            const r = ratingWord(c.rating);
            return (
              <li key={c.name} className="grid gap-2 border-b border-line py-3.5 sm:grid-cols-[minmax(0,1fr)_12rem_7rem] sm:items-center">
                <span className="font-medium">{c.name}</span>
                <span className="block"><Bar value={c.earned ?? 0} total={c.points} good={(c.rating ?? 0) >= 3.5} /></span>
                <span className="text-sm sm:text-right">
                  <span className={`font-medium ${r.tone}`}>{r.word}</span>
                  <span className="block text-xs text-ink-60">{c.earned ?? "–"} of {c.points} pts</span>
                </span>
              </li>
            );
          })}
        </ul>
      </div>
      {session.report ? (
        <Scorecard report={session.report} competencies={live.competencies} transcript={session.transcript} flags={session.flags} camera={session.camera} />
      ) : (
        <NotYet>Scoring didn&apos;t finish for this call. The transcript is saved; open the full review to score it again.</NotYet>
      )}
      <Link href={`/live/review/${createLinkToken("live-review", part.stage.refId)}/${session.id}`} className="inline-flex text-sm font-medium underline-offset-2 hover:underline">
        Open the full call review →
      </Link>
    </div>
  );
}

/** One candidate's whole interview: overview, written summary, and every part in detail. */
export default async function CandidatePage({ params }: { params: Promise<{ kitId: string; attemptId: string }> }) {
  const { kitId, attemptId } = await params;
  const kit = await ownedKitOrExit(kitId, `/dashboard/interviews/${kitId}/candidates/${attemptId}`);
  const attempt = await getKitRepository().getAttempt(attemptId).catch(() => undefined);
  if (!attempt || attempt.kitId !== kit.id) notFound();
  const detail = await candidateDetail(kit, attempt);
  const { row } = detail;
  const used = timeUsed(row);
  const gutter = "px-5 sm:px-10 lg:px-16 2xl:px-22";

  return (
    <div className="site-light min-h-screen">
      <Nav />
      <main className={`border-t border-line pt-10 pb-24 ${gutter}`}>
        <Link href={`/dashboard/interviews/${kit.id}`} className="text-sm text-ink-60 hover:text-ink">← {kit.title}</Link>

        <div className="mt-6 flex flex-wrap items-end justify-between gap-6">
          <div className="min-w-0">
            <Eyebrow>Candidate</Eyebrow>
            <h1 className="mt-3 text-3xl font-medium tracking-[-0.03em] sm:text-4xl">{row.name}</h1>
            <p className="mt-1 text-base text-ink-60">{row.email}</p>
          </div>
          <OutcomeBadge outcome={row.outcome} />
        </div>

        <dl className="mt-8 grid grid-cols-2 border-y border-line sm:grid-cols-4">
          {[
            { label: "Started", value: when(row.startedAt) },
            { label: row.timedOut ? "Time ran out" : "Finished", value: row.finishedAt ? when(row.finishedAt) : "Not yet" },
            { label: "Time used", value: `${duration(Math.max(0, used))} of ${kitMinutes(kit)} min` },
            { label: "Parts done", value: `${row.parts.filter((p) => p.status !== "not_started" && p.outcome !== "pending").length} of ${row.parts.length}` },
          ].map((s, i) => (
            <div key={s.label} className={`py-5 ${i % 2 ? "pl-5" : ""} sm:pl-5 sm:first:pl-0 sm:border-l sm:border-line sm:first:border-l-0`}>
              <dt className="text-xs text-ink-40">{s.label}</dt>
              <dd className="mt-1 font-medium">{s.value}</dd>
            </div>
          ))}
        </dl>

        {/* Overview of every part */}
        <ol className="mt-8 grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
          {detail.parts.map((part, i) => (
            <li key={part.stage.refId}>
              <a href={`#part-${i + 1}`} className="block h-full rounded-xl border border-line bg-white p-4 transition hover:border-ink/30">
                <p className="text-xs text-ink-40">{TYPE_LABEL[part.stage.type]}</p>
                <p className="mt-1 truncate font-medium">{part.stage.title}</p>
                <p className="mt-2 flex items-center gap-1.5 text-sm"><OutcomeDot outcome={part.result.outcome} /> {part.result.headline}</p>
                {part.result.detail && <p className="mt-0.5 text-xs text-ink-60">{part.result.detail}</p>}
              </a>
            </li>
          ))}
        </ol>

        <div className="mt-10">
          <CandidateSummaryPanel kitId={kit.id} attemptId={attempt.id} initial={attempt.summary} ready={Boolean(row.finishedAt)} />
        </div>

        <div className="mt-14 space-y-14">
          {detail.parts.map((part, i) => (
            <PartSection key={part.stage.refId} part={part} n={i + 1}>
              {part.stage.type === "questions" ? (
                <QuestionsPart part={part} />
              ) : part.stage.type === "simulation" ? (
                <SimulationPart part={part} />
              ) : part.stage.type === "codebase" ? (
                <CodebasePart part={part} />
              ) : (
                <LivePart part={part} />
              )}
            </PartSection>
          ))}
        </div>
      </main>
    </div>
  );
}
