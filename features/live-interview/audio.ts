/**
 * Browser audio for Gemini Live: the mic goes in as 16 kHz 16-bit PCM, and the agent's
 * voice comes back as 24 kHz 16-bit PCM, scheduled back to back so it plays smoothly.
 */

export const INPUT_RATE = 16_000;
export const OUTPUT_RATE = 24_000;

/** AudioWorklet that forwards raw mic samples to the main thread. */
const WORKLET_SOURCE = `
class MicTap extends AudioWorkletProcessor {
  process(inputs) {
    const channel = inputs[0] && inputs[0][0];
    if (channel) this.port.postMessage(channel.slice(0));
    return true;
  }
}
registerProcessor("mic-tap", MicTap);
`;

/** Average-downsample float samples to 16 kHz and convert to 16-bit PCM. */
export function downsampleToPcm16(input: Float32Array, inputRate: number, outputRate = INPUT_RATE): Int16Array {
  const ratio = inputRate / outputRate;
  const length = Math.floor(input.length / ratio);
  const out = new Int16Array(length);
  for (let i = 0; i < length; i++) {
    const start = Math.floor(i * ratio);
    const end = Math.min(input.length, Math.floor((i + 1) * ratio));
    let sum = 0;
    for (let j = start; j < end; j++) sum += input[j];
    const sample = Math.max(-1, Math.min(1, sum / Math.max(1, end - start)));
    out[i] = sample < 0 ? sample * 0x8000 : sample * 0x7fff;
  }
  return out;
}

export function bytesToBase64(bytes: Uint8Array): string {
  let binary = "";
  for (let i = 0; i < bytes.length; i += 0x8000) {
    binary += String.fromCharCode(...bytes.subarray(i, i + 0x8000));
  }
  return btoa(binary);
}

export function base64ToPcm16Float(data: string): Float32Array {
  const binary = atob(data);
  const view = new DataView(new ArrayBuffer(binary.length));
  for (let i = 0; i < binary.length; i++) view.setUint8(i, binary.charCodeAt(i));
  const out = new Float32Array(Math.floor(binary.length / 2));
  for (let i = 0; i < out.length; i++) out[i] = view.getInt16(i * 2, true) / 0x8000;
  return out;
}

export interface Microphone {
  stop(): void;
}

/**
 * Capture the mic and call `onChunk` with ~60 ms base64 PCM chunks, plus a 0–1 level
 * for the meter. Echo cancellation keeps the agent's voice out of the mic.
 */
export async function startMicrophone(
  onChunk: (base64Pcm: string) => void,
  onLevel: (level: number) => void,
  /** Chunks quieter than this level are sent as silence (a noise gate). 0 = off. */
  gateLevel: () => number = () => 0,
  /** The microphone the candidate picked on the setup screen; the default when unset. */
  deviceId?: string,
): Promise<Microphone> {
  const stream = await navigator.mediaDevices.getUserMedia({
    audio: {
      channelCount: 1,
      echoCancellation: true,
      noiseSuppression: true,
      autoGainControl: true,
      ...(deviceId ? { deviceId: { exact: deviceId } } : {}),
    },
  });
  const context = new AudioContext();
  const url = URL.createObjectURL(new Blob([WORKLET_SOURCE], { type: "application/javascript" }));
  await context.audioWorklet.addModule(url);
  URL.revokeObjectURL(url);

  const source = context.createMediaStreamSource(stream);
  const tap = new AudioWorkletNode(context, "mic-tap");
  const silent = context.createGain();
  silent.gain.value = 0; // keep the graph pulling samples without playing the mic back
  source.connect(tap).connect(silent).connect(context.destination);

  const chunkSamples = Math.round(context.sampleRate * 0.06);
  let pending: Float32Array[] = [];
  let pendingLength = 0;

  tap.port.onmessage = (event: MessageEvent<Float32Array>) => {
    const frame = event.data;
    pending.push(frame);
    pendingLength += frame.length;
    if (pendingLength < chunkSamples) return;
    const joined = new Float32Array(pendingLength);
    let offset = 0;
    let energy = 0;
    for (const part of pending) {
      joined.set(part, offset);
      offset += part.length;
    }
    for (let i = 0; i < joined.length; i++) energy += joined[i] * joined[i];
    const level = Math.min(1, Math.sqrt(energy / joined.length) * 6);
    onLevel(level);
    pending = [];
    pendingLength = 0;
    const pcm = downsampleToPcm16(joined, context.sampleRate);
    // Keep the stream continuous (Gemini times turns from it) but send silence for noise.
    if (level < gateLevel()) pcm.fill(0);
    onChunk(bytesToBase64(new Uint8Array(pcm.buffer)));
  };

  return {
    stop() {
      tap.port.onmessage = null;
      stream.getTracks().forEach((track) => track.stop());
      void context.close();
    },
  };
}

/** Plays the agent's audio chunks in order; `interrupt` stops it at once (barge-in). */
export class VoicePlayer {
  private context = new AudioContext({ sampleRate: OUTPUT_RATE });
  private nextStart = 0;
  private sources = new Set<AudioBufferSourceNode>();

  constructor(private readonly onSpeakingChange: (speaking: boolean) => void) {}

  async resume() {
    if (this.context.state === "suspended") await this.context.resume();
  }

  get speaking() {
    return this.sources.size > 0;
  }

  enqueue(base64Pcm: string) {
    const samples = base64ToPcm16Float(base64Pcm);
    if (samples.length === 0) return;
    const buffer = this.context.createBuffer(1, samples.length, OUTPUT_RATE);
    buffer.copyToChannel(samples as Float32Array<ArrayBuffer>, 0);
    const node = this.context.createBufferSource();
    node.buffer = buffer;
    node.connect(this.context.destination);
    const startAt = Math.max(this.context.currentTime + 0.02, this.nextStart);
    node.start(startAt);
    this.nextStart = startAt + buffer.duration;
    const wasSpeaking = this.speaking;
    this.sources.add(node);
    if (!wasSpeaking) this.onSpeakingChange(true);
    node.onended = () => {
      this.sources.delete(node);
      if (!this.speaking) this.onSpeakingChange(false);
    };
  }

  interrupt() {
    for (const node of this.sources) {
      node.onended = null;
      try {
        node.stop();
      } catch {
        // already stopped
      }
    }
    this.sources.clear();
    this.nextStart = 0;
    this.onSpeakingChange(false);
  }

  close() {
    this.interrupt();
    void this.context.close();
  }
}
