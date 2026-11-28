import { GoogleGenAI, ThinkingLevel } from "@google/genai";
import { z } from "zod";

import type { CameraSummary, IntegrityFlag, InterviewBrief, ScorerResult, TranscriptTurn } from "../types";
import { buildScoringRequest, failedResult, normalizeResult, SCORING_SYSTEM_PROMPT, ScoreSchema } from "./shared";

// Fast, and reliably available on the free tier. With billing on, a stronger model such as
// GEMINI_SCORING_MODEL=gemini-4-carbon (Google's strongest reasoning model) is worth trying.
export const DEFAULT_GEMINI_SCORING_MODEL = "gemini-3.5-flash-lite";
// Used when the main model is busy or out of quota. Set GEMINI_SCORING_BACKUP_MODEL to
// change it, or to "" to turn it off.
export const DEFAULT_GEMINI_BACKUP_MODEL = "gemini-3.1-flash-lite";

function describeError(error: unknown, model: string): string {
  const message = error instanceof Error ? error.message : "Unknown error.";
  if (/RESOURCE_EXHAUSTED|"code":\s*429/.test(message)) {
    return /limit: 0/.test(message)
      ? `Your Gemini plan has no quota for ${model}. Enable billing on the key or set GEMINI_SCORING_MODEL to a model your plan includes.`
      : `Gemini quota exceeded for ${model}; try again later.`;
  }
  if (isTransient(message)) return `Gemini (${model}) is busy right now. Try scoring again in a minute.`;
  if (/NOT_FOUND|"code":\s*404/.test(message)) return `Gemini model ${model} was not found. Check GEMINI_SCORING_MODEL.`;
  if (/API_KEY_INVALID|"code":\s*(401|403)/.test(message)) return "Gemini rejected the API key. Check GEMINI_API_KEY.";
  return message.slice(0, 300);
}

/** Overload, server errors and short-term rate limits: worth trying again later. */
function isTransient(message: string): boolean {
  if (/"code":\s*(500|502|503|504)|UNAVAILABLE|INTERNAL|DEADLINE_EXCEEDED|fetch failed|ECONNRESET/.test(message)) return true;
  return /"code":\s*429|RESOURCE_EXHAUSTED/.test(message) && !/limit: 0/.test(message);
}

function responseJsonSchema() {
  const schema = { ...(z.toJSONSchema(ScoreSchema) as Record<string, unknown>) };
  delete schema.$schema; // Gemini wants the schema body only
  return schema;
}

async function scoreOnce(
  ai: GoogleGenAI,
  model: string,
  brief: InterviewBrief,
  transcript: TranscriptTurn[],
  flags: IntegrityFlag[],
  camera: CameraSummary | undefined,
): Promise<ScorerResult> {
  const response = await ai.models.generateContent({
    model,
    contents: buildScoringRequest(brief, transcript, flags, camera),
    config: {
      systemInstruction: SCORING_SYSTEM_PROMPT,
      responseMimeType: "application/json",
      responseJsonSchema: responseJsonSchema(),
      thinkingConfig: { thinkingLevel: ThinkingLevel.HIGH },
    },
  });
  const text = response.text;
  if (!text) return failedResult("gemini", model, "Gemini returned an empty response.");
  const parsed = ScoreSchema.safeParse(JSON.parse(text));
  if (!parsed.success) return failedResult("gemini", model, "Gemini's response did not match the score format.");
  return normalizeResult("gemini", model, brief, transcript, parsed.data);
}

/**
 * Score with a Gemini text model (not the Live model), using JSON-schema output. If the
 * main model is busy or has no quota, the backup model scores instead; the result
 * records which model actually did it.
 */
export async function scoreWithGemini(
  brief: InterviewBrief,
  transcript: TranscriptTurn[],
  flags: IntegrityFlag[] = [],
  camera?: CameraSummary,
): Promise<ScorerResult> {
  const primary = process.env.GEMINI_SCORING_MODEL || DEFAULT_GEMINI_SCORING_MODEL;
  const backup = process.env.GEMINI_SCORING_BACKUP_MODEL ?? DEFAULT_GEMINI_BACKUP_MODEL;
  const apiKey = process.env.GEMINI_API_KEY;
  if (!apiKey) return failedResult("gemini", primary, "Gemini is not configured: set GEMINI_API_KEY in .env.local.");

  // The SDK retries overload and server errors itself. Its defaults (5 attempts, up to
  // 60 s apart) can stall a reviewer for minutes, so keep it short and bounded.
  const ai = new GoogleGenAI({
    apiKey,
    httpOptions: { timeout: 120_000, retryOptions: { attempts: 3, initialDelay: 2, maxDelay: 8 } },
  });
  try {
    return await scoreOnce(ai, primary, brief, transcript, flags, camera);
  } catch (error) {
    const message = error instanceof Error ? error.message : "";
    const worthBackup = isTransient(message) || /limit: 0/.test(message);
    if (!backup || backup === primary || !worthBackup) return failedResult("gemini", primary, describeError(error, primary));
    try {
      return await scoreOnce(ai, backup, brief, transcript, flags, camera);
    } catch (backupError) {
      return failedResult("gemini", backup, `${describeError(error, primary)} The backup model also failed: ${describeError(backupError, backup)}`);
    }
  }
}
