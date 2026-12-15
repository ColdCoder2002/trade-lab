"""F&O intraday strategies, each a plain rule on 5-minute candles and levels (see
backend.fno.backtest.strategy). Adding one = a function + a line in ALL."""

from backend.fno.backtest.strategy import Strategy
from backend.fno.strategies.breakouts import BREAKOUTS
from backend.fno.strategies.first5 import FIRST5
from backend.fno.strategies.patterns import PATTERNS
from backend.fno.strategies.reversal import REVERSAL
from backend.fno.strategies.trend import TREND

ALL: tuple[Strategy, ...] = FIRST5 + BREAKOUTS + TREND + REVERSAL + PATTERNS
BY_KEY = {s.key: s for s in ALL}
