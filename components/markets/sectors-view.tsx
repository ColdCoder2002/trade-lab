"use client";

import { useQuery } from "@tanstack/react-query";
import { motion } from "motion/react";
import Link from "next/link";

import { money } from "@/lib/format";
import { endpoints, type IndexInfo } from "@/lib/api";
import { useQuotes } from "@/hooks/live";
import { changeClass, Skeleton } from "@/components/common/price";
import { Page, RequireLogin } from "@/components/auth/require-login";

export function SectorsView() {
  return (
    <RequireLogin>
      <Sectors />
    </RequireLogin>
  );
}

function Sectors() {
  const indices = useQuery({ queryKey: ["indices"], queryFn: endpoints.indices, staleTime: 10 * 60_000 });
  const list = indices.data ?? [];
  const quotes = useQuotes(
    list.map((i) => i.symbol),
    5000,
    list.length > 0,
  );
  const bySym = new Map((quotes.data?.quotes ?? []).map((q) => [q.symbol, q]));
  const group = (kind: IndexInfo["kind"]) =>
    list
      .filter((i) => i.kind === kind)
      .sort((a, b) => Number(bySym.get(b.symbol)?.change_pct ?? 0) - Number(bySym.get(a.symbol)?.change_pct ?? 0));

  return (
    <Page>
      <h1 className="text-2xl font-semibold tracking-tight">Sectors &amp; indices</h1>
      <p className="mt-1 text-sm text-zinc-500">Tap a card to see its chart and every stock in it.</p>
      {indices.isLoading && (
        <div className="mt-6 grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
          {Array.from({ length: 9 }, (_, i) => (
            <Skeleton key={i} className="h-24" />
          ))}
        </div>
      )}
      {(["sector", "broad"] as const).map((kind) => (
        <section key={kind} className="mt-8">
          <h2 className="mb-3 text-xs uppercase tracking-wide text-zinc-500">{kind === "sector" ? "Sectors" : "Broad market"}</h2>
          <motion.div
            className="grid gap-3 sm:grid-cols-2 lg:grid-cols-3"
            initial="hidden"
            animate="show"
            variants={{ show: { transition: { staggerChildren: 0.03 } } }}
          >
            {group(kind).map((i) => {
              const q = bySym.get(i.symbol);
              const pct = Number(q?.change_pct ?? 0);
              const strength = Math.min(1, Math.abs(pct) / 3);
              return (
                <motion.div key={i.symbol} variants={{ hidden: { opacity: 0, y: 10 }, show: { opacity: 1, y: 0 } }}>
                  <Link
                    href={`/index/${i.symbol}`}
                    className="group relative block overflow-hidden rounded-2xl border border-zinc-800 bg-zinc-950/60 p-4 transition-colors hover:border-zinc-600"
                  >
                    <span
                      aria-hidden
                      className="absolute inset-y-0 left-0 w-1"
                      style={{ background: pct >= 0 ? `rgba(34,197,94,${0.3 + strength * 0.7})` : `rgba(239,68,68,${0.3 + strength * 0.7})` }}
                    />
                    <div className="flex items-start justify-between gap-2">
                      <div>
                        <p className="font-medium">{i.name}</p>
                        <p className="text-xs text-zinc-500">{i.members > 0 ? `${i.members} stocks` : "Index"}</p>
                      </div>
                      <div className="text-right">
                        <p className="tabular-nums">{q ? money(q.ltp) : "—"}</p>
                        <p className={`text-sm tabular-nums ${q ? changeClass(q.change_pct) : "text-zinc-600"}`}>
                          {q ? `${pct >= 0 ? "+" : ""}${pct.toFixed(2)}%` : ""}
                        </p>
                      </div>
                    </div>
                  </Link>
                </motion.div>
              );
            })}
          </motion.div>
        </section>
      ))}
    </Page>
  );
}
