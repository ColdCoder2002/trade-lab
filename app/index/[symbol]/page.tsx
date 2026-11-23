import { Suspense } from "react";

import { Spinner } from "@/components/auth/require-login";
import { RouteView } from "@/components/layout/route-view";

export default function IndexPage() {
  return (
    <Suspense fallback={<Spinner />}>
      <RouteView kind="INDEX" />
    </Suspense>
  );
}
