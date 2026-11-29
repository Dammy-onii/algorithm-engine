import { ServiceError } from "@/lib/assessment/server/service";
import { getKitRepository } from "@/lib/kits/repository";
import { finishAttempt } from "@/lib/live-interview/setup/kit";

/** The candidate pressed Finish on the last part. */
export async function PATCH(_request: Request, { params }: { params: Promise<{ attemptToken: string }> }) {
  try {
    await finishAttempt(getKitRepository(), (await params).attemptToken);
    return Response.json({ ok: true });
  } catch (error) {
    if (error instanceof ServiceError) return Response.json({ error: error.message }, { status: error.status });
    console.error("[kit] finish attempt", error);
    return Response.json({ error: "Couldn't save that." }, { status: 500 });
  }
}
