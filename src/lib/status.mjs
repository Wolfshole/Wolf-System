// Der Live-Status der Wolf-Dienste wird bei Upcore geführt.
export const statusPageUrl = "https://wolf.upcore.app/status/wolf";

export const statusServices = [
  { id: "website", name: "Website", description: "Öffentliche Wolf-Website" },
  { id: "dashboard", name: "Dashboard", description: "Wolf Control Center" },
  { id: "bot", name: "Discord-Bot", description: "Verbindung zum Discord-Gateway" },
];

export const statusMonitorIntervalMs = 60_000;

// Versionskennung, die der Bot meldet (z. B. "1.0.0"). Alles Ungültige wird verworfen.
export function cleanBotVersion(value) {
  return typeof value === "string" && /^[0-9A-Za-z][0-9A-Za-z._+-]{0,31}$/.test(value) ? value : null;
}
