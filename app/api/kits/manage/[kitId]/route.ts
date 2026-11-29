import { currentOwnerId } from "@/lib/account/owner";
import { readJson } from "@/lib/assessment/server/http";
import { getKitRepository } from "@/lib/kits/repository";
import { liveInterviewsEnabled } from "@/lib/live-interview/flag";
import { getLiveInterviewStore } from "@/lib/live-interview/server/store";
import { kitSettings, updateKitSettings } from "@/lib/live-interview/setup/kit";

/** The interview's owner saves its settings (name, each part's title, time limit and camera rule). */
export async function PATCH(request: Request, { params }: { params: Promise<{ kitId: string }> }) {
  try {
    if (!liveInterviewsEnabled()) return Response.json({ error: "Not found." }, { status: 404 });
    const owner = await currentOwnerId();
    if (!owner) return Response.json({ error: "Sign in first." }, { status: 401 });
    const { kitId } = await params;
    const kits = getKitRepository();
    const kit = await kits.getKit(kitId).catch(() => undefined);
    if (!kit || kit.ownerId !== owner) return Response.json({ error: "Interview not found." }, { status: 404 });
    const live = getLiveInterviewStore();
    const updated = await updateKitSettings(kits, live, kit, await readJson(request));
    return Response.json({ title: updated.title, stages: await kitSettings(updated, live) });
  } catch (error) {
    console.error("[kit] update settings", error);
    return Response.json({ error: "Couldn't save the settings." }, { status: 500 });
  }
}
