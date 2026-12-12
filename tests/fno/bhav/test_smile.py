"""The chain's volatility curve: odd prints dropped, the forward from put-call parity."""

import math

from backend.fno.bhav import smile
from backend.fno.pricing import bs

T, R, S = 3 / 365, 0.065, 20000.0


def test_fit_drops_an_odd_print() -> None:
    pts = [(x / 100, 0.12 + 2 * (x / 100) ** 2) for x in range(-5, 6)]
    pts[3] = (pts[3][0], 0.60)  # a stale trade
    curve = smile.fit(pts)
    assert curve is not None
    assert abs(curve.iv(S * math.exp(-0.02), S) - (0.12 + 2 * 0.02**2)) < 0.002
    assert abs(curve.iv(S, S) - 0.12) < 0.001  # the rest keep (about) their own volatility
    assert curve.iv(S * 2, S) == curve.iv(S * math.exp(0.05), S)  # flat outside the range


def test_basis_from_parity() -> None:
    fwd = S + 40  # the market prices options on a forward 40 points above spot
    opts = []
    for k in range(19800, 20250, 50):
        for side in ("C", "P"):
            opts.append([k, side, 0, 0, 0, bs.price(fwd, k, T, 0.13, R, side == "C"), 0, 0])
    assert abs(smile.basis(opts, S, T, R, 5) - 40) < 0.5
    assert smile.basis([], S, T, R, 5) == 0.0


def test_smile_uses_the_out_of_the_money_side_and_skips_ticks() -> None:
    opts = []
    for k in range(19500, 20550, 50):
        iv = 0.12 + 1.5 * math.log(k / S) ** 2
        for side in ("C", "P"):
            opts.append([k, side, 0, 0, 0, max(bs.price(S, k, T, iv, R, side == "C"), 0.05), 0, 0])
    curve = smile.smile(opts, S, T, R, 5)
    assert curve is not None
    for k in (19800, 20000, 20200):
        assert abs(curve.iv(k, S) - (0.12 + 1.5 * math.log(k / S) ** 2)) < 0.005
    assert smile.smile(opts, S, 0, R, 5) is None
