import type { Metadata } from "next";

import { PatternLabPage } from "@/components/patterns/pattern-lab";

export const metadata: Metadata = { title: "Pattern Lab · Trade-Lab" };

export default function PatternLab() {
  return <PatternLabPage />;
}
