"""The live calls' market data from Angel, with the owner's session (fresh, never cached:
a call must see the candle that just closed)."""

from datetime import date
from decimal import Decimal

from backend.fno import config as fno_config
from backend.fno.live.chain import parse_quote, pct
from backend.fno.paper.prices import AngelFnoPrices, OptionQuote
from backend.integrations.angel import AngelClient
from backend.services import candles, series
from backend.services.paper_prices import ONE_MINUTE
from backend.services.series import Bar

FIVE = "FIVE_MINUTE"


class AngelMarket:
    def __init__(self, client: AngelClient, index_token: str) -> None:
        self._client = client
        self._index = index_token
        self._prices = AngelFnoPrices(client, index_token)

    def _five(self, exchange: str, token: str, a: date, b: date) -> list[Bar]:
        raw = self._client.candles(
            exchange, token, FIVE, f"{a:%Y-%m-%d} 09:00", f"{b:%Y-%m-%d} 15:30"
        )
        return series.merge([], [series.parse_angel_row(r) for r in raw])

    def index5(self, a: date, b: date) -> list[Bar]:
        return self._five("NSE", self._index, a, b)

    def fut5(self, token: str, day: date) -> list[Bar]:
        return self._five("NFO", token, day, day)

    def index1(self, day: date) -> list[Bar]:
        return candles.fetch(self._client, "NSE", self._index, ONE_MINUTE, day, day)

    def spot_vix(self) -> tuple[Decimal, Decimal | None]:
        rows = self._client.quotes_full("NSE", [self._index, fno_config.VIX_TOKEN])
        qs = {q.token: q for q in (parse_quote(r) for r in rows)}
        idx, vix = qs.get(self._index), qs.get(fno_config.VIX_TOKEN)
        if idx is None or idx.ltp <= 0:
            raise LookupError("no Nifty quote")
        return idx.ltp, pct(vix.ltp, vix.prev) if vix is not None else None

    def quotes(self, tokens: list[str]) -> dict[str, OptionQuote]:
        return self._prices.quotes(tokens)
