"""Database tables."""

from datetime import UTC, date, datetime
from decimal import Decimal
from typing import TYPE_CHECKING, Any, ClassVar

from sqlalchemy import (
    BigInteger,
    Boolean,
    Date,
    DateTime,
    ForeignKey,
    Integer,
    LargeBinary,
    Numeric,
    SmallInteger,
    String,
    Text,
    UniqueConstraint,
    false,
)
from sqlalchemy.orm import DeclarativeBase, Mapped, declared_attr, mapped_column


def utcnow() -> datetime:
    return datetime.now(UTC)


class Base(DeclarativeBase):
    pass


class User(Base):
    __tablename__ = "users"

    id: Mapped[int] = mapped_column(primary_key=True)
    client_code: Mapped[str] = mapped_column(String(32), unique=True)
    name: Mapped[str] = mapped_column(String(200), default="")
    # the user's own SmartAPI key, AES-256-GCM encrypted
    api_key_enc: Mapped[bytes | None] = mapped_column(LargeBinary, nullable=True, default=None)
    created_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), default=utcnow)


class AuthSession(Base):
    __tablename__ = "sessions"

    id: Mapped[int] = mapped_column(primary_key=True)
    token_hash: Mapped[str] = mapped_column(String(64), unique=True)
    user_id: Mapped[int] = mapped_column(ForeignKey("users.id", ondelete="CASCADE"), index=True)
    jwt_enc: Mapped[bytes] = mapped_column(LargeBinary)
    refresh_enc: Mapped[bytes] = mapped_column(LargeBinary)
    feed_enc: Mapped[bytes] = mapped_column(LargeBinary)
    expires_at: Mapped[datetime] = mapped_column(DateTime(timezone=True))
    created_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), default=utcnow)


class LoginFailure(Base):
    __tablename__ = "login_failures"

    id: Mapped[int] = mapped_column(primary_key=True)
    key: Mapped[str] = mapped_column(String(80), index=True)
    created_at: Mapped[datetime] = mapped_column(
        DateTime(timezone=True), default=utcnow, index=True
    )


class AuditEvent(Base):
    """Security-relevant actions. Never holds MPIN, TOTP, tokens or raw IPs."""

    __tablename__ = "audit_events"

    id: Mapped[int] = mapped_column(primary_key=True)
    user_id: Mapped[int | None] = mapped_column(
        ForeignKey("users.id", ondelete="SET NULL"), index=True
    )
    client_code: Mapped[str] = mapped_column(String(32), default="")
    action: Mapped[str] = mapped_column(String(40))
    detail: Mapped[str] = mapped_column(String(200), default="")
    ip_hash: Mapped[str] = mapped_column(String(32), default="")
    user_agent: Mapped[str] = mapped_column(String(160), default="")
    created_at: Mapped[datetime] = mapped_column(
        DateTime(timezone=True), default=utcnow, index=True
    )


class Instrument(Base):
    """NSE stocks and indices from Angel's instrument master. Public data, shared by all users."""

    __tablename__ = "instruments"

    token: Mapped[str] = mapped_column(String(16), primary_key=True)
    symbol: Mapped[str] = mapped_column(String(40), unique=True)
    name: Mapped[str] = mapped_column(String(160), default="")
    kind: Mapped[str] = mapped_column(String(8))  # "EQ" or "INDEX"
    industry: Mapped[str] = mapped_column(String(80), default="")
    updated_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), default=utcnow)


class IndexMember(Base):
    __tablename__ = "index_members"

    index_symbol: Mapped[str] = mapped_column(String(40), primary_key=True)
    token: Mapped[str] = mapped_column(String(16), primary_key=True, index=True)


class IndexSnapshot(Base):
    """Index members as published on a date (symbols, JSON list), kept to avoid survivorship
    bias in multi-stock runs; a new row only when the list changes."""

    __tablename__ = "index_snapshots"

    index_symbol: Mapped[str] = mapped_column(String(40), primary_key=True)
    as_of: Mapped[date] = mapped_column(Date, primary_key=True)
    symbols: Mapped[str] = mapped_column(Text)


class CandleSeries(Base):
    """One compressed OHLCV series per instrument and interval (see backend/services/series.py)."""

    __tablename__ = "candle_series"

    token: Mapped[str] = mapped_column(String(16), primary_key=True)
    interval: Mapped[str] = mapped_column(String(8), primary_key=True)
    data: Mapped[bytes] = mapped_column(LargeBinary)
    count: Mapped[int] = mapped_column(Integer)
    first_ts: Mapped[int] = mapped_column(BigInteger)
    last_ts: Mapped[int] = mapped_column(BigInteger)
    updated_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), default=utcnow)
    # oldest start date already asked from Angel (epoch); stops repeated history backfills
    fetched_from: Mapped[int | None] = mapped_column(BigInteger, nullable=True)


class CandleUsage(Base):
    """When a stock's candles were last opened (the storage guard evicts the oldest)."""

    __tablename__ = "candle_usage"

    token: Mapped[str] = mapped_column(String(16), primary_key=True)
    last_viewed_at: Mapped[datetime] = mapped_column(
        DateTime(timezone=True), default=utcnow, index=True
    )


class RecentView(Base):
    """Stocks a user opened recently (feeds the ticker tape). Per user."""

    __tablename__ = "recent_views"

    user_id: Mapped[int] = mapped_column(
        ForeignKey("users.id", ondelete="CASCADE"), primary_key=True
    )
    token: Mapped[str] = mapped_column(String(16), primary_key=True)
    viewed_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), default=utcnow)


class Watchlist(Base):
    __tablename__ = "watchlists"

    id: Mapped[int] = mapped_column(primary_key=True)
    user_id: Mapped[int] = mapped_column(ForeignKey("users.id", ondelete="CASCADE"), index=True)
    name: Mapped[str] = mapped_column(String(40))
    position: Mapped[int] = mapped_column(Integer, default=0)
    created_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), default=utcnow)


class WatchlistItem(Base):
    __tablename__ = "watchlist_items"

    watchlist_id: Mapped[int] = mapped_column(
        ForeignKey("watchlists.id", ondelete="CASCADE"), primary_key=True
    )
    token: Mapped[str] = mapped_column(String(16), primary_key=True)
    position: Mapped[int] = mapped_column(Integer, default=0)


class Drawing(Base):
    """Chart drawings (JSON validated by Pydantic), one row per user and symbol."""

    __tablename__ = "drawings"

    user_id: Mapped[int] = mapped_column(
        ForeignKey("users.id", ondelete="CASCADE"), primary_key=True
    )
    symbol: Mapped[str] = mapped_column(String(40), primary_key=True)
    data: Mapped[str] = mapped_column(Text)
    updated_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), default=utcnow)


class BacktestRun(Base):
    """A finished backtest: the request, a small summary for lists and the full report
    (zlib JSON). Unsaved runs work as a cache and expire; saved ones are kept."""

    __tablename__ = "backtest_runs"
    __table_args__ = (UniqueConstraint("user_id", "cache_key", name="uq_backtest_runs_user_key"),)

    id: Mapped[int] = mapped_column(primary_key=True)
    user_id: Mapped[int] = mapped_column(ForeignKey("users.id", ondelete="CASCADE"), index=True)
    cache_key: Mapped[str] = mapped_column(String(64))
    symbol: Mapped[str] = mapped_column(String(40))
    strategy_id: Mapped[str] = mapped_column(String(60))
    strategy_name: Mapped[str] = mapped_column(String(80))
    timeframe: Mapped[str] = mapped_column(String(4))
    period: Mapped[str] = mapped_column(String(8))
    request: Mapped[str] = mapped_column(Text)
    summary: Mapped[str] = mapped_column(Text)
    result: Mapped[bytes] = mapped_column(LargeBinary)
    saved: Mapped[bool] = mapped_column(Boolean, default=False)
    name: Mapped[str] = mapped_column(String(80), default="")
    notes: Mapped[str] = mapped_column(Text, default="")
    tags: Mapped[str] = mapped_column(String(200), default="")
    created_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), default=utcnow)
    used_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), default=utcnow)
    expires_at: Mapped[datetime | None] = mapped_column(DateTime(timezone=True), index=True)


class BrokerProfileRow(Base):
    """A user's own brokerage plan (JSON validated by the BrokerProfile model)."""

    __tablename__ = "broker_profiles"

    user_id: Mapped[int] = mapped_column(
        ForeignKey("users.id", ondelete="CASCADE"), primary_key=True
    )
    data: Mapped[str] = mapped_column(Text)
    updated_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), default=utcnow)


class StrategyProven(Base):
    """How every daily strategy did on one stock over its stored history (refreshed weekly).
    data: JSON {strategy_id: [trades, win_rate_pct, profit_factor | null, return_pct,
    buy_hold_pct]}."""

    __tablename__ = "strategy_proven"

    token: Mapped[str] = mapped_column(String(16), primary_key=True)
    data: Mapped[str] = mapped_column(Text)
    first_ts: Mapped[int] = mapped_column(BigInteger)
    last_ts: Mapped[int] = mapped_column(BigInteger)
    updated_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), default=utcnow)


class BoardDay(Base):
    """One Signal Board scan (keyed by the date of the last candle it used)."""

    __tablename__ = "board_days"

    day: Mapped[date] = mapped_column(Date, primary_key=True)
    score_version: Mapped[int] = mapped_column(Integer)
    stocks: Mapped[int] = mapped_column(Integer, default=0)
    done: Mapped[bool] = mapped_column(Boolean, default=False)
    updated_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), default=utcnow)


class BoardRow(Base):
    """A stock with fresh signals on a board day; side "bull" (entries) or "bear" (exits).
    hits: JSON [[strategy_id, age], ...]."""

    __tablename__ = "board_rows"

    day: Mapped[date] = mapped_column(Date, primary_key=True)
    token: Mapped[str] = mapped_column(String(16), primary_key=True)
    side: Mapped[str] = mapped_column(String(4), primary_key=True)
    score: Mapped[int] = mapped_column(SmallInteger)
    families: Mapped[str] = mapped_column(String(80))
    hits: Mapped[str] = mapped_column(Text)
    close: Mapped[int] = mapped_column(BigInteger)  # paise
    change_bp: Mapped[int] = mapped_column(Integer)  # day change in basis points


class JournalEntry(Base):
    """A tracked suggestion: from the Signal Board (system, user_id empty) or a user's own pick.
    Never edited by users; the nightly job only fills the results. Prices in paise, returns in
    basis points of the entry price (price change; for "bear" rows a fall is a win)."""

    __tablename__ = "journal_entries"
    __table_args__ = (
        UniqueConstraint("source", "day", "token", "side", "user_key", name="uq_journal_signal"),
    )

    id: Mapped[int] = mapped_column(primary_key=True)
    user_id: Mapped[int | None] = mapped_column(
        ForeignKey("users.id", ondelete="CASCADE"), index=True
    )
    user_key: Mapped[int] = mapped_column(Integer, default=0)  # user_id or 0 (for the unique key)
    source: Mapped[str] = mapped_column(String(8))  # "system" | "manual"
    side: Mapped[str] = mapped_column(String(4))  # "bull" | "bear"
    day: Mapped[date] = mapped_column(Date, index=True)  # last candle when suggested
    token: Mapped[str] = mapped_column(String(16))
    symbol: Mapped[str] = mapped_column(String(40))
    score: Mapped[int | None] = mapped_column(SmallInteger)
    strategies: Mapped[str] = mapped_column(Text, default="[]")  # JSON list of ids
    reason: Mapped[str] = mapped_column(Text, default="")
    mood: Mapped[str] = mapped_column(String(10), default="")  # of `bench`: up | down | sideways
    cap: Mapped[str] = mapped_column(String(6), default="")  # "large" | "mid" | "small"
    bench: Mapped[str] = mapped_column(String(20), default="")  # index the row is compared with
    sector: Mapped[str] = mapped_column(String(20), default="")  # sector index, if a member
    sector_mood: Mapped[str] = mapped_column(String(10), default="")
    score_version: Mapped[int | None] = mapped_column(SmallInteger)
    rule_version: Mapped[int] = mapped_column(SmallInteger, default=1)
    signal_close: Mapped[int] = mapped_column(BigInteger)
    sl_pct: Mapped[Decimal] = mapped_column(Numeric(6, 2))  # first stop below (above) the entry
    target_pct: Mapped[Decimal | None] = mapped_column(Numeric(6, 2))  # own picks only
    atr_pct: Mapped[Decimal | None] = mapped_column(Numeric(6, 2))  # ATR(14) as % of the close
    trail_pct: Mapped[Decimal] = mapped_column(
        Numeric(6, 2)
    )  # trailing distance from the best close
    entry_day: Mapped[date | None] = mapped_column(Date)
    entry_price: Mapped[int | None] = mapped_column(BigInteger)
    r5: Mapped[int | None] = mapped_column(Integer)
    r10: Mapped[int | None] = mapped_column(Integer)
    r20: Mapped[int | None] = mapped_column(Integer)
    n5: Mapped[int | None] = mapped_column(Integer)  # `bench` over the same days
    n10: Mapped[int | None] = mapped_column(Integer)
    n20: Mapped[int | None] = mapped_column(Integer)
    max_up: Mapped[int | None] = mapped_column(Integer)  # best high within 20 days
    max_down: Mapped[int | None] = mapped_column(Integer)  # worst low within 20 days
    exit_day: Mapped[date | None] = mapped_column(Date)
    exit_price: Mapped[int | None] = mapped_column(BigInteger)
    exit_ret: Mapped[int | None] = mapped_column(Integer)  # bp, price change entry -> exit
    exit_reason: Mapped[str | None] = mapped_column(String(8))  # STOP | TRAIL | TARGET | TIME
    held: Mapped[int | None] = mapped_column(Integer)  # trading days from entry to exit
    status: Mapped[str] = mapped_column(String(8), default="waiting")  # waiting | open | done
    created_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), default=utcnow)
    updated_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), default=utcnow)


class JournalChange(Base):
    """A user's change log for journal reviews (what changed, before / after)."""

    __tablename__ = "journal_changes"

    id: Mapped[int] = mapped_column(primary_key=True)
    user_id: Mapped[int] = mapped_column(ForeignKey("users.id", ondelete="CASCADE"), index=True)
    title: Mapped[str] = mapped_column(String(120))
    before: Mapped[str] = mapped_column(Text, default="")
    after: Mapped[str] = mapped_column(Text, default="")
    note: Mapped[str] = mapped_column(Text, default="")
    created_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), default=utcnow)


class PaperAccount(Base):
    """A user's virtual wallet. Cash is derived from the fills (see backend/paper/ledger.py)."""

    __tablename__ = "paper_accounts"

    user_id: Mapped[int] = mapped_column(
        ForeignKey("users.id", ondelete="CASCADE"), primary_key=True
    )
    opening: Mapped[Decimal] = mapped_column(Numeric(14, 2))
    broker: Mapped[str] = mapped_column(String(30), default="angel_one")
    checked_until: Mapped[int | None] = mapped_column(BigInteger)  # prices applied up to (epoch s)
    resets: Mapped[int] = mapped_column(Integer, default=0)
    created_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), default=utcnow)
    reset_at: Mapped[datetime | None] = mapped_column(DateTime(timezone=True))


class PaperOrder(Base):
    """A paper order. Bracket legs (TARGET / STOP) point to their entry through parent_id."""

    __tablename__ = "paper_orders"

    id: Mapped[int] = mapped_column(primary_key=True)
    user_id: Mapped[int] = mapped_column(ForeignKey("users.id", ondelete="CASCADE"), index=True)
    token: Mapped[str] = mapped_column(String(16))
    symbol: Mapped[str] = mapped_column(String(40))
    side: Mapped[str] = mapped_column(String(4))  # buy | sell
    product: Mapped[str] = mapped_column(String(3))  # CNC | MIS
    kind: Mapped[str] = mapped_column(String(6))  # MARKET | LIMIT | SL | SLM
    role: Mapped[str] = mapped_column(String(10), default="ENTRY")
    qty: Mapped[int] = mapped_column(Integer)
    price: Mapped[Decimal | None] = mapped_column(Numeric(12, 2))
    trigger: Mapped[Decimal | None] = mapped_column(Numeric(12, 2))
    target: Mapped[Decimal | None] = mapped_column(Numeric(12, 2))
    stop: Mapped[Decimal | None] = mapped_column(Numeric(12, 2))
    ref_price: Mapped[Decimal] = mapped_column(Numeric(12, 2))  # last price when placed
    status: Mapped[str] = mapped_column(String(10), default="OPEN", index=True)
    reason: Mapped[str] = mapped_column(String(120), default="")
    parent_id: Mapped[int | None] = mapped_column(
        ForeignKey("paper_orders.id", ondelete="CASCADE"), index=True
    )
    amo: Mapped[bool] = mapped_column(Boolean, default=False)
    valid_day: Mapped[date | None] = mapped_column(Date)
    active_from: Mapped[int] = mapped_column(BigInteger)
    fill_price: Mapped[Decimal | None] = mapped_column(Numeric(12, 2))
    fill_ts: Mapped[int | None] = mapped_column(BigInteger)
    source: Mapped[str] = mapped_column(String(12), default="manual")  # manual | board | strategy
    journal_entry_id: Mapped[int | None] = mapped_column(
        ForeignKey("journal_entries.id", ondelete="SET NULL")
    )
    placed_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), default=utcnow)
    updated_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), default=utcnow)


class PaperFill(Base):
    """One executed paper trade with its charges (contract-note style breakdown as JSON)."""

    __tablename__ = "paper_fills"

    id: Mapped[int] = mapped_column(primary_key=True)
    user_id: Mapped[int] = mapped_column(ForeignKey("users.id", ondelete="CASCADE"), index=True)
    order_id: Mapped[int] = mapped_column(ForeignKey("paper_orders.id", ondelete="CASCADE"))
    token: Mapped[str] = mapped_column(String(16))
    symbol: Mapped[str] = mapped_column(String(40))
    side: Mapped[str] = mapped_column(String(4))
    product: Mapped[str] = mapped_column(String(3))
    qty: Mapped[int] = mapped_column(Integer)
    price: Mapped[Decimal] = mapped_column(Numeric(12, 2))
    ts: Mapped[int] = mapped_column(BigInteger)
    day: Mapped[date] = mapped_column(Date)
    charges: Mapped[Decimal] = mapped_column(Numeric(12, 2))
    charges_detail: Mapped[str] = mapped_column(Text, default="{}")


class MtfMargin(Base):
    """MTF-eligible stocks and their margin % (NSE VaR + ELM) from the daily NSE VaR file.
    Public data, shared by all users; replaced as a whole each trading day."""

    __tablename__ = "mtf_margins"

    token: Mapped[str] = mapped_column(String(16), primary_key=True)
    margin: Mapped[Decimal] = mapped_column(Numeric(6, 2))  # % of the value, 100 = no funding
    day: Mapped[date] = mapped_column(Date)


class DeliverySeries(Base):
    """Daily delivered quantity and delivery % per stock from the exchange's daily file
    (NSE `sec_bhavdata_full`), one compressed series per exchange + token (see
    backend/services/delivery.py). Public data, shared by all users."""

    __tablename__ = "delivery_series"

    exchange: Mapped[str] = mapped_column(String(4), primary_key=True)  # NSE (BSE later)
    token: Mapped[str] = mapped_column(String(16), primary_key=True)
    data: Mapped[bytes] = mapped_column(LargeBinary)
    count: Mapped[int] = mapped_column(Integer)
    first_day: Mapped[date] = mapped_column(Date)
    last_day: Mapped[date] = mapped_column(Date)
    updated_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), default=utcnow)


class TelegramLink(Base):
    """A user's Telegram chat for alerts, linked with a one-time code sent to the bot."""

    __tablename__ = "telegram_links"

    user_id: Mapped[int] = mapped_column(
        ForeignKey("users.id", ondelete="CASCADE"), primary_key=True
    )
    chat_id: Mapped[int | None] = mapped_column(BigInteger)
    code: Mapped[str | None] = mapped_column(String(16), unique=True)
    code_expires: Mapped[int | None] = mapped_column(BigInteger)  # epoch seconds
    alerts: Mapped[str] = mapped_column(
        String(80), default="fills,stops,board,patterns,auto,system"
    )
    linked_at: Mapped[datetime | None] = mapped_column(DateTime(timezone=True))


class PaperAuto(Base):
    """Daily strategy auto paper-trading for one user (owner decision 2026-11-24: 1D only)."""

    __tablename__ = "paper_auto"

    user_id: Mapped[int] = mapped_column(
        ForeignKey("users.id", ondelete="CASCADE"), primary_key=True
    )
    enabled: Mapped[bool] = mapped_column(Boolean, default=False)  # the kill switch
    strategies: Mapped[str] = mapped_column(Text, default="[]")  # JSON list of built-in ids
    universe: Mapped[str] = mapped_column(String(20), default="NIFTY50")  # index or "WATCHLIST"
    per_trade: Mapped[Decimal] = mapped_column(Numeric(14, 2), default=Decimal(50000))
    last_run: Mapped[date | None] = mapped_column(Date)
    last_note: Mapped[str] = mapped_column(String(200), default="")
    updated_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), default=utcnow)


class PatternEdge(Base):
    """Which bullish patterns made money on one stock under the alert rule (refreshed weekly,
    see analytics/patterns/edge). data: JSON {"v": version, "base": random-entry % or null,
    "base_n": trades, "rows": [[pattern, trades, wins, avg, avg_win, avg_loss, profit_factor,
    recent_trades, recent_avg, beats, score, rank, fails]]}, best first."""

    __tablename__ = "pattern_edges"

    token: Mapped[str] = mapped_column(String(16), primary_key=True)
    data: Mapped[str] = mapped_column(Text)
    first_ts: Mapped[int] = mapped_column(BigInteger)
    last_ts: Mapped[int] = mapped_column(BigInteger)
    updated_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), default=utcnow)


class PatternSignal(Base):
    """A top pattern that formed on a stock (Pattern Journal, shared by all users), traded on
    paper 4 ways (PatternTrade). The edge fields are the stock's record for this pattern when it
    formed, so alerts and the journal show what was known then."""

    __tablename__ = "pattern_signals"
    __table_args__ = (UniqueConstraint("token", "pattern", "formed", name="uq_pattern_signal"),)

    id: Mapped[int] = mapped_column(primary_key=True)
    token: Mapped[str] = mapped_column(String(16), index=True)
    symbol: Mapped[str] = mapped_column(String(40))
    pattern: Mapped[str] = mapped_column(String(40))
    formed: Mapped[date] = mapped_column(Date, index=True)  # the pattern's last candle
    rank: Mapped[int] = mapped_column(SmallInteger)  # 1..5 among the stock's top patterns
    edge_avg: Mapped[Decimal] = mapped_column(Numeric(7, 2))  # % per trade after charges
    edge_trades: Mapped[int] = mapped_column(SmallInteger)
    edge_win: Mapped[Decimal] = mapped_column(Numeric(5, 1))  # % of trades won
    checks: Mapped[str | None] = mapped_column(Text, nullable=True)  # confirmations, JSON
    done: Mapped[bool] = mapped_column(Boolean, default=False)  # all 4 trades finished
    created_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), default=utcnow)


class PatternTrade(Base):
    """One way (A1 / A2 / B1 / B2) of trading a pattern signal, worked out again each night from
    the stored daily candles. Prices in paise; returns in basis points of the entry value."""

    __tablename__ = "pattern_trades"
    __table_args__ = (UniqueConstraint("signal_id", "code", name="uq_pattern_trade"),)

    id: Mapped[int] = mapped_column(primary_key=True)
    signal_id: Mapped[int] = mapped_column(
        ForeignKey("pattern_signals.id", ondelete="CASCADE"), index=True
    )
    code: Mapped[str] = mapped_column(String(2))
    # waiting | running | target | stop | trail | time | not_bought | skipped
    status: Mapped[str] = mapped_column(String(12))
    skip: Mapped[str | None] = mapped_column(String(16), nullable=True)  # why it was skipped
    qty: Mapped[int | None] = mapped_column(Integer, nullable=True)
    entry_day: Mapped[date | None] = mapped_column(Date, nullable=True)
    entry: Mapped[int | None] = mapped_column(BigInteger, nullable=True)
    stop: Mapped[int | None] = mapped_column(BigInteger, nullable=True)  # first stop
    target: Mapped[int | None] = mapped_column(BigInteger, nullable=True)
    cur_stop: Mapped[int | None] = mapped_column(BigInteger, nullable=True)  # stop for tomorrow
    exit_day: Mapped[date | None] = mapped_column(Date, nullable=True)  # or the last close
    exit: Mapped[int | None] = mapped_column(BigInteger, nullable=True)
    gross_bp: Mapped[int | None] = mapped_column(Integer, nullable=True)
    cost_bp: Mapped[int | None] = mapped_column(Integer, nullable=True)
    days: Mapped[int | None] = mapped_column(SmallInteger, nullable=True)  # market days held
    updated_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), default=utcnow)


class PatternAlert(Base):
    """The Telegram message sent to one user for one pattern signal, kept so the nightly run
    can edit its status line and reply to it."""

    __tablename__ = "pattern_alerts"

    signal_id: Mapped[int] = mapped_column(
        ForeignKey("pattern_signals.id", ondelete="CASCADE"), primary_key=True
    )
    user_id: Mapped[int] = mapped_column(
        ForeignKey("users.id", ondelete="CASCADE"), primary_key=True
    )
    chat_id: Mapped[int] = mapped_column(BigInteger)
    message_id: Mapped[int] = mapped_column(BigInteger)
    status: Mapped[str] = mapped_column(String(40), default="")  # last status line sent
    sent_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), default=utcnow)


class PatternHit(Base):
    """Candlestick patterns found by the nightly scan on a board day (kept 90 days)."""

    __tablename__ = "pattern_hits"

    day: Mapped[date] = mapped_column(Date, primary_key=True)
    token: Mapped[str] = mapped_column(String(16), primary_key=True)
    pattern: Mapped[str] = mapped_column(String(40), primary_key=True)
    side: Mapped[str] = mapped_column(String(8))
    state: Mapped[str] = mapped_column(String(10))  # confirmed | triggered
    # confirmations measured on the day the pattern formed (JSON, see analytics/patterns/confirm)
    checks: Mapped[str | None] = mapped_column(Text, nullable=True)


class PatternWeekHit(Base):
    """Candlestick patterns on weekly candles, scanned when a week's last session closes."""

    __tablename__ = "pattern_week_hits"

    week: Mapped[date] = mapped_column(Date, primary_key=True)  # the week's first session
    token: Mapped[str] = mapped_column(String(16), primary_key=True)
    pattern: Mapped[str] = mapped_column(String(40), primary_key=True)
    side: Mapped[str] = mapped_column(String(8))
    state: Mapped[str] = mapped_column(String(10))  # confirmed | triggered
    formed: Mapped[date] = mapped_column(Date)  # first session of the week the pattern formed


class FnoContract(Base):
    """An F&O contract from Angel's scrip master (refreshed daily). Expired contracts are kept
    only while we hold recorded candles for them."""

    __tablename__ = "fno_contracts"

    token: Mapped[str] = mapped_column(String(16), primary_key=True)
    exchange: Mapped[str] = mapped_column(String(8))
    underlying: Mapped[str] = mapped_column(String(20), index=True)
    symbol: Mapped[str] = mapped_column(String(40))
    kind: Mapped[str] = mapped_column(String(3))  # FUT | CE | PE
    expiry: Mapped[date] = mapped_column(Date, index=True)
    strike: Mapped[Decimal | None] = mapped_column(Numeric(10, 2), nullable=True)
    lot_size: Mapped[int] = mapped_column(Integer)
    tick: Mapped[Decimal] = mapped_column(Numeric(6, 2))
    updated_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), default=utcnow)


class FnoSeries(Base):
    """One compressed candle series (+ optional open interest) per F&O instrument and interval.
    Same codec as candle_series; kept apart so the equity cache guard never touches it."""

    __tablename__ = "fno_series"

    token: Mapped[str] = mapped_column(String(16), primary_key=True)
    interval: Mapped[str] = mapped_column(String(8), primary_key=True)
    exchange: Mapped[str] = mapped_column(String(8))
    data: Mapped[bytes] = mapped_column(LargeBinary)
    oi: Mapped[bytes | None] = mapped_column(LargeBinary, nullable=True)
    count: Mapped[int] = mapped_column(Integer)
    first_ts: Mapped[int | None] = mapped_column(BigInteger, nullable=True)
    last_ts: Mapped[int | None] = mapped_column(BigInteger, nullable=True)
    # last day fully asked from Angel (also when Angel had no candles), so a backfill resumes
    filled_to: Mapped[date] = mapped_column(Date)
    updated_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), default=utcnow)


class FnoAccountCols:
    """Columns of an F&O wallet; the paper wallet and the simulator wallet share them."""

    if TYPE_CHECKING:

        def __init__(self, **kw: Any) -> None: ...

    user_id: Mapped[int] = mapped_column(
        ForeignKey("users.id", ondelete="CASCADE"), primary_key=True
    )
    opening: Mapped[Decimal] = mapped_column(Numeric(14, 2))
    checked_until: Mapped[int | None] = mapped_column(BigInteger)  # prices applied up to (epoch s)
    resets: Mapped[int] = mapped_column(Integer, default=0)
    created_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), default=utcnow)
    reset_at: Mapped[datetime | None] = mapped_column(DateTime(timezone=True))


class FnoOrderCols:
    """An F&O order on one option. Exit legs (TARGET / STOP) point to their entry through
    parent_id. The contract's details are kept on the order: expired contracts leave
    fno_contracts."""

    __tablename__: str
    if TYPE_CHECKING:

        def __init__(self, **kw: Any) -> None: ...

    id: Mapped[int] = mapped_column(primary_key=True)
    user_id: Mapped[int] = mapped_column(ForeignKey("users.id", ondelete="CASCADE"), index=True)
    token: Mapped[str] = mapped_column(String(16))
    symbol: Mapped[str] = mapped_column(String(40))
    opt: Mapped[str] = mapped_column(String(2))  # CE | PE
    strike: Mapped[Decimal] = mapped_column(Numeric(10, 2))
    expiry: Mapped[date] = mapped_column(Date)
    lot_size: Mapped[int] = mapped_column(Integer)
    side: Mapped[str] = mapped_column(String(4))  # buy | sell
    product: Mapped[str] = mapped_column(String(4))  # MIS | NRML
    kind: Mapped[str] = mapped_column(String(6))  # MARKET | LIMIT | SLM
    role: Mapped[str] = mapped_column(String(10), default="ENTRY")
    qty: Mapped[int] = mapped_column(Integer)
    price: Mapped[Decimal | None] = mapped_column(Numeric(12, 2))
    trigger: Mapped[Decimal | None] = mapped_column(Numeric(12, 2))
    target: Mapped[Decimal | None] = mapped_column(Numeric(12, 2))
    stop: Mapped[Decimal | None] = mapped_column(Numeric(12, 2))
    trail: Mapped[Decimal | None] = mapped_column(Numeric(12, 2))
    ref_price: Mapped[Decimal] = mapped_column(Numeric(12, 2))  # last price when placed
    status: Mapped[str] = mapped_column(String(10), default="OPEN", index=True)
    reason: Mapped[str] = mapped_column(String(120), default="")
    valid_day: Mapped[date | None] = mapped_column(Date)
    active_from: Mapped[int] = mapped_column(BigInteger)
    fill_price: Mapped[Decimal | None] = mapped_column(Numeric(12, 2))
    fill_ts: Mapped[int | None] = mapped_column(BigInteger)
    source: Mapped[str] = mapped_column(String(12), default="manual")  # manual | system
    placed_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), default=utcnow)
    updated_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), default=utcnow)

    @declared_attr
    def parent_id(cls) -> Mapped[int | None]:  # noqa: N805
        return mapped_column(ForeignKey(f"{cls.__tablename__}.id", ondelete="CASCADE"), index=True)


class FnoFillCols:
    """One executed F&O trade with its charges (contract-note breakdown as JSON)."""

    if TYPE_CHECKING:

        def __init__(self, **kw: Any) -> None: ...

    orders_table: ClassVar[str]
    id: Mapped[int] = mapped_column(primary_key=True)
    user_id: Mapped[int] = mapped_column(ForeignKey("users.id", ondelete="CASCADE"), index=True)
    token: Mapped[str] = mapped_column(String(16))
    symbol: Mapped[str] = mapped_column(String(40))
    opt: Mapped[str] = mapped_column(String(2))
    strike: Mapped[Decimal] = mapped_column(Numeric(10, 2))
    expiry: Mapped[date] = mapped_column(Date)
    lot_size: Mapped[int] = mapped_column(Integer)
    side: Mapped[str] = mapped_column(String(4))
    product: Mapped[str] = mapped_column(String(4))
    role: Mapped[str] = mapped_column(String(10))
    qty: Mapped[int] = mapped_column(Integer)
    price: Mapped[Decimal] = mapped_column(Numeric(12, 2))
    ts: Mapped[int] = mapped_column(BigInteger)
    day: Mapped[date] = mapped_column(Date)
    charges: Mapped[Decimal] = mapped_column(Numeric(12, 2))
    charges_detail: Mapped[str] = mapped_column(Text, default="{}")

    @declared_attr
    def order_id(cls) -> Mapped[int]:  # noqa: N805
        return mapped_column(ForeignKey(f"{cls.orders_table}.id", ondelete="CASCADE"))


class FnoPaperAccount(FnoAccountCols, Base):
    """A user's F&O paper wallet (separate from the equity one). Cash comes from the fills."""

    __tablename__ = "fno_paper_accounts"

    # new trades go on after 3 stop-losses in a row (the user's own switch)
    keep_trading: Mapped[bool] = mapped_column(Boolean, default=False, server_default=false())


class FnoPaperOrder(FnoOrderCols, Base):
    __tablename__ = "fno_paper_orders"


class FnoPaperFill(FnoFillCols, Base):
    __tablename__ = "fno_paper_fills"
    orders_table = "fno_paper_orders"


class FnoSimAccount(FnoAccountCols, Base):
    """A user's market-simulator wallet: a past day replayed from stored data. Kept apart from
    the paper wallet so practice never changes real paper results."""

    __tablename__ = "fno_sim_accounts"

    day: Mapped[date | None] = mapped_column(Date)  # the day being replayed
    clock_ts: Mapped[int | None] = mapped_column(BigInteger)  # newest simulated time seen
    # first fill / order id of the run in progress: earlier runs replayed other days (or the
    # same day before) and never count as "today"
    fill_from: Mapped[int] = mapped_column(Integer, default=0)
    order_from: Mapped[int] = mapped_column(Integer, default=0)


class FnoSimOrder(FnoOrderCols, Base):
    __tablename__ = "fno_sim_orders"


class FnoSimFill(FnoFillCols, Base):
    __tablename__ = "fno_sim_fills"
    orders_table = "fno_sim_orders"


class FnoSimDay(Base):
    """A past day packed for the simulator (built once from fno_series, then read back):
    Nifty 1m, India VIX, the option universe with its volatility per minute, levels."""

    __tablename__ = "fno_sim_days"

    day: Mapped[date] = mapped_column(Date, primary_key=True)
    version: Mapped[int] = mapped_column(Integer)
    payload: Mapped[bytes] = mapped_column(LargeBinary)  # zlib-compressed JSON
    built_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), default=utcnow)


class FnoBhavDay(Base):
    """One day of NSE's F&O bhavcopy, Nifty's nearest expiry only (see backend.fno.bhav):
    real open / high / low / close and open interest per strike, and the lot size."""

    __tablename__ = "fno_bhav_days"

    day: Mapped[date] = mapped_column(Date, primary_key=True)
    payload: Mapped[bytes] = mapped_column(LargeBinary)  # zlib-compressed JSON
    built_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), default=utcnow)


class FnoBacktest(Base):
    """One F&O strategy's latest backtest over every stored day (backend.fno.backtest):
    report card (JSON), trades (zlib JSON, for the report and the simulator's Replay) and
    skipped signals by reason (JSON). Written by the GitHub job, never by Vercel."""

    __tablename__ = "fno_backtests"

    strategy: Mapped[str] = mapped_column(String(40), primary_key=True)
    version: Mapped[int] = mapped_column(Integer)  # strategy version + engine version
    days: Mapped[int] = mapped_column(Integer)
    first_day: Mapped[date] = mapped_column(Date)
    last_day: Mapped[date] = mapped_column(Date)
    card: Mapped[str] = mapped_column(Text)
    trades: Mapped[bytes] = mapped_column(LargeBinary)
    skipped: Mapped[str] = mapped_column(Text)
    ran_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), default=utcnow)


class ApiUsage(Base):
    """Calls and CPU time the API spent per IST day: our own estimate of Vercel usage,
    since the Hobby plan has no usage API."""

    __tablename__ = "api_usage"

    day: Mapped[date] = mapped_column(Date, primary_key=True)
    calls: Mapped[int] = mapped_column(Integer, default=0)
    cpu_ms: Mapped[int] = mapped_column(BigInteger, default=0)
    wall_ms: Mapped[int] = mapped_column(BigInteger, default=0)


class UsageMark(Base):
    """The last 10% step each free tier was reported at, so every step alerts only once."""

    __tablename__ = "usage_marks"

    name: Mapped[str] = mapped_column(String(40), primary_key=True)
    step: Mapped[int] = mapped_column(Integer, default=0)
    updated_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), default=utcnow)


class Post(Base):
    """A post in The TradeLab Daily. Both users read every post; only the author edits it."""

    __tablename__ = "posts"

    id: Mapped[int] = mapped_column(primary_key=True)
    user_id: Mapped[int] = mapped_column(ForeignKey("users.id", ondelete="CASCADE"), index=True)
    tag: Mapped[str] = mapped_column(String(20))
    title: Mapped[str] = mapped_column(String(140))
    body: Mapped[str] = mapped_column(Text, default="")
    created_at: Mapped[datetime] = mapped_column(
        DateTime(timezone=True), default=utcnow, index=True
    )
    updated_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), default=utcnow)


class FnoPaperNote(Base):
    """A user's journal note on one F&O paper trade, keyed by the order that opened it."""

    __tablename__ = "fno_paper_notes"
    __table_args__ = (UniqueConstraint("user_id", "order_id", name="uq_fno_paper_notes_order"),)

    id: Mapped[int] = mapped_column(primary_key=True)
    user_id: Mapped[int] = mapped_column(ForeignKey("users.id", ondelete="CASCADE"), index=True)
    order_id: Mapped[int] = mapped_column(ForeignKey("fno_paper_orders.id", ondelete="CASCADE"))
    why: Mapped[str] = mapped_column(Text, default="")  # why the trade was taken
    review: Mapped[str] = mapped_column(Text, default="")  # what happened, what to change
    updated_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), default=utcnow)


class FnoStrategyAlert(Base):
    """The owner's alert switch for one F&O strategy (no row = off)."""

    __tablename__ = "fno_strategy_alerts"

    strategy: Mapped[str] = mapped_column(String(40), primary_key=True)
    alerts: Mapped[bool] = mapped_column(Boolean, default=False)
    updated_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), default=utcnow)


class FnoCallSettings(Base):
    """One row (id 1): shadow mode (owner only, TEST label), the last 5-minute candle the
    caller has checked, and the day of the last trouble notice (one per kind and day)."""

    __tablename__ = "fno_call_settings"

    id: Mapped[int] = mapped_column(Integer, primary_key=True)
    shadow: Mapped[bool] = mapped_column(Boolean, default=True)
    last_bar_ts: Mapped[int | None] = mapped_column(BigInteger)
    notices: Mapped[str] = mapped_column(String(200), default="")  # "YYYY-MM-DD:kind,kind"


class FnoCall(Base):
    """A live call from a strategy: buy the ATM option, stop and target as Nifty levels (the
    real trigger) and as estimated premiums. Shared by both users; lots differ per user."""

    __tablename__ = "fno_calls"

    id: Mapped[int] = mapped_column(primary_key=True)
    day: Mapped[date] = mapped_column(Date, index=True)
    strategy: Mapped[str] = mapped_column(String(40))
    side: Mapped[str] = mapped_column(String(2))  # CE | PE
    token: Mapped[str] = mapped_column(String(16))
    symbol: Mapped[str] = mapped_column(String(40))
    strike: Mapped[Decimal] = mapped_column(Numeric(10, 2))
    expiry: Mapped[date] = mapped_column(Date)
    lot_size: Mapped[int] = mapped_column(Integer)
    reason: Mapped[str] = mapped_column(String(160), default="")
    at_ts: Mapped[int] = mapped_column(BigInteger)  # the 5-minute close it came from
    valid_till: Mapped[int] = mapped_column(BigInteger)
    spot: Mapped[Decimal] = mapped_column(Numeric(10, 2))  # Nifty at the call
    stop_level: Mapped[Decimal] = mapped_column(Numeric(10, 2))
    target_level: Mapped[Decimal] = mapped_column(Numeric(10, 2))
    entry: Mapped[Decimal] = mapped_column(Numeric(12, 2))  # option ask at the call
    max_entry: Mapped[Decimal] = mapped_column(Numeric(12, 2))
    stop: Mapped[Decimal] = mapped_column(Numeric(12, 2))  # premium if Nifty hits the stop
    target: Mapped[Decimal] = mapped_column(Numeric(12, 2))
    status: Mapped[str] = mapped_column(String(8), default="OPEN", index=True)
    exit_ts: Mapped[int | None] = mapped_column(BigInteger)
    exit_spot: Mapped[Decimal | None] = mapped_column(Numeric(10, 2))
    exit_price: Mapped[Decimal | None] = mapped_column(Numeric(12, 2))
    r: Mapped[Decimal | None] = mapped_column(Numeric(8, 2))
    test: Mapped[bool] = mapped_column(Boolean, default=True)  # sent in shadow mode


class FnoCallSend(Base):
    """One call as one user got it: their lots, their Telegram message, their paper order."""

    __tablename__ = "fno_call_sends"
    __table_args__ = (UniqueConstraint("call_id", "user_id", name="uq_fno_call_sends_user"),)

    id: Mapped[int] = mapped_column(primary_key=True)
    call_id: Mapped[int] = mapped_column(ForeignKey("fno_calls.id", ondelete="CASCADE"), index=True)
    user_id: Mapped[int] = mapped_column(ForeignKey("users.id", ondelete="CASCADE"), index=True)
    lots: Mapped[int] = mapped_column(Integer, default=0)  # 0 = not sent (reason in `skip`)
    skip: Mapped[str] = mapped_column(String(80), default="")
    auto: Mapped[bool] = mapped_column(Boolean, default=False)  # bought by the auto switch
    chat_id: Mapped[int | None] = mapped_column(BigInteger)
    message_id: Mapped[int | None] = mapped_column(BigInteger)
    order_id: Mapped[int | None] = mapped_column(
        ForeignKey("fno_paper_orders.id", ondelete="SET NULL")
    )


class FnoWatchSignal(Base):
    """Today's signal from any of the strategies at one 5-minute close, one row per side: the
    strategies that agree (JSON [{"k": key, "r": reason, "t": tier}]), the levels of the first
    one, and the ATM option with its premiums. Shown in the app only (watch), never sent;
    `skipped` = against the day's trend. Tracked to its stop / target / 15:15 like a call.
    A pair (straddle SD, strangle SG) buys a call and a put: `token` / `strike` are the call,
    `token2` / `strike2` the put, every premium is the two added up and there is no target.
    Kept for ever (the Calls page history)."""

    __tablename__ = "fno_watch_signals"
    __table_args__ = (UniqueConstraint("at_ts", "side", name="uq_fno_watch_close_side"),)

    id: Mapped[int] = mapped_column(primary_key=True)
    day: Mapped[date] = mapped_column(Date, index=True)
    at_ts: Mapped[int] = mapped_column(BigInteger)  # the 5-minute candle it came from
    side: Mapped[str] = mapped_column(String(2))  # CE | PE | SD | SG
    strategies: Mapped[str] = mapped_column(Text, default="[]")
    skipped: Mapped[bool] = mapped_column(Boolean, default=False)
    call_id: Mapped[int | None] = mapped_column(ForeignKey("fno_calls.id", ondelete="SET NULL"))
    valid_till: Mapped[int] = mapped_column(BigInteger)
    spot: Mapped[Decimal] = mapped_column(Numeric(10, 2))
    stop_level: Mapped[Decimal] = mapped_column(Numeric(10, 2))
    target_level: Mapped[Decimal] = mapped_column(Numeric(10, 2))
    token: Mapped[str | None] = mapped_column(String(16))  # None: no option price (skipped)
    symbol: Mapped[str | None] = mapped_column(String(40))
    strike: Mapped[Decimal | None] = mapped_column(Numeric(10, 2))
    expiry: Mapped[date | None] = mapped_column(Date)
    lot_size: Mapped[int | None] = mapped_column(Integer)
    entry: Mapped[Decimal | None] = mapped_column(Numeric(12, 2))
    max_entry: Mapped[Decimal | None] = mapped_column(Numeric(12, 2))
    stop: Mapped[Decimal | None] = mapped_column(Numeric(12, 2))
    target: Mapped[Decimal | None] = mapped_column(Numeric(12, 2))
    token2: Mapped[str | None] = mapped_column(String(16))  # a pair's put
    strike2: Mapped[Decimal | None] = mapped_column(Numeric(10, 2))
    peak: Mapped[Decimal | None] = mapped_column(Numeric(12, 2))  # a pair's best price so far
    # result as if bought at `entry`: OPEN | STOP | TARGET | CLOSE (15:15)
    status: Mapped[str] = mapped_column(String(8), default="OPEN", server_default="OPEN")
    exit_ts: Mapped[int | None] = mapped_column(BigInteger)
    exit_price: Mapped[Decimal | None] = mapped_column(Numeric(12, 2))


class FnoWatchSend(Base):
    """One watch signal as one user sees it: their lots and their paper order, if taken."""

    __tablename__ = "fno_watch_sends"
    __table_args__ = (UniqueConstraint("signal_id", "user_id", name="uq_fno_watch_sends_user"),)

    id: Mapped[int] = mapped_column(primary_key=True)
    signal_id: Mapped[int] = mapped_column(
        ForeignKey("fno_watch_signals.id", ondelete="CASCADE"), index=True
    )
    user_id: Mapped[int] = mapped_column(ForeignKey("users.id", ondelete="CASCADE"), index=True)
    lots: Mapped[int] = mapped_column(Integer, default=0)  # 0 = no paper trade (reason in `skip`)
    skip: Mapped[str] = mapped_column(String(80), default="")
    order_id: Mapped[int | None] = mapped_column(
        ForeignKey("fno_paper_orders.id", ondelete="SET NULL")
    )
    # a pair: the put's order, and whether both were sold again after the signal closed
    order2_id: Mapped[int | None] = mapped_column(
        ForeignKey("fno_paper_orders.id", ondelete="SET NULL")
    )
    sold: Mapped[bool] = mapped_column(Boolean, default=False, server_default=false())


class FnoCallAuto(Base):
    """A user's "auto paper trade" switch for one strategy: its calls and watch signals are
    bought at once in the user's paper wallet (no row = off: they are only shown)."""

    __tablename__ = "fno_call_autos"

    user_id: Mapped[int] = mapped_column(
        ForeignKey("users.id", ondelete="CASCADE"), primary_key=True
    )
    strategy: Mapped[str] = mapped_column(String(40), primary_key=True)
    updated_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), default=utcnow)


class FnoTestOff(Base):
    """A strategy the user hides from testing: its signals are not listed on their Calls page
    (no row = shown). Recording, Telegram and auto buy do not look at this."""

    __tablename__ = "fno_test_offs"

    user_id: Mapped[int] = mapped_column(
        ForeignKey("users.id", ondelete="CASCADE"), primary_key=True
    )
    strategy: Mapped[str] = mapped_column(String(40), primary_key=True)


class FnoCallPause(Base):
    """A user's own pause: no calls to them on that day (Telegram /pause or the app)."""

    __tablename__ = "fno_call_pauses"

    user_id: Mapped[int] = mapped_column(
        ForeignKey("users.id", ondelete="CASCADE"), primary_key=True
    )
    paused_on: Mapped[date | None] = mapped_column(Date)
