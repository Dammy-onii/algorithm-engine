import { EndSensitivity, GoogleGenAI, MediaResolution, Modality, StartSensitivity } from "@google/genai";

import { buildSystemInstruction, LIVE_FUNCTION_DECLARATIONS } from "../prompt";
import type { InterviewBrief } from "../types";

export const DEFAULT_LIVE_MODEL = "gemini-3.8-live";

export function liveModel(): string {
  return process.env.GEMINI_LIVE_MODEL || DEFAULT_LIVE_MODEL;
}

export class GeminiNotConfiguredError extends Error {
  constructor() {
    super("GEMINI_API_KEY is not set. Add it to .env.local.");
  }
}

export interface LiveCredentials {
  /** Ephemeral token name, used by the browser as its API key. Never the real key. */
  token: string;
  model: string;
  /** ms epoch after which the token stops working. */
  expiresAt: number;
}

/**
 * Mint a single-use ephemeral token for one interview call. Everything that defines
 * the agent (system instruction with the hidden rubric, tools, transcription, context
 * compression, session resumption) is locked into the token here, so the browser
 * only connects and streams audio and cannot read or change the brief.
 *
 * Long calls: audio-only Live sessions stop at 15 minutes without compression and each
 * connection lasts about 10 minutes. The sliding window removes the first limit and
 * session resumption lets the browser reconnect through the second.
 */
export async function createLiveCredentials(brief: InterviewBrief, options: { camera?: boolean } = {}): Promise<LiveCredentials> {
  const apiKey = process.env.GEMINI_API_KEY;
  if (!apiKey) throw new GeminiNotConfiguredError();

  const ai = new GoogleGenAI({ apiKey, httpOptions: { apiVersion: "v1beta" } });
  const model = liveModel();
  const now = Date.now();
  // Time for the call, an overrun, and reconnects.
  const expiresAt = now + (brief.durationMinutes + 20) * 60_000;

  const token = await ai.authTokens.create({
    config: {
      // Despite the docs, a resumed connection counts as a use (verified against the API),
      // so allow one reconnect per ~8 minutes of call plus spares. Still short-lived and
      // locked to this agent's config, so a leaked token is of little use.
      uses: Math.ceil((brief.durationMinutes + 20) / 8) + 2,
      expireTime: new Date(expiresAt).toISOString(),
      newSessionExpireTime: new Date(now + 2 * 60_000).toISOString(),
      liveConnectConstraints: {
        model,
        config: {
          responseModalities: [Modality.AUDIO],
          systemInstruction: buildSystemInstruction(brief, options),
          // Camera stills are only for spotting integrity signals: low resolution is enough and cheapest.
          ...(options.camera ? { mediaResolution: MediaResolution.MEDIA_RESOLUTION_LOW } : {}),
          tools: [{ functionDeclarations: LIVE_FUNCTION_DECLARATIONS }],
          inputAudioTranscription: {},
          outputAudioTranscription: {},
          contextWindowCompression: { slidingWindow: {} },
          sessionResumption: {},
          // Default voice detection is tuned for snappy assistants and treats short
          // noises as the candidate speaking, which cuts the agent off. For an
          // interview: need sustained speech to start a turn, and allow thinking
          // pauses before the agent replies. Real speech still interrupts the agent.
          realtimeInputConfig: {
            automaticActivityDetection: {
              startOfSpeechSensitivity: StartSensitivity.START_SENSITIVITY_LOW,
              endOfSpeechSensitivity: EndSensitivity.END_SENSITIVITY_LOW,
              prefixPaddingMs: 1000, // ~1 s of speech before it counts as the candidate talking
              silenceDurationMs: 2000, // ~2 s of silence before the agent replies
            },
          },
        },
      },
    },
  });
  if (!token.name) throw new Error("Gemini did not return a session token.");
  return { token: token.name, model, expiresAt };
}
