"use client";

import { useMutation, useQuery } from "@tanstack/react-query";
import { AnimatePresence, motion } from "motion/react";
import { useEffect, useMemo, useState } from "react";

import { endpoints } from "@/lib/api";
import { money, rupees } from "@/lib/format";
import { entryPrice, formError, legPrices, paise, qtyFor, riskReward, toRequest, type TicketForm } from "@/lib/paper/ticket";
import type { OrderKind, OrderRequest, PaperOrder } from "@/lib/paper/types";
import { levText } from "@/lib/paper/view";
import { useQuotes } from "@/hooks/live";
import { Change } from "@/components/common/price";
import { useToast } from "@/components/paper/toasts";
import { useRefreshPaper } from "@/components/paper/use-paper";

const KINDS: { id: OrderKind; label: string; hint: string }[] = [
  { id: "MARKET", label: "Market", hint: "Fill now at the best price" },
  { id: "LIMIT", label: "Limit", hint: "Fill only at your price or better" },
  { id: "SL", label: "SL", hint: "At the trigger, place a limit order" },
  { id: "SLM", label: "SL-M", hint: "At the trigger, fill at market" },
];
const AMOUNTS = [10_000, 25_000, 50_000, 100_000];

function useDebounced<T>(value: T, ms: number): T {
  const [v, setV] = useState(value);
  useEffect(() => {
    const id = setTimeout(() => setV(value), ms);
    return () => clearTimeout(id);
  }, [value, ms]);
  return v;
}

function Seg<T extends string>({ value, options, onChange, tone }: { value: T; options: { id: T; label: string; sub?: string }[]; onChange: (v: T) => void; tone: string }) {
  return (
    <div className="grid gap-1 rounded-xl bg-zinc-900 p-1" style={{ gridTemplateColumns: `repeat(${options.length}, minmax(0, 1fr))` }}>
      {options.map((o) => (
        <button
          key={o.id}
          type="button"
          onClick={() => onChange(o.id)}
          aria-pressed={value === o.id}
          className={`relative rounded-lg px-2 py-1.5 text-xs font-medium transition ${value === o.id ? "text-white" : "text-zinc-400 hover:text-zinc-200"}`}
        >
          {value === o.id && <motion.span layoutId={`seg-${options.map((x) => x.id).join("")}`} className={`absolute inset-0 rounded-lg ${tone}`} />}
          <span className="relative">
            {o.label}
            {o.sub && <span className={`block text-[10px] font-normal ${value === o.id ? "text-white/70" : "text-zinc-500"}`}>{o.sub}</span>}
          </span>
        </button>
      ))}
    </div>
  );
}

function Field({ label, value, onChange, disabled, suffix, autoFocus }: { label: string; value: string; onChange: (v: string) => void; disabled?: boolean; suffix?: string; autoFocus?: boolean }) {
  return (
    <label className={`block ${disabled ? "opacity-40" : ""}`}>
      <span className="text-[11px] text-zinc-500">{label}</span>
      <div className="mt-1 flex items-center rounded-lg border border-zinc-800 bg-zinc-900 focus-within:border-zinc-600">
        <input
          inputMode="decimal"
          value={value}
          disabled={disabled}
          autoFocus={autoFocus}
          onChange={(e) => onChange(e.target.value.replace(/[^\d.]/g, ""))}
          className="w-full min-w-0 bg-transparent px-3 py-2 text-sm tabular-nums outline-none"
        />
        {suffix && <span className="pr-3 text-xs text-zinc-500">{suffix}</span>}
      </div>
    </label>
  );
}

function Leg({
  label,
  on,
  toggle,
  value,
  onChange,
  mode,
  price,
  pnl,
  good,
}: {
  label: string;
  on: boolean;
  toggle: () => void;
  value: string;
  onChange: (v: string) => void;
  mode: "pct" | "price";
  price?: number;
  pnl?: number;
  good: boolean;
}) {
  return (
    <div className={`rounded-xl border p-3 transition ${on ? (good ? "border-emerald-500/40 bg-emerald-500/5" : "border-amber-500/40 bg-amber-500/5") : "border-zinc-800"}`}>
      <button type="button" onClick={toggle} className="flex w-full items-center justify-between text-sm">
        <span className="font-medium">{label}</span>
        <span className={`relative h-5 w-9 rounded-full transition ${on ? (good ? "bg-emerald-500" : "bg-amber-500") : "bg-zinc-700"}`}>
          <motion.span layout className={`absolute top-0.5 h-4 w-4 rounded-full bg-white ${on ? "right-0.5" : "left-0.5"}`} />
        </span>
      </button>
      <AnimatePresence initial={false}>
        {on && (
          <motion.div initial={{ height: 0, opacity: 0 }} animate={{ height: "auto", opacity: 1 }} exit={{ height: 0, opacity: 0 }} className="overflow-hidden">
            <div className="pt-2">
              <Field label={mode === "pct" ? "Distance from entry" : "Price"} value={value} onChange={onChange} suffix={mode === "pct" ? "%" : "₹"} />
              <p className="mt-1.5 flex justify-between text-[11px] tabular-nums text-zinc-500">
                <span>{price !== undefined ? `at ₹${money(price)}` : "—"}</span>
                {pnl !== undefined && <span className={good ? "text-emerald-400" : "text-red-400"}>{rupees(good ? pnl : -pnl, true)}</span>}
              </p>
            </div>
          </motion.div>
        )}
      </AnimatePresence>
    </div>
  );
}

export type TicketProps = {
  initial: TicketForm;
  name?: string;
  editing?: PaperOrder; // modify an open order instead of placing a new one
  source?: OrderRequest["source"];
  journalEntryId?: number;
  onClose: () => void;
};

/** Broker-style buy / sell ticket for paper orders. */
export function OrderTicket({ initial, name, editing, source = "manual", journalEntryId, onClose }: TicketProps) {
  const [f, setF] = useState<TicketForm>(initial);
  const set = (patch: Partial<TicketForm>) => setF((x) => ({ ...x, ...patch }));
  const quotes = useQuotes([f.symbol], 3000);
  const q = quotes.data?.quotes[0];
  const ltp = Number(q?.ltp ?? 0);
  const toast = useToast();
  const refresh = useRefreshPaper();
  const buy = f.side === "buy";

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => e.key === "Escape" && onClose();
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [onClose]);

  // Price fields start at the last price when they first appear.
  const pickKind = (kind: OrderKind) =>
    setF((x) => ({
      ...x,
      kind,
      price: (kind === "LIMIT" || kind === "SL") && !x.price && ltp ? paise(ltp) : x.price,
      trigger: (kind === "SL" || kind === "SLM") && !x.trigger && ltp ? paise(ltp * (x.side === "buy" ? 1.005 : 0.995)) : x.trigger,
    }));

  const error = ltp ? formError(f, ltp) : "Waiting for the live price…";
  const req = useMemo(() => (ltp && !error ? { ...toRequest(f, ltp, source), journal_entry_id: journalEntryId } : null), [f, ltp, error, source, journalEntryId]);
  const debounced = useDebounced(req, 350);
  const mtfInfo = useQuery({ queryKey: ["paper-mtf", f.symbol], queryFn: () => endpoints.paperMtf(f.symbol), staleTime: 10 * 60_000 });
  const mtfSub = !mtfInfo.data ? "pay later" : mtfInfo.data.eligible && mtfInfo.data.leverage ? `${levText(mtfInfo.data.leverage)} · pay later` : "not available";
  const preview = useQuery({
    queryKey: ["paper-preview", JSON.stringify(debounced)],
    queryFn: () => endpoints.paperPreview(debounced!),
    enabled: debounced !== null && !editing,
    staleTime: 10_000,
    retry: false,
  });
  const leverage = f.product === "CNC" ? 1 : Number(preview.data?.leverage ?? (f.product === "MTF" ? 4 : 5));
  const legs = ltp ? legPrices(f, ltp) : {};
  const rr = ltp ? riskReward(f, ltp) : {};
  const entry = ltp ? entryPrice(f, ltp) : 0;
  const qty = Math.floor(Number(f.qty) || 0);

  const submit = useMutation({
    mutationFn: () => {
      if (!req) throw new Error(error ?? "Check the order.");
      if (editing) {
        return endpoints.paperModify(editing.id, {
          qty: req.qty,
          // Limit -> Market (or any other type) changes the order type too
          kind: editing.role === "ENTRY" ? req.kind : undefined,
          price: req.price,
          trigger: req.trigger,
          target: req.target,
          stop: req.stop,
          clear_target: !req.target && !!editing.target,
          clear_stop: !req.stop && !!editing.stop,
        });
      }
      return endpoints.paperPlace(req);
    },
    onSuccess: (o) => {
      refresh();
      const what = `${o.side === "buy" ? "Buy" : "Sell"} ${o.qty} ${o.symbol}`;
      if (o.status === "FILLED") toast({ title: `${what} filled @ ${rupees(o.fill_price ?? "0")}`, tone: o.side === "buy" ? "good" : "bad" });
      else if (o.status === "REJECTED") toast({ title: `${what} rejected`, body: o.reason, tone: "bad" });
      else toast({ title: editing ? `Order updated: ${what}` : `Order placed: ${what}`, body: o.amo ? `Executes at the next open (${o.valid_day})` : "Waiting for your price", tone: "info" });
      onClose();
    },
  });

  const tone = buy ? "bg-emerald-600" : "bg-red-600";
  return (
    <div className="fixed inset-0 z-[90] flex items-end justify-center bg-black/60 sm:items-center sm:p-6" onMouseDown={onClose}>
      <motion.div
        role="dialog"
        aria-modal="true"
        aria-label={`${buy ? "Buy" : "Sell"} ${f.symbol}`}
        initial={{ opacity: 0, y: 30 }}
        animate={{ opacity: 1, y: 0 }}
        transition={{ type: "spring", stiffness: 380, damping: 32 }}
        onMouseDown={(e) => e.stopPropagation()}
        className="flex max-h-[94dvh] w-full flex-col overflow-hidden rounded-t-2xl border border-zinc-800 bg-zinc-950 shadow-2xl sm:max-w-md sm:rounded-2xl"
      >
        <div className={`relative px-4 pb-3 pt-4 transition-colors ${buy ? "bg-gradient-to-br from-emerald-600/30 to-emerald-900/10" : "bg-gradient-to-br from-red-600/30 to-red-900/10"}`}>
          <div className="flex items-start justify-between gap-3">
            <div className="min-w-0">
              <p className="text-[11px] uppercase tracking-wider text-zinc-400">{editing ? "Modify order" : "Paper order"} · NSE</p>
              <h2 className="truncate text-lg font-semibold">{f.symbol}</h2>
              {name && <p className="truncate text-xs text-zinc-400">{name}</p>}
            </div>
            <div className="text-right">
              <p className="text-lg font-semibold tabular-nums">{q ? `₹${money(q.ltp)}` : "…"}</p>
              {q && <Change change={q.change} pct={q.change_pct} className="text-xs" />}
            </div>
          </div>
          {!editing && (
            <div className="mt-3 grid grid-cols-2 gap-1 rounded-xl bg-black/30 p-1">
              {(["buy", "sell"] as const).map((s) => (
                <button
                  key={s}
                  type="button"
                  onClick={() => set({ side: s })}
                  aria-pressed={f.side === s}
                  className={`relative rounded-lg py-1.5 text-sm font-semibold uppercase tracking-wide ${f.side === s ? "on-accent" : "text-zinc-400"}`}
                >
                  {f.side === s && <motion.span layoutId="ticket-side" className={`absolute inset-0 rounded-lg ${s === "buy" ? "bg-emerald-600" : "bg-red-600"}`} />}
                  <span className="relative">{s}</span>
                </button>
              ))}
            </div>
          )}
        </div>

        <div className="min-h-0 flex-1 space-y-4 overflow-y-auto p-4">
          {!editing && (
            <Seg
              value={f.product}
              tone={tone}
              onChange={(product) => set({ product })}
              options={[
                { id: "MIS", label: "Intraday", sub: "MIS · 5x · till 15:15" },
                { id: "CNC", label: "Delivery", sub: "CNC · hold overnight" },
                { id: "MTF", label: "MTF", sub: mtfSub },
              ]}
            />
          )}

          <div className="grid grid-cols-2 gap-3">
            <div>
              <span className="text-[11px] text-zinc-500">Quantity</span>
              <div className="mt-1 flex items-center rounded-lg border border-zinc-800 bg-zinc-900">
                <button type="button" aria-label="Less" onClick={() => set({ qty: String(Math.max(1, qty - 1)) })} className="px-3 py-2 text-zinc-400 hover:text-white">
                  −
                </button>
                <input
                  aria-label="Quantity"
                  inputMode="numeric"
                  value={f.qty}
                  onChange={(e) => set({ qty: e.target.value.replace(/\D/g, "") })}
                  className="w-full min-w-0 bg-transparent py-2 text-center text-sm tabular-nums outline-none"
                />
                <button type="button" aria-label="More" onClick={() => set({ qty: String(qty + 1) })} className="px-3 py-2 text-zinc-400 hover:text-white">
                  +
                </button>
              </div>
            </div>
            <div className="text-right">
              <span className="text-[11px] text-zinc-500">Order value</span>
              <p className="mt-2 text-sm font-medium tabular-nums">{entry ? rupees(entry * qty) : "—"}</p>
            </div>
          </div>
          {!editing && (
            <div className="flex flex-wrap gap-1.5">
              {AMOUNTS.map((a) => (
                <button
                  key={a}
                  type="button"
                  disabled={!entry}
                  onClick={() => set({ qty: String(Math.max(1, qtyFor(a, entry, f.product, leverage))) })}
                  className="rounded-full border border-zinc-800 px-2.5 py-1 text-[11px] text-zinc-400 hover:border-zinc-600 hover:text-zinc-200"
                >
                  {a >= 100_000 ? `₹${a / 100_000}L` : `₹${a / 1000}k`}
                  {f.product === "CNC" ? "" : " margin"}
                </button>
              ))}
            </div>
          )}

          <div>
            <Seg value={f.kind} tone="bg-zinc-700" onChange={pickKind} options={KINDS.map((k) => ({ id: k.id, label: k.label }))} />
            <p className="mt-1.5 text-[11px] text-zinc-500">{KINDS.find((k) => k.id === f.kind)?.hint}</p>
          </div>
          {f.kind !== "MARKET" && (
            <div className="grid grid-cols-2 gap-3">
              <Field label="Limit price" value={f.price} onChange={(price) => set({ price })} disabled={f.kind === "SLM"} suffix="₹" />
              <Field label="Trigger price" value={f.trigger} onChange={(trigger) => set({ trigger })} disabled={f.kind === "LIMIT"} suffix="₹" />
            </div>
          )}

          {!(f.product !== "MIS" && f.side === "sell") && editing?.role !== "TARGET" && editing?.role !== "STOP" && (
            <div className="space-y-2">
              <div className="flex items-center justify-between">
                <span className="text-xs font-medium text-zinc-300">Target & stop-loss</span>
                <div className="flex rounded-lg bg-zinc-900 p-0.5 text-[11px]">
                  {(["pct", "price"] as const).map((m) => (
                    <button key={m} type="button" onClick={() => set({ legMode: m, target: "", stop: "" })} className={`rounded-md px-2 py-0.5 ${f.legMode === m ? "bg-zinc-700 text-white" : "text-zinc-400"}`}>
                      {m === "pct" ? "%" : "₹ price"}
                    </button>
                  ))}
                </div>
              </div>
              <div className="grid grid-cols-2 gap-2">
                <Leg label="Target" good on={f.useTarget} toggle={() => set({ useTarget: !f.useTarget })} value={f.target} onChange={(target) => set({ target })} mode={f.legMode} price={legs.target} pnl={rr.reward} />
                <Leg label="Stop-loss" good={false} on={f.useStop} toggle={() => set({ useStop: !f.useStop })} value={f.stop} onChange={(stop) => set({ stop })} mode={f.legMode} price={legs.stop} pnl={rr.risk} />
              </div>
              {rr.ratio !== undefined && (
                <p className="text-right text-[11px] text-zinc-500">
                  Risk : reward <span className="font-medium text-zinc-200">1 : {rr.ratio.toFixed(2)}</span>
                </p>
              )}
            </div>
          )}

          {!editing && (
            <div className="rounded-xl border border-zinc-800 bg-zinc-900/50 p-3 text-xs">
              {preview.data ? (
                <div className="space-y-1.5 tabular-nums">
                  {preview.data.amo && (
                    <p className="mb-2 rounded-lg bg-sky-500/10 px-2 py-1.5 text-sky-300">Market closed: runs at the next open ({preview.data.valid_day}).</p>
                  )}
                  <Row label={f.product === "CNC" ? "Funds needed" : f.product === "MTF" ? `Your money (${leverage}x)` : `Margin (${leverage}x)`} value={rupees(preview.data.margin)} />
                  {f.product === "MTF" && f.side === "buy" && preview.data.funded && (
                    <>
                      <Row label="Funded by broker" value={rupees(preview.data.funded)} />
                      <Row label="Interest (0.041% a day)" value={`${rupees(preview.data.interest_day ?? "0")} / day`} />
                    </>
                  )}
                  <Row label="Charges (approx.)" value={rupees(preview.data.charges)} />
                  <Row label="Available" value={rupees(preview.data.available)} strong />
                  {!preview.data.enough && <p className="text-red-400">Not enough funds for this order.</p>}
                </div>
              ) : preview.error ? (
                <p className="text-red-400">{(preview.error as Error).message}</p>
              ) : (
                <p className="text-zinc-500">{error ?? "Working out margin and charges…"}</p>
              )}
            </div>
          )}
          {submit.error && <p className="rounded-lg bg-red-500/10 px-3 py-2 text-xs text-red-300">{(submit.error as Error).message}</p>}
        </div>

        <div className="flex gap-2 border-t border-zinc-800 p-3 pb-[max(0.75rem,env(safe-area-inset-bottom))]">
          <button type="button" onClick={onClose} className="rounded-xl border border-zinc-800 px-4 py-2.5 text-sm text-zinc-300 hover:bg-zinc-900">
            Cancel
          </button>
          <motion.button
            type="button"
            whileTap={{ scale: 0.97 }}
            disabled={!req || submit.isPending}
            onClick={() => submit.mutate()}
            className={`flex-1 rounded-xl py-2.5 text-sm font-semibold on-accent shadow-lg transition disabled:opacity-40 ${buy ? "bg-emerald-600 shadow-emerald-900/40 hover:bg-emerald-500" : "bg-red-600 shadow-red-900/40 hover:bg-red-500"}`}
          >
            {submit.isPending ? "Sending…" : `${editing ? "Update" : buy ? "Buy" : "Sell"} ${qty || ""} ${f.symbol}`}
          </motion.button>
        </div>
      </motion.div>
    </div>
  );
}

function Row({ label, value, strong }: { label: string; value: string; strong?: boolean }) {
  return (
    <p className="flex justify-between">
      <span className="text-zinc-500">{label}</span>
      <span className={strong ? "font-medium text-zinc-100" : "text-zinc-300"}>{value}</span>
    </p>
  );
}
