/**
 * Live (voice) interviews: an interviewer writes a brief, a Gemini Live agent runs the
 * spoken interview with the candidate, and Claude and Gemini score the transcript
 * independently afterwards. See docs/LIVE_INTERVIEWS.md.
 */

export interface Competency {
  id: string;
  name: string;
  /** Relative importance, 1–5. Used for the weighted overall score. */
  weight: number;
  /** Signals of a strong answer. */
  lookFor: string[];
  /** Signals of a weak or worrying answer. */
  redFlags: string[];
}

export interface KnowledgeItem {
  title: string;
  content: string;
}

export interface InterviewBrief {
  /** The role being hired for, e.g. "Senior backend engineer, payments". */
  role: string;
  company: string;
  /** How the agent introduces itself and how it sounds. */
  persona: { name: string; tone: string };
  durationMinutes: number;
  competencies: Competency[];
  /** Facts the agent may share or rely on. It must not state facts outside this. */
  knowledgeBase: KnowledgeItem[];
  /** Topics the agent has to reach before ending. */
  mustCover: string[];
  /** Things the agent must never tell the candidate. */
  doNotReveal: string[];
  /** Whether the candidate's camera is used for integrity signals. Defaults to "required". */
  camera?: CameraSetting;
}

export type CameraSetting = "off" | "optional" | "required";

export interface LiveInterview {
  id: string;
  title: string;
  brief: InterviewBrief;
  createdAt: number;
}

export type Speaker = "interviewer" | "candidate";

export interface TranscriptTurn {
  speaker: Speaker;
  text: string;
  /** Milliseconds since the call started. */
  at: number;
  /** When the last words of this turn were transcribed (ms since start). */
  endAt?: number;
  /** Candidate turns: how long they took to start answering after the interviewer stopped speaking. */
  delayMs?: number;
}

export type IntegrityFlagKind =
  | "long_pause"
  | "other_voice"
  | "reading"
  | "typing"
  | "coached"
  | "other"
  // Camera (measured in the candidate's browser, or seen by the interviewer)
  | "looked_away"
  | "repeated_glances"
  | "reading_pattern"
  | "no_face"
  | "multiple_faces"
  | "phone_or_notes";

/** Something noticed during the call that a reviewer may want to check. Never proof of cheating. */
export interface IntegrityFlag {
  /** Milliseconds since the call started. */
  at: number;
  /** "timing"/"camera": measured by the app. "interviewer": noticed by the AI interviewer. */
  source: "timing" | "camera" | "interviewer";
  kind: IntegrityFlagKind;
  detail: string;
  /** For long pauses: how long the candidate was silent. */
  seconds?: number;
}

/** What face tracking measured during the call. No video or images are stored. */
export interface CameraSummary {
  /** Share of analysed time a face was in view, 0–1. */
  faceVisible: number;
  /** Seconds the candidate was speaking while the camera was analysed. */
  answeringSeconds: number;
  /** Share of answering time spent looking away from the screen, 0–1. */
  lookingAwayWhileAnswering: number;
  longestLookAwaySeconds: number;
  /** Glances away of a second or more, by direction (candidate's left/right). */
  glances: Partial<Record<"left" | "right" | "up" | "down", number>>;
  noFaceSeconds: number;
  multipleFacesSeconds: number;
  /** Stretches where eye movement looked like reading lines of text while answering. */
  readingEpisodes: number;
}

export type ConcernLevel = "none" | "low" | "medium" | "high";

export interface IntegrityAssessment {
  level: ConcernLevel;
  /** Plain-language explanation, including innocent explanations considered. */
  summary: string;
  /** Verified quotes that look scripted, read aloud or coached. */
  signals: Evidence[];
}

/** Written by the agent through its mark_topic_covered tool during the call. */
export interface TopicNote {
  topic: string;
  summary: string;
  at: number;
}

export type Recommendation = "advance" | "hold" | "reject";

export interface Evidence {
  /** 1-based index into the transcript. */
  turn: number;
  quote: string;
  explanation: string;
}

export interface CompetencyScore {
  competencyId: string;
  /** 1–5, or 0 when there was not enough verifiable evidence to score. */
  score: number;
  rationale: string;
  /** Only quotes that were found word-for-word in the candidate's turns. */
  evidence: Evidence[];
}

export type ScorerId = "claude" | "gemini";

export interface ScorerResult {
  scorer: ScorerId;
  model: string;
  status: "ok" | "error";
  error?: string;
  competencies: CompetencyScore[];
  summary: string;
  strengths: string[];
  concerns: string[];
  recommendation: Recommendation | null;
  /** Quotes the model gave that were not in the transcript and were thrown out. */
  droppedEvidence: number;
  /** Whether the answers looked like the candidate's own; separate from the skill scores. */
  integrity?: IntegrityAssessment;
}

export interface CombinedCompetency {
  competencyId: string;
  scores: Partial<Record<ScorerId, number>>;
  /** Mean of the scorers that found evidence; null when none did. */
  average: number | null;
  /** True when the scorers differ by 2 or more points: a human should look closely. */
  disagreement: boolean;
}

export interface ScoreReport {
  createdAt: number;
  results: ScorerResult[];
  combined: CombinedCompetency[];
  /** Weighted mean of the combined averages, 1–5, or null. */
  overall: number | null;
}

export interface CandidateIdentity {
  name: string;
  email: string;
}

export interface LiveSession {
  id: string;
  interviewId: string;
  candidate: CandidateIdentity;
  startedAt: number;
  endedAt?: number;
  status: "in_progress" | "ended" | "scored";
  transcript: TranscriptTurn[];
  notes: TopicNote[];
  flags?: IntegrityFlag[];
  camera?: CameraSummary;
  report?: ScoreReport;
  /** The interview-link attempt this call belongs to (kits). */
  attemptId?: string;
  /** The criteria as they were when the call started, so later edits don't relabel old scores. */
  competencies?: Competency[];
  /** Their points too (1–20 each, same order). */
  grading?: { name: string; points: number }[];
}
