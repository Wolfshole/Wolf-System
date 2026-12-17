import {
  readDashboardSession,
} from "../../../lib/server/auth.mjs";
import {
  createUserNotification,
  saveUserPreferences,
} from "../../../lib/server/db.mjs";

export const prerender = false;

const isHexColor = (value) => /^#[0-9a-fA-F]{6}$/.test(value);

export async function POST({ request, url }) {
  const session = await readDashboardSession(request);
  if (!session) return new Response("Bitte melde dich erneut an.", { status: 401 });

  const origin = request.headers.get("origin");
  if (origin && origin !== url.origin) {
    return new Response("Ungültige Anfragequelle.", { status: 403 });
  }

  const form = await request.formData();
  const language = String(form.get("language") || "");
  const theme = String(form.get("theme") || "");
  const backgroundColor = String(form.get("background_color") || "");
  const surfaceColor = String(form.get("surface_color") || "");
  const accentColor = String(form.get("accent_color") || "");

  if (!["de", "en"].includes(language)) {
    return new Response("Ungültige Sprache.", { status: 400 });
  }
  if (!["dark", "system", "custom"].includes(theme)) {
    return new Response("Ungültiges Design.", { status: 400 });
  }
  if (
    !isHexColor(backgroundColor) ||
    !isHexColor(surfaceColor) ||
    !isHexColor(accentColor)
  ) {
    return new Response("Farben müssen als sechsstelliger HEX-Farbwert angegeben werden.", {
      status: 400,
    });
  }

  await saveUserPreferences(session.user.id, {
    language,
    theme,
    background_color: backgroundColor,
    surface_color: surfaceColor,
    accent_color: accentColor,
  });
  await createUserNotification(
    session.user.id,
    language === "en" ? "Preferences updated" : "Einstellungen aktualisiert",
    language === "en" ? "Your dashboard preferences have been saved." : "Deine persönlichen Dashboard-Einstellungen wurden gespeichert.",
  );

  if (request.headers.get("x-wolf-autosave") === "true") {
    return Response.json({ ok: true });
  }

  return new Response(null, {
    status: 303,
    headers: {
      Location: `/dashboard/einstellungen?saved=1`,
      "Cache-Control": "no-store",
    },
  });
}
