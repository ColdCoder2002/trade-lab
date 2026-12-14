"use client";

import { useQuery, useQueryClient } from "@tanstack/react-query";
import Link from "next/link";
import { usePathname, useRouter, useSearchParams } from "next/navigation";
import { useEffect, useMemo, useState, type CSSProperties } from "react";

import { RequireLogin } from "@/components/auth/require-login";
import { DeskLive } from "@/components/fno/desk/desk-live";
import { PhoneLive } from "@/components/fno/phone/phone-live";
import { Sheet } from "@/components/fno/phone/ui";
import { SimCalls } from "@/components/fno/sim/sim-calls";
import {
  PhoneBarSlot,
  SimContext,
  useSim,
  type SimState,
} from "@/components/fno/sim/sim-context";
import { useDesktop } from "@/hooks/use-desktop";
import { useFnoPaper } from "@/hooks/use-fno-paper";
import {
  SIM_PAPER_KEY,
  endpoints,
  simPaperClient,
  type FnoSimPaper,
} from "@/lib/api";
import { readView, viewQuery, type PhoneView } from "@/lib/fno/phone";
import {
  clockLabel,
  dayLabel,
  SimDay,
  SPEEDS,
  step,
  timeOnDay,
  type SimDays,
  type Speed,
} from "@/lib/fno/sim";

const STATE_KEY = ["fno-sim-state"] as const;
const FRAME_MS = 250;
const PHONE_BAR_PX = 44;
const SWITCH_WARN =
  "The current day plays out to its close first: open intraday positions square off at 15:15.";

export function FnoSimView() {
  return (
    <RequireLogin>
      <Sim />
    </RequireLogin>
  );
}

function Sim() {
  const desktop = useDesktop();
  const qc = useQueryClient();
  const state = useQuery<FnoSimPaper>({
    queryKey: STATE_KEY,
    queryFn: () => endpoints.fnoSimSync(null),
    staleTime: Infinity,
  });
  const days = useQuery({
    queryKey: ["fno-sim-days"],
    queryFn: endpoints.fnoSimDays,
    staleTime: 10 * 60_000,
  });
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [runs, setRuns] = useState(0); // a restart of the same day starts a fresh clock

  const start = async (day: string) => {
    setBusy(true);
    setError(null);
    try {
      const snap = await endpoints.fnoSimStart(day);
      qc.setQueryData(STATE_KEY, snap);
      qc.setQueryData(SIM_PAPER_KEY, snap);
      setRuns((r) => r + 1);
    } catch (e) {
      setError(e instanceof Error ? e.message : "Couldn't start that day.");
    } finally {
      setBusy(false);
    }
  };

  if (state.error)
    return (
      <p className="mt-24 text-center text-sm text-f-dn">
        {state.error.message}
      </p>
    );
  if (!state.data || !days.data) return <Spinner />;
  const s = state.data;
  if (!s.sim_day || s.clock_ts === null)
    return (
      <DayPicker
        days={days.data.days}
        realFrom={days.data}
        busy={busy}
        error={error}
        onStart={start}
        desktop={desktop}
      />
    );
  return (
    <Running
      key={`${s.sim_day}-${runs}`}
      desktop={desktop}
      day={s.sim_day}
      startTs={s.clock_ts}
      days={days.data.days}
      realFrom={days.data}
      onStart={start}
      busy={busy}
      error={error}
    />
  );
}

function Spinner() {
  return (
    <div className="mx-auto mt-24 h-8 w-8 animate-spin rounded-full border-2 border-f-ln2 border-t-f-am" />
  );
}

type PriceFrom = Pick<SimDays, "real_from" | "bhav_from" | "packet">;

function priceNote(day: string, f: PriceFrom): string {
  if (f.real_from && day >= f.real_from) return "Real option prices";
  if (f.bhav_from && day >= f.bhav_from) return "NSE DayFit prices";
  return "Estimated option prices";
}

function DayPicker({
  days,
  realFrom,
  busy,
  error,
  onStart,
  desktop,
}: {
  days: string[];
  realFrom: PriceFrom;
  busy: boolean;
  error: string | null;
  onStart: (d: string) => void;
  desktop: boolean;
}) {
  return (
    <div
      className={`mx-auto rounded-xl border border-f-ln2 bg-f-pn p-6 text-f-tx ${desktop ? "mt-16 w-[420px]" : "mx-4 mt-4"}`}
      data-testid="sim-picker"
    >
      {!desktop && (
        <Link href="/fno" className="tap mb-3 block text-sm text-f-mu">
          ‹ Live
        </Link>
      )}
      <h1 className="text-lg font-bold">Market simulator</h1>
      <p className="mt-1 text-sm text-f-mu">
        Replay a past day with its chart, chain and levels. Trades go to a
        separate ₹5,00,000 simulator wallet (intraday).
      </p>
      <DayForm
        days={days}
        realFrom={realFrom}
        busy={busy}
        error={error}
        onStart={onStart}
        initial={days.at(-1) ?? ""}
      />
    </div>
  );
}

/** Day box + Random + what kind of prices that day has + Start. */
function DayForm({
  days,
  realFrom,
  busy,
  error,
  onStart,
  initial,
  warn,
}: {
  days: string[];
  realFrom: PriceFrom;
  busy: boolean;
  error: string | null;
  onStart: (d: string) => void;
  initial: string;
  warn?: string;
}) {
  const [day, setDay] = useState(initial);
  const known = useMemo(() => new Set(days), [days]);
  const ok = known.has(day);
  return (
    <>
      <label
        className="mt-5 block text-xs font-bold uppercase tracking-wide text-f-z"
        htmlFor="sim-day"
      >
        Day
      </label>
      <div className="mt-1 flex gap-2">
        <input
          id="sim-day"
          type="date"
          value={day}
          min={days[0]}
          max={days.at(-1)}
          onChange={(e) => setDay(e.target.value)}
          className="min-w-0 flex-1 rounded-md border border-f-ln2 bg-f-bar px-2 py-1.5 font-fmono text-sm"
        />
        <button
          type="button"
          onClick={() =>
            setDay(days[Math.floor(Math.random() * days.length)] ?? day)
          }
          className="rounded-md border border-f-ln2 px-3 text-xs text-f-mu hover:text-f-tx"
        >
          Random
        </button>
      </div>
      <p className="mt-2 text-xs text-f-z">
        {ok
          ? `${dayLabel(day)} · ${priceNote(day, realFrom)}`
          : "No session stored that day (weekend or holiday)."}
      </p>
      {warn && <p className="mt-3 text-xs text-f-am">{warn}</p>}
      {error && (
        <p role="alert" className="mt-3 text-sm text-f-dn">
          {error}
        </p>
      )}
      <button
        type="button"
        disabled={!ok || busy}
        onClick={() => onStart(day)}
        className="mt-5 w-full rounded-md bg-f-am py-2 text-sm font-bold text-f-on disabled:opacity-40"
      >
        {busy ? "Loading the day…" : "Start at 09:15"}
      </button>
    </>
  );
}

type RunningProps = {
  desktop: boolean;
  day: string;
  startTs: number;
  days: string[];
  realFrom: PriceFrom;
  busy: boolean;
  error: string | null;
  onStart: (d: string) => void;
};

function Running(props: RunningProps) {
  const q = useQuery({
    queryKey: ["fno-sim-day", props.day, props.realFrom.packet],
    queryFn: () => endpoints.fnoSimDay(props.day, props.realFrom.packet),
    staleTime: Infinity,
    gcTime: 30 * 60_000,
  });
  const day = useMemo(() => (q.data ? new SimDay(q.data) : null), [q.data]);
  if (q.error)
    return (
      <p className="mt-24 text-center text-sm text-f-dn">{q.error.message}</p>
    );
  if (!day) return <Spinner />;
  return <Clocked {...props} sd={day} />;
}

function Clocked({
  desktop,
  sd,
  startTs,
  days,
  realFrom,
  busy,
  error,
  onStart,
}: RunningProps & { sd: SimDay }) {
  const close = sd.p.close_ts;
  const [ts, setTs] = useState(
    Math.min(Math.max(startTs, sd.p.open_ts), close),
  );
  const [wantPlay, setPlaying] = useState(false);
  const [speed, setSpeed] = useState<Speed>(5);
  const whole = Math.floor(ts);
  const playing = wantPlay && whole < close; // stops by itself at 15:30

  useEffect(() => {
    if (!playing) return;
    let last = performance.now();
    const id = setInterval(() => {
      const now = performance.now();
      setTs((t) => step(t, now - last, speed, close));
      last = now;
    }, FRAME_MS);
    return () => clearInterval(id);
  }, [playing, speed, close]);

  // a new client each simulated second, so every wallet call carries the clock it was sent at
  const paper = useMemo(() => simPaperClient(() => whole), [whole]);
  const value: SimState = useMemo(
    () => ({ day: sd, ts: whole, paper }),
    [sd, whole, paper],
  );
  const jump = (to: number) => setTs((t) => Math.min(close, Math.max(t, to)));

  const bar: BarProps = {
    sd,
    ts: whole,
    playing,
    speed,
    onPlay: () => setPlaying(!playing),
    onSpeed: setSpeed,
    onJump: jump,
    days,
    realFrom,
    busy,
    error,
    onStart,
  };
  return (
    <SimContext.Provider value={value}>
      {desktop ? (
        <>
          <SimBar {...bar} />
          <SimDesk />
        </>
      ) : (
        <PhoneSim bar={bar} />
      )}
    </SimContext.Provider>
  );
}

/** The live desk fed by the replayed day (inside the simulator context). */
function SimDesk() {
  const sim = useSimOrThrow();
  const snap = useMemo(() => sim.day.snapshot(sim.ts), [sim.day, sim.ts]);
  const live = sim.ts < sim.day.p.close_ts;
  const paper = useFnoPaper(snap.rows, live);
  const at = sim.ts * 1000;
  return (
    <DeskLive
      snap={snap}
      prevOi={undefined}
      updatedAt={at}
      now={at}
      live={live}
      failed={false}
      slowed={false}
      onExpiry={() => {}}
      paper={paper}
      top={86}
    />
  );
}

/** The phone F&O screens fed by the replayed day; the URL holds the screen, as on /fno. */
/** Phone: on the home screen the SIM bar sits under the TradeLab header; elsewhere on top. */
function PhoneSim({ bar }: { bar: BarProps }) {
  const home = readView(useSearchParams()).name === "home";
  const node = <PhoneSimBar {...bar} />;
  return (
    <div style={{ "--sim-top": home ? "0px" : `${PHONE_BAR_PX}px` } as CSSProperties}>
      {!home && node}
      <PhoneBarSlot.Provider value={home ? node : null}>
        <SimPhone />
      </PhoneBarSlot.Provider>
    </div>
  );
}

function SimPhone() {
  const sim = useSimOrThrow();
  const router = useRouter();
  const pathname = usePathname();
  const view = readView(useSearchParams());
  const snap = useMemo(() => sim.day.snapshot(sim.ts), [sim.day, sim.ts]);
  const live = sim.ts < sim.day.p.close_ts;
  const paper = useFnoPaper(snap.rows, live);
  const at = sim.ts * 1000;
  return (
    <PhoneLive
      snap={snap}
      prevOi={undefined}
      updatedAt={at}
      now={at}
      live={live}
      failed={false}
      slowed={false}
      onExpiry={() => {}}
      paper={paper}
      view={view}
      go={(v: PhoneView, replace?: boolean) =>
        router[replace ? "replace" : "push"](pathname + viewQuery(v), {
          scroll: false,
        })
      }
      back={() => router.back()}
    />
  );
}

function useSimOrThrow(): SimState {
  const s = useSim();
  if (!s) throw new Error("SimDesk needs the simulator context");
  return s;
}

type BarProps = {
  sd: SimDay;
  ts: number;
  playing: boolean;
  speed: Speed;
  onPlay: () => void;
  onSpeed: (s: Speed) => void;
  onJump: (ts: number) => void;
  days: string[];
  realFrom: PriceFrom;
  busy: boolean;
  error: string | null;
  onStart: (d: string) => void;
};

function SimBar({
  sd,
  ts,
  playing,
  speed,
  onPlay,
  onSpeed,
  onJump,
  days,
  realFrom,
  busy,
  error,
  onStart,
}: BarProps) {
  const p = sd.p;
  const done = (ts - p.open_ts) / (p.close_ts - p.open_ts);
  const ended = ts >= p.close_ts;
  return (
    <div
      className="flex h-10 flex-none items-center gap-3 border-b border-f-ln bg-f-bar px-3 text-[13px]"
      data-testid="sim-bar"
    >
      <span className="rounded bg-f-am px-2 py-0.5 text-[11px] font-extrabold tracking-wide text-f-on">
        SIM
      </span>
      <b className="whitespace-nowrap">{dayLabel(p.day)}</b>
      <PriceBadge sd={sd} />
      <button
        type="button"
        onClick={onPlay}
        disabled={ended}
        aria-label={playing ? "Pause" : "Play"}
        className="grid h-7 w-9 place-items-center rounded-md bg-f-am font-bold text-f-on disabled:opacity-40"
      >
        {playing ? "❚❚" : "▶"}
      </button>
      <Speeds speed={speed} onSpeed={onSpeed} />
      <span
        className="font-fmono text-[15px] font-bold tabular-nums"
        data-testid="sim-clock"
      >
        {clockLabel(ts)}
      </span>
      <div
        className="h-1.5 w-28 overflow-hidden rounded-full bg-f-ln2"
        aria-hidden
      >
        <div
          className="h-full bg-f-am"
          style={{ width: `${Math.round(done * 100)}%` }}
        />
      </div>
      <JumpForm sd={sd} ts={ts} onJump={onJump} />
      <div className="ml-auto flex items-center gap-1">
        <SimCalls day={p.day} ts={ts} />
        {error && (
          <span role="alert" className="mr-2 text-xs text-f-dn">
            {error}
          </span>
        )}
        <ChangeDay
          sd={sd}
          days={days}
          realFrom={realFrom}
          busy={busy}
          error={error}
          onStart={onStart}
        />
      </div>
    </div>
  );
}

const BADGE = {
  recorded: {
    label: "Real option prices",
    tone: "border-f-up/50 text-f-up",
    title: "Recorded 5-minute option prices",
  },
  bhav: {
    label: "NSE DayFit",
    tone: "border-f-up/30 text-f-up/80",
    title:
      "NSE DayFit: each strike opens and closes at NSE's real prices and stays inside the day's real high / low; the path between follows Nifty",
  },
  model: {
    label: "Estimated premiums",
    tone: "border-f-am/50 text-f-am",
    title:
      "Black-Scholes from Nifty and India VIX: no option prices were stored for that day",
  },
} as const;

function PriceBadge({ sd }: { sd: SimDay }) {
  const p = sd.p;
  const b = BADGE[p.source ?? (p.estimated ? "model" : "recorded")];
  return (
    <span
      className={`whitespace-nowrap rounded border px-1.5 py-0.5 text-[11px] ${b.tone}`}
      title={b.title}
    >
      {b.label}
    </span>
  );
}

function Speeds({
  speed,
  onSpeed,
  big = false,
}: {
  speed: Speed;
  onSpeed: (s: Speed) => void;
  big?: boolean;
}) {
  return (
    <div
      className="flex overflow-hidden rounded-md border border-f-ln2"
      role="group"
      aria-label="Speed"
    >
      {SPEEDS.map((s) => (
        <button
          key={s}
          type="button"
          aria-pressed={speed === s}
          onClick={() => onSpeed(s)}
          className={`font-bold ${big ? "flex-1 py-2 text-sm" : "px-2 py-1 text-xs"} ${speed === s ? "bg-f-pn2 text-f-tx" : "text-f-mu hover:text-f-tx"}`}
        >
          {s}x
        </button>
      ))}
    </div>
  );
}

function JumpForm({
  sd,
  ts,
  onJump,
  big = false,
}: {
  sd: SimDay;
  ts: number;
  onJump: (ts: number) => void;
  big?: boolean;
}) {
  const [hhmm, setHhmm] = useState("");
  const to = timeOnDay(sd.p, hhmm);
  const field = big ? "px-2 py-2 text-sm" : "px-1.5 py-0.5 text-xs";
  return (
    <form
      className="flex items-center gap-1"
      onSubmit={(e) => {
        e.preventDefault();
        if (to !== null && to > ts) onJump(to);
        setHhmm("");
      }}
    >
      <input
        value={hhmm}
        onChange={(e) => setHhmm(e.target.value)}
        placeholder="HH:MM"
        inputMode="numeric"
        aria-label="Jump to time"
        className={`rounded border border-f-ln2 bg-f-pn font-fmono ${field} ${big ? "flex-1" : "w-16"}`}
      />
      <button
        type="submit"
        disabled={to === null || to <= ts}
        className={`rounded border border-f-ln2 text-f-mu hover:text-f-tx disabled:opacity-40 ${big ? "px-4 py-2 text-sm" : "px-2 py-0.5 text-xs"}`}
        title="Jump forward (the clock never goes back)"
      >
        Jump
      </button>
    </form>
  );
}

/** "Change day" in the desktop bar: the day form in a small dialog. */
function ChangeDay({
  sd,
  days,
  realFrom,
  busy,
  error,
  onStart,
}: {
  sd: SimDay;
  days: string[];
  realFrom: PriceFrom;
  busy: boolean;
  error: string | null;
  onStart: (d: string) => void;
}) {
  const [open, setOpen] = useState(false);
  return (
    <>
      <button
        type="button"
        onClick={() => setOpen(true)}
        className="rounded-md border border-f-ln2 px-2.5 py-1 text-xs font-semibold text-f-tx hover:border-f-am"
      >
        📅 Change day
      </button>
      {open && (
        <div
          className="fixed inset-0 z-[70] grid place-items-center bg-black/60"
          onClick={() => setOpen(false)}
        >
          <div
            role="dialog"
            aria-label="Change day"
            onClick={(e) => e.stopPropagation()}
            className="w-[400px] rounded-xl border border-f-ln2 bg-f-pn p-6 text-f-tx shadow-2xl"
          >
            <div className="flex items-center justify-between">
              <h2 className="text-base font-bold">Change day</h2>
              <button
                type="button"
                onClick={() => setOpen(false)}
                aria-label="Close"
                className="text-f-mu hover:text-f-tx"
              >
                ✕
              </button>
            </div>
            <p className="mt-1 text-xs text-f-mu">Now: {dayLabel(sd.p.day)}</p>
            <DayForm
              days={days}
              realFrom={realFrom}
              busy={busy}
              error={error}
              onStart={onStart}
              initial={sd.p.day}
              warn={SWITCH_WARN}
            />
          </div>
        </div>
      )}
    </>
  );
}

/** Phone: one slim row (day, clock, play, speed); the rest sits in a sheet behind "⋯". */
function PhoneSimBar(props: BarProps) {
  const { sd, ts, playing, speed, onPlay, onSpeed, onJump } = props;
  const [open, setOpen] = useState(false);
  const p = sd.p;
  const ended = ts >= p.close_ts;
  const done = (ts - p.open_ts) / (p.close_ts - p.open_ts);
  const next = SPEEDS[(SPEEDS.indexOf(speed) + 1) % SPEEDS.length] ?? speed;
  return (
    <>
      <div
        className="relative flex flex-none items-center gap-2 border-b border-f-ln bg-f-bar px-3 text-[13px]"
        style={{ height: PHONE_BAR_PX }}
        data-testid="sim-bar"
      >
        <span className="rounded bg-f-am px-1.5 py-0.5 text-[10px] font-extrabold tracking-wide text-f-on">
          SIM
        </span>
        <span className="min-w-0 truncate text-xs text-f-mu">
          {dayLabel(p.day)}
        </span>
        <span
          className="ml-auto font-fmono text-[15px] font-bold tabular-nums"
          data-testid="sim-clock"
        >
          {clockLabel(ts)}
        </span>
        <button
          type="button"
          onClick={onPlay}
          disabled={ended}
          aria-label={playing ? "Pause" : "Play"}
          className="grid h-8 w-9 place-items-center rounded-md bg-f-am font-bold text-f-on disabled:opacity-40"
        >
          {playing ? "❚❚" : "▶"}
        </button>
        <button
          type="button"
          onClick={() => onSpeed(next)}
          aria-label={`Speed ${speed}x, tap for ${next}x`}
          className="h-8 w-10 rounded-md border border-f-ln2 text-xs font-bold"
        >
          {speed}x
        </button>
        <SimCalls day={p.day} ts={ts} phone />
        <button
          type="button"
          onClick={() => setOpen(true)}
          aria-label="Simulator options"
          className="h-8 w-8 rounded-md border border-f-ln2 font-bold text-f-mu"
        >
          ⋯
        </button>
        <div className="absolute inset-x-0 bottom-0 h-0.5 bg-f-ln2" aria-hidden>
          <div
            className="h-full bg-f-am"
            style={{ width: `${Math.round(done * 100)}%` }}
          />
        </div>
      </div>
      <Sheet open={open} onClose={() => setOpen(false)} label="Simulator">
        <div className="flex flex-col gap-4 text-f-tx">
          <div className="flex items-center justify-between gap-2">
            <b>{dayLabel(p.day)}</b>
            <PriceBadge sd={sd} />
          </div>
          <div>
            <p className="mb-1.5 text-xs font-bold uppercase tracking-wide text-f-z">
              Speed
            </p>
            <Speeds speed={speed} onSpeed={onSpeed} big />
          </div>
          <div>
            <p className="mb-1.5 text-xs font-bold uppercase tracking-wide text-f-z">
              Jump forward
            </p>
            <JumpForm
              sd={sd}
              ts={ts}
              onJump={(to) => {
                onJump(to);
                setOpen(false);
              }}
              big
            />
          </div>
          <div>
            <p className="text-xs font-bold uppercase tracking-wide text-f-z">
              Change day
            </p>
            <DayForm
              days={props.days}
              realFrom={props.realFrom}
              busy={props.busy}
              error={null}
              onStart={props.onStart}
              initial={p.day}
              warn={SWITCH_WARN}
            />
          </div>
          {props.error && (
            <p role="alert" className="text-sm text-f-dn">
              {props.error}
            </p>
          )}
          <Link href="/fno" className="text-center text-sm text-f-mu">
            Back to Live
          </Link>
        </div>
      </Sheet>
    </>
  );
}
