import { botApiAuthorized } from "../../../lib/server/bot-api.mjs";
import {
  getGuildTicketRatingSettings,
  getTicketTranscriptForRating,
  saveTicketRating,
} from "../../../lib/server/db.mjs";

export const prerender = false;

const isDiscordId = (value) => typeof value === "string" && /^\d{17,20}$/.test(value);
const isTranscriptId = (value) => typeof value === "string" &&
  /^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i.test(value);

export async function POST({ request }) {
  if (!botApiAuthorized(request)) return new Response("Nicht autorisiert.", { status: 401 });
  let body;
  try {
    body = await request.json();
  } catch {
    return new Response("Ungültiger Request-Body.", { status: 400 });
  }
  if (!body || !isTranscriptId(body.transcriptId) || !isDiscordId(body.userId) ||
    !Number.isInteger(body.rating) || body.rating < 1 || body.rating > 5) {
    return new Response("Ungültige Ticket-Bewertung.", { status: 400 });
  }

  const transcript = await getTicketTranscriptForRating(body.transcriptId);
  if (!transcript || transcript.requester_id !== body.userId) {
    return new Response("Diese Bewertung gehört nicht zu diesem Ticket-Ersteller.", { status: 403 });
  }
  const settings = await getGuildTicketRatingSettings(transcript.guild_id);
  if (!settings.enabled) return new Response("Ticket-Bewertungen sind deaktiviert.", { status: 409 });
  const saved = await saveTicketRating({
    transcriptId: body.transcriptId,
    guildId: transcript.guild_id,
    userId: body.userId,
    rating: body.rating,
  });
  if (!saved) return new Response("Dieses Ticket wurde bereits bewertet.", { status: 409 });
  return Response.json({
    saved: true,
    guildId: transcript.guild_id,
    channelId: settings.channel_id,
    ticketName: transcript.ticket_name,
    rating: body.rating,
  }, { status: 201 });
}
