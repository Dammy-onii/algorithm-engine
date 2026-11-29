import type { Metadata } from "next";
import { notFound } from "next/navigation";

import { LiveRoom } from "@/features/live-interview/LiveRoom";
import { verifyLinkToken } from "@/lib/assessment/server/link";
import { liveInterviewsEnabled } from "@/lib/live-interview/flag";
import { getLiveInterviewStore } from "@/lib/live-interview/server/store";

export const dynamic = "force-dynamic";
export const metadata: Metadata = { title: "Live interview — CTRL", robots: { index: false } };

/** Candidate entry point: /live/<signed token>. Only public details of the brief reach the browser. */
export default async function LiveInterviewCandidatePage({ params }: { params: Promise<{ token: string }> }) {
  if (!liveInterviewsEnabled()) notFound();
  const { token } = await params;
  const id = verifyLinkToken("live-candidate", token);
  if (!id) notFound();
  const interview = await getLiveInterviewStore().getInterview(id);
  if (!interview) notFound();
  const { brief } = interview;
  return (
    <main className="min-h-screen bg-paper dark:bg-zinc-950">
      <LiveRoom
        mode={{ kind: "candidate", token }}
        title={interview.title}
        role={brief.role}
        company={brief.company}
        interviewerName={brief.persona.name}
        durationMinutes={brief.durationMinutes}
        camera={brief.camera ?? "required"}
      />
    </main>
  );
}
