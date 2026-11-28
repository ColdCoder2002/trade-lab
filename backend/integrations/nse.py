"""Public NSE archive files (no login). Parsing only: downloads run in GitHub Actions scripts."""

from datetime import date, datetime

# Daily security-wise file with traded and delivered quantity (published in the evening).
DELIVERY_URL = "https://nsearchives.nseindia.com/products/content/sec_bhavdata_full_{d:%d%m%Y}.csv"

# Series with real delivery: EQ (normal), BE / BZ (trade-to-trade, every trade is delivered).
DELIVERY_SERIES = frozenset({"EQ", "BE", "BZ"})


def delivery_url(day: date) -> str:
    return DELIVERY_URL.format(d=day)


def parse_delivery(text: str) -> tuple[date | None, dict[str, tuple[int, int]]]:
    """(day, {symbol: (delivered qty, delivery % in basis points)}) from `sec_bhavdata_full`.

    Rows without a delivery figure ("-": no trades or a non-delivery series) are skipped.
    """
    lines = text.splitlines()
    if not lines:
        return None, {}
    head = [c.strip() for c in lines[0].split(",")]
    try:
        i_sym, i_ser, i_day = head.index("SYMBOL"), head.index("SERIES"), head.index("DATE1")
        i_qty, i_pct = head.index("DELIV_QTY"), head.index("DELIV_PER")
    except ValueError:
        return None, {}
    day: date | None = None
    out: dict[str, tuple[int, int]] = {}
    for line in lines[1:]:
        cols = [c.strip() for c in line.split(",")]
        if len(cols) < len(head) or cols[i_ser] not in DELIVERY_SERIES:
            continue
        try:
            qty = int(cols[i_qty])
            pct = round(float(cols[i_pct]) * 100)
            day = day or datetime.strptime(cols[i_day], "%d-%b-%Y").date()
        except ValueError:
            continue
        if qty >= 0 and 0 <= pct <= 10000:
            out[cols[i_sym].upper()] = (qty, pct)
    return day, out
