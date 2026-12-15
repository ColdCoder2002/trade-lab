"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";

import { CallBell } from "@/components/fno/book/call-bell";
import { ThemeToggle } from "@/components/layout/theme";
import { useMarketClock } from "@/hooks/use-market-clock";

const NAV = [
  { href: "/fno", label: "Live" },
  { href: "/fno/calls", label: "Calls" },
  { href: "/fno/sim", label: "Sim" },
  { href: "/fno/strategies", label: "Strategies" },
  { href: "/fno/paper", label: "Paper" },
];

const PHONE_OWN_HEADER = new Set(["/fno", "/fno/sim", "/fno/strategies", "/fno/calls", "/fno/paper", "/fno/journal"]);

/** F&O top bar: own look, Equity | F&O switch and the F&O sections (later ones greyed out).
 * On phones those pages draw their own header and bottom tabs, so the bar is desktop-only there. */
export function FnoBar() {
  const pathname = usePathname();
  const live = PHONE_OWN_HEADER.has(pathname);
  const here = pathname === "/fno/journal" ? "/fno/paper" : pathname; // Journal is a tab of Paper
  return (
    <header
      className={`${live ? "hidden md:flex" : "flex"} sticky top-0 z-40 h-[46px] flex-none items-center gap-3 border-b border-f-ln bg-f-bar px-3 md:gap-4 md:px-3.5`}
    >
      <Link href="/" className="hidden font-extrabold tracking-wide sm:block">
        Trade<span className="text-f-mu">Lab</span>
      </Link>
      <div className="flex overflow-hidden rounded-lg border border-f-ln text-xs font-bold">
        <Link href="/" className="px-3 py-1.5 text-f-z hover:text-f-tx">
          Equity
        </Link>
        <span className="bg-f-am px-3 py-1.5 text-f-on">F&amp;O</span>
      </div>
      <nav className="flex min-w-0 gap-0.5 overflow-x-auto" aria-label="F&O">
        {NAV.map((n) =>
          n.href ? (
            <Link
              key={n.label}
              href={n.href}
              aria-current={here === n.href ? "page" : undefined}
              className={`rounded-md px-3 py-1.5 text-[13px] ${
                here === n.href ? "bg-f-pn2 font-semibold text-f-tx" : "font-medium text-f-mu hover:text-f-tx"
              }`}
            >
              {n.label}
            </Link>
          ) : (
            <span key={n.label} title="Coming in a later step" className="hidden cursor-default px-3 py-1.5 text-[13px] font-medium text-f-z md:block">
              {n.label}
            </span>
          ),
        )}
      </nav>
      <div className="ml-auto flex items-center gap-3">
        <CallBell />
        <MarketDot />
        <ThemeToggle />
      </div>
    </header>
  );
}

function MarketDot() {
  const open = useMarketClock()?.open ?? false;
  return (
    <span className="ml-auto flex items-center gap-2 whitespace-nowrap text-xs text-f-mu">
      <span className={`inline-block h-[7px] w-[7px] rounded-full ${open ? "animate-pulse bg-f-up" : "bg-f-z"}`} />
      {open ? "Market open" : "Market closed"}
    </span>
  );
}
