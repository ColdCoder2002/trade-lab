import { Suspense } from "react";

import { Spinner } from "../../ui/require-login";
import { RouteView } from "../../ui/route-view";

export default function IndexPage() {
  return (
    <Suspense fallback={<Spinner />}>
      <RouteView kind="INDEX" />
    </Suspense>
  );
}
