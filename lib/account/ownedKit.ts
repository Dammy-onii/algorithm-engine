import { notFound, redirect } from "next/navigation";

import { getKitRepository } from "@/lib/kits/repository";
import type { InterviewKit } from "@/lib/live-interview/setup/kitTypes";

import { currentOwnerId } from "./owner";

/** The signed-in team's interview, for their dashboard pages. Sends others to log in, or a 404. */
export async function ownedKitOrExit(kitId: string, here: string): Promise<InterviewKit> {
  const owner = await currentOwnerId();
  if (!owner) redirect(`/login?next=${encodeURIComponent(here)}`);
  const kit = await getKitRepository().getKit(kitId).catch(() => undefined);
  if (!kit || kit.ownerId !== owner) notFound();
  return kit;
}
