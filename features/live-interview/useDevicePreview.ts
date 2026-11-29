"use client";

import { useEffect, useRef, useState } from "react";

export interface DevicePreview {
  stream: MediaStream | null;
  mics: MediaDeviceInfo[];
  cameras: MediaDeviceInfo[];
  /** 0–1, updated about ten times a second. */
  level: number;
  /** True once the candidate has spoken clearly for a moment. */
  micHeard: boolean;
  error: string | null;
}

/** Any sound clearly above the room's own background noise counts as the candidate speaking. */
const MIN_SPEECH_LEVEL = 0.035;
const OVER_NOISE = 2.5;
/** Total time spent speaking (pauses between words don't reset it). */
const HEARD_MS = 400;

/**
 * The setup screen's microphone and camera preview: opens the chosen devices, lists
 * the alternatives and measures the mic level. Everything stops when `enabled` goes
 * false (e.g. when the call starts and opens the devices itself).
 */
export function useDevicePreview({ enabled, video, micId, cameraId }: { enabled: boolean; video: boolean; micId: string; cameraId: string }): DevicePreview {
  const [stream, setStream] = useState<MediaStream | null>(null);
  const [mics, setMics] = useState<MediaDeviceInfo[]>([]);
  const [cameras, setCameras] = useState<MediaDeviceInfo[]>([]);
  const [level, setLevel] = useState(0);
  const [micHeard, setMicHeard] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const spokenMs = useRef(0);

  useEffect(() => {
    if (!enabled) return;
    let cancelled = false;
    let media: MediaStream | null = null;
    let context: AudioContext | null = null;
    let frame = 0;
    let lastPush = 0;
    let removeResume = () => {};

    (async () => {
      try {
        media = await navigator.mediaDevices.getUserMedia({
          audio: micId ? { deviceId: { exact: micId } } : true,
          video: video ? { width: { ideal: 1280 }, height: { ideal: 720 }, ...(cameraId ? { deviceId: { exact: cameraId } } : { facingMode: "user" }) } : false,
        });
        if (cancelled) {
          media.getTracks().forEach((t) => t.stop());
          return;
        }
        setStream(media);
        setError(null);
        const devices = await navigator.mediaDevices.enumerateDevices();
        setMics(devices.filter((d) => d.kind === "audioinput" && d.deviceId));
        setCameras(devices.filter((d) => d.kind === "videoinput" && d.deviceId));

        context = new AudioContext();
        // Browsers start audio paused until the page is clicked (always the case inside the
        // interview link's frame), which leaves the meter silent: resume now and on any click or key.
        const audio = context;
        const resume = () => void audio.resume().catch(() => {});
        resume();
        window.addEventListener("pointerdown", resume);
        window.addEventListener("keydown", resume);
        removeResume = () => {
          window.removeEventListener("pointerdown", resume);
          window.removeEventListener("keydown", resume);
        };
        const analyser = context.createAnalyser();
        analyser.fftSize = 1024;
        context.createMediaStreamSource(media).connect(analyser);
        const samples = new Float32Array(analyser.fftSize);
        let noise = 0.02;
        let last = performance.now();
        const tick = (now: number) => {
          analyser.getFloatTimeDomainData(samples);
          let energy = 0;
          for (const s of samples) energy += s * s;
          const value = Math.min(1, Math.sqrt(energy / samples.length) * 6);
          const elapsed = Math.min(100, now - last);
          last = now;
          // Follow the background level down quickly and up slowly, so speech doesn't raise it.
          noise = value < noise ? value : noise + (value - noise) * 0.002;
          if (value > Math.max(MIN_SPEECH_LEVEL, noise * OVER_NOISE)) {
            spokenMs.current += elapsed;
            if (spokenMs.current >= HEARD_MS) setMicHeard(true);
          }
          if (now - lastPush > 100) {
            lastPush = now;
            setLevel(value);
          }
          frame = requestAnimationFrame(tick);
        };
        frame = requestAnimationFrame(tick);
      } catch (err) {
        if (cancelled) return;
        const name = err instanceof DOMException ? err.name : "";
        setStream(null);
        setError(
          name === "NotAllowedError"
            ? "Your browser blocked the microphone or camera. Allow access for this site (the icon in the address bar), then reload."
            : name === "NotFoundError" || name === "OverconstrainedError"
              ? "We couldn't find that device. Check it's connected, or pick another."
              : "We couldn't open your microphone or camera.",
        );
      }
    })();

    return () => {
      cancelled = true;
      cancelAnimationFrame(frame);
      removeResume();
      media?.getTracks().forEach((t) => t.stop());
      void context?.close();
    };
  }, [enabled, video, micId, cameraId]);

  return { stream: enabled ? stream : null, mics, cameras, level: enabled ? level : 0, micHeard, error };
}

/** A short two-note chime through the speakers, so candidates can check they hear the interviewer. */
export function playTestSound() {
  const context = new AudioContext();
  const gain = context.createGain();
  gain.connect(context.destination);
  [660, 880].forEach((frequency, i) => {
    const tone = context.createOscillator();
    tone.frequency.value = frequency;
    tone.connect(gain);
    const start = context.currentTime + i * 0.28;
    gain.gain.setValueAtTime(0.0001, start);
    gain.gain.exponentialRampToValueAtTime(0.25, start + 0.02);
    gain.gain.exponentialRampToValueAtTime(0.0001, start + 0.25);
    tone.start(start);
    tone.stop(start + 0.26);
  });
  setTimeout(() => void context.close(), 900);
}
