"""Build candles: a trend into a pattern's textbook shape (shifted up by 200)."""

from backend.analytics.patterns.library import Pattern
from backend.analytics.patterns.shapes import Bars

OFFSET = 200.0


def lead_trend(p: Pattern) -> str:
    if p.side == "bull":
        return "up" if p.kind == "continuation" else "down"
    if p.side == "bear":
        return "down" if p.kind == "continuation" else "up"
    return "down"


def with_trend(p: Pattern, trend: str | None = None, n: int = 12) -> Bars:
    t = trend or lead_trend(p)
    first_open = p.shape[0][0] + OFFSET
    o: list[float] = []
    h: list[float] = []
    lo: list[float] = []
    c: list[float] = []
    for k in range(n):
        steps = n - k
        if t == "down":
            op = first_open + steps * 6 + 4
            cl = op - 9
        elif t == "up":
            op = first_open - steps * 6 - 4
            cl = op + 9
        else:
            op = first_open + (2 if k % 2 else -2)
            cl = first_open + (-2 if k % 2 else 2)
        o.append(op)
        c.append(cl)
        h.append(max(op, cl) + 2)
        lo.append(min(op, cl) - 2)
    for so, sh, sl, sc in p.shape:
        o.append(so + OFFSET)
        h.append(sh + OFFSET)
        lo.append(sl + OFFSET)
        c.append(sc + OFFSET)
    return Bars(o, h, lo, c)
