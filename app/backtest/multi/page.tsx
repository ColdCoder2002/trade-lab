import type { Metadata } from "next";
import { Suspense } from "react";

import { MultiView } from "@/components/backtest/multi/multi-view";

export const metadata: Metadata = { title: "Many stocks · Trade-Lab" };

export default function MultiPage() {
  return (
    <Suspense>
      <MultiView />
    </Suspense>
  );
}
