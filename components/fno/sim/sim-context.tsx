"use client";

import { createContext, useContext, type ReactNode } from "react";

import type { FnoPaperClient } from "@/lib/api";
import type { SimDay } from "@/lib/fno/sim";

/** Present while the F&O screens show the market simulator: the replayed day, its clock
 * (epoch seconds, whole) and the simulator wallet. Hooks read it to swap their data source. */
export type SimState = { day: SimDay; ts: number; paper: FnoPaperClient };

export const SimContext = createContext<SimState | null>(null);

export function useSim(): SimState | null {
  return useContext(SimContext);
}

/** The phone SIM bar, handed to the home screen so it sits under the TradeLab header. */
export const PhoneBarSlot = createContext<ReactNode>(null);
