import type { Metadata } from "next";

import { DailyView } from "@/components/daily/daily-view";

export const metadata: Metadata = { title: "Daily · Trade-Lab" };

export default function DailyPage() {
  return <DailyView />;
}
