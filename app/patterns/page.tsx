import type { Metadata } from "next";

import { LivePatternsPage } from "@/components/patterns/live-patterns";

export const metadata: Metadata = { title: "Candlestick patterns · Trade-Lab" };

export default function PatternsPage() {
  return <LivePatternsPage />;
}
