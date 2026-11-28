import { interviewIdFromToken, readJson, respondLive } from "@/lib/live-interview/server/http";
import { finishCall } from "@/lib/live-interview/server/service";

// Scoring runs two models in parallel and can take a minute or two.
export const maxDuration = 300;

interface Context {
  params: Promise<{ token: string; sessionId: string }>;
}

/** End the call and score it. The candidate only gets a confirmation, never the scores. */
export async function POST(request: Request, { params }: Context) {
  return respondLive(async (store) => {
    const { token, sessionId } = await params;
    await finishCall(store, interviewIdFromToken("live-candidate", token), sessionId, await readJson(request));
    return Response.json({ ok: true });
  });
}
