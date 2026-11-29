"use client";

import { useEffect, useRef, useState } from "react";
import { createPortal } from "react-dom";

import { VIEWS, type DeliveryPrefs, type DeliveryView } from "@/lib/delivery";

const SWATCH: Record<DeliveryView, [string, string]> = {
  vol: ["▮", "text-emerald-400"],
  spike: ["◆", "text-amber-400"],
  strip: ["▬", "text-emerald-400"],
};

/** The yellow "D" in the chart header: delivery on / off, ▾ picks which of the three views show. */
export function DeliveryButton({ prefs, onChange, available }: { prefs: DeliveryPrefs; onChange: (p: DeliveryPrefs) => void; available: boolean }) {
  const [menu, setMenu] = useState<{ top: number; left: number } | null>(null);
  const box = useRef<HTMLDivElement>(null);
  const list = useRef<HTMLDivElement>(null);
  const openMenu = () => {
    const r = box.current?.getBoundingClientRect();
    if (!r || menu) return setMenu(null);
    setMenu({ top: r.bottom + 6, left: Math.max(8, Math.min(r.left, window.innerWidth - 296)) });
  };
  useEffect(() => {
    if (!menu) return;
    const close = (e: PointerEvent) => {
      const t = e.target as Node;
      if (!box.current?.contains(t) && !list.current?.contains(t)) setMenu(null);
    };
    const esc = (e: KeyboardEvent) => e.key === "Escape" && setMenu(null);
    window.addEventListener("pointerdown", close);
    window.addEventListener("keydown", esc);
    return () => {
      window.removeEventListener("pointerdown", close);
      window.removeEventListener("keydown", esc);
    };
  }, [menu]);

  const on = prefs.on && available;
  const toggleView = (v: DeliveryView) => {
    const views = prefs.views.includes(v) ? prefs.views.filter((x) => x !== v) : [...prefs.views, v];
    onChange({ on: views.length > 0, views });
  };
  return (
    <div ref={box} className="relative ml-1 shrink-0">
      <div
        className={`flex items-stretch overflow-hidden rounded-lg border transition-all duration-200 ${
          on ? "border-amber-400 shadow-[0_0_12px_rgba(245,158,11,0.35)]" : "border-amber-700"
        } ${available ? "" : "opacity-40"}`}
      >
        <button
          type="button"
          onClick={() => onChange({ ...prefs, on: !prefs.on })}
          disabled={!available}
          aria-pressed={on}
          aria-label="Delivery data"
          title={available ? "Delivery data (NSE): delivered volume, spikes, heat strip" : "Delivery data: daily (1D) chart only"}
          className={`grid h-7 w-7 place-items-center text-sm font-extrabold transition-colors ${on ? "bg-amber-400 text-zinc-950" : "text-amber-400 hover:bg-amber-400/10"}`}
        >
          D
        </button>
        <button
          type="button"
          onClick={openMenu}
          disabled={!available}
          aria-haspopup="menu"
          aria-expanded={menu !== null}
          aria-label="Delivery views"
          className={`grid h-7 w-5 place-items-center border-l text-[10px] ${on ? "border-amber-600 text-amber-300" : "border-amber-700 text-amber-600"}`}
        >
          ▾
        </button>
      </div>
      {menu && createPortal(
        <div ref={list} role="menu" aria-label="Delivery on the chart" style={menu} className="fixed z-[200] w-72 rounded-2xl border border-zinc-800 bg-zinc-950 p-1.5 shadow-2xl">
          <p className="px-2 pb-1 pt-0.5 text-xs text-zinc-500">Delivery on the chart</p>
          {VIEWS.map((v) => {
            const checked = prefs.views.includes(v.id);
            return (
              <button
                key={v.id}
                type="button"
                role="menuitemcheckbox"
                aria-checked={checked}
                onClick={() => toggleView(v.id)}
                className={`flex w-full items-start gap-2.5 rounded-xl p-2 text-left text-sm ${checked ? "bg-zinc-900 text-zinc-100" : "text-zinc-400 hover:bg-zinc-900"}`}
              >
                <span aria-hidden className={`grid h-6 w-6 shrink-0 place-items-center rounded-md border border-zinc-800 bg-zinc-900 text-xs ${SWATCH[v.id][1]}`}>{SWATCH[v.id][0]}</span>
                <span className="flex-1">
                  {v.label}
                  <span className="block text-xs leading-snug text-zinc-500">{v.about}</span>
                </span>
                <span className={`text-amber-400 ${checked ? "" : "invisible"}`} aria-hidden>
                  ✓
                </span>
              </button>
            );
          })}
        </div>,
        document.body,
      )}
    </div>
  );
}
