"use client";

import { motion, type Variants } from "motion/react";

import { LoginForm } from "@/components/auth/login-form";
import { useSession } from "@/components/auth/session";
import { MarketsHome } from "@/components/markets/markets-home";

const container: Variants = { show: { transition: { staggerChildren: 0.08 } } };
const item: Variants = {
  hidden: { opacity: 0, y: 16 },
  show: { opacity: 1, y: 0, transition: { duration: 0.45, ease: "easeOut" } },
};

/** Decorative animated candles for the hero; not real data. */
function HeroCandles() {
  const candles = [38, 52, 44, 60, 55, 70, 64, 78, 72, 88, 82, 96];
  return (
    <svg viewBox="0 0 240 120" aria-hidden className="h-32 w-full max-w-md opacity-90 sm:h-40">
      <defs>
        <linearGradient id="hero-line" x1="0" x2="1">
          <stop offset="0%" stopColor="#34d399" />
          <stop offset="100%" stopColor="#38bdf8" />
        </linearGradient>
      </defs>
      {candles.map((h, i) => {
        const up = i === 0 || h >= (candles[i - 1] ?? 0);
        const x = 10 + i * 19;
        return (
          <motion.g
            key={i}
            initial={{ opacity: 0, scaleY: 0 }}
            animate={{ opacity: 1, scaleY: 1 }}
            transition={{ delay: 0.3 + i * 0.07, duration: 0.4, ease: "easeOut" }}
            style={{ originY: 1, transformBox: "fill-box" }}
          >
            <line x1={x + 4} x2={x + 4} y1={112 - h - 8} y2={112 - h + 26} stroke={up ? "#34d399" : "#f87171"} strokeWidth="1.5" />
            <rect x={x} y={112 - h} width="8" height="18" rx="1.5" fill={up ? "#34d399" : "#f87171"} />
          </motion.g>
        );
      })}
      <motion.path
        d={`M ${candles.map((h, i) => `${14 + i * 19} ${112 - h + 9}`).join(" L ")}`}
        fill="none"
        stroke="url(#hero-line)"
        strokeWidth="2"
        strokeLinecap="round"
        initial={{ pathLength: 0 }}
        animate={{ pathLength: 1 }}
        transition={{ delay: 0.6, duration: 1.4, ease: "easeInOut" }}
      />
    </svg>
  );
}

function Landing() {
  return (
    <div className="grid w-full items-center gap-10 lg:grid-cols-[1.2fr_1fr]">
      <motion.div initial="hidden" animate="show" variants={container} className="text-center lg:text-left">
        <motion.span
          variants={item}
          className="inline-flex items-center gap-2 rounded-full border border-emerald-500/30 bg-emerald-500/10 px-3 py-1 text-xs text-emerald-300"
        >
          <span className="h-1.5 w-1.5 rounded-full bg-emerald-400" /> Paper trading only · no real orders
        </motion.span>
        <motion.h1
          variants={item}
          className="mt-5 text-4xl font-semibold leading-tight tracking-tight sm:text-6xl"
        >
          Your private
          <br />
          <span className="animate-gradient bg-gradient-to-r from-emerald-400 via-sky-400 to-violet-400 bg-[length:200%_auto] bg-clip-text text-transparent">
            NSE trading lab
          </span>
        </motion.h1>
        <motion.p variants={item} className="mx-auto mt-4 max-w-md text-zinc-400 lg:mx-0">
          Charts, live prices, backtests and paper trades on real Angel One market data. Built for two.
        </motion.p>
        <motion.div variants={item} className="mt-6 flex justify-center lg:justify-start">
          <HeroCandles />
        </motion.div>
      </motion.div>
      <div className="flex justify-center lg:justify-end">
        <LoginForm />
      </div>
    </div>
  );
}

export function HomeShell() {
  const { state } = useSession();
  return (
    <div className="mx-auto flex w-full max-w-6xl flex-1 flex-col items-center px-4 py-8 sm:py-10">
      {state.kind === "loading" && <div className="mt-20 h-8 w-8 animate-spin rounded-full border-2 border-zinc-700 border-t-emerald-400" />}
      {state.kind === "error" && <p className="text-sm text-red-400">Could not check login. Please refresh.</p>}
      {state.kind === "guest" && <Landing />}
      {state.kind === "user" && <MarketsHome name={state.me.name || state.me.client_code} />}
    </div>
  );
}
