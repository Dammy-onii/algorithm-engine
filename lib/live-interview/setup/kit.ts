import { assessmentsEnabled } from "@/lib/assessment/flag";
import { getCodeProblem } from "@/lib/assessment/problems";
import { createLinkToken, newId, verifyLinkToken } from "@/lib/assessment/server/link";
import { createAssessment, ServiceError } from "@/lib/assessment/server/service";
import { getAssessmentStore } from "@/lib/assessment/storage";
import { createInterviewAssignmentId } from "@/lib/interview/server/assignmentToken";
import { assertOpen, attemptClosed, clockView, deadlineOf, kitMinutes } from "@/lib/kits/clock";
import type { KitRepository } from "@/lib/kits/repository";

import { createInterview } from "../server/service";
import type { LiveInterviewStore } from "../server/store";
import type { CameraSetting, Competency } from "../types";
import { supabaseConfigured } from "@/lib/supabase/config";
import { supabaseAdmin } from "@/lib/supabase/server";

import { interviewCatalog } from "./catalog";

import {
  compareStages,
  type CatalogItem,
  type Difficulty,
  type InterviewKit,
  type KitAttempt,
  type KitStage,
  type LiveCriterion,
  type PublicKitStage,
  type PublicQuestion,
  type Question,
  type QuestionResult,
  type SimulationResult,
} from "./kitTypes";

function fail(message: string): never {
  throw new ServiceError("invalid", message);
}

const str = (value: unknown, max = 4000) => (typeof value === "string" ? value.trim().slice(0, max) : "");
const list = (value: unknown, max = 10) =>
  Array.isArray(value) ? value.map((v) => str(v, 300)).filter(Boolean).slice(0, max) : [];
const difficulty = (value: unknown): Difficulty => (value === "easy" || value === "hard" ? value : "medium");

export const MIN_POINTS = 1;
export const MAX_POINTS = 20;
export const MAX_TRAITS = 12;

/** A trait's 1–20 points become the live scorer's 1–5 weight (1–4 → 1, …, 17–20 → 5). */
export function pointsToWeight(points: number): number {
  return Math.min(5, Math.max(1, Math.ceil(points / 4)));
}

interface LiveInput {
  title: string;
  role: string;
  difficulty: Difficulty;
  durationMinutes: number;
  scenario: string;
  mustCover: string[];
  grading: { name: string; points: number; checks: string; fullMarks: string; partialMarks: string; lookFor: string[]; redFlags: string[] }[];
}

/** Validate the live interview's criteria: 1–12 of them, each worth 1–20 points. */
export function readGrading(raw: unknown): LiveInput["grading"] {
  const grading = (Array.isArray(raw) ? raw : []).map((g) => {
    const item = (g ?? {}) as Record<string, unknown>;
    return {
      name: str(item.name, 80),
      points: Math.round(Number(item.points) || 0),
      checks: str(item.checks, 300),
      fullMarks: str(item.fullMarks, 300),
      partialMarks: str(item.partialMarks, 300),
      lookFor: list(item.lookFor, 6),
      redFlags: list(item.redFlags, 6),
    };
  }).filter((g) => g.name);
  if (grading.length === 0) fail("The live interview needs at least one thing to check.");
  if (grading.length > MAX_TRAITS) fail(`The live interview can check at most ${MAX_TRAITS} things.`);
  const outOfRange = grading.find((g) => g.points < MIN_POINTS || g.points > MAX_POINTS);
  if (outOfRange) fail(`"${outOfRange.name}" needs between ${MIN_POINTS} and ${MAX_POINTS} points.`);
  return grading;
}

/** What the live scorer reads for each criterion: its weight and what earns the points. */
export function competenciesFrom(grading: LiveInput["grading"]): Omit<Competency, "id">[] {
  return grading.map((g) => ({
    name: g.name,
    weight: pointsToWeight(g.points),
    lookFor: [
      g.checks && `What this checks: ${g.checks}`,
      g.fullMarks && `All ${g.points} points: ${g.fullMarks}`,
      g.partialMarks && `About half points: ${g.partialMarks}`,
      ...g.lookFor,
    ].filter(Boolean),
    redFlags: g.redFlags,
  }));
}

function readLive(raw: unknown): LiveInput | null {
  if (!raw || typeof raw !== "object") return null;
  const r = raw as Record<string, unknown>;
  const grading = readGrading(r.grading);
  return {
    title: str(r.title, 120),
    role: str(r.role, 160),
    difficulty: difficulty(r.difficulty),
    durationMinutes: Number(r.durationMinutes),
    scenario: str(r.scenario, 8000),
    mustCover: list(r.mustCover, 12),
    grading,
  };
}

async function liveStage(store: LiveInterviewStore, live: LiveInput, company: string, backstory: string): Promise<KitStage> {
  const interview = await createInterview(store, {
    title: live.title,
    brief: {
      role: live.role,
      company,
      persona: { name: "Alex", tone: "friendly, professional and concise" },
      durationMinutes: live.durationMinutes,
      camera: "required",
      competencies: competenciesFrom(live.grading),
      mustCover: live.mustCover,
      knowledgeBase: [
        { title: `About ${company}`, content: backstory },
        { title: "The situation for this interview (hypothetical)", content: live.scenario },
      ],
    },
  });
  return {
    type: "live",
    refId: interview.id,
    grading: live.grading,
    title: interview.title,
    difficulty: live.difficulty,
    minutes: interview.brief.durationMinutes,
    summary: `A spoken interview with an AI interviewer about ${live.role.toLowerCase()} work at ${company}.`,
    candidatePath: `/live/${createLinkToken("live-candidate", interview.id)}`,
    reviewPath: `/live/review/${createLinkToken("live-review", interview.id)}`,
  };
}

async function codebaseStage(item: CatalogItem): Promise<KitStage> {
  if (!assessmentsEnabled()) fail("Codebase interviews aren't switched on for this site yet.");
  const problem = getCodeProblem(item.id.slice("code:".length));
  if (!problem) fail(`'${item.title}' is no longer available.`);
  const assessment = await createAssessment(getAssessmentStore(), {
    title: problem.title,
    scenario: problem.scenario,
    runtimeId: problem.runtimeId,
    files: problem.files,
    timeLimitMinutes: item.minutes,
  });
  return {
    type: "codebase",
    refId: assessment.id,
    title: problem.title,
    difficulty: item.difficulty,
    minutes: item.minutes,
    summary: problem.summary,
    candidatePath: `/a/${createLinkToken("candidate", assessment.id)}`,
    reviewPath: `/review/${createLinkToken("review", assessment.id)}`,
  };
}

export const MAX_QUESTIONS = 30;

interface QuestionsInput {
  title: string;
  difficulty: Difficulty;
  minutes: number;
  questions: Question[];
}

/** Validate a multiple-choice test from the setup page. Returns null when there isn't one. */
export function readQuestions(raw: unknown): QuestionsInput | null {
  if (!raw || typeof raw !== "object") return null;
  const r = raw as Record<string, unknown>;
  const items = Array.isArray(r.questions) ? r.questions : [];
  if (items.length === 0) return null;
  if (items.length > MAX_QUESTIONS) fail(`A test can have at most ${MAX_QUESTIONS} questions.`);
  const questions = items.map((value, index): Question => {
    const q = (value ?? {}) as Record<string, unknown>;
    const n = index + 1;
    const prompt = str(q.prompt, 600);
    if (!prompt) fail(`Question ${n} needs a question.`);
    const options = (Array.isArray(q.options) ? q.options : []).map((o) => str(o, 200));
    if (options.length < 2 || options.length > 6 || options.some((o) => !o)) fail(`Question ${n} needs 2 to 6 filled-in answers.`);
    const correct = [...new Set((Array.isArray(q.correct) ? q.correct : []).map(Number))].filter((i) => Number.isInteger(i) && i >= 0 && i < options.length).sort();
    const kind = q.kind === "multiple" ? "multiple" : "single";
    if (correct.length === 0) fail(`Mark the right answer for question ${n}.`);
    if (kind === "single" && correct.length !== 1) fail(`Question ${n} allows one answer, so mark exactly one as right.`);
    return { id: `q${n}`, kind, context: str(q.context, 1200), prompt, options, correct, category: str(q.category, 60) || undefined };
  });
  const minutes = Math.round(Number(r.minutes));
  return {
    title: str(r.title, 120) || "Multiple-choice test",
    difficulty: difficulty(r.difficulty ?? "easy"),
    minutes: Number.isFinite(minutes) ? Math.min(60, Math.max(3, minutes)) : Math.max(5, questions.length),
    questions,
  };
}

function questionsStage(kitId: string, input: QuestionsInput): KitStage {
  const refId = newId(8);
  return {
    type: "questions",
    refId,
    questions: input.questions,
    title: input.title,
    difficulty: input.difficulty,
    minutes: input.minutes,
    summary: `${input.questions.length} multiple-choice questions, timed.`,
    candidatePath: `/q/${createLinkToken("kit-questions", `${kitId}.${refId}`)}`,
  };
}

/** Simulation challenges from the same world share one link, as a set that builds in difficulty. */
function simulationStages(items: CatalogItem[]): KitStage[] {
  const byWorld = new Map<string, CatalogItem[]>();
  for (const item of items) byWorld.set(item.group, [...(byWorld.get(item.group) ?? []), item]);
  return [...byWorld.values()].map((group) => {
    const assignmentId = createInterviewAssignmentId(group.map((item) => item.id.slice("sim:".length)));
    const hardest = group.reduce<Difficulty>((top, item) => (item.difficulty === "hard" || (item.difficulty === "medium" && top === "easy") ? item.difficulty : top), "easy");
    return {
      type: "simulation",
      refId: assignmentId,
      challengeIds: group.map((item) => item.id.slice("sim:".length)),
      title: group.length === 1 ? group[0].title : `${group[0].group}: ${group.length} challenges`,
      difficulty: hardest,
      minutes: group.reduce((sum, item) => sum + item.minutes, 0),
      summary: group.length === 1 ? group[0].summary : group.map((item) => item.title).join(", "),
      // The set's overview reads the time limit; the clock starts on the first challenge.
      candidatePath: `/i/${assignmentId}?limit=${group.reduce((sum, item) => sum + item.minutes, 0)}`,
    };
  });
}

/**
 * Build every interview in the kit (live interview, codebase assessments, simulation
 * sets), order them by difficulty then type, and store the kit behind one link.
 */
export async function createInterviewKit(
  store: LiveInterviewStore,
  kits: KitRepository,
  owner: { id: string; companyProfileId?: string | null },
  input: Record<string, unknown>,
): Promise<InterviewKit> {
  const company = str(input.company, 120);
  if (!company) fail("Company name is required.");
  const backstory = str(input.backstory, 40_000);
  const live = input.live === null ? null : readLive(input.live);
  const questions = readQuestions(input.questions);
  if (live && !backstory) fail("Add an interviewer briefing so the live interviewer knows the company.");

  const catalog = new Map(interviewCatalog().map((item) => [item.id, item]));
  const ids = [...new Set(list(input.items, 20))];
  // The team can set each interview's time limit (5 to 90 minutes); otherwise the catalog's.
  const limits = (input.minutes && typeof input.minutes === "object" ? input.minutes : {}) as Record<string, unknown>;
  const items = ids
    .map((id) => catalog.get(id) ?? fail(`'${id}' isn't an interview we offer.`))
    .map((item) => {
      const chosen = Math.round(Number(limits[item.id]));
      return Number.isFinite(chosen) && chosen >= 5 && chosen <= 90 ? { ...item, minutes: chosen } : item;
    });
  if (!live && !questions && items.length === 0) fail("Choose at least one interview.");

  const kitId = newId(12);
  const stages: KitStage[] = [
    ...(questions ? [questionsStage(kitId, questions)] : []),
    ...simulationStages(items.filter((item) => item.type === "simulation")),
    ...(await Promise.all(items.filter((item) => item.type === "codebase").map(codebaseStage))),
    ...(live ? [await liveStage(store, live, company, backstory)] : []),
  ].sort(compareStages);

  const kit: InterviewKit = {
    id: kitId,
    ownerId: owner.id,
    companyProfileId: owner.companyProfileId ?? null,
    title: str(input.title, 120) || `${company} interview`,
    company,
    stages,
    createdAt: Date.now(),
  };
  await kits.createKit(kit);
  return kit;
}

export function kitCandidatePath(kitId: string) {
  return `/k/${createLinkToken("kit-candidate", kitId)}`;
}

export async function loadKit(kits: KitRepository, token: string): Promise<InterviewKit | undefined> {
  const id = verifyLinkToken("kit-candidate", token);
  return id ? kits.getKit(id) : undefined;
}

export function publicStages(kit: InterviewKit): PublicKitStage[] {
  return kit.stages.map(({ type, title, difficulty, minutes, summary, candidatePath }) => ({ type, title, difficulty, minutes, summary, candidatePath }));
}

const EMAIL = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

/** A candidate opens the kit link and gives their name and email once. Returns a signed attempt token. */
export async function startAttempt(kits: KitRepository, kitToken: string, input: Record<string, unknown>) {
  const kit = await loadKit(kits, kitToken);
  if (!kit) throw new ServiceError("not_found", "Interview not found.");
  const name = str(input.name, 120);
  const email = str(input.email, 200).toLowerCase();
  if (name.length < 2) fail("Enter your name.");
  if (!EMAIL.test(email)) fail("Enter a valid email address.");
  // The same person coming back (another browser, cleared data) picks up their attempt and its clock.
  const existing = (await kits.listAttempts(kit.id)).find((a) => a.candidateEmail.toLowerCase() === email);
  if (existing) {
    return { attemptToken: createLinkToken("kit-attempt", existing.id), name: existing.candidateName, email: existing.candidateEmail, resumed: true, ...clockView(existing, kit) };
  }
  const startedAt = Date.now();
  const attempt: KitAttempt = {
    id: newId(12),
    kitId: kit.id,
    candidateName: name,
    candidateEmail: email,
    startedAt,
    deadlineAt: startedAt + kitMinutes(kit) * 60_000,
    simulationResults: [],
    questionResults: [],
  };
  await kits.createAttempt(attempt);
  return { attemptToken: createLinkToken("kit-attempt", attempt.id), name, email, resumed: false, ...clockView(attempt, kit) };
}

/** The clock and status for a candidate's attempt, so the browser can't drift or reset it. */
export async function attemptStatus(kits: KitRepository, attemptToken: string) {
  const id = verifyLinkToken("kit-attempt", attemptToken);
  const attempt = id ? await kits.getAttempt(id) : undefined;
  const kit = attempt && (await kits.getKit(attempt.kitId));
  if (!attempt || !kit) throw new ServiceError("not_found", "Attempt not found.");
  return clockView(attempt, kit);
}

export async function finishAttempt(kits: KitRepository, attemptToken: string) {
  const id = verifyLinkToken("kit-attempt", attemptToken);
  if (!id) throw new ServiceError("not_found", "Attempt not found.");
  await kits.finishAttempt(id, Date.now());
}

/** Called after a simulation suite finishes inside a kit. Ignores tokens it can't verify. */
export async function recordSimulationResult(
  kits: KitRepository,
  attemptToken: unknown,
  challengeId: string,
  report: Omit<SimulationResult, "challengeId" | "at">,
) {
  if (typeof attemptToken !== "string") return;
  const id = verifyLinkToken("kit-attempt", attemptToken);
  if (!id) return;
  const attempt = await kits.getAttempt(id);
  const kit = attempt && (await kits.getKit(attempt.kitId));
  if (!attempt || !kit?.stages.some((s) => s.challengeIds?.includes(challengeId))) return;
  // After the interview's time is up, new results don't count.
  if (attemptClosed(attempt, kit)) return;
  await kits.addSimulationResult(id, {
    challengeId,
    passed: report.passed,
    overallScore: report.overallScore,
    passingScore: report.passingScore,
    scenariosPassed: report.scenariosPassed,
    scenarioCount: report.scenarioCount,
    at: Date.now(),
  });
}

/** The multiple-choice test behind a /q/ link, or undefined. */
export async function loadQuestionStage(kits: KitRepository, token: string): Promise<{ kit: InterviewKit; stage: KitStage } | undefined> {
  const id = verifyLinkToken("kit-questions", token);
  if (!id) return undefined;
  const [kitId, refId] = id.split(".");
  const kit = kitId ? await kits.getKit(kitId) : undefined;
  const stage = kit?.stages.find((s) => s.type === "questions" && s.refId === refId);
  return kit && stage?.questions ? { kit, stage } : undefined;
}

/** What the candidate sees: the questions without their answers. */
export function publicQuestions(stage: KitStage): PublicQuestion[] {
  return (stage.questions ?? []).map(({ id, kind, context, prompt, options }) => ({ id, kind, context, prompt, options }));
}

/** Mark a candidate's answers and keep them on their attempt. The first submission counts. */
export async function submitQuestionAnswers(kits: KitRepository, token: string, input: Record<string, unknown>): Promise<void> {
  const found = await loadQuestionStage(kits, token);
  if (!found) throw new ServiceError("not_found", "Test not found.");
  const attemptId = typeof input.attemptToken === "string" ? verifyLinkToken("kit-attempt", input.attemptToken) : undefined;
  const attempt = attemptId ? await kits.getAttempt(attemptId) : undefined;
  if (!attempt || attempt.kitId !== found.kit.id) throw new ServiceError("invalid", "Open this test from your interview link.");
  assertOpen({ attempt, kit: found.kit, stage: found.stage, deadlineAt: deadlineOf(attempt, found.kit) });
  const questions = found.stage.questions!;
  const raw = Array.isArray(input.answers) ? input.answers : [];
  const answers = questions.map((q, i) => {
    const picked = Array.isArray(raw[i]) ? (raw[i] as unknown[]) : [];
    return [...new Set(picked.map(Number))].filter((n) => Number.isInteger(n) && n >= 0 && n < q.options.length).sort();
  });
  const correct = questions.filter((q, i) => answers[i].length === q.correct.length && answers[i].every((n, j) => n === q.correct[j])).length;
  const result: QuestionResult = {
    stageRefId: found.stage.refId,
    correct,
    total: questions.length,
    answers,
    timedOut: input.timedOut === true,
    at: Date.now(),
  };
  await kits.addQuestionResult(attempt.id, result);
}

/* ------------------------------------------------------------------ editing a kit */

/** Time limits a team can set for each kind of part. Live calls are capped at 25 minutes. */
export const STAGE_MINUTES: Record<KitStage["type"], { min: number; max: number }> = {
  questions: { min: 3, max: 60 },
  simulation: { min: 5, max: 180 },
  codebase: { min: 5, max: 90 },
  live: { min: 5, max: 25 },
};

/** A part as the editor shows it: settings, plus its questions or live details. Owner-only (includes answers). */
export interface EditorStage {
  refId: string;
  type: KitStage["type"];
  title: string;
  minutes: number;
  difficulty: Difficulty;
  summary: string;
  bounds: { min: number; max: number };
  challengeCount?: number;
  questions?: Question[];
  live?: LiveDetails;
}

/** Everything the interview editor needs, in the kit's order. */
export async function editorStages(kit: InterviewKit, live: LiveInterviewStore): Promise<EditorStage[]> {
  return Promise.all(
    kit.stages.map(async (stage) => ({
      refId: stage.refId,
      type: stage.type,
      title: stage.title,
      minutes: stage.minutes,
      difficulty: stage.difficulty,
      summary: stage.summary,
      bounds: STAGE_MINUTES[stage.type],
      ...(stage.challengeIds ? { challengeCount: stage.challengeIds.length } : {}),
      ...(stage.type === "questions" ? { questions: stage.questions ?? [] } : {}),
      ...(stage.type === "live" ? { live: await liveDetails(stage, live) } : {}),
    })),
  );
}

const cleanTitle = (value: unknown, fallback: string) => {
  const text = typeof value === "string" ? value.replace(/\s+/g, " ").trim().slice(0, 120) : "";
  return text.length >= 3 ? text : fallback;
};

const clampMinutes = (type: KitStage["type"], value: unknown, fallback: number) => {
  const bounds = STAGE_MINUTES[type];
  const asked = Math.round(Number(value));
  return Number.isFinite(asked) ? Math.min(bounds.max, Math.max(bounds.min, asked)) : fallback;
};

const SCENARIO_TITLE = "The situation for this interview (hypothetical)";

/** The live interview as the team edits it: role, focus areas, situation and criteria. */
export interface LiveDetails {
  role: string;
  scenario: string;
  mustCover: string[];
  camera: CameraSetting;
  grading: LiveCriterion[];
}

/** Criteria with their full wording; older kits only kept names and points, so read the rest back from the brief. */
function criteriaFor(stage: KitStage, competencies: Competency[]): LiveCriterion[] {
  return competencies.map((c, i) => {
    const kept = stage.grading?.[i];
    if (kept?.checks !== undefined || kept?.lookFor !== undefined) return kept;
    const pick = (prefix: RegExp) => c.lookFor.find((l) => prefix.test(l))?.replace(prefix, "").trim() ?? "";
    return {
      name: kept?.name ?? c.name,
      points: kept?.points ?? c.weight * 4,
      checks: pick(/^What this checks:/),
      fullMarks: pick(/^All \d+ points:/),
      partialMarks: pick(/^About half points:/),
      lookFor: c.lookFor.filter((l) => !/^(What this checks:|All \d+ points:|About half points:)/.test(l)),
      redFlags: c.redFlags,
    };
  });
}

/** Everything about a live part the team can edit. */
export async function liveDetails(stage: KitStage, live: LiveInterviewStore): Promise<LiveDetails | undefined> {
  const interview = await live.getInterview(stage.refId);
  if (!interview) return undefined;
  const { brief } = interview;
  return {
    role: brief.role,
    scenario: brief.knowledgeBase.find((k) => k.title === SCENARIO_TITLE)?.content ?? "",
    mustCover: brief.mustCover,
    camera: brief.camera ?? "required",
    grading: criteriaFor(stage, brief.competencies),
  };
}

/** The company write-up saved with the kit's company profile, for new live interviews and questions. */
export async function kitBackstory(kit: InterviewKit, live: LiveInterviewStore): Promise<string> {
  for (const stage of kit.stages) {
    if (stage.type !== "live") continue;
    const about = (await live.getInterview(stage.refId))?.brief.knowledgeBase.find((k) => k.title.startsWith("About "))?.content;
    if (about) return about;
  }
  if (kit.companyProfileId && supabaseConfigured()) {
    const { data } = await supabaseAdmin().from("company_profiles").select("backstory").eq("id", kit.companyProfileId).maybeSingle<{ backstory: string }>();
    if (data?.backstory) return data.backstory;
  }
  return `${kit.company}.`;
}

async function applyLiveEdit(live: LiveInterviewStore, stage: KitStage, minutes: number, raw: Record<string, unknown>): Promise<KitStage> {
  const interview = await live.getInterview(stage.refId);
  if (!interview) return stage;
  const edit = (raw.live && typeof raw.live === "object" ? raw.live : {}) as Record<string, unknown>;
  const grading = edit.grading !== undefined ? readGrading(edit.grading) : undefined;
  const camera: CameraSetting = raw.camera === "off" || raw.camera === "optional" || raw.camera === "required" ? raw.camera : (interview.brief.camera ?? "required");
  const scenario = edit.scenario !== undefined ? str(edit.scenario, 8000) : undefined;
  const brief = {
    ...interview.brief,
    durationMinutes: minutes,
    camera,
    role: str(edit.role, 160) || interview.brief.role,
    mustCover: edit.mustCover !== undefined ? list(edit.mustCover, 12) : interview.brief.mustCover,
    competencies: grading ? competenciesFrom(grading).map((c, i) => ({ ...c, id: `c${i + 1}` })) : interview.brief.competencies,
    knowledgeBase:
      scenario === undefined
        ? interview.brief.knowledgeBase
        : [...interview.brief.knowledgeBase.filter((k) => k.title !== SCENARIO_TITLE), ...(scenario ? [{ title: SCENARIO_TITLE, content: scenario }] : [])],
  };
  const title = cleanTitle(raw.title, stage.title);
  await live.createInterview({ ...interview, title, brief });
  return { ...stage, title, minutes, ...(grading ? { grading } : {}) };
}

/**
 * Save the team's edits to an interview: its name, which parts it has (add from the library,
 * add a test or a live interview, remove), and each part's settings, questions and live
 * criteria. Applied to the kit and to the interview behind each part, so the next candidate
 * gets the new version; live calls already started are scored on the criteria they began with.
 */
export async function updateKit(
  kits: KitRepository,
  live: LiveInterviewStore,
  kit: InterviewKit,
  input: Record<string, unknown>,
): Promise<InterviewKit> {
  const rows = (Array.isArray(input.stages) ? input.stages : []).filter((r): r is Record<string, unknown> => !!r && typeof r === "object");
  const byRef = new Map(kit.stages.map((stage) => [stage.refId, stage]));
  const kept: KitStage[] = [];
  const catalog = new Map(interviewCatalog().map((item) => [item.id, item]));
  const addItems: CatalogItem[] = [];
  const added: KitStage[] = [];

  for (const raw of rows) {
    const existing = typeof raw.refId === "string" ? byRef.get(raw.refId) : undefined;
    if (existing) {
      const minutes = clampMinutes(existing.type, raw.minutes, existing.minutes);
      let next: KitStage = { ...existing, title: cleanTitle(raw.title, existing.title), minutes };
      if (existing.type === "simulation") next.candidatePath = existing.candidatePath.replace(/([?&]limit=)\d+/, `$1${minutes}`);
      if (existing.type === "codebase") {
        const store = getAssessmentStore();
        const assessment = await store.getAssessment(existing.refId);
        if (assessment) await store.createAssessment({ ...assessment, title: next.title, settings: { ...assessment.settings, timeLimitMinutes: minutes } });
      }
      if (existing.type === "questions" && raw.questions !== undefined) {
        const test = readQuestions({ questions: raw.questions, minutes, title: next.title, difficulty: existing.difficulty });
        if (!test) fail(`"${next.title}" needs at least one question.`);
        next = { ...next, questions: test.questions, summary: `${test.questions.length} multiple-choice questions, timed.` };
      }
      if (existing.type === "live") next = await applyLiveEdit(live, next, minutes, raw);
      kept.push(next);
      continue;
    }
    if (raw.add === "catalog" && typeof raw.id === "string") {
      const item = catalog.get(raw.id) ?? fail(`'${raw.id}' isn't an interview we offer.`);
      addItems.push({ ...item, minutes: clampMinutes(item.type, raw.minutes, item.minutes) });
    } else if (raw.add === "questions") {
      const test = readQuestions({ ...raw, difficulty: raw.difficulty ?? "easy" });
      if (!test) fail("Add at least one question to the new test.");
      added.push(questionsStage(kit.id, { ...test, minutes: clampMinutes("questions", raw.minutes, test.minutes) }));
    } else if (raw.add === "live") {
      const details = readLive({ ...raw, durationMinutes: clampMinutes("live", raw.minutes, 20), title: cleanTitle(raw.title, `${str(raw.role, 120) || "Live"} interview`) });
      if (!details) fail("Fill in the live interview.");
      if (!details.role) fail("Add the role the live interview is for.");
      const stage = await liveStage(live, details, kit.company, await kitBackstory(kit, live));
      if (raw.camera === "off" || raw.camera === "optional") {
        const interview = await live.getInterview(stage.refId);
        if (interview) await live.createInterview({ ...interview, brief: { ...interview.brief, camera: raw.camera } });
      }
      added.push(stage);
    }
  }

  added.push(...simulationStages(addItems.filter((item) => item.type === "simulation")));
  added.push(...(await Promise.all(addItems.filter((item) => item.type === "codebase").map(codebaseStage))));
  const stages = [...kept, ...added];
  if (stages.length === 0) fail("An interview needs at least one part.");
  if (stages.filter((s) => s.type === "live").length > 1) fail("An interview can have one live interview.");

  const updated: InterviewKit = { ...kit, title: cleanTitle(input.title, kit.title), stages: [...kept, ...added.sort(compareStages)] };
  await kits.updateKit(updated);
  return updated;
}
