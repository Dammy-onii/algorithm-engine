import type { Metadata } from "next";
import { notFound } from "next/navigation";

import { PageLayout } from "@/features/engine/application/components/PageLayout";
import { LiveRoom } from "@/features/live-interview/LiveRoom";
import { getDemoInterview } from "@/lib/live-interview/demos";
import { liveInterviewsEnabled } from "@/lib/live-interview/flag";

interface Props {
  params: Promise<{ demoId: string }>;
}

export async function generateMetadata({ params }: Props): Promise<Metadata> {
  const demo = getDemoInterview((await params).demoId);
  return { title: demo ? `${demo.title}: live interview demo — CTRL` : "Live interview — CTRL" };
}

/** Try a live voice interview; the scores are shown at the end. */
export default async function LiveInterviewDemoPage({ params }: Props) {
  if (!liveInterviewsEnabled()) notFound();
  const demo = getDemoInterview((await params).demoId);
  if (!demo) notFound();
  const { brief } = demo;
  return (
    <PageLayout title="CTRL" titleHref="/app" backLabel="All problems" backHref="/app" className="w-full max-w-none">
      <LiveRoom
        mode={{ kind: "demo", demoId: demo.id, competencies: brief.competencies }}
        title={demo.title}
        role={brief.role}
        company={brief.company}
        interviewerName={brief.persona.name}
        durationMinutes={brief.durationMinutes}
        camera={brief.camera ?? "optional"}
      />
    </PageLayout>
  );
}
