import { ServiceError } from "@/lib/assessment/server/service";
import { liveInterviewsEnabled } from "@/lib/live-interview/flag";
import { SetupFailedError, SetupNotConfiguredError } from "@/lib/live-interview/setup/analyze";
import { draftQuestions } from "@/lib/live-interview/setup/questions";

export const maxDuration = 120;

const str = (value: unknown, max: number) => (typeof value === "string" ? value.trim().slice(0, max) : "");

/** Draft multiple-choice questions for a role. Body: { role, company, about, plan: [{ label, description, count }] }. */
export async function POST(request: Request) {
  try {
    if (!liveInterviewsEnabled()) throw new ServiceError("not_found", "Not found.");
    const body = (await request.json().catch(() => ({}))) as Record<string, unknown>;
    const role = str(body.role, 120);
    if (role.length < 2) throw new ServiceError("invalid", "Choose the role you're hiring for.");
    const plan = (Array.isArray(body.plan) ? body.plan : []).slice(0, 10).map((p) => {
      const item = (p ?? {}) as Record<string, unknown>;
      return { label: str(item.label, 60), description: str(item.description, 400), count: Number(item.count) };
    });
    const questions = await draftQuestions({ role, company: str(body.company, 120), about: str(body.about, 4000), plan });
    return Response.json({ questions });
  } catch (error) {
    if (error instanceof ServiceError) return Response.json({ error: error.message }, { status: error.status });
    if (error instanceof SetupFailedError) return Response.json({ error: error.message }, { status: 502 });
    console.error("[setup questions]", error);
    if (error instanceof SetupNotConfiguredError) return Response.json({ error: "Question writing isn't available right now." }, { status: 503 });
    return Response.json({ error: "Something went wrong writing the questions." }, { status: 500 });
  }
}
