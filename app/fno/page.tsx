import type { Metadata } from "next";
import { Suspense } from "react";

import { FnoLiveView } from "@/components/fno/live/live-view";

export const metadata: Metadata = { title: "Nifty live · F&O · Trade-Lab" };

export default function FnoLivePage() {
  return (
    <Suspense fallback={null}>
      <FnoLiveView />
    </Suspense>
  );
}
