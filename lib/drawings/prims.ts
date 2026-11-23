/** Shape primitives: tools describe what to draw, and one renderer + hit tester handles it. */

import { dist, distToLine, extend, type Px } from "@/lib/drawings/geometry";
import type { DrawStyle, LineStyleName } from "@/lib/drawings/types";

type Stroke = { color?: string; width?: number; dash?: LineStyleName };

export type Prim =
  | ({ t: "line"; a: Px; b: Px; ea?: boolean; eb?: boolean; arrowA?: boolean; arrowB?: boolean } & Stroke)
  | ({ t: "poly"; pts: Px[]; closed?: boolean; fill?: string; noStroke?: boolean } & Stroke)
  | ({ t: "circle"; c: Px; r: number; fill?: string } & Stroke)
  | ({ t: "ellipse"; c: Px; rx: number; ry: number; rot?: number; fill?: string } & Stroke)
  | ({ t: "arc"; c: Px; r: number; a0: number; a1: number; fill?: string } & Stroke)
  | ({ t: "curve"; a: Px; c1: Px; c2?: Px; b: Px } & Stroke)
  | ({ t: "path"; pts: Px[]; smooth?: boolean } & Stroke)
  | { t: "text"; at: Px; text: string; color?: string; size?: number; align?: CanvasTextAlign; base?: CanvasTextBaseline; bg?: string; bold?: boolean; pad?: number }
  | { t: "box"; at: Px; lines: string[]; bg: string; color?: string; align?: "left" | "center" }
  | { t: "rect"; x: number; y: number; w: number; h: number; fill: string; hit?: boolean };

function dashOf(d: LineStyleName | undefined, w: number): number[] {
  return d === "dashed" ? [6 * w, 4 * w] : d === "dotted" ? [w, 3 * w] : [];
}

function stroke(ctx: CanvasRenderingContext2D, p: Stroke, s: DrawStyle) {
  const w = p.width ?? s.width;
  ctx.strokeStyle = p.color ?? s.color;
  ctx.lineWidth = w;
  ctx.lineCap = "round";
  ctx.lineJoin = "round";
  ctx.setLineDash(dashOf(p.dash ?? s.line, w));
}

function arrowHead(ctx: CanvasRenderingContext2D, from: Px, to: Px, w: number) {
  const ang = Math.atan2(to.y - from.y, to.x - from.x);
  const len = 8 + w * 2;
  ctx.save();
  ctx.setLineDash([]);
  ctx.beginPath();
  ctx.moveTo(to.x, to.y);
  ctx.lineTo(to.x - len * Math.cos(ang - 0.45), to.y - len * Math.sin(ang - 0.45));
  ctx.moveTo(to.x, to.y);
  ctx.lineTo(to.x - len * Math.cos(ang + 0.45), to.y - len * Math.sin(ang + 0.45));
  ctx.stroke();
  ctx.restore();
}

/** Catmull-Rom through points (brush strokes look smooth). */
function smoothPath(ctx: CanvasRenderingContext2D, pts: Px[]) {
  ctx.moveTo(pts[0].x, pts[0].y);
  for (let i = 0; i < pts.length - 1; i++) {
    const p0 = pts[i - 1] ?? pts[i];
    const p1 = pts[i];
    const p2 = pts[i + 1];
    const p3 = pts[i + 2] ?? p2;
    ctx.bezierCurveTo(p1.x + (p2.x - p0.x) / 6, p1.y + (p2.y - p0.y) / 6, p2.x - (p3.x - p1.x) / 6, p2.y - (p3.y - p1.y) / 6, p2.x, p2.y);
  }
}

export function textWidth(text: string, size: number) {
  return text.length * size * 0.58;
}

export function drawPrims(ctx: CanvasRenderingContext2D, prims: Prim[], s: DrawStyle, size: number) {
  for (const p of prims) {
    ctx.save();
    switch (p.t) {
      case "line": {
        const [a, b] = extend(p.a, p.b, !!p.ea, !!p.eb, size);
        stroke(ctx, p, s);
        ctx.beginPath();
        ctx.moveTo(a.x, a.y);
        ctx.lineTo(b.x, b.y);
        ctx.stroke();
        if (p.arrowB) arrowHead(ctx, p.a, p.b, p.width ?? s.width);
        if (p.arrowA) arrowHead(ctx, p.b, p.a, p.width ?? s.width);
        break;
      }
      case "poly": {
        if (p.pts.length < 2) break;
        ctx.beginPath();
        ctx.moveTo(p.pts[0].x, p.pts[0].y);
        for (const q of p.pts.slice(1)) ctx.lineTo(q.x, q.y);
        if (p.closed) ctx.closePath();
        if (p.fill) {
          ctx.fillStyle = p.fill;
          ctx.fill();
        }
        if (!p.noStroke) {
          stroke(ctx, p, s);
          ctx.stroke();
        }
        break;
      }
      case "circle":
      case "ellipse":
      case "arc": {
        ctx.beginPath();
        if (p.t === "circle") ctx.arc(p.c.x, p.c.y, Math.max(0, p.r), 0, Math.PI * 2);
        else if (p.t === "ellipse") ctx.ellipse(p.c.x, p.c.y, Math.max(0, p.rx), Math.max(0, p.ry), p.rot ?? 0, 0, Math.PI * 2);
        else ctx.arc(p.c.x, p.c.y, Math.max(0, p.r), p.a0, p.a1);
        if (p.fill) {
          ctx.fillStyle = p.fill;
          ctx.fill();
        }
        stroke(ctx, p, s);
        ctx.stroke();
        break;
      }
      case "curve": {
        stroke(ctx, p, s);
        ctx.beginPath();
        ctx.moveTo(p.a.x, p.a.y);
        if (p.c2) ctx.bezierCurveTo(p.c1.x, p.c1.y, p.c2.x, p.c2.y, p.b.x, p.b.y);
        else ctx.quadraticCurveTo(p.c1.x, p.c1.y, p.b.x, p.b.y);
        ctx.stroke();
        break;
      }
      case "path": {
        if (p.pts.length < 2) break;
        stroke(ctx, p, s);
        ctx.beginPath();
        if (p.smooth) smoothPath(ctx, p.pts);
        else {
          ctx.moveTo(p.pts[0].x, p.pts[0].y);
          for (const q of p.pts.slice(1)) ctx.lineTo(q.x, q.y);
        }
        ctx.stroke();
        break;
      }
      case "text": {
        const size2 = p.size ?? s.fontSize;
        ctx.font = `${p.bold ? "600 " : ""}${size2}px system-ui, sans-serif`;
        ctx.textAlign = p.align ?? "left";
        ctx.textBaseline = p.base ?? "middle";
        ctx.setLineDash([]);
        if (p.bg) {
          const lines = p.text.split("\n");
          const w = Math.max(...lines.map((l) => ctx.measureText(l).width));
          const pad = p.pad ?? 4;
          const h = lines.length * size2 * 1.25;
          const x0 = ctx.textAlign === "center" ? p.at.x - w / 2 : ctx.textAlign === "right" ? p.at.x - w : p.at.x;
          const y0 = ctx.textBaseline === "middle" ? p.at.y - h / 2 : ctx.textBaseline === "bottom" ? p.at.y - h : p.at.y;
          ctx.fillStyle = p.bg;
          ctx.beginPath();
          ctx.roundRect(x0 - pad, y0 - pad, w + pad * 2, h + pad * 2, 4);
          ctx.fill();
        }
        ctx.fillStyle = p.color ?? s.textColor;
        const lines = p.text.split("\n");
        const lh = size2 * 1.25;
        const off = ctx.textBaseline === "middle" ? -((lines.length - 1) * lh) / 2 : ctx.textBaseline === "bottom" ? -(lines.length - 1) * lh : 0;
        lines.forEach((l, i) => ctx.fillText(l, p.at.x, p.at.y + off + i * lh));
        break;
      }
      case "box": {
        ctx.setLineDash([]);
        ctx.font = "12px system-ui, sans-serif";
        const pad = 6;
        const lh = 16;
        const w = Math.max(...p.lines.map((l) => ctx.measureText(l).width)) + pad * 2;
        const h = p.lines.length * lh + pad;
        const x = p.align === "center" ? p.at.x - w / 2 : p.at.x;
        ctx.fillStyle = p.bg;
        ctx.globalAlpha = 0.92;
        ctx.beginPath();
        ctx.roundRect(x, p.at.y, w, h, 4);
        ctx.fill();
        ctx.globalAlpha = 1;
        ctx.fillStyle = p.color ?? "#ffffff";
        ctx.textBaseline = "top";
        ctx.textAlign = p.align === "center" ? "center" : "left";
        p.lines.forEach((l, i) => ctx.fillText(l, p.align === "center" ? p.at.x : x + pad, p.at.y + pad / 2 + i * lh + 1));
        break;
      }
      case "rect": {
        ctx.fillStyle = p.fill;
        ctx.fillRect(p.x, p.y, p.w, p.h);
        break;
      }
    }
    ctx.restore();
  }
}

export function inPoly(p: Px, pts: Px[]): boolean {
  let inside = false;
  for (let i = 0, j = pts.length - 1; i < pts.length; j = i++) {
    const a = pts[i];
    const b = pts[j];
    if (a.y > p.y !== b.y > p.y && p.x < ((b.x - a.x) * (p.y - a.y)) / (b.y - a.y) + a.x) inside = !inside;
  }
  return inside;
}

function bezierPoints(a: Px, c1: Px, c2: Px | undefined, b: Px, n = 24): Px[] {
  const out: Px[] = [];
  for (let i = 0; i <= n; i++) {
    const t = i / n;
    const u = 1 - t;
    if (c2) {
      out.push({
        x: u * u * u * a.x + 3 * u * u * t * c1.x + 3 * u * t * t * c2.x + t * t * t * b.x,
        y: u * u * u * a.y + 3 * u * u * t * c1.y + 3 * u * t * t * c2.y + t * t * t * b.y,
      });
    } else {
      out.push({ x: u * u * a.x + 2 * u * t * c1.x + t * t * b.x, y: u * u * a.y + 2 * u * t * c1.y + t * t * b.y });
    }
  }
  return out;
}

const polyDist = (p: Px, pts: Px[], closed = false) => {
  let best = Infinity;
  for (let i = 0; i < pts.length - 1; i++) best = Math.min(best, distToLine(p, pts[i], pts[i + 1]));
  if (closed && pts.length > 2) best = Math.min(best, distToLine(p, pts[pts.length - 1], pts[0]));
  return best;
};

/** Distance from p to the nearest primitive (0 inside filled shapes and text). */
export function hitPrims(prims: Prim[], p: Px): number {
  let best = Infinity;
  for (const q of prims) {
    let d = Infinity;
    switch (q.t) {
      case "line":
        d = distToLine(p, q.a, q.b, !!q.ea, !!q.eb);
        break;
      case "poly":
        d = q.fill && q.closed && inPoly(p, q.pts) ? 0 : polyDist(p, q.pts, q.closed);
        break;
      case "circle":
        d = q.fill && dist(p, q.c) <= q.r ? 0 : Math.abs(dist(p, q.c) - q.r);
        break;
      case "ellipse": {
        const cos = Math.cos(-(q.rot ?? 0));
        const sin = Math.sin(-(q.rot ?? 0));
        const dx = p.x - q.c.x;
        const dy = p.y - q.c.y;
        const x = dx * cos - dy * sin;
        const y = dx * sin + dy * cos;
        const k = Math.sqrt((x * x) / Math.max(1, q.rx * q.rx) + (y * y) / Math.max(1, q.ry * q.ry));
        d = q.fill && k <= 1 ? 0 : Math.abs(k - 1) * Math.min(q.rx, q.ry);
        break;
      }
      case "arc": {
        let ang = Math.atan2(p.y - q.c.y, p.x - q.c.x);
        const lo = Math.min(q.a0, q.a1);
        const hi = Math.max(q.a0, q.a1);
        while (ang < lo) ang += Math.PI * 2;
        d = ang <= hi ? Math.abs(dist(p, q.c) - q.r) : Infinity;
        break;
      }
      case "curve":
        d = polyDist(p, bezierPoints(q.a, q.c1, q.c2, q.b));
        break;
      case "path":
        d = polyDist(p, q.pts);
        break;
      case "text": {
        const size = q.size ?? 14;
        const lines = q.text.split("\n");
        const w = Math.max(...lines.map((l) => textWidth(l, size)));
        const h = lines.length * size * 1.25;
        const x0 = q.align === "center" ? q.at.x - w / 2 : q.align === "right" ? q.at.x - w : q.at.x;
        const y0 = (q.base ?? "middle") === "middle" ? q.at.y - h / 2 : q.base === "bottom" ? q.at.y - h : q.at.y;
        d = p.x >= x0 - 4 && p.x <= x0 + w + 4 && p.y >= y0 - 4 && p.y <= y0 + h + 4 ? 0 : Infinity;
        break;
      }
      case "box": {
        const w = Math.max(...q.lines.map((l) => textWidth(l, 12))) + 12;
        const h = q.lines.length * 16 + 6;
        const x = q.align === "center" ? q.at.x - w / 2 : q.at.x;
        d = p.x >= x && p.x <= x + w && p.y >= q.at.y && p.y <= q.at.y + h ? 0 : Infinity;
        break;
      }
      case "rect":
        d = q.hit && p.x >= q.x && p.x <= q.x + q.w && p.y >= Math.min(q.y, q.y + q.h) && p.y <= Math.max(q.y, q.y + q.h) ? 0 : Infinity;
        break;
    }
    best = Math.min(best, d);
  }
  return best;
}
