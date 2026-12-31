import { useSim } from "@/components/fno/sim/sim-context";
import { capitalUsed } from "@/lib/fno/book";
import type { FnoPosition } from "@/lib/fno/paper";

/** Bought by the auto switch. */
export function AutoTag({ p }: { p: FnoPosition }) {
  if (!p.auto || !p.qty) return null;
  return (
    <span className="flex-none rounded px-1.5 py-px text-[10px] font-bold text-f-up ring-1 ring-inset ring-f-up/60" data-testid="auto-tag">
      Auto
    </span>
  );
}

/** The strategy an open position was bought for (or "Bought by you") and the money in it. */
export function BoughtBy({ p, className = "" }: { p: FnoPosition; className?: string }) {
  const sim = useSim() !== null;
  if (sim || !p.qty) return null;
  const who = p.strategy || (p.qty > 0 ? "Bought by you" : "Sold by you");
  return (
    <span className={`flex gap-1 text-f-mu ${className}`} data-testid="bought-by">
      <span className="truncate">{who}</span>
      {p.qty > 0 && <span className="flex-none tabular-nums text-f-z">· ₹{Math.round(capitalUsed(p.avg, p.qty)).toLocaleString("en-IN")} used</span>}
    </span>
  );
}
