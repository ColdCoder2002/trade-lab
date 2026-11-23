"use client";

import { CandlestickSeries, createChart, type UTCTimestamp } from "lightweight-charts";
import { useCallback, useEffect, useRef, useState } from "react";

type Candle = { time: string; open: string; high: string; low: string; close: string; volume: number };
type CandlesResponse = { symbol: string; name: string; candles: Candle[] };
type Status = "loading" | "syncing" | "ready" | "error";

async function apiError(res: Response): Promise<string> {
  try {
    const body = (await res.json()) as { error?: { message?: string } };
    if (body.error?.message) return body.error.message;
  } catch {}
  return "Something went wrong. Please try again.";
}

async function fetchCandles(symbol: string): Promise<CandlesResponse> {
  const res = await fetch(`/api/candles?symbol=${encodeURIComponent(symbol)}`);
  if (!res.ok) throw new Error(await apiError(res));
  return (await res.json()) as CandlesResponse;
}

async function syncCandles(symbol: string): Promise<void> {
  const res = await fetch("/api/candles/sync", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ symbol }),
  });
  if (!res.ok) throw new Error(await apiError(res));
}

function toTime(day: string): UTCTimestamp {
  return (Date.parse(`${day}T00:00:00Z`) / 1000) as UTCTimestamp;
}

export function CandleChart({ symbol }: { symbol: string }) {
  const box = useRef<HTMLDivElement>(null);
  const [data, setData] = useState<CandlesResponse | null>(null);
  const [status, setStatus] = useState<Status>("loading");
  const [error, setError] = useState<string | null>(null);

  const load = useCallback(
    async (forceSync: boolean) => {
      setError(null);
      try {
        let res = forceSync ? null : await fetchCandles(symbol);
        if (!res || res.candles.length === 0) {
          setStatus("syncing");
          await syncCandles(symbol);
          res = await fetchCandles(symbol);
        }
        setData(res);
        setStatus("ready");
      } catch (e) {
        setError(e instanceof Error ? e.message : "Something went wrong.");
        setStatus("error");
      }
    },
    [symbol],
  );

  useEffect(() => {
    void Promise.resolve().then(() => load(false));
  }, [load]);

  useEffect(() => {
    if (!box.current || !data || data.candles.length === 0) return;
    const chart = createChart(box.current, {
      autoSize: true,
      layout: { background: { color: "transparent" }, textColor: "#a1a1aa" },
      grid: { vertLines: { color: "#27272a" }, horzLines: { color: "#27272a" } },
      timeScale: { borderColor: "#3f3f46" },
      rightPriceScale: { borderColor: "#3f3f46" },
    });
    const series = chart.addSeries(CandlestickSeries, {
      upColor: "#10b981",
      downColor: "#ef4444",
      wickUpColor: "#10b981",
      wickDownColor: "#ef4444",
      borderVisible: false,
    });
    series.setData(
      data.candles.map((c) => ({
        time: toTime(c.time),
        open: Number(c.open),
        high: Number(c.high),
        low: Number(c.low),
        close: Number(c.close),
      })),
    );
    const n = data.candles.length;
    chart.timeScale().setVisibleLogicalRange({ from: Math.max(0, n - 130), to: n + 2 });
    return () => chart.remove();
  }, [data]);

  const candles = data?.candles ?? [];
  const last = candles.at(-1);
  const prev = candles.at(-2);
  const change = last && prev ? Number(last.close) - Number(prev.close) : 0;
  const pct = last && prev ? (change / Number(prev.close)) * 100 : 0;

  return (
    <section className="w-full max-w-4xl rounded-2xl border border-zinc-800 p-4 text-left">
      <div className="mb-3 flex flex-wrap items-end justify-between gap-2">
        <div>
          <h2 className="text-xl font-semibold">{data?.name ?? symbol}</h2>
          <p className="text-xs text-zinc-500">
            NSE · {symbol} · Daily
            {candles.length > 0 && ` · ${candles[0].time} → ${last?.time} (${candles.length} days)`}
          </p>
        </div>
        {last && (
          <div className="text-right">
            <div className="text-2xl font-semibold">₹{last.close}</div>
            <div className={`text-sm ${change >= 0 ? "text-emerald-500" : "text-red-500"}`}>
              {change >= 0 ? "+" : ""}
              {change.toFixed(2)} ({pct.toFixed(2)}%) · last close
            </div>
          </div>
        )}
      </div>
      <div ref={box} className="h-[360px] w-full sm:h-[440px]" />
      <div className="mt-3 flex items-center justify-between gap-2 text-sm">
        <span className="text-zinc-500">
          {status === "loading" && "Loading…"}
          {status === "syncing" && "Downloading 5 years of data from Angel…"}
          {status === "error" && <span className="text-red-500">{error}</span>}
        </span>
        <button
          onClick={() => void load(true)}
          disabled={status === "syncing"}
          className="rounded-lg border border-zinc-600 px-3 py-1.5 hover:bg-zinc-800 disabled:opacity-50"
        >
          Update data
        </button>
      </div>
    </section>
  );
}
