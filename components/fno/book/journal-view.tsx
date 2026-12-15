"use client";

import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { AnimatePresence, motion } from "motion/react";
import Link from "next/link";
import { useSearchParams } from "next/navigation";
import { useMemo, useState, type ReactNode } from "react";

import { BookShell, Loading, money, Panel, PaperTabs, tone } from "@/components/fno/book/shell";
import { endpoints } from "@/lib/api";
import { capitalPct, capitalUsed, CLOSED_BY, TRADING_CAPITAL, type FnoNote, type FnoTrip } from "@/lib/fno/book";
import { dayLabel } from "@/lib/fno/sim";

export function FnoJournalView() {
  return <BookShell tab="Paper">{(desktop) => <Journal desktop={desktop} />}</BookShell>;
}

function istDay(ts: number): string {
  return new Date(ts * 1000 + 330 * 60_000).toISOString().slice(0, 10);
}

function hm(ts: number): string {
  return new Date(ts * 1000).toLocaleTimeString("en-GB", { timeZone: "Asia/Kolkata", hour: "2-digit", minute: "2-digit" });
}

function name(t: FnoTrip): string {
  const exp = new Date(`${t.expiry}T00:00:00Z`).toLocaleDateString("en-GB", { day: "2-digit", month: "short", timeZone: "UTC" }).toUpperCase();
  return `NIFTY ${exp} ${Number(t.strike)} ${t.opt}`;
}

function Journal({ desktop }: { desktop: boolean }) {
  const params = useSearchParams();
  const only = params.get("day");
  const q = useQuery({ queryKey: ["fno-journal"], queryFn: endpoints.fnoJournal });
  const trips = useMemo(() => {
    const all = q.data?.trips ?? [];
    return only ? all.filter((t) => istDay(t.opened_ts) === only || (t.closed_ts !== null && istDay(t.closed_ts) === only)) : all;
  }, [q.data, only]);
  const [picked, setPicked] = useState<number | null>(null);
  const [opened, setOpened] = useState<Set<string>>(() => new Set(only ? [only] : []));
  if (!q.data) return <Loading error={q.error} />;
  const sel = trips.find((t) => t.order_id === picked);
  const days = groupByDay(trips);
  const flip = (d: string) =>
    setOpened((old) => {
      const next = new Set(old);
      if (next.has(d)) next.delete(d);
      else next.add(d);
      return next;
    });
  const head = (
    <div className="flex flex-wrap items-center gap-2 pt-1">
      <PaperTabs on="Journal" />
      {only && (
        <Link href="/fno/journal" className="rounded-full border border-f-ln2 px-3 py-1 text-xs font-semibold text-f-mu hover:text-f-tx">
          {dayLabel(only)} ✕
        </Link>
      )}
      <span className="text-xs text-f-z">
        {trips.length} trade{trips.length === 1 ? "" : "s"} · {trips.filter((t) => t.note?.why).length} with notes
      </span>
    </div>
  );
  if (trips.length === 0)
    return (
      <>
        {head}
        <p className="mt-16 text-center text-sm text-f-mu">No trades {only ? "on this day" : "yet"}.</p>
      </>
    );
  if (!desktop)
    return (
      <>
        {head}
        <div className="mt-3 flex flex-col gap-4">
          {days.map(([d, list]) => (
            <Day key={d} day={d} list={list} open={opened.has(d)} flip={() => flip(d)}>
              <div className="flex flex-col gap-2 pt-2">
                {list.map((t) => (
                  <PhoneTrip key={t.order_id} t={t} open={picked === t.order_id} toggle={() => setPicked(picked === t.order_id ? null : t.order_id)} />
                ))}
              </div>
            </Day>
          ))}
        </div>
      </>
    );
  return (
    <>
      {head}
      <div className="mt-4 grid min-h-0 flex-1 grid-cols-[minmax(0,1fr)_minmax(360px,560px)] grid-rows-1 gap-4">
        <div className="flex min-h-0 min-w-0 flex-col gap-2 overflow-y-auto overscroll-contain">
          {days.map(([d, list]) => (
            <Day key={d} day={d} list={list} open={opened.has(d)} flip={() => flip(d)}>
              <div className="mt-2 overflow-hidden rounded-xl border border-f-ln bg-f-pn">
                {list.map((t) => (
                  <Row key={t.order_id} t={t} on={sel?.order_id === t.order_id} pick={() => setPicked(t.order_id)} />
                ))}
              </div>
            </Day>
          ))}
        </div>
        <div className="min-h-0 overflow-y-auto overscroll-contain">
          {sel ? (
            <Detail key={sel.order_id} t={sel} />
          ) : (
            <p className="rounded-xl border border-dashed border-f-ln p-6 text-center text-sm text-f-mu">Open a date and pick a trade.</p>
          )}
        </div>
      </div>
    </>
  );
}

function groupByDay(trips: FnoTrip[]): [string, FnoTrip[]][] {
  const out = new Map<string, FnoTrip[]>();
  for (const t of trips) {
    const d = istDay(t.closed_ts ?? t.opened_ts);
    out.set(d, [...(out.get(d) ?? []), t]);
  }
  return [...out.entries()];
}

function Day({ day, list, open, flip, children }: { day: string; list: FnoTrip[]; open: boolean; flip: () => void; children: ReactNode }) {
  const net = list.reduce((n, t) => n + (t.closed_ts !== null ? Number(t.net) : 0), 0);
  return (
    <section>
      <button
        type="button"
        onClick={flip}
        aria-expanded={open}
        data-testid={`day-${day}`}
        className={`flex w-full items-center gap-3 rounded-xl border px-3.5 py-3 text-left ${open ? "border-f-ln2 bg-f-pn2" : "border-f-ln bg-f-pn hover:bg-f-pn2/60"}`}
      >
        <span className={`text-xs text-f-z transition-transform ${open ? "rotate-90" : ""}`}>▶</span>
        <span className="text-sm font-semibold">{dayLabel(day)}</span>
        <span className="text-xs text-f-z">
          {list.length} trade{list.length === 1 ? "" : "s"}
        </span>
        <span className={`ml-auto font-fmono text-sm font-bold tabular-nums ${tone(net)}`}>{money(Math.round(net), true)}</span>
      </button>
      <AnimatePresence initial={false}>
        {open && (
          <motion.div initial={{ height: 0 }} animate={{ height: "auto" }} exit={{ height: 0 }} className="overflow-hidden">
            {children}
          </motion.div>
        )}
      </AnimatePresence>
    </section>
  );
}

function Badge({ t }: { t: FnoTrip }) {
  if (t.closed_ts === null) return <span className="rounded bg-f-am/15 px-1.5 py-0.5 text-[10px] font-bold text-f-am">OPEN</span>;
  return <span className="text-[11px] text-f-z">{CLOSED_BY[t.closed_by ?? ""] ?? t.closed_by}</span>;
}

function Row({ t, on, pick }: { t: FnoTrip; on: boolean; pick: () => void }) {
  return (
    <button
      type="button"
      onClick={pick}
      aria-pressed={on}
      className={`flex w-full items-center gap-3 border-b border-f-ln px-3.5 py-2.5 text-left last:border-b-0 ${on ? "bg-f-pn2" : "hover:bg-f-pn2/60"}`}
      data-testid={`trip-${t.order_id}`}
    >
      <span className={`h-8 w-1 flex-none rounded-full ${t.closed_ts === null ? "bg-f-am" : Number(t.net) >= 0 ? "bg-f-up" : "bg-f-dn"}`} />
      <div className="min-w-0 flex-1">
        <p className="truncate text-sm font-semibold">
          {name(t)} <span className="font-normal text-f-z">· {t.lots} lot{t.lots === 1 ? "" : "s"}</span>
        </p>
        <p className="truncate text-[11px] text-f-mu">
          {hm(t.opened_ts)} ₹{Number(t.avg_entry).toFixed(2)} → {t.avg_exit ? `₹${Number(t.avg_exit).toFixed(2)}` : "…"} · <Badge t={t} />
          {t.call && <span className="ml-1 text-f-am">· Call: {t.call}</span>}
        </p>
        {t.note?.why && <p className="mt-0.5 truncate text-[11px] italic text-f-z">“{t.note.why}”</p>}
      </div>
      <span className={`font-fmono text-sm font-bold tabular-nums ${t.closed_ts === null ? "text-f-z" : tone(t.net)}`}>
        {t.closed_ts === null ? "—" : money(t.net, true)}
      </span>
    </button>
  );
}

function PhoneTrip({ t, open, toggle }: { t: FnoTrip; open: boolean; toggle: () => void }) {
  return (
    <div className={`overflow-hidden rounded-xl border bg-f-pn ${open ? "border-f-ln2" : "border-f-ln"}`}>
      <Row t={t} on={false} pick={toggle} />
      <AnimatePresence initial={false}>
        {open && (
          <motion.div initial={{ height: 0 }} animate={{ height: "auto" }} exit={{ height: 0 }} className="overflow-hidden border-t border-f-ln">
            <div className="p-3">
              <Facts t={t} />
              <NoteForm t={t} />
            </div>
          </motion.div>
        )}
      </AnimatePresence>
    </div>
  );
}

function Facts({ t }: { t: FnoTrip }) {
  const used = capitalUsed(t.avg_entry, t.qty);
  const ret = used > 0 ? (Number(t.net) / used) * 100 : 0;
  const items: [string, string, string?][] = [
    ["Entry", `₹${Number(t.avg_entry).toFixed(2)} · ${hm(t.opened_ts)}`],
    ["Exit", t.avg_exit && t.closed_ts ? `₹${Number(t.avg_exit).toFixed(2)} · ${hm(t.closed_ts)}` : "Open"],
    ["Qty", `${t.qty} (${t.lots} lot${t.lots === 1 ? "" : "s"}) · ${t.product === "MIS" ? "Intraday" : "Overnight"}`],
    ["Closed by", t.closed_ts ? (CLOSED_BY[t.closed_by ?? ""] ?? t.closed_by ?? "") : "—"],
    ["Gross", money(t.gross, true), tone(t.gross)],
    ["Charges", money(t.charges)],
    ["Capital", `${money(used)} · ${capitalPct(used, TRADING_CAPITAL)}%`],
    ["Return", t.closed_ts ? `${ret >= 0 ? "+" : ""}${ret.toFixed(1)}%` : "—", t.closed_ts ? tone(ret) : undefined],
  ];
  return (
    <div className="grid grid-cols-2 gap-x-4 gap-y-1.5 text-xs">
      {items.map(([k, v, c]) => (
        <div key={k} className="flex justify-between gap-2">
          <span className="text-f-z">{k}</span>
          <span className={`text-right font-fmono tabular-nums ${c ?? ""}`}>{v}</span>
        </div>
      ))}
    </div>
  );
}

function Detail({ t }: { t: FnoTrip }) {
  return (
    <Panel
      title={name(t)}
      right={<span className={`font-fmono text-lg font-bold tabular-nums ${t.closed_ts === null ? "text-f-z" : tone(t.net)}`}>{t.closed_ts === null ? "Open" : money(t.net, true)}</span>}
    >
      {t.call && <p className="mb-2 text-xs font-semibold text-f-am">From call: {t.call}</p>}
      <Facts t={t} />
      <NoteForm t={t} />
    </Panel>
  );
}

function NoteForm({ t }: { t: FnoTrip }) {
  const qc = useQueryClient();
  const [note, setNote] = useState<FnoNote>(t.note ?? { why: "", review: "" });
  const saved = t.note ?? { why: "", review: "" };
  const dirty = note.why !== saved.why || note.review !== saved.review;
  const save = useMutation({
    mutationFn: () => endpoints.fnoSaveNote(t.order_id, note),
    onSuccess: (n) => {
      qc.setQueryData<{ trips: FnoTrip[] }>(["fno-journal"], (old) =>
        old ? { trips: old.trips.map((x) => (x.order_id === t.order_id ? { ...x, note: n } : x)) } : old,
      );
    },
  });
  const area = "mt-1 w-full resize-y rounded-lg border border-f-ln bg-f-bg px-3 py-2 text-sm text-f-tx outline-none placeholder:text-f-z focus:border-f-ln2";
  return (
    <form
      className="mt-4 flex flex-col gap-3"
      onSubmit={(e) => {
        e.preventDefault();
        save.mutate();
      }}
    >
      <label className="text-xs font-semibold text-f-mu">
        Why I took it
        <textarea
          rows={3}
          maxLength={2000}
          value={note.why}
          onChange={(e) => setNote({ ...note, why: e.target.value })}
          placeholder="Setup, level, signal, plan for stop and target…"
          className={area}
        />
      </label>
      <label className="text-xs font-semibold text-f-mu">
        Review
        <textarea
          rows={3}
          maxLength={2000}
          value={note.review}
          onChange={(e) => setNote({ ...note, review: e.target.value })}
          placeholder="What went right or wrong, what to do next time…"
          className={area}
        />
      </label>
      <div className="flex items-center gap-3">
        <button
          type="submit"
          disabled={!dirty || save.isPending}
          className="rounded-lg bg-f-tx px-4 py-2 text-sm font-bold text-f-bg disabled:opacity-40"
        >
          {save.isPending ? "Saving…" : "Save"}
        </button>
        {save.isSuccess && !dirty && <span className="text-xs text-f-up">Saved</span>}
        {save.error && <span className="text-xs text-f-dn">{save.error.message}</span>}
      </div>
    </form>
  );
}
