import type { Metadata } from "next";

import { MoversView } from "@/components/movers/movers-view";

export const metadata: Metadata = { title: "Top movers · Trade-Lab" };

export default function MoversPage() {
  return <MoversView />;
}
