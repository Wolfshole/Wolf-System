import { getBotHeartbeat } from "../../../lib/server/db.mjs";

export const prerender = false;

const BOT_HEARTBEAT_TTL_MS = 90_000;

export async function GET() {
  const heartbeat = await getBotHeartbeat();
  const online = heartbeat && Date.now() - heartbeat.lastSeenAt <= BOT_HEARTBEAT_TTL_MS;
  return Response.json(
    {
      status: online ? "ok" : "unavailable",
      lastSeenAt: heartbeat?.lastSeenAt ?? null,
    },
    {
      status: online ? 200 : 503,
      headers: { "Cache-Control": "no-store" },
    },
  );
}
