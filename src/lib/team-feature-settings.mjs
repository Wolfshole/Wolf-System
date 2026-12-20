// Optionen der Einrichtungsseiten für Teamverwaltungs-Karten,
// die keine eigene, spezialisierte Einstellungsseite haben.
export const teamFeatureSettings = {
  absences: {
    subtitle: "Mitglieder melden sich ab, auf Wunsch mit Bestätigung durch die Leitung.",
    fields: [
      { key: "enabled", kind: "toggle", label: "Abwesenheiten aktivieren", description: "Teammitglieder tragen im Team-Dashboard ein, wann sie nicht da sind, z. B. im Urlaub.", default: true },
      { key: "logChannelId", kind: "channel", label: "Log-Kanal", description: "Hier meldet der Bot neue Abwesenheiten.", default: "" },
      { key: "roleId", kind: "role", label: "Rolle", description: "Weise Benutzern, die abwesend sind, eine Rolle zu.", default: "" },
      { key: "requireApproval", kind: "toggle", label: "Abwesenheiten bestätigen", description: "Neue Abwesenheiten sind zuerst offen und zählen erst als entschuldigt, wenn sie im Team-Dashboard angenommen wurden.", default: true },
    ],
  },
  activity: {
    fields: [
      { key: "includeModeration", label: "Moderationsaktionen zählen", description: "Verwarnungen, Timeouts und Bans fließen in die Aktivitätsübersicht ein.", default: true },
      { key: "includeVoiceSupport", label: "Voice-Support zählen", description: "Ein Teammitglied und ein Nutzer gemeinsam im Support-Sprachkanal zählen als Voice-Support-Fall.", default: true },
      { key: "supportVoiceChannelId", kind: "voiceChannel", label: "Support-Sprachkanal", description: "In diesem Sprachkanal wird Voice-Support erkannt.", default: "" },
      { key: "includeMessages", label: "Nachrichtenaktivität zählen", description: "Nachrichten werden zusätzlich zur Aktivität gezählt.", default: false },
      { key: "weeklyDigest", label: "Wöchentliche Zusammenfassung", description: "Die Teamleitung erhält einmal pro Woche eine Übersicht der Aktivität.", default: false },
    ],
  },
  tickets: {
    fields: [
      { key: "autoAssign", label: "Neue Tickets automatisch verteilen", description: "Offene Support-Tickets werden automatisch an verfügbare Teammitglieder verteilt.", default: true },
      { key: "roundRobin", label: "Gleichmäßig reihum verteilen", description: "Tickets werden der Reihe nach verteilt, damit niemand überlastet wird.", default: true },
      { key: "notifyOnAssign", label: "Bei Zuweisung benachrichtigen", description: "Zugewiesene Teammitglieder erhalten eine Benachrichtigung.", default: true },
    ],
  },
  discord_roster: {
    subtitle: "Eine immer aktuelle Liste aller Teammitglieder in einem Kanal.",
    footer: {
      note: "Die Liste aktualisiert sich automatisch, sobald sich etwas an der Teamliste ändert.",
      button: { label: "Liste senden", action: "team_roster_send" },
    },
    fields: [
      { key: "enabled", kind: "toggle", label: "Teamliste aktivieren", description: "Der Bot hält die Liste im gewählten Kanal aktuell.", default: true },
      { key: "channelId", kind: "channel", label: "Kanal", required: true, description: "Hier hält der Bot die Teamliste aktuell.", default: "" },
      { key: "headerText", kind: "textarea", label: "Text über der Liste", description: "Steht in der Nachricht über den Rollen, z. B. eine kurze Begrüßung.", maxLength: 3000, default: "" },
      {
        key: "style", kind: "select", label: "Darstellung", description: "Legt fest, wie die Teamliste in Discord aussieht.", default: "standard",
        options: [
          { value: "standard", label: "Standard" },
          { value: "compact", label: "Kompakt" },
          { value: "names", label: "Nur Namen (ohne Erwähnungen)" },
        ],
      },
    ],
  },
  team_warnings: {
    subtitle: "Mitglieder intern verwarnen, mit Höchstzahl und Log-Kanal.",
    fields: [
      { key: "enabled", kind: "toggle", label: "Team-Verwarnungen aktivieren", description: "Die Leitung kann Teammitglieder im Team-Dashboard intern verwarnen, auf Wunsch befristet.", default: true },
      { key: "logChannelId", kind: "channel", label: "Log-Kanal", required: true, description: "Hier meldet der Bot jede Team-Verwarnung.", default: "" },
      {
        key: "maxWarnings", kind: "number", label: "Höchstzahl an Verwarnungen", required: true, min: 1, max: 20, nullable: true, default: 3,
        description: "Das Team-Dashboard zeigt aktive Verwarnungen als „2 / 3“ und hebt hervor, wer die Höchstzahl erreicht hat. Leer lassen für keine Grenze.",
      },
    ],
  },
  concerns: {
    fields: [
      { key: "anonymous", label: "Anonyme Anliegen erlauben", description: "Mitglieder können Anliegen ohne Namen an die Teamleitung senden.", default: true },
      { key: "allowAttachments", label: "Anhänge erlauben", description: "An Anliegen können Dateien und Bilder angehängt werden.", default: true },
      { key: "notifyLeads", label: "Teamleitung sofort benachrichtigen", description: "Neue Anliegen werden der Teamleitung umgehend gemeldet.", default: true },
    ],
  },
  appeals: {
    fields: [
      { key: "notifyMember", label: "Mitglied über Ergebnis informieren", description: "Das Mitglied erfährt, wie über den Widerspruch entschieden wurde.", default: true },
      { key: "leadOnlyReview", label: "Nur Teamleitung darf prüfen", description: "Widersprüche können nur von der Teamleitung bearbeitet werden.", default: true },
      { key: "allowMultiple", label: "Mehrere Widersprüche pro Fall", description: "Gegen eine Entscheidung sind mehrere Widersprüche möglich.", default: false },
    ],
  },
  documents: {
    fields: [
      { key: "requireApproval", label: "Änderungen müssen freigegeben werden", description: "Änderungen an Dokumenten werden erst nach Freigabe veröffentlicht.", default: true },
      { key: "keepHistory", label: "Änderungsverlauf behalten", description: "Frühere Versionen bleiben sichtbar und nachvollziehbar.", default: true },
      { key: "notifyOnChange", label: "Bei Änderungen benachrichtigen", description: "Das Team wird über Änderungen informiert.", default: true },
    ],
  },
  applications: {
    fields: [
      { key: "requireReview", label: "Jede Bewerbung manuell prüfen", description: "Bewerbungen müssen von der Teamleitung gesichtet werden.", default: true },
      { key: "notifyApplicant", label: "Bewerber über Status informieren", description: "Bewerber erhalten eine Nachricht, sobald sich der Status ändert.", default: true },
      { key: "autoClose", label: "Abgeschlossene Bewerbungen schließen", description: "Entschiedene Bewerbungen werden automatisch geschlossen.", default: true },
    ],
  },
  probation: {
    fields: [
      { key: "sendReminders", label: "Erinnerungen vor Ablauf senden", description: "Die Teamleitung wird vor dem Ende einer Probezeit erinnert.", default: true },
      { key: "autoPromote", label: "Nach der Probezeit automatisch befördern", description: "Mitglieder werden nach erfolgreicher Probezeit automatisch befördert.", default: false },
      { key: "separateRole", label: "Eigene Probezeit-Rolle vergeben", description: "Mitglieder in der Probezeit erhalten eine eigene Rolle.", default: true },
    ],
  },
};

export const teamFeatureSettingsKeys = Object.keys(teamFeatureSettings);

export function defaultTeamFeatureSettings(featureKey) {
  const definition = teamFeatureSettings[featureKey];
  if (!definition) return {};
  return Object.fromEntries(definition.fields.map((field) => [field.key, field.default]));
}

// Füllt fehlende oder ungültige Werte mit den Standardwerten auf.
export function sanitizeTeamFeatureSettings(featureKey, settings) {
  const definition = teamFeatureSettings[featureKey];
  if (!definition) return {};
  const source = settings && typeof settings === "object" && !Array.isArray(settings) ? settings : {};
  return Object.fromEntries(definition.fields.map((field) => {
    const value = source[field.key];
    switch (field.kind ?? "toggle") {
      case "toggle":
        return [field.key, typeof value === "boolean" ? value : field.default];
      case "textarea":
        return [field.key, typeof value === "string"
          ? value.replace(/\r\n/g, "\n").slice(0, field.maxLength ?? 3000)
          : field.default];
      case "number": {
        if (value === undefined) return [field.key, field.default];
        if (value === null || value === "") return [field.key, field.nullable ? null : field.default];
        const number = typeof value === "number" ? value : Number(value);
        if (!Number.isInteger(number)) return [field.key, field.default];
        return [field.key, Math.min(field.max ?? Number.MAX_SAFE_INTEGER, Math.max(field.min ?? 0, number))];
      }
      case "select":
        return [field.key, field.options?.some((option) => option.value === value) ? value : field.default];
      default:
        // Kanal- und Rollen-Auswahl speichern eine Discord-ID oder bleiben leer.
        return [field.key, typeof value === "string" && /^\d{17,20}$/.test(value) ? value : ""];
    }
  }));
}
