import type { Metadata } from "next";
import { notFound } from "next/navigation";

import { KitCandidateFlow } from "@/features/live-interview/KitCandidateFlow";
import { getKitRepository } from "@/lib/kits/repository";
import { liveInterviewsEnabled } from "@/lib/live-interview/flag";
import { loadKit, publicStages } from "@/lib/live-interview/setup/kit";

export const dynamic = "force-dynamic";
export const metadata: Metadata = { title: "Your interview — CTRL", robots: { index: false } };

/** The one link a candidate gets: every part of the interview runs inside this page. */
export default async function KitCandidatePage({ params }: { params: Promise<{ token: string }> }) {
  if (!liveInterviewsEnabled()) notFound();
  const { token } = await params;
  const kit = await loadKit(getKitRepository(), token);
  if (!kit) notFound();
  return <KitCandidateFlow kitToken={token} title={kit.title} company={kit.company} stages={publicStages(kit)} />;
}
