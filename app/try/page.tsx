import type { Metadata } from "next";

import { TryPage } from "@/features/landing/pages/TryPage";
import { liveInterviewsEnabled } from "@/lib/live-interview/flag";

export const metadata: Metadata = {
  title: "Try CTRL",
  description: "Set up interviews from your company website in seconds, or take a demo assessment as a candidate would.",
};

/** Where every "Try it now" button lands. */
export default function TryRoute() {
  return <TryPage recruiterSetup={liveInterviewsEnabled()} />;
}
