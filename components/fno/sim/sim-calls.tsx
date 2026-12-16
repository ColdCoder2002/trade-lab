"use client";

import { useQuery } from "@tanstack/react-query";
import { useMemo, useState } from "react";

import { Sheet } from "@/components/fno/phone/ui";
import { endpoints } from "@/lib/api";
import { rupees } from "@/lib/format";
import { clockLabel } from "@/lib/fno/sim";
import { EXIT_LABEL, fmtR, revealed, type CallView } from "@/lib/fno/strategies";

/** Replay: the calls the strategies made on this day, shown as the clock reaches them
 * (from the backtest, so they are exactly what the report cards count). */
export function SimCalls({ day, ts, phone = false }: { day: string; ts: number; phone?: boolean }) {
  const q = useQuery({
    queryKey: ["fno-sim-calls", day],
    queryFn: () => endpoints.fnoSimCalls(day),
    staleTime: 10 * 60_000,
  });
  const calls = useMemo(() => revealed(q.data?.calls ?? [], ts), [q.data, ts]);
  const [open, setOpen] = useState(false);
  const live = calls.filter((c) => !c.done).length;
  const total = simTotal(calls);
  const button = phone ? (
    <button
      type="button"
      onClick={() => setOpen(!open)}
      aria-label={`System calls: ${calls.length}`}
      className={`relative grid h-8 w-8 flex-none place-items-center rounded-md border ${live ? "border-f-am text-f-am" : "border-f-ln2 text-f-mu"}`}
      data-testid="sim-calls"
    >
      <svg viewBox="0 0 24 24" className="h-4 w-4" fill="none" stroke="currentColor" strokeWidth="2" strokeLinejoin="round" aria-hidden>
        <path d="M13 2L4 14h7l-1 8 9-12h-7z" />
      </svg>
      {calls.length > 0 && (
        <span className="absolute -right-1.5 -top-1.5 h-4 min-w-4 rounded-full bg-f-am px-1 text-center text-[9px] font-bold leading-4 text-f-on">
          {calls.length}
        </span>
      )}
    </button>
  ) : (
    <button
      type="button"
      onClick={() => setOpen(!open)}
      className={`relative rounded-md border px-2.5 py-1 text-xs font-semibold hover:border-f-am ${live ? "border-f-am text-f-am" : "border-f-ln2 text-f-tx"}`}
      data-testid="sim-calls"
    >
      Calls {calls.length}
      {total.closed > 0 && <span className={`ml-1.5 font-fmono ${total.pnl >= 0 ? "text-f-up" : "text-f-dn"}`}>{rupees(String(total.pnl), true)}</span>}
      {live > 0 && <span className="absolute -right-1 -top-1 h-2 w-2 rounded-full bg-f-am" />}
    </button>
  );
  const list = <CallList calls={calls} loading={!q.data && !q.error} />;
  if (phone)
    return (
      <>
        {button}
        <Sheet open={open} onClose={() => setOpen(false)} label="System calls">
          {list}
        </Sheet>
      </>
    );
  return (
    <div className="relative">
      {button}
      {open && (
        <div className="absolute right-0 top-9 z-[60] max-h-[70vh] w-[380px] overflow-auto rounded-xl border border-f-ln2 bg-f-pn p-3 shadow-2xl">
          {list}
        </div>
      )}
    </div>
  );
}

function CallList({ calls, loading }: { calls: CallView[]; loading: boolean }) {
  if (loading) return <p className="text-xs text-f-mu">Loading…</p>;
  if (!calls.length) return <p className="text-xs text-f-mu">No call yet at this time.</p>;
  const t = simTotal(calls);
  return (
    <ul className="flex flex-col gap-2 text-f-tx">
      <li className="flex flex-wrap items-center gap-x-3 gap-y-1 rounded-lg border border-f-ln bg-f-pn2 px-3 py-2 text-xs" data-testid="sim-calls-total">
        <span className="text-[10px] font-bold uppercase tracking-wide text-f-z">{calls.length} calls · P&amp;L</span>
        <b className={`font-fmono text-base tabular-nums ${t.pnl >= 0 ? "text-f-up" : "text-f-dn"}`}>{rupees(String(t.pnl), true)}</b>
        <span className="text-f-mu">
          {t.closed} closed · <span className="text-f-up">{t.won} won</span> · <span className="text-f-dn">{t.closed - t.won} lost</span>
          {t.closed < calls.length && ` · ${calls.length - t.closed} open`}
        </span>
      </li>
      {calls.map((c) => {
        const n = Number(c.pnl);
        return (
          <li key={`${c.strategy}-${c.entry_ts}`} className="rounded-lg border border-f-ln p-2.5 text-xs">
            <div className="flex items-center justify-between gap-2">
              <b className={c.side === "CE" ? "text-f-ce" : "text-f-pe"}>
                BUY {c.strike} {c.side}
              </b>
              <span className="font-fmono text-f-mu">{clockLabel(c.entry_ts).slice(0, 5)}</span>
            </div>
            <p className="mt-0.5 text-f-mu">{c.name}</p>
            <p className="mt-1 font-fmono tabular-nums">
              @ {Number(c.entry).toFixed(2)} · {c.lots} lot{c.lots > 1 ? "s" : ""} · SL Nifty{" "}
              {Number(c.stop).toFixed(0)} · Target {Number(c.target).toFixed(0)}
            </p>
            {c.reason && <p className="mt-0.5 text-f-z">{c.reason}</p>}
            {c.done ? (
              <p className={`mt-1 font-semibold ${n > 0 ? "text-f-up" : "text-f-dn"}`}>
                {EXIT_LABEL[c.exit_kind]} {clockLabel(c.exit_ts).slice(0, 5)} @ {Number(c.exit).toFixed(2)} ·{" "}
                {fmtR(c.r)} · {rupees(c.pnl, true)}
              </p>
            ) : (
              <p className="mt-1 font-semibold text-f-am">Open</p>
            )}
          </li>
        );
      })}
    </ul>
  );
}

/** The closed calls' P&L at their own lots, after charges (what each card shows). */
function simTotal(calls: CallView[]): { pnl: number; closed: number; won: number } {
  const done = calls.filter((c) => c.done);
  const pnl = done.reduce((a, c) => a + Number(c.pnl), 0);
  return { pnl: Math.round(pnl * 100) / 100, closed: done.length, won: done.filter((c) => Number(c.pnl) > 0).length };
}
