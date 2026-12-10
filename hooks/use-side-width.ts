"use client";

import { useCallback, useEffect, useState, type PointerEvent } from "react";

import { SIDE_DEFAULT, SIDE_KEY, clampSide, parseSide } from "@/lib/fno/side-width";

/** The chain column width plus a pointer handler for the drag handle on its left edge. */
export function useSideWidth() {
  const [width, setWidth] = useState(SIDE_DEFAULT);
  useEffect(() => {
    let saved = SIDE_DEFAULT;
    try {
      saved = parseSide(localStorage.getItem(SIDE_KEY));
    } catch {}
    const raf = requestAnimationFrame(() => setWidth(saved));
    return () => cancelAnimationFrame(raf);
  }, []);

  const onDrag = useCallback((e: PointerEvent<HTMLDivElement>) => {
    e.preventDefault();
    const startX = e.clientX;
    const start = width;
    let last = start;
    const move = (ev: globalThis.PointerEvent) => {
      last = clampSide(start + (startX - ev.clientX));
      setWidth(last);
    };
    const up = () => {
      window.removeEventListener("pointermove", move);
      window.removeEventListener("pointerup", up);
      document.body.style.cursor = "";
      try {
        localStorage.setItem(SIDE_KEY, String(last));
      } catch {}
    };
    document.body.style.cursor = "col-resize";
    window.addEventListener("pointermove", move);
    window.addEventListener("pointerup", up);
  }, [width]);

  return { width, onDrag };
}
