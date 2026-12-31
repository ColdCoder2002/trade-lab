import type { Metadata } from "next";

import { FnoCallsView } from "@/components/fno/calls/view";

export const metadata: Metadata = { title: "F&O calls · Trade-Lab" };

export default function FnoCallsPage() {
  return <FnoCallsView />;
}
