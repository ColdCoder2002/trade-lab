"use client";

import { motion } from "motion/react";
import { useId } from "react";

/** Half bull (green, horn) and half bear (red, round ear). */
export function LogoMark({ className = "h-9 w-9" }: { className?: string }) {
  const id = useId();
  const g = `${id}-g`;
  const r = `${id}-r`;
  return (
    <svg viewBox="0 0 40 40" className={className} aria-hidden>
      <defs>
        <linearGradient id={g} x1="0" y1="0" x2="0" y2="1">
          <stop offset="0" stopColor="#34d399" />
          <stop offset="1" stopColor="#047857" />
        </linearGradient>
        <linearGradient id={r} x1="0" y1="0" x2="0" y2="1">
          <stop offset="0" stopColor="#f87171" />
          <stop offset="1" stopColor="#b91c1c" />
        </linearGradient>
      </defs>
      <motion.g
        variants={{ hover: { rotate: [0, -12, 6, 0] } }}
        transition={{ duration: 0.6 }}
        style={{ originX: "15px", originY: "11px" }}
      >
        <path d="M13 13 C7.5 12.5 3.5 8.5 4 2 C6.5 6.5 10 8.8 15.5 9.8 Z" fill="#a7f3d0" />
      </motion.g>
      <path d="M10.8 16.5 C6.5 15.5 3.8 17.2 3 19.6 C6 20.8 9 20.4 11.2 19 Z" fill="#059669" />
      <motion.g
        variants={{ hover: { rotate: [0, 14, -6, 0] } }}
        transition={{ duration: 0.6 }}
        style={{ originX: "26px", originY: "14px" }}
      >
        <circle cx="28.3" cy="11.3" r="4.6" fill={`url(#${r})`} />
        <circle cx="28.3" cy="11.3" r="2.1" fill="#7f1d1d" />
      </motion.g>
      <path d="M20 9 C13 9 10 12.5 10 18 C10 22.5 12 25.5 13 29.5 C14 33 16.8 35 20 35 Z" fill={`url(#${g})`} />
      <path d="M20 9 C27.5 9 31.5 14 31.5 20.5 C31.5 28 26.5 34 20 34 Z" fill={`url(#${r})`} />
      <path d="M13.2 18.2 L17.6 19.6 L16.9 21 L13.6 20 Z" fill="#022c22" />
      <circle cx="24.6" cy="20" r="1.6" fill="#450a0a" />
      <path d="M20 24.5 C16.5 24.5 14.2 26.6 14.6 29.6 C15 32.5 17.4 33.6 20 33.6 Z" fill="#6ee7b7" opacity="0.55" />
      <path d="M20 24.5 C23.8 24.5 26.4 26.6 26.2 29.4 C26 32 23.4 33.4 20 33.4 Z" fill="#fecaca" opacity="0.45" />
      <ellipse cx="17.3" cy="29.6" rx="1" ry="1.3" fill="#022c22" />
      <path d="M20.6 26.4 H24.4 C24.4 28.2 23.4 29.4 22.5 29.4 C21.6 29.4 20.6 28.2 20.6 26.4 Z" fill="#450a0a" />
    </svg>
  );
}
