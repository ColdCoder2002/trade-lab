"use client";

import { useQuery } from "@tanstack/react-query";
import { useMemo, useState } from "react";

import { Pnl, Seg } from "@/components/fno/calls/bits";
import { Row } from "@/components/fno/calls/rows";
import { Summary, WinBar } from "@/components/fno/calls/summary";
import { Loading } from "@/components/fno/book/shell";
import { endpoints } from "@/lib/api";
import { CALL_RANGES, type HeatRange, rangeStart } from "@/lib/fno/book";
import { byDay, type CallItem, historyItems, summary, walletItems } from "@/lib/fno/calls";

/** The day before `day` ("YYYY-MM-DD"): today has its own panel. */
function yesterday(day: string): string {
  const d = new Date(`${day}T00:00:00Z`);
  d.setUTCDate(d.getUTCDate() - 1);
  return d.toISOString().slice(0, 10);
}

const dayName = (iso: string) => new Date(`${iso}T00:00:00Z`).toLocaleDateString("en-GB", { weekday: "short", day: "2-digit", month: "short", timeZone: "UTC" });

/** Earlier days, kept for ever: pick a range; each day opens to its calls. `wallet`: only the
 * trades the paper wallet bought, after charges. */
export function History({ today, lots, title, wallet }: { today: string; lots: number; title?: string; wallet: boolean }) {
  const [range, setRange] = useState<HeatRange>("1m");
  const [show, setShow] = useState<"all" | "calls">("all");
  const [from, setFrom] = useState(() => rangeStart("1m", today));
  const [to, setTo] = useState(today);
  const start = range === "custom" ? from : rangeStart(range, today);
  const end = range === "custom" ? (to < start ? start : to) : yesterday(today);
  const q = useQuery({
    queryKey: ["fno-calls-history", start, end],
    queryFn: () => endpoints.fnoCallsHistory(start, end),
    staleTime: 5 * 60_000,
  });
  const items = useMemo(() => {
    const all = q.data ? historyItems(q.data) : [];
    return wallet ? walletItems(all) : all.filter((i) => show === "all" || i.kind === "call");
  }, [q.data, show, wallet]);
  const days = useMemo(() => byDay(items), [items]);
  const pick = "rounded-lg border border-f-ln bg-f-pn2 px-2 py-1.5 text-xs font-semibold text-f-tx";
  return (
    <div>
      <div className="mb-3 flex items-center gap-2.5">
        {title && <h2 className="mr-auto text-sm font-semibold">{title}</h2>}
        {!wallet && (
          <Seg
            label="Show"
            testId="history-filter"
            value={show}
            onChange={setShow}
            options={[
              ["all", "All"],
              ["calls", "Calls"],
            ]}
          />
        )}
        <select aria-label="History range" value={range} onChange={(e) => setRange(e.target.value as HeatRange)} className={`${pick} ${title ? "" : "ml-auto"}`}>
          {CALL_RANGES.map(([k, label]) => (
            <option key={k} value={k}>
              {label}
            </option>
          ))}
        </select>
      </div>
      {range === "custom" && (
        <div className="mb-3 flex flex-wrap items-center gap-2 text-xs text-f-z">
          From
          <input type="date" aria-label="From date" value={from} max={today} onChange={(e) => e.target.value && setFrom(e.target.value)} className={pick} />
          to
          <input type="date" aria-label="To date" value={to} max={today} onChange={(e) => e.target.value && setTo(e.target.value)} className={pick} />
        </div>
      )}
      {!q.data ? (
        <Loading error={q.error} />
      ) : days.length === 0 ? (
        <p className="py-6 text-sm text-f-mu">{wallet ? "Your wallet bought nothing in this range." : "No calls in this range."}</p>
      ) : (
        <>
          <Summary s={summary(items, lots)} label={`${days.length} day${days.length === 1 ? "" : "s"} · ${wallet ? "after charges" : `${lots} lots each, before charges`}`} />
          {days.map((d) => (
            <Day key={d.day} day={d.day} items={d.items} lots={lots} />
          ))}
        </>
      )}
    </div>
  );
}

function Day({ day, items, lots }: { day: string; items: CallItem[]; lots: number }) {
  const [open, setOpen] = useState(false);
  const s = summary(items, lots);
  return (
    <div className="border-t border-f-ln" data-testid={`history-${day}`}>
      <button type="button" aria-expanded={open} onClick={() => setOpen(!open)} className="flex w-full items-center gap-3 py-2.5 text-left">
        <span className="w-24 flex-none">
          <b className="block text-sm font-semibold">{dayName(day)}</b>
          <span className="block text-xs text-f-mu">
            {s.won} won, {s.lost} lost
          </span>
        </span>
        <WinBar won={s.won} lost={s.lost} className="h-[5px] w-11" />
        <b className="ml-auto text-[15px] font-semibold tabular-nums">
          <Pnl v={s.pnl} />
        </b>
        <span className={`text-[10px] text-f-z transition-transform ${open ? "rotate-180" : ""}`} aria-hidden>
          ▼
        </span>
      </button>
      {open && items.map((i) => <Row key={i.key} i={i} lots={lots} />)}
    </div>
  );
}
