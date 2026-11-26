import type { Metadata } from "next";

import { AnalysisPage } from "@/components/paper/analysis-view";

export const metadata: Metadata = { title: "Portfolio analysis · Trade-Lab" };

export default function PortfolioAnalysis() {
  return <AnalysisPage />;
}
