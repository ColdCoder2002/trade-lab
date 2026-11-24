"""NSE equity session times (IST minutes after midnight)."""

from dataclasses import dataclass
from datetime import date

from backend.reference.versioned import Versioned


@dataclass(frozen=True)
class Session:
    open: int
    square_off: int  # intraday (MIS) positions are closed from this time
    close: int


SESSIONS = Versioned(((date(2010, 1, 4), Session(9 * 60 + 15, 15 * 60 + 15, 15 * 60 + 30)),))
