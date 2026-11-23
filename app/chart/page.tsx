import type { Metadata } from "next";

import { ChartView } from "./chart-view";

export const metadata: Metadata = { title: "Charts · Trade-Lab" };

export default function ChartPage() {
  return <ChartView />;
}
