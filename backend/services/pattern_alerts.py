"""Telegram alerts for ★ top pattern signals (nightly, after the Pattern Journal), with the B1 rule:

- a new signal: one message with the stock's record, buy-above / SL / target, the checks, and
  buttons Chart · Why? · Journal;
- every night the same message's status line is edited (waiting → bought → running → target /
  SL / not bought), and the buy and the exit also come as replies to it;
- an evening summary to each chat that got something. Re-running the job sends nothing twice.
"""

import html
from collections.abc import Iterable
from dataclasses import dataclass
from datetime import date

from sqlalchemy import select
from sqlalchemy.orm import Session

from backend.analytics.patterns.confirm import Values, passed
from backend.analytics.patterns.library import BY_ID
from backend.analytics.patterns.rules import ALERTS, RULE
from backend.analytics.patterns.stats import Hit, planned
from backend.core import config
from backend.db.models import PatternAlert, PatternSignal, TelegramLink, utcnow
from backend.integrations import telegram
from backend.services import candles, pattern_edges, pattern_week, series
from backend.services import pattern_journal_view as view

KIND = "patterns"
MINUS = "\u2212"  # a real minus sign reads better than a hyphen in amounts
NO_DATA = "\u2013"
NEW_DAYS = 5  # a signal older than this (days since it formed) is not announced any more
FINAL = {"target", "stop", "trail", "time", "not_bought", "skipped"}
LINE = "━━━━━━━━━━━━"
CHECKS = ("Volume", "Delivery", "Big candle", "Uptrend", "Near support", "RSI", "Nifty")
SKIP_TEXT = {
    "untriggered": "price did not cross the pattern's high in 2 days",
    "gap": "opened too far above the pattern's high",
    "too_wide": "stop more than 3 ATR away",
    "too_close": "target under 1.5R",
    "no_room": "opened below the stop",
}


def inr(paise_or_rs: float | None, sign: bool = False) -> str:
    """₹ with Indian digit groups: 123456.5 -> ₹1,23,456.50 (whole rupees above ₹1,000)."""
    if paise_or_rs is None:
        return "—"
    v = abs(paise_or_rs)
    whole = int(v)
    s = str(whole)
    if len(s) > 3:
        head, tail = s[:-3], s[-3:]
        groups: list[str] = []
        while len(head) > 2:
            groups.insert(0, head[-2:])
            head = head[:-2]
        s = ",".join([head, *groups, tail]) if head else ",".join([*groups, tail])
    text = f"₹{s}" if v >= 1000 else f"₹{s}.{round((v - whole) * 100):02d}"
    mark = ("+" if paise_or_rs > 0 else MINUS if paise_or_rs < 0 else "") if sign else ""
    return mark + text


def pct(v: float | None) -> str:
    return "—" if v is None else f"{'+' if v > 0 else MINUS if v < 0 else ''}{abs(v):.1f}%"


def day(d: date | None) -> str:
    return "—" if d is None else f"{d.day} {d:%b}"


@dataclass(frozen=True)
class Plan:
    buy: float  # rupees: the pattern's high
    stop: float | None
    target: float | None


def plan_for(db: Session, sig: PatternSignal) -> Plan | None:
    rows = candles.load(db, sig.token, "1d") or []
    when = [series.ist(b.ts).date() for b in rows]
    if sig.formed not in when or sig.pattern not in BY_ID:
        return None
    end = when.index(sig.formed)
    p = BY_ID[sig.pattern]
    got = planned(
        pattern_edges.bars_of(rows), Hit(sig.pattern, end - p.bars + 1, end, p.side), RULE
    )
    return None if got is None else Plan(*got)


def status_key(t: view.TradeView | None) -> str:
    """Changes whenever the status line would: the status, and the day while running."""
    if t is None:
        return "waiting"
    r = t.row
    return f"running:{r.exit_day}" if r.status == "running" else r.status


def status_line(v: view.SignalView, plan: Plan | None) -> str:
    t = v.trades.get(ALERTS)
    buy = v.buy_above / 100 if v.buy_above is not None else plan.buy if plan else None
    if t is None or t.row.status == "waiting":
        return f"⏳ Waiting for the price to cross {inr(buy)} (till {day(v.buy_until)})"
    r = t.row
    net = t.net_paise / 100 if t.net_paise is not None else None
    netp = t.net_bp / 100 if t.net_bp is not None else None
    if r.status == "running":
        now = t.last_close / 100 if t.last_close is not None else None
        return f"🔵 Running · day {r.days} · now {inr(now)} · {inr(net, True)}"
    if r.status == "target":
        return f"🎯 Target hit {day(r.exit_day)} · {inr(net, True)} ({pct(netp)})"
    if r.status == "stop":
        return f"🛑 SL hit {day(r.exit_day)} · {inr(net, True)} ({pct(netp)})"
    if r.status == "time":
        return f"⏱ Sold at the time limit {day(r.exit_day)} · {inr(net, True)} ({pct(netp)})"
    if r.status == "not_bought":
        return f"⚪ Not bought: the price did not cross {inr(buy)} by {day(v.buy_until)}"
    return f"⚪ Not bought: {SKIP_TEXT.get(r.skip or '', r.skip or 'the rule said no')}"


def bar(t: view.TradeView | None) -> str | None:
    """SL ₹a ▰▰▰▱▱▱▱▱▱▱ ₹b: where the price is between the stop and the target."""
    if t is None or t.row.entry is None or t.row.stop is None or t.row.target is None:
        return None
    lo, hi = t.row.stop, t.row.target
    now = t.last_close if t.last_close is not None else t.row.entry
    k = max(0, min(10, round((now - lo) / (hi - lo) * 10))) if hi > lo else 0
    return f"SL {inr(lo / 100)} {'▰' * k}{'▱' * (10 - k)} {inr(hi / 100)}"


def alert_text(db: Session, v: view.SignalView, plan: Plan | None, why: bool) -> str:
    s = v.signal
    name = BY_ID[s.pattern].name if s.pattern in BY_ID else s.pattern
    t = v.trades.get(ALERTS)
    r = t.row if t is not None else None
    buy = v.buy_above / 100 if v.buy_above is not None else plan.buy if plan else None
    stop = r.stop / 100 if r is not None and r.stop is not None else plan.stop if plan else None
    target = (
        r.target / 100 if r is not None and r.target is not None else plan.target if plan else None
    )
    checks = Values.loads(s.checks)
    ok = passed(checks, "bull") if checks is not None else []
    lines = [
        f"🟢 <b>New pattern · {html.escape(s.symbol)}</b>",
        f"{html.escape(name)} · formed {day(s.formed)} · <b>{ALERTS}</b>",
        LINE,
        f"🏆 <b>{html.escape(s.symbol)}'s ★{s.rank} pattern</b>",
        f"{s.edge_trades} trades · {float(s.edge_win):.0f}% won · "
        f"<b>{pct(float(s.edge_avg))} per trade</b> after charges",
        LINE,
        f"📥 Buy above <b>{inr(buy)}</b> (till {day(v.buy_until)})",
    ]
    if stop is not None and buy:
        lines.append(f"🛑 SL <b>{inr(stop)}</b> ({pct((stop - buy) / buy * 100)})")
    if target is not None and buy:
        lines.append(f"🎯 Target <b>{inr(target)}</b> ({pct((target - buy) / buy * 100)})")
    if ok:
        lines.append(f"✅ {sum(1 for x in ok if x)} of 7 checks")
    if why:
        e = pattern_edges.tops(db, [s.token]).get(s.token, {}).get(s.pattern)
        lines += [LINE, "<b>Why this pattern</b>"]
        if e is not None and e.beats is not None:
            lines.append(f"• Beats a random buy on {html.escape(s.symbol)} by {pct(e.beats)}")
        if e is not None and e.recent_avg is not None:
            lines.append(f"• Last 5 years: {e.recent_trades} trades, {pct(e.recent_avg)} each")
        if ok:
            marks = [
                f"{'✓' if x else '✕' if x is False else NO_DATA} {n}"
                for n, x in zip(CHECKS, ok, strict=False)
            ]
            lines.append(" · ".join(marks))
    lines += [LINE, f"<b>Status:</b> {status_line(v, plan)}"]
    if (b := bar(t)) is not None:
        lines.append(b)
    return "\n".join(lines)


def buttons(sig: PatternSignal, why: bool) -> telegram.Keyboard:
    base = config.app_url()
    return [
        [
            ("📊 Chart", f"{base}/stock/{sig.symbol}?chart=pro"),
            ("🔼 Less" if why else "🔍 Why?", None, f"{'less' if why else 'why'}:{sig.id}"),
            ("📓 Journal", f"{base}/journal?tab=candles"),
        ]
    ]


def bought_text(v: view.SignalView) -> str | None:
    t = v.trades.get(ALERTS)
    if t is None:
        return None
    entry, qty = t.row.entry, t.row.qty
    if entry is None or qty is None:
        return None
    now = t.last_close / 100 if t.last_close is not None else None
    move = None if t.last_close is None else qty * (t.last_close - entry) / 100
    return (
        f"🔵 <b>Bought · {html.escape(v.signal.symbol)} at {inr(entry / 100)}</b>\n"
        "The price crossed the pattern's high.\n"
        f"{qty} shares · {inr(qty * entry / 100)} · close {inr(now)} ({inr(move, True)})"
    )


def exit_text(v: view.SignalView) -> str | None:
    t = v.trades.get(ALERTS)
    if t is None:
        return None
    r = t.row
    sym = html.escape(v.signal.symbol)
    if r.status in ("not_bought", "skipped"):
        return f"⚪ <b>Not bought · {sym}</b>\n{status_line(v, None)[2:]}. No profit or loss."
    head = {"target": "🎯 Target hit", "stop": "🛑 SL hit", "time": "⏱ Time limit"}.get(
        r.status, "🚪 Closed"
    )
    net = t.net_paise / 100 if t.net_paise is not None else None
    netp = t.net_bp / 100 if t.net_bp is not None else None
    return (
        f"{head} · <b>{sym}</b>\n"
        f"Sold at <b>{inr((r.exit or 0) / 100)}</b> · held {r.days} days\n"
        f"Profit <b>{inr(net, True)} ({pct(netp)})</b> after charges"
    )


def _chats(db: Session) -> list[tuple[int, int]]:
    """(user id, chat id) of everyone linked who wants pattern alerts."""
    return [
        (row.user_id, row.chat_id)
        for row in db.scalars(select(TelegramLink).where(TelegramLink.chat_id.is_not(None)))
        if row.chat_id is not None and KIND in row.alerts.split(",")
    ]


@dataclass(frozen=True)
class AlertResult:
    sent: int
    edited: int
    replies: int
    summaries: int


def run(db: Session, today: date, names: dict[str, str]) -> AlertResult:
    chats = _chats(db)
    if not chats or not config.telegram_token():
        return AlertResult(0, 0, 0, 0)
    views, latest = view.listing(db, names)
    sent = edited = replies = 0
    touched: set[int] = set()  # chats that got something tonight
    # read once: a query or a commit per old signal made the job outgrow its time limit
    known: dict[int, dict[int, PatternAlert]] = {}
    for a in db.scalars(select(PatternAlert)):
        known.setdefault(a.signal_id, {})[a.user_id] = a
    for v in views:
        s = v.signal
        fresh = (today - s.formed).days <= NEW_DAYS and not s.done
        key = status_key(v.trades.get(ALERTS))
        have = known.get(s.id, {})
        if not any(
            have[user_id].status != key if user_id in have else fresh for user_id, _ in chats
        ):
            continue  # nothing to send or edit
        plan: Plan | None = None
        if v.trades.get(ALERTS) is None or v.trades[ALERTS].row.status == "waiting":
            plan = plan_for(db, s)
        text = alert_text(db, v, plan, why=False)
        for user_id, chat in chats:
            mine = have.get(user_id)
            if mine is None:
                if not fresh:
                    continue
                mid = telegram.send_message(chat, text, buttons(s, False))
                if mid is not None:
                    db.add(
                        PatternAlert(
                            signal_id=s.id,
                            user_id=user_id,
                            chat_id=chat,
                            message_id=mid,
                            status=key,
                        )
                    )
                    sent += 1
                    touched.add(chat)
                continue
            if mine.status == key:
                continue
            before = mine.status.split(":")[0]
            after = key.split(":")[0]
            if telegram.edit_message(mine.chat_id, mine.message_id, text, buttons(s, False)):
                edited += 1
                touched.add(mine.chat_id)
            notes = []
            if before == "waiting" and after != "waiting":
                notes.append(bought_text(v))  # None when it was never bought
            if after in FINAL and before not in FINAL:
                notes.append(exit_text(v))
            for note in notes:
                if note is not None and telegram.send_message(
                    mine.chat_id, note, reply_to=mine.message_id
                ):
                    replies += 1
                    touched.add(mine.chat_id)
            mine.status = key
            mine.sent_at = utcnow()
        db.commit()
    summaries = 0
    if touched:
        text = summary_text(views, latest or today, names)
        summaries = sum(
            1
            for chat in sorted(touched)
            if telegram.send_message(
                chat, text, [[("📓 Open Journal", f"{config.app_url()}/journal?tab=candles")]]
            )
        )
    return AlertResult(sent, edited, replies, summaries)


def summary_text(views: Iterable[view.SignalView], on: date, names: dict[str, str]) -> str:
    vs = list(views)
    b1 = [(v, v.trades.get(ALERTS)) for v in vs]
    new = [v for v in vs if v.signal.formed == on]
    bought = [v for v, t in b1 if t is not None and t.row.entry_day == on]
    exits = [
        (v, t)
        for v, t in b1
        if t is not None
        and t.row.status in FINAL
        and t.row.exit_day == on
        and t.row.entry is not None
    ]
    running = [(v, t) for v, t in b1 if t is not None and t.row.status == "running"]
    today = sum((t.today or 0) for _, t in running) / 100
    lines = [
        f"📓 <b>Journal · {on:%a} {day(on)}</b>",
        LINE,
        f"🆕 New ★ signals <b>{len(new)}</b> · 🔵 Bought <b>{len(bought)}</b>"
        f" · 🚪 Exits <b>{len(exits)}</b>",
        f"📈 Today on running trades <b>{inr(today, True)}</b>",
    ]
    if exits:
        lines += [LINE, "<b>Exits</b>"]
        for v, t in exits:
            icon = {"target": "🎯", "stop": "🛑"}.get(t.row.status, "⏱")
            lines.append(
                f"{icon} {html.escape(v.signal.symbol)} · {inr((t.net_paise or 0) / 100, True)}"
            )
    if running:
        lines += [LINE, "<b>Running</b>"]
        lines.append(
            " · ".join(
                f"{html.escape(v.signal.symbol)} {inr((t.net_paise or 0) / 100, True)}"
                for v, t in running[:12]
            )
        )
    by_code: dict[str, list[float]] = {}
    for v in vs:
        for code, t in v.trades.items():
            if t.row.status in ("target", "stop", "trail", "time") and t.net_bp is not None:
                by_code.setdefault(code, []).append(t.net_bp / 100)
    if by_code:
        avg = {c: sum(x) / len(x) for c, x in by_code.items()}
        mine = by_code.get(ALERTS, [])
        lead = max(avg, key=lambda c: avg[c])
        lines += [LINE, "<b>Test so far</b>"]
        if mine:
            lines.append(
                f"{ALERTS} {pct(avg[ALERTS])} per trade"
                f" · {sum(1 for x in mine if x > 0)} of {len(mine)} won"
            )
        if lead != ALERTS:
            lines.append(f"{lead} ahead now: {pct(avg[lead])} per trade")
    lines.append("Paper only. Past results are not a promise.")
    return "\n".join(lines)


def tap(db: Session, chat_id: int, message_id: int, data: str) -> str | None:
    """A "Why?" / "Less" button on an alert: the same message with or without the reasons.
    Returns the short answer to show, or None when the tap is not ours."""
    kind, _, raw = data.partition(":")
    if kind not in ("why", "less") or not raw.isdigit():
        return None
    a = db.scalar(
        select(PatternAlert).where(
            PatternAlert.signal_id == int(raw),
            PatternAlert.chat_id == chat_id,
            PatternAlert.message_id == message_id,
        )
    )
    if a is None:
        return None
    views, _ = view.listing(db, {})
    v = next((x for x in views if x.signal.id == a.signal_id), None)
    if v is None:
        return None
    why = kind == "why"
    plan = plan_for(db, v.signal)
    telegram.edit_message(chat_id, message_id, alert_text(db, v, plan, why), buttons(v.signal, why))
    return None


# ---------- Sunday: the week's report ----------

ICON = {"target": "🎯", "stop": "🛑", "trail": "📉", "time": "⏱"}
DAYS = ("Mon", "Tue", "Wed", "Thu", "Fri")


def _bars(values: list[float], width: int = 8) -> list[str]:
    top = max((abs(v) for v in values), default=0) or 1
    return [
        "▰" * max(1 if v else 0, round(abs(v) / top * width))
        + "▱" * (width - max(1 if v else 0, round(abs(v) / top * width)))
        for v in values
    ]


def weekly_text(w: pattern_week.Week, views: list[view.SignalView], today: date) -> str:
    names = {
        v.signal.pattern: BY_ID[v.signal.pattern].name for v in views if v.signal.pattern in BY_ID
    }
    lines = [
        f"📅 <b>Weekly report · {day(w.start)} {NO_DATA} {day(w.end)}</b>",
        f"Candlestick journal · <b>{w.code}</b> (the Telegram one)",
        LINE,
        f"🆕 New ★ signals <b>{w.new}</b> · 🔵 Bought <b>{w.bought}</b>",
        f"🚪 Closed <b>{len(w.closed)}</b> · ⏳ Not bought <b>{w.not_bought}</b>",
        f"💰 Booked <b>{inr(w.booked, True)}</b> · Running <b>{inr(w.open_rs, True)}</b>",
    ]
    if w.closed:
        lines.append(
            f"✅ Won <b>{w.won} of {len(w.closed)}</b> · <b>{pct(w.per_trade)} per trade</b>"
            " after charges"
        )
    vals = [v for _, v in w.days]
    if any(vals):
        lines += [LINE, "<b>Day by day</b> (before charges)"]
        for (d, v), b in zip(w.days, _bars(vals), strict=True):
            lines.append(f"<code>{DAYS[d.weekday()]} {b}</code> {inr(v, True)}")
    if w.closed:
        lines += [LINE, "<b>Closed this week</b>"]
        for c in w.closed:
            lines.append(
                f"{ICON.get(c.status, '🚪')} {html.escape(c.symbol)} · "
                f"{html.escape(names.get(c.pattern, c.pattern))} · "
                f"{inr(c.net_rs, True)} ({pct(c.net_pct)}) · {c.days} days"
            )
    if w.running:
        lines += [LINE, f"<b>Still running ({len(w.running)})</b>"]
        lines.append(
            " · ".join(f"{html.escape(r.symbol)} {inr(r.net_rs, True)}" for r in w.running[:12])
        )
    ways = {c: v for c, v in w.ways.items() if v is not None}
    if ways:
        best = max(ways, key=lambda c: ways[c])
        lines += [LINE, "<b>All 4 ways this week</b> (per trade)"]
        lines.append(
            " · ".join(
                f"{c} {pct(w.ways[c])}{' 🏅' if c == best else ''}"
                if w.ways[c] is not None
                else f"{c} —"
                for c in w.ways
            )
        )
    since = _since_start(views, today)
    if since:
        lines += [LINE, *since]
    if w.closed:
        top, low = w.closed[0], w.closed[-1]
        lines += [
            LINE,
            f"🏆 Best: <b>{html.escape(top.symbol)} {pct(top.net_pct)}</b>"
            f" · 😬 Worst: <b>{html.escape(low.symbol)} {pct(low.net_pct)}</b>",
        ]
    lines.append("Paper only. Past results are not a promise.")
    return "\n".join(lines)


def _since_start(views: list[view.SignalView], today: date) -> list[str]:
    if not views:
        return []
    started = min(v.signal.formed for v in views)
    n = min(180, (today - started).days + 1)
    closed: dict[str, list[tuple[float, float]]] = {}
    running = 0.0
    for v in views:
        for code, t in v.trades.items():
            if t.row.status in pattern_week.CLOSED and t.net_bp is not None:
                closed.setdefault(code, []).append((t.net_bp / 100, (t.net_paise or 0) / 100))
            elif code == ALERTS and t.row.status == "running":
                running += (t.net_paise or 0) / 100
    mine = closed.get(ALERTS, [])
    out = [f"<b>Since the start</b> (day {n} of 180)"]
    if mine:
        total = sum(rs for _, rs in mine) + running
        avg = sum(p for p, _ in mine) / len(mine)
        won = sum(1 for p, _ in mine if p > 0)
        out.append(
            f"{ALERTS} <b>{inr(total, True)}</b> · {won} of {len(mine)} won · {pct(avg)} per trade"
        )
    if closed:
        avgs = {c: sum(p for p, _ in x) / len(x) for c, x in closed.items()}
        lead = max(avgs, key=lambda c: avgs[c])
        out.append(
            f"Ahead now: {lead} {pct(avgs[lead])} per trade · {len(closed[lead])} of 40 trades"
        )
    return out


def weekly(db: Session, today: date, names: dict[str, str]) -> int:
    """Sunday: the week just ended (alert rule B1) to everyone who wants pattern alerts."""
    chats = _chats(db)
    if not chats or not config.telegram_token():
        return 0
    start, end = pattern_week.last_full_week(today)
    views, _ = view.listing(db, names)
    if not views:
        return 0
    w = pattern_week.build(db, views, ALERTS, start, end)
    text = weekly_text(w, views, today)
    url = f"{config.app_url()}/journal?tab=candles"
    keys: telegram.Keyboard = [[("📓 Open Journal", url), ("📊 This week", f"{url}&week={start}")]]
    return sum(1 for _, chat in chats if telegram.send_message(chat, text, keys))
