import { createLinkToken } from "@/lib/assessment/server/link";
import { readJson, respondLive } from "@/lib/live-interview/server/http";
import { createInterview } from "@/lib/live-interview/server/service";

/** Create a live interview from a brief. Returns the candidate link and the private review link. */
export async function POST(request: Request) {
  return respondLive(async (store) => {
    const interview = await createInterview(store, await readJson(request));
    return Response.json({
      id: interview.id,
      candidatePath: `/live/${createLinkToken("live-candidate", interview.id)}`,
      reviewPath: `/live/review/${createLinkToken("live-review", interview.id)}`,
    });
  });
}
