import "dotenv/config";
import { mkdirSync } from "node:fs";
import { dirname, join, resolve } from "node:path";
import { DatabaseSync } from "node:sqlite";
import { statusMonitorIntervalMs, statusServices } from "../src/lib/status.mjs";

const publicUrl = process.env.STATUS_PUBLIC_URL?.replace(/\/+$/, "");
const monitorKey = process.env.STATUS_MONITOR_KEY;
const intervalMs = Number(process.env.STATUS_MONITOR_INTERVAL_MS || statusMonitorIntervalMs);

if (!publicUrl) throw new Error("STATUS_PUBLIC_URL muss auf die öffentliche Wolf-Adresse zeigen.");
if (!monitorKey) throw new Error("STATUS_MONITOR_KEY muss gesetzt sein.");
if (!Number.isInteger(intervalMs) || intervalMs < 15_000 || intervalMs > 3_600_000) {
  throw new Error("STATUS_MONITOR_INTERVAL_MS muss zwischen 15000 und 3600000 liegen.");
}

const databasePath = process.env.STATUS_MONITOR_DATABASE_PATH
  ? resolve(process.env.STATUS_MONITOR_DATABASE_PATH)
  : join(process.cwd(), ".data", "status-monitor.sqlite");
mkdirSync(dirname(databasePath), { recursive: true });
const database = new DatabaseSync(databasePath);
database.exec(`
  CREATE TABLE IF NOT EXISTS pending_checks (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    service_id TEXT NOT NULL,
    checked_at INTEGER NOT NULL,
    is_up INTEGER NOT NULL,
    latency_ms INTEGER NOT NULL
  );
`);

const insertPending = database.prepare(`
  INSERT INTO pending_checks (service_id, checked_at, is_up, latency_ms)
  VALUES (?, ?, ?, ?)
`);
const getPending = database.prepare(`
  SELECT id, service_id AS serviceId, checked_at AS checkedAt,
    is_up AS up, latency_ms AS latencyMs
  FROM pending_checks ORDER BY id LIMIT 500
`);

async function checkService(service) {
  const path = service.id === "website"
    ? "/"
    : service.id === "dashboard"
      ? "/api/health/dashboard"
      : "/api/health/bot";
  const startedAt = Date.now();
  let up = false;

  try {
    const response = await fetch(`${publicUrl}${path}`, {
      signal: AbortSignal.timeout(10_000),
      cache: "no-store",
    });
    up = response.ok;
    await response.body?.cancel();
  } catch (error) {
    console.error(`[Statusmonitor] ${service.name} konnte nicht geprüft werden:`, error.message);
  }

  const check = {
    serviceId: service.id,
    checkedAt: Date.now(),
    up,
    latencyMs: Date.now() - startedAt,
  };
  insertPending.run(check.serviceId, check.checkedAt, Number(check.up), check.latencyMs);
  console.log(`[Statusmonitor] ${service.name}: ${up ? "OK" : "NICHT ERREICHBAR"} (${check.latencyMs} ms)`);
}

async function flushPendingChecks() {
  const rows = getPending.all();
  if (!rows.length) return;

  try {
    const response = await fetch(`${publicUrl}/api/internal/status/checks`, {
      method: "POST",
      headers: {
        "content-type": "application/json",
        "x-status-monitor-key": monitorKey,
      },
      body: JSON.stringify({
        checks: rows.map(({ serviceId, checkedAt, up, latencyMs }) => ({
          serviceId,
          checkedAt,
          up: Boolean(up),
          latencyMs,
        })),
      }),
      signal: AbortSignal.timeout(10_000),
    });
    if (!response.ok) {
      const detail = (await response.text()).trim();
      throw new Error(
        `Messungen konnten nicht übertragen werden (HTTP ${response.status})${detail ? `: ${detail}` : "."}`,
      );
    }

    const ids = rows.map((row) => row.id);
    database.prepare(`DELETE FROM pending_checks WHERE id IN (${ids.map(() => "?").join(",")})`).run(...ids);
  } catch (error) {
    console.error("[Statusmonitor] Messungen bleiben lokal gepuffert:", error.message);
  }
}

let stopping = false;
process.on("SIGINT", () => { stopping = true; });
process.on("SIGTERM", () => { stopping = true; });

console.log(`[Statusmonitor] Prüfe ${publicUrl} alle ${Math.round(intervalMs / 1000)} Sekunden.`);
while (!stopping) {
  for (const service of statusServices) await checkService(service);
  await flushPendingChecks();
  if (!stopping) {
    await new Promise((resolveWait) => setTimeout(resolveWait, intervalMs));
  }
}

database.close();
console.log("[Statusmonitor] Beendet.");
