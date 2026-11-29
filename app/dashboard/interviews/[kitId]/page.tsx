import type { Metadata } from "next";
import Link from "next/link";
import { notFound, redirect } from "next/navigation";

import { CopyLink } from "@/features/account/CopyLink";
import { KitSettingsForm, type EditableStage } from "@/features/account/KitSettingsForm";
import { Nav } from "@/features/landing/components/Nav";
import { Eyebrow } from "@/features/landing/components/primitives";
import { currentOwnerId } from "@/lib/account/owner";
import { getKitRepository } from "@/lib/kits/repository";
import { getLiveInterviewStore } from "@/lib/live-interview/server/store";
import { kitCandidatePath, kitSettings, STAGE_MINUTES } from "@/lib/live-interview/setup/kit";
import type { KitStage } from "@/lib/live-interview/setup/kitTypes";

export const dynamic = "force-dynamic";
export const metadata: Metadata = { title: "Interview settings — CTRL", robots: { index: false } };

/** What a part covers, for the team's reference. */
function details(stage: KitStage): string[] {
  if (stage.type === "questions") {
    const counts = new Map<string, number>();
    for (const q of stage.questions ?? []) counts.set(q.category ?? "Questions", (counts.get(q.category ?? "Questions") ?? 0) + 1);
    return [`${stage.questions?.length ?? 0} questions`, ...[...counts].map(([category, n]) => `${n} ${category.toLowerCase()}`)].slice(0, 6);
  }
  if (stage.type === "live") return (stage.grading ?? []).map((g) => `${g.name} · ${g.points} pts`);
  if (stage.type === "simulation") return [stage.summary, `${stage.challengeIds?.length ?? 1} ${stage.challengeIds?.length === 1 ? "challenge" : "challenges"}`];
  return [stage.summary];
}

export default async function KitSettingsPage({ params }: { params: Promise<{ kitId: string }> }) {
  const { kitId } = await params;
  const owner = await currentOwnerId();
  if (!owner) redirect(`/login?next=/dashboard/interviews/${encodeURIComponent(kitId)}`);
  const kit = await getKitRepository().getKit(kitId).catch(() => undefined);
  if (!kit || kit.ownerId !== owner) notFound();

  const settings = await kitSettings(kit, getLiveInterviewStore());
  const stages: EditableStage[] = kit.stages.map((stage, i) => ({
    ...settings[i],
    difficulty: stage.difficulty,
    details: details(stage).filter(Boolean),
    bounds: STAGE_MINUTES[stage.type],
  }));
  const gutter = "px-5 sm:px-10 lg:px-16 2xl:px-22";

  return (
    <div className="site-light min-h-screen">
      <Nav />
      <main className={`border-t border-line pt-10 pb-16 ${gutter}`}>
        <Link href={`/dashboard#kit-${kit.id}`} className="text-sm text-ink-60 hover:text-ink">← Dashboard</Link>
        <div className="mt-6 flex flex-wrap items-end justify-between gap-6">
          <div className="min-w-0">
            <Eyebrow>{kit.company} · interview settings</Eyebrow>
            <h1 className="mt-3 text-3xl font-medium tracking-[-0.03em] sm:text-4xl">{kit.title}</h1>
          </div>
          <div className="w-full max-w-md">
            <p className="mb-1.5 text-xs text-ink-40">Candidate link</p>
            <CopyLink path={kitCandidatePath(kit.id)} />
          </div>
        </div>
        <KitSettingsForm kitId={kit.id} title={kit.title} stages={stages} />
      </main>
    </div>
  );
}
