import type { CameraSummary, IntegrityFlag } from "./types";

/**
 * Turns per-frame face measurements into integrity signals: looking away while
 * answering, repeated glances to the same spot, eye movement that looks like reading,
 * leaving the frame, and a second face. Pure and synchronous so it can be unit tested;
 * the browser feeds it samples from MediaPipe (features/live-interview/camera.ts).
 *
 * Everything is relative to the candidate's own baseline (where they look while facing
 * the screen), measured in the first seconds, so a camera mounted above or beside the
 * screen doesn't count as "looking away".
 */

export interface GazeSample {
  /** ms since the call started */
  t: number;
  /** Number of faces detected. */
  faces: number;
  /** Head turn left/right and up/down, as nose offset / eye distance. Null without a face. */
  yaw: number | null;
  pitch: number | null;
  /** Eye direction from blendshapes: +x = candidate's left, +y = down. */
  gazeX: number | null;
  gazeY: number | null;
  /** Whether the candidate was speaking at this moment. */
  speaking: boolean;
}

export type Direction = "left" | "right" | "up" | "down";

export const GAZE = {
  calibrationSamples: 30,
  yawAway: 0.28,
  pitchAway: 0.22,
  gazeXAway: 0.45,
  gazeDownAway: 0.4,
  gazeUpAway: 0.5,
  /** A glance shorter than this isn't counted. */
  minGlanceMs: 1000,
  /** One continuous look away this long while answering is flagged. */
  flagLookAwayMs: 8000,
  /** This many glances to the same side while answering is flagged. */
  flagGlances: 6,
  noFaceFlagMs: 5000,
  multiFaceFlagMs: 1500,
  /** Reading: return sweeps (eyes jumping back to the start of a line) within a window. */
  readingSweeps: 4,
  readingWindowMs: 20_000,
  sweepRise: 0.18,
  sweepRiseMinMs: 600,
  sweepDrop: 0.25,
  sweepDropMaxMs: 350,
} as const;

function median(values: number[]): number {
  const sorted = [...values].sort((a, b) => a - b);
  return sorted[Math.floor(sorted.length / 2)] ?? 0;
}

function clock(ms: number) {
  return `${Math.floor(ms / 60_000)}:${String(Math.floor((ms % 60_000) / 1000)).padStart(2, "0")}`;
}

interface Baseline {
  yaw: number;
  pitch: number;
  gazeX: number;
  gazeY: number;
}

export class GazeAnalyzer {
  private calibration: GazeSample[] = [];
  private baseline: Baseline | null = null;
  private last: GazeSample | null = null;
  private flags: IntegrityFlag[] = [];

  // Running totals (ms)
  private analysedMs = 0;
  private faceMs = 0;
  private answeringMs = 0;
  private awayWhileAnsweringMs = 0;
  private noFaceMs = 0;
  private multiFaceMs = 0;
  private longestAwayMs = 0;
  private glances: Partial<Record<Direction, number>> = {};
  private answeringGlances: Partial<Record<Direction, number>> = {};
  private readingEpisodes = 0;

  // Current runs
  private away: { start: number; direction: Direction; speakingMs: number; flagged: boolean } | null = null;
  private noFaceStart: number | null = null;
  private noFaceFlagged = false;
  private multiStart: number | null = null;
  private multiFlagged = false;
  private glanceFlagged = new Set<Direction>();

  // Reading detection on horizontal gaze while speaking
  private riseStart: { t: number; x: number } | null = null;
  private peak: { t: number; x: number } | null = null;
  private sweeps: number[] = [];
  private lastReadingFlagAt = -Infinity;

  /** Feed one frame's measurements. Returns any new flags. */
  add(sample: GazeSample): IntegrityFlag[] {
    const before = this.flags.length;
    const dt = this.last ? Math.min(1000, Math.max(0, sample.t - this.last.t)) : 0;
    this.last = sample;
    this.analysedMs += dt;
    if (sample.speaking) this.answeringMs += dt;

    this.trackFaces(sample, dt);
    if (sample.faces === 1 && sample.yaw !== null) {
      this.faceMs += dt;
      if (!this.baseline) this.calibrate(sample);
      else {
        this.trackGaze(sample, dt);
        if (sample.speaking) this.trackReading(sample);
      }
    } else {
      this.endAway(sample.t);
    }
    return this.flags.slice(before);
  }

  private calibrate(sample: GazeSample) {
    this.calibration.push(sample);
    if (this.calibration.length < GAZE.calibrationSamples) return;
    this.baseline = {
      yaw: median(this.calibration.map((s) => s.yaw ?? 0)),
      pitch: median(this.calibration.map((s) => s.pitch ?? 0)),
      gazeX: median(this.calibration.map((s) => s.gazeX ?? 0)),
      gazeY: median(this.calibration.map((s) => s.gazeY ?? 0)),
    };
  }

  /** Which way (if any) the candidate is looking away from their baseline. */
  direction(sample: GazeSample): Direction | null {
    const b = this.baseline;
    if (!b || sample.yaw === null || sample.pitch === null) return null;
    const dYaw = sample.yaw - b.yaw;
    const dPitch = sample.pitch - b.pitch;
    const dX = (sample.gazeX ?? b.gazeX) - b.gazeX;
    const dY = (sample.gazeY ?? b.gazeY) - b.gazeY;
    const horizontal = Math.abs(dYaw) / GAZE.yawAway >= 1 ? Math.sign(dYaw) : Math.abs(dX) / GAZE.gazeXAway >= 1 ? Math.sign(dX) : 0;
    const vertical =
      dPitch / GAZE.pitchAway >= 1 || dY / GAZE.gazeDownAway >= 1 ? 1 : -dPitch / GAZE.pitchAway >= 1 || -dY / GAZE.gazeUpAway >= 1 ? -1 : 0;
    if (!horizontal && !vertical) return null;
    // Report the stronger of the two.
    const hStrength = Math.max(Math.abs(dYaw) / GAZE.yawAway, Math.abs(dX) / GAZE.gazeXAway);
    const vStrength = Math.max(Math.abs(dPitch) / GAZE.pitchAway, dY > 0 ? dY / GAZE.gazeDownAway : -dY / GAZE.gazeUpAway);
    if (horizontal && (!vertical || hStrength >= vStrength)) return horizontal > 0 ? "left" : "right";
    return vertical > 0 ? "down" : "up";
  }

  private trackGaze(sample: GazeSample, dt: number) {
    const dir = this.direction(sample);
    if (!dir) {
      this.endAway(sample.t);
      return;
    }
    if (this.away && this.away.direction !== dir) this.endAway(sample.t);
    if (!this.away) this.away = { start: sample.t, direction: dir, speakingMs: 0, flagged: false };
    if (sample.speaking) {
      this.away.speakingMs += dt;
      this.awayWhileAnsweringMs += dt;
    }
    const length = sample.t - this.away.start;
    if (!this.away.flagged && length >= GAZE.flagLookAwayMs && this.away.speakingMs >= length / 2) {
      this.away.flagged = true;
      this.flags.push({
        at: this.away.start,
        source: "camera",
        kind: "looked_away",
        detail: `Looked ${dir}, away from the screen, for ${Math.round(length / 1000)}+ seconds while answering.`,
        seconds: Math.round(length / 1000),
      });
    }
  }

  private endAway(t: number) {
    const run = this.away;
    if (!run) return;
    this.away = null;
    const length = t - run.start;
    if (length < GAZE.minGlanceMs) return;
    this.longestAwayMs = Math.max(this.longestAwayMs, length);
    this.glances[run.direction] = (this.glances[run.direction] ?? 0) + 1;
    if (run.speakingMs < length / 2) return;
    const count = (this.answeringGlances[run.direction] ?? 0) + 1;
    this.answeringGlances[run.direction] = count;
    if (count >= GAZE.flagGlances && !this.glanceFlagged.has(run.direction)) {
      this.glanceFlagged.add(run.direction);
      this.flags.push({
        at: run.start,
        source: "camera",
        kind: "repeated_glances",
        detail: `Glanced ${run.direction}, off screen, ${count} times while answering, as if checking something there.`,
      });
    }
  }

  private trackFaces(sample: GazeSample, dt: number) {
    if (sample.faces === 0) {
      this.noFaceMs += dt;
      this.noFaceStart ??= sample.t;
      if (!this.noFaceFlagged && sample.t - this.noFaceStart >= GAZE.noFaceFlagMs) {
        this.noFaceFlagged = true;
        this.flags.push({ at: this.noFaceStart, source: "camera", kind: "no_face", detail: `Out of the camera's view for ${Math.round(GAZE.noFaceFlagMs / 1000)}+ seconds.` });
      }
    } else {
      this.noFaceStart = null;
      this.noFaceFlagged = false;
    }
    if (sample.faces >= 2) {
      this.multiFaceMs += dt;
      this.multiStart ??= sample.t;
      if (!this.multiFlagged && sample.t - this.multiStart >= GAZE.multiFaceFlagMs) {
        this.multiFlagged = true;
        this.flags.push({ at: this.multiStart, source: "camera", kind: "multiple_faces", detail: "A second face was in view." });
      }
    } else {
      this.multiStart = null;
      this.multiFlagged = false;
    }
  }

  /**
   * Reading leaves a signature: the eyes drift steadily across a line, then jump back
   * to the start of the next one. Count those jumps ("return sweeps") while speaking.
   */
  private trackReading(sample: GazeSample) {
    if (sample.gazeX === null || !this.baseline) return;
    // Reading direction is the candidate's left-to-right, which is decreasing gazeX here.
    const x = this.baseline.gazeX - sample.gazeX;
    const t = sample.t;
    if (!this.riseStart || x < this.riseStart.x) this.riseStart = { t, x };
    if (!this.peak || x >= this.peak.x) this.peak = { t, x };
    const rose = this.peak.x - this.riseStart.x >= GAZE.sweepRise && this.peak.t - this.riseStart.t >= GAZE.sweepRiseMinMs;
    const dropped = this.peak.x - x >= GAZE.sweepDrop && t - this.peak.t <= GAZE.sweepDropMaxMs;
    if (rose && dropped) {
      this.sweeps = [...this.sweeps.filter((s) => t - s <= GAZE.readingWindowMs), t];
      this.riseStart = { t, x };
      this.peak = { t, x };
      if (this.sweeps.length >= GAZE.readingSweeps && t - this.lastReadingFlagAt > 60_000) {
        this.lastReadingFlagAt = t;
        this.readingEpisodes += 1;
        this.flags.push({
          at: this.sweeps[0],
          source: "camera",
          kind: "reading_pattern",
          detail: `Eye movement around ${clock(this.sweeps[0])} looked like reading lines of text while answering.`,
        });
      }
    } else if (t - this.peak.t > GAZE.sweepDropMaxMs && x < this.peak.x - GAZE.sweepDrop / 2) {
      // A slow drift back isn't a sweep; start measuring a new line.
      this.riseStart = { t, x };
      this.peak = { t, x };
    }
  }

  summary(): CameraSummary {
    const answering = this.answeringMs || 1;
    return {
      faceVisible: this.analysedMs ? Math.min(1, this.faceMs / this.analysedMs) : 0,
      answeringSeconds: Math.round(this.answeringMs / 1000),
      lookingAwayWhileAnswering: Math.min(1, this.awayWhileAnsweringMs / answering),
      longestLookAwaySeconds: Math.round(this.longestAwayMs / 1000),
      glances: { ...this.glances },
      noFaceSeconds: Math.round(this.noFaceMs / 1000),
      multipleFacesSeconds: Math.round(this.multiFaceMs / 1000),
      readingEpisodes: this.readingEpisodes,
    };
  }

  get calibrated() {
    return this.baseline !== null;
  }
}
