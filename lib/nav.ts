export type NavItem = {
  href: string;
  label: string;
  /** Page not built yet. */
  soon?: boolean;
};

export const NAV_ITEMS: readonly NavItem[] = [
  { href: "/", label: "Markets" },
  { href: "/sectors", label: "Sectors" },
  { href: "/watchlist", label: "Watchlist" },
  { href: "/board", label: "Signals" },
  { href: "/journal", label: "Journal" },
  { href: "/backtest", label: "Backtest" },
  { href: "/paper", label: "Paper" },
  { href: "/fno", label: "F&O" },
  { href: "/daily", label: "Daily" },
];

export type MoreItem = NavItem & {
  /** Only on tablets, where there is no bottom bar. */
  tabletOnly?: boolean;
};

/** Phone and tablet "More" sheet: the pages the bottom bar does not hold. */
export const MORE_ITEMS: readonly MoreItem[] = [
  { href: "/", label: "Markets", tabletOnly: true },
  { href: "/daily", label: "Daily" },
  { href: "/sectors", label: "Sectors" },
  { href: "/board", label: "Signals" },
  { href: "/journal", label: "Journal" },
  { href: "/patterns", label: "Candle patterns" },
  { href: "/backtest/patterns", label: "Candle backtest" },
  { href: "/backtest", label: "Backtest", tabletOnly: true },
  { href: "/watchlist", label: "Watchlist", tabletOnly: true },
  { href: "/paper", label: "Paper", tabletOnly: true },
  { href: "/fno", label: "F&O", tabletOnly: true },
  { href: "/system", label: "System" },
];

export function isActive(pathname: string, href: string): boolean {
  if (href === "/") return pathname === "/";
  return pathname === href || pathname.startsWith(`${href}/`);
}
