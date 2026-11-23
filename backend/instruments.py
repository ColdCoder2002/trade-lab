"""Known instruments. Phase 0 has a single demo stock."""

from dataclasses import dataclass


@dataclass(frozen=True)
class Instrument:
    symbol: str
    exchange: str
    symbol_token: str  # public NSE instrument id, not a secret
    name: str


RELIANCE = Instrument("RELIANCE", "NSE", "2885", "Reliance Industries")

BY_SYMBOL = {i.symbol: i for i in (RELIANCE,)}
