"use client";

import { useState } from "react";

import { BacktestCard, type BacktestResult } from "./backtest-card";
import { CandleChart } from "./candle-chart";

export function StockPanel({ symbol }: { symbol: string }) {
  const [overlay, setOverlay] = useState<BacktestResult | null>(null);
  return (
    <div className="flex w-full flex-col items-center gap-5">
      <CandleChart symbol={symbol} overlay={overlay} />
      {overlay && (
        <p className="-mt-3 text-xs text-zinc-500">
          <span className="text-amber-500">━ EMA {overlay.fast}</span>
          {"  "}
          <span className="text-blue-400">━ EMA {overlay.slow}</span>
          {"  "}
          <span className="text-emerald-500">▲ buy</span>
          {"  "}
          <span className="text-red-500">▼ sell</span>
        </p>
      )}
      <BacktestCard symbol={symbol} onResult={setOverlay} />
    </div>
  );
}
