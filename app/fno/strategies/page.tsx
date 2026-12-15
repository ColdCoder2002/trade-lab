import type { Metadata } from "next";
import { Suspense } from "react";

import { Spinner } from "@/components/auth/require-login";
import { FnoStrategiesView } from "@/components/fno/strategies/strategies-view";

export const metadata: Metadata = { title: "F&O strategies · Trade-Lab" };

export default function FnoStrategiesPage() {
  return (
    <Suspense fallback={<Spinner />}>
      <FnoStrategiesView />
    </Suspense>
  );
}
