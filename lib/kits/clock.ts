import { verifyLinkToken } from "@/lib/assessment/server/link";
import { ServiceError } from "@/lib/assessment/server/service";
import type { InterviewKit, KitAttempt, KitStage } from "@/lib/live-interview/setup/kitTypes";

import { getKitRepository, type KitRepository } from "./repository";

/**
 * The interview's clock, kept on the server. It starts when the candidate enters their
 * details and runs for the kit's total minutes. Parts check it before they accept work,
 * so clearing the browser or switching devices doesn't buy more time.
 */

/** Work that lands just after the deadline (the browser's own hand-in) still counts. */
export const DEADLINE_GRACE_MS = 90_000;

export const kitMinutes = (kit: InterviewKit) => kit.stages.reduce((sum, stage) => sum + stage.minutes, 0);

/** The attempt's deadline; attempts from before the server clock use the kit's current length. */
export function deadlineOf(attempt: KitAttempt, kit: InterviewKit): number {
  return attempt.deadlineAt ?? attempt.startedAt + kitMinutes(kit) * 60_000;
}

/** Finished by the candidate, or out of time. */
export function attemptClosed(attempt: KitAttempt, kit: InterviewKit, now = Date.now()): boolean {
  return Boolean(attempt.finishedAt) || now > deadlineOf(attempt, kit) + DEADLINE_GRACE_MS;
}

/** What the candidate's browser needs to show the clock: the server's deadline and its "now". */
export function clockView(attempt: KitAttempt, kit: InterviewKit) {
  const deadlineAt = deadlineOf(attempt, kit);
  const serverNow = Date.now();
  return {
    startedAt: attempt.startedAt,
    deadlineAt,
    serverNow,
    finished: Boolean(attempt.finishedAt),
    timedOut: !attempt.finishedAt && serverNow >= deadlineAt,
  };
}

export interface KitPartContext {
  attempt: KitAttempt;
  kit: InterviewKit;
  stage: KitStage;
  deadlineAt: number;
}

/**
 * The kit attempt behind a part's request, when the part is opened from an interview link.
 * Undefined when there is no (valid) attempt token or the part isn't in that kit, so
 * stand-alone links keep working as before.
 */
export async function kitPart(
  attemptToken: unknown,
  matches: (stage: KitStage) => boolean,
  kits: KitRepository = getKitRepository(),
): Promise<KitPartContext | undefined> {
  if (typeof attemptToken !== "string") return undefined;
  const id = verifyLinkToken("kit-attempt", attemptToken);
  const attempt = id ? await kits.getAttempt(id).catch(() => undefined) : undefined;
  const kit = attempt ? await kits.getKit(attempt.kitId).catch(() => undefined) : undefined;
  const stage = kit?.stages.find(matches);
  if (!attempt || !kit || !stage) return undefined;
  return { attempt, kit, stage, deadlineAt: deadlineOf(attempt, kit) };
}

/** Refuse new work once the candidate has finished or their time is up. */
export function assertOpen(part: KitPartContext, now = Date.now()) {
  if (part.attempt.finishedAt) throw new ServiceError("already_submitted", "You've already finished this interview.");
  if (now > part.deadlineAt + DEADLINE_GRACE_MS) throw new ServiceError("expired", "Time's up for this interview, so this part can't be started or submitted.");
}
