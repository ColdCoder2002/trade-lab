"use client";

import { motion } from "motion/react";
import Link from "next/link";
import { usePathname } from "next/navigation";

import { isActive } from "@/lib/nav";
import { useSession } from "@/components/auth/session";
import { NavIcon } from "@/components/layout/nav-icons";

const TABS = [
  { href: "/", label: "Markets" },
  { href: "/backtest", label: "Backtest" },
  { href: "/fno", label: "F&O" },
  { href: "/watchlist", label: "Watchlist" },
  { href: "/paper", label: "Paper" },
];

/** Phone bottom bar: Markets, Backtest, F&O (raised, middle), Watchlist, Paper. */
export function MobileTabBar() {
  const pathname = usePathname();
  const { state } = useSession();
  if (state.kind !== "user" || pathname.startsWith("/fno")) return null;
  return (
    <nav
      aria-label="Bottom navigation"
      className="fixed inset-x-0 bottom-0 z-50 border-t border-ink-line bg-ink-bg/95 pb-[env(safe-area-inset-bottom)] font-plex backdrop-blur-md md:hidden"
    >
      <div className="grid grid-cols-5">
        {TABS.map((t) => {
          if (t.href === "/fno")
            return (
              <Link key={t.href} href={t.href} className="-mt-6 flex flex-col items-center gap-0.5 pb-2 text-[10.5px] text-ink-muted">
                <motion.span
                  whileTap={{ scale: 0.9 }}
                  className="grid h-[52px] w-[52px] place-items-center rounded-full border-4 border-ink-bg bg-ink-text text-ink-on"
                >
                  <NavIcon name="/fno" className="h-6 w-6" />
                </motion.span>
                {t.label}
              </Link>
            );
          const active = isActive(pathname, t.href);
          return (
            <Link
              key={t.href}
              href={t.href}
              aria-current={active ? "page" : undefined}
              className={`relative flex flex-col items-center gap-0.5 py-2 text-[10.5px] ${active ? "text-ink-text" : "text-ink-faint"}`}
            >
              {active && <motion.span layoutId="tab-dot" className="absolute top-0 h-0.5 w-7 rounded-full bg-ink-text" />}
              <NavIcon name={t.href} className="h-[22px] w-[22px]" />
              {t.label}
            </Link>
          );
        })}
      </div>
    </nav>
  );
}
