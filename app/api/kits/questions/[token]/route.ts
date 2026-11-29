import { ServiceError } from "@/lib/assessment/server/service";
import { getKitRepository } from "@/lib/kits/repository";
import { submitQuestionAnswers } from "@/lib/live-interview/setup/kit";

/** A candidate hands in a multiple-choice test. Body: { attemptToken, answers: number[][], timedOut? }. */
export async function POST(request: Request, { params }: { params: Promise<{ token: string }> }) {
  try {
    const body = (await request.json().catch(() => ({}))) as Record<string, unknown>;
    await submitQuestionAnswers(getKitRepository(), (await params).token, body);
    return Response.json({ ok: true });
  } catch (error) {
    if (error instanceof ServiceError) return Response.json({ error: error.message }, { status: error.status });
    console.error("[kit questions]", error);
    return Response.json({ error: "We couldn't save your answers. Try again." }, { status: 500 });
  }
}
