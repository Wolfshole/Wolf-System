// Der Live-Status der Wolf-Dienste wird bei Upcore geführt.
export const statusPageUrl = "https://wolf.upcore.app/status/wolf";

export const statusServices = [
  { id: "website", name: "Website", description: "Öffentliche Wolf-Website" },
  { id: "dashboard", name: "Dashboard", description: "Wolf Control Center" },
  { id: "bot", name: "Discord-Bot", description: "Verbindung zum Discord-Gateway" },
];

export const statusMonitorIntervalMs = 60_000;
