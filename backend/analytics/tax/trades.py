"""Turn backtest trades into taxable amounts."""

from backend.analytics.backtest.run import ist_day
from backend.analytics.backtest.types import Trade
from backend.analytics.tax.compute import TaxTrade, is_long_term
from backend.reference.charges import Product


def taxable(trades: list[Trade], product: Product) -> list[TaxTrade]:
    """Closed trades only (open ones are not sold yet, so no tax)."""
    out: list[TaxTrade] = []
    for t in trades:
        if t.is_open:
            continue
        buy, sell = ist_day(t.entry_ts), ist_day(t.exit_ts)
        if product == "MIS":
            # business income: every charge, STT included, is an expense
            out.append(TaxTrade(buy, sell, t.net_pnl, "speculative"))
        else:
            # capital gain: transfer costs are deductible, STT is not
            gain = t.gross_pnl - (t.charges.total - t.charges.stt)
            out.append(TaxTrade(buy, sell, gain, "ltcg" if is_long_term(buy, sell) else "stcg"))
    return out
