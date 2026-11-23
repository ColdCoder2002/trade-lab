"use client";

import { useEffect, useLayoutEffect, useRef, useState } from "react";
import { createPortal } from "react-dom";

import { ICONS, TOOL_GROUPS, toolByKind } from "../../lib/drawings/tools";
import { EMOJIS, EMOJI_TOOL } from "../../lib/drawings/tools-shapes";
import type { CursorMode, Magnet, ToolKind } from "../../lib/drawings/types";

export function Icon({ d, className = "h-7 w-7" }: { d: string; className?: string }) {
  return (
    <svg viewBox="0 0 28 28" className={className} fill="none" stroke="currentColor" strokeWidth="1.4" strokeLinecap="round" strokeLinejoin="round" aria-hidden>
      <path d={d} />
    </svg>
  );
}

const CURSORS: { id: CursorMode; label: string; icon: string }[] = [
  { id: "cross", label: "Cross", icon: ICONS.cursorCross },
  { id: "dot", label: "Dot", icon: ICONS.cursorDot },
  { id: "arrow", label: "Arrow", icon: ICONS.cursorArrow },
  { id: "eraser", label: "Eraser", icon: ICONS.eraser },
];

export type RailProps = {
  tool: ToolKind | null;
  setTool: (k: ToolKind | null) => void;
  cursor: CursorMode;
  setCursor: (c: CursorMode) => void;
  magnet: Magnet;
  setMagnet: (m: Magnet) => void;
  stay: boolean;
  setStay: (v: boolean) => void;
  lockAll: boolean;
  setLockAll: (v: boolean) => void;
  hideAll: boolean;
  setHideAll: (v: boolean) => void;
  onRemoveAll: () => void;
  onZoomOut: () => void;
  emoji: string;
  setEmoji: (e: string) => void;
  count: number;
};

type MenuItem = { key: string; label: string; icon: string; shortcut?: string; active: boolean; onPick: () => void };
type MenuSection = { title: string; items: MenuItem[] };

function Menu({ sections, onDone }: { sections: MenuSection[]; onDone: () => void }) {
  return (
    <div className="max-h-[75vh] w-72 overflow-y-auto rounded-xl border border-zinc-800 bg-zinc-950 py-2 shadow-2xl">
      {sections.map((s) => (
        <div key={s.title} className="border-b border-zinc-800 pb-1 last:border-b-0">
          <p className="px-4 pb-1 pt-2 text-[11px] font-medium uppercase tracking-wider text-zinc-500">{s.title}</p>
          {s.items.map((it) => (
            <button
              key={it.key}
              type="button"
              onClick={() => {
                it.onPick();
                onDone();
              }}
              className={`flex w-full items-center gap-3 px-3 py-1.5 text-left text-[15px] hover:bg-zinc-900 ${it.active ? "text-sky-300" : ""}`}
            >
              <Icon d={it.icon} />
              <span className="flex-1">{it.label}</span>
              {it.shortcut && <span className="text-xs text-zinc-500">{it.shortcut}</span>}
            </button>
          ))}
        </div>
      ))}
    </div>
  );
}

function EmojiGrid({ onPick }: { onPick: (e: string) => void }) {
  return (
    <div className="w-72 rounded-xl border border-zinc-800 bg-zinc-950 p-3 shadow-2xl" role="listbox" aria-label="Emoji">
      <p className="pb-2 text-[11px] font-medium uppercase tracking-wider text-zinc-500">Emoji & stickers</p>
      <div className="grid grid-cols-8 gap-1">
        {EMOJIS.map((e) => (
          <button key={e} type="button" role="option" aria-selected={false} aria-label={`Emoji ${e}`} onClick={() => onPick(e)} className="grid h-8 w-8 place-items-center rounded-md text-xl hover:bg-zinc-800">
            {e}
          </button>
        ))}
      </div>
    </div>
  );
}

/** Popover next to an anchor, rendered in a portal so scrolling rails don't clip it. */
function Popover({ anchor, onClose, children }: { anchor: HTMLElement | null; onClose: () => void; children: React.ReactNode }) {
  const box = useRef<HTMLDivElement>(null);
  const [pos, setPos] = useState<{ left: number; top: number } | null>(null);
  useLayoutEffect(() => {
    if (!anchor || !box.current) return;
    const r = anchor.getBoundingClientRect();
    const h = box.current.offsetHeight;
    setPos({ left: r.right + 8, top: Math.max(8, Math.min(r.top, window.innerHeight - h - 8)) });
  }, [anchor]);
  useEffect(() => {
    const h = (e: MouseEvent) => {
      const t = e.target as Node;
      if (!box.current?.contains(t) && !anchor?.contains(t)) onClose();
    };
    document.addEventListener("mousedown", h);
    return () => document.removeEventListener("mousedown", h);
  }, [anchor, onClose]);
  return createPortal(
    <div ref={box} className="fixed z-[120]" style={{ left: pos?.left ?? -9999, top: pos?.top ?? -9999 }}>
      {children}
    </div>,
    document.body,
  );
}

function RailButton({
  label,
  icon,
  active,
  onClick,
  menu,
  panel,
}: {
  label: string;
  icon: string;
  active: boolean;
  onClick: () => void;
  menu?: MenuSection[];
  panel?: (close: () => void) => React.ReactNode;
}) {
  const [anchor, setAnchor] = useState<HTMLElement | null>(null);
  const open = !!anchor;
  const close = () => setAnchor(null);
  const hasMore = !!menu || !!panel;
  return (
    <div className="group relative shrink-0">
      <button
        type="button"
        onClick={onClick}
        aria-label={label}
        title={label}
        aria-pressed={active}
        className={`grid h-10 w-10 place-items-center rounded-lg transition-colors ${active ? "bg-zinc-800 text-sky-300" : "text-zinc-400 hover:bg-zinc-800 hover:text-zinc-100"}`}
      >
        <Icon d={icon} />
      </button>
      {hasMore && (
        <button
          type="button"
          onClick={(e) => {
            const el = e.currentTarget.parentElement;
            setAnchor((a) => (a ? null : el));
          }}
          aria-label={`More ${label.toLowerCase()}`}
          aria-expanded={open}
          className={`absolute -right-1.5 top-1/2 grid h-6 w-3 -translate-y-1/2 place-items-center rounded-sm text-[10px] text-zinc-500 hover:bg-zinc-700 hover:text-zinc-100 ${open ? "bg-zinc-700 text-zinc-100" : "opacity-0 group-hover:opacity-100"}`}
        >
          ›
        </button>
      )}
      {open && (
        <Popover anchor={anchor} onClose={close}>
          {menu ? <Menu sections={menu} onDone={close} /> : panel?.(close)}
        </Popover>
      )}
    </div>
  );
}

function sectionsFor(kinds: ToolKind[], p: RailProps, onPick?: (k: ToolKind) => void): MenuSection[] {
  const sections: MenuSection[] = [];
  for (const k of kinds) {
    const t = toolByKind(k);
    if (!t) continue;
    let sec = sections.find((s) => s.title === t.section);
    if (!sec) sections.push((sec = { title: t.section, items: [] }));
    sec.items.push({
      key: t.kind,
      label: t.label,
      icon: t.icon,
      shortcut: t.shortcut,
      active: p.tool === t.kind,
      onPick: () => {
        onPick?.(t.kind);
        p.setTool(t.kind);
      },
    });
  }
  return sections;
}

/** Left drawing toolbar (desktop) in TradingView order. */
export function DrawingRail(p: RailProps) {
  // Each group remembers the last tool picked from it.
  const [last, setLast] = useState<Record<string, ToolKind>>({});
  const cursorDef = CURSORS.find((c) => c.id === p.cursor) ?? CURSORS[0];
  const pickCursor = (c: CursorMode) => {
    p.setTool(null);
    p.setCursor(c);
  };

  return (
    <div className="hidden w-[52px] shrink-0 flex-col items-center gap-1 overflow-y-auto overflow-x-hidden border-r border-zinc-800 py-2 [scrollbar-width:none] sm:flex" aria-label="Drawing tools">
      <RailButton
        label={cursorDef.label}
        icon={cursorDef.icon}
        active={!p.tool}
        onClick={() => pickCursor(p.cursor)}
        menu={[{ title: "Cursors", items: CURSORS.map((c) => ({ key: c.id, label: c.label, icon: c.icon, active: !p.tool && p.cursor === c.id, onPick: () => pickCursor(c.id) })) }]}
      />
      {TOOL_GROUPS.map((g) => {
        const current = toolByKind(last[g.id] ?? g.kinds[0]);
        if (!current) return null;
        return (
          <RailButton
            key={g.id}
            label={current.label}
            icon={current.icon}
            active={!!p.tool && g.kinds.includes(p.tool)}
            onClick={() => p.setTool(p.tool === current.kind ? null : current.kind)}
            menu={sectionsFor(g.kinds, p, (k) => setLast((l) => ({ ...l, [g.id]: k })))}
          />
        );
      })}
      <RailButton
        label="Emoji"
        icon={EMOJI_TOOL.icon}
        active={p.tool === "emoji"}
        onClick={() => p.setTool(p.tool === "emoji" ? null : "emoji")}
        panel={(close) => (
          <EmojiGrid
            onPick={(e) => {
              p.setEmoji(e);
              p.setTool("emoji");
              close();
            }}
          />
        )}
      />
      <span className="my-1 h-px w-7 shrink-0 bg-zinc-800" />
      <RailButton label="Measure" icon={ICONS.ruler} active={p.tool === "measure"} onClick={() => p.setTool(p.tool === "measure" ? null : "measure")} />
      <RailButton label="Zoom In" icon={ICONS.zoomIn} active={p.tool === "zoom"} onClick={() => p.setTool(p.tool === "zoom" ? null : "zoom")} />
      <RailButton label="Zoom Out" icon={ICONS.zoomOut} active={false} onClick={p.onZoomOut} />
      <span className="my-1 h-px w-7 shrink-0 bg-zinc-800" />
      <RailButton
        label={p.magnet === "strong" ? "Strong magnet" : "Weak magnet"}
        icon={ICONS.magnet}
        active={p.magnet !== "off"}
        onClick={() => p.setMagnet(p.magnet === "off" ? "weak" : "off")}
        menu={[
          {
            title: "Magnet",
            items: [
              { key: "weak", label: "Weak magnet", icon: ICONS.magnet, active: p.magnet === "weak", onPick: () => p.setMagnet("weak") },
              { key: "strong", label: "Strong magnet", icon: ICONS.magnet, active: p.magnet === "strong", onPick: () => p.setMagnet("strong") },
            ],
          },
        ]}
      />
      <RailButton label="Stay in drawing mode" icon={ICONS.stay} active={p.stay} onClick={() => p.setStay(!p.stay)} />
      <RailButton label={p.lockAll ? "Unlock all drawings" : "Lock all drawings"} icon={p.lockAll ? ICONS.lock : ICONS.unlock} active={p.lockAll} onClick={() => p.setLockAll(!p.lockAll)} />
      <RailButton label={p.hideAll ? "Show all drawings" : "Hide all drawings"} icon={p.hideAll ? ICONS.eyeOff : ICONS.eye} active={p.hideAll} onClick={() => p.setHideAll(!p.hideAll)} />
      <RailButton label="Remove all drawings" icon={ICONS.trash} active={false} onClick={() => p.count && p.onRemoveAll()} />
    </div>
  );
}

/** Phone: one "Draw" button opening every tool and option in a sheet. */
export function DrawingSheetButton(p: RailProps) {
  const [open, setOpen] = useState(false);
  const ref = useRef<HTMLDivElement>(null);
  useEffect(() => {
    if (!open) return;
    const h = (e: MouseEvent) => !ref.current?.contains(e.target as Node) && setOpen(false);
    document.addEventListener("mousedown", h);
    return () => document.removeEventListener("mousedown", h);
  }, [open]);
  const sections: MenuSection[] = [
    { title: "Cursors", items: CURSORS.map((c) => ({ key: c.id, label: c.label, icon: c.icon, active: !p.tool && p.cursor === c.id, onPick: () => (p.setTool(null), p.setCursor(c.id)) })) },
    ...sectionsFor(
      TOOL_GROUPS.flatMap((g) => g.kinds),
      p,
    ),
    {
      title: "Tools",
      items: [
        { key: "emoji", label: `Emoji ${p.emoji}`, icon: EMOJI_TOOL.icon, active: p.tool === "emoji", onPick: () => p.setTool("emoji") },
        { key: "measure", label: "Measure", icon: ICONS.ruler, active: p.tool === "measure", onPick: () => p.setTool("measure") },
        { key: "zoom", label: "Zoom In", icon: ICONS.zoomIn, active: p.tool === "zoom", onPick: () => p.setTool("zoom") },
        { key: "zoomout", label: "Zoom Out", icon: ICONS.zoomOut, active: false, onPick: p.onZoomOut },
      ],
    },
    {
      title: "Options",
      items: [
        { key: "magnet", label: p.magnet === "off" ? "Magnet: off" : "Magnet: on", icon: ICONS.magnet, active: p.magnet !== "off", onPick: () => p.setMagnet(p.magnet === "off" ? "weak" : "off") },
        { key: "stay", label: "Stay in drawing mode", icon: ICONS.stay, active: p.stay, onPick: () => p.setStay(!p.stay) },
        { key: "lock", label: p.lockAll ? "Unlock all drawings" : "Lock all drawings", icon: ICONS.lock, active: p.lockAll, onPick: () => p.setLockAll(!p.lockAll) },
        { key: "hide", label: p.hideAll ? "Show all drawings" : "Hide all drawings", icon: ICONS.eye, active: p.hideAll, onPick: () => p.setHideAll(!p.hideAll) },
        { key: "remove", label: "Remove all drawings", icon: ICONS.trash, active: false, onPick: () => p.count && p.onRemoveAll() },
      ],
    },
  ];
  const current = p.tool ? toolByKind(p.tool) : null;
  return (
    <div ref={ref} className="relative shrink-0 sm:hidden">
      <button
        type="button"
        onClick={() => setOpen((o) => !o)}
        aria-label="Drawing tools"
        aria-expanded={open}
        className={`grid h-9 w-9 place-items-center rounded-lg ${p.tool ? "bg-zinc-800 text-sky-300" : "text-zinc-400"}`}
      >
        <Icon d={current?.icon ?? toolByKind("trend")!.icon} className="h-6 w-6" />
      </button>
      {open && (
        <div className="fixed inset-x-2 top-14 z-[95]">
          <Menu sections={sections} onDone={() => setOpen(false)} />
        </div>
      )}
    </div>
  );
}
