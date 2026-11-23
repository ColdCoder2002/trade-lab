"use client";

import { MotionConfig, motion } from "motion/react";

import { ApiStatus } from "./api-status";
import { AuthBox } from "./auth-box";

export function HomeShell() {
  return (
    <MotionConfig reducedMotion="user">
      <main className="flex flex-1 flex-col items-center gap-6 px-4 py-10 text-center sm:py-14">
        <motion.div
          initial={{ opacity: 0, y: -12 }}
          animate={{ opacity: 1, y: 0 }}
          transition={{ duration: 0.5, ease: "easeOut" }}
        >
          <h1 className="bg-gradient-to-r from-emerald-400 via-teal-300 to-sky-400 bg-clip-text text-4xl font-semibold tracking-tight text-transparent sm:text-5xl">
            Trade-Lab
          </h1>
          <p className="mt-2 text-zinc-500">Private NSE trading lab. Paper trading only.</p>
        </motion.div>
        <AuthBox />
        <ApiStatus />
      </main>
    </MotionConfig>
  );
}
