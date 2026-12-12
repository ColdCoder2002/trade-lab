"use client";

import { createContext, useContext } from "react";

import type { FnoPaperClient } from "@/lib/api";
import type { SimDay } from "@/lib/fno/sim";

/** Present while the F&O screens show the market simulator: the replayed day, its clock
 * (epoch seconds, whole) and the simulator wallet. Hooks read it to swap their data source. */
export type SimState = { day: SimDay; ts: number; paper: FnoPaperClient };

export const SimContext = createContext<SimState | null>(null);

export function useSim(): SimState | null {
  return useContext(SimContext);
}
