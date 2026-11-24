import type { Metadata } from "next";

import { JournalView } from "@/components/journal/journal-view";

export const metadata: Metadata = { title: "Signal Journal · Trade-Lab" };

export default function JournalPage() {
  return <JournalView />;
}
