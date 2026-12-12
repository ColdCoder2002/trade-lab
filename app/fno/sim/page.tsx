import type { Metadata } from "next";

import { FnoSimView } from "@/components/fno/sim/sim-view";

export const metadata: Metadata = {
  title: "Market simulator · F&O · Trade-Lab",
};

export default function FnoSimPage() {
  return <FnoSimView />;
}
