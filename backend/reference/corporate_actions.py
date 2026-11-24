"""Split / bonus adjustments by Angel token: (ex-date, ratio).

Ratio = shares after / shares before (a 1:5 split is 5, a 1:1 bonus is 2). Candles before
the ex-date are divided by the ratio. Add an entry when the split detector flags a stock
whose Angel history is not already adjusted.
"""

from datetime import date
from decimal import Decimal

ADJUSTMENTS: dict[str, tuple[tuple[date, Decimal], ...]] = {}
