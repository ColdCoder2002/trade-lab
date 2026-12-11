"""F&O paper trading building blocks: orders, prices with market depth, one contract's book."""

from dataclasses import dataclass, field
from datetime import date
from decimal import Decimal
from typing import Literal

Side = Literal["buy", "sell"]
# MIS: intraday, closed at 15:15; NRML: carried overnight up to expiry.
Product = Literal["MIS", "NRML"]
PRODUCTS: tuple[Product, ...] = ("MIS", "NRML")
Kind = Literal["MARKET", "LIMIT", "SLM"]
# ENTRY: any order the user places; EXIT: "exit position"; TARGET / STOP: exits created when
# the entry fills; SQUAREOFF: the 15:15 intraday close-out; SETTLE: expiry at intrinsic value.
Role = Literal["ENTRY", "EXIT", "TARGET", "STOP", "SQUAREOFF", "SETTLE"]
Status = Literal["OPEN", "TRIGGERED", "FILLED", "CANCELLED", "REJECTED"]
Opt = Literal["CE", "PE"]

LIVE: frozenset[Status] = frozenset({"OPEN", "TRIGGERED"})
CLOSING_ROLES: frozenset[Role] = frozenset({"EXIT", "TARGET", "STOP", "SQUAREOFF", "SETTLE"})


@dataclass(frozen=True)
class Contract:
    """What the engine and the ledger need to know about one option."""

    token: str
    symbol: str
    opt: Opt
    strike: Decimal
    expiry: date
    lot_size: int


@dataclass
class Order:
    token: str
    side: Side
    product: Product
    kind: Kind
    qty: int
    price: Decimal | None = None  # LIMIT price
    trigger: Decimal | None = None  # SLM trigger (moves up / down with a trailing stop)
    role: Role = "ENTRY"
    status: Status = "OPEN"
    active_from: int = 0  # epoch seconds; earlier prices are ignored
    valid_day: date | None = None  # day order: expires at that close; None = until cancelled
    target: Decimal | None = None  # exits created when this entry fills
    stop: Decimal | None = None
    trail: Decimal | None = None  # trailing step in premium points (entry and its STOP leg)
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
class Level:
    price: Decimal
    qty: int


@dataclass(frozen=True)
class Px:
    """A price observation: a 1-minute candle, or a live quote (all four prices equal) with
    its market depth (best five bids and offers)."""

    ts: int  # start, epoch seconds
    end: int  # first second after it (candle: ts + 60; quote: ts + 1)
    open: Decimal
    high: Decimal
    low: Decimal
    close: Decimal
    bids: tuple[Level, ...] = ()
    offers: tuple[Level, ...] = ()

    @property
    def is_quote(self) -> bool:
        return self.end - self.ts == 1

    @staticmethod
    def quote(
        ts: int, ltp: Decimal, bids: tuple[Level, ...] = (), offers: tuple[Level, ...] = ()
    ) -> "Px":
        return Px(ts, ts + 1, ltp, ltp, ltp, ltp, bids, offers)


@dataclass(frozen=True)
class Fill:
    order: Order
    qty: int
    price: Decimal
    ts: int


@dataclass
class ContractBook:
    """Everything the engine needs for one contract: its live orders and net positions."""

    contract: Contract
    orders: list[Order]
    position: dict[Product, int] = field(default_factory=dict)
    fills: list[Fill] = field(default_factory=list)
    last: Decimal | None = None  # last price seen (fallback for the close-out)

    def __post_init__(self) -> None:
        for p in PRODUCTS:
            self.position.setdefault(p, 0)

    @property
    def token(self) -> str:
        return self.contract.token
