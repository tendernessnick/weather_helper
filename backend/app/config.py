"""Global configuration, read from environment variables with sensible defaults.

A backend/.env file (KEY=value lines) is loaded first when present, so local
secrets like VAPID keys do not need to be exported by hand. Real environment
variables always win over .env values.
"""
import os
from dataclasses import dataclass, field
from datetime import datetime, timedelta, timezone
from pathlib import Path

# Hong Kong has no DST; a fixed UTC+8 offset keeps all HKO/Open-Meteo local-time
# arithmetic simple and dependency-free.
HK_TZ = timezone(timedelta(hours=8))


def _load_dotenv() -> None:
    here = Path(__file__).resolve().parent.parent  # backend/
    for candidate in (here / ".env", here.parent / ".env"):
        if not candidate.is_file():
            continue
        for line in candidate.read_text(encoding="utf-8").splitlines():
            line = line.strip()
            if not line or line.startswith("#") or "=" not in line:
                continue
            key, _, value = line.partition("=")
            value = value.strip().strip("'\"")
            os.environ.setdefault(key.strip(), value)


_load_dotenv()


def hk_now() -> datetime:
    return datetime.now(HK_TZ).replace(tzinfo=None)


def floor_hour(dt: datetime) -> datetime:
    return dt.replace(minute=0, second=0, microsecond=0)


def _env_int(name: str, default: int) -> int:
    return int(os.environ.get(name, default))


def _env_float(name: str, default: float) -> float:
    return float(os.environ.get(name, default))


@dataclass
class Settings:
    # cloudbase_http keeps the authoritative tables in PostgreSQL; the SQLite
    # path below is a disposable query cache rebuilt from the remote tables.
    persistence_backend: str = field(default_factory=lambda: os.environ.get(
        "PERSISTENCE_BACKEND", "local"))
    persistence_api_url: str = field(default_factory=lambda: os.environ.get(
        "PERSISTENCE_API_URL", ""))
    persistence_api_key: str = field(default_factory=lambda: os.environ.get(
        "PERSISTENCE_API_KEY", ""), repr=False)
    persistence_traffic_url: str = field(default_factory=lambda: os.environ.get(
        "PERSISTENCE_TRAFFIC_URL", ""))
    persistence_lease_seconds: int = field(default_factory=lambda: _env_int(
        "PERSISTENCE_LEASE_SECONDS", 90))
    scheduler_enabled: bool = field(default_factory=lambda: os.environ.get(
        "SCHEDULER_ENABLED", "true").lower() in {"true", "1", "yes"})
    first_boot_ingest_enabled: bool = field(default_factory=lambda: os.environ.get(
        "FIRST_BOOT_INGEST_ENABLED", "true").lower() in {"true", "1", "yes"})
    # A cold container starts one staleness-gated tick cycle once the writer
    # lease is available, so any wake-up (timer function, user visit, deploy)
    # also refreshes stale data. Supersedes the unconditional first-boot ingest.
    tick_on_boot: bool = field(default_factory=lambda: os.environ.get(
        "TICK_ON_BOOT", "true").lower() in {"true", "1", "yes"})
    # How long a tick cycle waits for the persistence writer lease before
    # giving up (a cold container usually holds it within seconds of the
    # request passing the cache fence).
    tick_wait_seconds: int = field(default_factory=lambda: _env_int(
        "TICK_WAIT_SECONDS", 90))
    database_url: str = field(default_factory=lambda: os.environ.get(
        "DATABASE_URL", "sqlite:///./weather.db"))
    # PostgreSQL tables live outside platform/public schemas. The migration
    # operator creates and grants this schema before starting the application.
    database_schema: str = field(default_factory=lambda: os.environ.get(
        "DATABASE_SCHEMA", "weather_helper"))
    database_pool_size: int = field(default_factory=lambda: _env_int(
        "DATABASE_POOL_SIZE", 2))
    database_max_overflow: int = field(default_factory=lambda: _env_int(
        "DATABASE_MAX_OVERFLOW", 0))

    # --- verification rules ---
    window_days: int = field(default_factory=lambda: _env_int("WINDOW_DAYS", 30))
    # Scoring stays on its rolling window. Historical weather is retained
    # independently; zero disables automatic deletion of weather history.
    data_retention_days: int = field(default_factory=lambda: _env_int(
        "DATA_RETENTION_DAYS", 0))
    rain_mm_threshold: float = field(default_factory=lambda: _env_float("RAIN_MM_THRESHOLD", 0.1))
    nowcast_mm_threshold: float = field(default_factory=lambda: _env_float("NOWCAST_MM_THRESHOLD", 0.05))
    pop_rain_threshold: int = field(default_factory=lambda: _env_int("POP_RAIN_THRESHOLD", 50))
    min_samples: int = field(default_factory=lambda: _env_int("MIN_SAMPLES", 20))

    # --- anti-abuse rules ---
    geofence_meters: float = field(default_factory=lambda: _env_float("GEOFENCE_METERS", 500))
    max_gps_accuracy_meters: float = field(default_factory=lambda: _env_float("MAX_GPS_ACCURACY_METERS", 300))
    cooldown_hours: float = field(default_factory=lambda: _env_float("REPORT_COOLDOWN_HOURS", 2))
    daily_report_limit: int = field(default_factory=lambda: _env_int("DAILY_REPORT_LIMIT", 10))
    max_speed_kmh: float = field(default_factory=lambda: _env_float("MAX_SPEED_KMH", 250))

    # --- feedback anti-abuse (no GPS involved, so just rate limits) ---
    feedback_cooldown_minutes: int = field(default_factory=lambda: _env_int(
        "FEEDBACK_COOLDOWN_MINUTES", 10))
    feedback_daily_limit: int = field(default_factory=lambda: _env_int(
        "FEEDBACK_DAILY_LIMIT", 5))

    # --- web push (optional; push API disabled when not set) ---
    vapid_private_key: str = field(default_factory=lambda: os.environ.get("VAPID_PRIVATE_KEY", ""))
    vapid_public_key: str = field(default_factory=lambda: os.environ.get("VAPID_PUBLIC_KEY", ""))
    vapid_subject: str = field(default_factory=lambda: os.environ.get("VAPID_SUBJECT", "mailto:admin@example.com"))

    admin_token: str = field(default_factory=lambda: os.environ.get("ADMIN_TOKEN", ""))
    cors_origins: str = field(default_factory=lambda: os.environ.get("CORS_ORIGINS", "*"))

    # --- upstream sources ---
    lcsd_courts_url: str = "https://www.lcsd.gov.hk/datagovhk/facility/facility-tc.json"
    hko_hourly_rainfall_url: str = "https://data.weather.gov.hk/weatherAPI/opendata/hourlyRainfall.php?lang=en"
    hko_rhrread_url: str = "https://data.weather.gov.hk/weatherAPI/opendata/weather.php?dataType=rhrread&lang=en"
    hko_nowcast_csv_url: str = "https://data.weather.gov.hk/weatherAPI/hko_data/F3/Gridded_rainfall_nowcast.csv"
    hko_lightning_url: str = ("https://data.weather.gov.hk/weatherAPI/opendata/"
                              "opendata.php?dataType=LHL&lang=en&rformat=csv")
    open_meteo_url: str = "https://api.open-meteo.com/v1/forecast"


settings = Settings()
