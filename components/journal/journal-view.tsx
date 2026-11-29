"use client";

import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { useState } from "react";

import { endpoints } from "@/lib/api";
import { benchLabel, capLabel, ENOUGH, exitLabel, fyQuarter, gain, groupBy, month, moodLabel, scoreBand, stats, type Group, type Stats } from "@/lib/journal/report";
import type { Horizon, JournalEntry, PickRequest } from "@/lib/journal/types";
import { money } from "@/lib/format";
import { Card, Page, RequireLogin, Spinner } from "@/components/auth/require-login";
import { Info } from "@/components/backtest/info";
import { Sheet } from "@/components/backtest/sheet";
import { SymbolField } from "@/components/backtest/setup-panel";
import { CandleJournal } from "@/components/journal/candles/candle-journal";

export function JournalView() {
  return (
    <RequireLogin>
      <Journal />
    </RequireLogin>
  );
}

type Side = "all" | "bull" | "bear";

const tone = (v: number | null) => (v === null ? "text-zinc-500" : v > 0 ? "text-emerald-400" : v < 0 ? "text-red-400" : "text-zinc-300");
const pct = (v: number | null, digits = 2) => (v === null ? "—" : `${v > 0 ? "+" : ""}${v.toFixed(digits)}%`);
const bp = (v: number | null) => (v === null ? null : v / 100);

function Seg<T extends string | number>({ value, onChange, options, label }: { value: T; onChange: (v: T) => void; options: [T, string][]; label: string }) {
  return (
    <div role="radiogroup" aria-label={label} className="flex rounded-lg border border-zinc-800 p-0.5">
      {options.map(([v, text]) => (
        <button key={String(v)} type="button" role="radio" aria-checked={value === v} onClick={() => onChange(v)} className={`rounded-md px-2.5 py-1 text-xs ${value === v ? "bg-zinc-800 text-zinc-100" : "text-zinc-400 hover:text-zinc-200"}`}>
          {text}
        </button>
      ))}
    </div>
  );
}

function EnoughBadge({ s }: { s: Stats }) {
  return s.enough ? (
    <span className="rounded-full bg-emerald-500/15 px-2 py-0.5 text-[10px] font-semibold text-emerald-400">enough data</span>
  ) : (
    <span className="rounded-full bg-amber-500/15 px-2 py-0.5 text-[10px] font-semibold text-amber-300" title={`Fewer than ${ENOUGH} finished results`}>
      too early ({s.results}/{ENOUGH})
    </span>
  );
}

const hLabel = (h: Horizon) => (h === "exit" ? "trade (to the exit)" : `${h}-day`);

function Tiles({ s, h }: { s: Stats; h: Horizon }) {
  const ex = s.exits;
  const items: [string, string, string, string?][] = [
    ["Tracked", String(s.count), `${s.results} with a ${hLabel(h)} result`],
    ["Hit rate", s.hitRate === null ? "—" : `${s.hitRate.toFixed(0)}%`, "moved the suggested way", s.hitRate === null ? "" : s.hitRate >= 50 ? "text-emerald-400" : "text-red-400"],
    [h === "exit" ? "Avg trade" : `Avg ${h}-day move`, pct(s.avgGain), "in the suggested direction", tone(s.avgGain)],
    h === "exit" ? ["Avg holding", s.avgHeld === null ? "—" : `${s.avgHeld.toFixed(0)} days`, "trading days to the exit"] : ["vs its index", pct(s.avgEdge), "Nifty 100 / Midcap 100 / 500", tone(s.avgEdge)],
    ["Exits", `${ex.TRAIL ?? 0} / ${ex.STOP ?? 0} / ${ex.TIME ?? 0}`, "trailing / stop / 60 days"],
  ];
  return (
    <div className="grid grid-cols-2 gap-2 sm:gap-3 lg:grid-cols-5">
      {items.map(([k, v, sub, c]) => (
        <div key={k} className="min-w-0 rounded-2xl border border-zinc-800/80 bg-zinc-950/60 p-3 sm:p-4">
          <div className="truncate text-[11px] uppercase tracking-wide text-zinc-500">{k}</div>
          <div className={`mt-1 truncate text-xl font-semibold tabular-nums ${c ?? ""}`}>{v}</div>
          <div className="truncate text-[11px] text-zinc-500">{sub}</div>
        </div>
      ))}
    </div>
  );
}

function GroupTable({ title, groups, limit = 12, badge = false }: { title: string; groups: Group[]; limit?: number; badge?: boolean }) {
  return (
    <div className="min-w-0 rounded-2xl border border-zinc-800/80 bg-zinc-950/60 p-4">
      <h3 className="mb-2 text-sm font-semibold">{title}</h3>
      {!groups.length ? (
        <p className="py-4 text-center text-xs text-zinc-500">Nothing yet.</p>
      ) : (
        <table className="w-full text-xs tabular-nums">
          <thead className="text-[10px] uppercase tracking-wide text-zinc-500">
            <tr>
              <th className="py-1 text-left font-medium" />
              <th className="py-1 text-right font-medium">N</th>
              <th className="py-1 text-right font-medium">Hit</th>
              <th className="py-1 text-right font-medium">Avg</th>
              <th className="py-1 text-right font-medium">vs Nifty</th>
            </tr>
          </thead>
          <tbody>
            {groups.slice(0, limit).map((g) => (
              <tr key={g.key} className="border-t border-zinc-800/60">
                <td className="max-w-[10rem] py-1.5 pr-2">
                  <span className="block truncate text-zinc-200">{g.key}</span>
                  {badge && <EnoughBadge s={g.stats} />}
                </td>
                <td className="py-1.5 text-right">{g.stats.results}/{g.stats.count}</td>
                <td className="py-1.5 text-right">{g.stats.hitRate === null ? "—" : `${g.stats.hitRate.toFixed(0)}%`}</td>
                <td className={`py-1.5 text-right ${tone(g.stats.avgGain)}`}>{pct(g.stats.avgGain, 1)}</td>
                <td className={`py-1.5 text-right ${tone(g.stats.avgEdge)}`}>{pct(g.stats.avgEdge, 1)}</td>
              </tr>
            ))}
          </tbody>
        </table>
      )}
    </div>
  );
}

function Ret({ v, side }: { v: number | null; side: "bull" | "bear" }) {
  const p = bp(v);
  const good = p === null ? null : side === "bull" ? p : -p;
  return <span className={tone(good)}>{p === null ? "—" : `${p > 0 ? "+" : ""}${p.toFixed(1)}%`}</span>;
}

function EntryCard({ e }: { e: JournalEntry }) {
  return (
    <li className="min-w-0 rounded-xl border border-zinc-800/80 bg-zinc-950/50 p-3 text-xs">
      <div className="flex items-start justify-between gap-2">
        <div className="min-w-0">
          <div className="flex flex-wrap items-center gap-1.5">
            <span className="text-sm font-semibold text-zinc-100">{e.symbol}</span>
            <span className={`rounded px-1.5 py-px text-[10px] font-semibold ${e.side === "bull" ? "bg-emerald-500/15 text-emerald-300" : "bg-red-500/15 text-red-300"}`}>{e.side === "bull" ? "BUY" : "SELL"}</span>
            <span className="rounded border border-zinc-800 px-1.5 py-px text-[10px] text-zinc-400">{e.source === "system" ? `Board ${e.score}` : "My pick"}</span>
          </div>
          <div className="mt-0.5 text-zinc-500">
            {e.day} · {capLabel(e.cap)} ({benchLabel(e.bench)} {moodLabel(e.mood).toLowerCase()}) · entry {e.entry_price ? `₹${money(e.entry_price)} on ${e.entry_day}` : "next open"} · stop {Number(e.sl_pct)}%, trail {Number(e.trail_pct)}%
            {e.target_pct ? `, target ${Number(e.target_pct)}%` : ""}
          </div>
        </div>
        <span className={`shrink-0 rounded-full px-2 py-0.5 text-[10px] ${e.status === "done" ? "bg-zinc-800 text-zinc-300" : e.status === "open" ? "bg-sky-500/15 text-sky-300" : "bg-zinc-900 text-zinc-500"}`}>{e.status}</span>
      </div>
      <div className="mt-2 grid grid-cols-4 gap-2 tabular-nums">
        {(
          [
            ["5 days", e.r5],
            ["10 days", e.r10],
            ["20 days", e.r20],
          ] as const
        ).map(([k, v]) => (
          <div key={k}>
            <div className="text-[10px] uppercase tracking-wide text-zinc-500">{k}</div>
            <Ret v={v} side={e.side} />
          </div>
        ))}
        <div>
          <div className="text-[10px] uppercase tracking-wide text-zinc-500">Full trade</div>
          <Ret v={e.exit_ret} side={e.side} />
        </div>
      </div>
      <div className="mt-1.5 text-zinc-500">
        {e.exit_day ? `Out on ${e.exit_day} by ${exitLabel(e.exit_reason).toLowerCase()} after ${e.held} day${e.held === 1 ? "" : "s"}` : e.entry_day ? "Still holding (trailing stop follows the best close)" : "Waiting for the next open"}
      </div>
      {e.source === "system" && e.strategy_names.length > 0 && <div className="mt-2 truncate text-zinc-500">{e.strategy_names.join(" · ")}</div>}
      {e.reason && <div className="mt-2 text-zinc-300">“{e.reason}”</div>}
    </li>
  );
}

function PickSheet({ onClose }: { onClose: () => void }) {
  const qc = useQueryClient();
  const [p, setP] = useState({ symbol: "", side: "bull" as PickRequest["side"], sl: "", target: "", reason: "" });
  const add = useMutation({
    mutationFn: () => endpoints.addPick({ symbol: p.symbol.trim().toUpperCase(), side: p.side, sl_pct: p.sl.trim() || null, target_pct: p.target.trim() || null, reason: p.reason }),
    onSuccess: () => {
      void qc.invalidateQueries({ queryKey: ["journal"] });
      onClose();
    },
  });
  const box = "w-full rounded-lg border border-zinc-800 bg-zinc-900/60 px-2.5 py-1.5 text-sm text-zinc-100 outline-none focus:border-emerald-500";
  return (
    <Sheet
      title="Add my pick"
      onClose={onClose}
      footer={
        <div className="flex items-center justify-between gap-2">
          <span className="text-[11px] text-zinc-500">Saved for good: picks cannot be edited or deleted.</span>
          <button type="button" disabled={add.isPending || !p.symbol.trim() || p.reason.trim().length < 3} onClick={() => add.mutate()} className="rounded-lg bg-emerald-600 px-4 py-1.5 text-sm font-medium on-accent hover:bg-emerald-500 disabled:opacity-50">
            Add to journal
          </button>
        </div>
      }
    >
      <div className="space-y-3 text-xs text-zinc-400">
        <p>Your own idea is tracked like the board&apos;s: entry at the next open after the last stored candle, results after 5, 10 and 20 trading days, and the full trade until the stop, the trailing stop, your target or 60 days.</p>
        <label className="block">
          <span className="mb-1 block">Stock</span>
          <SymbolField value={p.symbol} onChange={(symbol) => setP({ ...p, symbol })} />
        </label>
        <div className="flex gap-2">
          {(["bull", "bear"] as const).map((s) => (
            <button key={s} type="button" aria-pressed={p.side === s} onClick={() => setP({ ...p, side: s })} className={`flex-1 rounded-lg border px-3 py-1.5 text-sm ${p.side === s ? (s === "bull" ? "border-emerald-500/60 bg-emerald-500/10 text-emerald-300" : "border-red-500/60 bg-red-500/10 text-red-300") : "border-zinc-800 text-zinc-400"}`}>
              {s === "bull" ? "▲ Buy" : "▼ Sell"}
            </button>
          ))}
        </div>
        <div className="grid grid-cols-2 gap-2">
          <label className="block">
            <span className="mb-1 block">Stop-loss % (blank = 2 × ATR)</span>
            <input inputMode="decimal" aria-label="Stop-loss %" placeholder="auto" value={p.sl} onChange={(e) => setP({ ...p, sl: e.target.value })} className={box} />
          </label>
          <label className="block">
            <span className="mb-1 block">Target % (blank = let it run)</span>
            <input inputMode="decimal" aria-label="Target %" placeholder="none" value={p.target} onChange={(e) => setP({ ...p, target: e.target.value })} className={box} />
          </label>
        </div>
        <label className="block">
          <span className="mb-1 block">Why (your method: pattern, results, fundamentals…)</span>
          <textarea aria-label="Reason" rows={4} maxLength={1000} value={p.reason} onChange={(e) => setP({ ...p, reason: e.target.value })} className={box} />
        </label>
        {add.error && <p className="text-red-400">{(add.error as Error).message}</p>}
      </div>
    </Sheet>
  );
}

function ChangeLog() {
  const qc = useQueryClient();
  const list = useQuery({ queryKey: ["journal-changes"], queryFn: endpoints.journalChanges });
  const [open, setOpen] = useState(false);
  const [c, setC] = useState({ title: "", before: "", after: "", note: "" });
  const add = useMutation({
    mutationFn: () => endpoints.addJournalChange(c),
    onSuccess: () => {
      setC({ title: "", before: "", after: "", note: "" });
      setOpen(false);
      void qc.invalidateQueries({ queryKey: ["journal-changes"] });
    },
  });
  const box = "w-full rounded-lg border border-zinc-800 bg-zinc-900/60 px-2.5 py-1.5 text-sm text-zinc-100 outline-none focus:border-emerald-500";
  return (
    <Card>
      <div className="mb-2 flex items-center justify-between gap-2">
        <h3 className="text-sm font-semibold">Change log</h3>
        <button type="button" onClick={() => setOpen(!open)} className="text-xs text-sky-400 hover:underline">
          {open ? "Cancel" : "+ Add change"}
        </button>
      </div>
      <p className="mb-3 text-[11px] text-zinc-500">After each quarterly review, note what you changed (score, strategies, rules) with before / after, so later results can be compared fairly.</p>
      {open && (
        <div className="mb-3 grid gap-2 sm:grid-cols-2">
          <input aria-label="Change title" placeholder="What changed" value={c.title} onChange={(e) => setC({ ...c, title: e.target.value })} className={`${box} sm:col-span-2`} />
          <textarea aria-label="Before" placeholder="Before" rows={2} value={c.before} onChange={(e) => setC({ ...c, before: e.target.value })} className={box} />
          <textarea aria-label="After" placeholder="After" rows={2} value={c.after} onChange={(e) => setC({ ...c, after: e.target.value })} className={box} />
          <textarea aria-label="Note" placeholder="Why / what the journal showed" rows={2} value={c.note} onChange={(e) => setC({ ...c, note: e.target.value })} className={`${box} sm:col-span-2`} />
          <button type="button" disabled={add.isPending || c.title.trim().length < 3} onClick={() => add.mutate()} className="w-fit rounded-lg bg-emerald-600 px-4 py-1.5 text-sm font-medium on-accent hover:bg-emerald-500 disabled:opacity-50">
            Save change
          </button>
          {add.error && <p className="text-xs text-red-400">{(add.error as Error).message}</p>}
        </div>
      )}
      {list.data && !list.data.length && <p className="text-xs text-zinc-500">No changes logged yet.</p>}
      <ul className="space-y-2">
        {(list.data ?? []).map((x) => (
          <li key={x.id} className="rounded-lg bg-zinc-900/50 p-3 text-xs">
            <div className="flex justify-between gap-2">
              <span className="font-medium text-zinc-200">{x.title}</span>
              <span className="text-zinc-500">{x.created_at.slice(0, 10)}</span>
            </div>
            {(x.before || x.after) && (
              <div className="mt-1 grid gap-2 sm:grid-cols-2">
                <div>
                  <span className="text-zinc-500">Before: </span>
                  {x.before || "—"}
                </div>
                <div>
                  <span className="text-zinc-500">After: </span>
                  {x.after || "—"}
                </div>
              </div>
            )}
            {x.note && <div className="mt-1 text-zinc-400">{x.note}</div>}
          </li>
        ))}
      </ul>
    </Card>
  );
}

type JTab = "candles" | "board" | "picks" | "notes";
const TABS: [JTab, string, string][] = [
  ["candles", "Candlestick", "#fbbf24"],
  ["board", "Signal Board", "#60a5fa"],
  ["picks", "My Picks", "#c4b5fd"],
  ["notes", "Notes", "#5eead4"],
];
const TAB_KEY = "tab";

function TabIcon({ tab, color }: { tab: JTab; color: string }) {
  if (tab === "candles")
    return (
      <svg viewBox="0 0 16 16" className="h-4 w-4" aria-hidden="true">
        <path d="M4 2v12M12 2v12" stroke={color} strokeWidth="1.5" />
        <rect x="2.5" y="5" width="3" height="5" fill="#34d399" />
        <rect x="10.5" y="4" width="3" height="6" fill="#fb7185" />
      </svg>
    );
  if (tab === "board")
    return (
      <svg viewBox="0 0 16 16" className="h-4 w-4" aria-hidden="true">
        <rect x="2" y="2" width="12" height="12" rx="2" fill="none" stroke={color} strokeWidth="1.5" />
        <path d="M5 6h6M5 9h4" stroke={color} strokeWidth="1.5" />
      </svg>
    );
  if (tab === "picks")
    return (
      <svg viewBox="0 0 16 16" className="h-4 w-4" aria-hidden="true">
        <path d="M8 2l1.8 3.8 4.2.5-3.1 2.9.8 4.1L8 11.3 4.3 13.3l.8-4.1L2 6.3l4.2-.5z" fill="none" stroke={color} strokeWidth="1.4" />
      </svg>
    );
  return (
    <svg viewBox="0 0 16 16" className="h-4 w-4" aria-hidden="true">
      <path d="M3 2h7l3 3v9H3z" fill="none" stroke={color} strokeWidth="1.4" />
      <path d="M5 8h6M5 11h4" stroke={color} strokeWidth="1.4" />
    </svg>
  );
}

function readTab(): JTab {
  if (typeof window === "undefined") return "candles";
  const t = new URL(window.location.href).searchParams.get(TAB_KEY);
  return TABS.some(([k]) => k === t) ? (t as JTab) : "candles";
}

/** Journal: 4 sub-tabs. Candlestick (the pattern journal), Signal Board and My Picks (the
 * tracked suggestions, simple first and the breakdowns under "More stats"), Notes (reviews and
 * the change log). The open tab is kept in the URL. */
function Journal() {
  const [tab, setTabState] = useState<JTab>(readTab);
  const setTab = (t: JTab) => {
    setTabState(t);
    try {
      const u = new URL(window.location.href);
      u.searchParams.set(TAB_KEY, t);
      window.history.replaceState(null, "", u.toString());
    } catch {
      // URL not updated; nothing else depends on it
    }
  };
  return (
    <Page>
      <h1 className="mb-3 text-2xl font-semibold">Journal</h1>
      <div role="tablist" aria-label="Journal sections" className="no-scrollbar mb-4 flex gap-1.5 overflow-x-auto pb-0.5">
        {TABS.map(([k, label, color]) => (
          <button
            key={k}
            type="button"
            role="tab"
            aria-selected={tab === k}
            onClick={() => setTab(k)}
            className={`flex min-h-11 shrink-0 items-center gap-2 rounded-xl border px-3.5 text-sm transition-colors ${tab === k ? "border-transparent font-semibold text-zinc-100 [background:linear-gradient(var(--color-zinc-900),var(--color-zinc-900))_padding-box,linear-gradient(135deg,#f59e0b,#ec4899,#8b5cf6)_border-box]" : "border-zinc-800 bg-zinc-900 text-zinc-400 hover:border-zinc-700 hover:text-zinc-100"}`}
          >
            <TabIcon tab={k} color={color} />
            {label}
          </button>
        ))}
      </div>
      {tab === "candles" && <CandleJournal />}
      {tab === "board" && <Signals source="system" />}
      {tab === "picks" && <Signals source="manual" />}
      {tab === "notes" && <Notes />}
    </Page>
  );
}

function Signals({ source }: { source: "system" | "manual" }) {
  const q = useQuery({ queryKey: ["journal"], queryFn: endpoints.journal });
  const [side, setSide] = useState<Side>("all");
  const [h, setH] = useState<Horizon>(20);
  const [adding, setAdding] = useState(false);
  const [showAll, setShowAll] = useState(false);
  const all = (q.data ?? []).filter((e) => e.source === source);
  const list = all.filter((e) => side === "all" || e.side === side);
  const s = stats(list, h);
  const withResult = list.filter((e) => gain(e, h) !== null);
  const board = source === "system";

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-end justify-between gap-3">
        <h2 className="flex items-center gap-2 text-lg font-semibold">
          {board ? "Signal Journal" : "My picks"} <Info term="journal" label="Signal Journal" />
        </h2>
        {!board && (
          <button type="button" onClick={() => setAdding(true)} className="rounded-lg bg-emerald-600 px-3 py-1.5 text-sm font-medium on-accent hover:bg-emerald-500">
            + Add my pick
          </button>
        )}
      </div>
      <p className="-mt-2 text-sm text-zinc-500">{board ? "Every evening's top board suggestions, followed for 20 trading days." : "Your own ideas, tracked the same way as the board's."}</p>

      <div className="flex flex-wrap items-center gap-2">
        <Seg label="Side" value={side} onChange={setSide} options={[["all", "Buy + sell"], ["bull", "Buy"], ["bear", "Sell"]]} />
        <Seg label="Horizon" value={h} onChange={setH} options={[[5, "5 days"], [10, "10 days"], [20, "20 days"], ["exit", "Full trade"]]} />
        <EnoughBadge s={s} />
      </div>

      {q.isLoading && <Spinner />}
      {q.error && <p className="text-sm text-red-400">{(q.error as Error).message}</p>}
      {q.data && !all.length && (
        <Card>
          <p className="py-8 text-center text-sm text-zinc-500">{board ? "The journal fills itself every evening after the Signal Board (top 20 buy and top 10 sell with score 40+)." : "No picks yet. Add your own idea and it is tracked like the board's."}</p>
        </Card>
      )}

      {all.length > 0 && (
        <>
          <Tiles s={s} h={h} />
          <Card>
            <div className="mb-3 flex items-center justify-between gap-2">
              <h3 className="text-sm font-semibold">Entries</h3>
              <span className="text-[11px] text-zinc-500">
                {withResult.length} with a {hLabel(h)} result
              </span>
            </div>
            <ul className="grid grid-cols-1 gap-2 lg:grid-cols-2" aria-label="Journal entries">
              {(showAll ? list : list.slice(0, 30)).map((e) => (
                <EntryCard key={e.id} e={e} />
              ))}
            </ul>
            {list.length > 30 && (
              <button type="button" onClick={() => setShowAll(!showAll)} className="mt-3 text-xs text-sky-400 hover:underline">
                {showAll ? "Show fewer" : `Show all ${list.length}`}
              </button>
            )}
          </Card>
          <details className="group rounded-2xl border border-zinc-800/80 bg-zinc-950/60 p-4">
            <summary className="flex cursor-pointer list-none items-center gap-1.5 text-sm font-semibold [&::-webkit-details-marker]:hidden">
              More stats <span className="text-[11px] text-zinc-500 transition-transform group-open:rotate-180">▾</span>
            </summary>
            <div className="mt-3 grid grid-cols-1 gap-3 lg:grid-cols-2">
              {board && <GroupTable title="By score" groups={groupBy(list, h, (e) => [scoreBand(e)])} />}
              <GroupTable title="By size" groups={groupBy(list, h, (e) => [capLabel(e.cap)])} />
              <GroupTable title="By market mood (its size index)" groups={groupBy(list, h, (e) => [`${capLabel(e.cap)}, ${moodLabel(e.mood).toLowerCase()}`])} />
              <GroupTable title="By sector mood" groups={groupBy(list.filter((e) => e.sector), h, (e) => [`${e.sector} ${moodLabel(e.sector_mood).toLowerCase()}`])} />
              {board && <GroupTable title="By strategy" groups={groupBy(list, h, (e) => e.strategy_names)} limit={10} />}
            </div>
          </details>
        </>
      )}
      <p className="text-xs text-zinc-500">
        Rule v2: entry at the next open; first stop 2 × ATR(14) away (3-12%); no fixed target: a trailing stop 3 × ATR (4-20%) behind the best close; out after 60 trading days at the latest; a stop
        inside a candle counts before a target. 5 / 10 / 20-day moves are compared with the stock&apos;s size index. Charges are not taken off. Rows are never edited or deleted.
      </p>
      {adding && <PickSheet onClose={() => setAdding(false)} />}
    </div>
  );
}

function Notes() {
  const q = useQuery({ queryKey: ["journal"], queryFn: endpoints.journal });
  const [review, setReview] = useState<"quarter" | "month">("quarter");
  const [h, setH] = useState<Horizon>(20);
  const list = q.data ?? [];
  const periods = groupBy(list, h, (e) => [review === "quarter" ? fyQuarter(e.day) : month(e)]).sort((a, b) => b.key.localeCompare(a.key));
  return (
    <div className="space-y-4">
      <Card>
        <div className="mb-2 flex flex-wrap items-center justify-between gap-2">
          <h3 className="text-sm font-semibold">Reviews (Signal Board + my picks)</h3>
          <div className="flex flex-wrap gap-2">
            <Seg label="Review period" value={review} onChange={setReview} options={[["quarter", "Quarterly (FY)"], ["month", "Monthly"]]} />
            <Seg label="Horizon" value={h} onChange={setH} options={[[5, "5 days"], [20, "20 days"], ["exit", "Full trade"]]} />
          </div>
        </div>
        <p className="mb-3 text-[11px] text-zinc-500">
          Judge only periods with enough results ({ENOUGH}+). Make small changes per quarter and big ones only after two or more quarters; log them below.
        </p>
        <GroupTable title={review === "quarter" ? "Financial-year quarters" : "Months"} groups={periods} limit={24} badge />
      </Card>
      <ChangeLog />
    </div>
  );
}
