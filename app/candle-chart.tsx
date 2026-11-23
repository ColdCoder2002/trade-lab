"use client";

import {
  CandlestickSeries,
  createChart,
  createSeriesMarkers,
  LineSeries,
  type ISeriesApi,
  type SeriesMarker,
  type UTCTimestamp,
} from "lightweight-charts";
import { useCallback, useEffect, useRef, useState } from "react";

import { motion } from "motion/react";

import type { BacktestResult } from "./backtest-card";
import { rupees, signed } from "./format";
import { isMarketOpen, istToday } from "./lib/market";

type Candle = { time: string; open: string; high: string; low: string; close: string; volume: number };
type CandlesResponse = { symbol: string; name: string; candles: Candle[] };
type Status = "loading" | "syncing" | "ready" | "error";
type Quote = {
  ltp: string;
  open: string;
  high: string;
  low: string;
  prev_close: string;
  change: string;
  change_pct: string;
  time_ist: string;
};

const POLL_MS = 3000;

async function apiError(res: Response): Promise<string> {
  try {
    const body = (await res.json()) as { error?: { message?: string } };
    if (body.error?.message) return body.error.message;
  } catch {}
  return "Something went wrong. Please try again.";
}

type ApiCandle = { t: number; o: string; h: string; l: string; c: string; v: number };

async function fetchCandles(symbol: string): Promise<CandlesResponse> {
  const res = await fetch(`/api/candles?symbol=${encodeURIComponent(symbol)}&interval=1d&range=5y`);
  if (!res.ok) throw new Error(await apiError(res));
  const body = (await res.json()) as { symbol: string; name: string; candles: ApiCandle[] };
  return {
    symbol: body.symbol,
    name: body.name,
    candles: body.candles.map((c) => ({
      time: istToday(new Date(c.t * 1000)),
      open: c.o,
      high: c.h,
      low: c.l,
      close: c.c,
      volume: c.v,
    })),
  };
}

// The server now fills missing data on the first read.
async function syncCandles(symbol: string): Promise<void> {
  void symbol;
}

function toTime(day: string): UTCTimestamp {
  return (Date.parse(`${day}T00:00:00Z`) / 1000) as UTCTimestamp;
}

function addOverlay(
  chart: ReturnType<typeof createChart>,
  candles: ISeriesApi<"Candlestick">,
  bt: BacktestResult,
) {
  const line = (color: string, points: { time: string; value: string }[]) => {
    const s = chart.addSeries(LineSeries, {
      color,
      lineWidth: 2,
      priceLineVisible: false,
      lastValueVisible: false,
      crosshairMarkerVisible: false,
    });
    s.setData(points.map((p) => ({ time: toTime(p.time), value: Number(p.value) })));
  };
  line("#f59e0b", bt.fast_line);
  line("#60a5fa", bt.slow_line);

  const markers: SeriesMarker<UTCTimestamp>[] = [];
  for (const t of bt.trades) {
    markers.push({
      time: toTime(t.entry_day),
      position: "belowBar",
      shape: "arrowUp",
      color: "#10b981",
      text: "BUY",
    });
    if (!t.is_open) {
      markers.push({
        time: toTime(t.exit_day),
        position: "aboveBar",
        shape: "arrowDown",
        color: "#ef4444",
        text: "SELL",
      });
    }
  }
  markers.sort((a, b) => a.time - b.time);
  createSeriesMarkers(candles, markers);
}

export function CandleChart({
  symbol,
  overlay = null,
}: {
  symbol: string;
  overlay?: BacktestResult | null;
}) {
  const box = useRef<HTMLDivElement>(null);
  const series = useRef<ISeriesApi<"Candlestick"> | null>(null);
  const [quote, setQuote] = useState<Quote | null>(null);
  const [flash, setFlash] = useState<"up" | "down" | null>(null);
  const [live, setLive] = useState(false);
  const [quoteError, setQuoteError] = useState<string | null>(null);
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
    const s = chart.addSeries(CandlestickSeries, {
      upColor: "#10b981",
      downColor: "#ef4444",
      wickUpColor: "#10b981",
      wickDownColor: "#ef4444",
      borderVisible: false,
    });
    s.setData(
      data.candles.map((c) => ({
        time: toTime(c.time),
        open: Number(c.open),
        high: Number(c.high),
        low: Number(c.low),
        close: Number(c.close),
      })),
    );
    if (overlay) addOverlay(chart, s, overlay);
    const n = data.candles.length;
    chart.timeScale().setVisibleLogicalRange({ from: Math.max(0, n - 130), to: n + 2 });
    series.current = s;
    return () => {
      series.current = null;
      chart.remove();
    };
  }, [data, overlay]);

  useEffect(() => {
    if (status !== "ready") return;
    let busy = false;
    let lastLtp: string | null = null;
    let timer: ReturnType<typeof setTimeout> | undefined;

    async function tick() {
      const open = isMarketOpen();
      if (!busy && document.visibilityState === "visible") {
        busy = true;
        try {
          const res = await fetch(`/api/quotes?symbols=${encodeURIComponent(symbol)}`);
          const body = res.ok ? ((await res.json()) as { quotes: Quote[]; time_ist: string }) : null;
          if (body && body.quotes[0]) {
            const q = { ...body.quotes[0], time_ist: body.time_ist };
            if (lastLtp !== null && q.ltp !== lastLtp) {
              setFlash(Number(q.ltp) > Number(lastLtp) ? "up" : "down");
              setTimeout(() => setFlash(null), 600);
            }
            lastLtp = q.ltp;
            setQuote(q);
            setQuoteError(null);
            setLive(open);
            if (open && series.current) {
              series.current.update({
                time: toTime(istToday()),
                open: Number(q.open),
                high: Number(q.high),
                low: Number(q.low),
                close: Number(q.ltp),
              });
            }
          } else {
            setQuoteError(await apiError(res));
          }
        } catch {
          setQuoteError("Network error");
        } finally {
          busy = false;
        }
      }
      if (open) timer = setTimeout(tick, POLL_MS);
    }

    void tick();
    const onVisible = () => {
      if (document.visibilityState === "visible" && isMarketOpen() && !busy) {
        clearTimeout(timer);
        void tick();
      }
    };
    document.addEventListener("visibilitychange", onVisible);
    return () => {
      clearTimeout(timer);
      document.removeEventListener("visibilitychange", onVisible);
    };
  }, [status, symbol]);

  const candles = data?.candles ?? [];
  const last = candles.at(-1);
  const prev = candles.at(-2);
  const price = quote?.ltp ?? last?.close;
  const change = quote ? Number(quote.change) : last && prev ? Number(last.close) - Number(prev.close) : 0;
  const pct = quote ? Number(quote.change_pct) : last && prev ? (change / Number(prev.close)) * 100 : 0;
  const flashCls =
    flash === "up" ? "bg-emerald-500/20" : flash === "down" ? "bg-red-500/20" : "bg-transparent";

  return (
    <motion.section
      initial={{ opacity: 0, y: 16 }}
      animate={{ opacity: 1, y: 0 }}
      transition={{ duration: 0.4, ease: "easeOut" }}
      className="w-full max-w-4xl rounded-2xl border border-zinc-800 bg-zinc-950/60 p-4 text-left shadow-lg shadow-black/30"
    >
      <div className="mb-3 flex flex-wrap items-end justify-between gap-2">
        <div>
          <h2 className="text-xl font-semibold">{data?.name ?? symbol}</h2>
          <p className="text-xs text-zinc-500">
            NSE · {symbol} · Daily
            {candles.length > 0 && ` · ${candles[0].time} → ${last?.time} (${candles.length} days)`}
          </p>
        </div>
        {price && (
          <div className={`rounded-lg px-2 text-right transition-colors duration-500 ${flashCls}`}>
            <motion.div
              key={price}
              initial={{ opacity: 0.4, y: -4 }}
              animate={{ opacity: 1, y: 0 }}
              transition={{ duration: 0.25 }}
              className="text-2xl font-semibold tabular-nums"
            >
              {rupees(price)}
            </motion.div>
            <div
              className={`text-sm tabular-nums ${change >= 0 ? "text-emerald-500" : "text-red-500"}`}
            >
              {signed(change)} ({signed(pct)}%)
            </div>
            <div className="flex items-center justify-end gap-1.5 text-xs text-zinc-500">
              {live ? (
                <>
                  <span className="h-2 w-2 animate-pulse rounded-full bg-emerald-500" />
                  LIVE · every {POLL_MS / 1000}s
                </>
              ) : quoteError ? (
                <span className="text-amber-500">Live price unavailable: {quoteError}</span>
              ) : quote ? (
                "Market closed · last price"
              ) : (
                "Last close"
              )}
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
    </motion.section>
  );
}
