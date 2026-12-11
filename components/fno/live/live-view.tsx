"use client";

import { usePathname, useRouter, useSearchParams } from "next/navigation";
import { useState } from "react";

import { RequireLogin } from "@/components/auth/require-login";
import { DeskLive } from "@/components/fno/desk/desk-live";
import { PhoneLive } from "@/components/fno/phone/phone-live";
import { useDesktop } from "@/hooks/use-desktop";
import { useFnoPaper } from "@/hooks/use-fno-paper";
import { limited, useFnoLive, useNow, usePrefetchCharts, usePrevOi } from "@/hooks/use-fno-live";
import { depthToken, readView, viewQuery, type PhoneView } from "@/lib/fno/phone";

export function FnoLiveView() {
  return (
    <RequireLogin>
      <Live />
    </RequireLogin>
  );
}

function Live() {
  const desktop = useDesktop();
  const router = useRouter();
  const pathname = usePathname();
  const params = useSearchParams();
  const view = readView(params);
  const [expiry, setExpiry] = useState<string | undefined>(undefined);
  const q = useFnoLive(expiry, desktop ? undefined : depthToken(view));
  const prev = usePrevOi(q.data?.expiry);
  const now = useNow();
  usePrefetchCharts(q.data, q.live);
  const paper = useFnoPaper(q.data?.rows ?? NO_ROWS, q.live);

  if (!q.data) {
    if (q.error && !q.isFetching)
      return (
        <div className="mt-24 px-6 text-center text-sm">
          <p className="text-red-400">{friendly(q.error)}</p>
          <button
            type="button"
            onClick={() => void q.refetch()}
            className="mt-3 rounded-md border border-f-ln2 px-3 py-1.5 text-f-tx hover:border-f-am"
          >
            Try again
          </button>
        </div>
      );
    return <div className="mx-auto mt-24 h-8 w-8 animate-spin rounded-full border-2 border-f-ln2 border-t-f-am" />;
  }
  const props = {
    snap: q.data,
    prevOi: prev.data,
    updatedAt: q.updatedAt,
    now,
    live: q.live,
    failed: q.isError,
    slowed: limited(q.error),
    onExpiry: setExpiry,
    paper,
  };
  if (desktop) return <DeskLive {...props} />;
  return (
    <PhoneLive
      {...props}
      view={view}
      go={(v: PhoneView, replace?: boolean) => router[replace ? "replace" : "push"](pathname + viewQuery(v), { scroll: false })}
      back={() => router.back()}
    />
  );
}

const NO_ROWS: never[] = [];

function friendly(error: unknown): string {
  const msg = error instanceof Error ? error.message : "";
  if (/timed out|network|fetch|502|504/i.test(msg)) return "Couldn't reach Angel. The network looks slow.";
  return msg || "Couldn't load the option chain.";
}
