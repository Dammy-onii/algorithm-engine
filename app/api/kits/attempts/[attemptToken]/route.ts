import { ServiceError } from "@/lib/assessment/server/service";
import { getKitRepository } from "@/lib/kits/repository";
import { attemptStatus, finishAttempt } from "@/lib/live-interview/setup/kit";

type Context = { params: Promise<{ attemptToken: string }> };

/** The server's clock for this attempt: deadline, server time, finished or timed out. */
export async function GET(_request: Request, { params }: Context) {
  try {
    return Response.json(await attemptStatus(getKitRepository(), (await params).attemptToken), { headers: { "cache-control": "no-store" } });
  } catch (error) {
    if (error instanceof ServiceError) return Response.json({ error: error.message }, { status: error.status });
    console.error("[kit] attempt status", error);
    return Response.json({ error: "Couldn't load that." }, { status: 500 });
  }
}

/** The candidate finished, or their time ran out. */
export async function PATCH(_request: Request, { params }: Context) {
  try {
    await finishAttempt(getKitRepository(), (await params).attemptToken);
    return Response.json({ ok: true });
  } catch (error) {
    if (error instanceof ServiceError) return Response.json({ error: error.message }, { status: error.status });
    console.error("[kit] finish attempt", error);
    return Response.json({ error: "Couldn't save that." }, { status: 500 });
  }
}
