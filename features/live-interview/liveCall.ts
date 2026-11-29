import { GoogleGenAI, Modality, type FunctionCall, type LiveServerMessage, type Session } from "@google/genai";

import { LIVE_TOOLS } from "@/lib/live-interview/prompt";
import { appendFragment, formatTranscript, normalizeText } from "@/lib/live-interview/transcript";
import type { CameraSummary, IntegrityFlag, IntegrityFlagKind, TopicNote, TranscriptTurn } from "@/lib/live-interview/types";

import { startMicrophone, VoicePlayer, type Microphone } from "./audio";
import type { CandidateCamera } from "./camera";

export interface CallSetup {
  durationMinutes: number;
  mustCover: string[];
  credentials: { token: string; model: string; expiresAt: number };
}

export type CallStatus = "idle" | "connecting" | "live" | "reconnecting" | "ended" | "error";

export interface CallResult {
  transcript: TranscriptTurn[];
  notes: TopicNote[];
  flags: IntegrityFlag[];
  /** Face-tracking summary when the camera was on. */
  camera?: CameraSummary;
}

/** The candidate's camera, already opened in the click that started the call. */
export interface CallCamera {
  camera: CandidateCamera;
  video: HTMLVideoElement;
}

export interface CallState {
  status: CallStatus;
  error: string | null;
  agentSpeaking: boolean;
  micLevel: number;
  muted: boolean;
  transcript: TranscriptTurn[];
  elapsedMs: number;
}

export interface CallHandlers {
  /** Fetches a fresh token from our server (first join, or when resumption fails). */
  getSetup: () => Promise<CallSetup>;
  /** Called every few seconds with everything so far, so a crash loses little. */
  onCheckpoint?: (result: CallResult) => void;
  /** Called once when the call is over (hang-up, agent ended it, time limit, or failure). */
  onEnded: (result: CallResult) => void;
}

export const INITIAL_CALL_STATE: CallState = {
  status: "idle",
  error: null,
  agentSpeaking: false,
  micLevel: 0,
  muted: false,
  transcript: [],
  elapsedMs: 0,
};

const CHECKPOINT_MS = 15_000;
/** After the scheduled end: a firm "we have to stop" at 2.5 minutes over, and the call hangs up at 3. */
const FINAL_WARNING_MS = 150_000;
const OVERRUN_MS = 3 * 60_000;
const END_FALLBACK_MS = 10_000;
/** Mic level (0–1, see startMicrophone) below which input counts as noise while the agent speaks. */
const AGENT_SPEAKING_GATE = 0.15;
/** Mic level above which we assume the candidate is talking (transcription can lag behind). */
const SPEECH_LEVEL = 0.15;

/**
 * What the agent is told when the candidate stays quiet after it finishes speaking.
 * Each step's delay counts from the previous one (7 s, 12 s, 30 s in total). From the
 * "still there?" step on, the pause is recorded for the reviewer.
 */
export const SILENCE_STEPS: { afterMs: number; note: string; flag?: boolean }[] = [
  {
    afterMs: 7_000,
    note: "the candidate has been quiet for a few seconds since you stopped speaking. They may be thinking. Check in gently in one short sentence: there's no rush, and you're happy to repeat the question.",
  },
  {
    afterMs: 5_000,
    note: 'the candidate is still quiet. Ask, briefly and kindly: "Are you still there, or would you like me to repeat the question?"',
    flag: true,
  },
  {
    afterMs: 18_000,
    note: "the candidate hasn't said anything for about 30 seconds, so the connection has probably dropped. Say you'll stop here for now and the team will be in touch, thank them, and call end_interview.",
  },
];

function topicMatches(required: string, noted: string) {
  const a = normalizeText(required);
  const b = normalizeText(noted);
  return a === b || a.includes(b) || b.includes(a);
}

function systemNote(text: string) {
  return { turns: [{ role: "user", parts: [{ text: `(System note, not the candidate: ${text})` }] }], turnComplete: true };
}

/**
 * One spoken interview with a Gemini Live agent, independent of React.
 *
 * Long calls: each Live connection lasts about 10 minutes. The server sends `goAway`
 * shortly before closing; we reconnect with the latest session-resumption handle so
 * the agent keeps its context. If resumption fails we mint a new token and replay the
 * transcript so far, so the agent carries on instead of starting again.
 */
export class LiveCall {
  private state: CallState = { ...INITIAL_CALL_STATE };
  private session: Session | null = null;
  private setup: CallSetup | null = null;
  private resumeHandle: string | null = null;
  private mic: Microphone | null = null;
  private player: VoicePlayer | null = null;
  private notes: TopicNote[] = [];
  private startedAt = 0;
  private closing = false; // we chose to close: don't reconnect
  private ended = false;
  private reconnecting = false;
  private pendingEnd = false; // agent called end_interview; hang up after the goodbye plays
  private timeUpSent = false;
  private finalWarningSent = false;
  // Silence tracking: are we waiting for the candidate, since when, and how many check-ins so far.
  private awaitingCandidate = false;
  private waitingSince = 0;
  private silenceStep = 0;
  // Answer timing: when the interviewer's question finished playing, and how long the
  // candidate took to start speaking (attached to their next transcript turn).
  private questionEndedAt = 0;
  private pendingDelayMs: number | null = null;
  private flags: IntegrityFlag[] = [];
  private openPause: IntegrityFlag | null = null;
  private camera: CandidateCamera | null = null;
  private lastSpeechAt = 0;
  private timers: ReturnType<typeof setInterval>[] = [];

  constructor(
    private readonly handlers: CallHandlers,
    private readonly onState: (state: CallState) => void,
  ) {}

  private update(patch: Partial<CallState>) {
    this.state = { ...this.state, ...patch };
    this.onState(this.state);
  }

  private elapsed() {
    return Date.now() - this.startedAt;
  }

  private result(): CallResult {
    return { transcript: this.state.transcript, notes: this.notes, flags: this.flags, camera: this.camera?.summary() ?? undefined };
  }

  /** Whether the candidate is talking right now (used to judge "while answering"). */
  private candidateSpeaking() {
    return !this.player?.speaking && Date.now() - this.lastSpeechAt < 800;
  }

  async start(callCamera?: CallCamera, micDeviceId?: string) {
    this.update({ ...INITIAL_CALL_STATE, status: "connecting" });
    this.closing = false;
    this.ended = false;
    this.pendingEnd = false;
    this.timeUpSent = false;
    this.finalWarningSent = false;
    this.awaitingCandidate = false;
    this.silenceStep = 0;
    this.pendingDelayMs = null;
    this.flags = [];
    this.openPause = null;
    this.notes = [];
    try {
      this.player = new VoicePlayer((agentSpeaking) => {
        this.update({ agentSpeaking });
        // The silence clock starts when the agent's voice actually stops, not when Gemini
        // finishes generating (audio can keep playing for several seconds after that).
        if (!agentSpeaking) {
          this.waitingSince = Date.now();
          // Time answers from the end of a real question, not from a silence check-in.
          if (this.silenceStep === 0) this.questionEndedAt = Date.now();
        }
      });
      await this.player.resume(); // must happen inside the click that started the call
      // Ask for the mic before spending the single-use token on a connection.
      this.mic = await startMicrophone(
        (chunk) => {
          if (!this.state.muted) this.session?.sendRealtimeInput({ audio: { data: chunk, mimeType: "audio/pcm;rate=16000" } });
        },
        (micLevel) => {
          this.update({ micLevel });
          // Speaking counts as a reply even before the transcription arrives.
          if (micLevel > SPEECH_LEVEL && !this.player?.speaking) {
            this.lastSpeechAt = Date.now();
            this.candidateSpoke();
          }
        },
        // While the agent talks, only clear speech gets through, so a cough, a door
        // or a keyboard doesn't cut it off mid-sentence.
        () => (this.player?.speaking ? AGENT_SPEAKING_GATE : 0),
        micDeviceId,
      );
      this.setup = await this.handlers.getSetup();
      this.startedAt = Date.now();
      this.session = await this.connect(this.setup, null);
      this.session?.sendClientContent({
        turns: [{ role: "user", parts: [{ text: "(The candidate has joined the call. Begin the interview.)" }] }],
        turnComplete: true,
      });
      this.update({ status: "live" });
      this.startTimers();
      if (callCamera) {
        this.camera = callCamera.camera;
        void this.camera.start(callCamera.video, {
          now: () => this.elapsed(),
          speaking: () => this.candidateSpeaking(),
          onFlag: (flag) => (this.flags = [...this.flags, flag]),
          onFrame: (data) => this.session?.sendRealtimeInput({ video: { data, mimeType: "image/jpeg" } }),
        });
      }
    } catch (err) {
      this.teardown();
      const error =
        err instanceof DOMException && err.name === "NotAllowedError"
          ? "Microphone access was blocked. Allow the microphone for this site and try again."
          : err instanceof Error
            ? err.message
            : "Could not start the call.";
      this.update({ status: "error", error });
    }
  }

  setMuted(muted: boolean) {
    this.update({ muted });
    if (muted) this.session?.sendRealtimeInput({ audioStreamEnd: true });
  }

  /** Hang up and report the result once. */
  finish() {
    if (this.ended) return; // the goodbye path and the fallback timer can both fire
    this.ended = true;
    this.closePause();
    this.teardown();
    this.update({ status: "ended" });
    this.handlers.onEnded(this.result());
  }

  /** Stop everything without reporting (e.g. the page unmounted). */
  teardown() {
    this.closing = true;
    this.timers.forEach(clearInterval);
    this.timers = [];
    try {
      this.session?.close();
    } catch {
      // already closed
    }
    this.session = null;
    this.mic?.stop();
    this.mic = null;
    this.player?.close();
    this.player = null;
    // Keep the camera summary for the result; just stop the devices.
    this.camera?.stop();
  }

  private startTimers() {
    this.timers.push(
      setInterval(() => {
        const ms = this.elapsed();
        this.update({ elapsedMs: ms });
        const limit = (this.setup?.durationMinutes ?? 0) * 60_000;
        if (limit && ms >= limit && !this.timeUpSent && this.session) {
          this.timeUpSent = true;
          this.session.sendClientContent(
            systemNote("time is up. If the candidate is in the middle of an answer, let them finish that point, then thank them, say goodbye and call end_interview. Don't ask any new questions."),
          );
        }
        if (limit && ms >= limit + FINAL_WARNING_MS && !this.finalWarningSent && this.session) {
          this.finalWarningSent = true;
          this.session.sendClientContent(
            systemNote("the call must end now. Politely interrupt if the candidate is still talking: say you're out of time, thank them, say the team will be in touch, and call end_interview."),
          );
        }
        if (limit && ms >= limit + OVERRUN_MS) this.finish();
        this.checkSilence();
      }, 1000),
      setInterval(() => this.handlers.onCheckpoint?.(this.result()), CHECKPOINT_MS),
    );
  }

  /** The candidate made a sound like speech (mic) or was transcribed. */
  private candidateSpoke() {
    const now = Date.now();
    this.waitingSince = now;
    if (this.awaitingCandidate && this.pendingDelayMs === null && this.questionEndedAt) {
      this.pendingDelayMs = now - this.questionEndedAt;
    }
    this.closePause();
  }

  /** Finish a recorded long pause with its length. */
  private closePause() {
    if (!this.openPause) return;
    const seconds = Math.round((Date.now() - this.startedAt - this.openPause.at) / 1000);
    this.flags = this.flags.map((f) => (f === this.openPause ? { ...f, seconds, detail: `Silent for about ${seconds} seconds after a question.` } : f));
    this.openPause = null;
  }

  /** If the candidate has gone quiet for too long, ask the agent to check in (see SILENCE_STEPS). */
  private checkSilence() {
    if (!this.awaitingCandidate || this.pendingEnd || !this.session || this.state.status !== "live") return;
    if (this.player?.speaking) return;
    const step = SILENCE_STEPS[this.silenceStep];
    if (!step) {
      this.finish(); // the agent didn't end the call after the last step; hang up for it
      return;
    }
    if (Date.now() - this.waitingSince < step.afterMs) return;
    this.silenceStep += 1;
    if (step.flag && !this.openPause) {
      this.openPause = {
        at: Math.max(0, this.questionEndedAt - this.startedAt),
        source: "timing",
        kind: "long_pause",
        detail: "No answer after the interviewer checked in.",
      };
      this.flags = [...this.flags, this.openPause];
    }
    this.awaitingCandidate = false; // waiting starts again when the agent finishes its check-in
    this.session.sendClientContent(systemNote(step.note));
  }

  private async connect(setup: CallSetup, handle: string | null): Promise<Session> {
    const ai = new GoogleGenAI({ apiKey: setup.credentials.token, httpOptions: { apiVersion: "v1beta" } });
    let markOpen: () => void = () => {};
    const opened = new Promise<void>((resolve) => (markOpen = resolve));
    const session: Session = await ai.live.connect({
      model: setup.credentials.model,
      // Instructions, tools, transcription and compression are locked into the token.
      config: { responseModalities: [Modality.AUDIO], sessionResumption: handle ? { handle } : {} },
      callbacks: {
        onopen: () => markOpen(),
        onmessage: (message) => this.handleMessage(message),
        onerror: (event) => console.warn("[live] socket error", event.message),
        onclose: () => {
          if (this.session === session) this.session = null;
          if (!this.closing) void this.reconnect();
        },
      },
    });
    await opened;
    return session;
  }

  private handleMessage(message: LiveServerMessage) {
    const resumption = message.sessionResumptionUpdate;
    if (resumption?.resumable && resumption.newHandle) this.resumeHandle = resumption.newHandle;
    if (message.goAway) void this.reconnect();

    const content = message.serverContent;
    if (content) {
      if (content.interrupted) this.player?.interrupt();
      for (const part of content.modelTurn?.parts ?? []) {
        if (part.inlineData?.data) this.player?.enqueue(part.inlineData.data);
      }
      if (content.inputTranscription?.text) {
        this.candidateSpoke();
        this.addFragment("candidate", content.inputTranscription.text);
        this.awaitingCandidate = false; // they answered: reset the check-ins
        this.silenceStep = 0;
      }
      if (content.outputTranscription?.text) this.addFragment("interviewer", content.outputTranscription.text);
      if (content.turnComplete && !this.pendingEnd) {
        // The agent has finished speaking; now it's the candidate's turn.
        this.awaitingCandidate = true;
        this.waitingSince = Date.now();
      }
      if (content.turnComplete && this.pendingEnd) {
        const waitForGoodbye = () => (this.player?.speaking ? setTimeout(waitForGoodbye, 300) : this.finish());
        setTimeout(waitForGoodbye, 300);
      }
    }
    for (const call of message.toolCall?.functionCalls ?? []) this.answerTool(call);
  }

  private addFragment(speaker: TranscriptTurn["speaker"], text: string) {
    const before = this.state.transcript.length;
    let transcript = appendFragment(this.state.transcript, speaker, text, this.elapsed());
    if (speaker === "candidate" && transcript.length > before && this.pendingDelayMs !== null) {
      // A new candidate turn started: record how long they took to begin answering.
      const last = transcript[transcript.length - 1];
      transcript = [...transcript.slice(0, -1), { ...last, delayMs: this.pendingDelayMs }];
    }
    if (speaker === "interviewer") this.pendingDelayMs = null;
    this.update({ transcript });
  }

  private answerTool(call: FunctionCall) {
    const setup = this.setup;
    if (!setup) return;
    const args = (call.args ?? {}) as Record<string, unknown>;
    const remaining = () => setup.mustCover.filter((topic) => !this.notes.some((n) => topicMatches(topic, n.topic)));
    let response: Record<string, unknown>;

    if (call.name === LIVE_TOOLS.markTopicCovered) {
      this.notes = [
        ...this.notes,
        { topic: String(args.topic ?? "").slice(0, 300), summary: String(args.summary ?? "").slice(0, 1000), at: this.elapsed() },
      ];
      response = { ok: true, remaining: remaining() };
    } else if (call.name === LIVE_TOOLS.getProgress) {
      const used = this.elapsed() / 60_000;
      response = {
        minutesUsed: Math.round(used * 10) / 10,
        minutesLeft: Math.max(0, Math.round((setup.durationMinutes - used) * 10) / 10),
        covered: this.notes.map((n) => ({ topic: n.topic, summary: n.summary })),
        remaining: remaining(),
      };
    } else if (call.name === LIVE_TOOLS.flagIntegrity) {
      const kinds: IntegrityFlagKind[] = ["other_voice", "reading", "typing", "coached", "phone_or_notes", "other"];
      const kind = kinds.includes(args.kind as IntegrityFlagKind) ? (args.kind as IntegrityFlagKind) : "other";
      this.flags = [...this.flags, { at: this.elapsed(), source: "interviewer", kind, detail: String(args.detail ?? "").slice(0, 500) }];
      response = { ok: true };
    } else if (call.name === LIVE_TOOLS.endInterview) {
      this.pendingEnd = true;
      setTimeout(() => this.finish(), END_FALLBACK_MS); // in case turnComplete never arrives
      response = { ok: true };
    } else {
      response = { error: `Unknown tool ${call.name}` };
    }
    this.session?.sendToolResponse({ functionResponses: [{ id: call.id, name: call.name, response }] });
  }

  private async reconnect() {
    if (this.reconnecting || this.closing || !this.setup) return;
    this.reconnecting = true;
    this.update({ status: "reconnecting" });
    const old = this.session;
    this.session = null;
    try {
      old?.close();
    } catch {
      // ignore
    }
    try {
      try {
        if (!this.resumeHandle) throw new Error("No resumption handle yet.");
        this.session = await this.connect(this.setup, this.resumeHandle);
      } catch {
        // Resumption failed: start a fresh Live session and give it the call so far.
        this.setup = await this.handlers.getSetup();
        this.resumeHandle = null;
        this.session = await this.connect(this.setup, null);
        this.session.sendClientContent(
          systemNote(
            `the call dropped and has reconnected. Do not greet again or restart. Here is the transcript so far; continue from where it stopped.\n${formatTranscript(this.state.transcript)}`,
          ),
        );
      }
      if (!this.closing) this.update({ status: "live" });
    } catch (err) {
      this.update({ status: "error", error: err instanceof Error ? err.message : "Lost the connection to the interviewer." });
      this.finish();
    } finally {
      this.reconnecting = false;
    }
  }
}
