/**
 * Live interviews call paid APIs (Gemini Live for the call, Claude and Gemini for
 * scoring) and company interviews need a real database, so they are hidden on
 * production builds until NEXT_PUBLIC_LIVE_INTERVIEWS=true. Always on in `next dev`.
 */
export function liveInterviewsEnabled(): boolean {
  return process.env.NEXT_PUBLIC_LIVE_INTERVIEWS === "true" || process.env.NODE_ENV !== "production";
}
