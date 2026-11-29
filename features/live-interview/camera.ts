import type { FaceLandmarker, FaceLandmarkerResult } from "@mediapipe/tasks-vision";

import { GazeAnalyzer, type GazeSample } from "@/lib/live-interview/gaze";
import type { CameraSummary, IntegrityFlag } from "@/lib/live-interview/types";

/*
 * The candidate's camera. Face tracking runs entirely in their browser (MediaPipe), so
 * it costs nothing and no video is stored or uploaded for it. Separately, one small
 * still every few seconds goes to the Gemini Live interviewer so it can notice things
 * like a phone or another person.
 */

// Pinned to the installed package version; the model is Google's published face landmarker.
const MEDIAPIPE_VERSION = "1.2.2";
const WASM_URL = `https://cdn.jsdelivr.net/npm/@mediapipe/tasks-vision@${MEDIAPIPE_VERSION}/wasm`;
const MODEL_URL = "https://storage.googleapis.com/mediapipe-models/face_landmarker/face_landmarker/float16/1/face_landmarker.task";

const ANALYSE_EVERY_MS = 125; // ~8 frames a second is plenty for gaze
const SEND_FRAME_EVERY_MS = 2000; // to the interviewer: ~1 cent per 10 minutes
const FRAME_WIDTH = 320;

// Face mesh landmark indices
const NOSE_TIP = 1;
const LEFT_EYE_OUTER = 33;
const RIGHT_EYE_OUTER = 263;

function blend(result: FaceLandmarkerResult, name: string): number {
  return result.faceBlendshapes[0]?.categories.find((c) => c.categoryName === name)?.score ?? 0;
}

/** Head pose and eye direction for the first face, in the units GazeAnalyzer expects. */
export function measure(result: FaceLandmarkerResult): Omit<GazeSample, "t" | "speaking"> {
  const faces = result.faceLandmarks.length;
  const face = result.faceLandmarks[0];
  if (!face) return { faces, yaw: null, pitch: null, gazeX: null, gazeY: null };
  const nose = face[NOSE_TIP];
  const left = face[LEFT_EYE_OUTER];
  const right = face[RIGHT_EYE_OUTER];
  const eyeDistance = Math.hypot(right.x - left.x, right.y - left.y) || 1;
  const midX = (left.x + right.x) / 2;
  const midY = (left.y + right.y) / 2;
  return {
    faces,
    // Image x grows to the camera's right, i.e. the candidate's left.
    yaw: (nose.x - midX) / eyeDistance,
    pitch: (nose.y - midY) / eyeDistance,
    // Blendshape names are from the candidate's point of view.
    gazeX:
      (blend(result, "eyeLookOutLeft") + blend(result, "eyeLookInRight") - blend(result, "eyeLookInLeft") - blend(result, "eyeLookOutRight")) / 2,
    gazeY:
      (blend(result, "eyeLookDownLeft") + blend(result, "eyeLookDownRight") - blend(result, "eyeLookUpLeft") - blend(result, "eyeLookUpRight")) / 2,
  };
}

export interface CameraHandlers {
  /** ms since the call started (shared clock with the transcript). */
  now: () => number;
  /** Whether the candidate is speaking right now. */
  speaking: () => boolean;
  onFlag: (flag: IntegrityFlag) => void;
  /** A JPEG still (base64, no prefix) for the interviewer. */
  onFrame?: (jpegBase64: string) => void;
}

export class CandidateCamera {
  private stream: MediaStream | null = null;
  private landmarker: FaceLandmarker | null = null;
  private analyzer = new GazeAnalyzer();
  private timers: ReturnType<typeof setInterval>[] = [];
  private canvas: HTMLCanvasElement | null = null;
  /** True once face tracking loaded; the call still works if it doesn't. */
  tracking = false;

  /** Ask for the camera. Call inside the user's click. */
  async open(deviceId?: string): Promise<MediaStream> {
    this.stream = await navigator.mediaDevices.getUserMedia({
      video: { width: { ideal: 640 }, height: { ideal: 480 }, ...(deviceId ? { deviceId: { exact: deviceId } } : { facingMode: "user" }) },
      audio: false,
    });
    return this.stream;
  }

  /** Start face tracking and frame sending on a playing <video> showing the stream. */
  async start(video: HTMLVideoElement, handlers: CameraHandlers) {
    try {
      const { FaceLandmarker: Landmarker, FilesetResolver } = await import("@mediapipe/tasks-vision");
      const files = await FilesetResolver.forVisionTasks(WASM_URL);
      this.landmarker = await Landmarker.createFromOptions(files, {
        // CPU, not GPU: measured ~8 ms a frame either way, but the GPU's first frame can
        // block the page for seconds while shaders compile, which would stall the call.
        baseOptions: { modelAssetPath: MODEL_URL, delegate: "CPU" },
        runningMode: "VIDEO",
        numFaces: 2, // so a second person is noticed
        outputFaceBlendshapes: true,
      });
      this.tracking = true;
    } catch (error) {
      console.warn("[camera] face tracking unavailable", error);
    }

    if (this.landmarker) {
      const landmarker = this.landmarker;
      this.timers.push(
        setInterval(() => {
          if (video.readyState < 2) return;
          try {
            const result = landmarker.detectForVideo(video, performance.now());
            const flags = this.analyzer.add({ t: handlers.now(), speaking: handlers.speaking(), ...measure(result) });
            flags.forEach(handlers.onFlag);
          } catch {
            // a dropped frame is fine
          }
        }, ANALYSE_EVERY_MS),
      );
    }

    if (handlers.onFrame) {
      const onFrame = handlers.onFrame;
      this.canvas = document.createElement("canvas");
      this.timers.push(
        setInterval(() => {
          const frame = this.snapshot(video);
          if (frame) onFrame(frame);
        }, SEND_FRAME_EVERY_MS),
      );
    }
  }

  private snapshot(video: HTMLVideoElement): string | null {
    if (!this.canvas || video.readyState < 2 || !video.videoWidth) return null;
    const scale = FRAME_WIDTH / video.videoWidth;
    this.canvas.width = FRAME_WIDTH;
    this.canvas.height = Math.round(video.videoHeight * scale);
    const ctx = this.canvas.getContext("2d");
    if (!ctx) return null;
    ctx.drawImage(video, 0, 0, this.canvas.width, this.canvas.height);
    return this.canvas.toDataURL("image/jpeg", 0.6).split(",")[1] ?? null;
  }

  summary(): CameraSummary | null {
    return this.tracking ? this.analyzer.summary() : null;
  }

  stop() {
    this.timers.forEach(clearInterval);
    this.timers = [];
    this.stream?.getTracks().forEach((track) => track.stop());
    this.stream = null;
    this.landmarker?.close();
    this.landmarker = null;
  }
}
