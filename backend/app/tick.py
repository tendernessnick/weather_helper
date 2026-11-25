"""Timer-driven collection cycle, replacing the always-on in-process scheduler.

The service scales to zero between ticks; a cloud function pings
POST /api/admin/tick at :15 and :45 each hour, which wakes the container and
runs one staleness-gated cycle of the same jobs the scheduler used to own.
Last-run stamps live in kv_cache so the gating survives restarts and cold
containers. Long housekeeping jobs (purge, climatology, backup) run in a
background thread so the HTTP response is not held hostage to their duration.
"""
import json
import logging
import threading
import time

from .config import hk_now, settings
from .scheduler import JOBS, note_external_run, run_job_exclusive, scheduler

logger = logging.getLogger(__name__)

# job interval per scheduler.JOBS (seconds), single source of truth.
INTERVALS = {job_id: interval for job_id, _fn, interval in JOBS}

# Long or rarely-due jobs leave the request path and run sequentially in a
# daemon thread; everything else is quick enough to run inside the cycle.
BACKGROUND_JOBS = {"purge", "climate_update", "database_backup"}


# kv_cache keys are capped at 50 chars; the longest id (ingest_open_meteo) fits.
def _stamp_key(job_id: str) -> str:
    return f"tick:last:{job_id}"


# A stamp older than interval - slack counts as due. The slack keeps jobs with
# intervals close to the tick spacing (e.g. 12 min nowcast vs 30 min ticks)
# from lagging a full extra cycle after a slow run.
_DUE_SLACK_SECONDS = 60

_cycle_lock = threading.Lock()
_state_lock = threading.Lock()
_state: dict = {"running": False, "background_running": False, "cycle": 0,
                "started_at": None, "finished_at": None, "last_error": None}


def _read_stamps(db) -> dict[str, dict]:
    """Load {job_id: {"at": iso, "ms": int, "error": str|None}} from kv_cache."""
    from .models import KvCache
    stamps: dict[str, dict] = {}
    for row in db.query(KvCache).filter(KvCache.key.like("tick:last:%")).all():
        try:
            parsed = json.loads(row.value_json)
            if isinstance(parsed.get("at"), str):
                stamps[row.key[len("tick:last:"):]] = parsed
        except (ValueError, AttributeError):
            continue
    return stamps


def _write_stamp(job_id: str, *, ms: int, error: str | None) -> None:
    """Persist one job's run stamp; a lost stamp only causes a redundant rerun."""
    from .db import SessionLocal
    from .models import KvCache
    try:
        with SessionLocal() as db:
            row = db.get(KvCache, _stamp_key(job_id))
            payload = json.dumps({"at": hk_now().isoformat(timespec="seconds"),
                                  "ms": round(ms), "error": error}, ensure_ascii=False)
            if row is None:
                db.add(KvCache(key=_stamp_key(job_id), value_json=payload,
                               updated_at=hk_now()))
            else:
                row.value_json = payload
                row.updated_at = hk_now()
            db.commit()
    except Exception:  # noqa: BLE001 - stamping must never kill the cycle
        logger.warning("tick stamp write failed for %s", job_id, exc_info=True)


def _stamp_age_seconds(stamp: dict) -> float | None:
    from datetime import datetime
    try:
        return (hk_now() - datetime.fromisoformat(stamp["at"])).total_seconds()
    except (KeyError, ValueError):
        return None


def _select_due(stamps: dict[str, dict]) -> list[str]:
    """Job ids whose last recorded run is missing or older than their interval."""
    due = []
    for job_id, interval in INTERVALS.items():
        stamp = stamps.get(job_id)
        age = None if stamp is None else _stamp_age_seconds(stamp)
        if age is None or age >= interval - _DUE_SLACK_SECONDS:
            due.append(job_id)
    return due


def _wait_for_writer(timeout_s: int) -> bool:
    """The cycle only makes sense holding the persistence write lease.

    Quiet mode may have let the lease lapse since the last cycle, so this
    actively (re-)acquires it rather than merely polling can_write().
    """
    from .db import get_persistence
    persistence = get_persistence()
    if persistence is None:
        return True
    return persistence.ensure_writer(timeout_s)


def _run_one(job_id: str) -> None:
    started = hk_now()
    t0 = time.monotonic()
    error: str | None = None
    try:
        run_job_exclusive(job_id)
    except Exception as exc:  # noqa: BLE001 - one job failing must not stop the rest
        logger.exception("tick job %s failed", job_id)
        error = f"{type(exc).__name__}: {exc}"[:300]
    note_external_run(job_id, started, round((time.monotonic() - t0) * 1000), error)
    _write_stamp(job_id, ms=round((time.monotonic() - t0) * 1000), error=error)


def _execute_cycle() -> dict:
    """One synchronous cycle: due hot jobs first, background jobs afterwards."""
    from .db import SessionLocal
    with _state_lock:
        _state["cycle"] += 1
        cycle = _state["cycle"]
        _state["running"] = True
        _state["started_at"] = hk_now().isoformat(timespec="seconds")
        _state["finished_at"] = None
        _state["last_error"] = None
    summary = {"cycle": cycle, "ran": [], "background": [], "skipped": []}
    persistence = None
    try:
        from .db import get_persistence
        persistence = get_persistence()
        if persistence is not None:
            # Hold the lease (and the loop's network activity) for the whole
            # cycle, long background jobs included; close the window as soon
            # as the cycle ends so the container can go back to sleep.
            persistence.notify_activity(1200)
        with SessionLocal() as db:
            stamps = _read_stamps(db)
        due = _select_due(stamps)
        summary["skipped"] = [j for j in INTERVALS if j not in due]
        if not _wait_for_writer(settings.tick_wait_seconds):
            raise RuntimeError("persistence writer lease not available in time")
        for job_id in (j for j in due if j not in BACKGROUND_JOBS):
            _run_one(job_id)
            summary["ran"].append(job_id)
        summary["background"] = [j for j in due if j in BACKGROUND_JOBS]
        if summary["background"]:
            with _state_lock:
                _state["background_running"] = True
            for job_id in summary["background"]:
                _run_one(job_id)
    except Exception as exc:  # noqa: BLE001 - surface the failure in state
        logger.exception("tick cycle failed")
        with _state_lock:
            _state["last_error"] = f"{type(exc).__name__}: {exc}"[:300]
        summary["error"] = _state["last_error"]
    finally:
        if persistence is not None:
            persistence.end_activity()
        with _state_lock:
            _state["running"] = False
            _state["background_running"] = False
            _state["finished_at"] = hk_now().isoformat(timespec="seconds")
    return summary


def start_cycle() -> dict:
    """Kick off one cycle in the background; single-flight across requests."""
    with _state_lock:
        already = _state["running"] or _state["background_running"]
        cycle = _state["cycle"]
    if already or not _cycle_lock.acquire(blocking=False):
        return {"accepted": False, "already_running": True, "cycle": cycle}

    def _worker() -> None:
        try:
            _execute_cycle()
        finally:
            _cycle_lock.release()

    threading.Thread(target=_worker, name="tick-cycle", daemon=True).start()
    return {"accepted": True, "cycle": cycle + 1}


def cycle_state(db) -> dict:
    """Everything the status endpoint reports: live flags plus job stamps."""
    with _state_lock:
        state = dict(_state)
    state["jobs"] = _read_stamps(db)
    return state
