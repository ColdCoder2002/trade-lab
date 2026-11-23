"use client";

import { motion, type Variants } from "motion/react";
import Link from "next/link";

import { ApiStatus } from "./api-status";
import { formatDuration, greeting } from "./lib/market";
import { LoginForm } from "./login-form";
import { useSession } from "./session";
import { useMarketClock } from "./use-market-clock";

const container: Variants = { show: { transition: { staggerChildren: 0.08 } } };
const item: Variants = {
  hidden: { opacity: 0, y: 16 },
  show: { opacity: 1, y: 0, transition: { duration: 0.45, ease: "easeOut" } },
};

type Feature = { title: string; text: string; href?: string; soon?: string; icon: string };

const FEATURES: Feature[] = [
  { title: "Charts", text: "5y candles, live price, EMA backtest demo.", href: "/chart", icon: "📈" },
  { title: "Watchlist", text: "Track many stocks with live prices.", soon: "Phase 1", icon: "👀" },
  { title: "Backtesting", text: "Ready-made and custom rule strategies.", soon: "Phase 2", icon: "🧪" },
  { title: "Paper trading", text: "Practise orders with virtual money.", soon: "Phase 3", icon: "📝" },
  { title: "Patterns", text: "Candlestick pattern scans and alerts.", soon: "Phase 4", icon: "🕯️" },
  { title: "F&O", text: "Options and index paper trading.", soon: "Phase 5", icon: "⚡" },
];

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

function FeatureCard({ f }: { f: Feature }) {
  const body = (
    <motion.div
      variants={item}
      whileHover={f.href ? { y: -4 } : undefined}
      className={`group relative h-full overflow-hidden rounded-2xl border p-5 text-left transition-colors ${
        f.href
          ? "border-emerald-500/30 bg-emerald-500/5 hover:border-emerald-400/60"
          : "border-zinc-800 bg-zinc-950/50"
      }`}
    >
      <div className="flex items-start justify-between">
        <span className="text-2xl" aria-hidden>
          {f.icon}
        </span>
        {f.soon ? (
          <span className="rounded-full bg-zinc-800 px-2 py-0.5 text-[10px] uppercase tracking-wide text-zinc-400">
            {f.soon}
          </span>
        ) : (
          <span className="rounded-full bg-emerald-500/15 px-2 py-0.5 text-[10px] uppercase tracking-wide text-emerald-300">
            Live
          </span>
        )}
      </div>
      <h3 className={`mt-3 font-semibold ${f.href ? "text-white" : "text-zinc-300"}`}>{f.title}</h3>
      <p className="mt-1 text-sm text-zinc-500">{f.text}</p>
      {f.href && (
        <span className="mt-3 inline-flex items-center gap-1 text-sm text-emerald-400">
          Open
          <span className="transition-transform group-hover:translate-x-1">→</span>
        </span>
      )}
    </motion.div>
  );
  return f.href ? (
    <Link href={f.href} className="block h-full">
      {body}
    </Link>
  ) : (
    body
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

function MarketCard() {
  const clock = useMarketClock();
  return (
    <motion.div
      variants={item}
      className="relative overflow-hidden rounded-2xl border border-zinc-800 bg-zinc-950/60 p-5"
    >
      <p className="text-xs uppercase tracking-wide text-zinc-500">NSE market</p>
      {clock ? (
        <>
          <p className={`mt-2 text-2xl font-semibold ${clock.open ? "text-emerald-400" : "text-zinc-300"}`}>
            {clock.open ? "Open now" : "Closed"}
          </p>
          <p className="mt-1 text-sm text-zinc-500 tabular-nums">
            {clock.open ? "Closes" : "Opens"} in {formatDuration(clock.minutesLeft)}
          </p>
        </>
      ) : (
        <div className="mt-3 h-12 animate-pulse rounded-lg bg-zinc-800/60" />
      )}
      <p className="mt-3 text-xs text-zinc-600">Mon-Fri 09:15-15:30 IST · holidays not yet counted</p>
    </motion.div>
  );
}

function Dashboard({ name }: { name: string }) {
  return (
    <motion.div initial="hidden" animate="show" variants={container} className="w-full">
      <motion.div variants={item}>
        <p className="text-sm text-zinc-500">{greeting()},</p>
        <h1 className="mt-1 text-3xl font-semibold tracking-tight sm:text-4xl">
          <span className="bg-gradient-to-r from-emerald-400 to-sky-400 bg-clip-text text-transparent">
            {name}
          </span>
        </h1>
      </motion.div>

      <div className="mt-8 grid gap-4 sm:grid-cols-2">
        <MarketCard />
        <motion.div variants={item} className="rounded-2xl border border-zinc-800 bg-zinc-950/60 p-5">
          <p className="text-xs uppercase tracking-wide text-zinc-500">System</p>
          <div className="mt-3">
            <ApiStatus />
          </div>
          <p className="mt-3 text-xs text-zinc-600">Paper trading only. Real orders are blocked in code.</p>
        </motion.div>
      </div>

      <motion.h2 variants={item} className="mt-10 text-sm uppercase tracking-wide text-zinc-500">
        Tools
      </motion.h2>
      <motion.div variants={container} className="mt-4 grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
        {FEATURES.map((f) => (
          <FeatureCard key={f.title} f={f} />
        ))}
      </motion.div>
    </motion.div>
  );
}

export function HomeShell() {
  const { state } = useSession();
  return (
    <div className="mx-auto flex w-full max-w-6xl flex-1 flex-col items-center px-4 py-10 sm:py-16">
      {state.kind === "loading" && <div className="mt-20 h-8 w-8 animate-spin rounded-full border-2 border-zinc-700 border-t-emerald-400" />}
      {state.kind === "error" && <p className="text-sm text-red-400">Could not check login. Please refresh.</p>}
      {state.kind === "guest" && <Landing />}
      {state.kind === "user" && <Dashboard name={state.me.name || state.me.client_code} />}
    </div>
  );
}
