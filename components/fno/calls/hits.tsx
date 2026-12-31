"use client";

import { useQuery, useQueryClient } from "@tanstack/react-query";
import { createContext, useCallback, useContext, useEffect, useMemo, useRef, useState } from "react";

import { Pnl } from "@/components/fno/calls/bits";
import { useStreamWindow } from "@/hooks/live";
import { relay, useTicks } from "@/hooks/use-relay";
import { endpoints } from "@/lib/api";
import type { FnoCalls } from "@/lib/fno/book";
import { type CallItem, type Hit, hitBy, NIFTY_TOKEN, pnlOf, priceNow, running, statusLabel, todayItems, tokensOf, withHits, withPeak } from "@/lib/fno/calls";
import { EXCHANGE, keyOf, MODE } from "@/lib/relay/packet";

type Live = {
  hits: Record<string, Hit>;
  /** The option's live price. */
  ltp: (token: string) => number | undefined;
  /** The best price seen here of each running straddle / strangle. */
  peaks: Record<string, number>;
};
const Ctx = createContext<Live>({ hits: {}, ltp: () => undefined, peaks: {} });
export const useCallsLive = () => useContext(Ctx);

type Note = { key: string; title: string; body: string; pnl: number | null; good: boolean };

const SHOW_MS = 7000;
const CONFIRM_MS = [2000, 6000, 15_000]; // the server closes it too: read its result
const NIFTY = keyOf(EXCHANGE.nse_cm, NIFTY_TOKEN);
const optionKey = (token: string) => keyOf(EXCHANGE.nse_fo, token);

function note(i: CallItem, lots: number): Note {
  const own = i.trade && i.trade.exit === null && i.exitPrice !== null ? i.trade : null;
  return {
    key: i.key,
    title: statusLabel(i),
    body: `${i.name} ${i.side} · ${own ? "your trade" : `${lots} lots`}`,
    pnl: own ? (i.exitPrice! - Number(own.price)) * own.qty : pnlOf(i, lots),
    good: i.status === "TARGET",
  };
}

/** On every F&O page: the moment Nifty reaches a running call's target or stop, the call shows
 * as hit and a notice drops in. Reads the page's own calls query (the bell keeps it fresh) and
 * the live line; nothing extra is polled. */
export function CallHits({ children }: { children: React.ReactNode }) {
  const qc = useQueryClient();
  const q = useQuery({ queryKey: ["fno-calls"], queryFn: endpoints.fnoCalls, enabled: false });
  const stream = useStreamWindow();
  const [hits, setHits] = useState<Record<string, Hit>>({});
  const [notes, setNotes] = useState<Note[]>([]);
  const [peaks, setPeaks] = useState<Record<string, number>>({});
  const told = useRef(new Set<string>());
  const top = useRef(new Map<string, number>());
  const lots = q.data?.small_lots ?? 2;

  const tell = useCallback((i: CallItem, n: number) => {
    const key = `${i.day}:${i.key}`;
    if (told.current.has(key)) return;
    told.current.add(key);
    setNotes((xs) => [...xs.filter((x) => x.key !== i.key).slice(-2), note(i, n)]);
    setTimeout(() => setNotes((xs) => xs.filter((x) => x.key !== i.key)), SHOW_MS);
  }, []);

  const open = useMemo(() => (q.data ? todayItems(q.data).filter(running) : []), [q.data]);
  const options = useMemo(() => [...new Set(open.flatMap(tokensOf).map(optionKey))].sort(), [open]);
  const { ticks } = useTicks(options, MODE.ltp, stream && options.length > 0, 1000);

  // Nifty's own ticks, each one checked
  useEffect(() => {
    if (!stream || open.length === 0) return;
    const seen = new Set<string>();
    return relay().subscribe([NIFTY], MODE.ltp, () => {
      const nifty = relay().tick(NIFTY)?.ltp;
      if (!nifty) return;
      for (const i of open) {
        const status = seen.has(i.key) ? null : hitBy(i, nifty);
        if (!status || !i.live) continue;
        seen.add(i.key);
        const ltp = i.live.token ? relay().tick(optionKey(i.live.token))?.ltp : undefined;
        const hit: Hit = { status, ts: Math.floor(Date.now() / 1000), price: ltp || (status === "TARGET" ? i.target! : i.stop!) };
        setHits((h) => (h[i.key] ? h : { ...h, [i.key]: hit }));
        tell(withHits([i], { [i.key]: hit })[0], lots);
        for (const ms of CONFIRM_MS) setTimeout(() => void qc.invalidateQueries({ queryKey: ["fno-calls"] }), ms);
      }
    });
  }, [open, stream, lots, qc, tell]);

  // a straddle / strangle: keep its best price; at its stop loss the server sells, so ask it
  useEffect(() => {
    const pairs = open.filter((i) => i.pair);
    if (!stream || pairs.length === 0) return;
    const best = top.current;
    const asked = new Set<string>();
    return relay().subscribe(pairs.flatMap(tokensOf).map(optionKey), MODE.ltp, () => {
      for (const i of pairs) {
        const now = priceNow(i, (t) => relay().tick(optionKey(t))?.ltp || undefined);
        if (now === null) continue;
        if (now > (best.get(i.key) ?? i.pair!.peak)) {
          best.set(i.key, now);
          setPeaks((p) => (now > (p[i.key] ?? 0) ? { ...p, [i.key]: now } : p));
        }
        if (now > withPeak(i, best.get(i.key)).stop! || asked.has(i.key)) continue;
        asked.add(i.key);
        for (const ms of CONFIRM_MS) setTimeout(() => void qc.invalidateQueries({ queryKey: ["fno-calls"] }), ms);
      }
    });
  }, [open, stream, qc]);

  // no live line: the notice comes with the server's next answer
  useEffect(() => {
    let was = new Set<string>();
    return qc.getQueryCache().subscribe((e) => {
      if (e.type !== "updated" || e.query.queryKey[0] !== "fno-calls") return;
      const d = e.query.state.data as FnoCalls | undefined;
      if (!d) return;
      const items = todayItems(d);
      for (const i of items) if (was.has(i.key) && (i.status === "TARGET" || i.status === "STOP")) tell(i, d.small_lots ?? 2);
      was = new Set(items.filter(running).map((i) => i.key));
    });
  }, [qc, tell]);

  const live = useMemo<Live>(
    () => ({
      hits,
      ltp: (token) => ticks.get(optionKey(token))?.ltp || undefined,
      peaks,
    }),
    [hits, ticks, peaks],
  );
  return (
    <Ctx.Provider value={live}>
      {children}
      <div role="status" className="pointer-events-none fixed inset-x-3 top-3 z-[80] flex flex-col gap-2 md:left-auto md:right-5 md:top-14 md:w-[340px]">
        {notes.map((n) => (
          <div
            key={n.key}
            className="fno-notice flex items-center gap-3 rounded-2xl border border-f-ln2 bg-f-pn2 px-3.5 py-3 text-f-tx shadow-2xl shadow-black/40"
            style={{ animationDuration: `${SHOW_MS}ms` }}
            data-testid="call-hit"
          >
            <span className={`grid size-8 flex-none place-items-center rounded-full font-bold text-white ${n.good ? "bg-f-up" : "bg-f-dn"}`} aria-hidden>
              {n.good ? "✓" : "✕"}
            </span>
            <span className="min-w-0 flex-1">
              <b className="block text-sm">{n.title}</b>
              <span className="block truncate text-xs text-f-mu">{n.body}</span>
            </span>
            <b className="text-base tabular-nums">
              <Pnl v={n.pnl} />
            </b>
          </div>
        ))}
      </div>
    </Ctx.Provider>
  );
}
