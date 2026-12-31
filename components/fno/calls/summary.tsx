import { Pnl, rupees } from "@/components/fno/calls/bits";
import type { Summary as Sum } from "@/lib/fno/calls";

/** Green and red parts in the share of won and lost. */
export function WinBar({ won, lost, className = "h-1.5" }: { won: number; lost: number; className?: string }) {
  return (
    <span className={`flex gap-[3px] ${className}`} aria-hidden>
      {won > 0 && <i className="min-w-1 rounded-sm bg-f-up" style={{ flex: won }} />}
      {lost > 0 && <i className="min-w-1 rounded-sm bg-f-dn" style={{ flex: lost }} />}
    </span>
  );
}

/** P&L, win rate and money per trade. `wide`: side by side (the desktop's Today). `wallet`: the
 * paper wallet's own money, shown even before the first trade closes. */
export function Summary({ s, label, wide = false, wallet }: { s: Sum; label: string; wide?: boolean; wallet?: { now: number; inTrades: number } }) {
  if (s.closed === 0 && !wallet) return null;
  const facts: [string, React.ReactNode][] = [
    ...(wallet
      ? ([
          ["Wallet now", rupees(wallet.now)],
          ["In trades now", rupees(wallet.inTrades)],
        ] as [string, React.ReactNode][])
      : ([
          ["Avg money per trade", rupees(s.avgMoney)],
          ["Most used at once", rupees(s.most)],
        ] as [string, React.ReactNode][])),
    ["Avg profit", <Pnl key="p" v={s.avgProfit} />],
    ["Avg loss", <Pnl key="l" v={s.avgLoss} />],
  ];
  if (s.closed === 0) facts.length = 2; // nothing closed yet: only the wallet's money
  return (
    <div data-testid="calls-sum">
      <div className={wide ? "grid gap-x-9 gap-y-3 @min-[560px]:grid-cols-[auto_minmax(0,1fr)] @min-[560px]:items-end" : "grid gap-3"}>
        <div>
          <p className="text-xs text-f-z">{label}</p>
          <p className="text-[30px] font-bold leading-tight tracking-tight tabular-nums">
            <Pnl v={s.pnl} />
          </p>
        </div>
        <div>
          <p className="mb-1.5 flex justify-between gap-2 text-xs font-semibold">
            <span className="text-f-up">{s.won} won</span>
            <span className="font-medium text-f-z">{s.winRate}% win rate</span>
            <span className="text-f-dn">{s.lost} lost</span>
          </p>
          <WinBar won={s.won} lost={s.lost} />
        </div>
      </div>
      <dl className={`mb-5 mt-3.5 grid grid-cols-2 gap-x-5 gap-y-3 border-t border-f-ln pt-3.5 ${wide ? "@min-[560px]:grid-cols-[repeat(4,auto)] @min-[560px]:justify-between" : ""}`}>
        {facts.map(([k, v]) => (
          <div key={k}>
            <dt className="whitespace-nowrap text-xs text-f-z">{k}</dt>
            <dd className="text-[15px] font-semibold tabular-nums">{v}</dd>
          </div>
        ))}
      </dl>
    </div>
  );
}
