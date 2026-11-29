import { readJson } from "@/lib/assessment/server/http";
import { ServiceError } from "@/lib/assessment/server/service";
import { getKitRepository } from "@/lib/kits/repository";
import { liveInterviewsEnabled } from "@/lib/live-interview/flag";
import { startAttempt } from "@/lib/live-interview/setup/kit";

/** A candidate starts an interview kit with their name and email. */
export async function POST(request: Request, { params }: { params: Promise<{ token: string }> }) {
  try {
    if (!liveInterviewsEnabled()) throw new ServiceError("not_found", "Not found.");
    const result = await startAttempt(getKitRepository(), (await params).token, await readJson(request));
    return Response.json(result);
  } catch (error) {
    if (error instanceof ServiceError) return Response.json({ error: error.message }, { status: error.status });
    console.error("[kit] start attempt", error);
    return Response.json({ error: "Couldn't start the interview." }, { status: 500 });
  }
}
