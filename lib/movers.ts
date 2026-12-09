/** Market movers: universes, tabs and sorting for the home card and the "see all" page. Pure. */

export type Universe = "large" | "mid" | "small" | "nifty100" | "nifty500";
export type Mover = { symbol: string; name: string; industry: string; token: string; ltp: string; prev_close: string; change: string; change_pct: string; volume: number; high52: string | null; low52: string | null };
export type Movers = { universe: Universe; rows: Mover[]; time_ist: string };
export type MoverTab = "gainers" | "losers" | "volume" | "high52" | "low52";

export const UNIVERSES: { id: Universe; label: string }[] = [
  { id: "large", label: "Large cap" },
  { id: "mid", label: "Mid cap" },
  { id: "small", label: "Small cap" },
  { id: "nifty100", label: "Nifty 100" },
  { id: "nifty500", label: "Nifty 500" },
];

export const TABS: { id: MoverTab; label: string }[] = [
  { id: "gainers", label: "Top gainers" },
  { id: "losers", label: "Top losers" },
  { id: "volume", label: "Top by volume" },
  { id: "high52", label: "52W high" },
  { id: "low52", label: "52W low" },
];

export const universeLabel = (u: Universe) => UNIVERSES.find((x) => x.id === u)?.label ?? u;
export const isUniverse = (v: string | null): v is Universe => UNIVERSES.some((x) => x.id === v);
export const isTab = (v: string | null): v is MoverTab => TABS.some((x) => x.id === v);

/** Within 1% of the 52-week high (low) counts as "at" it. */
const near = (a: number, b: number) => b > 0 && Math.abs(a - b) / b <= 0.01;

/** The rows a tab shows, best first. */
export function pick(rows: Mover[], tab: MoverTab): Mover[] {
  const pct = (m: Mover) => Number(m.change_pct);
  switch (tab) {
    case "gainers":
      return rows.filter((m) => pct(m) > 0).sort((a, b) => pct(b) - pct(a));
    case "losers":
      return rows.filter((m) => pct(m) < 0).sort((a, b) => pct(a) - pct(b));
    case "volume":
      return rows.filter((m) => m.volume > 0).sort((a, b) => b.volume - a.volume);
    case "high52":
      return rows.filter((m) => m.high52 !== null && near(Number(m.ltp), Number(m.high52))).sort((a, b) => pct(b) - pct(a));
    case "low52":
      return rows.filter((m) => m.low52 !== null && near(Number(m.ltp), Number(m.low52))).sort((a, b) => pct(a) - pct(b));
  }
}

/** 12345678 -> "1,23,45,678". */
export const volume = (v: number) => v.toLocaleString("en-IN");
