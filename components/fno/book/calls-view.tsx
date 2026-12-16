"use client";

import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { motion } from "motion/react";
import Link from "next/link";
import { createContext, type ReactNode, useContext, useEffect, useMemo, useState } from "react";

import { BookShell, Loading, money, Panel, Switch, tone } from "@/components/fno/book/shell";
import { useStreamWindow } from "@/hooks/live";
import { useTicks } from "@/hooks/use-relay";
import { endpoints } from "@/lib/api";
import { autoShown, CALL_RANGES, CALL_STATUS, type FnoCall, type FnoCalls, type FnoHistoryItem, type FnoWatch, type HeatRange, historyDays, lotsPnl, rangeStart, type Tally, tally, type TodayItem, todayItems, type WatchWhy } from "@/lib/fno/book";
import { EXCHANGE, keyOf, MODE } from "@/lib/relay/packet";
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
  const live = useLive(q.data);
  const shadow = useMutation({ mutationFn: endpoints.fnoShadow, onSuccess: put });
  if (!q.data) return <Loading error={q.error} />;
  const d = q.data;
  const all = todayItems(d, now);
  const shown = only ? todayItems(d, now, true) : all;
  const count = all.live.length + all.earlier.length;
  const calls = d.calls.filter((c) => c.day === d.today).length;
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
    <LiveCtx.Provider value={live}>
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
          <TodaySum items={[...shown.live, ...shown.earlier]} />
          {shown.live.length + shown.earlier.length === 0 ? (
            <p className="py-6 text-center text-sm text-f-mu">No calls today.</p>
          ) : (
            <div className="mt-2 flex flex-col gap-2.5">
              {shown.live.length > 0 && <Group title="Valid now" items={shown.live} now={now} />}
              {shown.earlier.length > 0 && <Group title="Earlier today" items={shown.earlier} now={now} />}
            </div>
          )}
        </Panel>
        <History today={d.today} className={desktop ? `${COLUMN} self-start max-h-full` : ""} />
      </div>
    </LiveCtx.Provider>
  );
}

/** Live option prices of today's running cards (for their P&L at the small lot size). */
type Live = { lots: number; ltp: (token: string | null | undefined) => number | undefined };
const LiveCtx = createContext<Live>({ lots: 2, ltp: () => undefined });

function useLive(d: FnoCalls | undefined): Live {
  const stream = useStreamWindow();
  const tokens = useMemo(() => {
    if (!d) return [];
    const out = new Set<string>();
    for (const c of d.calls) if (c.day === d.today && c.status === "OPEN" && c.token) out.add(c.token);
    for (const w of d.watch ?? []) if ((w.status ?? "OPEN") === "OPEN" && !w.skipped && w.call_id === null && w.token) out.add(w.token);
    return [...out].sort();
  }, [d]);
  const keys = useMemo(() => tokens.map((t) => keyOf(EXCHANGE.nse_fo, t)), [tokens]);
  const t = useTicks(keys, MODE.ltp, stream && keys.length > 0, 1000);
  return useMemo(
    () => ({
      lots: d?.small_lots ?? 2,
      ltp: (token) => {
        const v = token ? t.ticks.get(keyOf(EXCHANGE.nse_fo, token))?.ltp : undefined;
        return v !== undefined && v > 0 ? v : undefined;
      },
    }),
    [d?.small_lots, t.ticks],
  );
}

/** The card's result at the small lot size, taken or not: live while it runs, then at the exit. */
function Result({ entry, token, lotSize, open, small, exitPrice, exitTs }: {
  entry: string | null;
  token: string | null | undefined;
  lotSize: number | null | undefined;
  open: boolean;
  small: string | null | undefined;
  exitPrice: string | null | undefined;
  exitTs: number | null | undefined;
}) {
  const live = useContext(LiveCtx);
  if (entry === null || !lotSize) return null;
  let pnl: number | null = null;
  let how = "";
  if (!open && small != null) {
    pnl = Number(small);
    how = exitPrice && exitTs ? `exit ${rs(exitPrice)} at ${hm(exitTs)}` : "";
  } else if (open) {
    const now = live.ltp(token);
    if (now === undefined) return null;
    pnl = lotsPnl(entry, now, live.lots, lotSize);
    how = `now ${rs(String(now))} · live`;
  }
  if (pnl === null) return null;
  return (
    <div className="flex flex-wrap items-center gap-x-2.5 gap-y-1 border-t border-f-ln px-3 py-2 text-xs" data-testid="card-result">
      <span className="text-[10px] font-bold uppercase tracking-wide text-f-z">At {live.lots} lots</span>
      <b className={`font-fmono text-sm tabular-nums ${tone(String(pnl))}`}>{money(String(pnl), true)}</b>
      {how && <span className="text-f-z">{how}</span>}
    </div>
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
  result: ReactNode;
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
      className={`@container min-w-0 rounded-xl border ${b.call ? "border-f-ln2 bg-f-pn2" : b.live ? "border-f-up/40" : "border-f-ln"}`}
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
        <div className="flex min-w-0 flex-wrap items-center gap-x-2 gap-y-1.5">
          <span className="font-fmono text-[11px] text-f-z">{hm(b.ts + 300)}</span>
          <span className="min-w-0 text-sm font-bold" data-testid="card-title">
            BUY {b.label.replace(/ (CE|PE)$/, "")} <span className={b.side === "CE" ? "text-f-up" : "text-f-dn"}>{b.side}</span>
          </span>
          {/* narrow cards (phone): the strike keeps its own line, chips and status go below */}
          <span className="basis-full @lg:hidden" aria-hidden />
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
      {b.result}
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

function useTake(fn: (lots: number | undefined) => Promise<{ order_id: number }>) {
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

/** Paper trade at the small lot size (first) or at the user's 1%-risk lots. */
function BuyButtons({ lots, busy, onTake }: { lots: number; busy: boolean; onTake: (lots: number | undefined) => void }) {
  const small = useContext(LiveCtx).lots;
  const plural = (n: number) => `${n} lot${n === 1 ? "" : "s"}`;
  return (
    <>
      <button type="button" onClick={() => onTake(small)} disabled={busy} className="rounded-lg bg-f-tx px-3.5 py-2 text-xs font-bold text-f-bg disabled:opacity-50">
        {busy ? "Placing…" : `Paper trade · ${plural(small)}`}
      </button>
      {lots > 0 && lots !== small && (
        <button type="button" onClick={() => onTake(undefined)} disabled={busy} className="rounded-lg border border-f-ln2 px-3 py-2 text-xs font-semibold text-f-mu disabled:opacity-50">
          {plural(lots)} (1% risk)
        </button>
      )}
    </>
  );
}

function CallCard({ c, why, now }: { c: FnoCall; why: WatchWhy[]; now: number }) {
  const take = useTake((lots) => endpoints.fnoTakeCall(c.id, lots));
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
  ) : valid && mine && mine.skip !== "paused" ? (
    <>
      <BuyButtons lots={mine.lots} busy={take.isPending} onTake={(n) => take.mutate(n)} />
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
        result={<Result entry={c.entry} token={c.token} lotSize={c.lot_size} open={open} small={c.small} exitPrice={c.exit_price} exitTs={c.exit_ts} />}
        live={valid}
        call
      />
      {take.error && <p className="-mt-1 text-xs text-f-dn">{take.error.message}</p>}
    </>
  );
}

function WatchCard({ w, now }: { w: FnoWatch; now: number }) {
  const take = useTake((lots) => endpoints.fnoTakeWatch(w.id, lots));
  const status = w.status ?? "OPEN";
  const open = status === "OPEN";
  const valid = open && now <= w.valid_till;
  const mine = w.mine;
  const action =
    mine.order_id != null ? (
      <Link href="/fno/journal" className="font-semibold text-f-up">
        Taken ✓ {mine.lots} lot{mine.lots === 1 ? "" : "s"}
      </Link>
    ) : valid && w.max_entry ? (
      <>
        <BuyButtons lots={mine.lots} busy={take.isPending} onTake={(n) => take.mutate(n)} />
        <span className="text-f-z">buy up to {rs(w.max_entry)}</span>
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
        state={
          valid ? (
            <Valid till={w.valid_till} />
          ) : open ? (
            <span className="text-f-mu">{w.entry === null ? "No price" : "Running"}</span>
          ) : (
            <span className={status === "TARGET" ? "text-f-up" : status === "STOP" ? "text-f-dn" : "text-f-mu"}>
              {CALL_STATUS[status]}
              {w.r != null && <span className="ml-1 font-fmono">{fmtR(w.r)}</span>}
            </span>
          )
        }
        entry={w.entry}
        stop={w.stop}
        target={w.target}
        why={w.strategies}
        exit={exitLine(w.stop_level, w.target_level, true)}
        action={action}
        result={<Result entry={w.entry} token={w.token} lotSize={w.lot_size} open={open} small={w.small} exitPrice={w.exit_price} exitTs={w.exit_ts} />}
        live={valid}
        call={false}
      />
      {take.error && <p className="-mt-1 text-xs text-f-dn">{take.error.message}</p>}
    </>
  );
}

/** A tally line: total P&L at the small lot size, won / lost, running. */
function Sum({ label, t, lots }: { label: string; t: Tally; lots: number }) {
  return (
    <div className="flex flex-wrap items-center gap-x-3 gap-y-1 rounded-lg border border-f-ln bg-f-pn2 px-3 py-2 text-xs" data-testid="calls-sum">
      <span className="text-[10px] font-bold uppercase tracking-wide text-f-z">
        {label} at {lots} lots
      </span>
      <b className={`font-fmono text-base tabular-nums ${tone(t.pnl)}`}>{money(t.pnl, true)}</b>
      <span className="text-f-mu">
        {t.count} · <span className="text-f-up">{t.won} won</span> · <span className="text-f-dn">{t.lost} lost</span>
        {t.open > 0 && ` · ${t.open} running`}
      </span>
    </div>
  );
}

function TodaySum({ items }: { items: TodayItem[] }) {
  const lots = useContext(LiveCtx).lots;
  if (!items.length) return null;
  const t = tally(items.map((i) => (i.kind === "call" ? i.call.small : i.watch.small)));
  return (
    <div className="mt-2">
      <Sum label="Today" t={t} lots={lots} />
    </div>
  );
}

/** Earlier days, kept for ever: pick a range; each day opens to its calls with their P&L. */
function History({ today, className }: { today: string; className: string }) {
  const lots = useContext(LiveCtx).lots;
  const [range, setRange] = useState<HeatRange>("1m");
  const [only, setOnly] = useState(false);
  const [from, setFrom] = useState(() => rangeStart("1m", today));
  const [to, setTo] = useState(today);
  const start = range === "custom" ? from : rangeStart(range, today);
  const end = range === "custom" ? (to < start ? start : to) : yesterday(today);
  const q = useQuery({
    queryKey: ["fno-calls-history", start, end],
    queryFn: () => endpoints.fnoCallsHistory(start, end),
    staleTime: 5 * 60_000,
  });
  const days = historyDays(q.data?.items ?? [], only);
  const all = tally(days.flatMap((d) => d.items.map((i) => i.small)));
  const pick = "rounded-md border border-f-ln bg-f-pn2 px-2 py-1 text-[11px] text-f-tx";
  return (
    <Panel
      title="History"
      className={className}
      right={
        <span className="flex flex-wrap items-center justify-end gap-2">
          <span className="flex rounded-lg border border-f-ln p-0.5" data-testid="history-filter">
            {(["All", "Calls"] as const).map((k) => (
              <button
                key={k}
                type="button"
                onClick={() => setOnly(k === "Calls")}
                className={`rounded-md px-2.5 py-1 text-[11px] font-semibold ${only === (k === "Calls") ? "bg-f-tx text-f-bg" : "text-f-mu"}`}
              >
                {k}
              </button>
            ))}
          </span>
          <select aria-label="History range" value={range} onChange={(e) => setRange(e.target.value as HeatRange)} className={pick}>
            {CALL_RANGES.map(([k, label]) => (
              <option key={k} value={k}>
                {label}
              </option>
            ))}
          </select>
        </span>
      }
    >
      {range === "custom" && (
        <div className="mb-3 flex flex-wrap items-center gap-2 text-[11px] text-f-z">
          From
          <input type="date" aria-label="From date" value={from} max={today} onChange={(e) => e.target.value && setFrom(e.target.value)} className={pick} />
          to
          <input type="date" aria-label="To date" value={to} max={today} onChange={(e) => e.target.value && setTo(e.target.value)} className={pick} />
        </div>
      )}
      {!q.data ? (
        <Loading error={q.error} />
      ) : days.length === 0 ? (
        <p className="py-6 text-center text-sm text-f-mu">No calls in this range.</p>
      ) : (
        <div className="flex flex-col gap-2">
          <Sum label={`${days.length} day${days.length === 1 ? "" : "s"}`} t={all} lots={lots} />
          {days.map((d) => (
            <HistoryDay key={d.day} day={d.day} items={d.items} t={d.tally} />
          ))}
        </div>
      )}
    </Panel>
  );
}

function HistoryDay({ day, items, t }: { day: string; items: FnoHistoryItem[]; t: Tally }) {
  const [open, setOpen] = useState(false);
  return (
    <div className="rounded-lg border border-f-ln" data-testid={`history-${day}`}>
      <button type="button" aria-expanded={open} onClick={() => setOpen(!open)} className="flex w-full items-center gap-2 px-3 py-2 text-left text-xs">
        <b className="text-f-tx">{dayLabel(day)}</b>
        <span className="text-f-z">
          {t.count} · <span className="text-f-up">{t.won}</span> / <span className="text-f-dn">{t.lost}</span>
        </span>
        <b className={`ml-auto font-fmono tabular-nums ${tone(t.pnl)}`}>{money(t.pnl, true)}</b>
        <span className={`text-f-z transition-transform ${open ? "rotate-180" : ""}`}>▾</span>
      </button>
      {open && (
        <ul className="border-t border-f-ln">
          {items.map((i) => (
            <li key={`${i.kind}${i.id}`} className="flex min-w-0 items-center gap-2 border-t border-f-ln px-3 py-2 text-xs first:border-t-0">
              <span className="font-fmono text-[11px] text-f-z">{hm(i.at_ts + 300)}</span>
              <span className="min-w-0 flex-1">
                <b className="whitespace-nowrap">
                  {i.label.replace(/ (CE|PE)$/, "")} <span className={i.side === "CE" ? "text-f-up" : "text-f-dn"}>{i.side}</span>
                </b>
                {i.kind === "call" && <span className="ml-1.5 rounded bg-f-tx/10 px-1 py-0.5 text-[9px] font-bold">CALL</span>}
                <span className="block truncate text-[11px] text-f-z">
                  {i.name}
                  {i.agree > 1 && ` +${i.agree - 1}`}
                </span>
              </span>
              <span className={`whitespace-nowrap text-[11px] ${i.status === "TARGET" ? "text-f-up" : i.status === "STOP" ? "text-f-dn" : "text-f-mu"}`}>
                {CALL_STATUS[i.status]}
                {i.r != null && ` ${fmtR(i.r)}`}
              </span>
              <b className={`w-20 text-right font-fmono tabular-nums ${tone(i.small)}`}>{i.small == null ? "—" : money(i.small, true)}</b>
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}

/** The day before `day` ("YYYY-MM-DD"): today has its own panel. */
function yesterday(day: string): string {
  const d = new Date(`${day}T00:00:00Z`);
  d.setUTCDate(d.getUTCDate() - 1);
  return d.toISOString().slice(0, 10);
}
