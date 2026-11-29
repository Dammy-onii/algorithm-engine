"use client";

import { useCallback, useEffect, useRef, useState, type ReactNode } from "react";

import { notifyPartDone, useKitCandidate } from "@/lib/live-interview/setup/kitCandidate";
import { mergeRescore } from "@/lib/live-interview/scoring/shared";
import type { CameraSetting, CameraSummary, Competency, IntegrityFlag, ScoreReport, TranscriptTurn } from "@/lib/live-interview/types";

import { CandidateCamera } from "./camera";
import { Scorecard } from "./Scorecard";
import { Select } from "./Select";
import { playTestSound, useDevicePreview } from "./useDevicePreview";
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

const READY_PHRASE = "Hello, I'm ready for my interview.";
/** Average brightness (0–255) below which we suggest turning on a light. */
const DARK_LEVEL = 60;

async function postJson<T>(url: string, body: unknown): Promise<T> {
  const response = await fetch(url, { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify(body) });
  const data = (await response.json().catch(() => ({}))) as T & { error?: string };
  if (!response.ok) throw new Error(data.error ?? `Request failed (${response.status}).`);
  return data;
}

function clock(ms: number) {
  const s = Math.max(0, Math.floor(ms / 1000));
  return `${String(Math.floor(s / 60)).padStart(2, "0")}:${String(s % 60).padStart(2, "0")}`;
}

const sessionKey = (token: string) => `ctrl-live-session:${token}`;

function readSavedSession(token: string): string | undefined {
  try {
    return localStorage.getItem(sessionKey(token)) ?? undefined;
  } catch {
    return undefined;
  }
}

const initialsOf = (name: string) =>
  name
    .split(/\s+/)
    .filter(Boolean)
    .slice(0, 2)
    .map((p) => p[0]?.toUpperCase())
    .join("") || "You";

/* ----------------------------------------------------------------------------- icons */

const Icon = {
  mic: (
    <path d="M12 3a3 3 0 0 0-3 3v6a3 3 0 0 0 6 0V6a3 3 0 0 0-3-3Zm-7 9a7 7 0 0 0 14 0M12 19v2" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" />
  ),
  micOff: (
    <path d="M9 9v3a3 3 0 0 0 5.1 2.1M15 9.3V6a3 3 0 0 0-5.7-1.3M5 12a7 7 0 0 0 11.5 5.4M19 12a7 7 0 0 1-.6 2.8M12 19v2M3 3l18 18" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" />
  ),
  speaker: <path d="M4 9v6h4l5 4V5L8 9H4Zm12.5-.5a5 5 0 0 1 0 7M19 6a8.5 8.5 0 0 1 0 12" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" />,
  camera: <path d="M3 7h12v10H3zM15 10l6-3v10l-6-3" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinejoin="round" />,
  captions: <path d="M3 5h18v14H3zM10 10.5a2 2 0 1 0 0 3M17 10.5a2 2 0 1 0 0 3" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" />,
  phone: <path d="M3 14.5c5-4.7 13-4.7 18 0l-2.3 2.4-3.4-1.2v-2.5c-2.2-.7-4.4-.7-6.6 0v2.5l-3.4 1.2L3 14.5Z" fill="currentColor" />,
  info: <path d="M12 21a9 9 0 1 0 0-18 9 9 0 0 0 0 18Zm0-11v6m0-9h.01" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" />,
  clock: <path d="M12 21a9 9 0 1 0 0-18 9 9 0 0 0 0 18Zm0-13v5l3 2" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" />,
  hand: <path d="M8 12V6a1.5 1.5 0 0 1 3 0v5m0-6.5a1.5 1.5 0 0 1 3 0V11m0-4.5a1.5 1.5 0 0 1 3 0V13a7 7 0 0 1-7 7h-.5A6.5 6.5 0 0 1 4 15.6L3 13a1.5 1.5 0 0 1 2.7-1.2L8 15" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" />,
  lock: <path d="M6 11h12v9H6zM8.5 11V8a3.5 3.5 0 0 1 7 0v3" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinejoin="round" />,
  headphones: <path d="M4 15v-3a8 8 0 0 1 16 0v3M4 15h3v5H4zM17 15h3v5h-3z" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinejoin="round" />,
};

function Svg({ children, className = "h-5 w-5" }: { children: ReactNode; className?: string }) {
  return (
    <svg viewBox="0 0 24 24" className={className} aria-hidden="true">
      {children}
    </svg>
  );
}

/** A 5-bar mic meter. */
function MicBars({ level, light = false }: { level: number; light?: boolean }) {
  return (
    <span className="flex h-4 items-end gap-0.5" aria-hidden="true">
      {[0.08, 0.2, 0.35, 0.5, 0.7].map((threshold, i) => (
        <span
          key={i}
          className={`w-1 rounded-full transition-colors ${level > threshold ? (light ? "bg-white" : "bg-green-600") : light ? "bg-white/30" : "bg-line"}`}
          style={{ height: `${40 + i * 15}%` }}
        />
      ))}
    </span>
  );
}

type CheckState = "ok" | "todo" | "warn" | "off";

function CheckRow({ state, title, detail, badge, children }: { state: CheckState; title: string; detail: string; badge?: string; children?: ReactNode }) {
  const tone =
    state === "ok" ? "border-green-200 bg-green-50/60" : state === "warn" ? "border-rose-200 bg-rose-50/60" : "border-line bg-white";
  const mark =
    state === "ok" ? (
      <span className="flex h-6 w-6 items-center justify-center rounded-full bg-green-600 text-xs text-white">✓</span>
    ) : state === "warn" ? (
      <span className="flex h-6 w-6 items-center justify-center rounded-full bg-rose-600 text-xs font-bold text-white">!</span>
    ) : (
      <span className="flex h-6 w-6 items-center justify-center rounded-full border border-line text-ink-40">–</span>
    );
  return (
    <li className={`rounded-2xl border p-4 ${tone}`}>
      <div className="flex gap-3">
        <span className="shrink-0">{mark}</span>
        <div className="min-w-0 flex-1">
          <p className="text-sm">
            <span className="font-semibold">{title}:</span> <span className="text-ink-60">{detail}</span>
            {badge && <span className="ml-2 rounded-full bg-line-soft px-2 py-0.5 text-xs text-ink-60">{badge}</span>}
          </p>
          {children}
        </div>
      </div>
    </li>
  );
}

/* ---------------------------------------------------------------------------- room */

/** The candidate's side of a live voice interview (also used for demos): setup checks, then a video-call style room. */
export function LiveRoom({ mode, title, role, company, interviewerName, durationMinutes, camera: cameraSetting = "required" }: Props) {
  const [phase, setPhase] = useState<Phase>("intro");
  // Inside an interview kit the candidate already gave their name and email.
  const kitCandidate = useKitCandidate();
  const [nameEdit, setName] = useState<string | null>(null);
  const [emailEdit, setEmail] = useState<string | null>(null);
  const name = nameEdit ?? kitCandidate?.name ?? "";
  const email = emailEdit ?? kitCandidate?.email ?? "";
  const [consent, setConsent] = useState(false);
  const [tab, setTab] = useState<"checks" | "about">("checks");
  const [showCaptions, setShowCaptions] = useState(true);
  const [failure, setFailure] = useState<string | null>(null);
  const [demoResult, setDemoResult] = useState<{
    report: ScoreReport;
    transcript: TranscriptTurn[];
    flags: IntegrityFlag[];
    camera?: CameraSummary;
  } | null>(null);
  const [wantCamera, setWantCamera] = useState(cameraSetting !== "off");
  const [micId, setMicId] = useState("");
  const [cameraId, setCameraId] = useState("");
  const [brightness, setBrightness] = useState<number | null>(null);
  const [cameraStream, setCameraStream] = useState<MediaStream | null>(null);
  const [cameraNote, setCameraNote] = useState<string | null>(null);
  const cameraOnRef = useRef(false);
  const previewVideo = useRef<HTMLVideoElement>(null);
  const selfView = useRef<HTMLVideoElement>(null);
  const [rescoring, setRescoring] = useState(false);
  const sessionIdRef = useRef<string | undefined>(undefined);

  const videoWanted = wantCamera && cameraSetting !== "off";
  const preview = useDevicePreview({ enabled: phase === "intro", video: videoWanted, micId, cameraId });

  const base = mode.kind === "candidate" ? `/api/live-interviews/${mode.token}/calls` : `/api/live-interviews/demo/${mode.demoId}`;

  const getSetup = useCallback(async (): Promise<CallSetup> => {
    const camera = cameraOnRef.current;
    if (mode.kind === "demo") return postJson<CallSetup>(base, { camera });
    const saved = sessionIdRef.current ?? readSavedSession(mode.token);
    const data = await postJson<CallSetup & { sessionId: string }>(base, { name, email, sessionId: saved, camera, attemptToken: kitCandidate?.attemptToken });
    sessionIdRef.current = data.sessionId;
    try {
      localStorage.setItem(sessionKey(mode.token), data.sessionId);
    } catch {
      // private mode: reconnecting after a reload won't be possible, the call still works
    }
    return data;
  }, [mode, base, name, email, kitCandidate?.attemptToken]);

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
          notifyPartDone();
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

  // Setup screen: show the preview, and check the lighting once a second.
  useEffect(() => {
    const video = previewVideo.current;
    if (!video) return;
    video.srcObject = preview.stream;
    if (!preview.stream || !videoWanted) return;
    const canvas = document.createElement("canvas");
    canvas.width = 32;
    canvas.height = 18;
    const context = canvas.getContext("2d", { willReadFrequently: true });
    const timer = setInterval(() => {
      if (!context || video.readyState < 2) return;
      context.drawImage(video, 0, 0, canvas.width, canvas.height);
      const { data } = context.getImageData(0, 0, canvas.width, canvas.height);
      let sum = 0;
      for (let i = 0; i < data.length; i += 4) sum += 0.299 * data[i] + 0.587 * data[i + 1] + 0.114 * data[i + 2];
      setBrightness(sum / (data.length / 4));
    }, 1000);
    return () => clearInterval(timer);
  }, [preview.stream, videoWanted]);

  // In the call: the candidate's own camera tile.
  useEffect(() => {
    if (selfView.current && cameraStream) selfView.current.srcObject = cameraStream;
  }, [cameraStream, phase, call.status]);

  const cameraLive = Boolean(preview.stream?.getVideoTracks().some((t) => t.readyState === "live"));
  const detailsOk = mode.kind === "demo" || (name.trim().length > 1 && email.includes("@"));
  const cameraOk = cameraSetting !== "required" || cameraLive;
  const missing = [
    !preview.micHeard && "say the phrase so we can hear your microphone",
    !cameraOk && "turn on your camera",
    !detailsOk && "add your name and email",
    !consent && "tick the agreement",
  ].filter(Boolean) as string[];
  const remainingChecks = [!preview.micHeard, videoWanted && !cameraLive, videoWanted && brightness !== null && brightness < DARK_LEVEL].filter(Boolean).length;

  async function join() {
    setCameraNote(null);
    let callCamera: { camera: CandidateCamera; video: HTMLVideoElement } | undefined;
    if (videoWanted) {
      const camera = new CandidateCamera();
      try {
        const stream = await camera.open(cameraId || undefined);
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
        setCameraNote("Camera unavailable, so the call is audio only.");
      }
    }
    cameraOnRef.current = Boolean(callCamera);
    setPhase("call");
    await call.start(callCamera, micId || undefined);
  }

  /* ------------------------------------------------------------------ setup screen */
  if (phase === "intro" || (phase === "call" && call.status === "error")) {
    const field = "w-full rounded-xl border border-line bg-white px-4 py-3 text-sm outline-none transition focus:border-ink/40";
    return (
      <div className="site-light min-h-svh">
        <div className="mx-auto w-full max-w-6xl px-5 py-8 sm:px-8 lg:py-12">
          <p className="font-mono text-[11px] tracking-[0.16em] text-ink-40 uppercase">Live interview · {company}</p>
          <div className="mt-3 flex flex-wrap items-center gap-3">
            <h1 className="text-3xl font-medium tracking-[-0.03em] sm:text-4xl">{title}</h1>
            <span className="rounded-full bg-line-soft px-3 py-1 text-sm text-ink-60">{durationMinutes} min</span>
          </div>
          <p className="mt-2 max-w-3xl text-base text-ink-60">
            A spoken interview with {interviewerName}, an AI interviewer from {company}, for the {role} role.
          </p>

          <div className="mt-8 grid gap-8 lg:grid-cols-[minmax(0,1.45fr)_minmax(0,1fr)] lg:gap-10">
            {/* Preview and devices */}
            <div>
              <div className="relative aspect-video overflow-hidden rounded-2xl bg-[#202124]">
                <video ref={previewVideo} autoPlay muted playsInline className={`h-full w-full -scale-x-100 object-cover ${cameraLive ? "" : "hidden"}`} />
                {!cameraLive && (
                  <div className="absolute inset-0 flex flex-col items-center justify-center gap-3 text-white/70">
                    <span className="flex h-20 w-20 items-center justify-center rounded-full bg-white/10 text-2xl text-white">{initialsOf(name)}</span>
                    <span className="text-sm">{videoWanted ? (preview.error ? "Camera unavailable" : "Starting your camera…") : "Camera is off"}</span>
                  </div>
                )}
                <div className="absolute bottom-3 left-3 flex items-center gap-2 rounded-full bg-black/55 px-3 py-1.5 text-xs text-white">
                  <Svg className="h-3.5 w-3.5">{Icon.mic}</Svg>
                  <MicBars level={preview.level} light />
                </div>
              </div>

              <div className="mt-4 grid gap-4 sm:grid-cols-3">
                <div className="space-y-1.5">
                  <p className="flex items-center gap-1.5 text-xs font-medium text-ink-60"><Svg className="h-4 w-4">{Icon.mic}</Svg> Microphone</p>
                  <Select variant="sm" className="w-full" aria-label="Microphone" value={micId} onChange={(e) => setMicId(e.target.value)}>
                    <option value="">System default</option>
                    {preview.mics.map((d) => <option key={d.deviceId} value={d.deviceId}>{d.label || "Microphone"}</option>)}
                  </Select>
                </div>
                <div className="space-y-1.5">
                  <p className="flex items-center gap-1.5 text-xs font-medium text-ink-60"><Svg className="h-4 w-4">{Icon.speaker}</Svg> Speakers</p>
                  <button type="button" onClick={playTestSound} className="w-full rounded-full border border-line bg-white px-3.5 py-1.5 text-left text-sm transition hover:border-ink/30">
                    Play test sound
                  </button>
                </div>
                {cameraSetting !== "off" && (
                  <div className="space-y-1.5">
                    <p className="flex items-center justify-between gap-1.5 text-xs font-medium text-ink-60">
                      <span className="flex items-center gap-1.5"><Svg className="h-4 w-4">{Icon.camera}</Svg> Camera</span>
                      {cameraSetting === "optional" && (
                        <button type="button" className="underline-offset-2 hover:underline" onClick={() => setWantCamera((v) => !v)}>
                          {wantCamera ? "Turn off" : "Turn on"}
                        </button>
                      )}
                    </p>
                    <Select variant="sm" className="w-full" aria-label="Camera" value={cameraId} disabled={!videoWanted} onChange={(e) => setCameraId(e.target.value)}>
                      <option value="">System default</option>
                      {preview.cameras.map((d) => <option key={d.deviceId} value={d.deviceId}>{d.label || "Camera"}</option>)}
                    </Select>
                  </div>
                )}
              </div>
              {preview.error && <p className="mt-4 rounded-xl bg-rose-50 px-4 py-3 text-sm text-rose-800">{preview.error}</p>}
            </div>

            {/* Checks and about */}
            <div>
              <div className="flex gap-6 border-b border-line" role="tablist">
                {(["checks", "about"] as const).map((t) => (
                  <button
                    key={t}
                    type="button"
                    role="tab"
                    aria-selected={tab === t}
                    onClick={() => setTab(t)}
                    className={`-mb-px flex items-center gap-2 border-b-2 pb-2.5 text-sm font-medium transition ${tab === t ? "border-ink text-ink" : "border-transparent text-ink-40 hover:text-ink"}`}
                  >
                    {t === "checks" ? "Setup checks" : "About this interview"}
                    {t === "checks" && remainingChecks > 0 && (
                      <span className="flex h-5 min-w-5 items-center justify-center rounded-full bg-ink px-1.5 text-[11px] text-white">{remainingChecks}</span>
                    )}
                  </button>
                ))}
              </div>

              {tab === "checks" ? (
                <ul className="mt-4 space-y-3">
                  <CheckRow
                    state={preview.micHeard ? "ok" : "todo"}
                    title="Working microphone"
                    detail={preview.micHeard ? "We can hear you" : "Read this out loud"}
                    badge={preview.micHeard ? undefined : "Required"}
                  >
                    {!preview.micHeard && (
                      <p className="mt-2 rounded-xl border border-dashed border-line bg-white px-4 py-3 text-sm">{READY_PHRASE}</p>
                    )}
                  </CheckRow>
                  {cameraSetting !== "off" && (
                    <CheckRow
                      state={!videoWanted ? "off" : cameraLive ? "ok" : "warn"}
                      title="Camera"
                      detail={!videoWanted ? "Off; the interview will be audio only" : cameraLive ? "Your camera is working" : "We can't see your camera yet"}
                      badge={cameraSetting === "required" ? "Required" : "Optional"}
                    />
                  )}
                  {videoWanted && cameraLive && brightness !== null && (
                    <CheckRow
                      state={brightness < DARK_LEVEL ? "warn" : "ok"}
                      title="Good lighting"
                      detail={brightness < DARK_LEVEL ? "Too dark, turn on a light" : "Your face is easy to see"}
                    />
                  )}
                  <CheckRow state="ok" title="Quiet space" detail="Find a quiet spot; headphones help the interviewer hear only you" />
                </ul>
              ) : (
                <ul className="mt-5 space-y-5 text-sm">
                  {[
                    { icon: Icon.info, title: "This is an AI interview", body: `${interviewerName} sets up a realistic situation at ${company} and talks it through with you, asking follow-up questions as a colleague would. There are no trick questions; thinking out loud is welcome.` },
                    { icon: Icon.clock, title: `Expect about ${durationMinutes} minutes`, body: "The interviewer keeps an eye on the time and wraps up when it's done." },
                    { icon: Icon.hand, title: "Ask anything, any time", body: "You can interrupt, ask for a question to be repeated, or take a moment to think." },
                    { icon: Icon.headphones, title: "Speak naturally", body: "Talk as you would in a normal interview. Captions show what the interviewer says." },
                    {
                      icon: Icon.lock,
                      title: "What's recorded",
                      body:
                        mode.kind === "demo"
                          ? "A transcript of the call, scored at the end so you can see how it works. No video is recorded."
                          : `A transcript of the call for the ${company} hiring team. With the camera on, your browser checks you're the one answering; no video is recorded and your appearance isn't assessed.`,
                    },
                  ].map((item) => (
                    <li key={item.title} className="flex gap-3">
                      <Svg className="mt-0.5 h-5 w-5 shrink-0 text-ink-60">{item.icon}</Svg>
                      <div>
                        <p className="font-medium">{item.title}</p>
                        <p className="mt-0.5 leading-relaxed text-ink-60">{item.body}</p>
                      </div>
                    </li>
                  ))}
                </ul>
              )}

              {mode.kind === "candidate" && !kitCandidate && (
                <div className="mt-5 grid gap-3 sm:grid-cols-2">
                  <input className={field} placeholder="Your name" aria-label="Your name" value={name} onChange={(e) => setName(e.target.value)} />
                  <input className={field} placeholder="Email" aria-label="Email" type="email" value={email} onChange={(e) => setEmail(e.target.value)} />
                </div>
              )}

              <label className="mt-5 flex items-start gap-2.5 text-sm text-ink-60">
                <input type="checkbox" className="mt-1 h-4 w-4 accent-[#0a0a0b]" checked={consent} onChange={(e) => setConsent(e.target.checked)} />
                <span>
                  I understand I&apos;m speaking with an AI interviewer and agree to the call being recorded as a transcript
                  {videoWanted ? ", with camera checks," : ""}
                  {mode.kind === "demo" ? " and scored by AI" : ` for the ${company} hiring team`}.
                </span>
              </label>

              {cameraNote && <p className="mt-4 rounded-xl bg-amber-50 px-4 py-3 text-sm text-amber-900">{cameraNote}</p>}
              {call.error && <p className="mt-4 rounded-xl bg-rose-50 px-4 py-3 text-sm text-rose-800">{call.error}</p>}

              <button
                type="button"
                disabled={missing.length > 0}
                onClick={join}
                className="mt-5 w-full rounded-full bg-ink px-6 py-3.5 text-sm font-semibold text-white transition hover:bg-ink/85 disabled:opacity-35"
              >
                {call.status === "error" ? "Try again" : "Start interview"}
              </button>
              {missing.length > 0 && <p className="mt-2 text-center text-xs text-rose-700">To start, {missing.join(", ")}.</p>}
            </div>
          </div>
        </div>
      </div>
    );
  }

  /* --------------------------------------------------------------- after the call */
  if (phase === "saving" || phase === "done") {
    return (
      <div className="site-light min-h-svh">
        <div className="mx-auto w-full max-w-6xl px-6 py-16">
          {phase === "saving" ? (
            <div className="mx-auto max-w-xl text-center">
              <div className="mx-auto h-10 w-10 animate-spin rounded-full border-2 border-line border-t-ink" />
              <p className="mt-4 text-base text-ink-60">{mode.kind === "demo" ? "Scoring your interview. This can take a minute or two…" : "Saving your interview…"}</p>
            </div>
          ) : failure ? (
            <div className="mx-auto max-w-xl">
              <h1 className="text-2xl font-medium">Something went wrong</h1>
              <p className="mt-3 text-ink-60">{failure}</p>
            </div>
          ) : mode.kind === "candidate" ? (
            <div className="mx-auto max-w-xl text-center">
              <h1 className="text-3xl font-medium tracking-[-0.02em]">Thanks, you&apos;re all done.</h1>
              <p className="mt-3 text-ink-60">The {company} team will review your interview and be in touch. You can close this page.</p>
            </div>
          ) : demoResult ? (
            <>
              <h1 className="mb-6 text-3xl font-medium tracking-[-0.02em]">How your interview was scored</h1>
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
                      className="rounded-full bg-ink px-5 py-2 text-sm font-medium text-white disabled:opacity-50"
                    >
                      {rescoring ? "Scoring… (up to a couple of minutes)" : "Score again"}
                    </button>
                  ) : undefined
                }
              />
            </>
          ) : null}
        </div>
      </div>
    );
  }

  /* --------------------------------------------------------------------- the call */
  const lastInterviewerTurn = [...call.transcript].reverse().find((turn) => turn.speaker !== "candidate");
  const caption = lastInterviewerTurn?.text.trim() ?? "";
  const shownCaption = caption.length > 260 ? `…${caption.slice(-260).replace(/^\S*\s/, "")}` : caption;
  const status =
    call.status === "connecting" ? "Connecting…" : call.status === "reconnecting" ? "Reconnecting…" : call.agentSpeaking ? `${interviewerName} is speaking` : "Listening";
  const round = "flex h-12 w-12 items-center justify-center rounded-full transition";

  return (
    <div className="fixed inset-0 z-[60] flex flex-col bg-[#202124] text-white">
      {/* Stage */}
      <div className="relative min-h-0 flex-1 p-3 sm:p-4">
        <div className="relative flex h-full items-center justify-center overflow-hidden rounded-2xl bg-[#3c4043]">
          <div className="flex flex-col items-center">
            <div className="relative flex h-40 w-40 items-center justify-center sm:h-52 sm:w-52">
              <span
                className={`absolute inset-0 rounded-full bg-[#8ab4f8]/25 transition-transform duration-300 ${call.agentSpeaking ? "scale-110 animate-pulse" : "scale-75"}`}
                aria-hidden="true"
              />
              <span className="relative flex h-28 w-28 items-center justify-center rounded-full bg-[#8ab4f8] text-4xl font-medium text-[#202124] sm:h-36 sm:w-36 sm:text-5xl">
                {interviewerName.slice(0, 1)}
              </span>
            </div>
            <p className="mt-4 text-sm text-white/80">{interviewerName} · Interviewer, {company}</p>
          </div>

          {/* Captions: only what the interviewer says */}
          {showCaptions && shownCaption && (
            <div className="absolute inset-x-3 top-3 mx-auto max-w-3xl rounded-xl bg-black/75 px-5 py-3 text-base leading-relaxed sm:text-lg" aria-live="polite">
              <span className="mr-2 text-sm font-medium text-white/60">{interviewerName}</span>
              {shownCaption}
            </div>
          )}

          {(call.status === "connecting" || call.status === "reconnecting") && (
            <div className="absolute top-3 left-3 rounded-full bg-black/60 px-3 py-1.5 text-xs">{status}</div>
          )}

          {/* The candidate */}
          <div className="absolute right-3 bottom-3 aspect-video w-40 overflow-hidden rounded-xl bg-[#202124] shadow-lg ring-1 ring-white/10 sm:w-64">
            {cameraStream ? (
              <video ref={selfView} autoPlay muted playsInline aria-label="Your camera" className="h-full w-full -scale-x-100 object-cover" />
            ) : (
              <div className="flex h-full items-center justify-center">
                <span className="flex h-14 w-14 items-center justify-center rounded-full bg-white/10 text-lg">{initialsOf(name)}</span>
              </div>
            )}
            <div className="absolute bottom-2 left-2 flex items-center gap-2 rounded-md bg-black/55 px-2 py-1 text-xs">
              <span className="max-w-28 truncate sm:max-w-40">{name || "You"}</span>
              {call.muted ? <Svg className="h-3.5 w-3.5 text-rose-300">{Icon.micOff}</Svg> : <MicBars level={call.micLevel} light />}
            </div>
          </div>
        </div>
      </div>

      {/* Controls */}
      <div className="grid grid-cols-[1fr_auto_1fr] items-center gap-4 px-4 pb-4 sm:px-6">
        <p className="min-w-0 truncate text-sm text-white/90">
          <span className="hidden sm:inline">{title} <span className="mx-2 text-white/30">|</span></span>
          <span className="font-mono tabular-nums">{clock(call.elapsedMs)} / {String(durationMinutes).padStart(2, "0")}:00</span>
        </p>
        <div className="flex items-center gap-3">
          <button
            type="button"
            onClick={() => call.setMuted(!call.muted)}
            aria-label={call.muted ? "Unmute" : "Mute"}
            aria-pressed={call.muted}
            className={`${round} ${call.muted ? "bg-rose-600 hover:bg-rose-500" : "bg-[#3c4043] hover:bg-[#4a4e52]"}`}
          >
            <Svg>{call.muted ? Icon.micOff : Icon.mic}</Svg>
          </button>
          <button
            type="button"
            onClick={() => setShowCaptions((v) => !v)}
            aria-label={showCaptions ? "Turn off captions" : "Turn on captions"}
            aria-pressed={showCaptions}
            className={`${round} ${showCaptions ? "bg-[#8ab4f8] text-[#202124] hover:bg-[#a6c5fa]" : "bg-[#3c4043] hover:bg-[#4a4e52]"}`}
          >
            <Svg>{Icon.captions}</Svg>
          </button>
          <button type="button" onClick={call.hangUp} className="flex h-12 items-center gap-2 rounded-full bg-rose-600 px-5 text-sm font-medium transition hover:bg-rose-500">
            <Svg>{Icon.phone}</Svg>
            <span className="hidden sm:inline">End interview</span>
          </button>
        </div>
        <p className="justify-self-end truncate text-xs text-white/60" aria-live="polite">
          {cameraNote ?? status}
        </p>
      </div>
    </div>
  );
}
