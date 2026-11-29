import type { Session } from "@/lib/assessment/types";
import { interviewCatalog } from "@/lib/live-interview/setup/catalog";
import type { InterviewKit, KitAttempt, KitStage, Question, QuestionResult, SimulationResult } from "@/lib/live-interview/setup/kitTypes";
import type { Competency, LiveSession } from "@/lib/live-interview/types";
import { getLiveInterviewStore } from "@/lib/live-interview/server/store";

import { candidateRows, sessionFor, type CandidateRow, type PartResult, type StageSessions } from "./dashboard";
import { loadKitSessions } from "./sessions";

/** One answer in a multiple-choice test, marked. */
export interface MarkedQuestion {
  question: Question;
  chosen: number[];
  right: boolean;
}

export interface CriterionResult {
  name: string;
  points: number;
  /** 1–5 combined rating, or null when it wasn't rated. */
  rating: number | null;
  earned: number | null;
}

/** Everything about one part of a candidate's interview, for the candidate page. */
export interface PartDetail {
  stage: KitStage;
  result: PartResult;
  questions?: { result: QuestionResult; marked: MarkedQuestion[]; byCategory: { category: string; correct: number; total: number }[] };
  simulation?: { challenges: { id: string; title: string; result?: SimulationResult }[] };
  codebase?: { session: Session };
  live?: { session: LiveSession; competencies: Competency[]; criteria: CriterionResult[] };
}

export interface CandidateDetail {
  row: CandidateRow;
  attempt: KitAttempt;
  parts: PartDetail[];
}

const same = (a: number[], b: number[]) => a.length === b.length && a.every((n, i) => n === b[i]);

function questionsDetail(stage: KitStage, attempt: KitAttempt): PartDetail["questions"] {
  const result = attempt.questionResults.find((r) => r.stageRefId === stage.refId);
  if (!result) return undefined;
  const marked = (stage.questions ?? []).map((question, i) => {
    const chosen = result.answers[i] ?? [];
    return { question, chosen, right: same(chosen, question.correct) };
  });
  const groups = new Map<string, { correct: number; total: number }>();
  for (const m of marked) {
    const key = m.question.category || "Questions";
    const g = groups.get(key) ?? { correct: 0, total: 0 };
    groups.set(key, { correct: g.correct + (m.right ? 1 : 0), total: g.total + 1 });
  }
  return { result, marked, byCategory: [...groups].map(([category, g]) => ({ category, ...g })) };
}

function simulationDetail(stage: KitStage, attempt: KitAttempt): PartDetail["simulation"] {
  const titles = new Map(interviewCatalog().map((item) => [item.id, item.title]));
  return {
    challenges: (stage.challengeIds ?? []).map((id) => ({
      id,
      title: titles.get(`sim:${id}`) ?? id,
      result: attempt.simulationResults.find((r) => r.challengeId === id),
    })),
  };
}

async function liveDetail(stage: KitStage, session: LiveSession | undefined): Promise<PartDetail["live"]> {
  if (!session) return undefined;
  const competencies = session.competencies ?? (await getLiveInterviewStore().getInterview(stage.refId))?.brief.competencies ?? [];
  const grading = session.grading ?? stage.grading ?? [];
  const criteria = competencies.map((c, i) => {
    const combined = session.report?.combined.find((x) => x.competencyId === c.id);
    const points = grading[i]?.points ?? c.weight * 4;
    const rating = combined?.average ?? null;
    return { name: c.name, points, rating, earned: rating === null ? null : Math.round((rating / 5) * points) };
  });
  return { session, competencies, criteria };
}

/** A candidate's whole interview: the row the dashboard shows plus each part in full. */
export async function candidateDetail(kit: InterviewKit, attempt: KitAttempt, sessions?: StageSessions): Promise<CandidateDetail> {
  const all = sessions ?? (await loadKitSessions(kit));
  const [row] = candidateRows(kit, [attempt], all);
  const parts = await Promise.all(
    kit.stages.map(async (stage, i): Promise<PartDetail> => {
      const result = row.parts[i];
      if (stage.type === "questions") return { stage, result, questions: questionsDetail(stage, attempt) };
      if (stage.type === "simulation") return { stage, result, simulation: simulationDetail(stage, attempt) };
      if (stage.type === "codebase") {
        const session = sessionFor(all.codebase.get(stage.refId) ?? [], attempt);
        return { stage, result, ...(session ? { codebase: { session } } : {}) };
      }
      return { stage, result, live: await liveDetail(stage, sessionFor(all.live.get(stage.refId) ?? [], attempt)) };
    }),
  );
  return { row, attempt, parts };
}

/** The candidate's results as plain text, for the written summary. */
export function candidateDigest(kit: InterviewKit, detail: CandidateDetail): string {
  const out: string[] = [`Interview: ${kit.title} at ${kit.company}`, `Candidate: ${detail.row.name}`, `Overall: ${detail.row.outcome}${detail.row.timedOut ? " (ran out of time)" : ""}`];
  for (const part of detail.parts) {
    out.push("", `## ${part.stage.title} (${part.stage.type}) — ${part.result.headline}${part.result.detail ? `, ${part.result.detail}` : ""}`);
    if (part.questions) {
      for (const g of part.questions.byCategory) out.push(`- ${g.category}: ${g.correct} of ${g.total} right`);
      for (const m of part.questions.marked.filter((x) => !x.right).slice(0, 8)) {
        out.push(`- Missed: "${m.question.prompt}" chose "${m.chosen.map((c) => m.question.options[c]).join(", ") || "nothing"}", right answer "${m.question.correct.map((c) => m.question.options[c]).join(", ")}"`);
      }
    }
    if (part.simulation) {
      for (const c of part.simulation.challenges) {
        out.push(`- ${c.title}: ${c.result ? `${c.result.passed ? "passed" : "did not pass"}, score ${c.result.overallScore}/100, ${c.result.scenariosPassed} of ${c.result.scenarioCount} scenarios` : "not submitted"}`);
      }
    }
    if (part.codebase) {
      const s = part.codebase.session;
      const t = s.hiddenTestResult;
      out.push(`- ${s.status === "submitted" ? "Submitted" : "Not submitted"}${t?.total ? `; hidden tests ${t.passed ?? 0} of ${t.total} passed` : ""}${s.late ? "; late" : ""}${s.review ? `; reviewer: ${s.review.recommendation}${s.review.notes ? ` — ${s.review.notes}` : ""}` : ""}`);
    }
    if (part.live) {
      for (const c of part.live.criteria) out.push(`- ${c.name}: ${c.rating === null ? "not rated" : `${c.rating.toFixed(1)}/5 (${c.earned} of ${c.points} points)`}`);
      for (const r of part.live.session.report?.results.filter((x) => x.status === "ok") ?? []) {
        if (r.summary) out.push(`- Reviewer summary: ${r.summary}`);
        if (r.strengths.length) out.push(`- Strengths: ${r.strengths.join("; ")}`);
        if (r.concerns.length) out.push(`- Concerns: ${r.concerns.join("; ")}`);
      }
    }
  }
  return out.join("\n").slice(0, 30_000);
}
