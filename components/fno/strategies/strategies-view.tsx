"use client";

import { useQuery } from "@tanstack/react-query";
import { useSearchParams } from "next/navigation";
import { useCallback, useRef, useState } from "react";

import { BookShell, Loading } from "@/components/fno/book/shell";
import { StrategyPage } from "@/components/fno/strategies/detail";
import { StrategyList, type View } from "@/components/fno/strategies/list";
import { SwitchError, SwitchProvider, TestingAll } from "@/components/fno/strategies/switches";
import { fullDay } from "@/components/fno/strategies/trades";
import { endpoints } from "@/lib/api";
import { TEST_SIZE } from "@/lib/fno/strategies";

/** The strategy list, or one strategy's own page (?s=<key>). */
export function FnoStrategiesView() {
  return <BookShell tab="Strategies">{(desktop) => <Strategies desktop={desktop} />}</BookShell>;
}

function Strategies({ desktop }: { desktop: boolean }) {
  const pick = useSearchParams().get("s");
  const [view, setView] = useState<View>({ filter: "All", type: "All types", sort: "avg" });
  const at = useRef(0); // where the list was scrolled, for Back
  const scroller = useCallback((el: HTMLElement | null) => {
    const box = el && scrollBox(el);
    if (!box) return;
    box.scrollTop = at.current;
    const save = () => (at.current = box.scrollTop);
    box.addEventListener("scroll", save, { passive: true });
    return () => {
      box.removeEventListener("scroll", save);
      box.scrollTop = 0;
    };
  }, []);
  const q = useQuery({ queryKey: ["fno-strategies"], queryFn: endpoints.fnoStrategies });
  if (!q.data) return <Loading error={q.error} />;
  const { items, owner } = q.data;
  const last = items.reduce((a, c) => (c.last_day && c.last_day > a ? c.last_day : a), "");
  const list = <StrategyList items={items} desktop={desktop} view={view} setView={setView} />;
  return (
    <SwitchProvider owner={owner}>
      {pick ? (
        <StrategyPage c={items.find((c) => c.key === pick)} desktop={desktop} />
      ) : desktop ? (
        <>
          <div className="mb-3 flex items-center gap-4">
            <h1 className="text-xl font-bold">Strategies</h1>
            <p className="min-w-0 text-[13px] text-f-mu">
              {last && `Data up to ${fullDay(last)}`}
              <span className="block text-xs text-f-z" data-testid="test-size">
                {TEST_SIZE}
              </span>
            </p>
            <TestingAll items={items} wide />
          </div>
          <SwitchError />
          <section ref={scroller} data-scroll className="@container min-h-0 flex-1 overflow-y-auto overscroll-contain rounded-xl border border-f-ln bg-f-pn px-4 pb-4 pt-3.5" data-testid="strategy-box">
            {list}
          </section>
        </>
      ) : (
        <div ref={scroller}>
          <h1 className="mt-4 text-xl font-bold">Strategies</h1>
          <p className="mb-3 mt-1 text-xs text-f-z" data-testid="test-size">
            {TEST_SIZE}
          </p>
          <TestingAll items={items} wide={false} />
          <SwitchError />
          {list}
        </div>
      )}
    </SwitchProvider>
  );
}

/** The element that scrolls the list: its own box on desktop, the page's column on phones. */
function scrollBox(el: HTMLElement): HTMLElement | null {
  return el.dataset.scroll !== undefined ? el : el.parentElement;
}
