"use client";

import { useMutation } from "@tanstack/react-query";
import { useEffect, useRef, useState } from "react";

import { Switch } from "@/components/fno/book/shell";
import { Sheet } from "@/components/fno/phone/ui";
import { endpoints } from "@/lib/api";
import { autoShown, type FnoCalls } from "@/lib/fno/book";

/** The settings button: pause, test mode and auto buying. A sheet on phones, a panel on desktop. */
export function Settings({ d, desktop, onChange }: { d: FnoCalls; desktop: boolean; onChange: (d: FnoCalls) => void }) {
  const [open, setOpen] = useState(false);
  const box = useRef<HTMLDivElement>(null);
  useEffect(() => {
    if (!open) return;
    const away = (e: MouseEvent) => {
      if (desktop && !box.current?.contains(e.target as Node)) setOpen(false);
    };
    const esc = (e: KeyboardEvent) => {
      if (e.key === "Escape") setOpen(false);
    };
    document.addEventListener("mousedown", away);
    document.addEventListener("keydown", esc);
    return () => {
      document.removeEventListener("mousedown", away);
      document.removeEventListener("keydown", esc);
    };
  }, [open, desktop]);
  return (
    <div ref={box} className="relative flex-none">
      <button type="button" aria-label="Call settings" aria-expanded={open} onClick={() => setOpen(!open)} className="grid size-9 place-items-center rounded-lg text-f-mu hover:bg-f-pn2 hover:text-f-tx">
        <svg viewBox="0 0 24 24" className="size-5" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" aria-hidden>
          <path d="M4 7h10M18 7h2M4 17h2M10 17h10" />
          <circle cx="16" cy="7" r="2" />
          <circle cx="8" cy="17" r="2" />
        </svg>
      </button>
      {desktop ? (
        open && (
          <div role="dialog" aria-label="Call settings" className="absolute right-0 top-11 z-50 max-h-[70vh] w-[340px] overflow-y-auto rounded-2xl border border-f-ln2 bg-f-pn p-4 shadow-2xl shadow-black/50">
            <Body d={d} onChange={onChange} />
          </div>
        )
      ) : (
        <Sheet open={open} onClose={() => setOpen(false)} label="Call settings">
          <Body d={d} onChange={onChange} />
        </Sheet>
      )}
    </div>
  );
}

function Body({ d, onChange }: { d: FnoCalls; onChange: (d: FnoCalls) => void }) {
  const [all, setAll] = useState(false);
  const pause = useMutation({ mutationFn: endpoints.fnoPauseCalls, onSuccess: onChange });
  const test = useMutation({ mutationFn: endpoints.fnoShadow, onSuccess: onChange });
  const auto = useMutation({ mutationFn: ({ key, on }: { key: string; on: boolean }) => endpoints.fnoCallAuto(key, on), onSuccess: onChange });
  const on = new Set(d.auto ?? []);
  const error = pause.error ?? test.error ?? auto.error;
  const list = all ? d.switches : autoShown(d);
  return (
    <div className="text-f-tx">
      <h2 className="text-[15px] font-semibold">Call settings</h2>
      <Line name="Pause today" on={d.paused} busy={pause.isPending} onChange={(v) => pause.mutate(v)} />
      {d.owner ? (
        <Line name="Test mode" sub="Telegram goes to the owner only" on={d.shadow} busy={test.isPending} onChange={(v) => test.mutate(v)} />
      ) : (
        d.shadow && <p className="py-2 text-xs text-f-mu">Test mode is on: calls show here but do not come on Telegram.</p>
      )}
      <h3 className="mt-3 text-[13px] font-semibold">Buy automatically in Paper · {on.size} on</h3>
      <p className="mt-0.5 text-xs text-f-z">{d.small_lots ?? 2} lots each time. Log in once every trading day.</p>
      <div data-testid="calls-auto">
        {list.map((s) => (
          <Line
            key={s.key}
            name={s.name}
            label={`Auto paper trade: ${s.name}`}
            sub={s.alerts ? "Telegram on" : undefined}
            on={on.has(s.key)}
            busy={auto.isPending}
            onChange={(v) => auto.mutate({ key: s.key, on: v })}
          />
        ))}
      </div>
      {(all || list.length < d.switches.length) && (
        <button type="button" onClick={() => setAll(!all)} className="mt-2 w-full rounded-lg border border-f-ln2 py-2 text-xs font-semibold text-f-mu hover:text-f-tx">
          {all ? "Show less" : `Show all ${d.switches.length}`}
        </button>
      )}
      {error && <p className="mt-2 text-xs text-f-dn">{error.message}</p>}
    </div>
  );
}

function Line({ name, label, sub, on, busy, onChange }: { name: string; label?: string; sub?: string; on: boolean; busy: boolean; onChange: (v: boolean) => void }) {
  return (
    <div className="flex items-center justify-between gap-3 py-2 text-[13px] font-medium">
      <span className="min-w-0">
        {name}
        {sub && <span className="block text-xs font-normal text-f-z">{sub}</span>}
      </span>
      <Switch on={on} onChange={onChange} disabled={busy} label={label ?? name} />
    </div>
  );
}
