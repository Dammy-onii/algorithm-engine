import { ServiceError } from "@/lib/assessment/server/service";
import { getDemoInterview } from "@/lib/live-interview/demos";
import { createLiveCredentials } from "@/lib/live-interview/server/geminiToken";
import { readJson, respondLive } from "@/lib/live-interview/server/http";
import { cameraAllowed } from "@/lib/live-interview/server/service";

interface Context {
  params: Promise<{ demoId: string }>;
}

/** Start a demo call. Demos are not stored, so this needs no database. */
export async function POST(request: Request, { params }: Context) {
  return respondLive(async () => {
    const demo = getDemoInterview((await params).demoId);
    if (!demo) throw new ServiceError("not_found", "Demo not found.");
    return Response.json({
      durationMinutes: demo.brief.durationMinutes,
      mustCover: demo.brief.mustCover,
      credentials: await createLiveCredentials(demo.brief, { camera: cameraAllowed(demo.brief, (await readJson(request)).camera) }),
    });
  });
}
