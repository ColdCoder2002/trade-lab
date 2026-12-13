"use client";

import { AnimatePresence, motion } from "motion/react";
import Link from "next/link";
import { usePathname } from "next/navigation";
import { useEffect, useRef, useState } from "react";

import { LogoMark } from "@/components/layout/logo-mark";
import { MarketStatus } from "@/components/layout/market-status";
import { MoreSheet } from "@/components/layout/more-sheet";
import { NavIcon } from "@/components/layout/nav-icons";
import { NAV_ITEMS, isActive } from "@/lib/nav";
import { useSession } from "@/components/auth/session";
import { useSearch } from "@/components/layout/search-palette";
import { ThemeToggle } from "@/components/layout/theme";
import { TickerTape } from "@/components/layout/ticker-tape";

function Logo() {
  return (
    <Link href="/" className="flex items-center gap-2.5">
      <motion.span whileTap={{ scale: 0.92 }}>
        <LogoMark className="h-8 w-8" />
      </motion.span>
      <span className="whitespace-nowrap text-[17px] font-semibold tracking-tight">TradeLab</span>
    </Link>
  );
}

function SearchBox() {
  const { open } = useSearch();
  return (
    <button
      onClick={open}
      aria-label="Search stocks"
      className="flex h-9 w-52 items-center gap-2 rounded-md border border-ink-line bg-ink-surface px-3 text-sm text-ink-faint transition-colors hover:border-ink-bar hover:text-ink-muted 2xl:w-72"
    >
      <NavIcon name="search" className="h-4 w-4" />
      Search stocks, indices
      <kbd className="ml-auto rounded border border-ink-line px-1.5 font-num text-[11px]">/</kbd>
    </button>
  );
}

/** Round initial; opens a small menu with System status and Logout. */
function AccountMenu() {
  const { state, logout } = useSession();
  const [open, setOpen] = useState(false);
  const box = useRef<HTMLDivElement>(null);
  useEffect(() => {
    if (!open) return;
    const away = (e: MouseEvent) => {
      if (!box.current?.contains(e.target as Node)) setOpen(false);
    };
    document.addEventListener("mousedown", away);
    return () => document.removeEventListener("mousedown", away);
  }, [open]);
  if (state.kind !== "user") return null;
  const name = state.me.name || state.me.client_code;
  return (
    <div ref={box} className="relative">
      <button
        onClick={() => setOpen((o) => !o)}
        aria-label="Account"
        aria-expanded={open}
        title={`${name} (${state.me.client_code})`}
        className="grid h-8 w-8 place-items-center rounded-full bg-ink-text text-sm font-semibold text-ink-on"
      >
        {name.charAt(0).toUpperCase()}
      </button>
      <AnimatePresence>
        {open && (
          <motion.div
            initial={{ opacity: 0, y: -4 }}
            animate={{ opacity: 1, y: 0 }}
            exit={{ opacity: 0, y: -4 }}
            transition={{ duration: 0.15 }}
            className="absolute right-0 top-10 w-56 rounded-md border border-ink-line bg-ink-surface p-1 text-sm shadow-xl"
          >
            <p className="truncate px-3 py-2 text-ink-muted">
              {name} <span className="font-num text-xs text-ink-faint">{state.me.client_code}</span>
            </p>
            <Link href="/system" onClick={() => setOpen(false)} className="block rounded px-3 py-2 hover:bg-ink-raised">
              System status
            </Link>
            <button
              onClick={() => {
                setOpen(false);
                void logout();
              }}
              className="block w-full rounded px-3 py-2 text-left text-ink-down hover:bg-ink-raised"
            >
              Logout
            </button>
          </motion.div>
        )}
      </AnimatePresence>
    </div>
  );
}

export function Navbar() {
  const pathname = usePathname();
  const { state } = useSession();
  const signedIn = state.kind === "user";
  const { open: openSearch } = useSearch();
  const [more, setMore] = useState(false);
  const [menuPath, setMenuPath] = useState(pathname);

  // Close the More sheet whenever the route changes.
  if (menuPath !== pathname) {
    setMenuPath(pathname);
    setMore(false);
  }

  if (pathname.startsWith("/fno")) return null; // F&O has its own top bar

  return (
    <>
      <header className="sticky top-0 z-50 border-b border-ink-line bg-ink-bg/95 font-plex text-ink-text backdrop-blur-md">
        <nav aria-label="Main" className="mx-auto hidden h-14 max-w-[1440px] items-center gap-6 px-6 lg:flex">
          <Logo />
          <div className="flex items-center gap-0.5">
            {NAV_ITEMS.map((item) => {
              const active = isActive(pathname, item.href);
              return (
                <Link
                  key={item.href}
                  href={item.href}
                  aria-current={active ? "page" : undefined}
                  className={`relative rounded px-2.5 py-1.5 text-[13.5px] transition-colors ${
                    active ? "text-ink-text" : "text-ink-muted hover:text-ink-text"
                  }`}
                >
                  {active && (
                    <motion.span
                      layoutId="nav-pill"
                      className="absolute inset-0 -z-10 rounded bg-ink-raised"
                      transition={{ type: "spring", stiffness: 420, damping: 34 }}
                    />
                  )}
                  {item.label}
                </Link>
              );
            })}
          </div>
          <div className="ml-auto flex items-center gap-4">
            {signedIn && <SearchBox />}
            <MarketStatus />
            <ThemeToggle />
            <AccountMenu />
          </div>
        </nav>

        <div className="flex h-14 items-center gap-2.5 px-4 lg:hidden">
          <Link href="/" aria-label="TradeLab home" className="shrink-0">
            <LogoMark className="h-8 w-8" />
          </Link>
          {signedIn ? (
            <button
              onClick={openSearch}
              aria-label="Search stocks"
              className="flex h-10 min-w-0 flex-1 items-center gap-2 rounded-lg border border-ink-line bg-ink-surface px-3 text-sm text-ink-faint"
            >
              <NavIcon name="search" className="h-4 w-4 shrink-0" />
              <span className="truncate">Search stocks, indices</span>
            </button>
          ) : (
            <span className="flex-1 text-[17px] font-semibold tracking-tight">TradeLab</span>
          )}
          <button
            onClick={() => setMore(true)}
            aria-label="More"
            aria-expanded={more}
            className="grid h-10 w-10 shrink-0 place-items-center rounded-lg border border-ink-line text-ink-dim"
          >
            <NavIcon name="more" className="h-[18px] w-[18px]" />
          </button>
        </div>
        <TickerTape />
      </header>
      <MoreSheet open={more} onClose={() => setMore(false)} />
    </>
  );
}
