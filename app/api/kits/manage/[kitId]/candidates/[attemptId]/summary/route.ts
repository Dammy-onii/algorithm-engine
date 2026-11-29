import { currentOwnerId } from "@/lib/account/owner";
import { candidateDetail, candidateDigest } from "@/lib/kits/candidate";
import { getKitRepository } from "@/lib/kits/repository";
import { writeCandidateSummary } from "@/lib/kits/summary";
import { liveInterviewsEnabled } from "@/lib/live-interview/flag";
import { SetupFailedError } from "@/lib/live-interview/setup/analyze";

export const maxDuration = 90;

/** Write (or rewrite) the hiring team's summary of one candidate and keep it with their attempt. */
export async function POST(_request: Request, { params }: { params: Promise<{ kitId: string; attemptId: string }> }) {
  try {
    if (!liveInterviewsEnabled()) return Response.json({ error: "Not found." }, { status: 404 });
    const owner = await currentOwnerId();
    if (!owner) return Response.json({ error: "Sign in first." }, { status: 401 });
    const { kitId, attemptId } = await params;
    const kits = getKitRepository();
    const kit = await kits.getKit(kitId).catch(() => undefined);
    const attempt = kit && kit.ownerId === owner ? await kits.getAttempt(attemptId).catch(() => undefined) : undefined;
    if (!kit || !attempt || attempt.kitId !== kit.id) return Response.json({ error: "Candidate not found." }, { status: 404 });
    const summary = await writeCandidateSummary(candidateDigest(kit, await candidateDetail(kit, attempt)));
    await kits.saveSummary(attempt.id, summary);
    return Response.json({ summary });
  } catch (error) {
    if (error instanceof SetupFailedError) return Response.json({ error: error.message }, { status: 502 });
    console.error("[kit] candidate summary", error);
    return Response.json({ error: "Couldn't write the summary." }, { status: 500 });
  }
}
