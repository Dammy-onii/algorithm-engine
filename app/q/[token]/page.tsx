import type { Metadata } from "next";
import { notFound } from "next/navigation";

import { QuestionTest } from "@/features/live-interview/QuestionTest";
import { getKitRepository } from "@/lib/kits/repository";
import { liveInterviewsEnabled } from "@/lib/live-interview/flag";
import { loadQuestionStage, publicQuestions } from "@/lib/live-interview/setup/kit";

export const dynamic = "force-dynamic";
export const metadata: Metadata = { title: "Questions — CTRL", robots: { index: false } };

/** A multiple-choice test inside a candidate's interview link. Answers stay on the server. */
export default async function QuestionTestPage({ params }: { params: Promise<{ token: string }> }) {
  if (!liveInterviewsEnabled()) notFound();
  const { token } = await params;
  const found = await loadQuestionStage(getKitRepository(), token);
  if (!found) notFound();
  return <QuestionTest token={token} title={found.stage.title} minutes={found.stage.minutes} questions={publicQuestions(found.stage)} />;
}
