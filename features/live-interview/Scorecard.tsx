import type { ReactNode } from "react";

import type { CameraSummary, Competency, ConcernLevel, IntegrityFlag, ScoreReport, ScorerResult, TranscriptTurn } from "@/lib/live-interview/types";
import { verdict } from "@/lib/live-interview/verdict";

/*
 * Written for recruiters and hiring managers: words first, numbers second. Each skill
 * says what was looked for, how the candidate did, and the candidate's own words.
 */

const SCORER_LABEL: Record<ScorerResult["scorer"], string> = { claude: "Reviewer A", gemini: "Reviewer B" };

const RATING: Record<number, { label: string; style: string }> = {
  5: { label: "Exceptional", style: "bg-green-100 text-green-900 dark:bg-green-950 dark:text-green-200" },
  4: { label: "Strong", style: "bg-green-50 text-green-800 dark:bg-green-950/60 dark:text-green-300" },
  3: { label: "Meets the bar", style: "bg-sky-50 text-sky-800 dark:bg-sky-950 dark:text-sky-300" },
  2: { label: "Below the bar", style: "bg-amber-50 text-amber-800 dark:bg-amber-950 dark:text-amber-300" },
  1: { label: "Well below the bar", style: "bg-rose-50 text-rose-800 dark:bg-rose-950 dark:text-rose-300" },
  0: { label: "Not enough evidence", style: "bg-line-soft text-ink-60 dark:bg-zinc-800 dark:text-zinc-400" },
};

const RECOMMENDATION: Record<string, string> = {
  advance: "move to the next round",
  hold: "hold: needs a closer look",
  reject: "not move forward",
};

function rating(score: number | null | undefined) {
  return RATING[score ? Math.round(score) : 0];
}

function importance(weight: number) {
  if (weight >= 4) return "Critical";
  if (weight === 3) return "High";
  if (weight === 2) return "Medium";
  return "Low";
}

function RatingChip({ score }: { score: number | null | undefined }) {
  const r = rating(score);
  return <span className={`inline-block rounded-full px-2.5 py-0.5 text-xs font-medium ${r.style}`}>{r.label}</span>;
}

/** Strengths and concerns from both reviewers, merged, with who raised each. */
function StrengthsAndConcerns({ results }: { results: ScorerResult[] }) {
  const merge = (key: "strengths" | "concerns") =>
    results.flatMap((r) => r[key].map((text) => ({ text, by: SCORER_LABEL[r.scorer] })));
  const strengths = merge("strengths");
  const concerns = merge("concerns");
  if (!strengths.length && !concerns.length) return null;
  const list = (items: { text: string; by: string }[], mark: string, markStyle: string) => (
    <ul className="mt-1 space-y-1.5">
      {items.length === 0 ? (
        <li className="text-ink-40">None noted</li>
      ) : (
        items.map((item, i) => (
          <li key={i} className="flex gap-2 text-ink-60 dark:text-zinc-300">
            <span className={`shrink-0 font-medium ${markStyle}`} aria-hidden="true">{mark}</span>
            <span>
              {item.text} <span className="text-xs text-ink-40">({item.by})</span>
            </span>
          </li>
        ))
      )}
    </ul>
  );
  return (
    <div className="mt-5 grid gap-4 text-sm sm:grid-cols-2">
      <div>
        <h3 className="font-medium text-ink dark:text-zinc-100">Strengths</h3>
        {list(strengths, "+", "text-green-700 dark:text-green-400")}
      </div>
      <div>
        <h3 className="font-medium text-ink dark:text-zinc-100">Concerns</h3>
        {list(concerns, "!", "text-amber-700 dark:text-amber-400")}
      </div>
    </div>
  );
}

const CONCERN: Record<ConcernLevel, { label: string; style: string }> = {
  none: { label: "No concerns", style: "bg-green-50 text-green-800 dark:bg-green-950/60 dark:text-green-300" },
  low: { label: "Minor, likely innocent", style: "bg-sky-50 text-sky-800 dark:bg-sky-950 dark:text-sky-300" },
  medium: { label: "Worth a closer look", style: "bg-amber-50 text-amber-800 dark:bg-amber-950 dark:text-amber-300" },
  high: { label: "Strong signals: review carefully", style: "bg-rose-50 text-rose-800 dark:bg-rose-950 dark:text-rose-300" },
};
const CONCERN_ORDER: ConcernLevel[] = ["none", "low", "medium", "high"];

const FLAG_LABEL: Record<IntegrityFlag["kind"], string> = {
  long_pause: "Long pause",
  other_voice: "Another voice",
  reading: "Sounded read aloud",
  typing: "Typing sounds",
  coached: "Sudden change, as if prompted",
  other: "Noticed",
  looked_away: "Looked away while answering",
  repeated_glances: "Repeated glances off screen",
  reading_pattern: "Eyes moved as if reading",
  no_face: "Out of camera view",
  multiple_faces: "Second person in view",
  phone_or_notes: "Phone or notes seen",
};

function clockTime(ms: number) {
  return `${Math.floor(ms / 60_000)}:${String(Math.floor((ms % 60_000) / 1000)).padStart(2, "0")}`;
}

/** What face tracking measured, in plain words. */
function CameraFacts({ camera }: { camera?: CameraSummary }) {
  if (!camera) {
    return <p className="mt-4 text-sm text-ink-40">Camera: not used for this call.</p>;
  }
  const pct = (x: number) => `${Math.round(x * 100)}%`;
  const glanceText =
    Object.entries(camera.glances)
      .filter(([, n]) => n)
      .map(([dir, n]) => `${n}× ${dir}`)
      .join(", ") || "none";
  const facts: [string, string][] = [
    ["Looking at the screen while answering", pct(1 - camera.lookingAwayWhileAnswering)],
    ["Longest look away", `${camera.longestLookAwaySeconds} s`],
    ["Glances away (1 s or more)", glanceText],
    ["Face in view", pct(camera.faceVisible)],
    ["Second person in view", camera.multipleFacesSeconds ? `${camera.multipleFacesSeconds} s` : "never"],
    ["Eye movement like reading", camera.readingEpisodes ? `${camera.readingEpisodes} time${camera.readingEpisodes === 1 ? "" : "s"}` : "not seen"],
  ];
  return (
    <div className="mt-4 text-sm">
      <h3 className="font-medium text-ink dark:text-zinc-100">Camera</h3>
      <dl className="mt-1 grid gap-x-6 gap-y-1 sm:grid-cols-2">
        {facts.map(([label, value]) => (
          <div key={label} className="flex justify-between gap-3 border-b border-line/60 py-1 dark:border-zinc-800">
            <dt className="text-ink-60 dark:text-zinc-400">{label}</dt>
            <dd className="font-medium text-ink dark:text-zinc-100">{value}</dd>
          </div>
        ))}
      </dl>
      <p className="mt-1 text-xs text-ink-40">Measured in the candidate&apos;s browser. No video was recorded or stored.</p>
    </div>
  );
}

/** "Is this their own work?": timing facts, what the interviewer noticed, and each reviewer's view. */
function IntegrityPanel({
  results,
  transcript,
  flags,
  camera,
}: {
  results: ScorerResult[];
  transcript?: TranscriptTurn[];
  flags: IntegrityFlag[];
  camera?: CameraSummary;
}) {
  const assessed = results.filter((r) => r.integrity);
  const level = assessed.reduce<ConcernLevel>(
    (worst, r) => (CONCERN_ORDER.indexOf(r.integrity!.level) > CONCERN_ORDER.indexOf(worst) ? r.integrity!.level : worst),
    "none",
  );
  const delays = (transcript ?? []).filter((t) => t.speaker === "candidate" && t.delayMs !== undefined).map((t) => t.delayMs!);
  const pauses = flags.filter((f) => f.kind === "long_pause");
  const noticed = flags.filter((f) => f.source !== "timing" || f.kind !== "long_pause");
  if (!assessed.length && !delays.length && !flags.length && !camera) return null;

  return (
    <section className="rounded-card border border-line bg-paper p-6 dark:border-zinc-800 dark:bg-zinc-900">
      <div className="flex flex-wrap items-center gap-3">
        <h2 className="text-xl font-medium text-ink dark:text-zinc-100">Is this their own work?</h2>
        {assessed.length > 0 && (
          <span className={`rounded-full px-2.5 py-0.5 text-xs font-medium ${CONCERN[level].style}`}>{CONCERN[level].label}</span>
        )}
      </div>
      <p className="mt-1 text-sm text-ink-60 dark:text-zinc-400">
        Signals to check, not proof. Nerves, a second language, thinking time or a poor connection can look similar, so listen to the
        moments below or ask a follow-up before drawing conclusions. This doesn&apos;t affect the skill ratings.
      </p>

      {delays.length > 0 && (
        <dl className="mt-4 grid grid-cols-3 gap-3 text-sm">
          <div>
            <dt className="text-ink-40">Typical time to start answering</dt>
            <dd className="mt-0.5 text-lg font-medium text-ink dark:text-zinc-100">
              {Math.round([...delays].sort((a, b) => a - b)[Math.floor(delays.length / 2)] / 1000)} s
            </dd>
          </div>
          <div>
            <dt className="text-ink-40">Longest wait before an answer</dt>
            <dd className="mt-0.5 text-lg font-medium text-ink dark:text-zinc-100">{Math.round(Math.max(...delays) / 1000)} s</dd>
          </div>
          <div>
            <dt className="text-ink-40">Unanswered check-ins</dt>
            <dd className="mt-0.5 text-lg font-medium text-ink dark:text-zinc-100">{pauses.length}</dd>
          </div>
        </dl>
      )}

      <CameraFacts camera={camera} />

      {(pauses.length > 0 || noticed.length > 0) && (
        <div className="mt-4 text-sm">
          <h3 className="font-medium text-ink dark:text-zinc-100">Moments flagged during the call</h3>
          <ul className="mt-1 space-y-1 text-ink-60 dark:text-zinc-300">
            {[...pauses, ...noticed]
              .sort((a, b) => a.at - b.at)
              .map((f, i) => (
                <li key={i}>
                  <span className="font-mono text-xs text-ink-40">{clockTime(f.at)}</span>{" "}
                  <span className="font-medium text-ink dark:text-zinc-100">{FLAG_LABEL[f.kind]}:</span> {f.detail}
                  {f.source === "interviewer" && <span className="text-xs text-ink-40"> (noticed by the interviewer)</span>}
                  {f.source === "camera" && <span className="text-xs text-ink-40"> (camera)</span>}
                </li>
              ))}
          </ul>
        </div>
      )}

      {assessed.length > 0 && (
        <div className="mt-4 grid gap-3 md:grid-cols-2">
          {assessed.map((r) => (
            <div key={r.scorer} className="rounded-md bg-line-soft/60 p-3 text-sm dark:bg-zinc-800/50">
              <p className="flex items-center justify-between gap-2">
                <span className="font-medium text-ink dark:text-zinc-100">{SCORER_LABEL[r.scorer]}</span>
                <span className={`rounded-full px-2 py-0.5 text-xs ${CONCERN[r.integrity!.level].style}`}>{CONCERN[r.integrity!.level].label}</span>
              </p>
              <p className="mt-2 text-ink-60 dark:text-zinc-300">{r.integrity!.summary}</p>
              {r.integrity!.signals.map((e, i) => (
                <blockquote key={i} className="mt-2 border-l-2 border-amber-400 pl-3">
                  <p className="text-ink dark:text-zinc-100">&ldquo;{e.quote}&rdquo;</p>
                  {e.explanation && <p className="mt-0.5 text-xs text-ink-40">{e.explanation}</p>}
                </blockquote>
              ))}
            </div>
          ))}
        </div>
      )}
    </section>
  );
}

interface Props {
  report: ScoreReport;
  competencies: Competency[];
  transcript?: TranscriptTurn[];
  /** Pauses and things the interviewer or camera noticed during the call. */
  flags?: IntegrityFlag[];
  camera?: CameraSummary;
  /** Extra controls in the summary (e.g. "Score again"). */
  actions?: ReactNode;
}

export function Scorecard({ report, competencies, transcript, flags = [], camera, actions }: Props) {
  const working = report.results.filter((r) => r.status === "ok");
  const failed = report.results.filter((r) => r.status === "error");
  const rated = report.combined.filter((c) => c.average !== null);
  const bothRated = report.combined.filter((c) => Object.values(c.scores).filter((s) => s && s > 0).length >= 2);
  const agreed = bothRated.filter((c) => !c.disagreement).length;
  const v = verdict(report.overall);

  return (
    <div className="space-y-6">
      {/* Summary */}
      <section className="rounded-card border border-line bg-paper p-6 dark:border-zinc-800 dark:bg-zinc-900">
        <p className="font-mono text-[11px] uppercase tracking-[0.16em] text-ink-40">Summary</p>
        {working.length === 0 ? (
          <>
            <h2 className="mt-2 text-2xl font-medium text-ink dark:text-zinc-50">Scoring didn&apos;t complete</h2>
            <p className="mt-2 text-ink-60 dark:text-zinc-400">The transcript is saved. Try scoring again in a minute.</p>
          </>
        ) : (
          <>
            <h2 className="mt-2 text-2xl font-medium text-ink dark:text-zinc-50">{v.headline}</h2>
            <p className="mt-1 text-ink-60 dark:text-zinc-400">{v.detail}</p>
            <ul className="mt-4 space-y-1 text-sm text-ink dark:text-zinc-200">
              {working.map((r) =>
                r.recommendation ? (
                  <li key={r.scorer}>
                    <span className="font-medium">{SCORER_LABEL[r.scorer]}</span> suggests the candidate should {RECOMMENDATION[r.recommendation]}.
                  </li>
                ) : null,
              )}
              {bothRated.length > 0 && (
                <li className="text-ink-60 dark:text-zinc-400">
                  The two AI reviewers agreed on {agreed} of {bothRated.length} skill{bothRated.length === 1 ? "" : "s"}
                  {agreed < bothRated.length ? "; the others are marked below." : "."}
                </li>
              )}
            </ul>

            <div className="mt-5 space-y-3">
              {working.map((r) =>
                r.summary ? (
                  <p key={r.scorer} className="text-[15px] leading-relaxed text-ink dark:text-zinc-200">
                    <span className="font-medium">{SCORER_LABEL[r.scorer]}&apos;s summary: </span>
                    {r.summary}
                  </p>
                ) : null,
              )}
            </div>

            <div className="mt-5">
              <h3 className="text-sm font-medium text-ink dark:text-zinc-100">Why this result</h3>
              <ul className="mt-2 space-y-2 text-sm">
                {[...competencies]
                  .sort((a, b) => b.weight - a.weight)
                  .map((competency) => {
                    const row = report.combined.find((c) => c.competencyId === competency.id);
                    // The reason comes from a reviewer that found evidence, preferring the one closest to the combined rating.
                    const reasons = working
                      .map((r) => r.competencies.find((c) => c.competencyId === competency.id))
                      .filter((c): c is NonNullable<typeof c> => !!c && c.score > 0)
                      .sort((a, b) => Math.abs(a.score - (row?.average ?? 0)) - Math.abs(b.score - (row?.average ?? 0)));
                    return (
                      <li key={competency.id} className="flex flex-col gap-1 sm:flex-row sm:items-start sm:gap-3">
                        <span className="shrink-0 sm:w-40"><RatingChip score={row?.average} /></span>
                        <span className="text-ink-60 dark:text-zinc-300">
                          <span className="font-medium text-ink dark:text-zinc-100">{competency.name}: </span>
                          {reasons[0]?.rationale ?? "The conversation didn't cover this enough to judge it."}
                        </span>
                      </li>
                    );
                  })}
              </ul>
            </div>

            <StrengthsAndConcerns results={working} />
          </>
        )}
        {failed.map((r) => (
          <p key={r.scorer} className="mt-3 rounded-md bg-amber-50 p-3 text-sm text-amber-900 dark:bg-amber-950 dark:text-amber-200">
            {SCORER_LABEL[r.scorer]} could not score this call: {r.error}
          </p>
        ))}
        {actions && <div className="mt-4">{actions}</div>}

        <details className="mt-5 text-sm text-ink-60 dark:text-zinc-400">
          <summary className="cursor-pointer font-medium text-ink dark:text-zinc-200">How was this scored?</summary>
          <div className="mt-2 space-y-2 leading-relaxed">
            <p>
              The hiring team chose {competencies.length} skills for this role, listed below with what a strong answer sounds like.
              After the call, two independent AI reviewers each read the full transcript separately and rated the candidate
              on each skill, from &ldquo;Well below the bar&rdquo; to &ldquo;Exceptional&rdquo;.
            </p>
            <p>
              Every rating has to quote what the candidate actually said. Quotes are checked against the transcript, and a rating
              without a real quote becomes &ldquo;Not enough evidence&rdquo;. The summary weighs skills by the importance the hiring team set.
            </p>
            <p>This is input for your decision, not the decision itself.</p>
          </div>
        </details>
      </section>

      <IntegrityPanel results={working} transcript={transcript} flags={flags} camera={camera} />

      {/* One card per skill */}
      <section className="space-y-3">
        <h2 className="text-xl font-medium text-ink dark:text-zinc-100">Skill by skill</h2>
        {competencies.map((competency) => {
          const row = report.combined.find((c) => c.competencyId === competency.id);
          const perScorer = working
            .map((r) => ({ result: r, score: r.competencies.find((c) => c.competencyId === competency.id) }))
            .filter((x) => x.score);
          return (
            <article key={competency.id} className="rounded-card border border-line bg-paper p-5 dark:border-zinc-800 dark:bg-zinc-900">
              <header className="flex flex-wrap items-center gap-x-3 gap-y-2">
                <h3 className="text-lg font-medium text-ink dark:text-zinc-100">{competency.name}</h3>
                <span className="text-xs text-ink-40">{importance(competency.weight)} importance</span>
                <span className="ml-auto flex items-center gap-2">
                  {row?.disagreement && (
                    <span className="rounded-full bg-amber-100 px-2.5 py-0.5 text-xs text-amber-900 dark:bg-amber-950 dark:text-amber-300">
                      Reviewers disagree: worth a closer look
                    </span>
                  )}
                  <RatingChip score={row?.average} />
                </span>
              </header>

              {competency.lookFor.length > 0 && (
                <div className="mt-3 text-sm">
                  <p className="text-ink-40">What a strong answer includes:</p>
                  <ul className="mt-1 list-disc space-y-0.5 pl-5 text-ink-60 dark:text-zinc-400">
                    {competency.lookFor.map((item, i) => <li key={i}>{item}</li>)}
                  </ul>
                </div>
              )}

              {perScorer.length > 0 && (
                <div className="mt-4 grid gap-3 md:grid-cols-2">
                  {perScorer.map(({ result, score }) => (
                    <div key={result.scorer} className="rounded-md bg-line-soft/60 p-3 text-sm dark:bg-zinc-800/50">
                      <p className="flex items-center justify-between gap-2">
                        <span className="font-medium text-ink dark:text-zinc-100">{SCORER_LABEL[result.scorer]}</span>
                        <RatingChip score={score!.score} />
                      </p>
                      <p className="mt-2 text-ink-60 dark:text-zinc-300">{score!.rationale}</p>
                      {score!.evidence.map((e, i) => (
                        <blockquote key={i} className="mt-2 border-l-2 border-signal pl-3">
                          <p className="text-ink dark:text-zinc-100">&ldquo;{e.quote}&rdquo;</p>
                          {e.explanation && <p className="mt-0.5 text-xs text-ink-40">{e.explanation}</p>}
                        </blockquote>
                      ))}
                    </div>
                  ))}
                </div>
              )}
            </article>
          );
        })}
        {rated.length === 0 && working.length > 0 && (
          <p className="text-sm text-ink-60">Neither reviewer found enough in the conversation to rate a skill.</p>
        )}
      </section>

      {transcript && (
        <details className="rounded-card border border-line bg-paper p-5 dark:border-zinc-800 dark:bg-zinc-900">
          <summary className="cursor-pointer text-lg font-medium text-ink dark:text-zinc-100">Full transcript</summary>
          <ol className="mt-3 space-y-2 text-sm">
            {transcript.map((turn, i) => (
              <li key={i} className={turn.speaker === "candidate" ? "text-ink dark:text-zinc-100" : "text-ink-60 dark:text-zinc-400"}>
                <span className="font-medium">{turn.speaker === "candidate" ? "Candidate" : "Interviewer"}:</span> {turn.text}
              </li>
            ))}
          </ol>
        </details>
      )}
    </div>
  );
}
