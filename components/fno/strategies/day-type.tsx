"use client";

import { shortRupees } from "@/lib/format";
import { dayTypeRows, fmtR, type DayTypeRow, type StrategyCard } from "@/lib/fno/strategies";

const tone = (v: string | number) => (Number(v) > 0 ? "text-f-up" : Number(v) < 0 ? "text-f-dn" : "text-f-mu");
const money = (v: string) => `${Number(v) >= 0 ? "+" : ""}${shortRupees(Number(v))}`;

function Rule({ r }: { r: DayTypeRow }) {
  if (r.empty) return <span className="rounded bg-f-pn2 px-1.5 py-0.5 text-[10px] font-semibold text-f-z">No trades</span>;
  return r.part?.passed ? (
    <span className="rounded bg-f-up/15 px-1.5 py-0.5 text-[10px] font-bold text-f-up">✓ Passes</span>
  ) : (
    <span className="rounded bg-f-pn2 px-1.5 py-0.5 text-[10px] font-semibold text-f-z">✕ Fails</span>
  );
}

/** The strategy's trades split by the day type at the moment of the call (with / against the
 * day's trend, range day, before 09:30), each judged by the pass rule. */
export function ByDayType({ c, desktop }: { c: StrategyCard; desktop: boolean }) {
  if (!c.by_trend) return null;
  const rows = dayTypeRows(c);
  const head = <p className="text-[10px] uppercase tracking-wide text-f-z">By day type</p>;
  if (desktop)
    return (
      <div className="mt-3 rounded-lg border border-f-ln p-2.5" data-testid="by-day-type">
        {head}
        <table className="mt-1 w-full text-xs">
          <thead className="text-f-z">
            <tr>
              <th className="py-1 text-left font-semibold">Day type when the call came</th>
              <th className="py-1 text-right font-semibold">2021–24</th>
              <th className="py-1 text-right font-semibold">Test trades</th>
              <th className="py-1 text-right font-semibold">Test</th>
              <th className="py-1 text-right font-semibold">Test P&amp;L</th>
              <th className="py-1 text-right font-semibold">Rule</th>
            </tr>
          </thead>
          <tbody className="font-fmono tabular-nums">
            {rows.map((r) => (
              <tr key={r.key} className="border-t border-f-ln">
                <td className="py-1.5 font-sans">{r.label}</td>
                <td className={`text-right ${r.empty ? "text-f-z" : tone(r.part?.train.avg_r ?? 0)}`}>
                  {r.empty || !r.part ? "—" : fmtR(r.part.train.avg_r)}
                </td>
                <td className="text-right">{r.part?.test.trades ?? 0}</td>
                <td className={`text-right ${r.empty ? "text-f-z" : tone(r.part?.test.avg_r ?? 0)}`}>
                  {r.empty || !r.part ? "—" : fmtR(r.part.test.avg_r)}
                </td>
                <td className={`text-right ${r.empty ? "text-f-z" : tone(r.part?.test.pnl ?? 0)}`}>
                  {r.empty || !r.part ? "—" : money(r.part.test.pnl)}
                </td>
                <td className="text-right font-sans">
                  <Rule r={r} />
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    );
  return (
    <div className="mt-4" data-testid="by-day-type">
      {head}
      <p className="text-[11px] text-f-z">Day type at the moment the call came</p>
      {rows.map((r) => (
        <div key={r.key} className="border-t border-f-ln py-2 first-of-type:mt-1">
          <div className="flex items-center justify-between gap-2 text-sm">
            <span className="font-semibold">{r.label}</span>
            <Rule r={r} />
          </div>
          {!r.empty && r.part && (
            <div className="mt-1 grid grid-cols-[1fr_1.3fr_1fr] gap-2 font-fmono tabular-nums">
              <p>
                <span className="block font-sans text-[9px] uppercase tracking-wide text-f-z">2021–24</span>
                <span className={tone(r.part.train.avg_r)}>{fmtR(r.part.train.avg_r)}</span>
              </p>
              <p>
                <span className="block font-sans text-[9px] uppercase tracking-wide text-f-z">Test · {r.part.test.trades} trades</span>
                <span className={tone(r.part.test.avg_r)}>{fmtR(r.part.test.avg_r)}</span>
              </p>
              <p className="text-right">
                <span className="block font-sans text-[9px] uppercase tracking-wide text-f-z">Test P&amp;L</span>
                <span className={tone(r.part.test.pnl)}>{money(r.part.test.pnl)}</span>
              </p>
            </div>
          )}
        </div>
      ))}
    </div>
  );
}
