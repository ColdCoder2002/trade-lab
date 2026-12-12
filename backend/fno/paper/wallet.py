"""Which tables an F&O wallet lives in: the paper wallet (live market) or the simulator wallet
(a past day replayed). Both run the same engine, checks and ledger."""

from dataclasses import dataclass
from datetime import UTC, datetime

from backend.db.models import (
    FnoAccountCols,
    FnoFillCols,
    FnoOrderCols,
    FnoPaperAccount,
    FnoPaperFill,
    FnoPaperOrder,
    FnoSimAccount,
    FnoSimFill,
    FnoSimOrder,
)


@dataclass(frozen=True)
class Wallet:
    account: type[FnoAccountCols]
    order: type[FnoOrderCols]
    fill: type[FnoFillCols]
    sim: bool = False

    def stamp(self, now: int) -> datetime:
        """Time written on orders: the wall clock, or in the simulator the simulated time
        (so the day's order list and times follow the replayed day)."""
        return datetime.fromtimestamp(now, UTC) if self.sim else datetime.now(UTC)


PAPER = Wallet(FnoPaperAccount, FnoPaperOrder, FnoPaperFill)
SIM = Wallet(FnoSimAccount, FnoSimOrder, FnoSimFill, sim=True)
