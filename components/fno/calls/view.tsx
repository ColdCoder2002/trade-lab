"use client";

import { useQuery, useQueryClient } from "@tanstack/react-query";
import { useMemo, useState } from "react";

import { BookShell, Loading } from "@/components/fno/book/shell";
import { Legend, Seg } from "@/components/fno/calls/bits";
import { History } from "@/components/fno/calls/history";
import { useCallsLive } from "@/components/fno/calls/hits";
import { Row, TableHead } from "@/components/fno/calls/rows";
import { RunningCard } from "@/components/fno/calls/running";
import { Settings } from "@/components/fno/calls/settings";
import { Summary } from "@/components/fno/calls/summary";
import { endpoints } from "@/lib/api";
import type { FnoCalls } from "@/lib/fno/book";
import { running, summary, todayItems, withHits } from "@/lib/fno/calls";
import { fmtR } from "@/lib/fno/strategies";

export function FnoCallsView() {
  return <BookShell tab="Calls">{(desktop) => <Calls desktop={desktop} />}</BookShell>;
}

function Calls({ desktop }: { desktop: boolean }) {
  const qc = useQueryClient();
  const [tab, setTab] = useState<"today" | "history">("today");
  const q = useQuery({ queryKey: ["fno-calls"], queryFn: endpoints.fnoCalls, refetchInterval: 15_000 });
  if (!q.data) return <Loading error={q.error} />;
  const d = q.data;
  const lots = d.small_lots ?? 2;
  const settings = <Settings d={d} desktop={desktop} onChange={(v) => qc.setQueryData(["fno-calls"], v)} />;
  if (!desktop)
    return (
      <>
        <div className="sticky top-0 z-20 -mx-3 mb-3.5 flex items-center gap-5 border-b border-f-ln bg-f-bg px-4">
          <h1 className="sr-only">Calls</h1>
          {(
            [
              ["today", "Today"],
              ["history", "History"],
            ] as const
          ).map(([k, label]) => (
            <button
              key={k}
              type="button"
              aria-pressed={tab === k}
              onClick={() => setTab(k)}
              className={`-mb-px border-b-2 pb-2.5 pt-2 text-[15px] font-semibold ${tab === k ? "border-f-tx text-f-tx" : "border-transparent text-f-z"}`}
            >
              {label}
            </button>
          ))}
          <span className="ml-auto">{settings}</span>
        </div>
        <div className="px-1">{tab === "today" ? <Today d={d} lots={lots} desktop={false} /> : <History today={d.today} lots={lots} />}</div>
      </>
    );
  const panel = "min-h-0 overflow-y-auto overscroll-contain rounded-xl border border-f-ln bg-f-pn p-4 @container";
  return (
    <>
      <div className="mb-3.5 flex items-center gap-4">
        <h1 className="text-xl font-bold">Calls</h1>
        <p className="mr-auto text-[13px] text-f-mu" data-testid="calls-score">
          {d.score.calls > 0 && `Last 30 days: ${d.score.calls} calls closed · ${Math.round((d.score.wins * 100) / d.score.calls)}% won${d.score.avg_r === null ? "" : ` · average ${fmtR(d.score.avg_r)}`}`}
        </p>
        {settings}
      </div>
      <div className="grid min-h-0 flex-1 grid-cols-[minmax(0,1.55fr)_minmax(0,1fr)] grid-rows-1 gap-4">
        <section className={panel} aria-label="Today">
          <Today d={d} lots={lots} desktop />
        </section>
        <section className={panel} aria-label="History">
          <History today={d.today} lots={lots} title="History" />
        </section>
      </div>
    </>
  );
}

/** Running calls first on phones; on desktop the day's numbers sit above them. */
function Today({ d, lots, desktop }: { d: FnoCalls; lots: number; desktop: boolean }) {
  const { hits } = useCallsLive();
  const [show, setShow] = useState<"all" | "calls">("all");
  const all = useMemo(() => withHits(todayItems(d), hits), [d, hits]);
  const items = show === "all" ? all : all.filter((i) => i.kind === "call");
  const live = items.filter(running);
  const done = items.filter((i) => !running(i));
  const filter = (
    <Seg
      label="Show"
      testId="calls-filter"
      value={show}
      onChange={setShow}
      options={[
        ["all", `All ${all.length}`],
        ["calls", `Calls ${all.filter((i) => i.kind === "call").length}`],
      ]}
    />
  );
  const day = new Date(`${d.today}T00:00:00Z`).toLocaleDateString("en-GB", { weekday: "short", day: "2-digit", month: "short", timeZone: "UTC" });
  const sum = <Summary s={summary(items, lots)} label={`Closed today · ${lots} lots each, before charges`} wide={desktop} />;
  const cards = live.length > 0 && (
    <div className="mb-5">
      {live.map((i) => (
        <RunningCard key={i.key} i={i} small={lots} desktop={desktop} />
      ))}
    </div>
  );
  const none = items.length === 0 && <p className="py-6 text-sm text-f-mu">No calls today.</p>;
  return (
    <>
      {desktop && (
        <div className="mb-3 flex items-center gap-2">
          <h2 className="mr-auto text-sm font-semibold">
            Today <span className="ml-1 text-xs font-normal text-f-z">{day}</span>
          </h2>
          {filter}
        </div>
      )}
      {desktop ? (
        <>
          {sum}
          {cards}
        </>
      ) : (
        <>
          {cards}
          {sum}
          <div className="mb-1 flex items-center justify-between">
            <h2 className="text-sm font-semibold">Closed calls</h2>
            {filter}
          </div>
        </>
      )}
      {none}
      {done.length > 0 && (
        <>
          {desktop && <TableHead />}
          {done.map((i) => (
            <Row key={i.key} i={i} lots={lots} table={desktop} />
          ))}
          <Legend />
        </>
      )}
    </>
  );
}
