import type { Metadata } from "next";
import { Suspense } from "react";

import { ScanView } from "@/components/backtest/scan/scan-view";

export const metadata: Metadata = { title: "Strategy scan · Trade-Lab" };

export default function ScanPage() {
  return (
    <Suspense>
      <ScanView />
    </Suspense>
  );
}
