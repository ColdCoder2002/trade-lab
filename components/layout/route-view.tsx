"use client";

import { useParams } from "next/navigation";

import type { Kind } from "@/lib/api";
import { InstrumentPage } from "@/components/instrument/instrument-view";

export function RouteView({ kind }: { kind: Kind }) {
  const { symbol } = useParams<{ symbol: string }>();
  return <InstrumentPage key={symbol} symbol={decodeURIComponent(symbol)} kind={kind} />;
}
