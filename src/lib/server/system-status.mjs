const BOT_HEARTBEAT_TTL_MS = 90_000;

/**
 * Dienste für die Systemstatus-Karte. Website, Dashboard und Team-Dashboard werden von derselben
 * Anwendung ausgeliefert, die diese Seite gerade rendert, laufen also. Der Bot zeigt seinen Zustand per Heartbeat.
 * Die langfristige Verfügbarkeit steht bei Upcore (siehe statusPageUrl).
 */
export function buildSystemServices({ heartbeat, now = Date.now() }) {
  const lastSeenAt = heartbeat?.lastSeenAt === undefined || heartbeat?.lastSeenAt === null ? null : Number(heartbeat.lastSeenAt);
  const botOnline = lastSeenAt !== null && now - lastSeenAt <= BOT_HEARTBEAT_TTL_MS;
  return [
    { name: "Website", status: "operational", detail: "" },
    { name: "Dashboard", status: "operational", detail: "" },
    { name: "Team-Dashboard", status: "operational", detail: "" },
    {
      name: "Discord-Bot",
      status: botOnline ? "operational" : "outage",
      detail: lastSeenAt === null ? "Kein Heartbeat" : `Heartbeat vor ${Math.max(0, Math.round((now - lastSeenAt) / 1000))} s`,
    },
  ];
}
