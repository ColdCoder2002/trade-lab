"""The paper engine's price source for the simulator: a packed past day at a simulated time.
Never looks past `now`, so a replay cannot see the future."""

from datetime import date
from decimal import Decimal

from backend.fno.paper.prices import OptionQuote
from backend.fno.paper.types import Px
from backend.fno.sim.day import SimDay


class SimPrices:
    def __init__(self, day: SimDay, now: int) -> None:
        self._day = day
        self._now = now
        self._prev: dict[str, Decimal] = {
            o["token"]: Decimal(o["prev"]) / 100
            for o in day.payload["options"]
            if o["prev"] is not None
        }

    def quotes(self, tokens: list[str]) -> dict[str, OptionQuote]:
        out: dict[str, OptionQuote] = {}
        for t in tokens:
            p = self._day.price(t, self._now)
            if p is not None:
                # no market depth in stored data: fills use the candle rule with slippage
                out[t] = OptionQuote(p, self._prev.get(t, p), (), ())
        return out

    def minutes(self, token: str, start: int, end: int) -> list[Px]:
        return self._day.minute_bars(token, start, min(end, self._now))

    def spot_close(self, day: date) -> Decimal | None:
        if day != self._day.day or self._now < self._day.close_ts:
            return None
        return self._day.spot_close()
