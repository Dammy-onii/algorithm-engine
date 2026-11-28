import type { CameraSummary, IntegrityFlag, InterviewBrief, ScoreReport, TranscriptTurn } from "../types";
import { scoreWithClaude } from "./claude";
import { scoreWithGemini } from "./gemini";
import { combineResults } from "./shared";

/**
 * Score a finished call with Claude and Gemini independently and in parallel. Neither
 * sees the other's answer. A scorer that fails is reported as an error; the other's
 * result still stands.
 */
export async function scoreTranscript(
  brief: InterviewBrief,
  transcript: TranscriptTurn[],
  flags: IntegrityFlag[] = [],
  camera?: CameraSummary,
): Promise<ScoreReport> {
  const candidateWords = transcript
    .filter((t) => t.speaker === "candidate")
    .reduce((n, t) => n + t.text.split(/\s+/).length, 0);
  if (candidateWords < 30) {
    // Too little to score; don't pay two models to say so.
    const empty = { competencies: [], summary: "", strengths: [], concerns: [], recommendation: null, droppedEvidence: 0 };
    const error = "The candidate said too little to score.";
    return combineResults(brief, [
      { scorer: "claude", model: "", status: "error", error, ...empty },
      { scorer: "gemini", model: "", status: "error", error, ...empty },
    ]);
  }
  const results = await Promise.all([scoreWithClaude(brief, transcript, flags, camera), scoreWithGemini(brief, transcript, flags, camera)]);
  return combineResults(brief, results);
}
