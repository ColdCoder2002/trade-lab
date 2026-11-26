"""Paper trading building blocks shared by the matching engine, the ledger and the service."""

from dataclasses import dataclass, field
from datetime import date
from decimal import Decimal
from typing import Literal

Side = Literal["buy", "sell"]
# CNC: delivery; MIS: intraday; MTF: delivery bought with broker funding (margin trading).
Product = Literal["CNC", "MIS", "MTF"]
PRODUCTS: tuple[Product, ...] = ("CNC", "MIS", "MTF")
LONG_ONLY: frozenset[Product] = frozenset({"CNC", "MTF"})  # sells need shares already held
Kind = Literal["MARKET", "LIMIT", "SL", "SLM"]
# ENTRY: any order the user places; EXIT: "exit position"; TARGET / STOP: bracket legs;
# SQUAREOFF: the 15:15 intraday close-out.
Role = Literal["ENTRY", "EXIT", "TARGET", "STOP", "SQUAREOFF"]
Status = Literal["OPEN", "TRIGGERED", "FILLED", "CANCELLED", "REJECTED"]

LIVE: frozenset[Status] = frozenset({"OPEN", "TRIGGERED"})
CLOSING_ROLES: frozenset[Role] = frozenset({"EXIT", "TARGET", "STOP", "SQUAREOFF"})


@dataclass
class Order:
    token: str
    side: Side
    product: Product
    kind: Kind
    qty: int
    price: Decimal | None = None  # limit price (LIMIT, SL)
    trigger: Decimal | None = None  # SL, SLM
    role: Role = "ENTRY"
    status: Status = "OPEN"
    active_from: int = 0  # epoch seconds; earlier prices are ignored
    valid_day: date | None = None  # day order: expires at that close; None = until cancelled
    target: Decimal | None = None  # bracket legs, created when this entry fills
    stop: Decimal | None = None
    parent: "Order | None" = None
    id: int | None = None
    fill_price: Decimal | None = None
    fill_ts: int | None = None
    reason: str = ""
    changed: bool = False

    @property
    def live(self) -> bool:
        return self.status in LIVE

    def close(self, status: Status, reason: str) -> None:
        self.status = status
        self.reason = reason
        self.changed = True


@dataclass(frozen=True)
class Px:
    """A price observation: a 1-minute candle, or a live tick (all four prices equal)."""

    ts: int  # start, epoch seconds
    end: int  # first second after it (candle: ts + 60; tick: ts + 1)
    open: Decimal
    high: Decimal
    low: Decimal
    close: Decimal
    bid: Decimal | None = None  # best bid / ask from market depth (live ticks only)
    ask: Decimal | None = None

    @staticmethod
    def tick(ts: int, ltp: Decimal, bid: Decimal | None = None, ask: Decimal | None = None) -> "Px":
        return Px(ts, ts + 1, ltp, ltp, ltp, ltp, bid, ask)


@dataclass(frozen=True)
class Fill:
    order: Order
    qty: int
    price: Decimal
    ts: int


@dataclass
class TokenBook:
    """Everything the engine needs for one stock: its live orders and net positions."""

    token: str
    orders: list[Order]
    position: dict[Product, int] = field(default_factory=dict)
    fills: list[Fill] = field(default_factory=list)
    last: Decimal | None = None  # last price seen (fallback for the close-out)

    def __post_init__(self) -> None:
        for p in PRODUCTS:
            self.position.setdefault(p, 0)
