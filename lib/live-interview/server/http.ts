import { verifyLinkToken } from "@/lib/assessment/server/link";
import { ServiceError } from "@/lib/assessment/server/service";

import { liveInterviewsEnabled } from "../flag";
import { GeminiNotConfiguredError } from "./geminiToken";
import { getLiveInterviewStore, type LiveInterviewStore } from "./store";

export { readJson } from "@/lib/assessment/server/http";

export function interviewIdFromToken(kind: "live-candidate" | "live-review", token: string): string {
  const id = verifyLinkToken(kind, token);
  if (!id) throw new ServiceError("not_found", "Link not found.");
  return id;
}

/** Wrap a live-interview route: feature flag, store, and errors as JSON. */
export async function respondLive(run: (store: LiveInterviewStore) => Promise<Response>): Promise<Response> {
  try {
    if (!liveInterviewsEnabled()) throw new ServiceError("not_found", "Not found.");
    return await run(getLiveInterviewStore());
  } catch (error) {
    if (error instanceof ServiceError) {
      return Response.json({ error: error.message, code: error.code }, { status: error.status });
    }
    if (error instanceof GeminiNotConfiguredError) {
      return Response.json({ error: error.message, code: "not_configured" }, { status: 503 });
    }
    const message = error instanceof Error ? error.message : "Unexpected error.";
    console.error("[live-interview]", error);
    const notConfigured = message.startsWith("Assessment storage is not configured");
    return Response.json(
      { error: notConfigured ? message : "Something went wrong starting the interview." },
      { status: notConfigured ? 503 : 500 },
    );
  }
}
