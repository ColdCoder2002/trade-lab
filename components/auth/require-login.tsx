"use client";

import { motion } from "motion/react";
import Link from "next/link";

import { useSession } from "@/components/auth/session";

export function Spinner() {
  return <div className="mx-auto mt-20 h-8 w-8 animate-spin rounded-full border-2 border-zinc-700 border-t-emerald-400" />;
}

/** Renders children only for a signed-in user. */
export function RequireLogin({ children }: { children: React.ReactNode }) {
  const { state } = useSession();
  if (state.kind === "loading") return <Spinner />;
  if (state.kind === "error") return <p className="mt-20 text-center text-sm text-red-400">Could not check login. Please refresh.</p>;
  if (state.kind === "guest")
    return (
      <motion.div
        initial={{ opacity: 0, y: 12 }}
        animate={{ opacity: 1, y: 0 }}
        className="mx-auto mt-16 max-w-sm rounded-2xl border border-zinc-800 bg-zinc-950/60 p-8 text-center"
      >
        <p className="text-lg font-semibold">Login required</p>
        <p className="mt-1 text-sm text-zinc-500">Market data comes through your Angel session.</p>
        <Link href="/" className="mt-5 inline-block rounded-lg bg-emerald-600 px-5 py-2 text-sm font-medium on-accent hover:bg-emerald-500">
          Go to login
        </Link>
      </motion.div>
    );
  return <>{children}</>;
}

export function Page({ children }: { children: React.ReactNode }) {
  return <div className="mx-auto w-full max-w-6xl flex-1 px-4 py-6 sm:py-8">{children}</div>;
}

export function Card({ children, className = "" }: { children: React.ReactNode; className?: string }) {
  return <div className={`rounded-2xl border border-zinc-800/80 bg-zinc-950/60 p-4 sm:p-5 ${className}`}>{children}</div>;
}
