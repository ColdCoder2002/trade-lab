import type { Metadata } from "next";

import { RunsView } from "@/components/backtest/runs-view";

export const metadata: Metadata = { title: "Saved runs · Trade-Lab" };

export default function RunsPage() {
  return <RunsView />;
}
