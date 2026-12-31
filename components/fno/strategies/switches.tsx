"use client";

import { useMutation, useQueryClient } from "@tanstack/react-query";
import { createContext, useContext } from "react";

import { endpoints } from "@/lib/api";
import type { StrategyCard } from "@/lib/fno/strategies";

export type Kind = "testing" | "alerts" | "auto";
export type Cards = { items: StrategyCard[]; owner: boolean };

const ICON: Record<Kind, string> = {
  testing: "M9 3h6M10 3v6l-5 9a2 2 0 0 0 2 3h10a2 2 0 0 0 2-3l-5-9V3M7.5 15h9",
  alerts: "M6 9a6 6 0 0 1 12 0c0 6 2 7 2 7H4s2-1 2-7M10 20h4",
  auto: "M3 7h16a2 2 0 0 1 2 2v9a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2V7a2 2 0 0 1 2-2h11M16 13.5h1",
};
const NAME: Record<Kind, string> = { testing: "Testing", alerts: "Telegram alert", auto: "Auto buy" };
const KINDS: Kind[] = ["testing", "alerts", "auto"];

function Icon({ kind, className }: { kind: Kind; className: string }) {
  return (
    <svg viewBox="0 0 24 24" className={className} fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden>
      <path d={ICON[kind]} />
    </svg>
  );
}

type Flip = { kind: Kind; key: string | null; on: boolean }; // key null: every strategy (testing only)
type Switches = { owner: boolean; flip: (v: Flip) => void; error: Error | null };
const Ctx = createContext<Switches | null>(null);

/** One place for the three switches: shown at once, put back if the server refuses. */
export function SwitchProvider({ owner, children }: { owner: boolean; children: React.ReactNode }) {
  const qc = useQueryClient();
  const m = useMutation({
    mutationFn: async ({ kind, key, on }: Flip) => {
      if (kind === "testing") {
        await endpoints.fnoTesting(key, on);
        return null;
      }
      return kind === "alerts" ? endpoints.fnoStrategyAlerts(key!, on) : endpoints.fnoCallAuto(key!, on);
    },
    onMutate: async ({ kind, key, on }) => {
      await qc.cancelQueries({ queryKey: ["fno-strategies"] });
      qc.setQueryData<Cards>(["fno-strategies"], (d) => d && { ...d, items: d.items.map((c) => (key === null || c.key === key ? { ...c, [kind]: on } : c)) });
    },
    onSuccess: (calls, { kind }) => {
      if (calls) qc.setQueryData(["fno-calls"], calls);
      else void qc.invalidateQueries({ queryKey: ["fno-calls"] });
      if (kind === "alerts") void qc.invalidateQueries({ queryKey: ["fno-strategies"] }); // "Live" comes from this switch
    },
    onError: () => void qc.invalidateQueries({ queryKey: ["fno-strategies"] }),
  });
  return <Ctx.Provider value={{ owner, flip: m.mutate, error: m.error }}>{children}</Ctx.Provider>;
}

function useSwitches(): Switches {
  const v = useContext(Ctx);
  if (!v) throw new Error("SwitchProvider is missing");
  return v;
}

export function SwitchError() {
  const { error } = useSwitches();
  return error && <p className="mb-3 text-xs text-f-dn" role="alert">{error.message}</p>;
}

function Track({ on }: { on: boolean }) {
  return (
    <i className={`relative h-[22px] w-[38px] flex-none rounded-full transition-colors ${on ? "bg-f-up" : "bg-f-ln2"}`} aria-hidden>
      <i className={`absolute top-[3px] size-4 rounded-full bg-[#fff] transition-all ${on ? "left-[19px]" : "left-[3px]"}`} />
    </i>
  );
}

function Tile({ kind, on, small = false }: { kind: Kind; on: boolean; small?: boolean }) {
  return (
    <span className={`grid flex-none place-items-center ${small ? "size-[30px] rounded-[9px]" : "size-9 rounded-[10px]"} ${on ? "bg-f-up text-[#fff]" : "bg-f-ln text-f-mu"}`}>
      <Icon kind={kind} className="size-[18px]" />
    </span>
  );
}

/** The three small switches of a strategy in the list. */
export function SwitchIcons({ c, big = false }: { c: StrategyCard; big?: boolean }) {
  const { owner, flip } = useSwitches();
  return (
    <span className="relative z-10 flex flex-none justify-end gap-1.5">
      {KINDS.map((kind) => {
        const on = c[kind];
        const cls = !on ? "border-f-ln text-f-z" : kind === "auto" ? "border-f-up bg-f-up text-[#fff]" : "border-f-ln bg-f-ln text-f-tx";
        return (
          <button
            key={kind}
            type="button"
            role="switch"
            aria-checked={on}
            aria-label={`${NAME[kind]}: ${c.name}`}
            title={`${NAME[kind]}: ${on ? "on" : "off"}`}
            disabled={kind === "alerts" && !owner}
            onClick={() => flip({ kind, key: c.key, on: !on })}
            className={`grid place-items-center border transition-colors enabled:hover:border-f-mu ${big ? "size-9 rounded-[10px]" : "size-[30px] rounded-[9px]"} ${cls}`}
          >
            <Icon kind={kind} className={big ? "size-[17px]" : "size-[15px]"} />
          </button>
        );
      })}
    </span>
  );
}

function hint(kind: Kind, on: boolean, owner: boolean): string {
  if (kind === "testing") return on ? "Signals show in Calls. No money is used" : "Turn on to see its signals in Calls";
  if (kind === "auto") return on ? "Buys 2 lots from your wallet on every signal" : "Turn on to buy 2 lots from your wallet";
  if (!owner) return on ? "On, set by the owner" : "Off, set by the owner";
  return on ? "Calls come on Telegram" : "Turn on to get calls on Telegram";
}

/** The three switches on the strategy's own page. */
export function SwitchCards({ c }: { c: StrategyCard }) {
  const { owner, flip } = useSwitches();
  return (
    <div className="my-4">
      <div className="grid gap-2">
        {KINDS.map((kind) => {
          const on = c[kind];
          return (
            <button
              key={kind}
              type="button"
              role="switch"
              aria-checked={on}
              aria-label={NAME[kind]}
              disabled={kind === "alerts" && !owner}
              onClick={() => flip({ kind, key: c.key, on: !on })}
              className={`flex items-center gap-3 rounded-xl border px-3 py-2.5 text-left transition-colors ${on ? "border-f-up" : "border-f-ln2 enabled:hover:border-f-mu"}`}
            >
              <Tile kind={kind} on={on} />
              <span className="min-w-0 flex-1">
                <b className="block text-sm font-semibold">{NAME[kind]}</b>
                <span className="block text-xs leading-snug text-f-mu">{hint(kind, on, owner)}</span>
              </span>
              <Track on={on} />
            </button>
          );
        })}
      </div>
      {(c.auto || c.alerts) && !c.passed && (
        <p className="mt-2.5 text-xs text-amber-500">
          This strategy has not passed its test{Number(c.test?.pnl ?? 0) < 0 ? " and lost money since 2025" : ""}.
        </p>
      )}
    </div>
  );
}

/** One click: testing on (or off) for every strategy. */
export function TestingAll({ items, wide }: { items: StrategyCard[]; wide: boolean }) {
  const { flip } = useSwitches();
  const n = items.filter((c) => c.testing).length;
  const all = n === items.length;
  return (
    <button
      type="button"
      role="switch"
      aria-checked={all}
      aria-label="Testing for all strategies"
      onClick={() => flip({ kind: "testing", key: null, on: !all })}
      className={`flex items-center gap-3 rounded-xl border border-f-ln px-3 py-2 text-left transition-colors hover:border-f-mu ${wide ? "ml-auto min-w-[340px]" : "mb-3.5 w-full"}`}
      data-testid="testing-all"
    >
      <Tile kind="testing" on={all} small />
      <span className="min-w-0 flex-1">
        <b className="block text-[13px] font-semibold">Testing: {all ? `all ${n} on` : `${n} of ${items.length} on`}</b>
        <span className="block text-xs text-f-mu">Signals show in Calls. No money is used.</span>
      </span>
      <Track on={all} />
    </button>
  );
}
