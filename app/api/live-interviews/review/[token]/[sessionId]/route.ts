import { interviewIdFromToken, respondLive } from "@/lib/live-interview/server/http";
import { rescoreCall } from "@/lib/live-interview/server/service";

export const maxDuration = 300;

interface Context {
  params: Promise<{ token: string; sessionId: string }>;
}

/** Reviewer: score a finished call again. Needs the private review token. */
export async function POST(_request: Request, { params }: Context) {
  return respondLive(async (store) => {
    const { token, sessionId } = await params;
    const session = await rescoreCall(store, interviewIdFromToken("live-review", token), sessionId);
    return Response.json({ overall: session.report?.overall ?? null });
  });
}
