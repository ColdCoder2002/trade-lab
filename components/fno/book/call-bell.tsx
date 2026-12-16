"use client";

import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import Link from "next/link";
import { useEffect, useRef, useState } from "react";

import { Sheet } from "@/components/fno/phone/ui";
import { useMarketOpen } from "@/hooks/live";
import { endpoints } from "@/lib/api";
import { CALL_STATUS, type FnoCall } from "@/lib/fno/book";

const POLL_MS = 30_000;

const rs = (v: string) => `₹${Number(v).toFixed(2)}`;
const hm = (ts: number) => new Date(ts * 1000).toLocaleTimeString("en-IN", { hour: "2-digit", minute: "2-digit", hour12: false, timeZone: "Asia/Kolkata" });
const money = (v: string) => {
  const n = Number(v);
  return `${n > 0 ? "+" : n < 0 ? "-" : ""}₹${Math.abs(n).toLocaleString("en-IN", { maximumFractionDigits: 0 })}`;
};

/** Bell with today's call count. Opens the list; nothing is bought unless tapped (or the
 * strategy's own Auto switch is on, set on the Calls page). */
export function CallBell({ phone = false }: { phone?: boolean }) {
  const market = useMarketOpen();
  const q = useQuery({ queryKey: ["fno-calls"], queryFn: endpoints.fnoCalls, refetchInterval: market ? POLL_MS : false, retry: false });
  const [open, setOpen] = useState(false);
  const [now, setNow] = useState(0); // set in the browser (the bar is prerendered)
  useEffect(() => {
    const tick = () => setNow(Date.now() / 1000);
    const first = setTimeout(tick, 0);
    const id = setInterval(tick, 5000);
    return () => {
      clearTimeout(first);
      clearInterval(id);
    };
  }, []);
  const box = useRef<HTMLDivElement>(null);
  useEffect(() => {
    if (!open || phone) return;
    const close = (e: MouseEvent) => {
      if (box.current && !box.current.contains(e.target as Node)) setOpen(false);
    };
    document.addEventListener("mousedown", close);
    return () => document.removeEventListener("mousedown", close);
  }, [open, phone]);
  const d = q.data;
  const today = d?.calls.filter((c) => c.day === d.today) ?? [];
  const waiting = today.filter((c) => c.status === "OPEN" && now <= c.valid_till && c.mine?.order_id == null && (c.mine?.lots ?? 0) > 0).length;
  const button = (
    <button
      type="button"
      onClick={() => setOpen(!open)}
      aria-label={`Calls today: ${today.length}`}
      aria-expanded={open}
      className={`relative grid h-8 w-8 flex-none place-items-center rounded-md border ${waiting ? "border-f-am text-f-am" : "border-f-ln2 text-f-mu hover:text-f-tx"}`}
      data-testid="call-bell"
    >
      <svg viewBox="0 0 24 24" className="h-4 w-4" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden>
        <path d="M6 8a6 6 0 0 1 12 0c0 7 3 9 3 9H3s3-2 3-9" />
        <path d="M10.3 21a1.94 1.94 0 0 0 3.4 0" />
      </svg>
      {today.length > 0 && (
        <span
          className={`absolute -right-1.5 -top-1.5 h-4 min-w-4 rounded-full px-1 text-center text-[9px] font-bold leading-4 ${waiting ? "animate-pulse bg-f-am text-f-on" : "bg-f-ln2 text-f-tx"}`}
          data-testid="call-bell-count"
        >
          {today.length}
        </span>
      )}
    </button>
  );
  const list = (
    <div className="flex flex-col gap-2 text-f-tx">
      <div className="flex items-center justify-between">
        <b className="text-sm">Calls today</b>
        <Link href="/fno/calls" onClick={() => setOpen(false)} className="text-[11px] text-f-mu underline underline-offset-2 hover:text-f-tx">
          All calls · Auto switches
        </Link>
      </div>
      {today.length === 0 ? (
        <p className="py-3 text-xs text-f-mu">No call yet today.</p>
      ) : (
        today.map((c) => <Row key={c.id} c={c} now={now} />)
      )}
    </div>
  );
  if (phone)
    return (
      <>
        {button}
        <Sheet open={open} onClose={() => setOpen(false)} label="Calls today">
          {list}
        </Sheet>
      </>
    );
  return (
    <div ref={box} className="relative">
      {button}
      {open && (
        <div className="absolute right-0 top-10 z-[60] max-h-[75vh] w-[400px] overflow-auto rounded-xl border border-f-ln2 bg-f-pn p-3 shadow-2xl shadow-black/60" data-testid="call-list">
          {list}
        </div>
      )}
    </div>
  );
}

/** The bell buys and shows results at the same fixed size as the Calls page cards. */
const SMALL = 2;

function Row({ c, now }: { c: FnoCall; now: number }) {
  const qc = useQueryClient();
  const take = useMutation({
    mutationFn: () => endpoints.fnoTakeCall(c.id, SMALL),
    onSuccess: () => {
      void qc.invalidateQueries({ queryKey: ["fno-calls"] });
      void qc.invalidateQueries({ queryKey: ["fno-paper"] });
    },
  });
  const taken = c.mine?.order_id != null;
  const open = c.status === "OPEN";
  const valid = open && now <= c.valid_till;
  return (
    <div className={`rounded-lg border p-2.5 ${valid && !taken ? "border-f-am/50 bg-f-pn2" : "border-f-ln"}`} data-testid={`bell-call-${c.id}`}>
      <div className="flex items-start justify-between gap-2">
        <p className="min-w-0 text-[13px] font-bold">
          <span className={c.side === "CE" ? "text-f-up" : "text-f-dn"}>BUY</span> {c.label}
          {c.test && <span className="ml-1 rounded bg-f-am/15 px-1 py-0.5 text-[9px] font-bold text-f-am">TEST</span>}
        </p>
        <span className={`flex-none text-[11px] font-bold ${open ? "text-f-am" : c.status === "TARGET" ? "text-f-up" : c.status === "STOP" ? "text-f-dn" : "text-f-mu"}`}>{CALL_STATUS[c.status]}</span>
      </div>
      <p className="truncate text-[11px] text-f-mu">
        {hm(c.at_ts + 300)} · {c.strategy_name}
      </p>
      <p className="mt-1 font-fmono text-[11px] tabular-nums">
        Entry {rs(c.entry)} · <span className="text-f-dn">SL {rs(c.stop)}</span> · <span className="text-f-up">Target {rs(c.target)}</span>
      </p>
      <div className="mt-1.5 flex items-center justify-end gap-2 text-[11px]">
        {take.error && <span className="mr-auto text-f-dn">{take.error.message}</span>}
        {taken ? (
          <Link href="/fno/journal" className="font-semibold text-f-up">
            {c.mine?.auto ? "Auto bought ✓" : "Taken ✓"}
          </Link>
        ) : valid && c.mine && c.mine.skip !== "paused" ? (
          <button
            type="button"
            onClick={() => take.mutate()}
            disabled={take.isPending}
            className="rounded-md bg-f-tx px-3 py-1.5 text-[11px] font-bold text-f-bg disabled:opacity-50"
          >
            {take.isPending ? "Placing…" : `Paper trade · ${SMALL} lots`}
          </button>
        ) : c.small != null ? (
          <span className="text-f-mu">
            At {SMALL} lots: <b className={Number(c.small) >= 0 ? "text-f-up" : "text-f-dn"}>{money(c.small)}</b>
          </span>
        ) : open ? (
          <span className="text-f-z">{c.mine && c.mine.skip !== "paused" ? "Expired" : `Not for you: ${c.mine?.skip || "—"}`}</span>
        ) : null}
      </div>
    </div>
  );
}
