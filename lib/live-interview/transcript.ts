import type { IntegrityFlag, IntegrityFlagKind, Speaker, TopicNote, TranscriptTurn } from "./types";

export const MAX_TURNS = 2000;
export const MAX_TURN_CHARS = 4000;
export const MAX_NOTES = 100;

/** Lowercase, drop punctuation and collapse whitespace so quote checks survive formatting. */
export function normalizeText(text: string): string {
  return text
    .toLowerCase()
    .replace(/[‘’]/g, "'")
    .replace(/[^\p{L}\p{N}']+/gu, " ")
    .replace(/\s+/g, " ")
    .trim();
}

/**
 * True when `quote` appears word-for-word in one of the candidate's turns. `turn` is
 * the 1-based index the scorer cited; if that turn does not hold the quote (models
 * often cite the neighbouring turn) any candidate turn is accepted. Interviewer turns
 * never count: a score must rest on what the candidate said.
 */
export function quoteIsInTranscript(transcript: TranscriptTurn[], turn: number, quote: string): boolean {
  const needle = normalizeText(quote);
  if (needle.split(" ").length < 3) return false; // too short to prove anything
  const cited = transcript[turn - 1];
  if (cited?.speaker === "candidate" && normalizeText(cited.text).includes(needle)) return true;
  return transcript.some((t) => t.speaker === "candidate" && normalizeText(t.text).includes(needle));
}

/** Words per minute for a turn, when we know how long it lasted. */
export function wordsPerMinute(turn: TranscriptTurn): number | null {
  if (turn.endAt === undefined || turn.endAt - turn.at < 3000) return null;
  const words = turn.text.split(/\s+/).filter(Boolean).length;
  return Math.round(words / ((turn.endAt - turn.at) / 60_000));
}

/**
 * The transcript as numbered lines. With `withTiming`, candidate lines say how long they
 * took to start answering and how fast they spoke (for the integrity review).
 */
export function formatTranscript(transcript: TranscriptTurn[], withTiming = false): string {
  return transcript
    .map((t, i) => {
      const who = t.speaker === "candidate" ? "CANDIDATE" : "INTERVIEWER";
      const timing: string[] = [];
      if (withTiming && t.speaker === "candidate") {
        if (t.delayMs !== undefined) timing.push(`started after ${Math.round(t.delayMs / 1000)}s`);
        const wpm = wordsPerMinute(t);
        if (wpm !== null) timing.push(`~${wpm} words/min`);
      }
      return `[${i + 1}] ${who}${timing.length ? ` (${timing.join(", ")})` : ""}: ${t.text}`;
    })
    .join("\n");
}

const SPEAKERS: Speaker[] = ["interviewer", "candidate"];

function ms(value: unknown): number {
  const n = Number(value);
  return Number.isFinite(n) && n >= 0 ? Math.round(n) : 0;
}

const FLAG_KINDS: IntegrityFlagKind[] = [
  "long_pause", "other_voice", "reading", "typing", "coached", "other",
  "looked_away", "repeated_glances", "reading_pattern", "no_face", "multiple_faces", "phone_or_notes",
];

export function sanitizeFlags(value: unknown): IntegrityFlag[] {
  if (!Array.isArray(value)) return [];
  const flags: IntegrityFlag[] = [];
  for (const raw of value.slice(0, 200)) {
    const f = raw as Partial<IntegrityFlag>;
    if (!FLAG_KINDS.includes(f.kind as IntegrityFlagKind) || !["timing", "camera", "interviewer"].includes(f.source as string)) continue;
    const flag: IntegrityFlag = { at: ms(f.at), source: f.source as IntegrityFlag["source"], kind: f.kind as IntegrityFlagKind, detail: String(f.detail ?? "").slice(0, 500) };
    if (f.seconds !== undefined) flag.seconds = ms(f.seconds);
    flags.push(flag);
  }
  return flags;
}

/** Validate turns sent from the browser. Invalid entries are dropped, not fatal. */
export function sanitizeTurns(value: unknown): TranscriptTurn[] {
  if (!Array.isArray(value)) return [];
  const turns: TranscriptTurn[] = [];
  for (const raw of value.slice(0, MAX_TURNS)) {
    const t = raw as Partial<TranscriptTurn>;
    if (!SPEAKERS.includes(t.speaker as Speaker) || typeof t.text !== "string") continue;
    const text = t.text.trim().slice(0, MAX_TURN_CHARS);
    if (!text) continue;
    const turn: TranscriptTurn = { speaker: t.speaker as Speaker, text, at: ms(t.at) };
    if (t.endAt !== undefined) turn.endAt = ms(t.endAt);
    if (t.delayMs !== undefined && t.speaker === "candidate") turn.delayMs = ms(t.delayMs);
    turns.push(turn);
  }
  return turns;
}

export function sanitizeNotes(value: unknown): TopicNote[] {
  if (!Array.isArray(value)) return [];
  const notes: TopicNote[] = [];
  for (const raw of value.slice(0, MAX_NOTES)) {
    const n = raw as Partial<TopicNote>;
    if (typeof n.topic !== "string" || typeof n.summary !== "string") continue;
    const at = Number(n.at);
    notes.push({
      topic: n.topic.trim().slice(0, 300),
      summary: n.summary.trim().slice(0, 1000),
      at: Number.isFinite(at) && at >= 0 ? Math.round(at) : 0,
    });
  }
  return notes;
}

/**
 * Merge streamed transcription fragments into turns: consecutive fragments from the
 * same speaker join one turn. Used in the browser as Gemini streams captions.
 */
export function appendFragment(turns: TranscriptTurn[], speaker: Speaker, fragment: string, at: number): TranscriptTurn[] {
  if (!fragment) return turns;
  const last = turns[turns.length - 1];
  if (last && last.speaker === speaker) {
    // Gemini's fragments carry their own leading spaces, so plain concatenation is right.
    return [...turns.slice(0, -1), { ...last, text: last.text + fragment, endAt: at }];
  }
  return [...turns, { speaker, text: fragment.trimStart(), at, endAt: at }];
}
