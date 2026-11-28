import type { Metadata } from "next";
import { notFound } from "next/navigation";

import { LiveInterviewAuthorPage } from "@/features/live-interview/LiveInterviewAuthorPage";
import { liveInterviewsEnabled } from "@/lib/live-interview/flag";

export const metadata: Metadata = { title: "New live interview — CTRL", robots: { index: false } };

export default function NewLiveInterviewPage() {
  if (!liveInterviewsEnabled()) notFound();
  return <LiveInterviewAuthorPage />;
}
