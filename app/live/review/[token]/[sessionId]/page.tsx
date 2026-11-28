import type { Metadata } from "next";
import { notFound } from "next/navigation";

import { PageLayout } from "@/features/engine/application/components/PageLayout";
import { formatDate } from "@/features/assessment/review/format";
import { RescoreButton } from "@/features/live-interview/RescoreButton";
import { Scorecard } from "@/features/live-interview/Scorecard";
import { verifyLinkToken } from "@/lib/assessment/server/link";
import { liveInterviewsEnabled } from "@/lib/live-interview/flag";
import { getLiveInterviewStore } from "@/lib/live-interview/server/store";

export const dynamic = "force-dynamic";
export const metadata: Metadata = { title: "Live interview call — CTRL", robots: { index: false } };

export default async function LiveReviewSessionPage({ params }: { params: Promise<{ token: string; sessionId: string }> }) {
  if (!liveInterviewsEnabled()) notFound();
  const { token, sessionId } = await params;
  const id = verifyLinkToken("live-review", token);
  if (!id) notFound();
  const store = getLiveInterviewStore();
  const [interview, session] = await Promise.all([store.getInterview(id), store.getSession(id, sessionId).catch(() => undefined)]);
  if (!interview || !session) notFound();

  return (
    <PageLayout
      title={session.candidate.name}
      subtitle={`${session.candidate.email} · ${formatDate(session.startedAt)}`}
      backLabel="All calls"
      backHref={`/live/review/${token}`}
      className="max-w-6xl pb-16"
    >
      <div className="space-y-6 px-6 sm:px-10">
        {session.notes.length > 0 && (
          <section className="rounded-card border border-line p-5 text-sm dark:border-zinc-800">
            <h2 className="font-medium">Topics the interviewer covered</h2>
            <ul className="mt-2 space-y-1 text-ink-60 dark:text-zinc-400">
              {session.notes.map((n, i) => <li key={i}><span className="font-medium text-ink dark:text-zinc-200">{n.topic}:</span> {n.summary}</li>)}
            </ul>
          </section>
        )}
        {session.report ? (
          <Scorecard
            report={session.report}
            competencies={interview.brief.competencies}
            transcript={session.transcript}
            flags={session.flags}
            camera={session.camera}
            actions={
              session.report.results.some((r) => r.status === "error") ? <RescoreButton token={token} sessionId={session.id} /> : undefined
            }
          />
        ) : session.status === "in_progress" ? (
          <p className="rounded-lg border border-dashed border-zinc-300 p-8 text-center text-sm text-zinc-500 dark:border-zinc-700">
            This call has not finished yet.
          </p>
        ) : (
          <div className="space-y-3 rounded-lg border border-dashed border-zinc-300 p-8 text-center text-sm text-zinc-500 dark:border-zinc-700">
            <p>Scoring did not complete for this call. The transcript is saved.</p>
            <div className="flex justify-center"><RescoreButton token={token} sessionId={session.id} /></div>
          </div>
        )}
      </div>
    </PageLayout>
  );
}
