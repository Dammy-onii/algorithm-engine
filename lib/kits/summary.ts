import Anthropic from "@anthropic-ai/sdk";
import { zodOutputFormat } from "@anthropic-ai/sdk/helpers/zod";
import { z } from "zod";

import { DEFAULT_SETUP_MODEL, SetupFailedError, SetupNotConfiguredError } from "@/lib/live-interview/setup/analyze";
import type { CandidateSummary } from "@/lib/live-interview/setup/kitTypes";

const SummarySchema = z.object({
  headline: z.string().describe("One sentence: how this candidate did overall and whether to move them forward."),
  overview: z.string().describe("Two to four sentences on how they performed across the parts, citing the results."),
  strengths: z.array(z.string()).describe("Up to four specific strengths shown in their answers and work."),
  concerns: z.array(z.string()).describe("Up to four specific gaps or risks, each tied to a result."),
  nextSteps: z.array(z.string()).describe("Up to three concrete things to probe or do next (e.g. a follow-up question)."),
});

const SYSTEM = `You write a short candidate summary for a hiring team, from the candidate's results in a multi-part interview (multiple-choice tests, simulation challenges, code fixes, a live interview).

- Write plainly for recruiters and hiring managers: short sentences, no jargon, no scores they can't see in the results.
- Base every point on the results given. Never invent facts, quotes or experience. If a part wasn't done, say so.
- Judge what the candidate showed in their answers and work, never questions they asked.
- Don't mention AI, models or "reviewers" by name; refer to "the live interview" or "the test".
- Be fair and specific. Don't decide for the team: suggest, with reasons.
- Refer to the candidate by their first name or as "they". Never guess their gender from their name.`;

/** Write the hiring team's summary of one candidate from their results digest. */
export async function writeCandidateSummary(digest: string): Promise<CandidateSummary> {
  const client = new Anthropic({ timeout: 60_000, maxRetries: 2 });
  try {
    const response = await client.messages.parse({
      model: process.env.COMPANY_SETUP_MODEL || DEFAULT_SETUP_MODEL,
      max_tokens: 4000,
      output_config: { effort: "low", format: zodOutputFormat(SummarySchema) },
      system: SYSTEM,
      messages: [{ role: "user", content: `<results>\n${digest}\n</results>\n\nWrite the summary.` }],
    });
    const out = response.parsed_output;
    if (response.stop_reason === "refusal" || !out) throw new SetupFailedError("Couldn't write the summary. Try again.");
    const trim = (items: string[], n: number) => items.map((s) => s.trim()).filter(Boolean).slice(0, n);
    return {
      headline: out.headline.trim(),
      overview: out.overview.trim(),
      strengths: trim(out.strengths, 4),
      concerns: trim(out.concerns, 4),
      nextSteps: trim(out.nextSteps, 3),
      at: Date.now(),
    };
  } catch (error) {
    if (error instanceof SetupFailedError) throw error;
    if (error instanceof Anthropic.AuthenticationError) throw new SetupNotConfiguredError("The model is not configured: set ANTHROPIC_API_KEY.");
    if (error instanceof Anthropic.RateLimitError) throw new SetupFailedError("We're busy right now. Try again in a minute.");
    throw error;
  }
}
