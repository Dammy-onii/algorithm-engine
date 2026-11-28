import { ServiceError } from "@/lib/assessment/server/service";
import { getDemoInterview } from "@/lib/live-interview/demos";
import { scoreTranscript } from "@/lib/live-interview/scoring";
import { readJson, respondLive } from "@/lib/live-interview/server/http";
import { sanitizeCamera } from "@/lib/live-interview/server/service";
import { sanitizeFlags, sanitizeTurns } from "@/lib/live-interview/transcript";

export const maxDuration = 300;

interface Context {
  params: Promise<{ demoId: string }>;
}

/** Score a demo call and return the report to the person who took it. */
export async function POST(request: Request, { params }: Context) {
  return respondLive(async () => {
    const demo = getDemoInterview((await params).demoId);
    if (!demo) throw new ServiceError("not_found", "Demo not found.");
    const body = await readJson(request);
    const turns = sanitizeTurns(body.transcript);
    const flags = sanitizeFlags(body.flags);
    const camera = sanitizeCamera(body.camera);
    return Response.json({ transcript: turns, flags, camera, report: await scoreTranscript(demo.brief, turns, flags, camera) });
  });
}
