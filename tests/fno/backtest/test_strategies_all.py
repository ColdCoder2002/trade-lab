"""Every strategy on 60 random Nifty days (contexts built by the live code): each one fires,
and every signal keeps the shared rules (window, one trade a day, 10-60 points risk, 2R)."""

from collections import Counter
from dataclasses import replace
from datetime import datetime, time

import pytest

from backend.fno.backtest.strategy import Context
from backend.fno.strategies import ALL, BY_KEY
from backend.fno.strategies.common import IST, MAX_RISK, MIN_RISK
from tests.fno.backtest import market

FIRST5 = ["orb", "pdh_retest", "rejection", "sweep", "vwap_pullback"]


@pytest.fixture(scope="module")
def contexts() -> list[Context]:
    sessions = market.days(7, 62)
    out: list[Context] = []
    for i in range(2, len(sessions)):
        out += market.contexts(sessions, i, expiry_day=i % 5 == 0)
    return out


def test_registry() -> None:
    keys = [s.key for s in ALL]
    assert keys[:5] == FIRST5  # first five keep their order (the live call priority)
    assert len(ALL) == 42 and len(BY_KEY) == 42
    assert all(s.name and s.idea and not s.alerts for s in ALL)


def test_every_signal_keeps_the_rules(contexts: list[Context]) -> None:
    fired: Counter[str] = Counter()
    for n, ctx in enumerate(contexts):
        t = datetime.fromtimestamp(ctx.now, IST).time()
        for s in ALL:
            sig = s.decide(ctx)
            if sig is None:
                continue
            fired[s.key] += 1
            spot = ctx.last.close
            assert sig.valid_at(spot), (s.key, sig)
            risk = abs(spot - sig.stop)
            assert MIN_RISK <= risk <= MAX_RISK, (s.key, risk)
            assert abs(sig.target - spot) == 2 * risk, s.key
            assert time(9, 25) <= t <= time(14, 30), (s.key, t)
            assert sig.reason, s.key
            if n % 7 == 0:
                assert s.decide(replace(ctx, trades_today=1)) is None, s.key
    dead = [s.key for s in ALL if fired[s.key] == 0 and s.pair is None]
    assert not dead, f"never fired on 60 random days: {dead}"


def test_expiry_orb_only_on_expiry(contexts: list[Context]) -> None:
    s = BY_KEY["expiry_orb"]
    assert all(s.decide(c) is None for c in contexts if not c.expiry_day)
