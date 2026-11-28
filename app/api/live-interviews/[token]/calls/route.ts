import { interviewIdFromToken, readJson, respondLive } from "@/lib/live-interview/server/http";
import { startCall } from "@/lib/live-interview/server/service";

interface Context {
  params: Promise<{ token: string }>;
}

/** Start (or reconnect to) the candidate's call. Returns a short-lived Gemini token, never the API key. */
export async function POST(request: Request, { params }: Context) {
  return respondLive(async (store) => {
    const id = interviewIdFromToken("live-candidate", (await params).token);
    return Response.json(await startCall(store, id, await readJson(request)));
  });
}
