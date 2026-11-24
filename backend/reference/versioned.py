"""Values that change over time: pick the one in force on a given day."""

from dataclasses import dataclass
from datetime import date


@dataclass(frozen=True)
class Versioned[T]:
    """(effective_from, value) pairs; `at(day)` returns the value in force on that day."""

    entries: tuple[tuple[date, T], ...]

    def __post_init__(self) -> None:
        days = [d for d, _ in self.entries]
        if not days or days != sorted(days) or len(set(days)) != len(days):
            raise ValueError("entries must be non-empty and in strictly rising date order")

    def at(self, day: date) -> T:
        found = self.entries[0][1]  # older days use the first known value
        for start, value in self.entries:
            if start > day:
                break
            found = value
        return found

    @property
    def latest(self) -> tuple[date, T]:
        return self.entries[-1]
