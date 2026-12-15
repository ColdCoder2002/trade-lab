"use client";

import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { motion } from "motion/react";
import Link from "next/link";
import { type ReactNode, useEffect, useState } from "react";

import { BookShell, Loading, money, Panel, Switch, tone } from "@/components/fno/book/shell";
import { endpoints } from "@/lib/api";
import { autoShown, CALL_STATUS, type FnoCall, type FnoCalls, type FnoWatch, type TodayItem, todayItems, type WatchWhy } from "@/lib/fno/book";
import { dayLabel } from "@/lib/fno/sim";
import { fmtR, type Tier, TIER_LABEL, tierTone } from "@/lib/fno/strategies";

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
  const now = useNow();
  const [only, setOnly] = useState(false);
  const q = useQuery({ queryKey: ["fno-calls"], queryFn: endpoints.fnoCalls, refetchInterval: 15_000 });
  const put = (d: FnoCalls) => qc.setQueryData(["fno-calls"], d);
  const pause = useMutation({ mutationFn: endpoints.fnoPauseCalls, onSuccess: put });
  const shadow = useMutation({ mutationFn: endpoints.fnoShadow, onSuccess: put });
  if (!q.data) return <Loading error={q.error} />;
  const d = q.data;
  const all = todayItems(d, now);
  const shown = only ? todayItems(d, now, true) : all;
  const count = all.live.length + all.earlier.length;
  const calls = d.calls.filter((c) => c.day === d.today).length;
  const past = d.calls.filter((c) => c.day !== d.today);
  const on = d.switches.filter((s) => s.alerts);
  const head = (
    <div className={desktop ? "flex flex-wrap items-end justify-between gap-x-6 gap-y-3" : "flex flex-col gap-3 pt-1"}>
      <div className="min-w-0">
        <h1 className="text-xl font-bold">Calls</h1>
        <p className="mt-1 text-xs text-f-mu" data-testid="calls-on">
          Telegram: <b className="text-f-tx">{on.length ? on.map((s) => s.name).join(", ") : "off"}</b> · others show here as Watch
        </p>
      </div>
      <div className="flex flex-wrap items-center gap-x-7 gap-y-3">
        <Score d={d} />
        <div className="flex flex-wrap items-center gap-2">
        <Toggle label="Pause today" on={d.paused} onChange={(v) => pause.mutate(v)} busy={pause.isPending} />
        {d.owner && <Toggle label="Test mode (owner only)" on={d.shadow} onChange={(v) => shadow.mutate(v)} busy={shadow.isPending} />}
        {!d.owner && d.shadow && <span className="rounded-full border border-f-ln2 px-3 py-1.5 text-xs text-f-mu">Owner is testing calls</span>}
        </div>
      </div>
    </div>
  );
  const seg = (label: string, v: boolean) => (
    <button
      type="button"
      onClick={() => setOnly(v)}
      className={`rounded-md px-2.5 py-1 text-[11px] font-semibold ${only === v ? "bg-f-tx text-f-bg" : "text-f-mu"}`}
    >
      {label}
    </button>
  );
  return (
    <>
      {head}
      <Auto d={d} desktop={desktop} onChange={put} />
      <div className={desktop ? "mt-4 grid min-h-0 flex-1 grid-cols-[minmax(0,1fr)_minmax(0,1fr)] grid-rows-1 gap-4" : "mt-3 flex flex-col gap-3"}>
        <Panel title={`Today · ${dayLabel(d.today)}`} className={desktop ? COLUMN : ""}>
          <div className="flex flex-wrap items-center justify-between gap-2">
            <p className="flex gap-3 text-[10px] text-f-z">
              {LEGEND.map(([k, c]) => (
                <span key={k} className="flex items-center gap-1">
                  <i className={`inline-block size-2 rounded-full ${c}`} />
                  {k}
                </span>
              ))}
            </p>
            <div className="flex rounded-lg border border-f-ln p-0.5" data-testid="calls-filter">
              {seg(`All ${count}`, false)}
              {seg(`Calls ${calls}`, true)}
            </div>
          </div>
          {shown.live.length + shown.earlier.length === 0 ? (
            <p className="py-6 text-center text-sm text-f-mu">No calls today.</p>
          ) : (
            <div className="mt-2 flex flex-col gap-2.5">
              {shown.live.length > 0 && <Group title="Valid now" items={shown.live} now={now} />}
              {shown.earlier.length > 0 && <Group title="Earlier today" items={shown.earlier} now={now} />}
            </div>
          )}
        </Panel>
        <Panel title="Last 30 days" className={desktop ? `${COLUMN} self-start max-h-full` : ""}>
          {past.length === 0 ? <p className="py-6 text-center text-sm text-f-mu">No earlier calls.</p> : <History calls={past} />}
        </Panel>
      </div>
    </>
  );
}

/** Desktop: a column that scrolls on its own while the page stays put. */
const COLUMN = "min-h-0 overflow-y-auto overscroll-contain";

const LEGEND: [string, string][] = [
  ["Live", "bg-f-up"],
  ["Close miss", "bg-amber-500"],
  ["Fail", "bg-zinc-600"],
];

const DOT = { up: "bg-f-up", am: "bg-amber-500", z: "bg-zinc-600" } as const;
const CHIP = { up: "border-f-up/45 text-f-up", am: "border-amber-500/45 text-amber-500", z: "border-f-ln2 text-f-z" } as const;
const dotOf = (tier: string) => DOT[tierTone(tier)];

function Group({ title, items, now }: { title: string; items: TodayItem[]; now: number }) {
  return (
    <>
      <p className="mt-1 text-[10px] font-semibold uppercase tracking-wide text-f-z">{title}</p>
      {items.map((i) =>
        i.kind === "call" ? <CallCard key={`c${i.call.id}`} c={i.call} why={i.why} now={now} /> : <WatchCard key={`w${i.watch.id}`} w={i.watch} now={now} />,
      )}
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
 * wallet; off = they are only shown (a tap buys). Telegram follows the owner's alert switch.
 * Closed, it shows the Telegram-on strategies (and any you have on); "All" opens the rest. */
function Auto({ d, desktop, onChange }: { d: FnoCalls; desktop: boolean; onChange: (d: FnoCalls) => void }) {
  const [all, setAll] = useState(false);
  const set = useMutation({ mutationFn: ({ key, on }: { key: string; on: boolean }) => endpoints.fnoCallAuto(key, on), onSuccess: onChange });
  const auto = new Set(d.auto ?? []);
  const row = (s: FnoCalls["switches"][number]) => (
    <label key={s.key} className="flex min-w-0 items-center justify-between gap-2 text-xs">
      <span className="min-w-0">
        <span className="block truncate font-semibold">{s.name}</span>
        {s.alerts && <span className="text-[10px] text-f-up">Telegram on</span>}
      </span>
      <Switch on={auto.has(s.key)} onChange={(on) => set.mutate({ key: s.key, on })} disabled={set.isPending} label={`Auto paper trade: ${s.name}`} />
    </label>
  );
  const shown = autoShown(d);
  return (
    <div className="mt-3 rounded-xl border border-f-ln bg-f-pn px-3 py-2.5" data-testid="calls-auto">
      <div className="flex flex-wrap items-center gap-x-5 gap-y-2">
        <p className="whitespace-nowrap text-[10px] uppercase tracking-wide text-f-z">Auto paper trade</p>
        {all ? (
          <span className="text-xs text-f-mu">
            {auto.size} of {d.switches.length} on
          </span>
        ) : (
          shown.map((s) => <div key={s.key} className="min-w-0 max-w-full sm:w-64">{row(s)}</div>)
        )}
        <button
          type="button"
          onClick={() => setAll(!all)}
          className="ml-auto rounded-lg border border-f-ln2 px-2.5 py-1 text-[11px] font-semibold text-f-mu hover:text-f-tx"
        >
          {all ? "Hide ▴" : `All ${d.switches.length} ▾`}
        </button>
      </div>
      {all && <div className={`mt-2.5 grid gap-x-4 gap-y-2 ${desktop ? "grid-cols-5" : "grid-cols-1"}`}>{d.switches.map(row)}</div>}
      {set.error && <p className="mt-2 text-xs text-f-dn">{set.error.message}</p>}
    </div>
  );
}

/** Closed calls in one small row: count, win rate, average and total R. */
function Score({ d }: { d: FnoCalls }) {
  const s = d.score;
  const items: [string, string, string?][] = [
    ["Calls closed", String(s.calls)],
    ["Win rate", s.calls ? `${Math.round((s.wins * 100) / s.calls)}%` : "—"],
    ["Average", s.avg_r === null ? "—" : fmtR(s.avg_r), tone(s.avg_r)],
    ["Total", s.calls ? fmtR(s.total_r) : "—", tone(s.total_r)],
  ];
  return (
    <div className="flex gap-5 whitespace-nowrap" data-testid="calls-score">
      {items.map(([k, v, c]) => (
        <div key={k}>
          <p className={`font-fmono text-base font-bold tabular-nums ${c ?? "text-f-tx"}`}>{v}</p>
          <p className="text-[10px] text-f-z">{k}</p>
        </div>
      ))}
    </div>
  );
}

type CardBody = {
  id: string;
  ts: number;
  label: string;
  side: "CE" | "PE";
  badges: ReactNode;
  state: ReactNode;
  entry: string | null;
  stop: string | null;
  target: string | null;
  why: WatchWhy[];
  exit: string;
  action: ReactNode;
  live: boolean;
  call: boolean;
};

/** A dropdown card: strike, Entry / SL / Target and the agreement dots; the strategies and
 * their reasons open on a tap. */
function Card(b: CardBody) {
  const [open, setOpen] = useState(false);
  const n = b.why.length;
  return (
    <motion.article
      initial={{ opacity: 0, y: 6 }}
      animate={{ opacity: 1, y: 0 }}
      className={`min-w-0 rounded-xl border ${b.call ? "border-f-ln2 bg-f-pn2" : b.live ? "border-f-up/40" : "border-f-ln"}`}
      data-testid={b.id}
    >
      <div
        role="button"
        tabIndex={0}
        aria-expanded={open}
        onClick={() => setOpen(!open)}
        onKeyDown={(e) => {
          if (e.key === "Enter" || e.key === " ") {
            e.preventDefault();
            setOpen(!open);
          }
        }}
        className="cursor-pointer p-3"
      >
        <div className="flex min-w-0 items-center gap-2">
          <span className="font-fmono text-[11px] text-f-z">{hm(b.ts + 300)}</span>
          <span className="min-w-0 truncate text-sm font-bold">
            BUY {b.label.replace(/ (CE|PE)$/, "")} <span className={b.side === "CE" ? "text-f-up" : "text-f-dn"}>{b.side}</span>
          </span>
          {b.badges}
          <span className="ml-auto flex shrink-0 items-center gap-1.5 text-xs font-semibold">
            {b.state}
            <span className={`text-f-z transition-transform ${open ? "rotate-180" : ""}`}>▾</span>
          </span>
        </div>
        <div className="mt-2 grid grid-cols-3 gap-2 text-xs">
          <Num k="Entry" v={b.entry} />
          <Num k="Stop loss" v={b.stop} cls="text-f-dn" />
          <Num k="Target" v={b.target} cls="text-f-up" />
        </div>
        <div className="mt-2 flex items-center gap-2 text-[11px] text-f-mu">
          <span className="flex gap-1">
            {b.why.map((w) => (
              <i key={w.key} className={`inline-block size-2 rounded-full ${dotOf(w.tier)}`} />
            ))}
          </span>
          {n > 1 ? `${n} strategies agree` : "1 strategy"}
        </div>
      </div>
      {b.action && <div className="-mt-1 flex flex-wrap items-center gap-2 px-3 pb-3 text-xs">{b.action}</div>}
      <div className={`grid transition-[grid-template-rows] duration-200 ${open ? "grid-rows-[1fr]" : "grid-rows-[0fr]"}`}>
        <div className={`overflow-hidden ${open ? "" : "invisible"}`}>
          <div className="flex flex-col gap-1.5 border-t border-f-ln px-3 py-2.5 text-xs">
            {b.why.map((w) => (
              <p key={w.key} className="flex min-w-0 items-start gap-2">
                <span className={`shrink-0 rounded-full border px-1.5 text-[10px] font-bold ${CHIP[tierTone(w.tier)]}`}>{TIER_LABEL[w.tier as Tier] ?? w.tier}</span>
                <span className="min-w-0 text-f-mu">
                  <b className="text-f-tx">{w.name}</b> · {w.reason}
                </span>
              </p>
            ))}
            <p className="text-[10px] text-f-z">{b.exit}</p>
          </div>
        </div>
      </div>
    </motion.article>
  );
}

function Num({ k, v, cls = "" }: { k: string; v: string | null; cls?: string }) {
  return (
    <div className="min-w-0">
      <p className="text-[10px] uppercase tracking-wide text-f-z">{k}</p>
      <p className={`font-fmono text-sm font-bold tabular-nums ${cls}`}>{v === null ? "—" : rs(v)}</p>
    </div>
  );
}

function exitLine(stop: string, target: string, watch: boolean): string {
  return `Exit when Nifty hits ${pts(stop)} (SL) or ${pts(target)} (target), or at 15:15${watch ? " · watch only: not sent to Telegram" : ""}`;
}

function useTake(fn: () => Promise<{ order_id: number }>) {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: fn,
    onSuccess: () => {
      void qc.invalidateQueries({ queryKey: ["fno-calls"] });
      void qc.invalidateQueries({ queryKey: ["fno-paper"] });
    },
  });
}

function Valid({ till }: { till: number }) {
  return (
    <span className="flex items-center gap-1.5 text-f-up">
      <span className="inline-block size-1.5 animate-pulse rounded-full bg-f-up" />
      Valid till {hm(till)}
    </span>
  );
}

function BuyButton({ lots, busy, onClick }: { lots: number; busy: boolean; onClick: () => void }) {
  return (
    <button type="button" onClick={onClick} disabled={busy} className="rounded-lg bg-f-tx px-3.5 py-2 text-xs font-bold text-f-bg disabled:opacity-50">
      {busy ? "Placing…" : `Paper trade · ${lots} lot${lots === 1 ? "" : "s"}`}
    </button>
  );
}

function CallCard({ c, why, now }: { c: FnoCall; why: WatchWhy[]; now: number }) {
  const take = useTake(() => endpoints.fnoTakeCall(c.id));
  const open = c.status === "OPEN";
  const mine = c.mine;
  const valid = open && now <= c.valid_till;
  const taken = mine?.order_id != null;
  const state = valid ? (
    <Valid till={c.valid_till} />
  ) : open ? (
    <span className="text-f-z">Open</span>
  ) : (
    <span className={c.status === "TARGET" ? "text-f-up" : c.status === "STOP" ? "text-f-dn" : "text-f-mu"}>
      {CALL_STATUS[c.status]}
      {c.r !== null && <span className="ml-1 font-fmono">{fmtR(c.r)}</span>}
    </span>
  );
  const action = taken ? (
    <Link href="/fno/journal" className="font-semibold text-f-up">
      {mine?.auto ? "Auto bought ✓" : "Taken ✓"}
    </Link>
  ) : c.would != null ? (
    <span className="text-f-mu">
      If taken: <b className={tone(c.would)}>{money(c.would, true)}</b>
    </span>
  ) : valid && mine && mine.lots > 0 ? (
    <>
      <BuyButton lots={mine.lots} busy={take.isPending} onClick={() => take.mutate()} />
      <span className="text-f-z">buy up to {rs(c.max_entry)}</span>
    </>
  ) : valid && mine?.skip ? (
    <span className="text-f-z">Not for you: {mine.skip}</span>
  ) : null;
  return (
    <>
      <Card
        id={`call-${c.id}`}
        ts={c.at_ts}
        label={c.label}
        side={c.side}
        badges={
          <>
            <span className="shrink-0 rounded bg-f-tx/10 px-1.5 py-0.5 text-[10px] font-bold">CALL</span>
            {c.test && <span className="shrink-0 rounded bg-amber-500/15 px-1.5 py-0.5 text-[10px] font-bold text-amber-500">TEST</span>}
          </>
        }
        state={state}
        entry={c.entry}
        stop={c.stop}
        target={c.target}
        why={why}
        exit={exitLine(c.stop_level, c.target_level, false) + (c.exit_price && c.exit_ts ? ` · exit ${rs(c.exit_price)} at ${hm(c.exit_ts)}` : "")}
        action={action}
        live={valid}
        call
      />
      {take.error && <p className="-mt-1 text-xs text-f-dn">{take.error.message}</p>}
    </>
  );
}

function WatchCard({ w, now }: { w: FnoWatch; now: number }) {
  const take = useTake(() => endpoints.fnoTakeWatch(w.id));
  const valid = now <= w.valid_till;
  const mine = w.mine;
  const action =
    mine.order_id != null ? (
      <Link href="/fno/journal" className="font-semibold text-f-up">
        Taken ✓ {mine.lots} lot{mine.lots === 1 ? "" : "s"}
      </Link>
    ) : valid && mine.lots > 0 ? (
      <>
        <BuyButton lots={mine.lots} busy={take.isPending} onClick={() => take.mutate()} />
        {w.max_entry && <span className="text-f-z">buy up to {rs(w.max_entry)}</span>}
      </>
    ) : valid && mine.skip ? (
      <span className="text-f-z">Not for you: {mine.skip}</span>
    ) : null;
  return (
    <>
      <Card
        id={`watch-${w.id}`}
        ts={w.at_ts}
        label={w.label}
        side={w.side}
        badges={null}
        state={valid ? <Valid till={w.valid_till} /> : <span className="text-f-z">Expired</span>}
        entry={w.entry}
        stop={w.stop}
        target={w.target}
        why={w.strategies}
        exit={exitLine(w.stop_level, w.target_level, true)}
        action={action}
        live={valid}
        call={false}
      />
      {take.error && <p className="-mt-1 text-xs text-f-dn">{take.error.message}</p>}
    </>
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
