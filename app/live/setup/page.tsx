import type { Metadata } from "next";
import { notFound } from "next/navigation";

import { QuickSetupPage } from "@/features/live-interview/QuickSetupPage";
import { liveInterviewsEnabled } from "@/lib/live-interview/flag";

export const metadata: Metadata = { title: "Interview setup — CTRL", robots: { index: false } };

interface Props {
  searchParams: Promise<{ url?: string; role?: string; mode?: string }>;
}

/** `?url=&role=` (from /try) starts reading that website straight away; `?mode=pdf` opens the upload. */
export default async function LiveInterviewSetupPage({ searchParams }: Props) {
  if (!liveInterviewsEnabled()) notFound();
  const { url, role, mode } = await searchParams;
  return (
    <QuickSetupPage
      initialUrl={url?.trim().slice(0, 300) || undefined}
      initialRole={role?.trim().slice(0, 120) || undefined}
      initialMode={mode === "pdf" ? "pdf" : "website"}
    />
  );
}
