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
];

export function isActive(pathname: string, href: string): boolean {
  if (href === "/") return pathname === "/";
  return pathname === href || pathname.startsWith(`${href}/`);
}
