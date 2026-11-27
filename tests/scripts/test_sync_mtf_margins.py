import importlib.util
from datetime import date
from decimal import Decimal
from pathlib import Path

ROOT = Path(__file__).resolve().parents[2]

SAMPLE = """10,26112026,0.00,0018891
20,0ABCL30,N0,INE674K07192,0.00,0.00,10.00,0.00,0.00,10.00
20,RELIANCE,EQ,INE002A01018,9.57,0.00,9.57,3.50,0.00,13.07
20,APLAPOLLO,EQ,INE702C01027,32.23,0.00,32.23,3.50,0.00,35.73
20,ATHERENERG,EQ,INE0LEZ01016,96.50,0.00,96.50,3.50,0.00,100.00
20,TINYCO,EQ,INE000000000,10.00,0.00,10.00,3.50,0.00,13.50
20,RELIANCE,BE,INE002A01018,9.57,0.00,9.57,3.50,0.00,13.07
"""


def test_parse_keeps_listed_liquid_equity_rows() -> None:
    spec = importlib.util.spec_from_file_location(
        "sync_mtf", ROOT / "scripts" / "sync_mtf_margins.py"
    )
    assert spec and spec.loader
    mod = importlib.util.module_from_spec(spec)
    spec.loader.exec_module(mod)
    day, margins = mod.parse(SAMPLE, {"RELIANCE", "APLAPOLLO", "ATHERENERG"})
    assert day == date(2026, 11, 26)
    # ATHERENERG: 100% margin (no funding); TINYCO: not in Nifty Total Market; bonds and BE skipped.
    assert margins == {"RELIANCE": Decimal("13.07"), "APLAPOLLO": Decimal("35.73")}
    assert "RELIANCE" in mod.eligible_symbols()
