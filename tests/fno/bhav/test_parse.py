import io
import zipfile
from datetime import date

import pytest

from backend.fno.bhav import parse as bhav

OLD_HEAD = (
    "INSTRUMENT,SYMBOL,EXPIRY_DT,STRIKE_PR,OPTION_TYP,OPEN,HIGH,LOW,CLOSE,SETTLE_PR,"
    "CONTRACTS,VAL_INLAKH,OPEN_INT,CHG_IN_OI,TIMESTAMP,"
)
NEW_COLS = [
    "TradDt",
    "BizDt",
    "Sgmt",
    "Src",
    "FinInstrmTp",
    "FinInstrmId",
    "ISIN",
    "TckrSymb",
    "SctySrs",
    "XpryDt",
    "FininstrmActlXpryDt",
    "StrkPric",
    "OptnTp",
    "FinInstrmNm",
    "OpnPric",
    "HghPric",
    "LwPric",
    "ClsPric",
    "LastPric",
    "PrvsClsgPric",
    "UndrlygPric",
    "SttlmPric",
    "OpnIntrst",
    "ChngInOpnIntrst",
    "TtlTradgVol",
    "TtlTrfVal",
    "TtlNbOfTxsExctd",
    "SsnId",
    "NewBrdLotQty",
    "Rmks",
    "Rsvd1",
    "Rsvd2",
    "Rsvd3",
    "Rsvd4",
]


def _zip(name: str, lines: list[str]) -> bytes:
    buf = io.BytesIO()
    with zipfile.ZipFile(buf, "w") as z:
        z.writestr(name, "\n".join(lines) + "\n")
    return buf.getvalue()


def _old(*cells: object) -> str:
    return ",".join(str(c) for c in cells) + ",23-OCT-2023,"


def old_file() -> bytes:
    x = "26-Oct-2023"
    return _zip(
        "fo23OCT2023bhav.csv",
        [
            OLD_HEAD,
            # options: notional / (contracts x (strike + settle)) = 50; the future says 75
            # (as a near future can, right after a lot change): the options win
            _old(
                "FUTIDX",
                "NIFTY",
                x,
                0,
                "XX",
                19400,
                19450,
                19250,
                19269.2,
                19387.0,
                100,  # the near future still says lot 75 (as right after a lot change)
                1454.025,
                1000,
                10,
            ),
            _old("FUTIDX", "NIFTY", "30-Nov-2023", 0, "XX", 1, 1, 1, 1, 1, 9, 9, 1, 1),
            _old("FUTIDX", "BANKNIFTY", x, 0, "XX", 1, 1, 1, 1, 1, 1, 1, 1, 1),
            _old(
                "OPTIDX",
                "NIFTY",
                x,
                19300,
                "CE",
                120,
                150,
                60,
                75.5,
                75.5,
                100,
                968.775,
                250000,
                -5000,
            ),
            _old(
                "OPTIDX", "NIFTY", x, 19300, "PE", 90, 160, 70, 140.25, 1, 100, 965.05, 300000, 8000
            ),
            _old("OPTIDX", "NIFTY", x, 21000, "CE", 1, 1, 0.5, 0.6, 0.6, 1, 1, 500, 0),  # far
            _old("OPTIDX", "NIFTY", "02-Nov-2023", 19300, "CE", 2, 2, 1, 1, 1, 1, 1, 9, 1),
        ],
    )


def _new(**kw: str) -> str:
    base = {c: "" for c in NEW_COLS} | {"TckrSymb": "NIFTY", "XpryDt": "2025-10-28"}
    return ",".join((base | kw)[c] for c in NEW_COLS)


def new_file() -> bytes:
    def opt(kind: str, o: str, h: str, low: str, c: str, oi: str, doi: str) -> str:
        return _new(
            FinInstrmTp="IDO",
            StrkPric="26000.00",
            OptnTp=kind,
            OpnPric=o,
            HghPric=h,
            LwPric=low,
            ClsPric=c,
            OpnIntrst=oi,
            ChngInOpnIntrst=doi,
            NewBrdLotQty="75",
        )

    return _zip(
        "BhavCopy_NSE_FO_0_0_0_20251023_F_0000.csv",
        [
            ",".join(NEW_COLS),
            _new(
                FinInstrmTp="IDF",
                OpnPric="25950",
                HghPric="26050",
                LwPric="25900",
                ClsPric="25976.90",
                NewBrdLotQty="25",  # an older contract: the options' own lot wins
            ),
            opt("PE", "80.05", "146.55", "54.00", "120.70", "6883650", "100"),
            opt("CE", "161.25", "237.35", "88.50", "102.50", "11452725", "-50"),
        ],
    )


def test_urls_follow_the_format_change() -> None:
    assert bhav.url(date(2023, 10, 23)).endswith("/2023/OCT/fo23OCT2023bhav.csv.zip")
    assert bhav.url(date(2025, 10, 23)).endswith(
        "/fo/BhavCopy_NSE_FO_0_0_0_20251023_F_0000.csv.zip"
    )


def test_old_format_lot_from_the_options_notional() -> None:
    rec = bhav.parse(old_file(), date(2023, 10, 23))
    assert rec["expiry"] == "2023-10-26"
    assert rec["lot"] == 50
    assert rec["fut"] == [19400.0, 19450.0, 19250.0, 19269.2]
    assert rec["opts"] == [
        [19300, "C", 120.0, 150.0, 60.0, 75.5, 250000, -5000],
        [19300, "P", 90.0, 160.0, 70.0, 140.25, 300000, 8000],
    ]


def test_old_format_lot_on_expiry_day() -> None:
    """On expiry day NSE puts Nifty's final price in the settle column; the close still gives
    the lot."""
    x = "26-Oct-2023"
    blob = _zip(
        "fo26OCT2023bhav.csv",
        [
            OLD_HEAD,
            _old(
                "FUTIDX", "NIFTY", x, 0, "XX", 19100, 19150, 19050, 19122, 19122.4, 50, 716.0, 1, 1
            ),
            # 75 lots: 100 contracts x 75 x (19300 + 0.5) = 1447.5 lakh; settle = final Nifty
            _old("OPTIDX", "NIFTY", x, 19300, "CE", 2, 3, 0.1, 0.5, 19122.4, 100, 1447.5, 9000, 10),
            _old("OPTIDX", "NIFTY", x, 19000, "PE", 1, 2, 0.1, 0.4, 19122.4, 100, 1425.3, 9000, 10),
        ],
    )
    assert bhav.parse(blob, date(2023, 10, 26))["lot"] == 75


def test_udiff_lot_printed_on_the_options() -> None:
    rec = bhav.parse(new_file(), date(2025, 10, 23))
    assert rec["expiry"] == "2025-10-28" and rec["lot"] == 75
    assert rec["opts"][0] == [26000, "C", 161.25, 237.35, 88.5, 102.5, 11452725, -50]
    assert rec["opts"][1][:6] == [26000, "P", 80.05, 146.55, 54.0, 120.7]


def test_bad_files_raise() -> None:
    with pytest.raises(bhav.BhavError):
        bhav.parse(b"not a zip", date(2025, 10, 23))
    with pytest.raises(bhav.BhavError):
        bhav.parse(_zip("x.csv", [OLD_HEAD]), date(2023, 10, 23))
