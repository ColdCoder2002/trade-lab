"""F&O intraday strategies, each a plain rule on 5-minute candles and levels (see
backend.fno.backtest.strategy). Adding one = a function + a line in ALL."""

from backend.fno.backtest.strategy import Strategy
from backend.fno.strategies.first5 import FIRST5

ALL: tuple[Strategy, ...] = FIRST5
BY_KEY = {s.key: s for s in ALL}
