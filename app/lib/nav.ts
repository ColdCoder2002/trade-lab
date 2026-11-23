export type NavItem = {
  href: string;
  label: string;
  /** Phase that ships it; set while the page is not built yet. */
  soon?: string;
};

export const NAV_ITEMS: readonly NavItem[] = [
  { href: "/", label: "Home" },
  { href: "/chart", label: "Charts" },
  { href: "/watchlist", label: "Watchlist", soon: "Phase 1" },
  { href: "/backtest", label: "Backtest", soon: "Phase 2" },
  { href: "/paper", label: "Paper", soon: "Phase 3" },
];

export function isActive(pathname: string, href: string): boolean {
  if (href === "/") return pathname === "/";
  return pathname === href || pathname.startsWith(`${href}/`);
}
