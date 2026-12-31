"use client";

import { useQuery, useQueryClient } from "@tanstack/react-query";
import Link from "next/link";
import { useEffect, useMemo, useRef, useState } from "react";

import { BookShell, Loading } from "@/components/fno/book/shell";
import { Legend, Seg } from "@/components/fno/calls/bits";
import { History } from "@/components/fno/calls/history";
import { useCallsLive } from "@/components/fno/calls/hits";
import { Row, TableHead } from "@/components/fno/calls/rows";
import { RunningCard } from "@/components/fno/calls/running";
import { Settings } from "@/components/fno/calls/settings";
import { Summary } from "@/components/fno/calls/summary";
import { useFnoPaper } from "@/hooks/use-fno-paper";
import { endpoints } from "@/lib/api";
import type { FnoCalls } from "@/lib/fno/book";
import { type CallItem, positionsOf, running, summary, todayItems, walletItems, walletMoney, withHits } from "@/lib/fno/calls";
import type { ChainRow } from "@/lib/fno/live";
import { markPrice } from "@/lib/fno/paper";
import { fmtR } from "@/lib/fno/strategies";

type Section = "testing" | "wallet";
const NO_ROWS: ChainRow[] = [];

export function FnoCallsView() {
  return <BookShell tab="Calls">{(desktop) => <Calls desktop={desktop} />}</BookShell>;
}

/** Two sections, today and history alike: Testing (every signal at the small lots, no money)
 * and My wallet (what the paper wallet really bought, after charges). */
function Calls({ desktop }: { desktop: boolean }) {
  const qc = useQueryClient();
  const [tab, setTab] = useState<"today" | "history">("today");
  const [section, setSection] = useState<Section>("testing");
  const q = useQuery({ queryKey: ["fno-calls"], queryFn: endpoints.fnoCalls, refetchInterval: 15_000 });
  if (!q.data) return <Loading error={q.error} />;
  const d = q.data;
  const lots = d.small_lots ?? 2;
  const wallet = section === "wallet";
  const settings = <Settings d={d} desktop={desktop} onChange={(v) => qc.setQueryData(["fno-calls"], v)} />;
  const sections = <Sections d={d} value={section} onChange={setSection} />;
  const today = wallet ? <Wallet d={d} desktop={desktop} /> : <Testing d={d} lots={lots} desktop={desktop} onWallet={() => setSection("wallet")} />;
  if (!desktop)
    return (
      <>
        <div className="sticky top-0 z-20 -mx-3 mb-3.5 flex items-center border-b border-f-ln bg-f-bg px-4">
          <h1 className="sr-only">Calls</h1>
          {sections}
          <span className="ml-auto">{settings}</span>
        </div>
        <div className="px-1">
          <div className="mb-4">
            <Seg
              label="Days"
              full
              value={tab}
              onChange={setTab}
              options={[
                ["today", "Today"],
                ["history", "History"],
              ]}
            />
          </div>
          {tab === "today" ? today : <History today={d.today} lots={lots} wallet={wallet} />}
        </div>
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
          <div className="mb-3.5 border-b border-f-ln">{sections}</div>
          {today}
        </section>
        <section className={panel} aria-label="History">
          <History today={d.today} lots={lots} title="History" wallet={wallet} />
        </section>
      </div>
    </>
  );
}

function Sections({ d, value, onChange }: { d: FnoCalls; value: Section; onChange: (s: Section) => void }) {
  const total = d.switches.length;
  const on = d.testing ?? total;
  const bought = useMemo(() => walletItems(todayItems(d)).length, [d]);
  const options: [Section, string, string][] = [
    ["testing", "Testing", on === total ? `All ${total} strategies` : `${on} of ${total} strategies`],
    ["wallet", "My wallet", String(bought)],
  ];
  return (
    <div role="group" aria-label="Section" className="-mb-px flex gap-6" data-testid="calls-sections">
      {options.map(([k, name, small]) => (
        <button
          key={k}
          type="button"
          aria-pressed={value === k}
          onClick={() => onChange(k)}
          className={`whitespace-nowrap border-b-2 pb-2.5 pt-1 text-[15px] font-semibold ${value === k ? "border-f-tx text-f-tx" : "border-transparent text-f-z hover:text-f-mu"}`}
        >
          {name} <span className={`ml-1 text-xs tabular-nums ${k === "testing" ? "max-[350px]:hidden" : ""}`}>{small}</span>
        </button>
      ))}
    </div>
  );
}

const dayName = (iso: string) => new Date(`${iso}T00:00:00Z`).toLocaleDateString("en-GB", { weekday: "short", day: "2-digit", month: "short", timeZone: "UTC" });

/** Running ones first on phones; on desktop the day's numbers sit above them. */
function Layout({ items, lots, desktop, day, filter, sum, card, none, doneTitle }: {
  items: CallItem[];
  lots: number;
  desktop: boolean;
  day: string;
  filter?: React.ReactNode;
  sum: React.ReactNode;
  card: (i: CallItem) => React.ReactNode;
  none: React.ReactNode;
  doneTitle: string;
}) {
  const live = items.filter(running);
  const done = items.filter((i) => !running(i));
  const cards = live.length > 0 && <div className="mb-5">{live.map(card)}</div>;
  return (
    <>
      {desktop ? (
        <>
          <div className="mb-3 flex items-center gap-2">
            <h2 className="mr-auto text-sm font-semibold">
              Today <span className="ml-1 text-xs font-normal text-f-z">{dayName(day)}</span>
            </h2>
            {filter}
          </div>
          {sum}
          {cards}
        </>
      ) : (
        <>
          {cards}
          {sum}
          {(done.length > 0 || filter) && (
            <div className="mb-1 flex items-center justify-between">
              <h2 className="text-sm font-semibold">{doneTitle}</h2>
              {filter}
            </div>
          )}
        </>
      )}
      {items.length === 0 && <div className="py-6 text-sm text-f-mu">{none}</div>}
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

const Note = ({ children }: { children: React.ReactNode }) => <p className="mb-3 text-xs text-f-mu">{children}</p>;

/** Every signal at the small lots; no money is used. */
function Testing({ d, lots, desktop, onWallet }: { d: FnoCalls; lots: number; desktop: boolean; onWallet: () => void }) {
  const { hits } = useCallsLive();
  const [show, setShow] = useState<"all" | "calls">("all");
  const all = useMemo(() => withHits(todayItems(d), hits).filter((i) => i.testing), [d, hits]);
  const items = show === "all" ? all : all.filter((i) => i.kind === "call");
  return (
    <>
      <Note>What {lots} lots would have made. No money is used.</Note>
      <Layout
        items={items}
        lots={lots}
        desktop={desktop}
        day={d.today}
        doneTitle="Closed calls"
        none="No calls today."
        sum={<Summary s={summary(items, lots)} label={`Closed today · ${lots} lots each, before charges`} wide={desktop} />}
        card={(i) => <RunningCard key={i.key} i={i} small={lots} desktop={desktop} onWallet={onWallet} />}
        filter={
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
        }
      />
    </>
  );
}

/** What the user's own paper wallet bought from the signals, with its real prices and charges. */
function Wallet({ d, desktop }: { d: FnoCalls; desktop: boolean }) {
  const qc = useQueryClient();
  const { paper, prices } = useFnoPaper(NO_ROWS, true);
  const items = useMemo(() => walletItems(todayItems(d), paper?.positions), [d, paper]);

  // a stop, target or exit filled in the wallet: read the trades again at once
  const held = paper?.positions.map((p) => `${p.token}:${p.qty}`).join();
  const was = useRef(held);
  useEffect(() => {
    if (was.current !== undefined && was.current !== held) void qc.invalidateQueries({ queryKey: ["fno-calls"] });
    was.current = held;
  }, [held, qc]);

  const priceOf = (i: CallItem) => {
    const held = positionsOf(i, paper?.positions ?? [])?.map((p) => markPrice(p, prices));
    return held && held.every((v) => v !== null) ? held.reduce((a, v) => a + v, 0) : null;
  };
  return (
    <div data-testid="calls-wallet">
      <Note>Strategy trades your Paper wallet bought, after charges.</Note>
      <Layout
        items={items}
        lots={0}
        desktop={desktop}
        day={d.today}
        doneTitle="Closed trades"
        none={
          <>
            <p>Nothing bought today.</p>
            <Link href="/fno/strategies" className="mt-1 inline-block font-semibold text-f-tx underline underline-offset-4">
              Choose strategies to buy automatically
            </Link>
          </>
        }
        sum={paper && <Summary s={summary(items, 0)} label="Closed today · after charges" wide={desktop} wallet={walletMoney(paper)} />}
        card={(i) => <RunningCard key={i.key} i={i} small={0} desktop={desktop} now={priceOf(i)} />}
      />
    </div>
  );
}
