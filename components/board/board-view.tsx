"use client";

import { useQuery, useQueryClient } from "@tanstack/react-query";
import { useState } from "react";

import { endpoints } from "@/lib/api";
import { ageLabel, band, DEFAULT_BOARD_FILTERS, FAMILIES, FAMILY_LABEL, filterBoard, industries, provenLabel, signalQty, TRIGGER_SCORE, type BoardFilters } from "@/lib/board/board";
import type { Snapshot } from "@/lib/paper/types";
import { useTicket } from "@/components/paper/ticket-provider";
import { PAPER_KEY } from "@/components/paper/use-paper";
import type { BoardRow, BoardSide } from "@/lib/board/types";
import { money } from "@/lib/format";
import { Card, Page, RequireLogin, Spinner } from "@/components/auth/require-login";
import { Info } from "@/components/backtest/info";

export function BoardView() {
  return (
    <RequireLogin>
      <Board />
    </RequireLogin>
  );
}

const INDEX_CHOICES = [
  ["all", "All"],
  ["NIFTY50", "Nifty 50"],
  ["NIFTYNXT50", "Next 50"],
  ["NIFTYMID100", "Midcap 100"],
] as const;
const MIN_SCORES = [0, 40, 60, 70] as const;

const dayLabel = (d: string) => new Date(`${d}T00:00:00`).toLocaleDateString("en-IN", { weekday: "short", day: "numeric", month: "short", year: "numeric" });

function ScoreBadge({ score }: { score: number }) {
  const b = band(score);
  const ring = b === "strong" ? "from-emerald-400 to-emerald-600 text-emerald-950" : b === "medium" ? "from-amber-300 to-amber-500 text-amber-950" : "from-zinc-500 to-zinc-600 text-zinc-100";
  return (
    <span aria-label={`Score ${score}`} className={`inline-grid h-11 w-11 shrink-0 place-items-center rounded-full bg-gradient-to-br text-sm font-bold tabular-nums shadow ${ring}`}>
      {score}
    </span>
  );
}

/** Five dots, one per strategy family; filled when that family has a fresh signal. */
function FamilyDots({ families }: { families: string[] }) {
  return (
    <span className="flex items-center gap-1" title={families.map((f) => FAMILY_LABEL[f] ?? f).join(", ")}>
      {FAMILIES.map((f) => (
        <span key={f} aria-hidden className={`h-2 w-2 rounded-full ${families.includes(f) ? "bg-emerald-400" : "bg-zinc-700"}`} />
      ))}
      <span className="sr-only">{families.length} of 5 families agree</span>
    </span>
  );
}

function Chip({ on, onClick, children }: { on: boolean; onClick: () => void; children: React.ReactNode }) {
  return (
    <button
      type="button"
      aria-pressed={on}
      onClick={onClick}
      className={`shrink-0 rounded-full border px-3 py-1 text-xs font-medium ${on ? "border-emerald-500/60 bg-emerald-500/15 text-emerald-300" : "border-zinc-800 bg-zinc-900/60 text-zinc-400 hover:text-zinc-200"}`}
    >
      {children}
    </button>
  );
}

/** The stock's own page with its advanced chart, in a new tab. */
const chartHref = (symbol: string) => `/stock/${encodeURIComponent(symbol)}?chart=pro`;

/** Triggered buy signals: a prefilled (still to be confirmed) paper buy with the signal's ATR stop. */
function PaperBuy({ r }: { r: BoardRow }) {
  const { open } = useTicket();
  const qc = useQueryClient();
  return (
    <button
      type="button"
      onClick={() => {
        const equity = Number(qc.getQueryData<Snapshot>(PAPER_KEY)?.funds.equity ?? 1_000_000);
        const sl = Number(r.sl_pct ?? 5);
        open({
          symbol: r.symbol,
          name: r.name,
          side: "buy",
          product: "CNC",
          qty: signalQty(equity, Number(r.close), sl),
          stopPct: String(sl),
          source: "board",
          journalEntryId: r.journal_id ?? undefined,
        });
      }}
      className="shrink-0 rounded-lg bg-emerald-600 px-3 py-1.5 text-xs font-semibold on-accent shadow hover:bg-emerald-500"
    >
      Paper buy
    </button>
  );
}

function RowCard({ r, i, side }: { r: BoardRow; i: number; side: BoardSide }) {
  const [open, setOpen] = useState(false);
  const chg = Number(r.change_pct);
  const triggered = side === "bull" && r.score >= TRIGGER_SCORE;
  return (
    <li className={`min-w-0 rounded-2xl border bg-zinc-950/60 ${triggered ? "border-emerald-500/40 shadow-[0_0_0_1px_rgba(16,185,129,0.15)]" : "border-zinc-800/80"}`}>
      <a href={chartHref(r.symbol)} target="_blank" rel="noopener" aria-label={`Open ${r.symbol} chart`} className="flex w-full items-center gap-3 p-3 text-left hover:bg-zinc-900/40 sm:p-4">
        <span className="w-6 shrink-0 text-center text-xs text-zinc-500">{i + 1}</span>
        <ScoreBadge score={r.score} />
        <span className="min-w-0 flex-1">
          <span className="flex flex-wrap items-baseline gap-x-2">
            <span className="font-semibold">{r.symbol}</span>
            <span className="truncate text-xs text-zinc-500">{r.industry || r.name}</span>
          </span>
          <span className="mt-1 flex flex-wrap items-center gap-x-3 gap-y-1 text-xs text-zinc-400">
            <FamilyDots families={r.families} />
            {r.patterns?.map((p) => (
              <span key={p} className="rounded-full bg-violet-500/15 px-2 py-0.5 text-[10px] font-medium text-violet-300">
                🕯 {p}
              </span>
            ))}
          </span>
        </span>
        <span className="shrink-0 text-right tabular-nums">
          <span className="block text-sm font-medium">₹{money(r.close)}</span>
          <span className={`block text-xs ${chg >= 0 ? "text-emerald-400" : "text-red-400"}`}>
            {chg >= 0 ? "+" : ""}
            {money(chg)}%
          </span>
        </span>
        <span className="shrink-0 text-xs text-sky-400" aria-hidden>
          ↗
        </span>
      </a>
      {triggered && (
        <div className="flex items-center justify-between gap-3 border-t border-emerald-500/20 bg-emerald-500/5 px-3 py-2 sm:px-4">
          <span className="text-xs text-emerald-300">
            Triggered · stop {r.sl_pct ? `${Number(r.sl_pct).toFixed(1)}%` : "ATR"} · you confirm before it is placed
          </span>
          <PaperBuy r={r} />
        </div>
      )}
      <button type="button" onClick={() => setOpen(!open)} aria-expanded={open} className="flex w-full items-center justify-between border-t border-zinc-800/70 px-3 py-2 text-xs text-zinc-400 hover:text-zinc-200 sm:px-4">
        <span>
          {r.hits.length} {side === "bull" ? "buy" : "sell"} signal{r.hits.length === 1 ? "" : "s"}: why
        </span>
        <span className={`transition-transform ${open ? "rotate-180" : ""}`}>▾</span>
      </button>
      {open && (
        <ul className="space-y-1.5 px-3 pb-3 sm:px-4">
          {r.hits.map((h) => (
            <li key={h.strategy_id} className="flex flex-wrap items-start justify-between gap-x-3 gap-y-0.5 rounded-lg bg-zinc-900/50 px-3 py-2 text-xs">
              <span className="min-w-0">
                <span className="font-medium text-zinc-200">{h.name}</span>{" "}
                <span className="text-zinc-500">
                  · {FAMILY_LABEL[h.family] ?? h.family} · {side === "bull" ? "buy" : "sell"} signal {ageLabel(h.age)}
                </span>
                <span className="block text-zinc-400">On {r.symbol}: {provenLabel(h)}</span>
              </span>
              <a href={`/backtest?strategy=${h.strategy_id}&symbol=${r.symbol}&period=max&train=1&run=1`} target="_blank" rel="noopener" className="shrink-0 text-sky-400 hover:underline">
                Backtest ↗
              </a>
            </li>
          ))}
        </ul>
      )}
    </li>
  );
}

function Board() {
  const [side, setSide] = useState<BoardSide>("bull");
  const [day, setDay] = useState<string | undefined>(undefined);
  const [f, setF] = useState<BoardFilters>(DEFAULT_BOARD_FILTERS);
  const q = useQuery({ queryKey: ["board", side, day], queryFn: () => endpoints.board(side, day) });
  const set = (p: Partial<BoardFilters>) => setF({ ...f, ...p });
  const data = q.data;
  const shown = data ? filterBoard(data.rows, f) : [];
  const strong = data ? data.rows.filter((r) => r.score >= 70).length : 0;

  return (
    <Page>
      <div className="mb-4 flex flex-wrap items-end justify-between gap-3">
        <div>
          <h1 className="flex items-center gap-2 text-2xl font-semibold">
            Signal Board <Info term="boardScore" label="Signal Board score" />
          </h1>
          <p className="text-sm text-zinc-500">Fresh strategy signals across the Nifty 500, scored 0-100. Built every evening after the market closes.</p>
        </div>
        {data && data.days.length > 0 && (
          <label className="text-xs text-zinc-400">
            <span className="mr-2">Board of</span>
            <select aria-label="Board day" value={data.day ?? ""} onChange={(e) => setDay(e.target.value)} className="rounded-lg border border-zinc-800 bg-zinc-900/60 px-2.5 py-1.5 text-sm text-zinc-100">
              {data.days.map((d) => (
                <option key={d} value={d}>
                  {dayLabel(d)}
                </option>
              ))}
            </select>
          </label>
        )}
      </div>

      <div role="tablist" aria-label="Board side" className="mb-4 grid grid-cols-2 gap-2 sm:inline-grid sm:w-auto">
        {(
          [
            ["bull", "▲ Buy signals", "border-emerald-500/60 bg-emerald-500/10 text-emerald-300"],
            ["bear", "▼ Sell signals", "border-red-500/60 bg-red-500/10 text-red-300"],
          ] as const
        ).map(([v, label, on]) => (
          <button key={v} role="tab" aria-selected={side === v} onClick={() => setSide(v)} className={`rounded-xl border px-4 py-2 text-sm font-medium ${side === v ? on : "border-zinc-800 text-zinc-400 hover:text-zinc-200"}`}>
            {label}
          </button>
        ))}
      </div>

      {q.isLoading && <Spinner />}
      {q.error && <p className="text-sm text-red-400">{(q.error as Error).message}</p>}
      {data && data.day === null && (
        <Card>
          <p className="py-8 text-center text-sm text-zinc-500">The first board appears after the evening scan. It reads the stored candles of every Nifty 500 stock after the daily update.</p>
        </Card>
      )}

      {data && data.day && (
        <>
          <div className="mb-4 grid grid-cols-3 gap-2 sm:gap-3">
            {[
              ["Scanned", String(data.stocks), `candles up to ${dayLabel(data.day)}`],
              [side === "bull" ? "Net buy evidence" : "Net sell evidence", String(data.rows.length), "fresh signals, after the other side"],
              ["Score 70+", String(strong), "strong, rare"],
            ].map(([k, v, sub]) => (
              <div key={k} className="min-w-0 rounded-2xl border border-zinc-800/80 bg-zinc-950/60 p-3 sm:p-4">
                <div className="truncate text-[11px] uppercase tracking-wide text-zinc-500">{k}</div>
                <div className="mt-1 text-xl font-semibold tabular-nums">{v}</div>
                <div className="truncate text-[11px] text-zinc-500">{sub}</div>
              </div>
            ))}
          </div>

          <Card className="mb-4">
            <div className="space-y-2.5">
              <div className="flex flex-wrap items-center gap-1.5">
                <span className="w-20 text-[11px] uppercase tracking-wide text-zinc-500">Score</span>
                {MIN_SCORES.map((m) => (
                  <Chip key={m} on={f.minScore === m} onClick={() => set({ minScore: m })}>
                    {m ? `${m}+` : "Any"}
                  </Chip>
                ))}
              </div>
              <div className="flex flex-wrap items-center gap-1.5">
                <span className="w-20 text-[11px] uppercase tracking-wide text-zinc-500">Index</span>
                {INDEX_CHOICES.map(([v, label]) => (
                  <Chip key={v} on={f.index === v} onClick={() => set({ index: v })}>
                    {label}
                  </Chip>
                ))}
              </div>
              <div className="flex flex-wrap items-center gap-1.5">
                <span className="w-20 text-[11px] uppercase tracking-wide text-zinc-500">Family</span>
                <Chip on={f.family === "all"} onClick={() => set({ family: "all" })}>
                  All
                </Chip>
                {FAMILIES.map((x) => (
                  <Chip key={x} on={f.family === x} onClick={() => set({ family: f.family === x ? "all" : x })}>
                    {FAMILY_LABEL[x]}
                  </Chip>
                ))}
              </div>
              <div className="flex flex-wrap gap-2 pt-1">
                <input value={f.text} onChange={(e) => set({ text: e.target.value })} placeholder="Search stock" aria-label="Search stock" className="w-full min-w-0 rounded-lg border border-zinc-800 bg-zinc-900/60 px-2.5 py-1.5 text-sm outline-none focus:border-emerald-500 sm:w-56" />
                <select aria-label="Sector" value={f.industry} onChange={(e) => set({ industry: e.target.value })} className="w-full rounded-lg border border-zinc-800 bg-zinc-900/60 px-2.5 py-1.5 text-sm sm:w-56">
                  <option value="all">All sectors</option>
                  {industries(data.rows).map((x) => (
                    <option key={x} value={x}>
                      {x}
                    </option>
                  ))}
                </select>
              </div>
            </div>
          </Card>

          {!shown.length && <p className="rounded-2xl border border-dashed border-zinc-800 py-10 text-center text-sm text-zinc-500">No stock matches.</p>}
          <ul className="grid grid-cols-1 items-start gap-2 lg:grid-cols-2" aria-label="Board">
            {shown.map((r, i) => (
              <RowCard key={r.symbol} r={r} i={i} side={side} />
            ))}
          </ul>

          <p className="mt-4 text-xs text-zinc-500">
            A signal is a rule that fired in the last 5 candles, not a forecast. Records are each strategy&apos;s backtest on that stock over its stored history (after charges and slippage; past
            results only). Paper trading only; nothing here is advice. Score version {data.score_version}.
          </p>
        </>
      )}
    </Page>
  );
}
