import type { Metadata } from "next";

import { FnoStrategiesView } from "@/components/fno/strategies/strategies-view";

export const metadata: Metadata = { title: "F&O strategies · Trade-Lab" };

export default function FnoStrategiesPage() {
  return <FnoStrategiesView />;
}
