"use client";

import { useQuery, useQueryClient } from "@tanstack/react-query";
import { useEffect, useMemo, useState } from "react";

import { RequireLogin } from "@/components/auth/require-login";
import { DeskLive } from "@/components/fno/desk/desk-live";
import {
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
import {
  clockLabel,
  dayLabel,
  SimDay,
  SPEEDS,
  step,
  timeOnDay,
  type Speed,
} from "@/lib/fno/sim";

const STATE_KEY = ["fno-sim-state"] as const;
const FRAME_MS = 250;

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

  const start = async (day: string) => {
    setBusy(true);
    setError(null);
    try {
      const snap = await endpoints.fnoSimStart(day);
      qc.setQueryData(STATE_KEY, snap);
      qc.setQueryData(SIM_PAPER_KEY, snap);
    } catch (e) {
      setError(e instanceof Error ? e.message : "Couldn't start that day.");
    } finally {
      setBusy(false);
    }
  };

  if (!desktop)
    return (
      <p className="mx-auto mt-24 max-w-xs px-6 text-center text-sm text-f-mu">
        The market simulator opens on a computer for now. The phone version
        comes next.
      </p>
    );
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
        realFrom={days.data.real_from}
        busy={busy}
        error={error}
        onStart={start}
      />
    );
  return (
    <Running
      key={`${s.sim_day}`}
      day={s.sim_day}
      startTs={s.clock_ts}
      days={days.data.days}
      realFrom={days.data.real_from}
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

function priceNote(day: string, realFrom: string | null): string {
  return realFrom && day >= realFrom
    ? "Real option prices"
    : "Estimated option prices";
}

function DayPicker({
  days,
  realFrom,
  busy,
  error,
  onStart,
}: {
  days: string[];
  realFrom: string | null;
  busy: boolean;
  error: string | null;
  onStart: (d: string) => void;
}) {
  const [day, setDay] = useState(days.at(-1) ?? "");
  const known = useMemo(() => new Set(days), [days]);
  const ok = known.has(day);
  return (
    <div
      className="mx-auto mt-16 w-[420px] rounded-xl border border-f-ln2 bg-f-pn p-6 text-f-tx"
      data-testid="sim-picker"
    >
      <h1 className="text-lg font-bold">Market simulator</h1>
      <p className="mt-1 text-sm text-f-mu">
        Replay a past day with its chart, chain and levels. Trades go to a
        separate ₹5,00,000 simulator wallet (intraday).
      </p>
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
          className="flex-1 rounded-md border border-f-ln2 bg-f-bar px-2 py-1.5 font-fmono text-sm"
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
    </div>
  );
}

type RunningProps = {
  day: string;
  startTs: number;
  days: string[];
  realFrom: string | null;
  busy: boolean;
  error: string | null;
  onStart: (d: string) => void;
};

function Running(props: RunningProps) {
  const q = useQuery({
    queryKey: ["fno-sim-day", props.day],
    queryFn: () => endpoints.fnoSimDay(props.day),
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

  return (
    <SimContext.Provider value={value}>
      <SimBar
        sd={sd}
        ts={whole}
        playing={playing}
        speed={speed}
        onPlay={() => setPlaying(!playing)}
        onSpeed={setSpeed}
        onJump={jump}
        days={days}
        realFrom={realFrom}
        busy={busy}
        error={error}
        onStart={onStart}
      />
      <SimDesk />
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
  realFrom: string | null;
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
  const [hhmm, setHhmm] = useState("");
  const [other, setOther] = useState(p.day);
  const known = useMemo(() => new Set(days), [days]);
  const done = (ts - p.open_ts) / (p.close_ts - p.open_ts);
  const to = timeOnDay(p, hhmm);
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
      <span
        className={`whitespace-nowrap rounded border px-1.5 py-0.5 text-[11px] ${p.estimated ? "border-f-am/50 text-f-am" : "border-f-up/50 text-f-up"}`}
        title={
          p.estimated
            ? "Black-Scholes from Nifty and India VIX: no option prices were recorded that day"
            : "Recorded 5-minute option prices"
        }
      >
        {p.estimated ? "Estimated premiums" : priceNote(p.day, realFrom)}
      </span>
      <button
        type="button"
        onClick={onPlay}
        disabled={ended}
        aria-label={playing ? "Pause" : "Play"}
        className="grid h-7 w-9 place-items-center rounded-md bg-f-am font-bold text-f-on disabled:opacity-40"
      >
        {playing ? "❚❚" : "▶"}
      </button>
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
            className={`px-2 py-1 text-xs font-bold ${speed === s ? "bg-f-pn2 text-f-tx" : "text-f-mu hover:text-f-tx"}`}
          >
            {s}x
          </button>
        ))}
      </div>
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
          aria-label="Jump to time"
          className="w-16 rounded border border-f-ln2 bg-f-pn px-1.5 py-0.5 font-fmono text-xs"
        />
        <button
          type="submit"
          disabled={to === null || to <= ts}
          className="rounded border border-f-ln2 px-2 py-0.5 text-xs text-f-mu hover:text-f-tx disabled:opacity-40"
          title="Jump forward (the clock never goes back)"
        >
          Jump
        </button>
      </form>
      <div className="ml-auto flex items-center gap-1">
        {error && (
          <span role="alert" className="mr-2 text-xs text-f-dn">
            {error}
          </span>
        )}
        <input
          type="date"
          value={other}
          min={days[0]}
          max={days.at(-1)}
          onChange={(e) => setOther(e.target.value)}
          aria-label="Another day"
          className="rounded border border-f-ln2 bg-f-pn px-1.5 py-0.5 font-fmono text-xs"
        />
        <button
          type="button"
          disabled={busy || !known.has(other)}
          onClick={() => {
            if (
              window.confirm(
                "Start this day at 09:15? The current day plays out to its close first (intraday positions square off at 15:15).",
              )
            )
              onStart(other);
          }}
          className="rounded border border-f-ln2 px-2 py-0.5 text-xs text-f-mu hover:text-f-tx disabled:opacity-40"
        >
          {other === p.day ? "Restart" : "Load day"}
        </button>
      </div>
    </div>
  );
}
