"use client";

/** Every appearance of the pattern(s): a table on wider screens, one card each on a phone.
 * Also the one-line strip under the chart for the picked appearance. */

import { useState } from "react";

import { ChecksChip } from "@/components/patterns/checks-chip";

import { checkGroups, tone, word } from "@/lib/patterns/confirm";
import { date, moveTone, notTakenReason, pct } from "@/lib/patterns/format";
import type { CheckLimits, Occurrence, PatternInfo, PatternResult, PatternTrade } from "@/lib/patterns/types";
import { OUTCOME_LABEL, SIDE_COLOR } from "@/lib/patterns/view";

const money = (v: number | null | undefined) => (v === null || v === undefined ? "—" : v.toFixed(2));

function move(o: Occurrence) {
  return o.after === null ? "—" : `${o.after > 0 ? "▲" : o.after < 0 ? "▼" : ""} ${pct(o.after)}`;
}

function Result({ t }: { t: PatternTrade | null }) {
  if (!t) return <span className="text-xs text-zinc-600">—</span>;
  const cls = t.outcome === "target" ? "bg-emerald-500/15 text-emerald-300" : t.outcome === "stop" ? "bg-rose-500/15 text-rose-300" : "bg-sky-500/15 text-sky-300";
  return (
    <span className={`whitespace-nowrap rounded-full px-2 py-0.5 text-[11px] ${cls}`}>
      {t.outcome === "target" ? "Target" : t.outcome === "stop" ? "Stop-loss" : "Open"} {pct(t.ret)}
    </span>
  );
}

function Conf({ o, r, name }: { o: Occurrence; r: PatternResult; name: string }) {
  return <ChecksChip checks={o.checks} side={o.side} name={name} formed={date(o.end_t)} limits={r.limits} />;
}

function TradeCell({ o, min }: { o: Occurrence; min?: number }) {
  return o.trade ? <span className="text-emerald-300">Taken</span> : <span className="text-zinc-400">Not taken · {notTakenReason(o, min)}</span>;
}

/** Wide table: "Not taken" with its reason on a second line, so the column stays narrow. */
function TradeCellWide({ o, min }: { o: Occurrence; min?: number }) {
  if (o.trade) return <span className="whitespace-nowrap text-emerald-300">Taken</span>;
  return (
    <span className="block leading-tight text-zinc-400">
      Not taken
      <span className="block text-[11px] text-zinc-500">{notTakenReason(o, min)}</span>
    </span>
  );
}

const CHECK_TEXT: Record<string, string> = { hi: "text-emerald-400", mid: "text-amber-300", lo: "text-zinc-400" };
const SHORT: Record<string, string> = { "Candle size": "Candle", "RSI (14)": "RSI", "Nifty 50": "Nifty" };

/** The 7 confirmations in one wrapping line under the chart. */
function CheckLine({ o, limits }: { o: Occurrence; limits?: CheckLimits }) {
  const c = o.checks;
  if (!c) return <span className="text-zinc-500">Confirmations: not measured</span>;
  const rows = checkGroups(c, o.side, limits).flatMap((g) => g.rows);
  return (
    <span className="flex flex-wrap items-center gap-x-3 gap-y-1" data-testid="picked-checks">
      <span className={`font-semibold ${CHECK_TEXT[tone(c.n)]}`}>
        {word(c.n)} · {c.n}/7
      </span>
      {rows.map((row) => (
        <span key={row.name} className="whitespace-nowrap" title={`need ${row.need}`}>
          <span className={row.ok === null ? "text-zinc-500" : row.ok ? "text-emerald-400" : "text-rose-400"}>{row.ok === null ? "–" : row.ok ? "✓" : "✗"}</span> <span className="text-zinc-400">{SHORT[row.name] ?? row.name}</span> <span className={row.ok === false ? "text-rose-300" : row.ok === null ? "text-zinc-500" : "text-zinc-200"}>{row.value}</span>
        </span>
      ))}
    </span>
  );
}

export function PickedStrip({ o, info, min, limits }: { o: Occurrence; info: Map<string, PatternInfo>; min?: number; limits?: CheckLimits }) {
  const t = o.trade;
  return (
    <div className="flex flex-wrap items-center gap-x-4 gap-y-1 border-t border-zinc-800/80 px-4 py-2.5 text-xs" data-testid="picked">
      <span className="font-semibold" style={{ color: SIDE_COLOR[o.side] }}>
        {info.get(o.pattern)?.name ?? o.pattern} · {date(o.end_t)}
      </span>
      <span className={moveTone(o.side, o.after)}>Next 10 days: {o.after === null ? "—" : `${o.after > 0 ? "went up" : o.after < 0 ? "went down" : "flat"} ${pct(o.after)}`}</span>
      {t ? (
        <>
          <span className="text-zinc-300">
            Entry ₹{money(t.entry)} · SL ₹{money(t.stop)} · Target ₹{money(t.target)}
          </span>
          <span className={t.outcome === "target" ? "text-emerald-400" : t.outcome === "stop" ? "text-rose-400" : "text-sky-300"}>
            {OUTCOME_LABEL[t.outcome]}
            {t.outcome !== "open" ? ` on ${date(t.exit_t)}` : ""} · {pct(t.ret)} · {t.days} days
          </span>
        </>
      ) : (
        <span className="text-zinc-400">Trade not taken: {notTakenReason(o, min)}</span>
      )}
      <span className="basis-full border-t border-zinc-800/80 pt-2">
        <CheckLine o={o} limits={limits} />
      </span>
    </div>
  );
}

export function Occurrences({ r, info, focus, picked, onPick }: { r: PatternResult; info: Map<string, PatternInfo>; focus: string | null; picked: Occurrence | null; onPick: (o: Occurrence) => void }) {
  const [all, setAll] = useState(false);
  const rows = r.occurrences.filter((o) => !focus || o.pattern === focus).slice().reverse();
  const shown = all ? rows : rows.slice(0, 25);
  const name = (o: Occurrence) => info.get(o.pattern)?.name ?? o.pattern;
  const min = r.min_target_pct;
  return (
    <section className="overflow-hidden rounded-3xl border border-zinc-800 bg-zinc-950/70" aria-label="Every appearance">
      <div className="flex items-center justify-between gap-3 px-4 py-3">
        <h2 className="text-sm font-semibold">Every time it formed ({rows.length})</h2>
        <span className="text-right text-[11px] text-zinc-500">Tap a row to see it on the chart</span>
      </div>

      <div className="hidden overflow-x-auto sm:block">
        <table className="w-full text-sm">
          <thead className="text-[10px] uppercase tracking-wide text-zinc-500">
            <tr className="border-y border-zinc-800/80">
              <th className="px-3 py-2 text-left font-medium">Formed</th>
              {!focus && <th className="px-2 py-2 text-left font-medium">Pattern</th>}
              <th className="px-2 py-2 text-left font-medium">Checks</th>
              <th className="whitespace-nowrap px-2 py-2 text-right font-medium">Next 10D</th>
              <th className="px-2 py-2 text-left font-medium">Trade</th>
              <th className="px-2 py-2 text-right font-medium">Entry</th>
              <th className="px-2 py-2 text-right font-medium">SL</th>
              <th className="px-2 py-2 text-right font-medium">Target</th>
              <th className="px-2 py-2 text-right font-medium">Exit</th>
              <th className="px-3 py-2 text-right font-medium">Result</th>
            </tr>
          </thead>
          <tbody>
            {shown.map((o) => {
              const t = o.trade;
              return (
                <tr key={`${o.pattern}-${o.end_t}`} onClick={() => onPick(o)} className={`cursor-pointer border-b border-zinc-900 ${picked === o ? "bg-amber-500/10" : "hover:bg-zinc-900/60"}`}>
                  <td className="whitespace-nowrap px-3 py-2 tabular-nums text-zinc-300">{date(o.end_t)}</td>
                  {!focus && (
                    <td className="whitespace-nowrap px-2 py-2">
                      <span className="flex items-center gap-1.5">
                        <span className="h-1.5 w-1.5 rounded-full" style={{ background: SIDE_COLOR[o.side] }} />
                        {name(o)}
                      </span>
                    </td>
                  )}
                  <td className="px-2 py-2">
                    <Conf o={o} r={r} name={name(o)} />
                  </td>
                  <td className={`whitespace-nowrap px-2 py-2 text-right tabular-nums ${moveTone(o.side, o.after)}`}>{move(o)}</td>
                  <td className="w-[130px] max-w-[140px] px-2 py-2 text-xs">
                    <TradeCellWide o={o} min={min} />
                  </td>
                  <td className="whitespace-nowrap px-2 py-2 text-right text-xs tabular-nums text-zinc-300">{money(t?.entry)}</td>
                  <td className="whitespace-nowrap px-2 py-2 text-right text-xs tabular-nums text-zinc-400">{money(t?.stop)}</td>
                  <td className="whitespace-nowrap px-2 py-2 text-right text-xs tabular-nums text-zinc-400">{money(t?.target)}</td>
                  <td className="whitespace-nowrap px-2 py-2 text-right text-xs tabular-nums text-zinc-400">
                    {t ? (
                      t.outcome === "open" ? (
                        "open"
                      ) : (
                        <span className="leading-tight">
                          {money(t.exit)}
                          <span className="block text-[10.5px] text-zinc-500">{date(t.exit_t)}</span>
                        </span>
                      )
                    ) : (
                      "—"
                    )}
                  </td>
                  <td className="whitespace-nowrap px-3 py-2 text-right">
                    <Result t={t} />
                  </td>
                </tr>
              );
            })}
          </tbody>
        </table>
      </div>

      <ul className="divide-y divide-zinc-800/80 border-t border-zinc-800/80 sm:hidden" aria-label="Appearances">
        {shown.map((o) => {
          const t = o.trade;
          return (
            <li key={`${o.pattern}-${o.end_t}`}>
              <div
                role="button"
                tabIndex={0}
                onClick={() => onPick(o)}
                onKeyDown={(e) => {
                  if (e.key === "Enter" || e.key === " ") {
                    e.preventDefault();
                    onPick(o);
                  }
                }}
                className={`w-full cursor-pointer space-y-1.5 px-4 py-3 text-left ${picked === o ? "bg-amber-500/10" : ""}`}
              >
                <span className="flex items-baseline justify-between gap-3">
                  <span className="flex items-center gap-2 whitespace-nowrap text-sm font-medium text-zinc-200">
                    {date(o.end_t)}
                    <Conf o={o} r={r} name={name(o)} />
                  </span>
                  <span className={`whitespace-nowrap text-sm tabular-nums ${moveTone(o.side, o.after)}`}>{move(o)}</span>
                </span>
                {!focus && (
                  <span className="flex items-center gap-1.5 text-sm">
                    <span className="h-1.5 w-1.5 rounded-full" style={{ background: SIDE_COLOR[o.side] }} />
                    {name(o)}
                  </span>
                )}
                {t ? (
                  <>
                    <span className="block text-xs tabular-nums text-zinc-400">
                      Entry {money(t.entry)} · SL {money(t.stop)} · Target {money(t.target)}
                    </span>
                    <span className="flex items-center justify-between gap-3 text-xs text-zinc-400">
                      <span className="tabular-nums">{t.outcome === "open" ? "Still running" : `Exit ${money(t.exit)} · ${date(t.exit_t)}`}</span>
                      <Result t={t} />
                    </span>
                  </>
                ) : (
                  <span className="block text-xs">
                    <TradeCell o={o} min={min} />
                  </span>
                )}
              </div>
            </li>
          );
        })}
      </ul>

      {rows.length > 25 && (
        <button type="button" onClick={() => setAll(!all)} className="w-full border-t border-zinc-800 py-2 text-xs text-emerald-300 hover:bg-zinc-900">
          {all ? "Show fewer" : `Show all ${rows.length}`}
        </button>
      )}
    </section>
  );
}
