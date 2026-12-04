"use client";

import { usePathname, useRouter, useSearchParams } from "next/navigation";
import { useState } from "react";

import { RequireLogin } from "@/components/auth/require-login";
import { DesktopLive } from "@/components/fno/live/desktop";
import { PhoneLive } from "@/components/fno/live/phone";
import { useDesktop } from "@/hooks/use-desktop";
import { limited, useFnoLive, useNow, usePrevOi } from "@/hooks/use-fno-live";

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
  const opt = desktop ? null : params.get("opt");
  const [expiry, setExpiry] = useState<string | undefined>(undefined);
  const q = useFnoLive(expiry, opt ?? undefined);
  const prev = usePrevOi(q.data?.expiry);
  const now = useNow();

  if (!q.data) {
    if (q.error) return <p className="mt-24 px-6 text-center text-sm text-red-400">{(q.error as Error).message}</p>;
    return <div className="mx-auto mt-24 h-8 w-8 animate-spin rounded-full border-2 border-f-ln2 border-t-f-am" />;
  }
  const props = {
    snap: q.data,
    prevOi: prev.data,
    updatedAt: q.dataUpdatedAt,
    now,
    live: q.live,
    failed: q.isError,
    slowed: limited(q.error),
    onExpiry: setExpiry,
  };
  if (desktop) return <DesktopLive {...props} />;
  return (
    <PhoneLive
      {...props}
      opt={opt}
      openOpt={(token) => router[opt ? "replace" : "push"](`${pathname}?opt=${token}`, { scroll: false })}
      closeOpt={() => router.back()}
    />
  );
}
