import { getTicketTranscript } from "../../lib/server/db.mjs";

export const prerender = false;

export async function GET({ params }) {
  if (!/^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i.test(params.transcriptId || "")) {
    return new Response("Transcript nicht gefunden.", { status: 404 });
  }
  const transcript = await getTicketTranscript(params.transcriptId);
  if (!transcript) return new Response("Transcript nicht gefunden.", { status: 404 });

  return new Response(transcript.html, {
    headers: {
      "Content-Type": "text/html; charset=utf-8",
      "Cache-Control": "private, no-store",
      "Content-Security-Policy": "default-src 'none'; style-src 'unsafe-inline'; img-src https: data:; base-uri 'none'; frame-ancestors 'none'",
      "X-Content-Type-Options": "nosniff",
      "Referrer-Policy": "no-referrer",
      "X-Robots-Tag": "noindex, nofollow, noarchive",
    },
  });
}
