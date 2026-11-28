import { interviewIdFromToken, readJson, respondLive } from "@/lib/live-interview/server/http";
import { saveTranscript } from "@/lib/live-interview/server/service";

interface Context {
  params: Promise<{ token: string; sessionId: string }>;
}

/** Periodic save of the transcript and the agent's topic notes during the call. */
export async function POST(request: Request, { params }: Context) {
  return respondLive(async (store) => {
    const { token, sessionId } = await params;
    await saveTranscript(store, interviewIdFromToken("live-candidate", token), sessionId, await readJson(request));
    return Response.json({ ok: true });
  });
}
