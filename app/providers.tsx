"use client";

import { MotionConfig } from "motion/react";

import { SessionProvider } from "./session";

export function Providers({ children }: { children: React.ReactNode }) {
  return (
    <MotionConfig reducedMotion="user">
      <SessionProvider>{children}</SessionProvider>
    </MotionConfig>
  );
}
