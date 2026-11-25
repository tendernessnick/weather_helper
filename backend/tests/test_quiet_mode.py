"""Quiet mode: no idle lease traffic; writes and tick cycles re-acquire on demand."""
import time

from app.persistence_http import Coordinator  # noqa: F401 - re-exported below
from tests.test_http_persistence import mirror  # noqa: F401 - shared fixture


def _counting_remote(remote):
    """Wrap every lease-relevant transport method with a call counter."""
    calls = {"acquire": 0, "heartbeat": 0, "manifest": 0}

    def wrap(name, fn):
        def wrapped(*args, **kwargs):
            calls[name] += 1
            return fn(*args, **kwargs)
        return wrapped

    remote.acquire_lease = wrap("acquire", remote.acquire_lease)
    remote.heartbeat = wrap("heartbeat", remote.heartbeat)
    remote.manifest = wrap("manifest", remote.manifest)
    return calls


def _ready_coordinator(mirror):
    """A bootstrapped leader whose lease is fresh and whose window is closed."""
    coordinator, remote, engine, sessions = mirror
    coordinator.end_activity()
    assert coordinator.valid and coordinator.can_write()
    return coordinator, remote, engine, sessions


def test_work_due_follows_activity_window(mirror):
    coordinator, _, _, _ = _ready_coordinator(mirror)
    assert not coordinator._work_due()
    coordinator.notify_activity(60)
    assert coordinator._work_due()
    coordinator.end_activity()
    assert not coordinator._work_due()


def test_invalid_cache_stays_active_even_without_window(mirror):
    coordinator, _, _, _ = _ready_coordinator(mirror)
    coordinator.invalidate("remote_commit_outcome_unknown")
    assert coordinator._work_due()


def test_quiet_loop_makes_no_network_calls(mirror):
    coordinator, remote, _, _ = _ready_coordinator(mirror)
    calls = _counting_remote(remote)
    coordinator._loop_interval = 0.02
    coordinator.start()
    time.sleep(0.2)
    coordinator.stop()
    assert calls == {"acquire": 0, "heartbeat": 0, "manifest": 0}


def test_open_window_lets_the_loop_renew_the_lease(mirror):
    coordinator, remote, _, _ = _ready_coordinator(mirror)
    calls = _counting_remote(remote)
    coordinator.notify_activity(60)
    coordinator._loop_interval = 0.02
    coordinator.start()
    deadline = time.monotonic() + 2
    while calls["heartbeat"] == 0 and time.monotonic() < deadline:
        time.sleep(0.02)
    coordinator.stop()
    assert calls["heartbeat"] >= 1


def test_expired_lease_reacquired_by_ensure_writer(mirror):
    coordinator, remote, _, _ = _ready_coordinator(mirror)
    calls = _counting_remote(remote)
    coordinator._lease_until = 0.0  # quiet mode let the lease lapse
    assert not coordinator.can_write()
    assert coordinator.ensure_writer(5)
    assert coordinator.can_write()
    assert calls["acquire"] >= 1


def test_write_on_quiet_instance_self_heals_the_lease(mirror):
    from datetime import datetime

    from app.models import KvCache
    coordinator, remote, _, sessions = mirror
    calls = _counting_remote(remote)
    coordinator.end_activity()
    coordinator._lease_until = 0.0  # lapsed between activity windows
    with sessions() as db:
        db.add(KvCache(key="self-healed", value_json="{}",
                       updated_at=datetime(2026, 11, 25, 12, 0)))
        db.commit()
    assert coordinator.revision == 1
    assert calls["acquire"] >= 1
    # the write opened a short burst window so follow-up writes skip the RPC
    assert coordinator._work_due()


def test_tick_cycle_opens_then_closes_the_window(monkeypatch, mirror):
    coordinator, remote, _, _ = _ready_coordinator(mirror)
    events = []
    stub = type("P", (), {
        "notify_activity": staticmethod(lambda seconds=120: events.append(("open", seconds))),
        "end_activity": staticmethod(lambda: events.append(("close", None))),
        "ensure_writer": staticmethod(lambda timeout_s: True),
    })()
    from app import tick
    monkeypatch.setattr("app.db.get_persistence", lambda: stub)
    monkeypatch.setattr(tick, "_read_stamps", lambda db: {})
    monkeypatch.setattr(tick, "_wait_for_writer", lambda timeout: True)
    monkeypatch.setattr(tick, "run_job_exclusive", lambda job_id: None)
    summary = tick._execute_cycle()
    assert summary["ran"] or summary["background"] or summary["skipped"]
    assert events[0][0] == "open"
    assert events[-1] == ("close", None)
    assert events.count(("close", None)) == 1
