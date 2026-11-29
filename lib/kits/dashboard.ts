import type { Session } from "@/lib/assessment/types";
import type { InterviewKit, KitAttempt, KitStage, KitStageType } from "@/lib/live-interview/setup/kitTypes";
import type { LiveSession } from "@/lib/live-interview/types";
import { verdict } from "@/lib/live-interview/verdict";

import { DEADLINE_GRACE_MS, deadlineOf } from "./clock";

/**
 * What the dashboard shows for each candidate on each part of a kit, in plain
 * words, with points where the hiring team set them.
 */
export type PartStatus = "not_started" | "in_progress" | "done" | "needs_attention";
/** Where a candidate stands: on one part, or across the whole interview. */
export type Outcome = "passed" | "failed" | "review" | "pending";

export const OUTCOME_LABEL: Record<Outcome, string> = {
  passed: "Passed",
  failed: "Didn't pass",
  review: "Needs your review",
  pending: "In progress",
};

export interface PartResult {
  type: KitStageType;
  title: string;
  status: PartStatus;
  outcome: Outcome;
  /** e.g. "Strong candidate", "Passed 2 of 2 challenges", "Submitted". */
  headline: string;
  /** e.g. "38 of 45 points", "Hidden tests: 7 of 8 passed". */
  detail?: string;
  /** Points earned and available (live interviews). */
  points?: { earned: number; available: number };
  /** Where to see the full result. Built by the page (links need signed tokens). */
  sessionId?: string;
}

export interface CandidateRow {
  attemptId: string;
  name: string;
  email: string;
  startedAt: number;
  finishedAt?: number;
  /** True when their time ran out before they pressed Finish. */
  timedOut: boolean;
  deadlineAt: number;
  parts: PartResult[];
  outcome: Outcome;
}

/** Across every part: still taking it is pending; then any fail fails; anything unfinished or unsure needs review. */
export function overallOutcome(parts: PartResult[], finished: boolean): Outcome {
  // Still taking it: don't call it before they're done.
  if (!finished && parts.some((p) => p.outcome === "pending")) return "pending";
  if (parts.some((p) => p.outcome === "failed")) return "failed";
  if (parts.some((p) => p.outcome === "pending")) return finished ? "review" : "pending";
  if (parts.some((p) => p.outcome === "review")) return "review";
  return "passed";
}

/** Sessions for each stage, keyed by the stage's refId. */
export interface StageSessions {
  live: Map<string, LiveSession[]>;
  codebase: Map<string, Session[]>;
}

const sameEmail = (a: string, b: string) => a.trim().toLowerCase() === b.trim().toLowerCase();
const latest = <T extends { startedAt: number }>(items: T[]) => items.sort((a, b) => b.startedAt - a.startedAt)[0];

/** The candidate's session for a part: tied to their attempt, or (older sessions) matched by email. */
export function sessionFor<T extends { startedAt: number; attemptId?: string; candidate: { email: string } }>(sessions: T[], attempt: KitAttempt): T | undefined {
  return sessions.find((s) => s.attemptId === attempt.id) ?? latest(sessions.filter((s) => !s.attemptId && sameEmail(s.candidate.email, attempt.candidateEmail)));
}

/** Points earned in a live interview: each trait's 1–5 combined score as a share of its points. */
export function livePoints(stage: KitStage, session: LiveSession): { earned: number; available: number } | undefined {
  const grading = session.grading ?? stage.grading;
  if (!grading?.length || !session.report) return undefined;
  const available = grading.reduce((sum, g) => sum + g.points, 0);
  const earned = grading.reduce((sum, g, i) => {
    const combined = session.report!.combined.find((c) => c.competencyId === `c${i + 1}`);
    return sum + (combined?.average ? (combined.average / 5) * g.points : 0);
  }, 0);
  return { earned: Math.round(earned), available };
}

/** Share of multiple-choice answers needed to pass. */
export const QUESTIONS_PASS_PERCENT = 60;

function questionsPart(stage: KitStage, attempt: KitAttempt): PartResult {
  const base = { type: stage.type, title: stage.title };
  const result = (attempt.questionResults ?? []).find((r) => r.stageRefId === stage.refId);
  if (!result) return { ...base, status: "not_started", outcome: "pending", headline: "Not submitted yet" };
  const percent = Math.round((result.correct / Math.max(1, result.total)) * 100);
  return {
    ...base,
    status: percent >= 50 ? "done" : "needs_attention",
    outcome: percent >= QUESTIONS_PASS_PERCENT ? "passed" : "failed",
    headline: `${result.correct} of ${result.total} correct`,
    detail: `${percent}%${result.timedOut ? " · ran out of time" : ""}`,
  };
}

function simulationPart(stage: KitStage, attempt: KitAttempt): PartResult {
  const ids = stage.challengeIds ?? [];
  const results = attempt.simulationResults.filter((r) => ids.includes(r.challengeId));
  const base = { type: stage.type, title: stage.title };
  if (results.length === 0) return { ...base, status: "not_started", outcome: "pending", headline: "Not submitted yet" };
  const passed = results.filter((r) => r.passed).length;
  const average = Math.round(results.reduce((sum, r) => sum + r.overallScore, 0) / results.length);
  return {
    ...base,
    status: results.length < ids.length ? "in_progress" : passed === ids.length ? "done" : "needs_attention",
    outcome: results.length < ids.length ? "pending" : passed === ids.length ? "passed" : "failed",
    headline: `Passed ${passed} of ${ids.length} ${ids.length === 1 ? "challenge" : "challenges"}`,
    detail: `Average score ${average} out of 100${results.length < ids.length ? ` · ${ids.length - results.length} not submitted` : ""}`,
  };
}

function codebasePart(stage: KitStage, attempt: KitAttempt, sessions: Session[]): PartResult {
  const base = { type: stage.type, title: stage.title };
  const session = sessionFor(sessions, attempt);
  if (!session) return { ...base, status: "not_started", outcome: "pending", headline: "Not started" };
  if (session.status === "in_progress") return { ...base, status: "in_progress", outcome: "pending", headline: "Working on it", sessionId: session.id };
  const tests = session.hiddenTestResult;
  const testLine = tests?.total ? `Tests: ${tests.passed ?? 0} of ${tests.total} passed` : undefined;
  const review = session.review?.recommendation;
  return {
    ...base,
    status: tests?.status === "failed" || review === "reject" ? "needs_attention" : "done",
    outcome: review === "advance" ? "passed" : review === "reject" ? "failed" : "review",
    headline: review === "advance" ? "You marked: advance" : review === "hold" ? "You marked: hold" : review === "reject" ? "You marked: reject" : "Submitted, ready to review",
    detail: [testLine, session.late ? "Submitted late" : undefined].filter(Boolean).join(" · ") || undefined,
    sessionId: session.id,
  };
}

/** Strong or good passes, below the bar fails, mixed or unclear goes to the team. */
function liveOutcome(overall: number | null): Outcome {
  if (overall === null) return "review";
  if (overall >= 3.5) return "passed";
  if (overall < 2.75) return "failed";
  return "review";
}

function livePart(stage: KitStage, attempt: KitAttempt, sessions: LiveSession[]): PartResult {
  const base = { type: stage.type, title: stage.title };
  const session = sessionFor(sessions, attempt);
  if (!session) return { ...base, status: "not_started", outcome: "pending", headline: "Not started" };
  if (session.status === "in_progress") return { ...base, status: "in_progress", outcome: "pending", headline: "In the call", sessionId: session.id };
  if (session.status === "ended" || !session.report) {
    return { ...base, status: "needs_attention", outcome: "review", headline: "Call ended, scoring failed", detail: "Open it to rescore.", sessionId: session.id };
  }
  const points = livePoints(stage, session);
  return {
    ...base,
    status: "done",
    outcome: liveOutcome(session.report.overall),
    headline: verdict(session.report.overall).headline,
    detail: points ? `${points.earned} of ${points.available} points` : undefined,
    points,
    sessionId: session.id,
  };
}

export function candidateRows(kit: InterviewKit, attempts: KitAttempt[], sessions: StageSessions, now = Date.now()): CandidateRow[] {
  return attempts
    .slice()
    .sort((a, b) => b.startedAt - a.startedAt)
    .map((attempt) => {
      const parts = kit.stages.map((stage) =>
        stage.type === "questions"
          ? questionsPart(stage, attempt)
          : stage.type === "simulation"
          ? simulationPart(stage, attempt)
          : stage.type === "codebase"
            ? codebasePart(stage, attempt, sessions.codebase.get(stage.refId) ?? [])
            : livePart(stage, attempt, sessions.live.get(stage.refId) ?? []),
      );
      const deadlineAt = deadlineOf(attempt, kit);
      const timedOut = !attempt.finishedAt && now > deadlineAt + DEADLINE_GRACE_MS;
      const finishedAt = attempt.finishedAt ?? (timedOut ? deadlineAt : undefined);
      return {
        attemptId: attempt.id,
        name: attempt.candidateName,
        email: attempt.candidateEmail,
        startedAt: attempt.startedAt,
        finishedAt,
        timedOut,
        deadlineAt,
        parts,
        outcome: overallOutcome(parts, Boolean(finishedAt)),
      };
    });
}
