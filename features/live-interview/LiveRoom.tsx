"use client";

import { useCallback, useEffect, useRef, useState } from "react";

import type { CameraSetting, CameraSummary, Competency, IntegrityFlag, ScoreReport, TranscriptTurn } from "@/lib/live-interview/types";
import { mergeRescore } from "@/lib/live-interview/scoring/shared";

import { CandidateCamera } from "./camera";
import { Scorecard } from "./Scorecard";
import { useLiveCall, type CallResult, type CallSetup } from "./useLiveCall";

type Mode =
  | { kind: "demo"; demoId: string; competencies: Competency[] }
  | { kind: "candidate"; token: string };

interface Props {
  mode: Mode;
  title: string;
  role: string;
  company: string;
  interviewerName: string;
  durationMinutes: number;
  /** Whether the brief turns the camera off, makes it optional or requires it. */
  camera?: CameraSetting;
}

type Phase = "intro" | "call" | "saving" | "done";

async function postJson<T>(url: string, body: unknown): Promise<T> {
  const response = await fetch(url, { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify(body) });
  const data = (await response.json().catch(() => ({}))) as T & { error?: string };
  if (!response.ok) throw new Error(data.error ?? `Request failed (${response.status}).`);
  return data;
}

function clock(ms: number) {
  const s = Math.max(0, Math.floor(ms / 1000));
  return `${Math.floor(s / 60)}:${String(s % 60).padStart(2, "0")}`;
}

const sessionKey = (token: string) => `ctrl-live-session:${token}`;

function readSavedSession(token: string): string | undefined {
  try {
    return localStorage.getItem(sessionKey(token)) ?? undefined;
  } catch {
    return undefined;
  }
}

/** The candidate's side of a live voice interview (also used for demos). */
export function LiveRoom({ mode, title, role, company, interviewerName, durationMinutes, camera: cameraSetting = "optional" }: Props) {
  const [phase, setPhase] = useState<Phase>("intro");
  const [name, setName] = useState("");
  const [email, setEmail] = useState("");
  const [consent, setConsent] = useState(false);
  const [showCaptions, setShowCaptions] = useState(true);
  const [failure, setFailure] = useState<string | null>(null);
  const [demoResult, setDemoResult] = useState<{
    report: ScoreReport;
    transcript: TranscriptTurn[];
    flags: IntegrityFlag[];
    camera?: CameraSummary;
  } | null>(null);
  const [wantCamera, setWantCamera] = useState(cameraSetting !== "off");
  const [cameraStream, setCameraStream] = useState<MediaStream | null>(null);
  const [cameraNote, setCameraNote] = useState<string | null>(null);
  const cameraOnRef = useRef(false);
  const selfView = useRef<HTMLVideoElement>(null);
  const [rescoring, setRescoring] = useState(false);
  const sessionIdRef = useRef<string | undefined>(undefined);

  const base = mode.kind === "candidate" ? `/api/live-interviews/${mode.token}/calls` : `/api/live-interviews/demo/${mode.demoId}`;

  const getSetup = useCallback(async (): Promise<CallSetup> => {
    const camera = cameraOnRef.current;
    if (mode.kind === "demo") return postJson<CallSetup>(base, { camera });
    const saved = sessionIdRef.current ?? readSavedSession(mode.token);
    const data = await postJson<CallSetup & { sessionId: string }>(base, { name, email, sessionId: saved, camera });
    sessionIdRef.current = data.sessionId;
    try {
      localStorage.setItem(sessionKey(mode.token), data.sessionId);
    } catch {
      // private mode: reconnecting after a reload won't be possible, the call still works
    }
    return data;
  }, [mode, base, name, email]);

  const onCheckpoint = useCallback(
    (result: CallResult) => {
      if (mode.kind !== "candidate" || !sessionIdRef.current) return;
      void postJson(`${base}/${sessionIdRef.current}`, result).catch(() => undefined);
    },
    [mode.kind, base],
  );

  const onEnded = useCallback(
    async (result: CallResult) => {
      setPhase("saving");
      try {
        if (mode.kind === "candidate") {
          if (sessionIdRef.current) await postJson(`${base}/${sessionIdRef.current}/finish`, result);
        } else {
          setDemoResult(await postJson(`${base}/score`, { transcript: result.transcript, flags: result.flags, camera: result.camera }));
        }
      } catch (err) {
        setFailure(err instanceof Error ? err.message : "Could not save the interview.");
      }
      setPhase("done");
    },
    [mode.kind, base],
  );

  const call = useLiveCall({ getSetup, onCheckpoint, onEnded });
  const captionsEnd = useRef<HTMLDivElement>(null);
  useEffect(() => {
    // Braces matter: newer browsers return a Promise from scrollIntoView, and an
    // effect must return nothing or a cleanup function.
    captionsEnd.current?.scrollIntoView({ block: "end" });
  }, [call.transcript]);

  const canJoin = consent && (mode.kind === "demo" || (name.trim() && email.includes("@")));

  // Show the candidate their own camera during the call.
  useEffect(() => {
    if (selfView.current && cameraStream) selfView.current.srcObject = cameraStream;
  }, [cameraStream, phase, call.status]);

  async function join() {
    setCameraNote(null);
    let callCamera: { camera: CandidateCamera; video: HTMLVideoElement } | undefined;
    if (wantCamera && cameraSetting !== "off") {
      const camera = new CandidateCamera();
      try {
        const stream = await camera.open();
        // An off-screen video element feeds face tracking; the self-view is separate.
        const video = document.createElement("video");
        video.muted = true;
        video.playsInline = true;
        video.srcObject = stream;
        await video.play();
        callCamera = { camera, video };
        setCameraStream(stream);
      } catch {
        camera.stop();
        if (cameraSetting === "required") {
          setCameraNote("This interview needs your camera. Allow camera access for this site and try again.");
          return;
        }
        setCameraNote("Camera access was blocked, so the call will continue with audio only.");
      }
    }
    cameraOnRef.current = Boolean(callCamera);
    setPhase("call");
    await call.start(callCamera);
  }

  if (phase === "intro" || (phase === "call" && call.status === "error")) {
    return (
      <div className="mx-auto w-full max-w-xl px-6 py-12">
        <p className="font-mono text-[11px] uppercase tracking-[0.16em] text-ink-40">Live interview · {company}</p>
        <h1 className="mt-3 text-3xl font-medium tracking-[-0.02em] text-ink dark:text-zinc-50">{title}</h1>
        <p className="mt-3 text-base leading-relaxed text-ink-60 dark:text-zinc-400">
          A spoken conversation of about {durationMinutes} minutes with {interviewerName}, an AI interviewer, for the role of {role}.
          Use headphones if you can, find a quiet spot, and talk as you would in a normal interview.
        </p>
        <ul className="mt-5 space-y-1.5 text-sm text-ink-60 dark:text-zinc-400">
          <li>• Your browser will ask to use your microphone.</li>
          <li>• The call is transcribed. {mode.kind === "demo" ? "At the end you'll see how two AI models scored it." : "The hiring team reviews the transcript and makes the decision."}</li>
          <li>• You can interrupt the interviewer, ask questions, or end the call at any time.</li>
        </ul>

        {mode.kind === "candidate" && (
          <div className="mt-6 grid gap-3">
            <input className="rounded-md border border-line bg-paper px-3 py-2 text-sm dark:border-zinc-700 dark:bg-zinc-900" placeholder="Your name" value={name} onChange={(e) => setName(e.target.value)} />
            <input className="rounded-md border border-line bg-paper px-3 py-2 text-sm dark:border-zinc-700 dark:bg-zinc-900" placeholder="Email" type="email" value={email} onChange={(e) => setEmail(e.target.value)} />
          </div>
        )}

        {cameraSetting !== "off" && (
          <div className="mt-5 rounded-md border border-line p-3 text-sm dark:border-zinc-800">
            {cameraSetting === "required" ? (
              <p className="font-medium text-ink dark:text-zinc-100">This interview uses your camera.</p>
            ) : (
              <label className="flex items-center gap-2 font-medium text-ink dark:text-zinc-100">
                <input type="checkbox" checked={wantCamera} onChange={(e) => setWantCamera(e.target.checked)} />
                Turn on my camera
              </label>
            )}
            <p className="mt-1 text-ink-60 dark:text-zinc-400">
              Your camera helps confirm the answers are your own: your browser checks where you&apos;re looking and whether anyone else
              is in view, and the interviewer sees an occasional still image. No video is recorded or stored, and nothing about your
              appearance is assessed.
            </p>
          </div>
        )}

        <label className="mt-5 flex items-start gap-2 text-sm text-ink-60 dark:text-zinc-400">
          <input type="checkbox" className="mt-1" checked={consent} onChange={(e) => setConsent(e.target.checked)} />
          <span>
            I understand I&apos;m speaking with an AI interviewer and agree to the call being recorded as a transcript
            {cameraSetting !== "off" && (cameraSetting === "required" || wantCamera) ? ", with camera checks as described above," : ""}
            {mode.kind === "demo" ? " and sent to Google and Anthropic for scoring" : " for the hiring team"}.
          </span>
        </label>

        {cameraNote && <p className="mt-4 rounded-md bg-amber-50 p-3 text-sm text-amber-900 dark:bg-amber-950 dark:text-amber-200">{cameraNote}</p>}

        {call.error && <p className="mt-4 rounded-md bg-rose-50 p-3 text-sm text-rose-800 dark:bg-rose-950 dark:text-rose-200">{call.error}</p>}

        <button
          type="button"
          disabled={!canJoin}
          onClick={join}
          className="mt-6 inline-flex items-center gap-2 rounded-full bg-ink px-6 py-3 text-sm font-medium text-paper transition-opacity disabled:opacity-40 dark:bg-zinc-100 dark:text-zinc-900"
        >
          {call.status === "error" ? "Try again" : "Join the call"}
        </button>
      </div>
    );
  }

  if (phase === "saving" || phase === "done") {
    return (
      <div className="mx-auto w-full max-w-6xl px-6 py-12">
        {phase === "saving" ? (
          <div className="mx-auto max-w-xl text-center">
            <div className="mx-auto h-10 w-10 animate-spin rounded-full border-2 border-line border-t-ink dark:border-zinc-700 dark:border-t-zinc-100" />
            <p className="mt-4 text-base text-ink-60 dark:text-zinc-400">
              {mode.kind === "demo" ? "Claude and Gemini are scoring your interview. This can take a minute or two…" : "Saving your interview…"}
            </p>
          </div>
        ) : failure ? (
          <div className="mx-auto max-w-xl">
            <h1 className="text-2xl font-medium text-ink dark:text-zinc-50">Something went wrong</h1>
            <p className="mt-3 text-ink-60 dark:text-zinc-400">{failure}</p>
          </div>
        ) : mode.kind === "candidate" ? (
          <div className="mx-auto max-w-xl text-center">
            <h1 className="text-3xl font-medium text-ink dark:text-zinc-50">Thanks, you&apos;re all done.</h1>
            <p className="mt-3 text-ink-60 dark:text-zinc-400">The {company} team will review your interview and be in touch. You can close this page.</p>
          </div>
        ) : demoResult ? (
          <>
            <h1 className="mb-6 text-3xl font-medium tracking-[-0.02em] text-ink dark:text-zinc-50">How your interview was scored</h1>
            <Scorecard
              report={demoResult.report}
              competencies={mode.competencies}
              transcript={demoResult.transcript}
              flags={demoResult.flags}
              camera={demoResult.camera}
              actions={
                demoResult.report.results.some((r) => r.status === "error") ? (
                  <button
                    type="button"
                    disabled={rescoring}
                    onClick={async () => {
                      setRescoring(true);
                      try {
                        const next = await postJson<{ report: ScoreReport; transcript: TranscriptTurn[]; flags: IntegrityFlag[] }>(`${base}/score`, {
                          transcript: demoResult.transcript,
                          flags: demoResult.flags,
                          camera: demoResult.camera,
                        });
                        setDemoResult({ ...next, report: mergeRescore({ competencies: mode.competencies }, demoResult.report, next.report) });
                      } catch {
                        // keep the previous result; its error message still shows
                      } finally {
                        setRescoring(false);
                      }
                    }}
                    className="rounded-full bg-ink px-5 py-2 text-sm font-medium text-paper disabled:opacity-50 dark:bg-zinc-100 dark:text-zinc-900"
                  >
                    {rescoring ? "Scoring… (up to a couple of minutes)" : "Score again"}
                  </button>
                ) : undefined
              }
            />
          </>
        ) : null}
      </div>
    );
  }

  const statusLabel =
    call.status === "connecting" ? "Connecting…" : call.status === "reconnecting" ? "Reconnecting…" : call.agentSpeaking ? `${interviewerName} is speaking` : "Listening";

  return (
    <div className="relative mx-auto flex w-full max-w-3xl flex-col items-center px-6 py-10">
      {cameraStream && (
        <video
          ref={selfView}
          autoPlay
          muted
          playsInline
          aria-label="Your camera"
          className="absolute right-6 top-6 h-24 w-32 -scale-x-100 rounded-lg border border-line object-cover shadow-sm dark:border-zinc-700"
        />
      )}
      <p className="font-mono text-[11px] uppercase tracking-[0.16em] text-ink-40">{title}</p>
      <div className="relative mt-10 flex h-44 w-44 items-center justify-center">
        <span
          className={`absolute inset-0 rounded-full bg-signal/20 transition-transform duration-300 ${call.agentSpeaking ? "scale-110 animate-pulse" : "scale-90"}`}
          aria-hidden="true"
        />
        <span className="relative flex h-32 w-32 items-center justify-center rounded-full bg-ink text-4xl font-medium text-paper dark:bg-zinc-100 dark:text-zinc-900">
          {interviewerName.slice(0, 1)}
        </span>
      </div>
      <p className="mt-6 text-lg font-medium text-ink dark:text-zinc-100" aria-live="polite">{statusLabel}</p>
      {cameraNote && <p className="mt-1 text-xs text-ink-40">{cameraNote}</p>}
      <p className="mt-1 font-mono text-sm tabular-nums text-ink-40">
        {clock(call.elapsedMs)} / {durationMinutes}:00
      </p>

      <div className="mt-6 flex items-center gap-3">
        <div className="h-2 w-28 overflow-hidden rounded-full bg-line dark:bg-zinc-800" title="Your microphone level">
          <div className="h-full bg-emerald-500 transition-[width] duration-100" style={{ width: `${call.muted ? 0 : Math.round(call.micLevel * 100)}%` }} />
        </div>
        <button
          type="button"
          onClick={() => call.setMuted(!call.muted)}
          className="rounded-full border border-line px-4 py-2 text-sm text-ink dark:border-zinc-700 dark:text-zinc-100"
        >
          {call.muted ? "Unmute" : "Mute"}
        </button>
        <button type="button" onClick={() => setShowCaptions((v) => !v)} className="rounded-full border border-line px-4 py-2 text-sm text-ink dark:border-zinc-700 dark:text-zinc-100">
          {showCaptions ? "Hide captions" : "Captions"}
        </button>
        <button type="button" onClick={call.hangUp} className="rounded-full bg-rose-600 px-5 py-2 text-sm font-medium text-white">
          End call
        </button>
      </div>

      {showCaptions && (
        <div className="mt-8 h-64 w-full overflow-y-auto rounded-card border border-line bg-paper p-4 text-sm dark:border-zinc-800 dark:bg-zinc-900">
          {call.transcript.length === 0 ? (
            <p className="text-ink-40">Captions appear here.</p>
          ) : (
            call.transcript.map((turn, i) => (
              <p key={i} className={`mb-2 ${turn.speaker === "candidate" ? "text-ink dark:text-zinc-100" : "text-ink-60 dark:text-zinc-400"}`}>
                <span className="font-medium">{turn.speaker === "candidate" ? "You" : interviewerName}:</span> {turn.text}
              </p>
            ))
          )}
          <div ref={captionsEnd} />
        </div>
      )}
    </div>
  );
}
