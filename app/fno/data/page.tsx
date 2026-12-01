import type { Metadata } from "next";

import { FnoDataHealthView } from "@/components/fno/data-health";

export const metadata: Metadata = { title: "F&O data · Trade-Lab" };

export default function FnoDataPage() {
  return <FnoDataHealthView />;
}
