"""Prices for F&O paper trading from Angel: option quotes with market depth (NFO), finished
1-minute candles, and the underlying's close for expiry settlement."""

from dataclasses import dataclass
from datetime import date
from decimal import Decimal
from typing import Protocol

from backend.fno.live.chain import Quote, parse_quote
from backend.fno.paper.types import Level, Px
from backend.integrations.angel import QUOTE_BATCH, AngelClient
from backend.paper import clock
from backend.services import candles
from backend.services.paper_prices import ONE_MINUTE, THROTTLE
from backend.services.series import Bar

HUNDRED = Decimal(100)


@dataclass(frozen=True)
class OptionQuote:
    ltp: Decimal
    prev: Decimal
    bids: tuple[Level, ...]
    offers: tuple[Level, ...]

    @property
    def bid(self) -> Decimal | None:
        return self.bids[0].price if self.bids else None

    @property
    def ask(self) -> Decimal | None:
        return self.offers[0].price if self.offers else None

    def px(self, ts: int) -> Px:
        return Px.quote(ts, self.ltp, self.bids, self.offers)

    @staticmethod
    def of(q: Quote) -> "OptionQuote":
        return OptionQuote(
            q.ltp,
            q.prev,
            tuple(Level(lv.price, lv.qty) for lv in q.buy),
            tuple(Level(lv.price, lv.qty) for lv in q.sell),
        )


class FnoPrices(Protocol):
    def quotes(self, tokens: list[str]) -> dict[str, OptionQuote]: ...

    def minutes(self, token: str, start: int, end: int) -> list[Px]: ...

    def spot_close(self, day: date) -> Decimal | None: ...


class AngelFnoPrices:
    def __init__(self, client: AngelClient, index_token: str) -> None:
        self._client = client
        self._index = index_token
        self._closes: dict[date, Decimal | None] = {}

    def quotes(self, tokens: list[str]) -> dict[str, OptionQuote]:
        out: dict[str, OptionQuote] = {}
        for i in range(0, len(tokens), QUOTE_BATCH):
            for raw in self._client.quotes_full("NFO", tokens[i : i + QUOTE_BATCH]):
                q = parse_quote(raw)
                if q.token and q.ltp > 0:
                    out[q.token] = OptionQuote.of(q)
        return out

    def _bars(self, exchange: str, token: str, start: date, end: date) -> list[Bar]:
        self._client.throttle(THROTTLE)
        return candles.fetch(self._client, exchange, token, ONE_MINUTE, start, end)

    def minutes(self, token: str, start: int, end: int) -> list[Px]:
        """Finished 1-minute candles that overlap [start, end)."""
        bars = self._bars("NFO", token, clock.ist_day(start), clock.ist_day(end))
        return [
            Px(b.ts, b.ts + 60, b.o / HUNDRED, b.h / HUNDRED, b.low / HUNDRED, b.c / HUNDRED)
            for b in bars
            if start < b.ts + 60 <= end
        ]

    def spot_close(self, day: date) -> Decimal | None:
        """The index's last 1-minute close of that day (NSE settles on the closing value)."""
        if day not in self._closes:
            bars = self._bars("NSE", self._index, day, day)
            done = [b for b in bars if b.ts + 60 <= clock.session(day).close]
            self._closes[day] = Decimal(done[-1].c) / HUNDRED if done else None
        return self._closes[day]
