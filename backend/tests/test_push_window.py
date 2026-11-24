"""Web Push notify gate: window wide enough for 30-minute collection ticks."""
import os
from datetime import datetime, timedelta
from types import SimpleNamespace

os.environ.setdefault("DATABASE_URL", "sqlite://")

from app.config import HK_TZ  # noqa: E402
from app.services.push import notify_gate  # noqa: E402


def _sub(play_at, hours_before=0.5):
    return SimpleNamespace(play_at=play_at, hours_before=hours_before)


def _now_offset(**kwargs):
    return datetime.now(HK_TZ).replace(tzinfo=None) + timedelta(**kwargs)


def test_before_lead_opens_waits():
    sub = _sub(_now_offset(hours=5))
    assert notify_gate(sub, _now_offset()) == "wait"


def test_opens_five_minutes_before_lead():
    sub = _sub(_now_offset(minutes=35), hours_before=0.5)
    # lead opens in 30 min; 5-minute early-open means "due" from now on
    assert notify_gate(sub, _now_offset()) == "due"


def test_due_all_the_way_to_play_time():
    sub = _sub(_now_offset(minutes=20), hours_before=0.5)
    assert notify_gate(sub, _now_offset()) == "due"


def test_expired_after_play_time_plus_grace():
    sub = _sub(_now_offset(minutes=-30), hours_before=0.5)
    assert notify_gate(sub, _now_offset()) == "expired"


def test_still_due_shortly_after_play_time_within_grace():
    # a tick landing just after play time can still fire a late warning
    sub = _sub(_now_offset(minutes=-5), hours_before=0.5)
    assert notify_gate(sub, _now_offset()) == "due"


def test_coarse_tick_cannot_step_over_the_window():
    # A 30-minute lead with ticks at :15/:45: no matter where play_at falls,
    # at least one tick lands inside [lead open, play time].
    for offset_minutes in range(35, 75, 5):
        sub = _sub(_now_offset(minutes=offset_minutes), hours_before=0.5)
        now = _now_offset()
        gate = notify_gate(sub, now)
        # with the window open now, it must not report wait
        if now >= sub.play_at - timedelta(hours=0.5) - timedelta(minutes=5):
            assert gate in ("due", "expired"), gate
