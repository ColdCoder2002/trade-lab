"""Walk one contract's orders through prices in time order: live quotes and 1-minute candles
use the same rules, so fills while the app is open and the after-close replay agree.

Per candle: fills at the open (gaps) go first, then the side of the candle the path rule says
came first (open nearer the high = high first). Exit legs start on the next candle. A trailing
stop is checked at its old level first, then moves with the candle's best price (cautious).
Time events: intraday (MIS) square-off at 15:15; at the close day orders expire, and on expiry
day every position settles at its intrinsic value (Nifty options are cash settled).
"""

from collections.abc import Callable
from datetime import date
from decimal import Decimal

from backend.fno.paper.matching import Edge, match, paise
from backend.fno.paper.types import CLOSING_ROLES, ContractBook, Fill, Order, Px, Side
from backend.paper import clock

SpotClose = Callable[[date], Decimal | None]  # the underlying's close on a day, if known


def intrinsic(book: ContractBook, spot: Decimal) -> Decimal:
    c = book.contract
    value = spot - c.strike if c.opt == "CE" else c.strike - spot
    return paise(max(value, Decimal(0)))


def _closing_qty(book: ContractBook, o: Order) -> int:
    pos = book.position[o.product]
    closes = (pos > 0 and o.side == "sell") or (pos < 0 and o.side == "buy")
    return min(o.qty, abs(pos)) if closes else 0


def _legs(book: ContractBook, entry: Order, qty: int, start: int) -> None:
    side: Side = "sell" if entry.side == "buy" else "buy"
    valid = entry.valid_day if entry.product == "MIS" else None
    if entry.target is not None:
        book.orders.append(
            Order(
                book.token,
                side,
                entry.product,
                "LIMIT",
                qty,
                price=entry.target,
                role="TARGET",
                active_from=start,
                valid_day=valid,
                parent=entry,
                changed=True,
            )
        )
    if entry.stop is not None:
        book.orders.append(
            Order(
                book.token,
                side,
                entry.product,
                "SLM",
                qty,
                trigger=entry.stop,
                role="STOP",
                trail=entry.trail,
                active_from=start,
                valid_day=valid,
                parent=entry,
                changed=True,
            )
        )


def _after_fill(book: ContractBook, o: Order) -> None:
    if o.parent is not None:  # one exit leg filled: cancel the other (OCO)
        for other in book.orders:
            if other is not o and other.parent is o.parent and other.live:
                other.close("CANCELLED", "Other exit filled")
    if book.position[o.product] == 0:
        for other in book.orders:
            if other.live and other.product == o.product and other.role in CLOSING_ROLES:
                other.close("CANCELLED", "Position closed")


def execute(book: ContractBook, o: Order, price: Decimal, ts: int, next_start: int) -> None:
    qty = o.qty
    if o.role in CLOSING_ROLES:
        qty = _closing_qty(book, o)
        if qty == 0:
            o.close("CANCELLED", "No open position")
            return
    o.qty = qty
    o.fill_price, o.fill_ts = price, ts
    o.close("FILLED", o.reason if o.role == "SETTLE" else "")
    book.position[o.product] += qty if o.side == "buy" else -qty
    book.fills.append(Fill(o, qty, price, ts))
    if o.role == "ENTRY" and (o.target is not None or o.stop is not None):
        _legs(book, o, qty, next_start)
    _after_fill(book, o)


def _order_rank(edge: Edge, high_first: bool) -> int:
    if edge == "open":
        return 0
    return 1 if (edge == "high") == high_first else 2


def _trail(book: ContractBook, px: Px) -> None:
    """Move trailing stops after a price: a sell stop up to (high - step), a buy stop down to
    (low + step); never back."""
    for o in book.orders:
        if not o.live or o.role != "STOP" or o.trail is None or o.trigger is None:
            continue
        if px.ts < o.active_from:
            continue
        if o.side == "sell":
            level = paise(px.high - o.trail)
            if level > o.trigger:
                o.trigger, o.changed = level, True
        else:
            level = paise(px.low + o.trail)
            if level < o.trigger:
                o.trigger, o.changed = level, True


def on_price(book: ContractBook, px: Px, slip: Decimal) -> None:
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
    _trail(book, px)
    book.last = px.close


def _square_off(book: ContractBook, at: int) -> None:
    """15:15: cancel pending intraday orders and queue market orders closing MIS positions."""
    for o in book.orders:
        if o.live and o.product == "MIS" and o.role != "SQUAREOFF":
            o.close("CANCELLED", "Intraday square-off")
    pos = book.position["MIS"]
    if pos:
        book.orders.append(
            Order(
                book.token,
                "sell" if pos > 0 else "buy",
                "MIS",
                "MARKET",
                abs(pos),
                role="SQUAREOFF",
                active_from=at,
                valid_day=clock.ist_day(at),
                changed=True,
            )
        )


def _settle(book: ContractBook, day: clock.Day, spot: Decimal | None) -> None:
    """Expiry: cancel what is pending and close every position at its intrinsic value."""
    for o in book.orders:
        if o.live:
            o.close("CANCELLED", "Contract expired")
    price = intrinsic(book, spot) if spot is not None else book.last
    if price is None:
        return  # no price at all: left open, settled by the next run that has one
    for product, pos in book.position.items():
        if not pos:
            continue
        o = Order(
            book.token,
            "sell" if pos > 0 else "buy",
            product,
            "MARKET",
            abs(pos),
            role="SETTLE",
            active_from=day.close,
            valid_day=day.day,
            changed=True,
            reason="Expired: settled at intrinsic value" if spot is not None else "Expired",
        )
        book.orders.append(o)
        execute(book, o, price, day.close - 1, day.close)


def settle_late(book: ContractBook, spot_close: SpotClose) -> None:
    """A contract whose expiry close was never replayed (no run that evening): settle it now."""
    if any(book.position.values()):
        _settle(book, clock.session(book.contract.expiry), spot_close(book.contract.expiry))


def _close_of_day(book: ContractBook, day: clock.Day, spot_close: SpotClose) -> None:
    for o in book.orders:
        if not o.live or o.valid_day is None or o.valid_day > day.day:
            continue
        if o.role == "SQUAREOFF" and book.last is not None:
            execute(book, o, book.last, day.close - 1, day.close)  # no candle after 15:15
        else:
            o.close("CANCELLED", "Expired at close")
    if day.day >= book.contract.expiry:
        _settle(book, day, spot_close(book.contract.expiry))


def advance(
    book: ContractBook,
    prices: list[Px],
    start: int,
    until: int,
    slip: Decimal,
    spot_close: SpotClose,
) -> None:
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
            _close_of_day(book, day, spot_close)
    for px in queue[pi:]:
        on_price(book, px, slip)
