"""Tiny in-process scheduler: one daemon thread, per-job fixed intervals.

Deliberately replaces APScheduler: on this stack (Python 3.14) its executor
thread was observed to stop silently a few minutes after start. A plain loop
with monotonic clocks is fully predictable, has no dependency, and matches the
single long-running-service deployment. Job exceptions are logged and swallowed.
"""
import logging
import threading
import time
from datetime import timedelta

from sqlalchemy import delete

from .config import hk_now, settings
from .db import SessionLocal
from .models import (Climatology, ForecastLead, ForecastSnapshot, NowcastSnapshot,
                     Observation, Persistence, UserReport)
from .services import climate, hko, hko_nowcast, lightning, open_meteo, push

logger = logging.getLogger(__name__)


def _job_ingest_nowcast():
    with SessionLocal() as db:
        hko_nowcast.ingest_nowcast(db)


def _job_ingest_rainfall():
    with SessionLocal() as db:
        hko.ingest_station_rainfall(db)


def _job_ingest_current():
    with SessionLocal() as db:
        hko.fetch_current_weather(db)


def _job_ingest_open_meteo():
    with SessionLocal() as db:
        open_meteo.ingest_open_meteo(db)


def _job_ingest_lightning():
    with SessionLocal() as db:
        lightning.ingest_lightning(db)


def _job_push_check():
    with SessionLocal() as db:
        push.check_and_notify(db)


def _job_database_backup():
    from .services.pg_backup import run_scheduled_backup
    run_scheduled_backup()


def _job_purge():
    with SessionLocal() as db:
        if settings.data_retention_days > 0:
            cutoff = hk_now() - timedelta(days=settings.data_retention_days)
            db.execute(delete(ForecastSnapshot).where(ForecastSnapshot.target_hour < cutoff))
            db.execute(delete(ForecastLead).where(ForecastLead.target_hour < cutoff))
            db.execute(delete(NowcastSnapshot).where(NowcastSnapshot.fetched_at < cutoff))
            db.execute(delete(Observation).where(Observation.observed_hour < cutoff))
        # Keep accepted reports as an audit trail; drop rejected ones with the window.
        cutoff = hk_now() - timedelta(days=settings.window_days + 2)
        db.execute(delete(UserReport).where(
            UserReport.created_at < cutoff, UserReport.status != "accepted"))
        db.commit()
    logger.info("purge complete (weather retention days=%s)", settings.data_retention_days)


JOBS = [
    # (id, callable, interval_seconds)
    ("ingest_nowcast", _job_ingest_nowcast, 12 * 60),
    ("ingest_rainfall", _job_ingest_rainfall, 15 * 60),
    ("ingest_current", _job_ingest_current, 15 * 60),
    # The LHL feed updates hourly; fetching more often is cheap and keeps the
    # admin freshness dot meaningful.
    ("ingest_lightning", _job_ingest_lightning, 15 * 60),
    ("ingest_open_meteo", _job_ingest_open_meteo, 60 * 60),
    ("push_check", _job_push_check, 5 * 60),
    ("purge", _job_purge, 24 * 3600),
    # monthly climatology top-up (ERA5 archive lags a few days; daily tries
    # would mostly 404 on the incomplete tail, monthly is plenty)
    # daily climatology top-up: idempotent (per-court progress keys mean only
    # missing months are fetched) and heals courts skipped by archive 429s
    # within a day instead of waiting a month
    ("climate_update", climate.update_recent_months, 24 * 3600),
    # The job checks the last verified remote receipt; checking hourly does
    # not create a new backup on every restart or every tick.
    ("database_backup", _job_database_backup, 3600),
]

# Per-job single-flight locks: the startup ingest (main.py) and the
# scheduler's staggered first ticks can otherwise run the same job
# concurrently and race on shared writes (kv_cache upserts, hourly
# observation inserts) — whichever session commits second dies on the
# unique constraint. One lock per job id; whoever holds it runs, the
# other skips this slot entirely.
_job_locks = {job_id: threading.Lock() for job_id, _fn, _interval in JOBS}
_JOB_FNS = {job_id: fn for job_id, fn, _interval in JOBS}


def _writer_available() -> bool:
    from .db import get_persistence
    persistence = get_persistence()
    return persistence is None or persistence.can_write()


def run_job_exclusive(job_id: str) -> None:
    """Run one job's callable unless the same job is already in flight."""
    if not _writer_available():
        logger.info("job %s deferred: waiting for database writer lease", job_id)
        return
    lock = _job_locks[job_id]
    if not lock.acquire(blocking=False):
        logger.info("job %s skipped: another run is in flight", job_id)
        return
    try:
        _JOB_FNS[job_id]()
    finally:
        lock.release()


def note_external_run(job_id: str, started, duration_ms: int,
                      error: str | None = None) -> None:
    """Record a run driven outside the scheduler loop (the admin tick).

    Keeps the /admin dashboard truthful when SCHEDULER_ENABLED=false and the
    tick endpoint owns the cadence; also nudges next_run so the countdown
    shown there stays meaningful between ticks.
    """
    entry = scheduler._status.setdefault(
        job_id, {"runs": 0, "failures": 0, "last_start": None, "last_ok": None,
                 "last_duration_ms": None, "last_error": None})
    entry["last_start"] = started.isoformat(timespec="seconds")
    entry["runs"] += 1
    entry["last_duration_ms"] = duration_ms
    if error is None:
        entry["last_ok"] = started.isoformat(timespec="seconds")
        entry["last_error"] = None
    else:
        entry["failures"] += 1
        entry["last_error"] = error
    scheduler._next[job_id] = time.monotonic() + dict(
        (j[0], j[2]) for j in JOBS).get(job_id, 0)


class SimpleScheduler:
    def __init__(self) -> None:
        self._stop = threading.Event()
        self._thread: threading.Thread | None = None
        self._next: dict[str, float] = {}
        # Per-job run log for the admin dashboard; plain dict writes from the
        # scheduler thread, read by the API thread - safe under the GIL.
        self._status: dict[str, dict] = {}

    def start(self) -> None:
        if self._thread is not None and self._thread.is_alive():
            return
        self._stop.clear()
        now = time.monotonic()
        # First run of every job shortly after boot, staggered to spread load.
        for i, (job_id, _fn, _interval) in enumerate(JOBS):
            self._next[job_id] = now + 5 + i * 3
        self._thread = threading.Thread(target=self._loop, name="scheduler", daemon=True)
        self._thread.start()

    def shutdown(self, wait: bool = True) -> None:
        self._stop.set()
        if wait and self._thread is not None:
            self._thread.join(timeout=5)

    def status(self) -> dict[str, dict]:
        """Serializable run state per job: when it last ran/failed, what broke."""
        now = time.monotonic()
        blank = {"runs": 0, "failures": 0, "last_start": None, "last_ok": None,
                 "last_duration_ms": None, "last_error": None}
        out: dict[str, dict] = {}
        for job_id, _fn, interval in JOBS:
            out[job_id] = {
                **blank, **self._status.get(job_id, {}),
                "interval_sec": interval,
                "next_run_in_sec": max(0, round(self._next.get(job_id, now) - now)),
            }
        return out

    def _loop(self) -> None:
        logger.info("simple scheduler started: %s", {j[0]: j[2] for j in JOBS})
        while not self._stop.wait(timeout=1.0):
            try:
                self._tick()
            except Exception:  # noqa: BLE001 - the loop itself must survive
                logger.exception("scheduler tick failed")
        logger.info("simple scheduler stopped")

    def _tick(self) -> None:
        if not _writer_available():
            return
        now = time.monotonic()
        for job_id, fn, interval in JOBS:
            if not _writer_available():
                return
            if now >= self._next[job_id]:
                lock = _job_locks[job_id]
                if not lock.acquire(blocking=False):
                    # The startup ingest (or an overlapping earlier tick) is
                    # already running this job; its data covers this slot.
                    logger.info("job %s skipped: another run is in flight", job_id)
                    self._next[job_id] = time.monotonic() + interval
                    continue
                try:
                    started = hk_now()
                    # Record the start before running: a long job (e.g. the climate
                    # top-up takes minutes) must show as in-flight, not "never ran".
                    entry = self._status.setdefault(
                        job_id, {"runs": 0, "failures": 0, "last_start": None,
                                 "last_ok": None, "last_duration_ms": None,
                                 "last_error": None})
                    entry["last_start"] = started.isoformat(timespec="seconds")
                    t0 = time.monotonic()
                    error: str | None = None
                    try:
                        fn()
                    except Exception as exc:  # noqa: BLE001
                        logger.exception("job %s failed", job_id)
                        error = f"{type(exc).__name__}: {exc}"[:300]
                    entry["runs"] += 1
                    entry["last_duration_ms"] = round((time.monotonic() - t0) * 1000)
                    if error is None:
                        entry["last_ok"] = started.isoformat(timespec="seconds")
                        entry["last_error"] = None
                    else:
                        entry["failures"] += 1
                        entry["last_error"] = error
                finally:
                    lock.release()
                self._next[job_id] = time.monotonic() + interval


# Shared instance: main.py starts it at app startup, the admin API reads status.
scheduler = SimpleScheduler()
