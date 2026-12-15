import type { Metadata } from "next";
import { Suspense } from "react";

import { FnoJournalView } from "@/components/fno/book/journal-view";

export const metadata: Metadata = { title: "F&O journal · Trade-Lab" };

export default function FnoJournalPage() {
  return (
    <Suspense>
      <FnoJournalView />
    </Suspense>
  );
}
