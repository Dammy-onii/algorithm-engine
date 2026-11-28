import { describe, expect, it } from "vitest";

import { GAZE, GazeAnalyzer, type GazeSample } from "../gaze";

const STEP = 100; // 10 frames a second

function frame(t: number, over: Partial<GazeSample> = {}): GazeSample {
  return { t, faces: 1, yaw: 0.05, pitch: 0.1, gazeX: 0, gazeY: 0, speaking: false, ...over };
}

/** Feed `ms` of frames starting at `t`, returning the time after them and any flags. */
function feed(a: GazeAnalyzer, t: number, ms: number, over: Partial<GazeSample> | ((t: number) => Partial<GazeSample>) = {}) {
  const flags = [];
  for (let i = 0; i < ms; i += STEP) {
    const tt = t + i;
    flags.push(...a.add(frame(tt, typeof over === "function" ? over(tt) : over)));
  }
  return { t: t + ms, flags };
}

function calibrated() {
  const a = new GazeAnalyzer();
  const { t } = feed(a, 0, GAZE.calibrationSamples * STEP + STEP);
  expect(a.calibrated).toBe(true);
  return { a, t };
}

describe("GazeAnalyzer", () => {
  it("raises nothing for a candidate looking at the screen", () => {
    const { a, t } = calibrated();
    const { flags } = feed(a, t, 30_000, { speaking: true });
    expect(flags).toEqual([]);
    expect(a.summary().lookingAwayWhileAnswering).toBe(0);
  });

  it("uses the candidate's own baseline, so an offset camera isn't 'looking away'", () => {
    const a = new GazeAnalyzer();
    let { t } = feed(a, 0, 4000, { yaw: 0.4, gazeY: 0.3 }); // camera off to one side
    ({ t } = feed(a, t, 20_000, { yaw: 0.4, gazeY: 0.3, speaking: true }));
    expect(a.summary().glances).toEqual({});
  });

  it("flags a long look away while answering, but not while thinking quietly", () => {
    const { a, t } = calibrated();
    const thinking = feed(a, t, 10_000, { yaw: 0.5, speaking: false });
    expect(thinking.flags).toEqual([]);
    const back = feed(a, thinking.t, 2000);
    const answering = feed(a, back.t, 10_000, { yaw: -0.5, speaking: true });
    expect(answering.flags.map((f) => f.kind)).toEqual(["looked_away"]);
    expect(answering.flags[0].detail).toMatch(/right/);
  });

  it("flags repeated glances to the same spot while answering", () => {
    const start = calibrated();
    const a = start.a;
    let t = start.t;
    const kinds: string[] = [];
    for (let i = 0; i < GAZE.flagGlances; i++) {
      ({ t } = feed(a, t, 1500, { gazeY: 0.7, speaking: true })); // look down (notes, phone)
      const r = feed(a, t, 2000, { speaking: true });
      t = r.t;
      kinds.push(...r.flags.map((f) => f.kind));
    }
    expect(kinds).toContain("repeated_glances");
    expect(a.summary().glances.down).toBe(GAZE.flagGlances);
  });

  it("recognises the left-to-right sweep of reading lines of text", () => {
    const { a, t } = calibrated();
    // Each line: eyes drift across over ~1.5 s, then jump back in one frame.
    const reading = (tt: number) => {
      const phase = (tt - t) % 1600;
      return { speaking: true, gazeX: phase < 1500 ? -0.4 * (phase / 1500) + 0.2 : 0.2 };
    };
    const { flags } = feed(a, t, 12_000, reading);
    expect(flags.map((f) => f.kind)).toContain("reading_pattern");
    expect(a.summary().readingEpisodes).toBe(1);
  });

  it("flags leaving the frame and a second face", () => {
    const { a, t } = calibrated();
    const gone = feed(a, t, 6000, { faces: 0, yaw: null, pitch: null, gazeX: null, gazeY: null });
    const two = feed(a, gone.t, 2000, { faces: 2 });
    expect([...gone.flags, ...two.flags].map((f) => f.kind)).toEqual(["no_face", "multiple_faces"]);
    const s = a.summary();
    expect(s.noFaceSeconds).toBeGreaterThanOrEqual(5);
    expect(s.faceVisible).toBeLessThan(1);
  });
});
