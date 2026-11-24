"""Prices for paper trading: live quotes with market depth and 1-minute candles from Angel."""

from dataclasses import dataclass
from decimal import Decimal, InvalidOperation
from typing import Any, Protocol

from backend.integrations.angel import QUOTE_BATCH, AngelClient, AngelError
from backend.paper import clock
from backend.paper.types import Px
from backend.services import candles
from backend.services.candles import FetchSpec

ONE_MINUTE = FetchSpec("ONE_MINUTE", 29, 0)  # Angel: 30 days of 1m candles per call
CATCH_UP_S = 29 * 86400  # older gaps cannot be replayed from 1m candles
THROTTLE = 0.35


@dataclass(frozen=True)
class LiveQuote:
    ltp: Decimal
    prev_close: Decimal
    bid: Decimal | None = None
    ask: Decimal | None = None


class Prices(Protocol):
    def quotes(self, tokens: list[str]) -> dict[str, LiveQuote]: ...

    def minutes(self, token: str, start: int, end: int) -> list[Px]: ...


def _dec(v: object) -> Decimal:
    try:
        return Decimal(str(v))
    except InvalidOperation as exc:
        raise AngelError("bad number in quote") from exc


def _best(depth: Any, side: str) -> Decimal | None:
    try:
        price = _dec(depth[side][0]["price"])
    except (KeyError, IndexError, TypeError):
        return None
    return price if price > 0 else None


class AngelPrices:
    def __init__(self, client: AngelClient) -> None:
        self._client = client

    def quotes(self, tokens: list[str]) -> dict[str, LiveQuote]:
        out: dict[str, LiveQuote] = {}
        for i in range(0, len(tokens), QUOTE_BATCH):
            for q in self._client.quotes_full("NSE", tokens[i : i + QUOTE_BATCH]):
                depth = q.get("depth")
                out[str(q.get("symbolToken", ""))] = LiveQuote(
                    ltp=_dec(q.get("ltp")),
                    prev_close=_dec(q.get("close")),
                    bid=_best(depth, "buy"),
                    ask=_best(depth, "sell"),
                )
        return out

    def minutes(self, token: str, start: int, end: int) -> list[Px]:
        """Finished 1-minute candles that overlap [start, end)."""
        self._client.throttle(THROTTLE)
        bars = candles.fetch(
            self._client, "NSE", token, ONE_MINUTE, clock.ist_day(start), clock.ist_day(end)
        )
        hundred = Decimal(100)
        return [
            Px(
                b.ts,
                b.ts + 60,
                Decimal(b.o) / hundred,
                Decimal(b.h) / hundred,
                Decimal(b.low) / hundred,
                Decimal(b.c) / hundred,
            )
            for b in bars
            if b.ts + 60 > start and b.ts + 60 <= end
        ]
