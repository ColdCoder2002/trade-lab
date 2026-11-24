import type { Metadata } from "next";
import { Suspense } from "react";

import { BacktestView } from "@/components/backtest/backtest-view";

export const metadata: Metadata = { title: "Backtest · Trade-Lab" };

export default function BacktestPage() {
  return (
    <Suspense>
      <BacktestView />
    </Suspense>
  );
}
