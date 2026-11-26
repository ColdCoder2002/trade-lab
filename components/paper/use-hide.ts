"use client";

import { useState } from "react";

const HIDE_KEY = "tl.paper.hide.v1";

export const MASK = "₹ • • • •";

/** The eye button: hides amounts on screen (remembered on this device). */
export function useHideAmounts(): [boolean, (v: boolean) => void] {
  const [hidden, setHidden] = useState(() => {
    try {
      return localStorage.getItem(HIDE_KEY) === "1";
    } catch {
      return false;
    }
  });
  const set = (v: boolean) => {
    setHidden(v);
    try {
      localStorage.setItem(HIDE_KEY, v ? "1" : "0");
    } catch {
      // Not remembered in private mode.
    }
  };
  return [hidden, set];
}
