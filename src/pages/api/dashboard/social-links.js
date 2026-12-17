import { readDashboardSession } from "../../../lib/server/auth.mjs";
import {
  createUserNotification,
  getUserPreferences,
  replaceSocialLinks,
} from "../../../lib/server/db.mjs";

export const prerender = false;

export async function POST({ request, url }) {
  const session = await readDashboardSession(request);
  if (!session) return new Response("Bitte melde dich erneut an.", { status: 401 });

  const origin = request.headers.get("origin");
  if (origin && origin !== url.origin) {
    return new Response("Ungültige Anfragequelle.", { status: 403 });
  }

  const form = await request.formData();
  const labels = form.getAll("link_label").map((value) => String(value).trim());
  const urls = form.getAll("link_url").map((value) => String(value).trim());
  if (labels.length !== urls.length || labels.length > 10) {
    return new Response("Ungültige Linkliste.", { status: 400 });
  }

  const links = [];
  for (let index = 0; index < labels.length; index += 1) {
    const label = labels[index];
    const urlValue = urls[index];
    if (!label && !urlValue) continue;
    if (!label || label.length > 40 || urlValue.length > 500) {
      return new Response("Jeder Social-Media-Link braucht einen Namen und darf höchstens 500 Zeichen lang sein.", {
        status: 400,
      });
    }

    let parsedUrl;
    try {
      parsedUrl = new URL(urlValue);
    } catch {
      return new Response("Bitte gib gültige vollständige URLs ein.", { status: 400 });
    }
    if (!["http:", "https:"].includes(parsedUrl.protocol)) {
      return new Response("Social-Media-Links müssen mit https:// oder http:// beginnen.", {
        status: 400,
      });
    }
    links.push({ label, url: parsedUrl.toString() });
  }

  await replaceSocialLinks(session.user.id, links);
  const language = (await getUserPreferences(session.user.id)).language;
  await createUserNotification(
    session.user.id,
    language === "en" ? "Social media links updated" : "Social-Media-Links aktualisiert",
    language === "en"
      ? "Your profile links have been saved."
      : "Deine persönlichen Profil-Links wurden gespeichert.",
  );
  if (request.headers.get("x-wolf-autosave") === "true") {
    return Response.json({ ok: true });
  }
  return new Response(null, {
    status: 303,
    headers: { Location: "/dashboard/verbindungen?saved=1", "Cache-Control": "no-store" },
  });
}
