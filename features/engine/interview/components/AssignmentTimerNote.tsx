"use client";

import { useAssignmentTimer, useRememberAssignmentLimit } from "@/lib/interview/assignmentTimer";

const clock = (ms: number) => {
  const s = Math.ceil(ms / 1000);
  return `${Math.floor(s / 60)}:${String(s % 60).padStart(2, "0")}`;
};

/** On a set's overview page: remembers the time limit from the link and explains it. */
export function AssignmentTimerNote({ assignmentId, limitMinutes, challengeCount }: { assignmentId: string; limitMinutes?: number; challengeCount: number }) {
  useRememberAssignmentLimit(assignmentId, limitMinutes);
  const timer = useAssignmentTimer(assignmentId, false);
  if (!timer) return null;
  return (
    <div className={`rounded-lg border px-4 py-3 text-sm ${timer.expired ? "border-rose-200 bg-rose-50 text-rose-800" : "border-zinc-200 bg-white dark:border-zinc-700 dark:bg-zinc-900"}`}>
      {timer.expired ? (
        <p className="font-medium">Time&apos;s up for {challengeCount === 1 ? "this challenge" : "these challenges"}. Carry on to the next part of your interview.</p>
      ) : timer.leftMs === null ? (
        <p>
          <span className="font-semibold">{timer.limitMinutes} minutes</span> for {challengeCount === 1 ? "this challenge" : `these ${challengeCount} challenges`}. The
          timer starts when you open {challengeCount === 1 ? "it" : "the first one"} and keeps running if you leave the page. When it runs out, the challenge
          you&apos;re on is submitted for you.
        </p>
      ) : (
        <p>
          <span className="font-mono font-semibold">{clock(timer.leftMs)}</span> left for {challengeCount === 1 ? "this challenge" : "these challenges"}.
        </p>
      )}
    </div>
  );
}
