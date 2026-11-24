from datetime import date
from decimal import Decimal

import pytest

from backend.reference import charges
from backend.reference.brokers import DEFAULT_PROFILE, PROFILES
from backend.reference.session import SESSIONS
from backend.reference.versioned import Versioned


def test_versioned_picks_the_rate_in_force() -> None:
    v = Versioned(((date(2020, 1, 1), "a"), (date(2024, 10, 1), "b")))
    assert v.at(date(2019, 5, 1)) == "a"  # before the first entry: oldest known value
    assert v.at(date(2024, 9, 30)) == "a"
    assert v.at(date(2024, 10, 1)) == "b"
    assert v.latest == (date(2024, 10, 1), "b")


def test_versioned_rejects_bad_order() -> None:
    with pytest.raises(ValueError):
        Versioned(((date(2024, 1, 1), 1), (date(2020, 1, 1), 2)))
    with pytest.raises(ValueError):
        Versioned(())


def test_current_rates() -> None:
    today = date(2026, 11, 24)
    assert charges.STT_STAMP["CNC"].at(today).stt_sell == Decimal("0.1")
    assert charges.STT_STAMP["MIS"].at(today).stt_buy == 0
    assert charges.EXCHANGE.at(today) == Decimal("0.00297")
    assert charges.SEBI.at(today) == Decimal("0.0001")
    assert charges.GST.at(today) == 18
    s = SESSIONS.at(today)
    assert (s.open, s.square_off, s.close) == (555, 915, 930)


def test_old_rates_stay_for_old_dates() -> None:
    old = date(2012, 1, 2)
    assert charges.STT_STAMP["CNC"].at(old).stt_buy == Decimal("0.125")
    assert charges.GST.at(old) == Decimal("12.36")
    assert charges.EXCHANGE.at(date(2024, 9, 30)) == Decimal("0.00325")


def test_profiles() -> None:
    assert DEFAULT_PROFILE in PROFILES
    assert set(PROFILES) == {
        "angel_one",
        "zerodha",
        "groww",
        "discount_20",
        "zero_delivery",
        "full_service",
    }
