// Macht aus Fehlern beim Laden einer Team-Seite eine lesbare Antwort statt eines leeren 500ers.
// Nur Meldungen, die keine Geheimnisse enthalten (fehlender Token, Discord-Abfragen), werden angezeigt;
// alles andere steht nur in den Server-Logs.
export function teamPageFailure(error, context) {
  console.error(`[${context}] Seite konnte nicht geladen werden:`, error);
  const message = String(error?.message || "");
  const discordFailure = /^(TOKEN fehlt|Discord-.+ konnten? nicht geladen werden)/.test(message);
  let text = "Beim Laden der Seite ist ein Serverfehler aufgetreten. Details stehen in den Netlify-Function-Logs.";
  if (discordFailure) {
    text = message;
    if (/HTTP 401/.test(message)) text += " Der Bot-Token ist ungültig. Prüfe die Variable TOKEN in Netlify.";
    else if (/HTTP 403/.test(message)) text += " Der Bot hat auf diesem Server keinen Zugriff. Prüfe, ob er noch auf dem Server ist.";
    else if (/^TOKEN fehlt/.test(message)) text = "Die Variable TOKEN fehlt in Netlify (Site configuration → Environment variables). Setze den Bot-Token und deploye neu.";
  }
  return new Response(text, { status: 502, headers: { "Content-Type": "text/plain; charset=utf-8" } });
}
