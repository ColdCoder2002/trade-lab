"""Walk one stock's orders through prices in time order: live ticks and 1-minute candles use
the same rules, so fills while the app is open and after-market reconciliation agree.

Per candle: orders filled at the open (gaps) go first, then the side of the candle the path
rule says came first (open nearer the high = high first). Bracket legs start on the next
candle. Time events: intraday (MIS) square-off at 15:15, day orders expire at the close.
"""

from decimal import Decimal

from backend.paper import clock
from backend.paper.matching import Edge, match
from backend.paper.types import CLOSING_ROLES, LONG_ONLY, Fill, Order, Px, Side, TokenBook


def _closing_qty(book: TokenBook, o: Order) -> int:
    pos = book.position[o.product]
    closes = (pos > 0 and o.side == "sell") or (pos < 0 and o.side == "buy")
    return min(o.qty, abs(pos)) if closes else 0


def _legs(book: TokenBook, entry: Order, qty: int, start: int) -> None:
    side: Side = "sell" if entry.side == "buy" else "buy"
    valid = entry.valid_day if entry.product == "MIS" else None
    for role, kind, level in (("TARGET", "LIMIT", entry.target), ("STOP", "SLM", entry.stop)):
        if level is None:
            continue
        leg = Order(
            token=entry.token,
            side=side,
            product=entry.product,
            kind=kind,  # type: ignore[arg-type]
            qty=qty,
            price=level if kind == "LIMIT" else None,
            trigger=level if kind == "SLM" else None,
            role=role,  # type: ignore[arg-type]
            active_from=start,
            valid_day=valid,
            parent=entry,
            changed=True,
        )
        book.orders.append(leg)


def _after_fill(book: TokenBook, o: Order) -> None:
    if o.parent is not None:  # one bracket leg filled: cancel the other (OCO)
        for other in book.orders:
            if other is not o and other.parent is o.parent and other.live:
                other.close("CANCELLED", "Other bracket leg filled")
    if book.position[o.product] == 0:
        for other in book.orders:
            if other.live and other.product == o.product and other.role in CLOSING_ROLES:
                other.close("CANCELLED", "Position closed")


def execute(book: TokenBook, o: Order, price: Decimal, ts: int, next_start: int) -> None:
    qty = o.qty
    if o.role in CLOSING_ROLES:
        qty = _closing_qty(book, o)
        if qty == 0:
            o.close("CANCELLED", "No open position")
            return
    elif o.product in LONG_ONLY and o.side == "sell" and book.position[o.product] < qty:
        o.close("REJECTED", "Not enough shares in holdings")
        return
    o.qty = qty
    o.fill_price, o.fill_ts = price, ts
    o.close("FILLED", "")
    book.position[o.product] += qty if o.side == "buy" else -qty
    book.fills.append(Fill(o, qty, price, ts))
    if o.role == "ENTRY" and (o.target is not None or o.stop is not None):
        _legs(book, o, qty, next_start)
    _after_fill(book, o)


def _order_rank(edge: Edge, high_first: bool) -> int:
    if edge == "open":
        return 0
    return 1 if (edge == "high") == high_first else 2


def on_price(book: TokenBook, px: Px, slip: Decimal) -> None:
    high_first = (px.high - px.open) <= (px.open - px.low)
    today = clock.ist_day(px.ts)
    candidates: list[tuple[int, int, Order, Decimal]] = []
    for o in book.orders:
        if not o.live or px.ts < o.active_from:
            continue
        if o.valid_day is not None and o.valid_day < today:
            continue  # expires at that day's close event
        got = match(o, px, slip)
        if got is not None:
            candidates.append((_order_rank(got[1], high_first), len(candidates), o, got[0]))
    for _, _, o, price in sorted(candidates, key=lambda c: (c[0], c[1])):
        if o.live:  # an earlier fill may have cancelled it
            execute(book, o, price, px.ts, px.end)
    book.last = px.close


def _square_off(book: TokenBook, at: int) -> None:
    """15:15: cancel pending intraday orders and queue market orders closing MIS positions."""
    for o in book.orders:
        if o.live and o.product == "MIS" and o.role != "SQUAREOFF":
            o.close("CANCELLED", "Intraday square-off")
    pos = book.position["MIS"]
    if pos:
        book.orders.append(
            Order(
                token=book.token,
                side="sell" if pos > 0 else "buy",
                product="MIS",
                kind="MARKET",
                qty=abs(pos),
                role="SQUAREOFF",
                active_from=at,
                valid_day=clock.ist_day(at),
                changed=True,
            )
        )


def _close_of_day(book: TokenBook, day: clock.Day) -> None:
    for o in book.orders:
        if not o.live or o.valid_day is None or o.valid_day > day.day:
            continue
        if o.role == "SQUAREOFF" and book.last is not None:
            execute(book, o, book.last, day.close - 1, day.close)  # no candle after 15:15
        else:
            o.close("CANCELLED", "Expired at close")


def advance(book: TokenBook, prices: list[Px], start: int, until: int, slip: Decimal) -> None:
    """Apply prices and time events from `start` up to `until` (epoch seconds)."""
    events: list[tuple[int, int, clock.Day]] = []
    for d in clock.trading_days(clock.ist_day(start), clock.ist_day(until)):
        if start < d.square_off <= until:
            events.append((d.square_off, 0, d))
        if start < d.close <= until:
            events.append((d.close, 1, d))
    queue = sorted((p for p in prices if p.ts <= until), key=lambda p: p.ts)
    pi = 0
    for at, kind, day in sorted(events, key=lambda e: (e[0], e[1])):
        while pi < len(queue) and queue[pi].ts < at:
            on_price(book, queue[pi], slip)
            pi += 1
        if kind == 0:
            _square_off(book, at)
        else:
            _close_of_day(book, day)
    for px in queue[pi:]:
        on_price(book, px, slip)
