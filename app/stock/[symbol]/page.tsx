import { Suspense } from "react";

import { Spinner } from "../../ui/require-login";
import { RouteView } from "../../ui/route-view";

export default function StockPage() {
  return (
    <Suspense fallback={<Spinner />}>
      <RouteView kind="EQ" />
    </Suspense>
  );
}
