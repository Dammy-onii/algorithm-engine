"use client";

import { useEffect, useState, useSyncExternalStore } from "react";

import { useKitCandidate, useStored, writeStored } from "@/lib/live-interview/setup/kitCandidate";

/**
 * The time limit on a set of simulation challenges taken from an interview link.
 * The limit comes from the link (`/i/<id>?limit=<minutes>`); the clock starts when the
 * candidate opens their first challenge and keeps running across the set's pages and
 * reloads. Kept in this browser, per candidate attempt.
 */
interface StoredTimer {
  limitMinutes: number;
  startedAt?: number;
}

export interface AssignmentTimer {
  limitMinutes: number;
  /** Null until the candidate opens their first challenge. */
  leftMs: number | null;
  expired: boolean;
}

const noop = () => () => {};

function useTimerKey(assignmentId: string | undefined) {
  const candidate = useKitCandidate();
  // Browser storage isn't readable while hydrating; wait, or the timer is filed under the wrong candidate.
  const hydrated = useSyncExternalStore(noop, () => true, () => false);
  return assignmentId && hydrated ? `ctrl:sim-timer:${assignmentId}:${candidate?.attemptToken ?? "solo"}` : null;
}

/** Remember the set's time limit (on the set's overview page). */
export function useRememberAssignmentLimit(assignmentId: string, limitMinutes: number | undefined) {
  const key = useTimerKey(assignmentId);
  const stored = useStored<StoredTimer>("local", key ?? "ctrl:no-timer");
  useEffect(() => {
    if (!key || !limitMinutes || stored?.limitMinutes === limitMinutes) return;
    writeStored("local", key, { ...stored, limitMinutes });
  }, [key, limitMinutes, stored]);
}

/** The running clock for a set; `start` begins it (on a challenge page). Null when the set has no limit. */
export function useAssignmentTimer(assignmentId: string | undefined, start: boolean): AssignmentTimer | null {
  const key = useTimerKey(assignmentId);
  const stored = useStored<StoredTimer>("local", key ?? "ctrl:no-timer");
  const [now, setNow] = useState(() => Date.now());

  useEffect(() => {
    if (start && key && stored?.limitMinutes && !stored.startedAt) writeStored("local", key, { ...stored, startedAt: Date.now() });
  }, [start, key, stored]);

  useEffect(() => {
    if (!stored?.startedAt) return;
    const timer = setInterval(() => setNow(Date.now()), 1000);
    return () => clearInterval(timer);
  }, [stored?.startedAt]);

  if (!key || !stored?.limitMinutes) return null;
  if (!stored.startedAt) return { limitMinutes: stored.limitMinutes, leftMs: null, expired: false };
  const leftMs = stored.startedAt + stored.limitMinutes * 60_000 - now;
  return { limitMinutes: stored.limitMinutes, leftMs: Math.max(0, leftMs), expired: leftMs <= 0 };
}
