"use client";

import { useEffect, useRef } from "react";

import type { Theme } from "./theme";

/** TradingView's free Advanced Chart widget (their data, their drawing tools). */
export function TradingViewChart({ symbol, theme }: { symbol: string; theme: Theme }) {
  const box = useRef<HTMLDivElement>(null);
  useEffect(() => {
    const el = box.current;
    if (!el) return;
    el.innerHTML = '<div class="tradingview-widget-container__widget" style="height:100%;width:100%"></div>';
    const s = document.createElement("script");
    s.src = "https://s3.tradingview.com/external-embedding/embed-widget-advanced-chart.js";
    s.async = true;
    s.type = "text/javascript";
    s.innerHTML = JSON.stringify({
      autosize: true,
      symbol,
      interval: "D",
      timezone: "Asia/Kolkata",
      theme,
      style: "1",
      locale: "en",
      allow_symbol_change: false,
      withdateranges: true,
      hide_side_toolbar: false,
      details: false,
      calendar: false,
      support_host: "https://www.tradingview.com",
    });
    el.appendChild(s);
    return () => {
      el.innerHTML = "";
    };
  }, [symbol, theme]);
  return (
    <div className="flex h-full flex-col">
      <div ref={box} className="tradingview-widget-container min-h-0 flex-1" data-testid="tradingview" />
      <p className="px-3 py-1 text-[10px] text-zinc-500">
        Chart and data by{" "}
        <a href="https://www.tradingview.com/" target="_blank" rel="noopener noreferrer nofollow" className="underline">
          TradingView
        </a>
        . Our backtest and paper trades are not shown here.
      </p>
    </div>
  );
}
