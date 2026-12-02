"use client";

import { motion } from "motion/react";
import Link from "next/link";
import { usePathname } from "next/navigation";

import { isActive } from "@/lib/nav";
import { useSession } from "@/components/auth/session";
import { useSearch } from "@/components/layout/search-palette";

const TABS = [
  { href: "/", label: "Markets", icon: "M3 17l5-5 4 4 8-8M14 8h6v6" },
  { href: "/backtest", label: "Backtest", icon: "M3 12a9 9 0 1 0 3-6.7M3 4v5h5M12 7v5l3 2" },
  { href: "/watchlist", label: "Watchlist", icon: "M12 17.3l-6.2 3.7 1.6-7L2 9.2l7.1-.6L12 2l2.9 6.6 7.1.6-5.4 4.8 1.6 7z" },
  { href: "/paper", label: "Paper", icon: "M3 7h18v12H3zM16 13h2M3 10h18M7 4h10" },
];

function Icon({ d }: { d: string }) {
  return (
    <svg viewBox="0 0 24 24" className="h-5 w-5" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinejoin="round" strokeLinecap="round">
      <path d={d} />
    </svg>
  );
}

/** App-style bottom tabs on phones: Markets, Backtest, Search (middle), Watchlist, Paper. */
export function MobileTabBar() {
  const pathname = usePathname();
  const { state } = useSession();
  const { open } = useSearch();
  if (state.kind !== "user" || pathname.startsWith("/fno")) return null;
  const tab = (t: (typeof TABS)[number]) => {
    const active = isActive(pathname, t.href);
    return (
      <Link
        key={t.href}
        href={t.href}
        aria-current={active ? "page" : undefined}
        className={`relative flex flex-col items-center gap-0.5 py-2 text-[11px] ${active ? "text-emerald-400" : "text-zinc-500"}`}
      >
        {active && (
          <motion.span layoutId="tab-dot" className="absolute top-0 h-0.5 w-8 rounded-full bg-emerald-400" />
        )}
        <Icon d={t.icon} />
        {t.label}
      </Link>
    );
  };
  return (
    <nav
      aria-label="Bottom navigation"
      className="fixed inset-x-0 bottom-0 z-50 border-t border-zinc-800 bg-zinc-950/90 pb-[env(safe-area-inset-bottom)] backdrop-blur-xl md:hidden"
    >
      <div className="isolate grid grid-cols-5">
        {TABS.slice(0, 2).map(tab)}
        <button onClick={open} className="flex flex-col items-center gap-0.5 py-2 text-[11px] text-zinc-500">
          <Icon d="M11 18a7 7 0 1 1 0-14 7 7 0 0 1 0 14zM20 20l-3.5-3.5" />
          Search
        </button>
        {TABS.slice(2).map(tab)}
      </div>
    </nav>
  );
}
