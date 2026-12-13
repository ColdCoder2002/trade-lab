"use client";

import { AnimatePresence, motion } from "motion/react";
import { useRouter } from "next/navigation";
import { useEffect, useState } from "react";

import { useSession } from "@/components/auth/session";
import { KEY_REFUSED_EVENT } from "@/lib/api";

/** Set before logging out so the login form opens with the SmartAPI key field. */
export const ASK_KEY_FLAG = "tl-ask-key";

/** Shown on every page when Angel refuses the user's SmartAPI key for market data. */
export function KeyBanner() {
  const { logout } = useSession();
  const router = useRouter();
  const [message, setMessage] = useState<string | null>(null);

  useEffect(() => {
    const on = (e: Event) => setMessage((e as CustomEvent<string>).detail);
    window.addEventListener(KEY_REFUSED_EVENT, on);
    return () => window.removeEventListener(KEY_REFUSED_EVENT, on);
  }, []);

  async function changeKey() {
    try {
      sessionStorage.setItem(ASK_KEY_FLAG, "1");
    } catch {}
    setMessage(null);
    await logout();
    router.push("/");
  }

  return (
    <AnimatePresence>
      {message && (
        <motion.div
          initial={{ opacity: 0, y: -12 }}
          animate={{ opacity: 1, y: 0 }}
          exit={{ opacity: 0, y: -12 }}
          role="alert"
          data-testid="key-banner"
          className="fixed inset-x-3 top-3 z-[100] mx-auto flex max-w-2xl flex-col gap-2 rounded-xl border border-red-500/40 bg-zinc-950/95 px-4 py-3 text-sm text-zinc-100 shadow-2xl backdrop-blur sm:flex-row sm:items-center"
        >
          <p className="flex-1">{message}</p>
          <div className="flex gap-2">
            <button
              type="button"
              onClick={() => void changeKey()}
              className="rounded-lg bg-red-500 px-3 py-1.5 font-semibold text-white hover:bg-red-400"
            >
              Change SmartAPI key
            </button>
            <button
              type="button"
              onClick={() => setMessage(null)}
              aria-label="Close"
              className="rounded-lg border border-zinc-700 px-2.5 text-zinc-400 hover:text-zinc-100"
            >
              ✕
            </button>
          </div>
        </motion.div>
      )}
    </AnimatePresence>
  );
}
