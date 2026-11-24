import type { Metadata } from "next";

import { PaperPage } from "@/components/paper/paper-view";

export const metadata: Metadata = { title: "Paper trading · Trade-Lab" };

export default function Paper() {
  return <PaperPage />;
}
