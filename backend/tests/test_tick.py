"""Staleness-gated tick cycle: stamp round-trip, due-selection, execution."""
import os
from datetime import datetime, timedelta

os.environ.setdefault("DATABASE_URL", "sqlite://")

from app.config import HK_TZ  # noqa: E402
from app.db import Base, SessionLocal, engine  # noqa: E402
from app import tick  # noqa: E402


def _iso(dt: datetime) -> str:
    return dt.isoformat(timespec="seconds")


def test_due_selection_with_no_stamps_runs_everything():
    assert set(tick._select_due({})) == set(tick.INTERVALS)


def test_due_selection_respects_intervals():
    now = datetime.now(HK_TZ).replace(tzinfo=None)
    stamps = {}
    for job_id, interval in tick.INTERVALS.items():
        # every job ran 12 minutes ago
        stamps[job_id] = {"at": _iso(now - timedelta(minutes=12)), "ms": 1, "error": None}
    due = tick._select_due(stamps)
    # 12 min old: push_check (5 min) and nowcast (12 min, 60 s slack) are due;
    # the 15-minute jobs are not yet (interval - 60 s slack = 14 min).
    assert "push_check" in due
    assert "ingest_nowcast" in due
    assert "ingest_current" not in due
    assert "purge" not in due


def test_due_selection_open_meteo_hourly_gate():
    now = datetime.now(HK_TZ).replace(tzinfo=None)
    stamps = {"ingest_open_meteo": {"at": _iso(now - timedelta(minutes=40)),
                                    "ms": 1, "error": None}}
    due = tick._select_due(stamps)
    assert "ingest_open_meteo" not in due
    stamps["ingest_open_meteo"]["at"] = _iso(now - timedelta(minutes=61))
    assert "ingest_open_meteo" in tick._select_due(stamps)


def test_due_selection_ignores_corrupt_stamps():
    due = tick._select_due({"purge": {"at": "not-a-date", "ms": 1, "error": None}})
    assert "purge" in due


def test_stamp_roundtrip(tmp_path):
    Base.metadata.create_all(engine)
    try:
        tick._write_stamp("push_check", ms=1234, error=None)
        tick._write_stamp("push_check", ms=2345, error="ValueError: boom")
        with SessionLocal() as db:
            stamps = tick._read_stamps(db)
        assert stamps["push_check"]["ms"] == 2345
        assert stamps["push_check"]["error"] == "ValueError: boom"
        assert datetime.fromisoformat(stamps["push_check"]["at"])
    finally:
        Base.metadata.drop_all(engine)


def test_execute_cycle_runs_due_jobs_and_stamps_them(monkeypatch):
    Base.metadata.create_all(engine)
    ran = []

    def fake_run_job(job_id):
        ran.append(job_id)

    monkeypatch.setattr(tick, "run_job_exclusive", fake_run_job)
    monkeypatch.setattr(tick, "_wait_for_writer", lambda timeout: True)
    try:
        first = tick._execute_cycle()
        # first ever cycle: everything due
        assert set(first["ran"]) | set(first["background"]) == set(tick.INTERVALS)
        assert set(first["skipped"]) == set()
        assert "purge" in first["background"]

        with SessionLocal() as db:
            state = tick.cycle_state(db)
        assert state["running"] is False
        assert state["background_running"] is False
        assert set(state["jobs"]) == set(tick.INTERVALS)

        second = tick._execute_cycle()
        # nothing is due again immediately: all stamps are seconds old
        assert second["ran"] == []
        assert second["background"] == []
        assert set(second["skipped"]) == set(tick.INTERVALS)
        assert ran  # jobs really went through the (faked) runner
    finally:
        Base.metadata.drop_all(engine)


def test_execute_cycle_survives_job_exception(monkeypatch):
    Base.metadata.create_all(engine)

    def boom(job_id):
        raise RuntimeError("source down")

    monkeypatch.setattr(tick, "run_job_exclusive", boom)
    monkeypatch.setattr(tick, "_wait_for_writer", lambda timeout: True)
    try:
        summary = tick._execute_cycle()
        assert "error" not in summary  # job errors are stamped, not cycle errors
        with SessionLocal() as db:
            stamps = tick._read_stamps(db)
        assert stamps["push_check"]["error"] == "RuntimeError: source down"
    finally:
        Base.metadata.drop_all(engine)
