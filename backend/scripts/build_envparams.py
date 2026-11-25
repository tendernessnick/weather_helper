#!/usr/bin/env python
"""Build the CloudRun EnvParams JSON from a local secrets file.

Deploying weather-helper via `manageCloudRun` requires the full EnvParams
string, including the 932-character PERSISTENCE_API_KEY JWT. Hand-typing or
re-typing that key into a deploy request corrupted it twice (releases 013/014
and 016 both stuck in `not_bootstrapped` with `authority_release_generation:
null`). This script is the only supported way to produce that JSON:

1. Put the key (one line, no spaces) in `deploy_secrets.local` next to this
   script — the file is git-ignored and must never be committed or printed.
2. Run:  python scripts/build_envparams.py > envparams.out
3. Paste the stdout JSON verbatim into the deploy tool call.
4. After the rollout, verify: /api/health must show cache_valid:true within
   ~10 minutes; `authority_release_generation: null` that never resolves
   means the key was corrupted again — mint a new one and redeploy.

The key is round-trip-verified inside this script, so any corruption happens
only in the copy step — which step 4 then catches.
"""
import json
import os
import sys

HERE = os.path.dirname(os.path.abspath(__file__))
SECRETS = os.path.join(HERE, "..", "..", "deploy_secrets.local")

# Non-secret values; keep in sync with docs/cost-optimization-*/README.md.
BASE_ENV = {
    "PORT": "8000",
    "DATABASE_URL": "sqlite:////data/weather.db",
    "VAPID_PUBLIC_KEY": "BE6GOtkeYytEptfkC5bTqeSG2p4ta9Wf0ibI-OedzG-OOOFlO4TdhVvteR9X5oyClpnCqRcJgWSPRMgO_2HnzYg",
    "VAPID_SUBJECT": "mailto:tennis-weather@localhost",
    "ADMIN_TOKEN": "95353b83-74bf-4929-b34c-74003bcdc2e1",
    "PERSISTENCE_BACKEND": "cloudbase_http",
    "PERSISTENCE_API_URL": "https://nick-cloudbase-d9gkay1fica10168c.api.tcloudbasegateway.com",
    "PERSISTENCE_TRAFFIC_URL": "https://weather-helper-312215-10-1477032709.sh.run.tcloudbase.com/api/instance",
    "BACKUP_ENABLED": "true",
    "BACKUP_MODE": "cloudbase_http",
    "BACKUP_STORAGE_BUCKET": "weather-helper-backups",
    "BACKUP_RETENTION_COUNT": "30",
    "DATA_RETENTION_DAYS": "0",
    "SCHEDULER_ENABLED": "false",
    "FIRST_BOOT_INGEST_ENABLED": "false",
    "TICK_WAIT_SECONDS": "90",
}


def read_secrets() -> dict:
    if not os.path.isfile(SECRETS):
        sys.exit(f"missing {SECRETS} — create it with PERSISTENCE_API_KEY=<key> lines")
    values = {}
    for line in open(SECRETS, encoding="utf-8").read().splitlines():
        line = line.strip()
        if not line or line.startswith("#") or "=" not in line:
            continue
        key, _, value = line.partition("=")
        values[key.strip()] = value.strip()
    return values


def main() -> None:
    secrets = read_secrets()
    env = dict(BASE_ENV)
    for name in ("PERSISTENCE_API_KEY", "VAPID_PRIVATE_KEY", "BACKUP_ENCRYPTION_KEY"):
        value = secrets.get(name, "")
        if not value:
            sys.exit(f"missing {name} in deploy_secrets.local")
        env[name] = value
    key = env["PERSISTENCE_API_KEY"]
    assert len(key.split(".")) == 3, "API key is not a three-part JWT"
    out = json.dumps(env, ensure_ascii=False, separators=(",", ":"))
    # Round-trip: the embedded key must survive serialization byte-for-byte.
    assert json.loads(out)["PERSISTENCE_API_KEY"] == key, "round-trip key mismatch"
    sys.stdout.write(out)


if __name__ == "__main__":
    main()
