"use client";

import { useSyncExternalStore } from "react";

/**
 * The candidate working through an interview kit. The kit page (/k/…) writes it to
 * sessionStorage; each part, embedded in the kit page, reads it to skip asking for
 * the name and email again and to tag results with the attempt.
 */
export interface KitCandidate {
  name: string;
  email: string;
  attemptToken: string;
}

const KEY = "ctrl:kit-candidate";
const EVENT = "ctrl:storage";

function read(storage: "local" | "session", key: string): string | null {
  try {
    return (storage === "local" ? localStorage : sessionStorage).getItem(key);
  } catch {
    return null;
  }
}

export function writeStored(storage: "local" | "session", key: string, value: unknown) {
  try {
    const target = storage === "local" ? localStorage : sessionStorage;
    if (value === null) target.removeItem(key);
    else target.setItem(key, JSON.stringify(value));
  } catch {
    // Storage blocked: the page still works, it just won't remember.
  }
  window.dispatchEvent(new Event(EVENT));
}

function subscribe(callback: () => void) {
  window.addEventListener(EVENT, callback);
  window.addEventListener("storage", callback);
  return () => {
    window.removeEventListener(EVENT, callback);
    window.removeEventListener("storage", callback);
  };
}

/** A JSON value in browser storage, kept in sync across components. Null on the server. */
export function useStored<T>(storage: "local" | "session", key: string): T | null {
  const raw = useSyncExternalStore(subscribe, () => read(storage, key), () => null);
  if (!raw) return null;
  try {
    return JSON.parse(raw) as T;
  } catch {
    return null;
  }
}

export function useKitCandidate(): KitCandidate | null {
  return useStored<KitCandidate>("session", KEY);
}

export function setKitCandidate(candidate: KitCandidate | null) {
  writeStored("session", KEY, candidate);
}

/** For non-React callers (e.g. the simulation submit request). */
export function readKitCandidate(): KitCandidate | null {
  const raw = read("session", KEY);
  try {
    return raw ? (JSON.parse(raw) as KitCandidate) : null;
  } catch {
    return null;
  }
}

/** Message a part sends to the interview page (its parent frame) once it's submitted. */
export const PART_DONE_MESSAGE = "ctrl:part-done";

/** Tell the interview page this part is submitted, so it can mark it done and go back to the list. */
export function notifyPartDone() {
  try {
    if (window.parent !== window) window.parent.postMessage({ type: PART_DONE_MESSAGE, path: window.location.pathname }, window.location.origin);
  } catch {
    // Not inside the interview page: nothing to tell.
  }
}
