import { timingSafeEqual } from "node:crypto";
import { statusServices } from "../../../../lib/status.mjs";
import { recordStatusChecks } from "../../../../lib/server/db.mjs";

export const prerender = false;

function authorized(request) {
  const expected = process.env.STATUS_MONITOR_KEY;
  const supplied = request.headers.get("x-status-monitor-key");
  if (!expected || !supplied) return false;
  const expectedBuffer = Buffer.from(expected);
  const suppliedBuffer = Buffer.from(supplied);
  if (expectedBuffer.length !== suppliedBuffer.length) return false;
  return timingSafeEqual(expectedBuffer, suppliedBuffer);
}

export async function POST({ request }) {
  if (!process.env.STATUS_MONITOR_KEY) {
    return new Response("STATUS_MONITOR_KEY ist auf dem Dashboard-Server nicht gesetzt.", {
      status: 503,
    });
  }
  if (!authorized(request)) return new Response("Nicht autorisiert.", { status: 401 });

  let body;
  try {
    body = await request.json();
  } catch {
    return new Response("Ungültiges JSON.", { status: 400 });
  }

  const serviceIds = new Set(statusServices.map((service) => service.id));
  const now = Date.now();
  if (
    !Array.isArray(body.checks) ||
    body.checks.length < 1 ||
    body.checks.length > 500 ||
    body.checks.some((check) =>
      !check ||
      !serviceIds.has(check.serviceId) ||
      !Number.isSafeInteger(check.checkedAt) ||
      check.checkedAt > now + 60_000 ||
      check.checkedAt < now - 31 * 24 * 60 * 60 * 1000 ||
      typeof check.up !== "boolean" ||
      !Number.isInteger(check.latencyMs) ||
      check.latencyMs < 0 ||
      check.latencyMs > 60_000
    )
  ) {
    return new Response("Ungültige Statusmessungen.", { status: 400 });
  }

  await recordStatusChecks(body.checks.slice().sort((left, right) => left.checkedAt - right.checkedAt));
  return Response.json({ stored: body.checks.length });
}
