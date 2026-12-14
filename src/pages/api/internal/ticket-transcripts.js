import { randomUUID } from "node:crypto";
import { botApiAuthorized } from "../../../lib/server/bot-api.mjs";
import { saveTicketTranscript } from "../../../lib/server/db.mjs";

export const prerender = false;

const isDiscordId = (value) => typeof value === "string" && /^\d{17,20}$/.test(value);
const MAX_TRANSCRIPT_BYTES = 4 * 1024 * 1024;

export async function POST({ request }) {
  if (!botApiAuthorized(request)) return new Response("Nicht autorisiert.", { status: 401 });

  let body;
  try {
    body = await request.json();
  } catch {
    return new Response("Ungültiger Request-Body.", { status: 400 });
  }
  if (!body || !isDiscordId(body.guildId) || !isDiscordId(body.channelId) ||
    !isDiscordId(body.requesterId) ||
    typeof body.ticketName !== "string" || !body.ticketName.trim() || body.ticketName.length > 100 ||
    typeof body.closedReason !== "string" || !body.closedReason.trim() || body.closedReason.length > 1000 ||
    typeof body.html !== "string" || !body.html.startsWith("<!doctype html>")) {
    return new Response("Ungültige Transcript-Daten.", { status: 400 });
  }
  if (Buffer.byteLength(body.html, "utf8") > MAX_TRANSCRIPT_BYTES) {
    return new Response("Das Transcript überschreitet die maximale Größe.", { status: 413 });
  }

  const transcriptId = randomUUID();
  await saveTicketTranscript({
    transcriptId,
    guildId: body.guildId,
    channelId: body.channelId,
    requesterId: body.requesterId,
    ticketName: body.ticketName.trim(),
    closedReason: body.closedReason.trim(),
    html: body.html,
  });
  return Response.json({ transcriptId }, { status: 201 });
}
