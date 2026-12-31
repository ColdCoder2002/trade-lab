import { type CallItem, statusLabel } from "@/lib/fno/calls";
import { type Tier, TIER_LABEL, tierTone } from "@/lib/fno/strategies";

const abs = (v: number) => Math.round(Math.abs(v) + 1e-6).toLocaleString("en-IN");
export const rupees = (v: number) => `₹${abs(v)}`;
export const signed = (v: number) => `${v < 0 ? "−" : v > 0 ? "+" : ""}₹${abs(v)}`;
export const price = (v: number | null) => (v === null ? "—" : `₹${v.toFixed(2)}`);
export const toneOf = (v: number) => (v > 0 ? "text-f-up" : v < 0 ? "text-f-dn" : "text-f-tx");

export function hm(ts: number): string {
  return new Date(ts * 1000).toLocaleTimeString("en-GB", { timeZone: "Asia/Kolkata", hour: "2-digit", minute: "2-digit" });
}

/** Phone rows: CE, PE, or both for a straddle / strangle. */
export function SideIcon({ side, className = "bg-f-ln/70" }: { side: string; className?: string }) {
  return (
    <span className={`grid size-9 flex-none place-content-center rounded-[10px] text-center text-xs font-bold leading-[13px] text-f-mu ${className}`}>
      {side.split(" + ").map((s) => (
        <span key={s}>{s}</span>
      ))}
    </span>
  );
}

/** Money made or lost, green or red. */
export function Pnl({ v }: { v: number | null }) {
  if (v === null) return <span className="text-f-z">—</span>;
  return <span className={toneOf(v)}>{signed(v)}</span>;
}

const DOT = { up: "bg-f-up", am: "bg-amber-500", z: "bg-zinc-500" } as const;

export function Dot({ tier }: { tier: string }) {
  return <i className={`inline-block size-2 flex-none rounded-full ${DOT[tierTone(tier)]}`} />;
}

export const Dots = ({ i }: { i: CallItem }) => (
  <span className="inline-flex flex-none items-center gap-1" title={i.why.map((w) => w.name).join(", ")}>
    {i.why.map((w) => (
      <Dot key={w.key} tier={w.tier} />
    ))}
  </span>
);

/** Dots, the first strategy's name and how many more agreed. */
export function Strategies({ i, wrap = false }: { i: CallItem; wrap?: boolean }) {
  return (
    <span className="flex min-w-0 items-center gap-2 text-f-mu">
      <Dots i={i} />
      <span className={`min-w-0 ${wrap ? "leading-tight" : "truncate"}`}>{i.why[0]?.name}</span>
      {i.why.length > 1 && <span className="flex-none text-f-z">+{i.why.length - 1}</span>}
    </span>
  );
}

export function StrategyList({ i }: { i: CallItem }) {
  return (
    <ul className="flex flex-col gap-1.5 text-[13px]">
      {i.why.map((w) => (
        <li key={w.key} className="flex items-baseline gap-2">
          <Dot tier={w.tier} />
          <span className="min-w-0">
            {w.name} <span className="text-f-z">{TIER_LABEL[w.tier as Tier] ?? w.tier}</span>
            {w.reason && <span className="block text-xs text-f-mu">{w.reason}</span>}
          </span>
        </li>
      ))}
    </ul>
  );
}

export function Legend() {
  return (
    <div className="mt-4 flex gap-3 text-[11px] text-f-z">
      {(["live", "near", "fail"] as const).map((t) => (
        <span key={t} className="flex items-center gap-1.5">
          <Dot tier={t} />
          {TIER_LABEL[t]}
        </span>
      ))}
    </div>
  );
}

const OWN_CLOSED: Record<string, string> = { SQUAREOFF: "Closed 15:15", SETTLE: "Expired" };

export function StatusText({ i }: { i: CallItem }) {
  if (i.status === "OPEN") return <span className="text-f-mu">{i.entry === null ? "No price" : "Running"}</span>;
  const cls = i.status === "TARGET" ? "text-f-up" : i.status === "STOP" ? "text-f-dn" : "text-f-mu";
  return (
    <span className={`whitespace-nowrap ${cls}`}>
      {i.own && i.status === "CLOSE" ? OWN_CLOSED[i.own.closedBy ?? ""] ?? "Sold by you" : i.pair && i.status === "TARGET" ? "Profit" : statusLabel(i)}
      {(i.status !== "CLOSE" || i.own) && i.own?.closedBy !== "SQUAREOFF" && i.exitTs !== null && ` ${hm(i.exitTs)}`}
    </span>
  );
}

export function Tags({ i }: { i: CallItem }) {
  const tag = "flex-none rounded px-1.5 py-px text-[10px] font-bold";
  return (
    <>
      {i.kind === "call" && <span className={`${tag} bg-f-tx text-f-bg`}>CALL</span>}
      {i.test && <span className={`${tag} text-amber-500 ring-1 ring-inset ring-amber-500/60`}>TEST</span>}
      {(i.trade || i.live?.taken) && <span className={`${tag} whitespace-nowrap text-f-up ring-1 ring-inset ring-f-up/60`}>{i.own ? (i.own.auto ? "Auto" : "By you") : "In wallet"}</span>}
    </>
  );
}

/** Why the auto buy did not go through. */
export function AutoNote({ i }: { i: CallItem }) {
  if (!i.live?.autoNote || i.live.taken) return null;
  return (
    <p className="mt-2.5 text-xs text-amber-500" data-testid="auto-note">
      Not bought automatically: {i.live.autoNote}
    </p>
  );
}

/** Two or three choices side by side. */
export function Seg<T extends string | number>({ options, value, onChange, label, full = false, testId }: {
  options: [T, string][];
  value: T;
  onChange: (v: T) => void;
  label: string;
  full?: boolean;
  testId?: string;
}) {
  return (
    <div role="group" aria-label={label} className={`${full ? "flex" : "inline-flex"} flex-none rounded-lg bg-f-ln/70 p-0.5`} data-testid={testId}>
      {options.map(([v, text]) => (
        <button
          key={v}
          type="button"
          aria-pressed={v === value}
          onClick={() => onChange(v)}
          className={`whitespace-nowrap rounded-md px-3 text-xs font-semibold ${full ? "flex-1 py-2" : "py-1"} ${v === value ? "bg-f-seg text-f-tx" : "text-f-mu hover:text-f-tx"}`}
        >
          {text}
        </button>
      ))}
    </div>
  );
}
