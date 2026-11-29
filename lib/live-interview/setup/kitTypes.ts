/**
 * Interview kits: one candidate link that runs several interviews in order (graded
 * simulations, codebase fixes and a live voice interview), built on the quick setup
 * page (/live/setup). Client-safe types and ordering helpers.
 */
export type Difficulty = "easy" | "medium" | "hard";
export type KitStageType = "questions" | "simulation" | "codebase" | "live";

/** A ready-made interview Claude can recommend. */
export interface CatalogItem {
  id: string;
  type: Exclude<KitStageType, "live" | "questions">;
  title: string;
  /** World or stack, e.g. "Payment Routing", "React". */
  group: string;
  difficulty: Difficulty;
  minutes: number;
  summary: string;
  skills: string;
}

/** Multiple-choice: "single" has exactly one right answer, "multiple" has one or more. */
export type QuestionKind = "single" | "multiple";

export interface Question {
  id: string;
  kind: QuestionKind;
  /** Optional setup shown above the question, e.g. a short scenario. */
  context: string;
  /** e.g. "Situational". Shown to the hiring team only. */
  category?: string;
  prompt: string;
  options: string[];
  /** Indexes of the right options. Never sent to the candidate. */
  correct: number[];
}

export type PublicQuestion = Omit<Question, "correct" | "category">;

export interface QuestionResult {
  /** The questions stage this answers (its refId). */
  stageRefId: string;
  correct: number;
  total: number;
  /** The candidate's chosen option indexes, per question. */
  answers: number[][];
  /** True when the time limit ran out before they finished. */
  timedOut: boolean;
  at: number;
}

/** One thing a live interview is scored on, as the hiring team wrote it. */
export interface LiveCriterion {
  name: string;
  /** 1–20. */
  points: number;
  /** What this checks, in one line. */
  checks?: string;
  /** What earns all the points. */
  fullMarks?: string;
  /** What earns about half. */
  partialMarks?: string;
  lookFor?: string[];
  redFlags?: string[];
}

export interface KitStage {
  type: KitStageType;
  /** The interview behind this stage: live interview id, assessment id, or simulation assignment id. */
  refId: string;
  /** Simulations: the challenges in this set. */
  challengeIds?: string[];
  /** Multiple-choice tests: the questions, with their answers (server-side only). */
  questions?: Question[];
  /** Live interviews: each trait and its 1–20 points, in competency order (c1, c2, …). */
  grading?: LiveCriterion[];
  title: string;
  difficulty: Difficulty;
  minutes: number;
  /** What the candidate will be doing, in one line. */
  summary: string;
  candidatePath: string;
  /** Private: where the hiring team reviews this stage. Simulations score themselves. */
  reviewPath?: string;
}

export interface InterviewKit {
  id: string;
  /** Supabase user id, or "local" in development without Supabase. */
  ownerId: string;
  companyProfileId?: string | null;
  title: string;
  company: string;
  stages: KitStage[];
  createdAt: number;
}

/** What the candidate sees: no review links or internal ids beyond the stage page itself. */
export type PublicKitStage = Pick<KitStage, "type" | "title" | "difficulty" | "minutes" | "summary" | "candidatePath">;

export interface SimulationResult {
  challengeId: string;
  passed: boolean;
  overallScore: number;
  passingScore: number;
  scenariosPassed: number;
  scenarioCount: number;
  at: number;
}

/** A candidate working through a kit. Their name and email tie the parts together. */
export interface KitAttempt {
  id: string;
  kitId: string;
  candidateName: string;
  candidateEmail: string;
  startedAt: number;
  /** When the whole interview's time runs out (server clock). Older attempts may not have one. */
  deadlineAt?: number;
  finishedAt?: number;
  simulationResults: SimulationResult[];
  questionResults: QuestionResult[];
  /** The hiring team's generated summary of this candidate, if they asked for one. */
  summary?: CandidateSummary;
}

/** A plain-language read of a candidate across every part, written for the hiring team. */
export interface CandidateSummary {
  headline: string;
  overview: string;
  strengths: string[];
  concerns: string[];
  nextSteps: string[];
  at: number;
}

export const DIFFICULTY_RANK: Record<Difficulty, number> = { easy: 0, medium: 1, hard: 2 };
/** Within a difficulty: hands-on problem solving first, the conversation last. */
export const TYPE_RANK: Record<KitStageType, number> = { questions: 0, simulation: 1, codebase: 2, live: 3 };

export const DIFFICULTY_LABEL: Record<Difficulty, string> = { easy: "Easy", medium: "Medium", hard: "Hard" };

export const TYPE_LABEL: Record<KitStageType, string> = {
  questions: "Multiple-choice test",
  simulation: "Simulation challenge",
  codebase: "Codebase fix",
  live: "Live interview",
};

/** What each kind of interview is and how it works, for the hiring team. Short points. */
export const TYPE_GUIDE: Record<KitStageType, { title: string; intro: string; how: string[]; scored: string }> = {
  questions: {
    title: "Multiple-choice test",
    intro: "A short, timed set of questions written for this role and your company's values.",
    how: [
      "Questions are real situations your team could face, with constraints and trade-offs to weigh",
      "The candidate sees one question at a time and can't go back",
      "You choose the kinds of questions and how many of each",
    ],
    scored: "Marked automatically: right answers out of the total.",
  },
  simulation: {
    title: "Simulation challenge",
    intro: "The candidate writes the decision logic for a live system and watches it run.",
    how: [
      "Set in an operational world such as payment routing or a parking facility",
      "Conditions change while it runs: outages, surges, rising costs",
      "Tests systems thinking, handling failure and working with changing data",
    ],
    scored: "Graded automatically against hidden test scenarios, out of 100.",
  },
  codebase: {
    title: "Codebase fix",
    intro: "The candidate finds and fixes a bug in a small, real-looking project in the browser.",
    how: [
      "They read unfamiliar code, run it and trace the fault",
      "No setup: the editor and preview open in the browser",
      "Shows how they debug, not what they've memorised",
    ],
    scored: "Hidden tests run on submit; you read the change and mark advance, hold or reject.",
  },
  live: {
    title: "Live interview",
    intro: "A spoken conversation, like a video call, with an AI interviewer from your team.",
    how: [
      "The candidate joins from their browser with a microphone; the camera is optional",
      "The interviewer sets a realistic situation at your company and asks follow-up questions",
      "It covers the topics you set and ends on time",
    ],
    scored: "Two independent reviewers score the transcript against your criteria, quoting the candidate. You see points per criterion.",
  },
};

/** Kinds of multiple-choice question a team can ask for. "custom" lets them describe their own. */
export const QUESTION_CATEGORIES = [
  { id: "situational", label: "Situational", description: "A realistic situation at your company with constraints and competing priorities. The candidate picks the best course of action." },
  { id: "technical", label: "Technical / coding", description: "Applying the role's tools and skills to a concrete problem: reading a code snippet, spotting a bug, choosing an approach." },
  { id: "behavioural", label: "Behavioural", description: "How they handle ownership, mistakes, deadlines and teamwork, judged against your company's values." },
  { id: "communication", label: "Communication", description: "Choosing the clearest, most appropriate way to explain, write or respond to a colleague, client or customer." },
  { id: "reasoning", label: "Numerical and logical reasoning", description: "Short problems with numbers, estimates or logic, set in your company's day-to-day work." },
  { id: "domain", label: "Industry knowledge", description: "Understanding of your industry, customers and the trade-offs particular to them." },
  { id: "custom", label: "Your own type", description: "Describe the kind of question you want." },
] as const;
export type QuestionCategoryId = (typeof QUESTION_CATEGORIES)[number]["id"];

export function compareStages(a: { type: KitStageType; difficulty: Difficulty }, b: { type: KitStageType; difficulty: Difficulty }) {
  return DIFFICULTY_RANK[a.difficulty] - DIFFICULTY_RANK[b.difficulty] || TYPE_RANK[a.type] - TYPE_RANK[b.type];
}

/** Common roles for the picker; teams can type any other. */
export const ROLE_GROUPS: { group: string; roles: string[] }[] = [
  {
    group: "Engineering",
    roles: [
      "Frontend engineer",
      "Backend engineer",
      "Full-stack engineer",
      "Mobile engineer",
      "Data engineer",
      "Machine learning engineer",
      "DevOps / platform engineer",
      "QA engineer",
    ],
  },
  { group: "Design", roles: ["Product designer", "Brand designer", "UX researcher"] },
  { group: "Product and data", roles: ["Product manager", "Data analyst"] },
  { group: "Business", roles: ["Sales", "Customer success", "Marketing", "Operations"] },
];
