"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";

import { useSession } from "@/components/auth/session";
import { MarketStatus } from "@/components/layout/market-status";
import { NavIcon } from "@/components/layout/nav-icons";
import { ThemeToggle } from "@/components/layout/theme";
import { Sheet } from "@/components/paper/ink";
import { MORE_ITEMS, isActive } from "@/lib/nav";

/** Phone / tablet sheet from the header's More button: the pages the bottom bar lacks. */
export function MoreSheet({ open, onClose }: { open: boolean; onClose: () => void }) {
  const pathname = usePathname();
  const { state, logout } = useSession();
  return (
    <Sheet open={open} onClose={onClose} label="More">
      <div className="mb-3 flex items-center justify-between">
        <MarketStatus />
        <ThemeToggle />
      </div>
      <div className="grid grid-cols-4 gap-2.5 md:grid-cols-6">
        {MORE_ITEMS.map((item) => {
          const active = isActive(pathname, item.href);
          return (
            <Link
              key={item.href}
              href={item.href}
              onClick={onClose}
              aria-current={active ? "page" : undefined}
              className={`flex-col items-center gap-2 rounded-lg border px-1 py-3.5 text-center text-[11.5px] leading-tight ${
                item.tabletOnly ? "hidden md:flex" : "flex"
              } ${active ? "border-ink-text text-ink-text" : "border-ink-line text-ink-dim"}`}
            >
              <NavIcon name={item.href} className="h-[22px] w-[22px]" />
              {item.label}
            </Link>
          );
        })}
      </div>
      {state.kind === "user" && (
        <div className="mt-4 flex items-center justify-between border-t border-ink-line pt-3 text-sm">
          <span className="truncate text-ink-muted">
            {state.me.name || state.me.client_code}{" "}
            <span className="font-num text-xs text-ink-faint">{state.me.client_code}</span>
          </span>
          <button
            onClick={() => {
              onClose();
              void logout();
            }}
            className="rounded-md border border-ink-line px-3 py-1.5 text-ink-down"
          >
            Logout
          </button>
        </div>
      )}
    </Sheet>
  );
}
