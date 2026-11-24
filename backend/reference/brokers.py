"""Broker brokerage profiles (published equity tariffs as of 2026-11; check the broker's page
when they change and add the new numbers). Users can also pass a custom profile."""

from decimal import Decimal
from typing import Annotated

from pydantic import BaseModel, ConfigDict, Field


class Brokerage(BaseModel):
    """Per executed order: `flat` if set, else `pct` of turnover limited to [minimum, cap]."""

    model_config = ConfigDict(extra="forbid", frozen=True)

    pct: Annotated[Decimal, Field(ge=0, le=5)] = Decimal(0)
    cap: Annotated[Decimal | None, Field(ge=0, le=100000)] = None
    minimum: Annotated[Decimal, Field(ge=0, le=1000)] = Decimal(0)
    flat: Annotated[Decimal | None, Field(ge=0, le=1000)] = None


class BrokerProfile(BaseModel):
    model_config = ConfigDict(extra="forbid", frozen=True)

    id: Annotated[str, Field(pattern=r"^[a-z0-9_]{2,30}$")] = "custom"
    name: Annotated[str, Field(max_length=60)] = "Custom"
    cnc: Brokerage
    mis: Brokerage
    dp_charge: Annotated[Decimal, Field(ge=0, le=1000)] = Decimal(
        0
    )  # per scrip per sell day (delivery)


D = Decimal

PROFILES: dict[str, BrokerProfile] = {
    p.id: p
    for p in (
        BrokerProfile(
            id="angel_one",
            name="Angel One",
            cnc=Brokerage(pct=D("0.1"), cap=D(20), minimum=D(2)),
            mis=Brokerage(pct=D("0.03"), cap=D(20)),
            dp_charge=D(20),
        ),
        BrokerProfile(
            id="zerodha",
            name="Zerodha",
            cnc=Brokerage(),  # free delivery
            mis=Brokerage(pct=D("0.03"), cap=D(20)),
            dp_charge=D(13),  # Rs 3.50 CDSL + Rs 9.50 Zerodha, GST added on top
        ),
        BrokerProfile(
            id="groww",
            name="Groww",
            cnc=Brokerage(pct=D("0.1"), cap=D(20), minimum=D(5)),
            mis=Brokerage(pct=D("0.1"), cap=D(20), minimum=D(5)),
            dp_charge=D("13.5"),
        ),
        BrokerProfile(
            id="discount_20",
            name="Discount (Rs 20 per order)",
            cnc=Brokerage(flat=D(20)),
            mis=Brokerage(flat=D(20)),
            dp_charge=D("15.93"),
        ),
        BrokerProfile(
            id="zero_delivery",
            name="Zero delivery brokerage",
            cnc=Brokerage(),
            mis=Brokerage(pct=D("0.03"), cap=D(20)),
            dp_charge=D("13.5"),
        ),
        BrokerProfile(
            id="full_service",
            name="Full-service (0.3%)",
            cnc=Brokerage(pct=D("0.3")),
            mis=Brokerage(pct=D("0.03")),
            dp_charge=D(20),
        ),
    )
}
DEFAULT_PROFILE = "angel_one"
