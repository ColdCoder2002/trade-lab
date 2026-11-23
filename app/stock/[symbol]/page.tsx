import { Suspense } from "react";

import { Spinner } from "@/components/auth/require-login";
import { RouteView } from "@/components/layout/route-view";

export default function StockPage() {
  return (
    <Suspense fallback={<Spinner />}>
      <RouteView kind="EQ" />
    </Suspense>
  );
}
