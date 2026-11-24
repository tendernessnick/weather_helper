/**
 * weather-helper-tick — timer-driven collection wake-up.
 *
 * Fires at :15 and :45 every hour (CloudBase 7-field cron "0 15,45 * * * * *"),
 * wakes the scaled-to-zero weather-helper CloudRun service and waits for one
 * collection cycle. A cold container rebuilds its SQLite query cache from
 * PostgreSQL first; while that runs every /api/* path replies 503, which is
 * the retry signal here (only /api/health and /api/instance stay open).
 *
 * Zero dependencies: Node 18+ native fetch only.
 */
const TICK_URL = process.env.TICK_URL || "";
const ADMIN_TOKEN = process.env.ADMIN_TOKEN || "";
const TOTAL_TIMEOUT_MS = Number(process.env.TOTAL_TIMEOUT_MS || 540000);
const RETRY_INTERVAL_MS = 5000;
const POLL_INTERVAL_MS = 10000;
const REQUEST_TIMEOUT_MS = 20000;

const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

async function callTick(method) {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), REQUEST_TIMEOUT_MS);
  try {
    const resp = await fetch(TICK_URL, {
      method,
      headers: { "x-admin-token": ADMIN_TOKEN },
      cache: "no-store",
      signal: controller.signal,
    });
    // 503 = cache rebuilding on a cold container: retry, do not treat as final.
    if (resp.status === 503) return { retry: true, status: 503 };
    const body = await resp.json().catch(() => ({}));
    return { retry: false, status: resp.status, body };
  } catch (err) {
    // Cold-start connection reset or transient network error: retry.
    return { retry: true, status: 0 };
  } finally {
    clearTimeout(timer);
  }
}

exports.main = async () => {
  if (!TICK_URL || !ADMIN_TOKEN) {
    throw new Error("TICK_URL and ADMIN_TOKEN must be configured");
  }
  const deadline = Date.now() + TOTAL_TIMEOUT_MS;

  // Phase 1: wake the service and get a cycle accepted.
  let attempts = 0;
  let accepted = null;
  while (Date.now() < deadline) {
    attempts += 1;
    const result = await callTick("POST");
    if (!result.retry) {
      accepted = result;
      break;
    }
    await sleep(RETRY_INTERVAL_MS);
  }
  if (!accepted) {
    return { ok: false, stage: "wake", attempts,
             error: "deadline exceeded while waking the service" };
  }
  if (accepted.status !== 200) {
    return { ok: false, stage: "wake", attempts, status: accepted.status,
             body: accepted.body };
  }
  console.log(`tick accepted after ${attempts} attempt(s):`,
              JSON.stringify(accepted.body));

  // Phase 2: poll until the cycle (including background jobs) finishes.
  let polls = 0;
  let state = null;
  while (Date.now() < deadline) {
    await sleep(POLL_INTERVAL_MS);
    polls += 1;
    const result = await callTick("GET");
    if (result.status === 200 && result.body) {
      state = result.body;
      if (!result.body.running && !result.body.background_running) {
        console.log(`cycle finished: ${JSON.stringify(state)}`);
        return { ok: !result.body.last_error, attempts, polls, state };
      }
    }
    // 503 while rebuilding, or a transient error: keep polling.
  }
  // Timeout: the server-side cycle keeps running; the next tick re-checks.
  return { ok: false, stage: "wait", attempts, polls,
           error: "deadline exceeded waiting for the cycle", state };
};
