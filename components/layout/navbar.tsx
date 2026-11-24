"use client";

import { AnimatePresence, motion } from "motion/react";
import Link from "next/link";
import { usePathname } from "next/navigation";
import { useEffect, useState } from "react";

import { formatDuration } from "@/lib/market";
import { LogoMark } from "@/components/layout/logo-mark";
import { NAV_ITEMS, isActive, type NavItem } from "@/lib/nav";
import { useSession } from "@/components/auth/session";
import { SearchButton, useSearch } from "@/components/layout/search-palette";
import { ThemeToggle } from "@/components/layout/theme";
import { TickerTape } from "@/components/layout/ticker-tape";
import { useMarketClock } from "@/hooks/use-market-clock";

export function Logo() {
  return (
    <Link href="/" className="group flex items-center gap-2 font-semibold tracking-tight">
      <motion.span
        whileHover="hover"
        whileTap={{ scale: 0.92 }}
        className="drop-shadow-[0_0_12px_rgba(52,211,153,0.25)]"
      >
        <LogoMark />
      </motion.span>
      <span className="whitespace-nowrap text-lg">
        Trade
        <span className="bg-gradient-to-r from-emerald-400 to-red-400 bg-clip-text text-transparent">
          -Lab
        </span>
      </span>
    </Link>
  );
}

export function MarketPill() {
  const clock = useMarketClock();
  if (!clock) return <span className="h-7 w-28 animate-pulse rounded-full bg-zinc-800/60" />;
  return (
    <span
      title={clock.open ? "NSE cash market is open" : "NSE cash market is closed"}
      className={`flex items-center gap-2 whitespace-nowrap rounded-full border px-3 py-1 text-xs tabular-nums ${
        clock.open
          ? "border-emerald-500/40 bg-emerald-500/10 text-emerald-300"
          : "border-zinc-700 bg-zinc-900/60 text-zinc-400"
      }`}
    >
      <span className="relative flex h-2 w-2">
        {clock.open && (
          <span className="absolute inline-flex h-full w-full animate-ping rounded-full bg-emerald-400 opacity-75" />
        )}
        <span
          className={`relative inline-flex h-2 w-2 rounded-full ${clock.open ? "bg-emerald-400" : "bg-zinc-500"}`}
        />
      </span>
      {clock.open ? "Open" : "Closed"}
      <span className="hidden text-zinc-500 2xl:inline">
        · {clock.open ? "closes" : "opens"} in {formatDuration(clock.minutesLeft)}
      </span>
    </span>
  );
}

type NavLinkProps = { item: NavItem; active: boolean; pillId: string; onClick?: () => void };

function NavLink({ item, active, pillId, onClick }: NavLinkProps) {
  if (item.soon) {
    return (
      <span
        title="Coming soon"
        className="flex cursor-not-allowed items-center gap-1.5 rounded-lg px-3 py-2 text-sm text-zinc-600"
      >
        {item.label}
        <span className="rounded bg-zinc-800 px-1.5 py-0.5 text-[10px] uppercase tracking-wide text-zinc-500">
          Soon
        </span>
      </span>
    );
  }
  return (
    <Link
      href={item.href}
      onClick={onClick}
      aria-current={active ? "page" : undefined}
      className={`relative rounded-lg px-3 py-2 text-sm transition-colors ${
        active ? "text-white" : "text-zinc-400 hover:text-zinc-100"
      }`}
    >
      {active && (
        <motion.span
          layoutId={pillId}
          className="absolute inset-0 -z-10 rounded-lg border border-emerald-500/30 bg-emerald-500/10"
          transition={{ type: "spring", stiffness: 380, damping: 30 }}
        />
      )}
      {item.label}
    </Link>
  );
}

function UserChip({ onLogout }: { onLogout?: () => void }) {
  const { state, logout } = useSession();
  if (state.kind !== "user") return null;
  const name = state.me.name || state.me.client_code;
  return (
    <div className="flex items-center gap-2">
      <Link
        href="/system"
        title={`${name} (${state.me.client_code}) · System status`}
        aria-label="System status"
        className="grid h-8 w-8 place-items-center rounded-full bg-gradient-to-br from-violet-500 to-sky-500 text-sm font-semibold text-white"
      >
        {name.charAt(0).toUpperCase()}
      </Link>
      <button
        onClick={() => {
          onLogout?.();
          void logout();
        }}
        className="rounded-lg border border-zinc-700 px-3 py-1.5 text-sm text-zinc-300 transition-colors hover:border-red-500/50 hover:text-red-300"
      >
        Logout
      </button>
    </div>
  );
}

export function Navbar() {
  const pathname = usePathname();
  const { state } = useSession();
  const signedIn = state.kind === "user";
  const [open, setOpen] = useState(false);
  const { open: openSearch } = useSearch();
  const [scrolled, setScrolled] = useState(false);
  const [menuPath, setMenuPath] = useState(pathname);

  // Close the mobile menu whenever the route changes.
  if (menuPath !== pathname) {
    setMenuPath(pathname);
    setOpen(false);
  }

  useEffect(() => {
    const onScroll = () => setScrolled(window.scrollY > 8);
    onScroll();
    window.addEventListener("scroll", onScroll, { passive: true });
    return () => window.removeEventListener("scroll", onScroll);
  }, []);

  return (
    <>
    <motion.header
      initial={{ y: -64, opacity: 0 }}
      animate={{ y: 0, opacity: 1 }}
      transition={{ duration: 0.5, ease: "easeOut" }}
      className={`sticky top-0 z-50 border-b backdrop-blur-xl transition-colors ${
        scrolled ? "border-zinc-800/80 bg-zinc-950/75" : "border-transparent bg-transparent"
      }`}
    >
      <nav className="mx-auto flex h-16 max-w-6xl items-center justify-between gap-4 px-4">
        <Logo />

        <div className="hidden items-center gap-1 lg:flex">
          {NAV_ITEMS.map((item) => (
            <NavLink
              key={item.href}
              item={item}
              active={isActive(pathname, item.href)}
              pillId="nav-pill"
            />
          ))}
        </div>

        <div className="flex items-center gap-2 sm:gap-3">
          {signedIn && (
            <span className="hidden md:block">
              <SearchButton onOpen={openSearch} />
            </span>
          )}
          <MarketPill />
          <ThemeToggle />
          <div className="hidden lg:block">
            <UserChip />
          </div>
          <button
            onClick={() => setOpen((o) => !o)}
            aria-label={open ? "Close menu" : "Open menu"}
            aria-expanded={open}
            aria-controls="mobile-menu"
            className="grid h-9 w-9 place-items-center rounded-lg border border-zinc-800 lg:hidden"
          >
            <svg viewBox="0 0 24 24" className="h-5 w-5" stroke="currentColor" strokeWidth="2" fill="none">
              <motion.path
                animate={{ d: open ? "M6 6L18 18" : "M4 7h16" }}
                strokeLinecap="round"
              />
              <motion.path
                animate={{ d: open ? "M6 18L18 6" : "M4 17h16" }}
                strokeLinecap="round"
              />
            </svg>
          </button>
        </div>
      </nav>

      <AnimatePresence>
        {open && (
          <motion.div
            key="mobile-menu"
            id="mobile-menu"
            initial={{ height: 0, opacity: 0 }}
            animate={{ height: "auto", opacity: 1 }}
            exit={{ height: 0, opacity: 0 }}
            transition={{ duration: 0.25, ease: "easeOut" }}
            className="overflow-hidden border-t border-zinc-800 bg-zinc-950/95 lg:hidden"
          >
            <motion.div
              className="flex flex-col gap-1 px-4 py-3"
              initial="hidden"
              animate="show"
              variants={{ show: { transition: { staggerChildren: 0.05 } } }}
            >
              {NAV_ITEMS.map((item) => (
                <motion.div
                  key={item.href}
                  variants={{ hidden: { opacity: 0, x: -12 }, show: { opacity: 1, x: 0 } }}
                >
                  <NavLink
                    item={item}
                    active={isActive(pathname, item.href)}
                    pillId="nav-pill-mobile"
                    onClick={() => setOpen(false)}
                  />
                </motion.div>
              ))}
              <div className="mt-2 border-t border-zinc-800 pt-3">
                <UserChip onLogout={() => setOpen(false)} />
              </div>
            </motion.div>
          </motion.div>
        )}
      </AnimatePresence>
      <TickerTape />
    </motion.header>
    </>
  );
}
