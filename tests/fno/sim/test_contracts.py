from datetime import date

from backend.fno.sim import contracts as sc


def test_synth_token_round_trip() -> None:
    t = sc.synth_token(date(2025, 1, 9), 23500, "CE")
    assert t == "S250109C23500" and len(t) <= 16
    assert sc.parse_synth(t) == (date(2025, 1, 9), 23500, "CE")
    assert sc.parse_synth("S250109P9500") == (date(2025, 1, 9), 9500, "PE")
    for bad in ("52816", "S251309C100", "S250109X23500", "S250109C"):
        assert sc.parse_synth(bad) is None


def test_symbol_like_angel() -> None:
    assert sc.symbol("NIFTY", date(2025, 1, 9), 23500, "PE") == "NIFTY09JAN2523500PE"


def every_day(_: date) -> bool:
    return True


def test_weekly_expiry_thursday_then_tuesday() -> None:
    assert sc.weekly_expiry(date(2025, 1, 6), every_day) == date(2025, 1, 9)  # Mon -> Thu
    assert sc.weekly_expiry(date(2025, 1, 9), every_day) == date(2025, 1, 9)  # expiry day
    assert sc.weekly_expiry(date(2025, 8, 29), every_day) == date(2025, 9, 2)  # rule changed
    assert sc.weekly_expiry(date(2026, 1, 7), every_day) == date(2026, 1, 13)  # Wed -> Tue


def test_holiday_moves_expiry_earlier() -> None:
    def trading(d: date) -> bool:
        return d != date(2024, 3, 28)  # a Thursday off

    assert sc.weekly_expiry(date(2024, 3, 25), trading) == date(2024, 3, 27)
