"use client";

const ICONS = {
  eye: "M2 12s3.5-7 10-7 10 7 10 7-3.5 7-10 7S2 12 2 12zM12 15a3 3 0 1 0 0-6 3 3 0 0 0 0 6z",
  eyeOff: "M3 3l18 18M10.6 5.1A10 10 0 0 1 12 5c6.5 0 10 7 10 7a17 17 0 0 1-3.2 4M6.6 6.6C3.9 8.4 2 12 2 12s3.5 7 10 7a9.7 9.7 0 0 0 5.4-1.6",
  gear: "M12 15a3 3 0 1 0 0-6 3 3 0 0 0 0 6zM19.4 15a1.7 1.7 0 0 0 .3 1.8l.1.1a2 2 0 1 1-2.8 2.8l-.1-.1a1.7 1.7 0 0 0-1.8-.3 1.7 1.7 0 0 0-1 1.5V21a2 2 0 1 1-4 0v-.1a1.7 1.7 0 0 0-1.1-1.5 1.7 1.7 0 0 0-1.8.3l-.1.1a2 2 0 1 1-2.8-2.8l.1-.1a1.7 1.7 0 0 0 .3-1.8 1.7 1.7 0 0 0-1.5-1H3a2 2 0 1 1 0-4h.1a1.7 1.7 0 0 0 1.5-1.1 1.7 1.7 0 0 0-.3-1.8l-.1-.1a2 2 0 1 1 2.8-2.8l.1.1a1.7 1.7 0 0 0 1.8.3H9a1.7 1.7 0 0 0 1-1.5V3a2 2 0 1 1 4 0v.1a1.7 1.7 0 0 0 1 1.5 1.7 1.7 0 0 0 1.8-.3l.1-.1a2 2 0 1 1 2.8 2.8l-.1.1a1.7 1.7 0 0 0-.3 1.8V9a1.7 1.7 0 0 0 1.5 1H21a2 2 0 1 1 0 4h-.1a1.7 1.7 0 0 0-1.5 1z",
  trash: "M4 7h16M10 11v6M14 11v6M6 7l1 13h10l1-13M9 7V4h6v3",
  up: "M12 19V5M5 12l7-7 7 7",
  down: "M12 5v14M19 12l-7 7-7-7",
};

function Btn({ label, icon, onClick }: { label: string; icon: keyof typeof ICONS; onClick: () => void }) {
  return (
    <button
      type="button"
      onClick={onClick}
      aria-label={label}
      title={label}
      className="grid h-6 w-6 place-items-center rounded text-zinc-400 hover:bg-zinc-800 hover:text-zinc-100"
    >
      <svg viewBox="0 0 24 24" className="h-3.5 w-3.5" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round">
        <path d={ICONS[icon]} />
      </svg>
    </button>
  );
}

export type LegendValue = { color: string; text: string };

/** One indicator row in the chart legend (TradingView style: title, values, hover buttons). */
export function StudyLegend({
  title,
  values,
  hidden,
  note,
  onToggle,
  onSettings,
  onRemove,
  onUp,
  onDown,
}: {
  title: string;
  values: LegendValue[];
  hidden: boolean;
  note?: string;
  onToggle: () => void;
  onSettings: () => void;
  onRemove: () => void;
  onUp?: () => void;
  onDown?: () => void;
}) {
  return (
    <div
      data-testid="study-legend"
      className="group pointer-events-auto flex w-fit max-w-full items-center gap-2 rounded-md border border-transparent px-1 py-0.5 text-xs tabular-nums hover:border-zinc-700 hover:bg-zinc-950/80"
    >
      <button type="button" onDoubleClick={onSettings} title="Double-click for settings" className={`whitespace-nowrap ${hidden || note ? "text-zinc-600" : "text-zinc-300"}`}>
        {title}
      </button>
      {note ? (
        <span className="text-zinc-600">{note}</span>
      ) : (
        !hidden &&
        values.map((v, i) => (
          <span key={i} style={{ color: v.color }}>
            {v.text}
          </span>
        ))
      )}
      <span className="flex items-center opacity-100 sm:opacity-0 sm:group-hover:opacity-100 sm:group-focus-within:opacity-100">
        <Btn label={hidden ? `Show ${title}` : `Hide ${title}`} icon={hidden ? "eyeOff" : "eye"} onClick={onToggle} />
        <Btn label={`Settings ${title}`} icon="gear" onClick={onSettings} />
        <Btn label={`Remove ${title}`} icon="trash" onClick={onRemove} />
        {onUp && <Btn label={`Move ${title} up`} icon="up" onClick={onUp} />}
        {onDown && <Btn label={`Move ${title} down`} icon="down" onClick={onDown} />}
      </span>
    </div>
  );
}
