"use client";

import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { motion } from "motion/react";
import Link from "next/link";
import { useEffect, useState } from "react";

import { BookShell, Loading, money, Panel, Switch, tone } from "@/components/fno/book/shell";
import { endpoints } from "@/lib/api";
import { CALL_STATUS, type FnoCall, type FnoCalls } from "@/lib/fno/book";
import { dayLabel } from "@/lib/fno/sim";
import { fmtR } from "@/lib/fno/strategies";

export function FnoCallsView() {
  return <BookShell tab="Calls">{(desktop) => <Calls desktop={desktop} />}</BookShell>;
}

function hm(ts: number): string {
  return new Date(ts * 1000).toLocaleTimeString("en-GB", { timeZone: "Asia/Kolkata", hour: "2-digit", minute: "2-digit" });
}

const rs = (v: string | number) => `₹${Number(v).toFixed(2)}`;
const pts = (v: string | number) => Number(v).toLocaleString("en-IN", { maximumFractionDigits: 2 });

function useNow(): number {
  const [now, setNow] = useState(() => Date.now() / 1000);
  useEffect(() => {
    const id = setInterval(() => setNow(Date.now() / 1000), 5000);
    return () => clearInterval(id);
  }, []);
  return now;
}

function Calls({ desktop }: { desktop: boolean }) {
  const qc = useQueryClient();
  const q = useQuery({ queryKey: ["fno-calls"], queryFn: endpoints.fnoCalls, refetchInterval: 15_000 });
  const put = (d: FnoCalls) => qc.setQueryData(["fno-calls"], d);
  const pause = useMutation({ mutationFn: endpoints.fnoPauseCalls, onSuccess: put });
  const shadow = useMutation({ mutationFn: endpoints.fnoShadow, onSuccess: put });
  if (!q.data) return <Loading error={q.error} />;
  const d = q.data;
  const today = d.calls.filter((c) => c.day === d.today);
  const past = d.calls.filter((c) => c.day !== d.today);
  const on = d.switches.filter((s) => s.alerts);
  const head = (
    <div className={desktop ? "flex items-end justify-between gap-6" : "flex flex-col gap-3 pt-1"}>
      <div>
        <h1 className="text-xl font-bold">Calls</h1>
        <p className="mt-1 text-xs text-f-mu" data-testid="calls-on">
          Passed or switched-on strategies call here · Telegram:{" "}
          <b className="text-f-tx">{on.length ? on.map((s) => s.name).join(", ") : "off"}</b>{" "}
          ·{" "}
          <Link href="/fno/strategies" className="underline decoration-f-ln2 underline-offset-2 hover:text-f-tx">
            Strategies
          </Link>
        </p>
      </div>
      <div className={`flex flex-wrap items-center gap-2 ${desktop ? "" : ""}`}>
        <Toggle label="Pause today" on={d.paused} onChange={(v) => pause.mutate(v)} busy={pause.isPending} />
        {d.owner && <Toggle label="Test mode (owner only)" on={d.shadow} onChange={(v) => shadow.mutate(v)} busy={shadow.isPending} />}
        {!d.owner && d.shadow && <span className="rounded-full border border-f-ln2 px-3 py-1.5 text-xs text-f-mu">Owner is testing calls</span>}
      </div>
    </div>
  );
  return (
    <>
      {head}
      <Score d={d} desktop={desktop} />
      <Auto d={d} desktop={desktop} onChange={put} />
      <div className={desktop ? "mt-4 grid grid-cols-[minmax(0,1fr)_minmax(0,1fr)] items-start gap-4" : "mt-3 flex flex-col gap-3"}>
        <Panel title={`Today · ${dayLabel(d.today)}`}>
          {today.length === 0 ? (
            <p className="py-6 text-center text-sm text-f-mu">No calls today.</p>
          ) : (
            <div className="flex flex-col gap-3">
              {today.map((c) => (
                <CallCard key={c.id} c={c} />
              ))}
            </div>
          )}
        </Panel>
        <Panel title="Last 30 days">
          {past.length === 0 ? <p className="py-6 text-center text-sm text-f-mu">No earlier calls.</p> : <History calls={past} />}
        </Panel>
      </div>
    </>
  );
}

function Toggle({ label, on, onChange, busy }: { label: string; on: boolean; onChange: (v: boolean) => void; busy: boolean }) {
  return (
    <label className="flex items-center gap-2 rounded-full border border-f-ln bg-f-pn py-1 pl-3 pr-1 text-xs font-semibold text-f-mu">
      {label}
      <Switch on={on} onChange={onChange} disabled={busy} label={label} />
    </label>
  );
}

/** Per strategy, the user's own choice: on = its calls are bought at once in the paper
 * wallet; off = they are only shown (a tap buys). Telegram follows the owner's alert switch. */
function Auto({ d, desktop, onChange }: { d: FnoCalls; desktop: boolean; onChange: (d: FnoCalls) => void }) {
  const set = useMutation({ mutationFn: ({ key, on }: { key: string; on: boolean }) => endpoints.fnoCallAuto(key, on), onSuccess: onChange });
  const auto = new Set(d.auto ?? []);
  return (
    <div className="mt-3 rounded-xl border border-f-ln bg-f-pn px-3 py-2.5" data-testid="calls-auto">
      <p className="text-[10px] uppercase tracking-wide text-f-z">Auto paper trade · off = only show the call</p>
      <div className={`mt-2 grid gap-x-4 gap-y-2 ${desktop ? "grid-cols-5" : "grid-cols-1"}`}>
        {d.switches.map((s) => (
          <label key={s.key} className="flex items-center justify-between gap-2 text-xs">
            <span className="min-w-0">
              <span className="block truncate font-semibold">{s.name}</span>
              <span className="text-[10px] text-f-z">Telegram {s.alerts ? "on" : "off"}</span>
            </span>
            <Switch
              on={auto.has(s.key)}
              onChange={(on) => set.mutate({ key: s.key, on })}
              disabled={set.isPending}
              label={`Auto paper trade: ${s.name}`}
            />
          </label>
        ))}
      </div>
      {set.error && <p className="mt-2 text-xs text-f-dn">{set.error.message}</p>}
    </div>
  );
}

function Score({ d, desktop }: { d: FnoCalls; desktop: boolean }) {
  const s = d.score;
  const items: [string, string, string?][] = [
    ["Calls closed", String(s.calls)],
    ["Win rate", s.calls ? `${Math.round((s.wins * 100) / s.calls)}%` : "—"],
    ["Average", s.avg_r === null ? "—" : fmtR(s.avg_r), tone(s.avg_r)],
    ["Total", s.calls ? fmtR(s.total_r) : "—", tone(s.total_r)],
  ];
  return (
    <div className={`mt-3 grid gap-2 ${desktop ? "grid-cols-4" : "grid-cols-2"}`} data-testid="calls-score">
      {items.map(([k, v, c]) => (
        <div key={k} className="rounded-xl border border-f-ln bg-f-pn px-3 py-2.5">
          <p className="text-[10px] uppercase tracking-wide text-f-z">{k}</p>
          <p className={`font-fmono text-lg font-bold tabular-nums ${c ?? "text-f-tx"}`}>{v}</p>
        </div>
      ))}
    </div>
  );
}

function CallCard({ c }: { c: FnoCall }) {
  const qc = useQueryClient();
  const now = useNow();
  const take = useMutation({
    mutationFn: () => endpoints.fnoTakeCall(c.id),
    onSuccess: () => {
      void qc.invalidateQueries({ queryKey: ["fno-calls"] });
      void qc.invalidateQueries({ queryKey: ["fno-paper"] });
    },
  });
  const open = c.status === "OPEN";
  const mine = c.mine;
  const valid = open && now <= c.valid_till;
  const taken = mine?.order_id != null;
  return (
    <motion.article
      initial={{ opacity: 0, y: 8 }}
      animate={{ opacity: 1, y: 0 }}
      className={`rounded-xl border p-3.5 ${open ? "border-f-ln2 bg-f-pn2" : "border-f-ln"}`}
      data-testid={`call-${c.id}`}
    >
      <div className="flex items-start gap-2">
        <span className={`mt-0.5 rounded px-1.5 py-0.5 text-[10px] font-bold ${c.side === "CE" ? "bg-f-up/15 text-f-up" : "bg-f-dn/15 text-f-dn"}`}>BUY {c.side}</span>
        <div className="min-w-0 flex-1">
          <p className="font-bold">
            {c.label} {c.test && <span className="ml-1 rounded bg-f-am/15 px-1.5 py-0.5 text-[10px] font-bold text-f-am">TEST</span>}
          </p>
          <p className="text-[11px] text-f-mu">
            {hm(c.at_ts + 300)} · {c.strategy_name} · {c.reason}
          </p>
        </div>
        <span className={`text-right text-xs font-bold ${open ? "text-f-am" : c.status === "TARGET" ? "text-f-up" : c.status === "STOP" ? "text-f-dn" : "text-f-mu"}`}>
          {CALL_STATUS[c.status]}
          {c.r !== null && <span className="block font-fmono text-sm">{fmtR(c.r)}</span>}
        </span>
      </div>
      <div className="mt-3 grid grid-cols-3 gap-2 text-xs">
        <Cell k="Entry" v={rs(c.entry)} sub={`max ${rs(c.max_entry)}`} />
        <Cell k="Stop loss" v={rs(c.stop)} sub={`Nifty ${pts(c.stop_level)}`} cls="text-f-dn" />
        <Cell k="Target" v={rs(c.target)} sub={`Nifty ${pts(c.target_level)}`} cls="text-f-up" />
      </div>
      <div className="mt-3 flex flex-wrap items-center gap-2 text-xs">
        {mine && mine.lots > 0 ? (
          <span className="text-f-mu">
            Your lots: <b className="text-f-tx">{mine.lots}</b>
          </span>
        ) : (
          <span className="text-f-z">Not for you: {mine?.skip || "—"}</span>
        )}
        {open && <span className="text-f-z">· valid till {hm(c.valid_till)}</span>}
        {c.exit_price && (
          <span className="text-f-z">
            · exit {rs(c.exit_price)} at {c.exit_ts ? hm(c.exit_ts) : ""}
          </span>
        )}
        <span className="ml-auto">
          {taken ? (
            <Link href="/fno/journal" className="font-semibold text-f-up">
              {mine?.auto ? "Auto bought ✓" : "Taken ✓"}
            </Link>
          ) : c.would != null ? (
            <span className="text-f-mu">
              If taken: <b className={tone(c.would)}>{money(c.would, true)}</b>
            </span>
          ) : valid && mine && mine.lots > 0 ? (
            <button
              type="button"
              onClick={() => take.mutate()}
              disabled={take.isPending}
              className="rounded-lg bg-f-tx px-3.5 py-2 text-xs font-bold text-f-bg disabled:opacity-50"
            >
              {take.isPending ? "Placing…" : `Paper trade · ${mine.lots} lot${mine.lots === 1 ? "" : "s"}`}
            </button>
          ) : null}
        </span>
      </div>
      {take.error && <p className="mt-2 text-xs text-f-dn">{take.error.message}</p>}
    </motion.article>
  );
}

function Cell({ k, v, sub, cls = "" }: { k: string; v: string; sub: string; cls?: string }) {
  return (
    <div className="rounded-lg border border-f-ln bg-f-pn px-2.5 py-2">
      <p className="text-[10px] uppercase tracking-wide text-f-z">{k}</p>
      <p className={`font-fmono text-sm font-bold tabular-nums ${cls}`}>{v}</p>
      <p className="font-fmono text-[10px] tabular-nums text-f-z">{sub}</p>
    </div>
  );
}

function History({ calls }: { calls: FnoCall[] }) {
  return (
    <div className="-mx-1 overflow-x-auto">
      <table className="w-full min-w-[540px] text-xs">
        <thead>
          <tr className="text-left text-[10px] uppercase tracking-wide text-f-z">
            <th className="px-1 py-1.5 font-semibold">Day</th>
            <th className="px-1 py-1.5 font-semibold">Call</th>
            <th className="px-1 py-1.5 font-semibold">Strategy</th>
            <th className="px-1 py-1.5 text-right font-semibold">Result</th>
            <th className="px-1 py-1.5 text-right font-semibold">If taken</th>
          </tr>
        </thead>
        <tbody>
          {calls.map((c) => (
            <tr key={c.id} className="border-t border-f-ln">
              <td className="whitespace-nowrap px-1 py-2 text-f-mu">{dayLabel(c.day).replace(/ \d{4}$/, "")}</td>
              <td className="whitespace-nowrap px-1 py-2 font-semibold">
                {c.label}
                {c.mine?.order_id != null && <span className="ml-1 text-f-up">✓</span>}
              </td>
              <td className="px-1 py-2 text-f-mu">{c.strategy_name}</td>
              <td className={`whitespace-nowrap px-1 py-2 text-right font-fmono font-bold tabular-nums ${tone(c.r)}`}>
                {c.r === null ? CALL_STATUS[c.status] : `${CALL_STATUS[c.status]} ${fmtR(c.r)}`}
              </td>
              <td className={`whitespace-nowrap px-1 py-2 text-right font-fmono font-bold tabular-nums ${tone(c.would)}`}>
                {c.would == null ? "—" : money(c.would, true)}
              </td>
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}
