"use client";

import { motion } from "motion/react";
import Link from "next/link";

import { useSession } from "../session";
import { StockPanel } from "../stock-panel";

export function ChartView() {
  const { state } = useSession();
  return (
    <div className="mx-auto flex w-full max-w-6xl flex-1 flex-col items-center gap-6 px-4 py-8">
      {state.kind === "loading" && (
        <div className="mt-20 h-8 w-8 animate-spin rounded-full border-2 border-zinc-700 border-t-emerald-400" />
      )}
      {state.kind === "error" && <p className="text-sm text-red-400">Could not check login. Please refresh.</p>}
      {state.kind === "guest" && (
        <motion.div
          initial={{ opacity: 0, y: 12 }}
          animate={{ opacity: 1, y: 0 }}
          className="mt-16 rounded-2xl border border-zinc-800 bg-zinc-950/60 p-8 text-center"
        >
          <p className="text-lg font-semibold">Login required</p>
          <p className="mt-1 text-sm text-zinc-500">Charts use your Angel session for market data.</p>
          <Link
            href="/"
            className="mt-5 inline-block rounded-lg bg-emerald-600 px-5 py-2 text-sm font-medium text-white hover:bg-emerald-500"
          >
            Go to login
          </Link>
        </motion.div>
      )}
      {state.kind === "user" && (
        <motion.div
          initial={{ opacity: 0, y: 12 }}
          animate={{ opacity: 1, y: 0 }}
          transition={{ duration: 0.4 }}
          className="w-full"
        >
          <StockPanel symbol="RELIANCE" />
        </motion.div>
      )}
    </div>
  );
}
