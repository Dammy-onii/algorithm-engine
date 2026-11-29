import { getAssessmentStore } from "@/lib/assessment/storage";
import type { Session } from "@/lib/assessment/types";
import { getLiveInterviewStore } from "@/lib/live-interview/server/store";
import type { InterviewKit } from "@/lib/live-interview/setup/kitTypes";
import type { LiveSession } from "@/lib/live-interview/types";

import type { StageSessions } from "./dashboard";

/** Every live call and codebase session behind a kit's parts, keyed by the part's refId. */
export async function loadKitSessions(kit: InterviewKit): Promise<StageSessions> {
  const liveStore = getLiveInterviewStore();
  const assessmentStore = getAssessmentStore();
  const live = new Map<string, LiveSession[]>();
  const codebase = new Map<string, Session[]>();
  await Promise.all(
    kit.stages.map(async (stage) => {
      if (stage.type === "live") live.set(stage.refId, await liveStore.listSessions(stage.refId).catch(() => []));
      if (stage.type === "codebase") codebase.set(stage.refId, await assessmentStore.listSessions(stage.refId).catch(() => []));
    }),
  );
  return { live, codebase };
}
