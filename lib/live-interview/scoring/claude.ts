import Anthropic from "@anthropic-ai/sdk";
import { zodOutputFormat } from "@anthropic-ai/sdk/helpers/zod";

import type { CameraSummary, IntegrityFlag, InterviewBrief, ScorerResult, TranscriptTurn } from "../types";
import { buildScoringRequest, failedResult, normalizeResult, SCORING_SYSTEM_PROMPT, ScoreSchema } from "./shared";

// Fast and inexpensive. Set CLAUDE_SCORING_MODEL=claude-opus-5-5 for the most careful scoring.
export const DEFAULT_CLAUDE_MODEL = "claude-haiku-5-5";

/**
 * Score with Claude. Credentials come from ANTHROPIC_API_KEY (or the SDK's other
 * sources). Claude Haiku has no server-side refusal fallback, so a decline is reported
 * as an error and Gemini's score still stands.
 */
export async function scoreWithClaude(
  brief: InterviewBrief,
  transcript: TranscriptTurn[],
  flags: IntegrityFlag[] = [],
  camera?: CameraSummary,
): Promise<ScorerResult> {
  const model = process.env.CLAUDE_SCORING_MODEL || DEFAULT_CLAUDE_MODEL;
  try {
    const client = new Anthropic({ timeout: 150_000, maxRetries: 2 });
    const response = await client.messages.parse({
      model,
      max_tokens: 16000,
      thinking: { type: "adaptive" },
      // Haiku's default effort is medium; judging a whole interview deserves more care.
      output_config: { effort: "high", format: zodOutputFormat(ScoreSchema) },
      system: SCORING_SYSTEM_PROMPT,
      messages: [{ role: "user", content: buildScoringRequest(brief, transcript, flags, camera) }],
    });
    if (response.stop_reason === "refusal") {
      return failedResult("claude", model, "Claude declined to score this transcript.");
    }
    if (response.stop_reason === "max_tokens") {
      return failedResult("claude", model, "Claude ran out of output space before finishing.");
    }
    if (!response.parsed_output) return failedResult("claude", model, "Claude's response did not match the score format.");
    return normalizeResult("claude", response.model, brief, transcript, response.parsed_output);
  } catch (error) {
    if (error instanceof Anthropic.AuthenticationError) {
      return failedResult("claude", model, "Claude is not configured: set ANTHROPIC_API_KEY in .env.local.");
    }
    if (error instanceof Anthropic.RateLimitError) return failedResult("claude", model, "Claude is rate limited; try again shortly.");
    if (error instanceof Anthropic.APIError) return failedResult("claude", model, `Claude API error ${error.status ?? ""}: ${error.message}`);
    const message = error instanceof Error ? error.message : "Unknown error.";
    if (/api key|apiKey|authToken|credentials/i.test(message)) {
      return failedResult("claude", model, "Claude is not configured: set ANTHROPIC_API_KEY in .env.local.");
    }
    return failedResult("claude", model, message);
  }
}
