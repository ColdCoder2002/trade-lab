from datetime import UTC, date, datetime

from sqlalchemy.orm import Session, sessionmaker

from backend.services import usage


def test_meter_counts_and_resets() -> None:
    m = usage.Meter()
    assert not m.due()
    m.record(5, 20)
    m.record(3, 10)
    assert m.take() == (2, 8, 30)
    assert m.take() == (0, 0, 0)


def test_meter_flushes_once_a_minute() -> None:
    m = usage.Meter()
    m.record(1, 1)
    assert not m.due()
    m._last -= usage.FLUSH_EVERY_S
    assert m.due()


def test_add_merges_a_day_and_rolling_30_days(session_factory: sessionmaker[Session]) -> None:
    with session_factory() as db:
        engine = db.get_bind().engine
        usage.add(engine, date(2026, 12, 11), 10, 400, 900)
        usage.add(engine, date(2026, 12, 11), 5, 100, 100)
        usage.add(engine, date(2026, 11, 12), 1, 1, 1)  # 29 days back: still counted
        usage.add(engine, date(2026, 11, 11), 99, 99, 99)  # 30 days back: dropped
        assert usage.last_30_days(db, date(2026, 12, 11)) == (16, 501)


def test_report_puts_the_worst_first_and_warns() -> None:
    lines = [
        usage.Line("Supabase DB", 40, 500, "MB"),
        usage.Line("GitHub Actions", 1500, 2000, "min"),
        usage.Line("Cloudflare today", None, 100_000, "requests", "no token"),
    ]
    text = usage.report_text(lines, "11 Dec 22:45")
    rows = text.splitlines()
    assert "🔴 <b>GitHub Actions</b>: 1,500 / 2,000 min · 75%" in rows[1]
    assert "🟢 <b>Supabase DB</b>: 40 / 500 MB · 8%" in rows[2]
    assert "⚪ <b>Cloudflare today</b>: not measured · no token" in rows[3]
    assert "above 70%" in text


def test_report_quiet_when_all_low() -> None:
    text = usage.report_text([usage.Line("Vercel CPU", 0.5, 4.0, "h")], "x")
    assert "🟢" in text and "0.5 / 4 h · 12%" in text and "⚠️" not in text


def test_meter_counts_cold_start_cpu() -> None:
    m = usage.Meter(start_cpu_ms=900)
    m.record(5, 20)
    assert m.take() == (1, 905, 20)


def test_steps_alert_once_per_10_percent(session_factory: sessionmaker[Session]) -> None:
    now = datetime(2026, 12, 12, tzinfo=UTC)

    def run(db: Session, mb: float, cf: int | None = None) -> list[tuple[str, int]]:
        lines = [
            usage.Line("Supabase DB", mb, 500, "MB"),
            usage.Line("Cloudflare today", cf, 100_000, "requests"),
            usage.Line("Last backup", 7, 8, "days ago", steps=False),
        ]
        return [(ln.name, step) for ln, step in usage.check_steps(db, lines, now)]

    with session_factory() as db:
        assert run(db, 30) == []  # 6%: below the first step
        assert run(db, 98) == [("Supabase DB", 10)]  # backup age never alerts
        assert run(db, 99) == []  # same step: quiet
        assert run(db, 260) == [("Supabase DB", 50)]  # a jump reports the step reached
        assert run(db, 260, 25_000) == [("Cloudflare today", 20)]
        assert run(db, 260, 100) == []  # new day: falls back quietly
        assert run(db, 260, 12_000) == [("Cloudflare today", 10)]  # and alerts again
        assert run(db, 900) == [("Supabase DB", 100)]  # capped at 100


def test_alert_text_names_the_step() -> None:
    ln = usage.Line("GitHub Actions", 620, 2000, "min")
    text = usage.alert_text([(ln, 30)], "12 Dec 10:15")
    assert text.splitlines()[1] == "🟢 <b>GitHub Actions</b> crossed 30%: 620 / 2,000 min · 31%"
